import { describe, expect, it } from "vitest";
import {
  JOSH_SHARED_TODO_WORKSPACE, LINKED_TODO_WORKSPACE_KEY, activeTodoWorkspaceId,
  profileTodoRoute, sharedTodoWorkspaceForProfile,
} from "./profile-todos-routing";

describe("original cross-device Josh task sync", () => {
  it("routes all Josh devices to the exact same September shared list", () => {
    const desktop = new Request("https://lifeos.test/api/shared-todos", { headers: {
      "x-lifeos-workspace": "computer_12345678", "x-lifeos-profile": "josh",
    } });
    const phone = new Request("https://lifeos.test/api/shared-todos/live?workspace=phone_12345678&profile=josh");
    expect(profileTodoRoute(desktop)).toEqual({
      workspaceId: JOSH_SHARED_TODO_WORKSPACE, sourceWorkspaceId: "computer_12345678", importJosh: false,
    });
    expect(profileTodoRoute(phone, true)).toEqual({
      workspaceId: JOSH_SHARED_TODO_WORKSPACE, sourceWorkspaceId: "phone_12345678", importJosh: false,
    });
    expect(sharedTodoWorkspaceForProfile("josh", "phone_12345678")).toBe(JOSH_SHARED_TODO_WORKSPACE);
    expect(profileTodoRoute(new Request("https://lifeos.test/api/shared-todos", { headers: {
      "x-lifeos-workspace": JOSH_SHARED_TODO_WORKSPACE, "x-lifeos-profile": "josh",
    } }))).toEqual({ workspaceId: JOSH_SHARED_TODO_WORKSPACE, sourceWorkspaceId: null, importJosh: false });
  });

  it("keeps other profiles' tasks isolated in their own workspaces", () => {
    for (const profile of ["joel", "arav", "none"]) {
      const workspace = `${profile}_workspace_12345678`;
      expect(profileTodoRoute(new Request("https://lifeos.test/api/shared-todos", {
        headers: { "x-lifeos-workspace": workspace, "x-lifeos-profile": profile },
      }))).toEqual({ workspaceId: workspace, sourceWorkspaceId: null, importJosh: false });
      expect(sharedTodoWorkspaceForProfile(profile, workspace)).toBe(workspace);
    }
  });

  it("retains a previously linked list as the source for automatic recovery", () => {
    const store = new Map([[LINKED_TODO_WORKSPACE_KEY, "previous_shared_workspace_12345"]]);
    const previous = activeTodoWorkspaceId({ getItem: key => store.get(key) ?? null }, "calendar_workspace_12345678");
    expect(previous).toBe("previous_shared_workspace_12345");
    expect(sharedTodoWorkspaceForProfile("josh", previous)).toBe(JOSH_SHARED_TODO_WORKSPACE);
  });

  it("rejects missing or malformed workspace IDs instead of opening a global anonymous route", () => {
    expect(profileTodoRoute(new Request("https://lifeos.test/api/shared-todos"))).toBeNull();
    expect(profileTodoRoute(new Request("https://lifeos.test/api/shared-todos/live?workspace=bad&profile=josh"), true)).toBeNull();
    expect(profileTodoRoute(new Request("https://lifeos.test/api/shared-todos/live?workspace=workspace_12345&profile=unknown"), true)).toBeNull();
  });
});
