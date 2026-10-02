"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  normalizeNotificationPreferences,
  type NotificationPreferences,
  type StoredPushSubscription,
} from "./notification-coordinator";
import type { PublicNotificationCoordinatorState } from "./notification-coordination-response";
import { ensureNotificationPermission } from "@/lib/permissions/browser-permissions";
import { getWorkspaceId, WORKSPACE_HEADER } from "@/lib/storage/workspace";

export interface NotificationCoordinationResponse {
  configured: boolean;
  operational: boolean;
  publicKey?: string;
  state: PublicNotificationCoordinatorState;
}

const INSTALLATION_KEY = "lifeos.notification-installation";
const INSTALLATION_OPT_OUT_KEY = "lifeos.notification-installation-opt-out";
const NOTIFICATION_PREFERENCES_KEY = "lifeos.notification-preferences";
export const NOTIFICATION_PREFERENCES_EVENT = "lifeos:notification-preferences";
let volatileInstallationId: string | undefined;
let volatileInstallationOptOut = false;

interface LocalNotificationStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function currentTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function notificationInstallationId(): string {
  try {
    const existing = profileLocalStorage().getItem(INSTALLATION_KEY);
    if (existing) return existing;
    const created = crypto.randomUUID();
    profileLocalStorage().setItem(INSTALLATION_KEY, created);
    return created;
  } catch {
    volatileInstallationId ??= crypto.randomUUID();
    return volatileInstallationId;
  }
}

export function isNotificationInstallationOptedOut(storage?: LocalNotificationStorage): boolean {
  try {
    const target = storage ?? profileLocalStorage();
    return target.getItem(INSTALLATION_OPT_OUT_KEY) === "1";
  } catch {
    return volatileInstallationOptOut;
  }
}

export function setNotificationInstallationOptOut(
  optedOut: boolean,
  storage?: LocalNotificationStorage,
): void {
  volatileInstallationOptOut = optedOut;
  try {
    const target = storage ?? profileLocalStorage();
    if (optedOut) target.setItem(INSTALLATION_OPT_OUT_KEY, "1");
    else target.removeItem(INSTALLATION_OPT_OUT_KEY);
  } catch {
    // The in-memory value still prevents reconciliation for this app session.
  }
}

export function loadCachedNotificationPreferences(
  storage?: LocalNotificationStorage,
): NotificationPreferences {
  try {
    const target = storage ?? profileLocalStorage();
    const raw = target.getItem(`${NOTIFICATION_PREFERENCES_KEY}.${getWorkspaceId()}`);
    return normalizeNotificationPreferences(raw ? JSON.parse(raw) : undefined, DEFAULT_NOTIFICATION_PREFERENCES);
  } catch {
    return DEFAULT_NOTIFICATION_PREFERENCES;
  }
}

function rememberNotificationPreferences(preferences: NotificationPreferences): void {
  try {
    profileLocalStorage().setItem(
      `${NOTIFICATION_PREFERENCES_KEY}.${getWorkspaceId()}`,
      JSON.stringify(preferences),
    );
  } catch {
    // Settings remain authoritative on the Worker when browser storage is unavailable.
  }
  if (
    typeof window !== "undefined"
    && typeof window.dispatchEvent === "function"
    && typeof CustomEvent === "function"
  ) {
    window.dispatchEvent(new CustomEvent<NotificationPreferences>(NOTIFICATION_PREFERENCES_EVENT, {
      detail: preferences,
    }));
  }
}

export function isCurrentNotificationInstallationConnected(state: PublicNotificationCoordinatorState): boolean {
  return !isNotificationInstallationOptedOut() && state.currentInstallationConnected;
}

function decodeVapidPublicKey(value: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const decoded = atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
}

function supportsPushNotifications(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

async function request<T>(body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/notification-coordination", {
    method: "POST",
    cache: "no-store",
    signal,
    headers: { "content-type": "application/json", [WORKSPACE_HEADER]: getWorkspaceId() },
    body: JSON.stringify({ ...body, installationId: notificationInstallationId() }),
  });

  let payload: ({ error?: string } & T) | undefined;
  try {
    payload = await response.json() as { error?: string } & T;
  } catch {
    if (!response.ok) {
      throw new Error(`Notification coordination failed (${response.status}).`);
    }
    throw new Error("Notification coordination returned an invalid response.");
  }

  if (!response.ok) throw new Error(payload.error ?? "Notification coordination failed.");
  const notificationResponse = payload as unknown as NotificationCoordinationResponse;
  if (notificationResponse.state?.preferences) {
    rememberNotificationPreferences(notificationResponse.state.preferences);
  }
  return payload;
}

