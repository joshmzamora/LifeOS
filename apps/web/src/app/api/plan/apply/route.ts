import { getCloudflareContext } from "@opennextjs/cloudflare";

const WORKSPACE_HEADER = "x-lifeos-workspace";
const WORKSPACE_PATTERN = /^[a-zA-Z0-9_-]{20,64}$/;

function getUserStub(request: Request): DurableObjectStub | Response {
  const workspaceId = request.headers.get(WORKSPACE_HEADER);
  if (!workspaceId || !WORKSPACE_PATTERN.test(workspaceId)) {
    return Response.json(
      { error: "A valid workspace key is required" },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  const { env } = getCloudflareContext();
  const id = env.LIFEOS_USERS.idFromName(workspaceId);
  return env.LIFEOS_USERS.get(id);
}

export async function POST(request: Request): Promise<Response> {
  const stub = getUserStub(request);
  if (stub instanceof Response) return stub;

  return stub.fetch("https://lifeos.internal/plan/apply", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: await request.text(),
  });
}
