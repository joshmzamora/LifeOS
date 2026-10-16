import { describe, expect, it, vi } from "vitest";
import {
  ensureNotificationPermission,
  permissionAllowsAttempt,
  queryBrowserPermission,
  readNotificationPermission,
} from "./browser-permissions";

describe("browser permissions", () => {
  it("reuses granted notification permission without prompting again", async () => {
    const requestPermission = vi.fn(async () => "granted" as NotificationPermission);
    const notificationApi = { permission: "granted" as NotificationPermission, requestPermission };

    expect(readNotificationPermission(notificationApi)).toBe("granted");
    await expect(ensureNotificationPermission(notificationApi)).resolves.toBe("granted");
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it("does not retry a notification prompt after permission is denied", async () => {
    const requestPermission = vi.fn(async () => "granted" as NotificationPermission);
    const notificationApi = { permission: "denied" as NotificationPermission, requestPermission };

    await expect(ensureNotificationPermission(notificationApi)).resolves.toBe("denied");
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it("asks exactly once while notification permission is still untouched", async () => {
    const requestPermission = vi.fn(async () => "granted" as NotificationPermission);
    const notificationApi = { permission: "default" as NotificationPermission, requestPermission };

    await expect(ensureNotificationPermission(notificationApi)).resolves.toBe("granted");
    expect(requestPermission).toHaveBeenCalledOnce();
  });

  it("preserves the current state when the browser rejects a notification prompt", async () => {
    const requestPermission = vi.fn(async () => { throw new DOMException("Not allowed", "NotAllowedError"); });
    const notificationApi = { permission: "default" as NotificationPermission, requestPermission };

    await expect(ensureNotificationPermission(notificationApi)).resolves.toBe("prompt");
    expect(requestPermission).toHaveBeenCalledOnce();
  });

  it("uses the browser permission state for location, microphone, and camera when available", async () => {
    const query = vi.fn(async ({ name }: PermissionDescriptor) => ({
      state: name === "microphone" ? "granted" : "denied",
    } as PermissionStatus));
    const permissionsApi = { query } as Pick<Permissions, "query">;

    await expect(queryBrowserPermission("microphone", permissionsApi)).resolves.toBe("granted");
    await expect(queryBrowserPermission("geolocation", permissionsApi)).resolves.toBe("denied");
    await expect(queryBrowserPermission("camera", permissionsApi)).resolves.toBe("denied");
    expect(query).toHaveBeenCalledTimes(3);
  });

  it("falls back safely when a browser does not expose a permission through Permissions.query", async () => {
    const query = vi.fn(async () => { throw new TypeError("unsupported permission"); });
    const permissionsApi = { query } as unknown as Pick<Permissions, "query">;

    await expect(queryBrowserPermission("microphone", permissionsApi)).resolves.toBe("unsupported");
    expect(permissionAllowsAttempt("unsupported")).toBe(true);
    expect(permissionAllowsAttempt("denied")).toBe(false);
  });

  it("falls back safely when accessing navigator.permissions itself throws", async () => {
    const navigatorStub = Object.create(null, {
      permissions: {
        configurable: true,
        get() {
          throw new DOMException("Blocked", "SecurityError");
        },
      },
    });
    vi.stubGlobal("navigator", navigatorStub);

    try {
      await expect(queryBrowserPermission("geolocation")).resolves.toBe("unsupported");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
