/** An event leaves Pod for the calendar someone already keeps; Pod never keeps a second one. */
import { escapeText, foldLine } from "@/lib/integrations/calendar-feed/ics";

export interface CalendarEntry { title: string; start: string; end: string; url: string; place?: string; allDay?: boolean }

const DAY = 86_400_000;
const stamp = (time: string) => new Date(time).toISOString().replace(/[-:]|\.\d{3}/g, "");
const dayStamp = (time: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date(time)).replaceAll("-", "");
/** The day after the last one, as calendars expect for all-day events. Some feeds end at 23:59:59, some at midnight. */
const dayAfter = (entry: CalendarEntry) => {
  const last = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date(Math.max(Date.parse(entry.start), Date.parse(entry.end) - 1)));
  return new Date(Date.parse(`${last}T12:00:00Z`) + DAY).toISOString().slice(0, 10).replaceAll("-", "");
};

export function appleCalendarPath(entry: CalendarEntry): string {
  const query = new URLSearchParams({ title: entry.title, start: entry.start, end: entry.end, url: entry.url });
  if (entry.place) query.set("place", entry.place);
  if (entry.allDay) query.set("allDay", "1");
  return `/api/events/ics?${query}`;
}

export function googleCalendarUrl(entry: CalendarEntry): string {
  const dates = entry.allDay ? `${dayStamp(Date.parse(entry.start))}/${dayAfter(entry)}` : `${stamp(entry.start)}/${stamp(entry.end)}`;
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: "TEMPLATE", text: entry.title, dates, details: entry.url, ...(entry.place ? { location: entry.place } : {}),
  })}`;
}

export const directionsUrl = (place: string) => `https://maps.apple.com/?${new URLSearchParams({ q: place.replaceAll(" · ", ", ") })}`;

/** Whether Apple Calendar would get a file. */
export const canExport = (entry: CalendarEntry) => parseCalendarEntry(new URLSearchParams(appleCalendarPath(entry).split("?")[1])) !== null;

/** Reads what appleCalendarPath wrote. Anything else is refused. */
export function parseCalendarEntry(query: URLSearchParams): CalendarEntry | null {
  const field = (name: string, limit: number) => (query.get(name) ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, limit);
  const [title, url, place] = [field("title", 160), field("url", 600), field("place", 240)];
  const [start, end] = [Date.parse(field("start", 40)), Date.parse(field("end", 40))];
  if (!title || !/^https:\/\/[^\s"'<>]+$/i.test(url) || !(end > start) || end - start > 400 * DAY) return null;
  return { title, url, start: new Date(start).toISOString(), end: new Date(end).toISOString(), ...(place ? { place } : {}), ...(query.get("allDay") === "1" ? { allDay: true } : {}) };
}

export function calendarFile(entry: CalendarEntry, now = new Date()): string {
  const when = entry.allDay
    ? [`DTSTART;VALUE=DATE:${dayStamp(Date.parse(entry.start))}`, `DTEND;VALUE=DATE:${dayAfter(entry)}`]
    : [`DTSTART:${stamp(entry.start)}`, `DTEND:${stamp(entry.end)}`];
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Pod//Events//EN", "METHOD:PUBLISH", "BEGIN:VEVENT",
    `UID:${encodeURIComponent(entry.url).slice(-120)}-${stamp(entry.start)}@pod`,
    `DTSTAMP:${stamp(now.toISOString())}`, ...when,
    `SUMMARY:${escapeText(entry.title)}`,
    ...(entry.place ? [`LOCATION:${escapeText(entry.place.replaceAll(" · ", ", "))}`] : []),
    `DESCRIPTION:${escapeText(entry.url)}`, `URL:${entry.url}`,
    "END:VEVENT", "END:VCALENDAR", "",
  ].map(foldLine).join("\r\n");
}
