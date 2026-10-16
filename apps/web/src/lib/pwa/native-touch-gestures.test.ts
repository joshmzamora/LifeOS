import { describe, expect, it } from "vitest";
import {
  gestureIntent,
  resistedTaskSwipe,
  shouldCommitEdgeBack,
  taskSwipeAction,
} from "./native-touch-gestures";

describe("native touch gesture math", () => {
  it("waits for intent and gives vertical scrolling priority when appropriate", () => {
    expect(gestureIntent(5, 2)).toBe("pending");
    expect(gestureIntent(18, 4)).toBe("horizontal");
    expect(gestureIntent(8, 20)).toBe("vertical");
  });

  it("adds resistance after the task quick-action reveal width", () => {
    expect(resistedTaskSwipe(60)).toBe(60);
    expect(resistedTaskSwipe(100)).toBeCloseTo(90.16);
    expect(resistedTaskSwipe(-120)).toBeCloseTo(-93.76);
  });

  it("commits an edge back gesture from sufficient distance or forward velocity", () => {
    expect(shouldCommitEdgeBack(110, 0, 390)).toBe(true);
    expect(shouldCommitEdgeBack(45, 0.45, 390)).toBe(true);
    expect(shouldCommitEdgeBack(35, 0.05, 390)).toBe(false);
    expect(shouldCommitEdgeBack(-120, 1, 390)).toBe(false);
  });

  it("maps projected task swipes to safe direct actions", () => {
    expect(taskSwipeAction(70, 0)).toBe("toggle");
    expect(taskSwipeAction(28, 0.4)).toBe("toggle");
    expect(taskSwipeAction(-70, 0)).toBe("edit");
    expect(taskSwipeAction(-24, -0.4)).toBe("edit");
    expect(taskSwipeAction(22, 0.05)).toBeNull();
  });
});
