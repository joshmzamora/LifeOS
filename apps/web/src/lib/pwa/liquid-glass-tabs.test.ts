import { describe, expect, it } from "vitest";
import {
  liquidGlassMotion,
  liquidGlassPosition,
  shouldCancelLiquidGlassGesture,
  shouldStartLiquidGlassScrub,
} from "./liquid-glass-tabs";

describe("liquid glass tab scrubbing", () => {
  it("tracks continuously between four equal tab centers", () => {
    expect(liquidGlassPosition(50, 0, 400, 4)).toEqual({
      position: 0,
      previewIndex: 0,
      leftPercent: 0,
    });
    expect(liquidGlassPosition(200, 0, 400, 4)).toEqual({
      position: 1.5,
      previewIndex: 2,
      leftPercent: 37.5,
    });
    expect(liquidGlassPosition(350, 0, 400, 4)).toEqual({
      position: 3,
      previewIndex: 3,
      leftPercent: 75,
    });
  });

  it("clamps the lens to the first and last tabs when the finger drifts outside", () => {
    expect(liquidGlassPosition(-100, 0, 400, 4).previewIndex).toBe(0);
    expect(liquidGlassPosition(500, 0, 400, 4).previewIndex).toBe(3);
  });

  it("adds restrained stretch and skew from horizontal finger velocity", () => {
    expect(liquidGlassMotion(0, false)).toEqual({ stretch: 1, skewDegrees: 0 });
    expect(liquidGlassMotion(1, false)).toEqual({ stretch: 1.12, skewDegrees: 1.8 });
    expect(liquidGlassMotion(10, false)).toEqual({ stretch: 1.17, skewDegrees: 2.8 });
    expect(liquidGlassMotion(-10, false)).toEqual({ stretch: 1.17, skewDegrees: -2.8 });
  });

  it("removes deformation for reduced-motion users while keeping direct tracking", () => {
    expect(liquidGlassMotion(10, true)).toEqual({ stretch: 1, skewDegrees: 0 });
  });

  it("starts from horizontal intent and yields to clear vertical intent", () => {
    expect(shouldStartLiquidGlassScrub(5)).toBe(false);
    expect(shouldStartLiquidGlassScrub(6)).toBe(true);
    expect(shouldCancelLiquidGlassGesture(3, 15)).toBe(true);
    expect(shouldCancelLiquidGlassGesture(18, 15)).toBe(false);
  });
});
