import { getCloudflareContext } from "@opennextjs/cloudflare";
import { suiteRoute } from "@/lib/storage/shared-suite";

async function forward(request: Request) {
  const route = suiteRoute(request);
  if (!route) return Response.json({ error: "A valid suite profile is required." }, { status: 400 });
  const { env } = getCloudflareContext();
  const stub = env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(route.workspaceId));
  return stub.fetch("https://lifeos.internal/shared-suite", {
    method: request.method,
    headers: { "content-type": "application/json" },
    ...(request.method === "POST" ? { body: await request.text() } : {}),
  });
}
export const GET = forward;
export const POST = forward;
