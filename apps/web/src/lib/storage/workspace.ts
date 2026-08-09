const WORKSPACE_KEY = "lifeos.workspace";
export const WORKSPACE_HEADER = "x-lifeos-workspace";
export const WORKSPACE_ID_PATTERN = /^[a-zA-Z0-9_-]{8,128}$/;

export function getWorkspaceId(): string {
  const existing = window.localStorage.getItem(WORKSPACE_KEY);
  if (existing) return existing;

  const created = crypto.randomUUID();
  window.localStorage.setItem(WORKSPACE_KEY, created);
  return created;
}

export function setWorkspaceId(workspaceId: string): void {
  if (!WORKSPACE_ID_PATTERN.test(workspaceId)) {
    throw new Error("Backup contains an invalid workspace recovery key.");
  }
  window.localStorage.setItem(WORKSPACE_KEY, workspaceId);
}
