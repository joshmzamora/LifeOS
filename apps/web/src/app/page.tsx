import "./dark-theme.css";
import "./trackers.css";
import "./trackers-dark.css";
import "./trackers-outlook.css";
import "./lifeos-gamification.css";
import "./lifeos-notes-nav.css";
import { AppearanceController } from "@/components/appearance-controller";
import { LifeOSGamification } from "@/components/lifeos-gamification";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import { TextNotesSurface } from "@/components/text-notes-surface";
import { TrackerDashboardV2 } from "@/components/tracker-dashboard-v2";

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

export default function Home() {
  return (
    <>
      <script id="lifeos-appearance-init" dangerouslySetInnerHTML={{ __html: APPEARANCE_INIT }} />
      <AppearanceController />
      <TrackerDashboardV2 />
      <LifeOSGamification />
      <TextNotesSurface />
      <ServiceWorkerRegistrar />
    </>
  );
}