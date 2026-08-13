import { LifeOSApp } from "@/components/lifeos-app";
import { NativeContextInteractions } from "@/components/native-context-interactions";
import { NativeTabletChrome } from "@/components/native-tablet-chrome";
import { OfflineMutationStatus } from "@/components/offline-mutation-status";
import { PersonalProfileBootstrap } from "@/components/personal-profile-bootstrap";
import { ProactiveWhatNowSurface } from "@/components/proactive-what-now-surface";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import { UnifiedMobileNavigation } from "@/components/unified-mobile-navigation";
import { UniversalCommand } from "@/components/universal-command";
import { UtdIntegrationSurface } from "@/components/utd-integration-surface";
import "./native-tablet.css";
import "./utd-hub-shell.css";
import "./mobile-polish.css";
import "./phone-final.css";

export default function Home() {
  return (
    <>
      <PersonalProfileBootstrap />
      <LifeOSApp />
      <NativeContextInteractions />
      <NativeTabletChrome />
      <UtdIntegrationSurface />
      <UnifiedMobileNavigation />
      <ProactiveWhatNowSurface />
      <UniversalCommand />
      <OfflineMutationStatus />
      <ServiceWorkerRegistrar />
    </>
  );
}
