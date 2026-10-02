import { WORKSPACE_HEADER, WORKSPACE_ID_PATTERN } from "./workspace-identity";
export const TODO_PROFILE_HEADER = "x-lifeos-profile";
export const LEGACY_TODO_IMPORT_HEADER = "x-lifeos-import-josh-todos";

export function profileTodoRoute(request: Request, live = false): { workspaceId: string; importJosh: boolean } | null {
  const url = new URL(request.url);
  const workspace = live ? url.searchParams.get("workspace") : request.headers.get(WORKSPACE_HEADER);
  const profile = live ? url.searchParams.get("profile") : request.headers.get(TODO_PROFILE_HEADER);
  if (!workspace || !WORKSPACE_ID_PATTERN.test(workspace) || !["josh", "joel", "arav", "none"].includes(profile ?? "")) return null;
  return { workspaceId: workspace, importJosh: profile === "josh" };
}
