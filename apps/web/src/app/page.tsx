import { LifeOSApp } from "@/components/lifeos-app";
import { NativeContextInteractions } from "@/components/native-context-interactions";
import { NativeTabletChrome } from "@/components/native-tablet-chrome";
import { OfflineMutationStatus } from "@/components/offline-mutation-status";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import "./native-tablet.css";

export default function Home() {
  return (
    <>
      <LifeOSApp />
      <NativeContextInteractions />
      <NativeTabletChrome />
      <OfflineMutationStatus />
      <ServiceWorkerRegistrar />
    </>
  );
}
