import { afterEach, describe, expect, it, vi } from "vitest";
import { getWorkspaceId, resolveWorkspaceId, setWorkspaceId } from "./workspace";

function createStorage(initial?: string) {
  const values = new Map<string, string>();
  if (initial) values.set("lifeos.workspace", initial);
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("workspace installation handoff", () => {
  it("reuses the install cookie during startup but follows workspace changes immediately", () => {
    const storage = createStorage("original_workspace");
    storage.setItem("lifeos.personal-profile.v1", "joel");
    storage.setItem("lifeos.profile-workspace.joel.v1", "original_workspace");
    const read = vi.fn(() => "");
    const write = vi.fn();
    vi.stubGlobal("document", Object.defineProperty({}, "cookie", { get: read, set: write }));
    vi.stubGlobal("window", { localStorage: storage, location: { protocol: "https:" } });
    expect(getWorkspaceId()).toBe("original_workspace");
    read.mockClear();
    for (let index = 0; index < 20; index++) expect(getWorkspaceId()).toBe("original_workspace");
    expect(read).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledTimes(1);
    storage.setItem("lifeos.profile-workspace.joel.v1", "restored_workspace");
    expect(getWorkspaceId()).toBe("restored_workspace");
    expect(write).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenLastCalledWith(expect.stringContaining("joel%3Arestored_workspace"));
  });

  it("uses the selected profile's remembered workspace without importing Josh's workspace", () => {
    const storage = createStorage("other_workspace_12345678901234567890");
    storage.setItem("lifeos.personal-profile.v1", "joel");
    storage.setItem("lifeos.profile-workspace.josh.v1", "josh_workspace_12345678901234567890");
    storage.setItem("lifeos.profile-workspace.joel.v1", "joel_workspace_12345678901234567890");
    vi.stubGlobal("window", { localStorage: storage, location: { protocol: "https:" } });
    vi.stubGlobal("document", { cookie: "" });

    expect(getWorkspaceId()).toBe("joel_workspace_12345678901234567890");
    expect(storage.getItem("lifeos.workspace")).toBe("joel_workspace_12345678901234567890");
    expect(storage.getItem("lifeos.profile-workspace.josh.v1")).toBe("josh_workspace_12345678901234567890");
  });

  it("creates a separate workspace for a new profile instead of adopting Josh's data or bridge", () => {
    const storage = createStorage("josh_workspace_1234567890");
    storage.setItem("lifeos.personal-profile.v1", "arav");
    expect(resolveWorkspaceId({ storage, cookie: "lifeos_workspace_bridge=josh_workspace_1234567890", setCookie() {}, createId: () => "arav_workspace_1234567890" })).toBe("arav_workspace_1234567890");
    expect(storage.getItem("lifeos.profile-workspace.arav.v1")).toBe("arav_workspace_1234567890");
  });

  it("keeps an existing workspace available for iOS installation", () => {
    const workspaceId = "workspace_12345678901234567890";
    const cookies: string[] = [];

    expect(resolveWorkspaceId({
      storage: createStorage(workspaceId),
      cookie: "",
      setCookie: (value) => cookies.push(value),
      createId: () => "unused_workspace_1234567890",
    })).toBe(workspaceId);

    expect(cookies[0]).toContain(`lifeos_workspace_bridge=josh%3A${workspaceId}`);
    expect(cookies[0]).toContain("SameSite=Strict");
    expect(cookies[0]).toContain("Secure");
  });

  it("adopts a workspace cookie copied into an installed iOS web app", () => {
    const workspaceId = "workspace_12345678901234567890";
    const storage = createStorage();
    const cookies: string[] = [];

    expect(resolveWorkspaceId({
      storage,
      cookie: `other=value; lifeos_workspace_bridge=${workspaceId}`,
      setCookie: (value) => cookies.push(value),
      createId: () => "unused_workspace_1234567890",
    })).toBe(workspaceId);

    expect(storage.getItem("lifeos.workspace")).toBe(workspaceId);
    expect(cookies[0]).toContain("Max-Age=0");
  });

  it("carries Joel's profile along with the workspace when installing from Safari", () => {
    const storage = createStorage();
    expect(resolveWorkspaceId({ storage, cookie: "lifeos_workspace_bridge=joel%3Ajoel_workspace_123456", setCookie() {}, createId: () => "unused_workspace_12345" })).toBe("joel_workspace_123456");
    expect(storage.getItem("lifeos.personal-profile.v1")).toBe("joel");
    expect(storage.getItem("lifeos.profile-workspace.joel.v1")).toBe("joel_workspace_123456");
    expect(storage.getItem("lifeos.profile-workspace.josh.v1")).toBeNull();
  });

  it("never adopts another person's installation bridge for an explicitly selected profile", () => {
    const storage = createStorage();
    storage.setItem("lifeos.personal-profile.v1", "arav");
    expect(resolveWorkspaceId({ storage, cookie: "lifeos_workspace_bridge=joel%3Ajoel_workspace_123456", setCookie() {}, createId: () => "arav_workspace_123456" })).toBe("arav_workspace_123456");
  });

  it("creates and bridges a new workspace when no recovery value exists", () => {
    const workspaceId = "new_workspace_12345678901234567890";
    const storage = createStorage();
    const cookies: string[] = [];

    expect(resolveWorkspaceId({
      storage,
      cookie: "lifeos_workspace_bridge=invalid",
      setCookie: (value) => cookies.push(value),
      createId: () => workspaceId,
    })).toBe(workspaceId);

    expect(storage.getItem("lifeos.workspace")).toBe(workspaceId);
    expect(cookies[0]).toContain(workspaceId);
  });

  it("keeps a restored workspace active when local storage and cookies are blocked", () => {
    const workspaceId = "workspace_12345678901234567890";
    const blockedStorage = {
      getItem: () => { throw new Error("storage blocked"); },
      setItem: () => { throw new Error("storage blocked"); },
    };
    const blockedDocument = {} as Document;
    Object.defineProperty(blockedDocument, "cookie", {
      configurable: true,
      get: () => { throw new Error("cookies blocked"); },
      set: () => { throw new Error("cookies blocked"); },
    });

    vi.stubGlobal("window", {
      localStorage: blockedStorage,
      location: { protocol: "https:" },
    });
    vi.stubGlobal("document", blockedDocument);

    expect(() => setWorkspaceId(workspaceId)).not.toThrow();
    expect(getWorkspaceId()).toBe(workspaceId);
  });
});
