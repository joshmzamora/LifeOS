import { WORKSPACE_ID_PATTERN } from "./workspace-identity";
export const WORKSPACE_BRIDGE_COOKIE = "lifeos_workspace_bridge";

function cookieValue(cookie: string, name: string): string | null {
  const entry = cookie.split(";").find(part => part.trim().startsWith(`${name}=`));
  if (!entry) return null;
  try { return decodeURIComponent(entry.trim().slice(name.length + 1)); } catch { return null; }
}
export function readProfileWorkspaceBridge(cookie: string): { profileId: string; workspaceId: string } | null {
  const value = cookieValue(cookie, WORKSPACE_BRIDGE_COOKIE);
  if (!value) return null;
  const separator = value.indexOf(":");
  // Profile and workspace travel atomically in one cookie. Legacy UUID-only bridges belong to Josh.
  const profileId = separator < 0 ? "josh" : value.slice(0, separator);
  const workspaceId = separator < 0 ? value : value.slice(separator + 1);
  if (!workspaceId || !WORKSPACE_ID_PATTERN.test(workspaceId)) return null;
  return ["josh", "joel", "arav", "none"].includes(profileId) ? { profileId, workspaceId } : null;
}
