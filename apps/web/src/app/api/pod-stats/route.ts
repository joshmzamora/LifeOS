import { getCloudflareContext } from "@opennextjs/cloudflare";
import { SUITE_PROFILE_HEADER, suiteRoute } from "@/lib/storage/shared-suite";

/** Pod stats live beside the shared suite and are open to the same three profiles (worker/pod-stats.ts). */
async function forward(request: Request) {
  const route = suiteRoute(request);
  if (!route) return Response.json({ error: "A valid suite profile is required." }, { status: 400 });
  const { env } = getCloudflareContext();
  const stub = env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(route.workspaceId));
  return stub.fetch("https://lifeos.internal/pod-stats", {
    method: request.method,
    headers: { "content-type": "application/json", [SUITE_PROFILE_HEADER]: request.headers.get(SUITE_PROFILE_HEADER)! },
    ...(request.method === "POST" ? { body: await request.text() } : {}),
  });
}
export const GET = forward;
export const POST = forward;
