import { auth } from "@clerk/nextjs/server";
import { LifeOSApp } from "@/components/lifeos-app";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";

export default async function Home() {
  const { isAuthenticated, userId, redirectToSignIn } = await auth({ acceptsToken: "session_token" });
  if (!isAuthenticated || !userId) return redirectToSignIn();

  return (
    <>
      <LifeOSApp userId={userId} />
      <ServiceWorkerRegistrar />
    </>
  );
}
