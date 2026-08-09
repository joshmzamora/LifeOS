const WORKSPACE_KEY = "lifeos.workspace";
const WORKSPACE_BRIDGE_COOKIE = "lifeos_workspace_bridge";
const WORKSPACE_BRIDGE_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
export const WORKSPACE_HEADER = "x-lifeos-workspace";
export const WORKSPACE_ID_PATTERN = /^[a-zA-Z0-9_-]{8,128}$/;

interface WorkspaceEnvironment {
  storage: Pick<Storage, "getItem" | "setItem">;
  cookie: string;
  setCookie(value: string): void;
  createId(): string;
}

function readCookie(cookieHeader: string, name: string): string | null {
  for (const entry of cookieHeader.split(";")) {
    const separator = entry.indexOf("=");
    if (separator === -1) continue;
    if (entry.slice(0, separator).trim() !== name) continue;
    return decodeURIComponent(entry.slice(separator + 1).trim());
  }
  return null;
}

function bridgeCookie(workspaceId: string, maxAge: number): string {
  return `${WORKSPACE_BRIDGE_COOKIE}=${encodeURIComponent(workspaceId)}; Path=/; Max-Age=${maxAge}; SameSite=Strict; Secure`;
}

function syncWorkspaceBridge(environment: WorkspaceEnvironment, workspaceId: string): void {
  environment.setCookie(bridgeCookie(workspaceId, WORKSPACE_BRIDGE_MAX_AGE_SECONDS));
}

export function resolveWorkspaceId(environment: WorkspaceEnvironment): string {
  const existing = environment.storage.getItem(WORKSPACE_KEY);
  if (existing && WORKSPACE_ID_PATTERN.test(existing)) {
    syncWorkspaceBridge(environment, existing);
    return existing;
  }

  const bridged = readCookie(environment.cookie, WORKSPACE_BRIDGE_COOKIE);
  if (bridged && WORKSPACE_ID_PATTERN.test(bridged)) {
    environment.storage.setItem(WORKSPACE_KEY, bridged);
    environment.setCookie(bridgeCookie("", 0));
    return bridged;
  }

  const created = environment.createId();
  environment.storage.setItem(WORKSPACE_KEY, created);
  syncWorkspaceBridge(environment, created);
  return created;
}

function browserEnvironment(): WorkspaceEnvironment {
  return {
    storage: window.localStorage,
    cookie: document.cookie,
    setCookie: (value) => {
      document.cookie = value;
    },
    createId: () => crypto.randomUUID(),
  };
}

export function getWorkspaceId(): string {
  return resolveWorkspaceId(browserEnvironment());
}

export function setWorkspaceId(workspaceId: string): void {
  if (!WORKSPACE_ID_PATTERN.test(workspaceId)) {
    throw new Error("Backup contains an invalid workspace recovery key.");
  }
  const environment = browserEnvironment();
  environment.storage.setItem(WORKSPACE_KEY, workspaceId);
  syncWorkspaceBridge(environment, workspaceId);
}
