import { getCloudflareContext } from "@opennextjs/cloudflare";
import { WORKSPACE_HEADER, WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace-identity";

function workspaceId(request: Request): string | null {
  const value = request.headers.get(WORKSPACE_HEADER);
  return value && WORKSPACE_ID_PATTERN.test(value) ? value : null;
}

function userStub(request: Request): DurableObjectStub | Response {
  const workspace = workspaceId(request);
  if (!workspace) {
    return Response.json({ error: "A valid workspace key is required" }, { status: 400 });
  }
  const { env } = getCloudflareContext();
  return env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(workspace));
}

async function forward(request: Request): Promise<Response> {
  const workspace = workspaceId(request);
  const stub = userStub(request);
  if (stub instanceof Response || !workspace) return stub instanceof Response ? stub : Response.json({ error: "A valid workspace key is required" }, { status: 400 });

  let body: string | undefined;
  if (request.method === "POST") {
    let payload: Record<string, unknown> = {};
    try {
      const parsed = await request.json();
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) payload = parsed as Record<string, unknown>;
    } catch {
      return Response.json({ error: "Invalid calendar feed request" }, { status: 400 });
    }
    body = JSON.stringify({
      profileLabel: payload.profileLabel,
      regenerate: payload.regenerate === true,
      workspaceId: workspace,
    });
  }

  return stub.fetch("https://lifeos.internal/calendar-feed", {
    method: request.method,
    headers: { "content-type": "application/json" },
    body,
  });
}

export function GET(request: Request) {
  return forward(request);
}

export function POST(request: Request) {
  return forward(request);
}

export function DELETE(request: Request) {
  return forward(request);
}
