import type { Event, LifeOSSnapshot } from "@lifeos/core";

const CLASS_CATEGORY = "UT Dallas";
const CALENDAR_TIME_ZONE = "America/Chicago";
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;

export function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n?|\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

export function foldLine(line: string): string {
  const encoder = new TextEncoder();
  const folded: string[] = [];
  let current = "";
  let currentBytes = 0;

  for (const character of line) {
    const bytes = encoder.encode(character).byteLength;
    if (current && currentBytes + bytes > 74) {
      folded.push(current);
      current = ` ${character}`;
      currentBytes = 1 + bytes;
    } else {
      current += character;
      currentBytes += bytes;
    }
  }

  if (current) folded.push(current);
  return folded.join("\r\n");
}

function dateParts(value: string, timeZone = CALENDAR_TIME_ZONE): Record<string, string> | null {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  return Object.fromEntries(
    formatter.formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
}

function localDateTime(value: string): string | null {
  const parts = dateParts(value);
  if (!parts) return null;
  const { year, month, day, hour, minute, second } = parts;
  if (!year || !month || !day || !hour || !minute || !second) return null;
  return `${year}${month}${day}T${hour}${minute}${second}`;
}

function utcDateTime(value: string): string | null {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function recurrenceRule(event: Event): string | null {
  if (!event.recurrence || event.recurrence.frequency !== "weekly") return null;
  const rawInterval = event.recurrence.interval;
  const interval = Number.isFinite(rawInterval) && rawInterval > 0
    ? Math.max(1, Math.floor(rawInterval))
    : 1;
  const days = (event.recurrence.daysOfWeek ?? [])
    .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
    .map((day) => WEEKDAYS[day]);
  const parts = ["FREQ=WEEKLY", `INTERVAL=${interval}`];
  if (days.length > 0) parts.push(`BYDAY=${days.join(",")}`);
  if (event.recurrence.until) {
    const until = utcDateTime(event.recurrence.until);
    if (until) parts.push(`UNTIL=${until}`);
  }
  return parts.join(";");
}

function eventLocation(event: Event): string | null {
  const notes = event.notes ?? "";
  const explicit = /Location:\s*([^\n]+)/i.exec(notes)?.[1]?.trim();
  return explicit || null;
}

function eventLines(event: Event): string[] {
  const start = localDateTime(event.start);
  const end = localDateTime(event.end);
  if (!start || !end) return [];
  const stamp = utcDateTime(event.updatedAt || event.createdAt) ?? utcDateTime(new Date().toISOString());
  const rule = recurrenceRule(event);
  const location = eventLocation(event);
  const category = event.category.trim() || "LifeOS";

  return [
    "BEGIN:VEVENT",
    `UID:${escapeText(`lifeos-${event.id}@lifeos`)}`,
    ...(stamp ? [`DTSTAMP:${stamp}`, `LAST-MODIFIED:${stamp}`] : []),
    `SUMMARY:${escapeText(event.title)}`,
    `DTSTART;TZID=${CALENDAR_TIME_ZONE}:${start}`,
    `DTEND;TZID=${CALENDAR_TIME_ZONE}:${end}`,
    ...(rule ? [`RRULE:${rule}`] : []),
    ...(location ? [`LOCATION:${escapeText(location)}`] : []),
    ...(event.notes ? [`DESCRIPTION:${escapeText(event.notes)}`] : []),
    `CATEGORIES:${escapeText(category)}`,
    "END:VEVENT",
  ];
}

function timeZoneLines(): string[] {
  return [
    "BEGIN:VTIMEZONE",
    `TZID:${CALENDAR_TIME_ZONE}`,
    `X-LIC-LOCATION:${CALENDAR_TIME_ZONE}`,
    "BEGIN:DAYLIGHT",
    "TZOFFSETFROM:-0600",
    "TZOFFSETTO:-0500",
    "TZNAME:CDT",
    "DTSTART:20070311T020000",
    "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
    "END:DAYLIGHT",
    "BEGIN:STANDARD",
    "TZOFFSETFROM:-0500",
    "TZOFFSETTO:-0600",
    "TZNAME:CST",
    "DTSTART:20071104T020000",
    "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU",
    "END:STANDARD",
    "END:VTIMEZONE",
  ];
}

function renderCalendar(events: Event[], profileLabel: string, productName: string): string {
  const label = profileLabel.trim() || "LifeOS";
  const calendarName = `LifeOS - ${label}`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//LifeOS//${productName}//EN`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(calendarName)}`,
    `X-WR-TIMEZONE:${CALENDAR_TIME_ZONE}`,
    "X-PUBLISHED-TTL:PT4H",
    ...timeZoneLines(),
    ...events.flatMap(eventLines),
    "END:VCALENDAR",
  ];
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}

export function calendarEvents(snapshot: LifeOSSnapshot): Event[] {
  return snapshot.events
    .filter((event) => Number.isFinite(Date.parse(event.start)) && Number.isFinite(Date.parse(event.end)))
    .sort((left, right) => left.start.localeCompare(right.start) || left.title.localeCompare(right.title));
}

export function classCalendarEvents(snapshot: LifeOSSnapshot): Event[] {
  return snapshot.events
    .filter((event) => event.category === CLASS_CATEGORY && event.schedulingType === "fixed")
    .filter((event) => !event.notes?.includes("UTD event ID:"))
    .sort((left, right) => left.start.localeCompare(right.start) || left.title.localeCompare(right.title));
}

export function renderLifeOSCalendar(snapshot: LifeOSSnapshot, profileLabel: string): string {
  return renderCalendar(calendarEvents(snapshot), profileLabel, "Calendar");
}

// Kept for any callers that still explicitly need a classes-only export.
export function renderLifeOSClassCalendar(snapshot: LifeOSSnapshot, profileLabel: string): string {
  return renderCalendar(classCalendarEvents(snapshot), profileLabel, "Class Calendar");
}
