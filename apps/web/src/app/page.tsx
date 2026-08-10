import { LifeOSApp } from "@/components/lifeos-app";
import { OfflineMutationStatus } from "@/components/offline-mutation-status";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";

export default function Home() {
  return (
    <>
      <LifeOSApp />
      <OfflineMutationStatus />
      <ServiceWorkerRegistrar />
    </>
  );
}
