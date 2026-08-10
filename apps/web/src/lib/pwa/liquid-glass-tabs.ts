export const HOLD_TO_SCRUB_MS = 70;
export const HORIZONTAL_SCRUB_THRESHOLD = 3;
export const VERTICAL_CANCEL_THRESHOLD = 14;
export const LIQUID_GLASS_FAST_SPEED = 0.55;

export interface LiquidGlassPosition {
  position: number;
  previewIndex: number;
  leftPercent: number;
}

export interface LiquidGlassMotion {
  stretch: number;
  skewDegrees: number;
  squashY: number;
  highlightShift: number;
  bulge: number;
  direction: -1 | 0 | 1;
}

export interface LiquidGlassDepth {
  magnetizedPosition: number;
  magnetOffsetPixels: number;
  proximity: number;
  iconParallaxX: number;
  refractionX: number;
  neighborShift: number;
  frostOpacity: number;
  shadowBiasX: number;
  auraScale: number;
  auraOpacity: number;
}

export function liquidGlassPosition(
  clientX: number,
  left: number,
  width: number,
  itemCount: number,
): LiquidGlassPosition {
  const safeCount = Math.max(1, Math.floor(itemCount));
  const position = Math.max(
    0,
    Math.min(safeCount - 1, ((clientX - left) / Math.max(1, width)) * safeCount - 0.5),
  );
  return {
    position,
    previewIndex: Math.max(0, Math.min(safeCount - 1, Math.round(position))),
    leftPercent: position * (100 / safeCount),
  };
}

export function liquidGlassPixelOffset(position: number, width: number, itemCount: number): number {
  const safeCount = Math.max(1, Math.floor(itemCount));
  return Math.max(0, Math.min(safeCount - 1, position)) * (Math.max(0, width) / safeCount);
}

export function smoothLiquidGlassVelocity(previous: number, next: number): number {
  if (!Number.isFinite(previous)) return Number.isFinite(next) ? next : 0;
  if (!Number.isFinite(next)) return previous;
  return previous * 0.66 + next * 0.34;
}

export function liquidGlassMotion(velocityX: number, reduceMotion: boolean): LiquidGlassMotion {
  if (reduceMotion) {
    return {
      stretch: 1,
      skewDegrees: 0,
      squashY: 1,
      highlightShift: 0,
      bulge: 0,
      direction: 0,
    };
  }

  const speed = Math.abs(velocityX);
  const direction: -1 | 0 | 1 = velocityX > 0.08 ? 1 : velocityX < -0.08 ? -1 : 0;
  const highlightShift = velocityX === 0
    ? 0
    : Math.max(-10, Math.min(10, velocityX * -7));

  return {
    stretch: 1 + Math.min(0.105, speed * 0.08),
    skewDegrees: Math.max(-1.7, Math.min(1.7, velocityX * 1.05)),
    squashY: 1 - Math.min(0.024, speed * 0.016),
    highlightShift,
    bulge: Math.min(0.055, speed * 0.04),
    direction,
  };
}

export function liquidGlassDepth(
  position: number,
  previewIndex: number,
  width: number,
  itemCount: number,
  velocityX: number,
  reduceMotion: boolean,
): LiquidGlassDepth {
  const safeCount = Math.max(1, Math.floor(itemCount));
  const safeWidth = Math.max(1, width);
  const tabWidth = safeWidth / safeCount;
  const clampedPosition = Math.max(0, Math.min(safeCount - 1, position));
  const clampedPreview = Math.max(0, Math.min(safeCount - 1, previewIndex));
  const centerDeltaPixels = (clampedPreview - clampedPosition) * tabWidth;
  const proximity = Math.max(0, 1 - Math.min(1, Math.abs(centerDeltaPixels) / Math.max(1, tabWidth * 0.5)));

  if (reduceMotion) {
    return {
      magnetizedPosition: clampedPosition,
      magnetOffsetPixels: 0,
      proximity: 0,
      iconParallaxX: 0,
      refractionX: 0,
      neighborShift: 0,
      frostOpacity: 1,
      shadowBiasX: 0,
      auraScale: 1.1,
      auraOpacity: 0.34,
    };
  }

  const magnetOffsetPixels = Math.max(
    -1.8,
    Math.min(1.8, centerDeltaPixels * 0.14 * proximity * proximity),
  );
  const magnetizedPosition = Math.max(
    0,
    Math.min(safeCount - 1, clampedPosition + magnetOffsetPixels / tabWidth),
  );
  const speed = Math.abs(velocityX);

  return {
    magnetizedPosition,
    magnetOffsetPixels,
    proximity,
    iconParallaxX: Math.max(-1.1, Math.min(1.1, velocityX * -0.55)),
    refractionX: Math.max(-0.7, Math.min(0.7, velocityX * -0.3)),
    neighborShift: Math.min(1.15, proximity * 1.15),
    frostOpacity: Math.max(0.78, 1 - speed * 0.14),
    shadowBiasX: Math.max(-1.4, Math.min(1.4, velocityX * -0.75)),
    auraScale: 1.1 + proximity * 0.05,
    auraOpacity: 0.3 + proximity * 0.18,
  };
}

export function shouldSimplifyLiquidGlass(velocityX: number, reduceMotion: boolean): boolean {
  return !reduceMotion && Math.abs(velocityX) >= LIQUID_GLASS_FAST_SPEED;
}

export function shouldStartLiquidGlassScrub(deltaX: number): boolean {
  return Math.abs(deltaX) >= HORIZONTAL_SCRUB_THRESHOLD;
}

export function shouldCancelLiquidGlassGesture(deltaX: number, deltaY: number): boolean {
  return Math.abs(deltaY) > VERTICAL_CANCEL_THRESHOLD
    && Math.abs(deltaY) > Math.abs(deltaX) * 1.2;
}
