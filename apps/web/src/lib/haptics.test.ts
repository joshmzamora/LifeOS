// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hapticKindForControl, isStationaryTap, isTouchFeedbackEnabled, playHaptic, setTouchFeedbackEnabled, touchActionTarget } from "./haptics";

const initialVibrate = Object.getOwnPropertyDescriptor(navigator, "vibrate");
let vibrate: ReturnType<typeof vi.fn>;
beforeEach(() => {
  localStorage.clear();
  vibrate = vi.fn().mockReturnValue(true);
  Object.defineProperty(navigator, "vibrate", { configurable: true, value: vibrate });
});
afterEach(() => {
  if (initialVibrate) Object.defineProperty(navigator, "vibrate", initialVibrate);
  else Reflect.deleteProperty(navigator, "vibrate");
  document.body.replaceChildren();
});
describe("touch feedback", () => {
  it("can be disabled on this device", () => {
    expect(isTouchFeedbackEnabled()).toBe(true);
    expect(playHaptic("selection")).toBe(true);
    expect(vibrate).toHaveBeenCalledWith(12);
    setTouchFeedbackEnabled(false);
    expect(playHaptic("success")).toBe(false);
    expect(vibrate).toHaveBeenCalledTimes(1);
    setTouchFeedbackEnabled(true);
    expect(playHaptic("success")).toBe(true);
    expect(vibrate).toHaveBeenCalledWith([15, 35, 22]);
  });
  it("is safe on browsers with no vibration API", () => {
    Reflect.deleteProperty(navigator, "vibrate");
    expect(playHaptic()).toBe(false);
  });
  it("respects disabled and manually managed controls", () => {
    document.body.innerHTML = '<div data-lifeos-haptic="manual"><button id="nav">Nav</button></div><button disabled id="off">Off</button><button data-lifeos-haptic="success"><span id="check">Done</span></button>';
    expect(hapticKindForControl(touchActionTarget(document.querySelector("#nav"))!)).toBeNull();
    expect(touchActionTarget(document.querySelector("#off"))).toBeNull();
    expect(hapticKindForControl(touchActionTarget(document.querySelector("#check"))!)).toBe("success");
    expect(touchActionTarget(document.body)).toBeNull();
  });
  it("rejects swipes, scrolls and long presses", () => {
    const start = { x: 120, y: 400, time: 100 };
    expect(isStationaryTap(start, { x: 124, y: 402, time: 180 })).toBe(true);
    expect(isStationaryTap(start, { x: 170, y: 400, time: 180 })).toBe(false);
    expect(isStationaryTap(start, { x: 120, y: 400, time: 900 })).toBe(false);
  });
});
