import { WORKSPACE_HEADER, WORKSPACE_ID_PATTERN } from "./workspace-identity";
export const TODO_PROFILE_HEADER = "x-lifeos-profile";
export const LEGACY_TODO_IMPORT_HEADER = "x-lifeos-import-josh-todos";

/** Device linking is an explicit workspace handoff, not an authentication mechanism. */
export function makeTodoDeviceLinkCode(profile: string, workspaceId: string): string | null {
  if (!["josh", "joel", "arav"].includes(profile) || !WORKSPACE_ID_PATTERN.test(workspaceId)) return null;
  return `lifeos1:${profile}:${workspaceId}`;
}

export function parseTodoDeviceLinkCode(code: string, profile: string): string | null {
  const match = /^lifeos1:(josh|joel|arav):([a-zA-Z0-9_-]{8,128})$/.exec(code.trim());
  return match?.[1] === profile && WORKSPACE_ID_PATTERN.test(match[2]) ? match[2] : null;
}

export function profileTodoRoute(request: Request, live = false): { workspaceId: string; importJosh: boolean } | null {
  const url = new URL(request.url);
  const workspace = live ? url.searchParams.get("workspace") : request.headers.get(WORKSPACE_HEADER);
  const profile = live ? url.searchParams.get("profile") : request.headers.get(TODO_PROFILE_HEADER);
  if (!workspace || !WORKSPACE_ID_PATTERN.test(workspace) || !["josh", "joel", "arav", "none"].includes(profile ?? "")) return null;
  return { workspaceId: workspace, importJosh: profile === "josh" };
}
