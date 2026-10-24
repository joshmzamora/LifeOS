/** Warm secondary view JavaScript without mounting screens or fetching their data. */
import type { AppView } from "@/components/navigation";

/** Background preloads are optional: a missing offline chunk must not cause an unhandled rejection. */
export function settleViewPreload(preload: Promise<unknown>): Promise<void> {
  return preload.then(() => undefined, () => undefined);
}

export function preloadLifeOSView(view: AppView): void {
  switch (view) {
    case "upcoming": void settleViewPreload(import("@/components/upcoming-view")); break;
    case "todo": void settleViewPreload(import("@/components/simple-todo-view")); break;
    case "roommates": void settleViewPreload(import("@/components/roommates-view")); break;
    case "utd": void settleViewPreload(import("@/components/utd-hub")); break;
    case "settings": void settleViewPreload(import("@/components/settings-view")); break;
    default: break;
  }
}
