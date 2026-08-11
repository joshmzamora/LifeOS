import { courseBookSearchUrl, parseCourseBookResults } from "@/lib/integrations/utd/coursebook";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const query = (url.searchParams.get("q") ?? "").trim();
  if (!query) {
    return Response.json({ error: "A CourseBook search query is required." }, { status: 400 });
  }

  const sourceUrl = courseBookSearchUrl(query);
  try {
    const response = await fetch(sourceUrl, {
      headers: {
        accept: "text/html,application/xhtml+xml",
        "user-agent": "LifeOS/1.0 (+UT Dallas campus integration)",
      },
      next: { revalidate: 300 },
    });
    if (!response.ok) {
      return Response.json({
        classes: [],
        unavailable: true,
        message: "CourseBook lookup is temporarily unavailable.",
        sourceUrl,
        upstreamStatus: response.status,
      }, { headers: { "cache-control": "public, max-age=20, s-maxage=30, stale-while-revalidate=90" } });
    }

    const classes = parseCourseBookResults(await response.text(), query).slice(0, 20);
    return Response.json({
      query,
      classes,
      unavailable: false,
      sourceUrl,
      fetchedAt: new Date().toISOString(),
    }, { headers: { "cache-control": "public, max-age=60, s-maxage=300, stale-while-revalidate=900" } });
  } catch {
    return Response.json({
      classes: [],
      unavailable: true,
      message: "CourseBook lookup is temporarily unavailable.",
      sourceUrl,
    }, { headers: { "cache-control": "public, max-age=20, s-maxage=30, stale-while-revalidate=90" } });
  }
}
