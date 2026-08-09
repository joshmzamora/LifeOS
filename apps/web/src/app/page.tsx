import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { LifeOSApp } from "@/components/lifeos-app";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import { createAuth } from "@/lib/auth";

export default async function Home() {
  const session = await createAuth().api.getSession({ headers: await headers() });
  if (!session) redirect("/sign-in");

  return (
    <>
      <LifeOSApp userId={session.user.id} />
      <ServiceWorkerRegistrar />
    </>
  );
}
