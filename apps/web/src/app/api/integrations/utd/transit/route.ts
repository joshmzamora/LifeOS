import { parseUtdCometCruiserSchedule } from "@/lib/integrations/utd/transit";

const CRUISER_URL = "https://services.utdallas.edu/transit/cruiser/";
const DART_883_URL = "https://www.dart.org/guide/transit-and-use/bus-routes/bus-route-detail/bus-route-883-utd-comet-cruiser";

export async function GET(): Promise<Response> {
  try {
    const response = await fetch(CRUISER_URL, {
      headers: {
        accept: "text/html,application/xhtml+xml",
        "user-agent": "LifeOS/1.0 (+UT Dallas campus integration)",
      },
      next: { revalidate: 300 },
    });
    if (!response.ok) {
      return Response.json({
        unavailable: true,
        message: "The published Comet Cruiser schedule is temporarily unavailable.",
        sourceUrl: CRUISER_URL,
        trackerUrl: DART_883_URL,
        upstreamStatus: response.status,
      }, { headers: { "cache-control": "public, max-age=30, s-maxage=60, stale-while-revalidate=180" } });
    }

    const snapshot = parseUtdCometCruiserSchedule(await response.text(), new Date());
    if (!snapshot) {
      return Response.json({
        unavailable: true,
        message: "UT Dallas did not publish a usable Comet Cruiser schedule for today.",
        sourceUrl: CRUISER_URL,
        trackerUrl: DART_883_URL,
      }, { headers: { "cache-control": "public, max-age=60, s-maxage=120, stale-while-revalidate=300" } });
    }

    return Response.json({
      ...snapshot,
      unavailable: false,
      fetchedAt: new Date().toISOString(),
    }, { headers: { "cache-control": "public, max-age=60, s-maxage=300, stale-while-revalidate=900" } });
  } catch {
    return Response.json({
      unavailable: true,
      message: "The published Comet Cruiser schedule is temporarily unavailable.",
      sourceUrl: CRUISER_URL,
      trackerUrl: DART_883_URL,
    }, { headers: { "cache-control": "public, max-age=20, s-maxage=30, stale-while-revalidate=90" } });
  }
}
