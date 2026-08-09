import { getCloudflareContext } from "@opennextjs/cloudflare";
import { TIME_ZONE_HEADER } from "@/lib/planning/time-zone";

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

async function bodyWithTimeZone(request: Request): Promise<string> {
  const text = await request.text();
  const timeZone = request.headers.get(TIME_ZONE_HEADER);
  if (!timeZone) return text;

  try {
    const body = JSON.parse(text) as unknown;
    if (!body || typeof body !== "object" || Array.isArray(body)) return text;
    const record = body as Record<string, unknown>;
    if (
      record.rules !== undefined &&
      (!record.rules || typeof record.rules !== "object" || Array.isArray(record.rules))
    ) {
      return text;
    }
    const rules = (record.rules as Record<string, unknown> | undefined) ?? {};
    return JSON.stringify({ ...record, rules: { ...rules, timeZone } });
  } catch {
    return text;
  }
}

export async function POST(request: Request): Promise<Response> {
  const stub = getUserStub(request);
  if (stub instanceof Response) return stub;

  return stub.fetch("https://lifeos.internal/plan/apply", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: await bodyWithTimeZone(request),
  });
}
