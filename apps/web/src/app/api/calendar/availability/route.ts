import type { LifeOSSnapshot } from "@lifeos/core";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { calendarAvailability } from "@/lib/planning/calendar-availability";
import { WORKSPACE_HEADER, WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace-identity";

function workspaceId(request: Request): string | null {
  const value = request.headers.get(WORKSPACE_HEADER);
  return value && WORKSPACE_ID_PATTERN.test(value) ? value : null;
}

function compactText(value: unknown, maximum: number): string {
  return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

export async function POST(request: Request): Promise<Response> {
  const workspace = workspaceId(request);
  if (!workspace) return Response.json({ error: "A valid workspace key is required" }, { status: 400 });

  let payload: Record<string, unknown>;
  try {
    const value = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid");
    payload = value as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid availability request" }, { status: 400 });
  }

  const { env } = getCloudflareContext();
  const stub = env.LIFEOS_USERS.get(env.LIFEOS_USERS.idFromName(workspace));

  if (Array.isArray(payload.ranges)) {
    if (payload.ranges.length === 0 || payload.ranges.length > 100) {
      return Response.json({ error: "Provide between 1 and 100 availability ranges" }, { status: 400 });
    }

    const ranges = payload.ranges.map((value) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return null;
      const range = value as Record<string, unknown>;
      const id = compactText(range.id, 300);
      const start = compactText(range.start, 80);
      const end = compactText(range.end, 80);
      const excludeEventId = compactText(range.excludeEventId, 120) || undefined;
      return id && start && end ? { id, start, end, excludeEventId } : null;
    });
    if (ranges.some((range) => !range)) {
      return Response.json({ error: "Each availability range needs id, start, and end" }, { status: 400 });
    }

    const snapshotResponse = await stub.fetch("https://lifeos.internal/snapshot", { method: "GET" });
    if (!snapshotResponse.ok) {
      return Response.json({ error: "My Calendar availability is unavailable" }, { status: 502 });
    }
    const snapshot = await snapshotResponse.json() as LifeOSSnapshot;

    try {
      const results = (ranges as Array<{ id: string; start: string; end: string; excludeEventId?: string }>).map((range) => ({
        id: range.id,
        ...calendarAvailability(snapshot, range.start, range.end, { excludeEventId: range.excludeEventId }),
      }));
      return Response.json({ results }, { headers: { "cache-control": "no-store" } });
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : "Invalid availability range" }, { status: 400 });
    }
  }

  return stub.fetch("https://lifeos.internal/calendar-availability", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}
