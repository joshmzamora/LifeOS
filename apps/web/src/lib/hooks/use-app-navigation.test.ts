import { describe, expect, it } from "vitest";
import { readSource } from "@/test/read-source";
import { resolveUtdTab, resolveView } from "./use-app-navigation";

describe("main navigation restoration", () => {
  it("restores each current destination", () => {
    for (const view of ["upcoming", "todo", "roommates", "utd", "settings"]) expect(resolveView(view)).toBe(view);
  });
  it("migrates old destinations into the current navigation", () => {
    expect(resolveView("campus")).toBe("utd");
    expect(resolveView("gym")).toBe("roommates");
    expect(resolveView("today")).toBe("upcoming");
    expect(resolveView("more")).toBe("upcoming");
    for (const view of ["track", "inbox"]) expect(resolveView(view)).toBe("todo");
  });
  it("handles absent or corrupt session values", () => {
    for (const view of [null, undefined, "", "unknown", {}, 1]) expect(resolveView(view)).toBe("upcoming");
  });
  it("opens legacy My Calendar links on Calendar", () => {
    expect(resolveView("week")).toBe("upcoming");
  });
  it("supports UTD shortcuts while the UTD screen is already active", () => {
    const source = readSource(import.meta.url, "./use-app-navigation.ts");
    expect(source).toContain("const isSameView = view === current.current");
    expect(source).toContain('view !== "utd" || !utdSection');
    expect(source).toContain('if (view === "utd") window.dispatchEvent(new Event("lifeos:utd-route"))');
  });
  it("opens Dining by default and restores only valid campus tabs", () => {
    for (const value of [null, undefined, "", "unknown", {}, 1]) expect(resolveUtdTab(value)).toBe("dining");
    for (const value of ["gym", "hours", "dining"]) expect(resolveUtdTab(value)).toBe(value);
  });
});
