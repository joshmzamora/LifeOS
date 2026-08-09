import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { LifeOSApp } from "@/components/lifeos-app";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import { getAuth } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function Home() {
  const auth = await getAuth();
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) redirect("/sign-in");

  return (
    <>
      <LifeOSApp userId={session.user.id} />
      <ServiceWorkerRegistrar />
    </>
  );
}
