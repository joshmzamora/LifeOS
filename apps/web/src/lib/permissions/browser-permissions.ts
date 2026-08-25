"use client";

export type LifeOSBrowserPermission = "geolocation" | "microphone" | "camera";
export type LifeOSBrowserPermissionState = PermissionState | "unsupported";

type NotificationPermissionApi = Pick<typeof Notification, "permission" | "requestPermission">;
type PermissionsApi = Pick<Permissions, "query">;

function currentNotificationApi(): NotificationPermissionApi | undefined {
  return typeof Notification === "undefined" ? undefined : Notification;
}

function currentPermissionsApi(): PermissionsApi | undefined {
  if (typeof navigator === "undefined") return undefined;
  try {
    return navigator.permissions;
  } catch {
    // Browser privacy modes can make access to the Permissions API itself throw.
    return undefined;
  }
}

export function readNotificationPermission(
  notificationApi: NotificationPermissionApi | undefined = currentNotificationApi(),
): LifeOSBrowserPermissionState {
  if (!notificationApi) return "unsupported";
  return notificationApi.permission === "default" ? "prompt" : notificationApi.permission;
}

export async function ensureNotificationPermission(
  notificationApi: NotificationPermissionApi | undefined = currentNotificationApi(),
): Promise<LifeOSBrowserPermissionState> {
  const current = readNotificationPermission(notificationApi);
  if (current !== "prompt" || !notificationApi) return current;
  try {
    const requested = await notificationApi.requestPermission();
    return requested === "default" ? "prompt" : requested;
  } catch {
    // Some browsers reject permission requests outside an allowed user gesture.
    // Preserve the actual browser state instead of turning that into an app error.
    return readNotificationPermission(notificationApi);
  }
}

export async function queryBrowserPermission(
  name: LifeOSBrowserPermission,
  permissionsApi: PermissionsApi | undefined = currentPermissionsApi(),
): Promise<LifeOSBrowserPermissionState> {
  if (!permissionsApi) return "unsupported";
  try {
    const status = await permissionsApi.query({ name: name as PermissionName });
    return status.state;
  } catch {
    // Safari/iOS and older browsers may not expose every permission through Permissions.query().
    return "unsupported";
  }
}

export function permissionAllowsAttempt(state: LifeOSBrowserPermissionState): boolean {
  return state !== "denied";
}
