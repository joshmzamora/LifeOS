import { describe, expect, it } from "vitest";
import {
  contextMenuPosition,
  resistedSessionSwipe,
  sessionSwipeAction,
  shouldCancelLongPress,
} from "./native-context-interactions";

describe("native context interaction math", () => {
  it("keeps a stationary hold armed while cancelling once the finger meaningfully moves", () => {
    expect(shouldCancelLongPress(3, 4)).toBe(false);
    expect(shouldCancelLongPress(8, 7)).toBe(true);
  });

  it("maps committed-session swipes only to actions that actually exist", () => {
    expect(sessionSwipeAction(70, 0, true, true)).toBe("primary");
    expect(sessionSwipeAction(-70, 0, true, true)).toBe("move");
    expect(sessionSwipeAction(-70, 0, true, false)).toBeNull();
    expect(sessionSwipeAction(26, 0.4, true, true)).toBe("primary");
  });

  it("heavily resists swiping toward an unavailable committed-session action", () => {
    expect(resistedSessionSwipe(70, false, true)).toBeCloseTo(9.8);
    expect(resistedSessionSwipe(-70, true, false)).toBeCloseTo(-9.8);
    expect(resistedSessionSwipe(70, true, true)).toBe(70);
  });

  it("keeps the glass context menu inside the visible viewport", () => {
    expect(contextMenuPosition(8, 50, 390, 844, 3)).toEqual({ left: 12, top: 66, width: 236 });
    const nearBottom = contextMenuPosition(382, 810, 390, 844, 4);
    expect(nearBottom.left).toBe(142);
    expect(nearBottom.top).toBeGreaterThanOrEqual(12);
    expect(nearBottom.top).toBeLessThan(810);
  });
});
