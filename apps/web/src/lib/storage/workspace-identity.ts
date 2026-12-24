export const WORKSPACE_HEADER = "x-lifeos-workspace";

// Recovery files created by every shipped LifeOS version remain routable.
export const WORKSPACE_ID_PATTERN = /^[a-zA-Z0-9_-]{8,128}$/;

/** A key that belongs to one device or person. Names starting with "lifeos-" are Pod's own fixed
 * shared stores, which have their own routes; a device never has one, because its key is random. */
export function isDeviceWorkspaceId(value: string | null | undefined): value is string {
  return typeof value === "string" && WORKSPACE_ID_PATTERN.test(value) && !/^lifeos-/i.test(value);
}
