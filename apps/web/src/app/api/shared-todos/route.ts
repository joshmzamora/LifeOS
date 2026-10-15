import { getCloudflareContext } from "@opennextjs/cloudflare";
import { TODO_SOURCE_WORKSPACE_HEADER, profileTodoRoute } from "@/lib/storage/profile-todos-routing";

async function forward(request: Request) {
  const route = profileTodoRoute(request);
  if (!route) return Response.json({ error: "A valid profile workspace is required." }, { status: 400 });
  const { env } = getCloudflareContext();
  const stub = env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(route.workspaceId));
  return stub.fetch("https://lifeos.internal/shared-todos", {
    method: request.method,
    headers: { "content-type": "application/json", ...(route.sourceWorkspaceId ? { [TODO_SOURCE_WORKSPACE_HEADER]: route.sourceWorkspaceId } : {}) },
    ...(request.method === "POST" ? { body: await request.text() } : {}),
  });
}
export const GET = forward;
export const POST = forward;
