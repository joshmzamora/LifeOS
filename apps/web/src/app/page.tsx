import { LifeOSApp } from "@/components/lifeos-app";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";

export default function Home() {
  return (
    <>
      <LifeOSApp />
      <ServiceWorkerRegistrar />
    </>
  );
}
