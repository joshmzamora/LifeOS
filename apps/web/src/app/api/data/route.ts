import { getCloudflareContext } from "@opennextjs/cloudflare";
import { WORKSPACE_HEADER, WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace-identity";

function getUserStub(request: Request): DurableObjectStub | Response {
  const workspaceId = request.headers.get(WORKSPACE_HEADER);
  if (!workspaceId || !WORKSPACE_ID_PATTERN.test(workspaceId)) {
    return Response.json({ error: "A valid workspace key is required" }, { status: 400 });
  }

  const { env } = getCloudflareContext();
  const id = env.LIFEOS_USERS.idFromName(workspaceId);
  return env.LIFEOS_USERS.get(id);
}

async function forward(request: Request, path: string): Promise<Response> {
  const stub = getUserStub(request);
  if (stub instanceof Response) return stub;

  return stub.fetch(`https://lifeos.internal${path}`, {
    method: request.method,
    headers: { "content-type": "application/json" },
    body: request.method === "GET" ? undefined : await request.text(),
  });
}

export function GET(request: Request) {
  return forward(request, "/snapshot");
}
