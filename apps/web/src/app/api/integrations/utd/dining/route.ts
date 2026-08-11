import { parseUtdDiningOpenNow } from "@/lib/integrations/utd/dining";

const DINING_URL = "https://services.utdallas.edu/dining/";

function unavailableDining(upstreamStatus?: number): Response {
  return Response.json(
    {
      openNow: [],
      unavailable: true,
      message: "Live dining hours are temporarily unavailable from UT Dallas.",
      upstreamStatus,
      source: "UT Dallas Dining Services",
      sourceUrl: DINING_URL,
    },
    {
      headers: {
        "cache-control": "public, max-age=30, s-maxage=60, stale-while-revalidate=180",
      },
    },
  );
}

export async function GET(): Promise<Response> {
  try {
    const response = await fetch(DINING_URL, {
      headers: {
        accept: "text/html,application/xhtml+xml",
        "user-agent": "LifeOS/1.0 (+UT Dallas campus integration)",
      },
      next: { revalidate: 180 },
    });
    if (!response.ok) return unavailableDining(response.status);

    const openNow = parseUtdDiningOpenNow(await response.text());
    return Response.json(
      {
        openNow,
        unavailable: false,
        fetchedAt: new Date().toISOString(),
        source: "UT Dallas Dining Services",
        sourceUrl: DINING_URL,
      },
      { headers: { "cache-control": "public, max-age=60, s-maxage=180, stale-while-revalidate=600" } },
    );
  } catch {
    return unavailableDining();
  }
}
