import { getCloudflareContext } from "@opennextjs/cloudflare";
import { SHARED_TODO_WORKSPACE } from "@/lib/storage/shared-todos";

async function forward(request: Request) {
  const { env } = getCloudflareContext();
  const stub = env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(SHARED_TODO_WORKSPACE));
  return stub.fetch("https://lifeos.internal/shared-todos", {
    method: request.method,
    headers: { "content-type": "application/json" },
    ...(request.method === "POST" ? { body: await request.text() } : {}),
  });
}
export const GET = forward;
export const POST = forward;
