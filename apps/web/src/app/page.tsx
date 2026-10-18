/**
 * Root component mount and PWA helper composition; avoid slow sequential startup requests.
 * Read root AGENTS.md and the nearest scoped AGENTS.md before changing this module.
 */
import { AppearanceController } from "@/components/appearance-controller";
import { LifeOSApp } from "@/components/lifeos-app";
import { LifeOSHaptics } from "@/components/lifeos-haptics";
import { MobileCalendarGestures } from "@/components/mobile-calendar-gestures";
import { MobileCalendarNextUp } from "@/components/mobile-calendar-next-up";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import { WorkspacePersonalStateSync } from "@/components/workspace-personal-state-sync";
import { PersonalProfileBootstrap } from "@/components/personal-profile-bootstrap";

export default function Home() {
  return (
    <>
      <AppearanceController />
      <PersonalProfileBootstrap />
      <WorkspacePersonalStateSync />
      <LifeOSApp />
      <LifeOSHaptics />
      <MobileCalendarNextUp />
      <MobileCalendarGestures />
      <ServiceWorkerRegistrar />
    </>
  );
}
