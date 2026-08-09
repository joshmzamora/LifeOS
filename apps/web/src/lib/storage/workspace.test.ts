import { describe, expect, it } from "vitest";
import { resolveWorkspaceId } from "./workspace";

function createStorage(initial?: string) {
  const values = new Map<string, string>();
  if (initial) values.set("lifeos.workspace", initial);
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
}

describe("workspace installation handoff", () => {
  it("keeps an existing workspace available for iOS installation", () => {
    const workspaceId = "workspace_12345678901234567890";
    const cookies: string[] = [];

    expect(resolveWorkspaceId({
      storage: createStorage(workspaceId),
      cookie: "",
      setCookie: (value) => cookies.push(value),
      createId: () => "unused_workspace_1234567890",
    })).toBe(workspaceId);

    expect(cookies[0]).toContain(`lifeos_workspace_bridge=${workspaceId}`);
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
});
