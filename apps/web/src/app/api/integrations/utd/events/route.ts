import { normalizeUtdLocalistResponse } from "@/lib/integrations/utd/localist";
import { utdIntegrationById } from "@/lib/integrations/utd/registry";

const LOCALIST_EVENTS_URL = "https://calendar.utdallas.edu/api/2/events";

function clampDays(value: string | null): number {
  const parsed = Number(value ?? 45);
  if (!Number.isFinite(parsed)) return 45;
  return Math.max(1, Math.min(120, Math.round(parsed)));
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const days = clampDays(url.searchParams.get("days"));
  const requestedSources = url.searchParams.getAll("source").filter((id) => {
    const source = utdIntegrationById(id);
    return source?.kind === "events" && source.availability === "live";
  });

  try {
    const upstream = new URL(LOCALIST_EVENTS_URL);
    upstream.searchParams.set("days", String(days));
    upstream.searchParams.set("pp", "100");
    upstream.searchParams.set("distinct", "true");
    upstream.searchParams.set("sort", "date");
    upstream.searchParams.set("for", "widget");
    const response = await fetch(upstream, {
      headers: { accept: "application/json" },
      next: { revalidate: 300 },
    });
    if (!response.ok) {
      return Response.json(
        { events: [], error: `Comet Calendar returned ${response.status}.` },
        { status: 502, headers: { "cache-control": "no-store" } },
      );
    }
    const events = normalizeUtdLocalistResponse(await response.json())
      .filter((event) => requestedSources.length === 0 || event.sourceIds.some((id) => requestedSources.includes(id)));
    return Response.json(
      { events, fetchedAt: new Date().toISOString(), source: "UT Dallas Comet Calendar" },
      { headers: { "cache-control": "public, max-age=120, s-maxage=300, stale-while-revalidate=900" } },
    );
  } catch {
    return Response.json(
      { events: [], error: "LifeOS could not reach Comet Calendar." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
