import { getCloudflareContext } from "@opennextjs/cloudflare";
import { WORKSPACE_HEADER, WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace-identity";

function userStub(request: Request): DurableObjectStub | Response {
  const workspaceId = request.headers.get(WORKSPACE_HEADER);
  if (!workspaceId || !WORKSPACE_ID_PATTERN.test(workspaceId)) {
    return Response.json(
      { error: "A valid workspace key is required" },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }
  const { env } = getCloudflareContext();
  return env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(workspaceId));
}

export async function forwardWorkspaceRequest(request: Request, path: string): Promise<Response> {
  const stub = userStub(request);
  if (stub instanceof Response) return stub;
  return stub.fetch(`https://lifeos.internal${path}`, {
    method: request.method,
    headers: { "content-type": "application/json" },
    body: request.method === "GET" ? undefined : await request.text(),
  });
}
