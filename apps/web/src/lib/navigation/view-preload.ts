/** Warm secondary view JavaScript without mounting screens or fetching their data. */
import type { AppView } from "@/components/navigation";

export function preloadLifeOSView(view: AppView): void {
  switch (view) {
    case "upcoming": void import("@/components/upcoming-view"); break;
    case "todo": void import("@/components/simple-todo-view"); break;
    case "roommates": void import("@/components/roommates-view"); break;
    case "utd": void import("@/components/utd-hub"); break;
    case "settings": void import("@/components/settings-view"); break;
    default: break;
  }
}
