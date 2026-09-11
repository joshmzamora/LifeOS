import { getCloudflareContext } from "@opennextjs/cloudflare";
import { WORKSPACE_HEADER, WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace-identity";

function workspaceId(request: Request): string | null {
  const value = request.headers.get(WORKSPACE_HEADER);
  return value && WORKSPACE_ID_PATTERN.test(value) ? value : null;
}

export async function POST(request: Request): Promise<Response> {
  const workspace = workspaceId(request);
  if (!workspace) return Response.json({ error: "A valid workspace key is required" }, { status: 400 });

  let body: string;
  try {
    body = JSON.stringify(await request.json());
  } catch {
    return Response.json({ error: "Invalid availability request" }, { status: 400 });
  }

  const { env } = getCloudflareContext();
  const stub = env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(workspace));
  return stub.fetch("https://lifeos.internal/calendar-availability", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
  });
}
