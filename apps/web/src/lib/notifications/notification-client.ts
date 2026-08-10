"use client";

import type {
  NotificationCoordinatorState,
  NotificationPreferences,
  StoredPushSubscription,
} from "./notification-coordinator";
import { getWorkspaceId, WORKSPACE_HEADER } from "@/lib/storage/workspace";

export interface NotificationCoordinationResponse {
  configured: boolean;
  publicKey?: string;
  state: NotificationCoordinatorState;
}

function decodeVapidPublicKey(value: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const decoded = atob((value + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
}

async function request<T>(body: unknown): Promise<T> {
  const response = await fetch("/api/notification-coordination", {
    method: "POST",
    cache: "no-store",
    headers: { "content-type": "application/json", [WORKSPACE_HEADER]: getWorkspaceId() },
    body: JSON.stringify(body),
  });
  const payload = await response.json() as { error?: string } & T;
  if (!response.ok) throw new Error(payload.error ?? "Notification coordination failed.");
  return payload;
}

export function getNotificationCoordination(): Promise<NotificationCoordinationResponse> {
  return request({ action: "get" });
}

export function updateNotificationPreferences(
  preferences: NotificationPreferences,
): Promise<NotificationCoordinationResponse> {
  return request({ action: "preferences", preferences });
}

export async function enablePushNotifications(
  preferences: NotificationPreferences,
): Promise<NotificationCoordinationResponse> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    throw new Error("This browser does not support app notifications.");
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notification permission was not granted.");
  const configuration = await getNotificationCoordination();
  if (!configuration.configured || !configuration.publicKey) {
    throw new Error("LifeOS notification delivery has not been configured on this Worker yet.");
  }
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: decodeVapidPublicKey(configuration.publicKey),
  });
  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error("The browser returned an incomplete push subscription.");
  const stored: Omit<StoredPushSubscription, "id" | "createdAt" | "updatedAt"> = {
    endpoint: json.endpoint,
    expirationTime: json.expirationTime ?? null,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
    userAgent: navigator.userAgent,
  };
  return request({ action: "subscribe", subscription: stored, preferences: { ...preferences, enabled: true } });
}

export async function disablePushNotifications(): Promise<NotificationCoordinationResponse> {
  if ("serviceWorker" in navigator) {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      await request({ action: "unsubscribe", endpoint: subscription.endpoint });
      await subscription.unsubscribe();
    }
  }
  const current = await getNotificationCoordination();
  return updateNotificationPreferences({ ...current.state.preferences, enabled: false });
}
