import { describe, expect, it } from "vitest";
import {
  liquidGlassMotion,
  liquidGlassPixelOffset,
  liquidGlassPosition,
  shouldCancelLiquidGlassGesture,
  shouldStartLiquidGlassScrub,
  smoothLiquidGlassVelocity,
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

  it("converts continuous tab position into a compositor-friendly pixel offset", () => {
    expect(liquidGlassPixelOffset(0, 400, 4)).toBe(0);
    expect(liquidGlassPixelOffset(1.5, 400, 4)).toBe(150);
    expect(liquidGlassPixelOffset(3, 400, 4)).toBe(300);
    expect(liquidGlassPixelOffset(10, 400, 4)).toBe(300);
  });

  it("clamps the lens to the first and last tabs when the finger drifts outside", () => {
    expect(liquidGlassPosition(-100, 0, 400, 4).previewIndex).toBe(0);
    expect(liquidGlassPosition(500, 0, 400, 4).previewIndex).toBe(3);
  });

  it("smooths noisy pointer velocity before deforming the lens", () => {
    expect(smoothLiquidGlassVelocity(0, 1)).toBeCloseTo(0.34);
    expect(smoothLiquidGlassVelocity(1, -1)).toBeCloseTo(0.32);
  });

  it("pulls the glass toward travel while shifting its highlight the other way", () => {
    expect(liquidGlassMotion(0, false)).toEqual({
      stretch: 1,
      skewDegrees: 0,
      squashY: 1,
      highlightShift: 0,
      bulge: 0,
      direction: 0,
    });
    expect(liquidGlassMotion(1, false)).toEqual({
      stretch: 1.08,
      skewDegrees: 1.05,
      squashY: 0.984,
      highlightShift: -7,
      bulge: 0.04,
      direction: 1,
    });
    expect(liquidGlassMotion(10, false)).toEqual({
      stretch: 1.105,
      skewDegrees: 1.7,
      squashY: 0.976,
      highlightShift: -10,
      bulge: 0.055,
      direction: 1,
    });
    expect(liquidGlassMotion(-10, false)).toEqual({
      stretch: 1.105,
      skewDegrees: -1.7,
      squashY: 0.976,
      highlightShift: 10,
      bulge: 0.055,
      direction: -1,
    });
  });

  it("removes optical deformation for reduced-motion users while keeping direct tracking", () => {
    expect(liquidGlassMotion(10, true)).toEqual({
      stretch: 1,
      skewDegrees: 0,
      squashY: 1,
      highlightShift: 0,
      bulge: 0,
      direction: 0,
    });
  });

  it("starts from tiny horizontal thumb intent and yields to clear vertical intent", () => {
    expect(shouldStartLiquidGlassScrub(2.9)).toBe(false);
    expect(shouldStartLiquidGlassScrub(3)).toBe(true);
    expect(shouldCancelLiquidGlassGesture(3, 15)).toBe(true);
    expect(shouldCancelLiquidGlassGesture(18, 15)).toBe(false);
  });
});
