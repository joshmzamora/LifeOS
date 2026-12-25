/**
 * The one definition of "opened a screen".
 *
 * A screen counts when someone goes to it and it stays for a moment. The screen Pod comes back with
 * by itself (a launch, a reload, returning to the app) counts only after a while away. So a reload,
 * a preload, a tab passed on the way and a swipe that is let go of are not visits.
 */
import type { StatScreen } from "./pod-stats";

/** Less than this is passing through. */
export const SETTLE_MS = 1_000;
/** Coming back after this long is a new visit. */
export const AWAY_MS = 30 * 60_000;

/** The screen last seen here, and when. Stays on the device. */
export interface LastSeen { screen: StatScreen; at: number }

/** `chosen`: the person went there, rather than Pod opening with it. */
export function isVisit(last: LastSeen | undefined, screen: StatScreen, now: number, chosen: boolean): boolean {
  if (!last || now - last.at >= AWAY_MS) return true;
  return chosen && last.screen !== screen;
}
