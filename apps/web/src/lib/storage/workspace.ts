const WORKSPACE_KEY = "lifeos.workspace";
export const WORKSPACE_HEADER = "x-lifeos-workspace";

export function getWorkspaceId(): string {
  const existing = window.localStorage.getItem(WORKSPACE_KEY);
  if (existing) return existing;

  const created = crypto.randomUUID();
  window.localStorage.setItem(WORKSPACE_KEY, created);
  return created;
}
