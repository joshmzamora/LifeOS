import { LifeOSApp } from "@/components/lifeos-app";
import { NativeContextInteractions } from "@/components/native-context-interactions";
import { NativeTabletChrome } from "@/components/native-tablet-chrome";
import { OfflineMutationStatus } from "@/components/offline-mutation-status";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import { UtdIntegrationSurface } from "@/components/utd-integration-surface";
import "./native-tablet.css";
import "./utd-hub-shell.css";

export default function Home() {
  return (
    <>
      <LifeOSApp />
      <NativeContextInteractions />
      <NativeTabletChrome />
      <UtdIntegrationSurface />
      <OfflineMutationStatus />
      <ServiceWorkerRegistrar />
    </>
  );
}
