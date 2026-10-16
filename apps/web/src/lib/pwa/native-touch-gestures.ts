export type GestureIntent = "pending" | "horizontal" | "vertical";
export type TaskSwipeAction = "toggle" | "edit" | null;

export const EDGE_BACK_START_PX = 26;
export const GESTURE_LOCK_PX = 10;
export const TASK_SWIPE_LIMIT_PX = 88;

export function gestureIntent(dx: number, dy: number, threshold = GESTURE_LOCK_PX): GestureIntent {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < threshold) return "pending";
  return Math.abs(dx) > Math.abs(dy) * 1.18 ? "horizontal" : "vertical";
}

export function latestProjectedDistance(distance: number, velocity: number, horizonMs: number): number {
  return distance + velocity * horizonMs;
}

export function resistedTaskSwipe(distance: number, limit = TASK_SWIPE_LIMIT_PX): number {
  const sign = Math.sign(distance);
  const magnitude = Math.abs(distance);
  if (magnitude <= limit) return distance;
  return sign * (limit + (magnitude - limit) * 0.18);
}

export function shouldCommitEdgeBack(dx: number, velocityX: number, viewportWidth: number): boolean {
  if (dx <= 0) return false;
  const threshold = Math.min(150, Math.max(82, viewportWidth * 0.24));
  return latestProjectedDistance(dx, Math.max(0, velocityX), 150) >= threshold;
}

export function taskSwipeAction(dx: number, velocityX: number): TaskSwipeAction {
  const projected = latestProjectedDistance(dx, velocityX, 115);
  if (projected >= 66) return "toggle";
  if (projected <= -66) return "edit";
  return null;
}
