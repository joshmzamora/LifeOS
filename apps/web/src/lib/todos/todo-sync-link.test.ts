import { describe, expect, it } from "vitest";
import { makeTodoSyncLink, readTodoSyncInput, TODO_SYNC_LINK_PARAM } from "./todo-sync-link";

describe("no-login cross-device To Do link", () => {
  const origin = "https://lifeos.example";
  const code = "lifeos1:josh:workspace_12345678";

  it("creates an origin-locked settings link", () => {
    const link = makeTodoSyncLink(origin, code);
    const url = new URL(link);
    expect(url.origin).toBe(origin);
    expect(url.searchParams.get("view")).toBe("settings");
    expect(url.searchParams.get(TODO_SYNC_LINK_PARAM)).toBe(code);
    expect(readTodoSyncInput(link, origin)).toBe(code);
    expect(readTodoSyncInput(code, origin)).toBe(code);
  });

  it("refuses links from different sites or paths", () => {
    const link = makeTodoSyncLink(origin, code);
    expect(readTodoSyncInput(link.replace(origin, "https://phishing.example"), origin)).toBeNull();
    expect(readTodoSyncInput(link.replace(origin + "/", origin + "/something/"), origin)).toBeNull();
    expect(readTodoSyncInput("not a link", origin)).toBeNull();
  });

  it("rejects malformed codes at share time", () => {
    expect(() => makeTodoSyncLink(origin, "lifeos1:josh:bad")).toThrow();
    expect(() => makeTodoSyncLink(origin, "lifeos1:none:workspace_12345678")).toThrow();
  });
});
