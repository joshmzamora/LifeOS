import { getCloudflareContext } from "@opennextjs/cloudflare";
import { TODO_PROFILE_HEADER, TODO_SOURCE_WORKSPACE_HEADER, profileTodoRoute } from "@/lib/storage/profile-todos-routing";
import { sessionHeaders, withRenewedSession } from "@/server/profile-lock-session";

async function forward(request: Request) {
  const route = profileTodoRoute(request);
  if (!route) return Response.json({ error: "A valid profile workspace is required." }, { status: 400 });
  const { env } = getCloudflareContext();
  const stub = env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(route.workspaceId));
  const profile = request.headers.get(TODO_PROFILE_HEADER);
  const response = await stub.fetch("https://lifeos.internal/shared-todos", {
    method: request.method,
    headers: { "content-type": "application/json", ...await sessionHeaders(request, profile), ...(route.sourceWorkspaceId ? { [TODO_SOURCE_WORKSPACE_HEADER]: route.sourceWorkspaceId } : {}) },
    ...(request.method === "POST" ? { body: await request.text() } : {}),
  });
  return withRenewedSession(request, profile, response);
}
export const GET = forward;
export const POST = forward;
