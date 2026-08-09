import { headers } from "next/headers";
import { LifeOSApp } from "@/components/lifeos-app";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import { SignInView } from "@/components/sign-in-view";
import { getAuth, getAuthRuntimeStatus } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Home() {
  const authStatus = getAuthRuntimeStatus();
  if (!authStatus.coreConfigured || !authStatus.googleConfigured) {
    return <SignInView configured={false} />;
  }

  const session = await getAuth().api.getSession({ headers: await headers() });

  if (!session) return <SignInView />;

  return (
    <>
      <LifeOSApp userId={session.user.id} />
      <ServiceWorkerRegistrar />
    </>
  );
}
