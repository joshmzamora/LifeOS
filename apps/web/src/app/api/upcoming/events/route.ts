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
  const stub = userStub(request);
  if (stub instanceof Response) return stub;

  const incoming = new URL(request.url);
  const target = new URL("https://lifeos.internal/upcoming-events");
  const externalId = incoming.searchParams.get("externalId");
  if (externalId) target.searchParams.set("externalId", externalId);

  let body: string | undefined;
  if (request.method === "POST") {
    try {
      body = JSON.stringify(await request.json());
    } catch {
      return Response.json({ error: "Invalid Upcoming event request" }, { status: 400 });
    }
  }

  return stub.fetch(target.toString(), {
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
