import { calendarFile, parseCalendarEntry } from "@/lib/events/event-links";

/** One event as a calendar file. iPhone opens it as "Add to Calendar". */
export function GET(request: Request): Response {
  const entry = parseCalendarEntry(new URL(request.url).searchParams);
  if (!entry) return Response.json({ error: "That event can’t be added." }, { status: 400 });
  return new Response(calendarFile(entry), {
    headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'inline; filename="event.ics"', "cache-control": "no-store" },
  });
}
