import { describe, expect, it } from "vitest";
import {
  liquidGlassDepth,
  liquidGlassMotion,
  liquidGlassPixelOffset,
  liquidGlassPosition,
  shouldCancelLiquidGlassGesture,
  shouldSimplifyLiquidGlass,
  shouldStartLiquidGlassScrub,
  smoothLiquidGlassVelocity,
} from "./liquid-glass-tabs";

describe("liquid glass tab scrubbing", () => {
  it("tracks continuously between four equal tab centers", () => {
    expect(liquidGlassPosition(50, 0, 400, 4)).toEqual({ position: 0, previewIndex: 0, leftPercent: 0 });
    expect(liquidGlassPosition(200, 0, 400, 4)).toEqual({ position: 1.5, previewIndex: 2, leftPercent: 37.5 });
    expect(liquidGlassPosition(350, 0, 400, 4)).toEqual({ position: 3, previewIndex: 3, leftPercent: 75 });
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
  });

  it("adds subtle magnetism, parallax, clarity, and neighbor elasticity near tab centers", () => {
    const depth = liquidGlassDepth(1.2, 1, 400, 4, 1, false);
    expect(depth.proximity).toBeCloseTo(0.6);
    expect(depth.magnetOffsetPixels).toBeCloseTo(-1.008);
    expect(depth.magnetizedPosition).toBeCloseTo(1.18992);
    expect(depth.iconParallaxX).toBeCloseTo(-0.55);
    expect(depth.refractionX).toBeCloseTo(-0.3);
    expect(depth.neighborShift).toBeCloseTo(0.69);
    expect(depth.frostOpacity).toBeCloseTo(0.86);
    expect(depth.shadowBiasX).toBeCloseTo(-0.75);
    expect(depth.auraScale).toBeCloseTo(1.13);
    expect(depth.auraOpacity).toBeCloseTo(0.408);
  });

  it("does not magnetize at a tab boundary and clamps depth effects", () => {
    const boundary = liquidGlassDepth(1.5, 2, 400, 4, 10, false);
    expect(boundary.proximity).toBe(0);
    expect(boundary.magnetOffsetPixels).toBe(0);
    expect(boundary.magnetizedPosition).toBe(1.5);
    expect(boundary.iconParallaxX).toBe(-1.1);
    expect(boundary.refractionX).toBe(-0.7);
    expect(boundary.frostOpacity).toBe(0.78);
    expect(boundary.shadowBiasX).toBe(-1.4);
  });

  it("switches rich optics out of the hot path only at fast thumb speeds", () => {
    expect(shouldSimplifyLiquidGlass(0.54, false)).toBe(false);
    expect(shouldSimplifyLiquidGlass(0.55, false)).toBe(true);
    expect(shouldSimplifyLiquidGlass(-0.8, false)).toBe(true);
    expect(shouldSimplifyLiquidGlass(10, true)).toBe(false);
  });

  it("removes optical deformation and depth motion for reduced-motion users", () => {
    expect(liquidGlassMotion(10, true)).toEqual({
      stretch: 1,
      skewDegrees: 0,
      squashY: 1,
      highlightShift: 0,
      bulge: 0,
      direction: 0,
    });
    expect(liquidGlassDepth(1.2, 1, 400, 4, 10, true)).toEqual({
      magnetizedPosition: 1.2,
      magnetOffsetPixels: 0,
      proximity: 0,
      iconParallaxX: 0,
      refractionX: 0,
      neighborShift: 0,
      frostOpacity: 1,
      shadowBiasX: 0,
      auraScale: 1.1,
      auraOpacity: 0.34,
    });
  });

  it("starts from tiny horizontal thumb intent and yields to clear vertical intent", () => {
    expect(shouldStartLiquidGlassScrub(2.9)).toBe(false);
    expect(shouldStartLiquidGlassScrub(3)).toBe(true);
    expect(shouldCancelLiquidGlassGesture(3, 15)).toBe(true);
    expect(shouldCancelLiquidGlassGesture(18, 15)).toBe(false);
  });
});
