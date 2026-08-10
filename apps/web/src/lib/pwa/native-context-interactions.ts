import { latestProjectedDistance, resistedTaskSwipe } from "./native-touch-gestures";

export type SessionSwipeAction = "primary" | "move" | null;

export const LONG_PRESS_ARM_MS = 72;
export const LONG_PRESS_DELAY_MS = 420;
export const LONG_PRESS_CANCEL_PX = 10;

export function shouldCancelLongPress(
  dx: number,
  dy: number,
  tolerance = LONG_PRESS_CANCEL_PX,
): boolean {
  return Math.hypot(dx, dy) >= tolerance;
}

export function sessionSwipeAction(
  dx: number,
  velocityX: number,
  hasPrimary: boolean,
  hasMove: boolean,
): SessionSwipeAction {
  const projected = latestProjectedDistance(dx, velocityX, 115);
  if (hasPrimary && projected >= 66) return "primary";
  if (hasMove && projected <= -66) return "move";
  return null;
}

export function resistedSessionSwipe(
  distance: number,
  hasPrimary: boolean,
  hasMove: boolean,
): number {
  if (distance > 0 && !hasPrimary) return distance * 0.14;
  if (distance < 0 && !hasMove) return distance * 0.14;
  return resistedTaskSwipe(distance);
}

export function contextMenuPosition(
  anchorX: number,
  anchorY: number,
  viewportWidth: number,
  viewportHeight: number,
  actionCount: number,
): { left: number; top: number; width: number } {
  const margin = 12;
  const width = Math.min(236, Math.max(180, viewportWidth - margin * 2));
  const height = 48 + Math.max(1, actionCount) * 46 + 8;
  const maxLeft = Math.max(margin, viewportWidth - width - margin);
  const left = Math.min(maxLeft, Math.max(margin, anchorX - width / 2));
  const below = anchorY + 16;
  const top = below + height <= viewportHeight - margin
    ? below
    : Math.max(margin, anchorY - height - 16);

  return { left, top, width };
}
