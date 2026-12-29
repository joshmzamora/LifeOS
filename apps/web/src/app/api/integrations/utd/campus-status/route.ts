import {
  parseUtdLibraryStatus,
  parseUtdParkingGarages,
  parseUtdRecreationStatuses,
} from "@/lib/integrations/utd/campus-status";

const PARKING_URL = "https://services.utdallas.edu/transit/garages/_code.php";
const LIBRARY_URL = "https://library.utdallas.edu/about-the-library/contacts-hours-location/";
const UREC_URL = "https://urec.utdallas.edu/";

interface SourceResult {
  ok: boolean;
  text: string;
  status?: number;
}

async function fetchSource(url: string, revalidate: number): Promise<SourceResult> {
  try {
    const response = await fetch(url, {
      headers: {
        accept: "text/html,application/xhtml+xml",
        "user-agent": "LifeOS/1.0 (+UT Dallas campus integration)",
      },
      // One page that never answers must not hold up the others.
      signal: AbortSignal.timeout(8_000),
      next: { revalidate },
    });
    if (!response.ok) return { ok: false, text: "", status: response.status };
    return { ok: true, text: await response.text() };
  } catch {
    return { ok: false, text: "" };
  }
}

export async function GET(): Promise<Response> {
  const now = new Date();
  const [parkingSource, librarySource, recreationSource] = await Promise.all([
    fetchSource(PARKING_URL, 30),
    fetchSource(LIBRARY_URL, 900),
    fetchSource(UREC_URL, 900),
  ]);

  const parking = parkingSource.ok ? parseUtdParkingGarages(parkingSource.text) : [];
  const library = librarySource.ok ? parseUtdLibraryStatus(librarySource.text, now) : null;
  const recreation = recreationSource.ok ? parseUtdRecreationStatuses(recreationSource.text, now) : [];

  return Response.json(
    {
      parking,
      library,
      recreation,
      fetchedAt: now.toISOString(),
      sources: {
        parking: {
          available: parkingSource.ok && parking.length > 0,
          upstreamStatus: parkingSource.status,
          sourceUrl: PARKING_URL,
        },
        library: {
          available: librarySource.ok && Boolean(library?.hoursToday),
          upstreamStatus: librarySource.status,
          sourceUrl: LIBRARY_URL,
        },
        recreation: {
          available: recreationSource.ok && recreation.length > 0,
          upstreamStatus: recreationSource.status,
          sourceUrl: UREC_URL,
        },
      },
    },
    {
      headers: {
        "cache-control": "public, max-age=20, s-maxage=45, stale-while-revalidate=180",
      },
    },
  );
}
