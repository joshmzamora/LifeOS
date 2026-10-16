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

  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  else if (request.method !== "GET" && request.method !== "HEAD") headers.set("content-type", "application/json");

  return stub.fetch(`https://lifeos.internal${path}`, {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD"
      ? undefined
      : await request.arrayBuffer(),
  });
}
