import { describe, expect, it } from "vitest";
import { makeTodoDeviceLinkCode, parseTodoDeviceLinkCode, profileTodoRoute } from "./profile-todos-routing";
describe("profile task routing", () => {
  it("requires a matching profile and valid workspace for device linking", () => {
    const code = makeTodoDeviceLinkCode("josh", "workspace_12345678");
    expect(code).toBe("lifeos1:josh:workspace_12345678");
    expect(parseTodoDeviceLinkCode(code!, "josh")).toBe("workspace_12345678");
    expect(parseTodoDeviceLinkCode(code!, "joel")).toBeNull();
    expect(parseTodoDeviceLinkCode("lifeos1:josh:short", "josh")).toBeNull();
    expect(parseTodoDeviceLinkCode("lifeos1:josh:workspace_12345678?x", "josh")).toBeNull();
    expect(makeTodoDeviceLinkCode("none", "workspace_12345678")).toBeNull();
  });

  it("routes HTTP and WebSocket traffic to the same profile workspace", () => {
    for (const profile of ["josh", "joel", "arav"]) {
      const workspace = `${profile}_workspace_12345678`;
      const http = new Request("https://lifeos.test/api/shared-todos", { headers: { "x-lifeos-workspace": workspace, "x-lifeos-profile": profile } });
      const live = new Request(`https://lifeos.test/api/shared-todos/live?workspace=${workspace}&profile=${profile}`);
      expect(profileTodoRoute(http)).toEqual({ workspaceId: workspace, importJosh: profile === "josh" });
      expect(profileTodoRoute(live, true)).toEqual(profileTodoRoute(http));
    }
  });
  it("rejects missing or malformed scope rather than falling back to a global list", () => {
    expect(profileTodoRoute(new Request("https://lifeos.test/api/shared-todos"))).toBeNull();
    expect(profileTodoRoute(new Request("https://lifeos.test/api/shared-todos/live?workspace=bad&profile=joel"), true)).toBeNull();
    expect(profileTodoRoute(new Request("https://lifeos.test/api/shared-todos/live?workspace=workspace_12345&profile=unknown"), true)).toBeNull();
  });
});
