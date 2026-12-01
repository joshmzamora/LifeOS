import { WORKSPACE_ID_PATTERN } from "./workspace-identity";
import { resolvePersonalProfile } from "../personalization/personal-profile";
import { mountedDeviceLink, profileLocalStorage } from "./profile-storage";
import { readProfileWorkspaceBridge, WORKSPACE_BRIDGE_COOKIE } from "./profile-workspace-bridge";

const WORKSPACE_KEY = "lifeos.workspace";
const WORKSPACE_BRIDGE_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
export { WORKSPACE_HEADER, WORKSPACE_ID_PATTERN } from "./workspace-identity";
let volatileWorkspaceId: string | null = null;

interface WorkspaceEnvironment {
  storage: Pick<Storage, "getItem" | "setItem">;
  cookie: string;
  setCookie(value: string): void;
  createId(): string;
}

function bridgeCookie(workspaceId: string, maxAge: number, profileId = "josh"): string {
  const value = workspaceId ? `${profileId}:${workspaceId}` : "";
  return `${WORKSPACE_BRIDGE_COOKIE}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; SameSite=Strict; Secure`;
}

function syncWorkspaceBridge(environment: WorkspaceEnvironment, workspaceId: string): void {
  try {
    const profile = resolvePersonalProfile(environment.storage)?.id ?? "none";
    environment.setCookie(bridgeCookie(workspaceId, WORKSPACE_BRIDGE_MAX_AGE_SECONDS, profile));
  } catch {
    // Storage-restricted browsers can still use the active in-memory workspace.
  }
}

export function resolveWorkspaceId(environment: WorkspaceEnvironment): string {
  const handoff = readProfileWorkspaceBridge(environment.cookie);
  if (environment.storage.getItem("lifeos.personal-profile.v1") === null && environment.storage.getItem(WORKSPACE_KEY) === null && handoff) {
    environment.storage.setItem("lifeos.personal-profile.v1", handoff.profileId);
  }
  const profile = resolvePersonalProfile(environment.storage)?.id ?? "none";
  const profileKey = `lifeos.profile-workspace.${profile}.v1`;
  const remembered = environment.storage.getItem(profileKey);
  if (remembered && WORKSPACE_ID_PATTERN.test(remembered)) {
    environment.storage.setItem(WORKSPACE_KEY, remembered);
    syncWorkspaceBridge(environment, remembered);
    return remembered;
  }
  // Only Josh adopts pre-profile data. Never assign it to a different person.
  const existing = profile === "josh" ? environment.storage.getItem(WORKSPACE_KEY) : null;
  if (existing && WORKSPACE_ID_PATTERN.test(existing)) {
    environment.storage.setItem(profileKey, existing);
    syncWorkspaceBridge(environment, existing);
    return existing;
  }

  const bridged = handoff?.profileId === profile ? handoff.workspaceId : null;
  if (bridged && WORKSPACE_ID_PATTERN.test(bridged)) {
    environment.storage.setItem(WORKSPACE_KEY, bridged);
    environment.storage.setItem(profileKey, bridged);
    environment.setCookie(bridgeCookie("", 0));
    return bridged;
  }

  const created = environment.createId();
  environment.storage.setItem(WORKSPACE_KEY, created);
  environment.storage.setItem(profileKey, created);
  syncWorkspaceBridge(environment, created);
  return created;
}

function browserEnvironment(): WorkspaceEnvironment {
  return {
    storage: profileLocalStorage(),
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
    const linked = mountedDeviceLink();
    if (linked && WORKSPACE_ID_PATTERN.test(linked)) {
      syncWorkspaceBridge(browserEnvironment(), linked);
      return linked;
    }
    const resolved = resolveWorkspaceId(browserEnvironment());
    volatileWorkspaceId = resolved;
    return resolved;
  } catch {
    if (volatileWorkspaceId) return volatileWorkspaceId;
    let bridged: string | null = null;
    try {
      const handoff = readProfileWorkspaceBridge(document.cookie);
      bridged = handoff?.profileId === (resolvePersonalProfile(window.localStorage)?.id ?? "none") ? handoff.workspaceId : null;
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
    const raw = window.localStorage;
    const profile = resolvePersonalProfile(raw)?.id ?? "none";
    raw.setItem(`lifeos.profile-workspace.${profile}.v1`, workspaceId);
    raw.setItem(WORKSPACE_KEY, workspaceId);
    syncWorkspaceBridge({ ...environment, storage: raw }, workspaceId);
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
