import { WORKSPACE_ID_PATTERN } from "./workspace-identity";

const WORKSPACE_KEY = "lifeos.workspace";
const WORKSPACE_BRIDGE_COOKIE = "lifeos_workspace_bridge";
const WORKSPACE_BRIDGE_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
export { WORKSPACE_HEADER, WORKSPACE_ID_PATTERN } from "./workspace-identity";
let volatileWorkspaceId: string | null = null;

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
  try {
    environment.setCookie(bridgeCookie(workspaceId, WORKSPACE_BRIDGE_MAX_AGE_SECONDS));
  } catch {
    // Storage-restricted browsers can still use the active in-memory workspace.
  }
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
      document.cookie = window.location.protocol === "https:"
        ? value
        : value.replace(/; Secure$/, "");
    },
    createId: () => crypto.randomUUID(),
  };
}

export function getWorkspaceId(): string {
  try {
    // Preserve other profiles' private workspaces while Josh is the only UI profile.
    const previousProfile = window.localStorage.getItem("lifeos.personal-profile.v1");
    if (previousProfile && previousProfile !== "josh" && previousProfile !== "none") {
      const key = "lifeos.profile-workspace.josh.v1";
      let joshWorkspace = window.localStorage.getItem(key);
      if (!joshWorkspace || !WORKSPACE_ID_PATTERN.test(joshWorkspace)) {
        joshWorkspace = crypto.randomUUID();
        window.localStorage.setItem(key, joshWorkspace);
      }
      return joshWorkspace;
    }
    const resolved = resolveWorkspaceId(browserEnvironment());
    volatileWorkspaceId = resolved;
    return resolved;
  } catch {
    if (volatileWorkspaceId) return volatileWorkspaceId;
    let bridged: string | null = null;
    try {
      bridged = readCookie(document.cookie, WORKSPACE_BRIDGE_COOKIE);
    } catch {
      // Some embedded and privacy-restricted browsers deny all persistent storage.
    }
    volatileWorkspaceId = bridged && WORKSPACE_ID_PATTERN.test(bridged)
      ? bridged
      : crypto.randomUUID();
    try {
      const value = bridgeCookie(volatileWorkspaceId, WORKSPACE_BRIDGE_MAX_AGE_SECONDS);
      document.cookie = window.location.protocol === "https:"
        ? value
        : value.replace(/; Secure$/, "");
    } catch {
      // The app remains usable for this tab even if every browser store is denied.
    }
    return volatileWorkspaceId;
  }
}

export function setWorkspaceId(workspaceId: string): void {
  if (!WORKSPACE_ID_PATTERN.test(workspaceId)) {
    throw new Error("Backup contains an invalid workspace recovery key.");
  }
  volatileWorkspaceId = workspaceId;
  try {
    const environment = browserEnvironment();
    environment.storage.setItem(WORKSPACE_KEY, workspaceId);
    syncWorkspaceBridge(environment, workspaceId);
  } catch {
    try {
      const value = bridgeCookie(workspaceId, WORKSPACE_BRIDGE_MAX_AGE_SECONDS);
      document.cookie = window.location.protocol === "https:"
        ? value
        : value.replace(/; Secure$/, "");
    } catch {
      // The restored workspace remains active in memory when persistence is fully blocked.
    }
  }
}