export function getNotificationCoordination(): Promise<NotificationCoordinationResponse> {
  return request({ action: "get", timeZone: currentTimeZone() });
}

export function updateNotificationPreferences(
  preferences: NotificationPreferences,
): Promise<NotificationCoordinationResponse> {
  return request({ action: "preferences", preferences: { ...preferences, timeZone: currentTimeZone() } });
}

async function ensureBrowserSubscription(publicKey: string): Promise<PushSubscription> {
  const registration = await navigator.serviceWorker.ready;
  try {
    return await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeVapidPublicKey(publicKey),
    });
  } catch (error) {
    const existing = await registration.pushManager.getSubscription();
    if (!existing || !(error instanceof DOMException) || error.name !== "InvalidStateError") throw error;
    await existing.unsubscribe();
    return registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeVapidPublicKey(publicKey),
    });
  }
}

async function registerBrowserSubscription(
  subscription: PushSubscription,
  preferences: NotificationPreferences,
): Promise<NotificationCoordinationResponse> {
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) {
    throw new Error("The browser returned an incomplete push subscription.");
  }
  const stored: Omit<StoredPushSubscription, "id" | "createdAt" | "updatedAt"> = {
    installationId: notificationInstallationId(),
    endpoint: json.endpoint,
    expirationTime: json.expirationTime ?? null,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
    userAgent: navigator.userAgent,
  };
  return request({
    action: "subscribe",
    subscription: stored,
    preferences: { ...preferences, enabled: true, timeZone: currentTimeZone() },
  });
}

export async function enablePushNotifications(
  preferences: NotificationPreferences,
): Promise<NotificationCoordinationResponse> {
  if (!supportsPushNotifications()) {
    throw new Error("This browser does not support app notifications.");
  }
  const permission = await ensureNotificationPermission();
  if (permission === "denied") {
    throw new Error("Notification access is blocked. Allow notifications for LifeOS in browser or system settings, then try again.");
  }
  if (permission !== "granted") throw new Error("Notification permission was not granted.");
  const configuration = await getNotificationCoordination();
  if (!configuration.configured || !configuration.publicKey) {
    throw new Error("LifeOS notification delivery has not been configured on this Worker yet.");
  }
  setNotificationInstallationOptOut(false);
  return registerBrowserSubscription(
    await ensureBrowserSubscription(configuration.publicKey),
    preferences,
  );
}

export async function reconcileBrowserPushSubscription(): Promise<NotificationCoordinationResponse | undefined> {
  if (!supportsPushNotifications()) return undefined;
  if (isNotificationInstallationOptedOut() || Notification.permission !== "granted") {
    const registration = await navigator.serviceWorker.getRegistration();
    const orphanedSubscription = await registration?.pushManager.getSubscription();
    if (orphanedSubscription) await orphanedSubscription.unsubscribe().catch(() => false);
    return undefined;
  }
  const configuration = await getNotificationCoordination();
  if (!configuration.configured || !configuration.publicKey || !configuration.state.preferences.enabled) {
    const registration = await navigator.serviceWorker.getRegistration();
    const orphanedSubscription = await registration?.pushManager.getSubscription();
    if (orphanedSubscription) await orphanedSubscription.unsubscribe().catch(() => false);
    return configuration;
  }
  return registerBrowserSubscription(
    await ensureBrowserSubscription(configuration.publicKey),
    configuration.state.preferences,
  );
}

export async function disablePushNotifications(): Promise<NotificationCoordinationResponse> {
  setNotificationInstallationOptOut(true);
  let endpoint = "";
  let browserSubscription: PushSubscription | null = null;
  if ("serviceWorker" in navigator) {
    const registration = await navigator.serviceWorker.getRegistration();
    browserSubscription = await registration?.pushManager.getSubscription() ?? null;
    endpoint = browserSubscription?.endpoint ?? "";
  }
  let disconnected: NotificationCoordinationResponse;
  try {
    disconnected = await request<NotificationCoordinationResponse>({
      action: "unsubscribe",
      endpoint,
    });
  } finally {
    if (browserSubscription) await browserSubscription.unsubscribe().catch(() => false);
  }
  return disconnected;
}

/** Release this device's old profile delivery without changing that person's preferences. */
export async function releaseProfilePushSubscription(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  try {
    await request({ action: "unsubscribe", endpoint: subscription.endpoint }, AbortSignal.timeout(4000));
  } finally {
    await subscription.unsubscribe().catch(() => false);
  }
}

export function sendTestNotification(): Promise<NotificationCoordinationResponse> {
  return request({ action: "test" });
}
