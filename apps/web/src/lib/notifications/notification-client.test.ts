import { afterEach, describe, expect, it, vi } from "vitest";
import { profileLocalStorage } from "../storage/profile-storage";
import { setWorkspaceId } from "../storage/workspace";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
} from "./notification-coordinator";
import {
  EMPTY_PUBLIC_NOTIFICATION_COORDINATOR_STATE,
  type PublicNotificationCoordinatorState,
} from "./notification-coordination-response";
import {
  disablePushNotifications,
  enablePushNotifications,
  getNotificationCoordination,
  isNotificationInstallationOptedOut,
  loadCachedNotificationPreferences,
  reconcileBrowserPushSubscription,
  releaseProfilePushSubscription,
  setNotificationInstallationOptOut,
  type NotificationCoordinationResponse,
} from "./notification-client";

interface TestStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function memoryStorage(seed: Record<string, string> = {}): TestStorage {
  const values = new Map(Object.entries(seed));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
}

function publicState(overrides: Partial<PublicNotificationCoordinatorState> = {}): PublicNotificationCoordinatorState {
  return {
    ...EMPTY_PUBLIC_NOTIFICATION_COORDINATOR_STATE,
    preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, enabled: true },
    ...overrides,
  };
}

function response(state = publicState()): NotificationCoordinationResponse {
  return {
    configured: true,
    operational: state.preferences.enabled && state.subscriptionCount > 0,
    publicKey: "AQID",
    state,
  };
}

function jsonResponse(payload: NotificationCoordinationResponse): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setNotificationInstallationOptOut(false, memoryStorage());
});

