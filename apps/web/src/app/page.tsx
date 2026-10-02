import "./trackers.css";
import "./gym-presentation.css";
import "./calendar-profile-compare.css";
import "./four-part-lifeos.css";
import "./unified-lifeos.css";
import "./shared-presentation.css";
import "./mobile-first/index.css";
import "./todo-mobile.css";
import "./desktop-web.css";
import "./desktop-calendar-outlook-final.css";
import "./dark-theme.css";
import { AppearanceController } from "@/components/appearance-controller";
import { LifeOSApp } from "@/components/lifeos-app";
import { MobileCalendarGestures } from "@/components/mobile-calendar-gestures";
import { MobileCalendarNextUp } from "@/components/mobile-calendar-next-up";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import { WorkspacePersonalStateSync } from "@/components/workspace-personal-state-sync";
import { PersonalProfileBootstrap } from "@/components/personal-profile-bootstrap";
import { PROFILE_STORAGE_PREFIX } from "@/lib/storage/profile-storage";

const ROOMMATES_MIGRATION = `(() => {
  try {
    const selected = (localStorage.getItem("lifeos.personal-profile.v1") || "josh").trim().toLowerCase();
    const profile = ["joel", "arav"].includes(selected) ? selected : "josh";
    const key = ${JSON.stringify(PROFILE_STORAGE_PREFIX)} + profile + ".v1:lifeos.simple-todo.active-tab.v1";
    const value = localStorage.getItem(key);
    if (value === "roommates" || value === "chores") localStorage.setItem(key, "personal");
  } catch {}
})();`;

export default function Home() {
  return (
    <>
      <script id="lifeos-roommates-migration" dangerouslySetInnerHTML={{ __html: ROOMMATES_MIGRATION }} />
      <AppearanceController />
      <PersonalProfileBootstrap />
      <WorkspacePersonalStateSync />
      <LifeOSApp />
      <MobileCalendarNextUp />
      <MobileCalendarGestures />
      <ServiceWorkerRegistrar />
    </>
  );
}
