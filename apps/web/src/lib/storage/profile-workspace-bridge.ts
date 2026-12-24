import { WORKSPACE_ID_PATTERN } from "./workspace-identity";
export const WORKSPACE_BRIDGE_COOKIE = "lifeos_workspace_bridge";

/** app/layout.tsx copies both functions into the page: they use only their arguments, and it passes them all. */
export function readProfileWorkspaceBridge(cookie: string, name = WORKSPACE_BRIDGE_COOKIE, pattern = WORKSPACE_ID_PATTERN): { profileId: string; workspaceId: string } | null {
  const entry = cookie.split(";").find(part => part.trim().startsWith(`${name}=`));
  if (!entry) return null;
  let value: string;
  try { value = decodeURIComponent(entry.trim().slice(name.length + 1)); } catch { return null; }
  const separator = value.indexOf(":");
  // Profile and workspace travel atomically in one cookie. Legacy UUID-only bridges belong to Josh.
  const profileId = separator < 0 ? "josh" : value.slice(0, separator);
  const workspaceId = separator < 0 ? value : value.slice(separator + 1);
  if (!workspaceId || !pattern.test(workspaceId)) return null;
  return ["josh", "joel", "arav", "none"].includes(profileId) ? { profileId, workspaceId } : null;
}

/** iOS can copy cookies into a new Home Screen app without its local storage.
 * Carry the person along with the recovery workspace, never just its UUID. */
export function adoptProfileBridge(storage: Pick<Storage, "getItem" | "setItem">, bridge: { profileId: string; workspaceId: string } | null): void {
  if (!bridge || storage.getItem("lifeos.personal-profile.v1") !== null || storage.getItem("lifeos.workspace") !== null) return;
  storage.setItem("lifeos.personal-profile.v1", bridge.profileId);
  storage.setItem(`lifeos.profile-workspace.${bridge.profileId}.v1`, bridge.workspaceId);
}
