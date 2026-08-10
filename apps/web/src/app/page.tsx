import { LifeOSApp } from "@/components/lifeos-app";
import { NativeContextInteractions } from "@/components/native-context-interactions";
import { OfflineMutationStatus } from "@/components/offline-mutation-status";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";

export default function Home() {
  return (
    <>
      <LifeOSApp />
      <NativeContextInteractions />
      <OfflineMutationStatus />
      <ServiceWorkerRegistrar />
    </>
  );
}
