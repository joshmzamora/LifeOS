import { LifeOSApp } from "@/components/lifeos-app";
import { NativeContextInteractions } from "@/components/native-context-interactions";
import { NativeTabletChrome } from "@/components/native-tablet-chrome";
import { OfflineMutationStatus } from "@/components/offline-mutation-status";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import { UtdAppLayer } from "@/components/utd-app-layer";
import { UtdIntegrationSurface } from "@/components/utd-integration-surface";
import "./native-tablet.css";

export default function Home() {
  return (
    <>
      <LifeOSApp />
      <NativeContextInteractions />
      <NativeTabletChrome />
      <UtdIntegrationSurface />
      <UtdAppLayer />
      <OfflineMutationStatus />
      <ServiceWorkerRegistrar />
    </>
  );
}
