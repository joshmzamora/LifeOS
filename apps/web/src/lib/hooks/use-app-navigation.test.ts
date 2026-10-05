import { describe, expect, it } from "vitest";
import { resolveUtdTab, resolveView } from "./use-app-navigation";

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
  it("opens Dining by default and restores only valid campus tabs", () => {
    for (const value of [null, undefined, "", "unknown", {}, 1]) expect(resolveUtdTab(value)).toBe("dining");
    for (const value of ["gym", "hours", "dining"]) expect(resolveUtdTab(value)).toBe(value);
  });
});
