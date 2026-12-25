import { WORKSPACE_HEADER, WORKSPACE_ID_PATTERN, isDeviceWorkspaceId } from "./workspace-identity";
export const TODO_PROFILE_HEADER = "x-lifeos-profile";
export const LEGACY_TODO_IMPORT_HEADER = "x-lifeos-import-josh-todos";
export const TODO_SOURCE_WORKSPACE_HEADER = "x-lifeos-todo-source-workspace";
// This is the original September 2026 shared Josh list. It is open unless its owner locks it (docs/PROFILE_LOCK.md).
export const JOSH_SHARED_TODO_WORKSPACE = "lifeos-shared-josh-todos-v1";
/** One list per person, the same on every device. Opening a profile is enough to see it, unless that person locked it. */
const SHARED_TODO_WORKSPACES: Record<string, string> = {
  josh: JOSH_SHARED_TODO_WORKSPACE,
  joel: "lifeos-shared-joel-todos-v1",
  arav: "lifeos-shared-arav-todos-v1",
};
/** Whose shared list a store holds, or null for any other store. */
export function profileOfSharedTodos(workspaceId: string): string | null {
  return Object.keys(SHARED_TODO_WORKSPACES).find((profile) => SHARED_TODO_WORKSPACES[profile] === workspaceId) ?? null;
}
export const SHARED_TODO_WORKSPACE_IDS = Object.values(SHARED_TODO_WORKSPACES);
// Keep reading any previous pairing override as a recovery source until its tasks migrate.
export const LINKED_TODO_WORKSPACE_KEY = "lifeos.todo-linked-workspace.v1";

export function activeTodoWorkspaceId(storage: Pick<Storage, "getItem">, calendarWorkspaceId: string): string {
  try {
    const linked = storage.getItem(LINKED_TODO_WORKSPACE_KEY);
    return linked && WORKSPACE_ID_PATTERN.test(linked) ? linked : calendarWorkspaceId;
  } catch { return calendarWorkspaceId; }
}

export function sharedTodoWorkspaceForProfile(profile: string, sourceWorkspaceId: string): string {
  return Object.hasOwn(SHARED_TODO_WORKSPACES, profile) ? SHARED_TODO_WORKSPACES[profile] : sourceWorkspaceId;
}

/** The browser workspace is only a source for tasks saved before its profile had a shared list.
 * Only a device's own key can be one, or open a list without a profile. */
export function profileTodoRoute(request: Request, live = false): { workspaceId: string; sourceWorkspaceId: string | null; importJosh: boolean } | null {
  const url = new URL(request.url);
  const source = live ? url.searchParams.get("workspace") : request.headers.get(WORKSPACE_HEADER);
  const profile = live ? url.searchParams.get("profile") : request.headers.get(TODO_PROFILE_HEADER);
  if (!source || !WORKSPACE_ID_PATTERN.test(source) || !["josh", "joel", "arav", "none"].includes(profile ?? "")) return null;
  const isDevice = isDeviceWorkspaceId(source);
  if (profile === "none" && !isDevice) return null;
  const workspaceId = sharedTodoWorkspaceForProfile(profile!, source);
  return { workspaceId, sourceWorkspaceId: isDevice && source !== workspaceId ? source : null, importJosh: false };
}
