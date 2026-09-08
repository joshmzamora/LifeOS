import "./dark-theme.css";
import "./trackers.css";
import "./trackers-dark.css";
import "./trackers-outlook.css";
import "./gym-location-auto-find-disabled.css";
import "./mobile-gym-accessibility.css";
import "./calendar-profile-compare-fullscreen.css";
import "./calendar-profile-compare-time-align.css";
import "./mobile-calendar-compare-accessibility.css";
import "./mobile-calendar-compare-exclusive.css";
import "./four-part-lifeos.css";
import "./unified-lifeos.css";
import "./quiet-lifeos.css";
import "./mobile-calendar-day.css";
import "./mobile-calendar-polish.css";
import { AppearanceController } from "@/components/appearance-controller";
import { CalendarProfileCompare } from "@/components/calendar-profile-compare";
import { LifeOSApp } from "@/components/lifeos-app";
import { MobileCalendarGestures } from "@/components/mobile-calendar-gestures";
import { MobileCalendarNextUp } from "@/components/mobile-calendar-next-up";
import { MobileCalendarProfileCompare } from "@/components/mobile-calendar-profile-compare";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import { WorkspacePersonalStateSync } from "@/components/workspace-personal-state-sync";
import { MobileProfilesSurface } from "@/components/mobile-profiles-surface";
import { PersonalProfileBootstrap } from "@/components/personal-profile-bootstrap";

const APPEARANCE_INIT = `(() => {
  try {
    const value = localStorage.getItem("lifeos.appearance.v1");
    const appearance = value === "light" || value === "dark" || value === "system" ? value : "system";
    const resolved = appearance === "system"
      ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
      : appearance;
    const root = document.documentElement;
    root.dataset.lifeosAppearance = appearance;
    root.dataset.lifeosTheme = resolved;
    root.style.colorScheme = resolved;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", resolved === "dark" ? "#151917" : "#f4f1e8");
  } catch {}
})();`;

const ROOMMATES_MIGRATION = `(() => {
  try {
    const key = "lifeos.simple-todo.active-tab.v1";
    const value = localStorage.getItem(key);
    if (value === "roommates" || value === "chores") localStorage.setItem(key, "personal");
  } catch {}
})();`;

export default function Home() {
  return (
    <>
      <script id="lifeos-appearance-init" dangerouslySetInnerHTML={{ __html: APPEARANCE_INIT }} />
      <script id="lifeos-roommates-migration" dangerouslySetInnerHTML={{ __html: ROOMMATES_MIGRATION }} />
      <AppearanceController />
      <PersonalProfileBootstrap />
      <WorkspacePersonalStateSync />
      <LifeOSApp />
      <CalendarProfileCompare />
      <MobileCalendarProfileCompare />
      <MobileCalendarNextUp />
      <MobileCalendarGestures />
      <MobileProfilesSurface />
      <ServiceWorkerRegistrar />
    </>
  );
}
