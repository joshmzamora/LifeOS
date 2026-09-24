import { describe, expect, it } from "vitest";
import { resolveView } from "./use-app-navigation";

describe("main navigation restoration", () => {
  it("restores each current destination", () => {
    for (const view of ["week", "upcoming", "todo", "roommates", "utd", "more", "settings"]) expect(resolveView(view)).toBe(view);
  });
  it("migrates old destinations into the current navigation", () => {
    expect(resolveView("campus")).toBe("utd");
    expect(resolveView("gym")).toBe("roommates");
    expect(resolveView("today")).toBe("week");
    for (const view of ["track", "inbox"]) expect(resolveView(view)).toBe("todo");
  });
  it("handles absent or corrupt session values", () => {
    for (const view of [null, undefined, "", "unknown", {}, 1]) expect(resolveView(view)).toBe("week");
  });
});
