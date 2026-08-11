import { parseUtdDiningOpenNow } from "@/lib/integrations/utd/dining";

const DINING_URL = "https://services.utdallas.edu/dining/";

export async function GET(): Promise<Response> {
  try {
    const response = await fetch(DINING_URL, {
      headers: { accept: "text/html" },
      next: { revalidate: 180 },
    });
    if (!response.ok) {
      return Response.json(
        { openNow: [], error: `UTD Dining returned ${response.status}.`, sourceUrl: DINING_URL },
        { status: 502, headers: { "cache-control": "no-store" } },
      );
    }
    const openNow = parseUtdDiningOpenNow(await response.text());
    return Response.json(
      { openNow, fetchedAt: new Date().toISOString(), source: "UT Dallas Dining Services", sourceUrl: DINING_URL },
      { headers: { "cache-control": "public, max-age=60, s-maxage=180, stale-while-revalidate=600" } },
    );
  } catch {
    return Response.json(
      { openNow: [], error: "LifeOS could not reach UTD Dining Services.", sourceUrl: DINING_URL },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