describe("notification installation opt-out", () => {
  it("releases the outgoing profile's delivery without opting it out or changing its preferences", async () => {
    const raw = memoryStorage({ "lifeos.workspace": "joel_workspace_12345", "lifeos.personal-profile.v1": "joel", "lifeos.profile-workspace.joel.v1": "joel_workspace_12345" });
    vi.stubGlobal("window", { localStorage: raw, location: { protocol: "https:" } });
    vi.stubGlobal("document", { cookie: "" });
    const unsubscribe = vi.fn(async () => true);
    vi.stubGlobal("navigator", { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => ({ endpoint: "https://push.example/joel", unsubscribe }) } }) } });
    const fetcher = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>().mockResolvedValue(jsonResponse(response(publicState())));
    vi.stubGlobal("fetch", fetcher);
    await releaseProfilePushSubscription();
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]?.[1]?.headers).toMatchObject({ "x-lifeos-workspace": "joel_workspace_12345" });
    expect(isNotificationInstallationOptedOut(profileLocalStorage())).toBe(false);
  });
  it("persists an explicit browser-local opt-out", () => {
    const storage = memoryStorage();
    expect(isNotificationInstallationOptedOut(storage)).toBe(false);
    setNotificationInstallationOptOut(true, storage);
    expect(isNotificationInstallationOptedOut(storage)).toBe(true);
    setNotificationInstallationOptOut(false, storage);
    expect(isNotificationInstallationOptedOut(storage)).toBe(false);
  });

  it("prevents registrar reconciliation from reconnecting an opted-out device", async () => {
    const storage = memoryStorage();
    setNotificationInstallationOptOut(true, storage);
    const fetcher = vi.fn();
    vi.stubGlobal("window", { localStorage: storage });
    vi.stubGlobal("fetch", fetcher);

    await expect(reconcileBrowserPushSubscription()).resolves.toBeUndefined();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("clears the opt-out only when the user explicitly enables this device", async () => {
    const storage = memoryStorage({ "lifeos.notification-installation": "phone-1" });
    setNotificationInstallationOptOut(true, storage);
    const subscription = {
      endpoint: "https://push.example.test/phone-1",
      toJSON: () => ({
        endpoint: "https://push.example.test/phone-1",
        expirationTime: null,
        keys: { p256dh: "p256dh", auth: "auth" },
      }),
      unsubscribe: vi.fn(async () => true),
    };
    const subscribe = vi.fn(async () => subscription);
    const notificationApi = { permission: "granted", requestPermission: vi.fn(async () => "granted") };
    vi.stubGlobal("window", {
      localStorage: storage,
      PushManager: function PushManager() {},
      Notification: notificationApi,
    });
    vi.stubGlobal("navigator", {
      userAgent: "LifeOS test phone",
      serviceWorker: {
        ready: Promise.resolve({ pushManager: { subscribe, getSubscription: vi.fn(async () => null) } }),
      },
    });
    vi.stubGlobal("Notification", notificationApi);
    const fetcher = vi.fn()
      .mockResolvedValueOnce(jsonResponse(response(publicState())))
      .mockResolvedValueOnce(jsonResponse(response(publicState({
        subscriptionCount: 1,
        currentInstallationConnected: true,
      }))));
    vi.stubGlobal("fetch", fetcher);

    await enablePushNotifications({ ...DEFAULT_NOTIFICATION_PREFERENCES, enabled: true });

    expect(isNotificationInstallationOptedOut(storage)).toBe(false);
    expect(subscribe).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledTimes(2);
    const registered = JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body)) as Record<string, unknown>;
    expect(registered).toMatchObject({ action: "subscribe", installationId: "phone-1" });
  });

  it("keeps one device disconnected while other installations remain active", async () => {
    const storage = memoryStorage({ "lifeos.notification-installation": "phone-1" });
    const unsubscribe = vi.fn(async () => true);
    const notificationApi = { permission: "granted" };
    vi.stubGlobal("window", { localStorage: storage, Notification: notificationApi });
    vi.stubGlobal("Notification", notificationApi);
    vi.stubGlobal("navigator", {
      serviceWorker: {
        getRegistration: vi.fn(async () => ({
          pushManager: {
            getSubscription: vi.fn(async () => ({
              endpoint: "https://push.example.test/phone-1",
              unsubscribe,
            })),
          },
        })),
      },
    });
    const fetcher = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();
    fetcher.mockResolvedValue(jsonResponse(response(publicState({
      subscriptionCount: 1,
      currentInstallationConnected: false,
    }))));
    vi.stubGlobal("fetch", fetcher);

    const result = await disablePushNotifications();

    expect(result.state.preferences.enabled).toBe(true);
    expect(result.state.subscriptionCount).toBe(1);
    expect(isNotificationInstallationOptedOut(profileLocalStorage())).toBe(true);
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledOnce();
    const requestBody = JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body)) as Record<string, unknown>;
    expect(requestBody).toMatchObject({ action: "unsubscribe", installationId: "phone-1" });

    fetcher.mockClear();
    await expect(reconcileBrowserPushSubscription()).resolves.toBeUndefined();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("removes an orphaned browser subscription after local workspace storage is cleared", async () => {
    const storage = memoryStorage({
      "lifeos.workspace": "new-workspace-key",
      "lifeos.notification-installation": "new-installation",
    });
    const unsubscribe = vi.fn(async () => true);
    const notificationApi = { permission: "granted" };
    vi.stubGlobal("window", {
      localStorage: storage,
      location: { protocol: "https:" },
      PushManager: function PushManager() {},
      Notification: notificationApi,
    });
    vi.stubGlobal("document", { cookie: "" });
    vi.stubGlobal("Notification", notificationApi);
    vi.stubGlobal("navigator", {
      serviceWorker: {
        getRegistration: vi.fn(async () => ({
          pushManager: {
            getSubscription: vi.fn(async () => ({ unsubscribe })),
          },
        })),
      },
    });
    const disabled = publicState({
      preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, enabled: false },
      subscriptionCount: 0,
      currentInstallationConnected: false,
    });
    const fetcher = vi.fn(async () => jsonResponse(response(disabled)));
    vi.stubGlobal("fetch", fetcher);

    const result = await reconcileBrowserPushSubscription();

    expect(result?.state.preferences.enabled).toBe(false);
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("keeps cached notification timing isolated by workspace", async () => {
    const storage = memoryStorage({
      "lifeos.workspace": "workspace-one",
      "lifeos.notification-installation": "phone-1",
    });
    vi.stubGlobal("window", {
      localStorage: storage,
      location: { protocol: "https:" },
    });
    vi.stubGlobal("document", { cookie: "" });
    const first = publicState({
      preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, driftGraceMinutes: 30 },
    });
    const second = publicState({
      preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, driftGraceMinutes: 75 },
    });
    const fetcher = vi.fn()
      .mockResolvedValueOnce(jsonResponse(response(first)))
      .mockResolvedValueOnce(jsonResponse(response(second)));
    vi.stubGlobal("fetch", fetcher);

    await getNotificationCoordination();
    expect(loadCachedNotificationPreferences(profileLocalStorage()).driftGraceMinutes).toBe(30);

    setWorkspaceId("workspace-two");
    await getNotificationCoordination();
    expect(loadCachedNotificationPreferences(profileLocalStorage()).driftGraceMinutes).toBe(75);

    setWorkspaceId("workspace-one");
    expect(loadCachedNotificationPreferences(profileLocalStorage()).driftGraceMinutes).toBe(30);
  });
});
