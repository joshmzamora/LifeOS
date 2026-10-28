/** Warm secondary view JavaScript without mounting screens or fetching their data. */
import type { AppView } from "@/components/navigation";

/** Background preloads are optional: a missing offline chunk must not cause an unhandled rejection. */
export function settleViewPreload(preload: Promise<unknown>): Promise<void> {
  return preload.then(() => undefined, () => undefined);
}

/** The Calendar dock opens eager Upcoming; warm the personal calendar only on switch intent. */
export function preloadPersonalCalendarView(): void {
  void settleViewPreload(import("@/components/week-view"));
}

export function preloadLifeOSView(view: AppView): void {
  switch (view) {
    case "todo": void settleViewPreload(import("@/components/simple-todo-view")); break;
    case "roommates": void settleViewPreload(import("@/components/roommates-view")); break;
    case "utd": void settleViewPreload(import("@/components/utd-hub")); break;
    case "settings": void settleViewPreload(import("@/components/settings-view")); break;
    default: break;
  }
}

// Warm only frequently used lazy primary destinations after the first
// screen is interactive. Imports are best-effort and never gate navigation.
export function schedulePrimaryViewPreloads(
  preload: (view: AppView) => void = preloadLifeOSView,
): () => void {
  const timers: number[] = [];
  const idleHandles: number[] = [];
  let cancelled = false;

  const schedule = (view: "todo" | "utd", delayMs: number) => {
    timers.push(window.setTimeout(() => {
      if (cancelled || document.visibilityState !== "visible") return;
      const warm = () => {
        if (!cancelled && document.visibilityState === "visible") preload(view);
      };
      if (typeof window.requestIdleCallback === "function") {
        idleHandles.push(window.requestIdleCallback(warm, { timeout: 3_000 }));
      } else {
        warm();
      }
    }, delayMs));
  };

  // Leave startup and early touches clear of chunk evaluation.
  schedule("todo", 1_200);
  schedule("utd", 2_600);

  return () => {
    cancelled = true;
    for (const timer of timers) window.clearTimeout(timer);
    for (const idle of idleHandles) window.cancelIdleCallback?.(idle);
  };
}
