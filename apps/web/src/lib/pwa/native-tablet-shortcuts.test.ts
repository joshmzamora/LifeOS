import { describe, expect, it } from "vitest";
import { isNativeTabletViewport, resolveNativeTabletShortcut } from "./native-tablet-shortcuts";

describe("native tablet shortcuts", () => {
  it("detects touch-capable tablet viewport widths", () => {
    expect(isNativeTabletViewport(768, 5)).toBe(true);
    expect(isNativeTabletViewport(1366, 5)).toBe(true);
    expect(isNativeTabletViewport(720, 5)).toBe(false);
    expect(isNativeTabletViewport(1024, 0)).toBe(false);
  });

  it("maps command/control navigation shortcuts", () => {
    const base = { metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, editable: false };
    expect(resolveNativeTabletShortcut({ ...base, key: "1" })).toEqual({ kind: "view", index: 0 });
    expect(resolveNativeTabletShortcut({ ...base, key: "2" })).toEqual({ kind: "view", index: 1 });
    expect(resolveNativeTabletShortcut({ ...base, key: "5" })).toEqual({ kind: "view", index: 4 });
    expect(resolveNativeTabletShortcut({ ...base, key: "," })).toEqual({ kind: "view", index: 4 });
    expect(resolveNativeTabletShortcut({ ...base, key: "n" })).toEqual({ kind: "new" });
  });

  it("supports control-key tablet keyboards without stealing text editing", () => {
    const control = { metaKey: false, ctrlKey: true, altKey: false, shiftKey: false, editable: false };
    expect(resolveNativeTabletShortcut({ ...control, key: "3" })).toEqual({ kind: "view", index: 2 });
    expect(resolveNativeTabletShortcut({ ...control, key: "n", editable: true })).toBeNull();
    expect(resolveNativeTabletShortcut({ ...control, key: "4", shiftKey: true })).toBeNull();
  });
});
