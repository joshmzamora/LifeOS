import { DEFAULT_TIME_ZONE, zonedDate, zonedParts } from "@/lib/planning/calendar-availability";
import type { UtdEventCandidate } from "./localist";

export interface SpecialtyPageSource {
  id: string;
  label: string;
  url: string;
  organizer: string;
}

const MONTHS: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

const GENERIC_TITLES = /^(home|events?|calendar|learn more|read more|details?|register|registration|view all|upcoming events?|past events?|news|contact us|apply|more)$/i;

function decodeHtml(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ndash;|&#8211;/gi, "–")
    .replace(/&mdash;|&#8212;/gi, "—")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)));
}

function stripHtml(value: string): string {
  return decodeHtml(value)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|h[1-6]|section|article|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[\t\r ]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .trim();
}

function cleanTitle(value: string): string {
  return stripHtml(value).replace(/\s+/g, " ").trim();
}

function absoluteUrl(href: string, base: string): string {
  try {
    return new URL(decodeHtml(href), base).toString();
  } catch {
    return base;
  }
}

function inferredYear(month: number, day: number, now: number, explicitYear?: number): number {
  if (explicitYear) return explicitYear;
  let { year } = zonedParts(new Date(now), DEFAULT_TIME_ZONE);
  const candidate = Date.UTC(year, month, day, 12);
  if (candidate < now - 45 * 24 * 60 * 60 * 1_000) year += 1;
  return year;
}

/** A published calendar day. Pages list Dallas dates, but this code runs on a UTC Worker. */
interface CampusDay {
  year: number;
  month: number;
  day: number;
}

function parseDate(value: string, now: number): CampusDay | null {
  const normalized = value.replace(/\./g, "").replace(/\s+/g, " ");
  const monthFirst = normalized.match(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:,?\s+(20\d{2}))?\b/i);
  if (monthFirst) {
    const month = MONTHS[monthFirst[1].toLowerCase()];
    const day = Number(monthFirst[2]);
    const year = inferredYear(month, day, now, monthFirst[3] ? Number(monthFirst[3]) : undefined);
    return { year, month: month + 1, day };
  }

  const dayFirst = normalized.match(/\b(\d{1,2})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?:\s+(20\d{2}))?\b/i);
  if (dayFirst) {
    const month = MONTHS[dayFirst[2].toLowerCase()];
    const day = Number(dayFirst[1]);
    const year = inferredYear(month, day, now, dayFirst[3] ? Number(dayFirst[3]) : undefined);
    return { year, month: month + 1, day };
  }

  const numeric = normalized.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2}|20\d{2})\b/);
  if (numeric) {
    const yearRaw = Number(numeric[3]);
    const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
    return { year, month: Number(numeric[1]), day: Number(numeric[2]) };
  }

  return null;
}

const DATE_TEXT = /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2}(?:,?\s+20\d{2})?\b|\b\d{1,2}\/\d{1,2}\/(?:20)?\d{2}\b/gi;
// "4 PM", "2 – 5 p.m." or "4:00 PM - 6:00 PM". A range wins over its own closing time.
const TIME_TEXT = /\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(?:([ap])\.?m\b\.?)?\s*(?:-|–|—|\bto\b)\s*(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*([ap])\.?m\b|\b(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*([ap])\.?m\b/i;

/** Minutes after midnight; an end past midnight is over 1440. */
function parseTime(value: string): { start: number; end: number } | null {
  // Remove dates first, so "September 11 - 4:00 PM" is not read as 11 to 4.
  const match = value.replace(DATE_TEXT, "|").match(TIME_TEXT);
  if (!match) return null;
  const minutes = (hour: string, minute: string | undefined, half: string) => (
    (Number(hour) % 12 + (half.toLowerCase() === "p" ? 12 : 0)) * 60 + Number(minute ?? 0)
  );
  if (match[9]) {
    const start = minutes(match[7], match[8], match[9]);
    return { start, end: start + 60 };
  }
  const end = minutes(match[4], match[5], match[6]);
  let start = minutes(match[1], match[2], match[3] ?? match[6]);
  // "11 - 1 p.m." starts in the other half of the day.
  if (!match[3] && start > end) start = (start + 12 * 60) % (24 * 60);
  if (start === end) return { start, end: start + 60 };
  return { start, end: end > start ? end : end + 24 * 60 };
}

function eventTiming(date: CampusDay, context: string): { start: number; end: number; allDay: boolean } {
  const time = parseTime(context);
  const at = (minutes: number) => zonedDate({
    ...date,
    day: date.day + Math.floor(minutes / (24 * 60)),
    hour: Math.floor(minutes / 60) % 24,
    minute: minutes % 60,
  }, DEFAULT_TIME_ZONE).getTime();
  // The next local midnight, so 23- and 25-hour days still cover one date.
  return time
    ? { start: at(time.start), end: at(time.end), allDay: false }
    : { start: at(0), end: at(24 * 60), allDay: true };
}

/** Keep a listing for three hours after it starts, and an all-day one until its day ends. */
function outsideWindow({ start, end }: { start: number; end: number }, now: number, cutoff: number): boolean {
  return Math.max(end, start + 3 * 60 * 60 * 1_000) < now || start > cutoff;
}

function nearbyContexts(html: string, start: number, end: number): { before: string; after: string } {
  return {
    before: stripHtml(html.slice(Math.max(0, start - 220), start)).replace(/\s+/g, " "),
    after: stripHtml(html.slice(end, Math.min(html.length, end + 620))).replace(/\s+/g, " "),
  };
}

function eventLocation(context: string): string | undefined {
  const match = context.match(/\b(?:Location|Where)\s*:?\s*([^|•]{3,100}?)(?=\s+(?:Date|When|Time|Register|Learn|Details)\b|$)/i);
  return match?.[1]?.trim();
}

function externalId(sourceId: string, title: string, date: CampusDay): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70);
  return `${sourceId}:${slug}:${new Date(Date.UTC(date.year, date.month - 1, date.day)).toISOString().slice(0, 10)}`;
}

function studentEmailSourceIds(title: string): string[] {
  const ids = ["student-emails"];
  if (/career|internship|job fair|employer|recruit|resume|professional/i.test(title)) ids.push("career-events");
  else if (/research|poster|symposium|research days/i.test(title)) ids.push("research-events");
  else if (/startup|innovation|pitch|design challenge|competition|entrepreneur/i.test(title)) ids.push("innovation-events");
  else if (/engineering|computer science|robotics?|technology|aws|microsoft/i.test(title)) ids.push("ecs-events");
  else ids.push("student-organizations");
  return ids;
}

export function normalizeSpecialtyPage(
  html: string,
  source: SpecialtyPageSource,
  now = Date.now(),
  cutoff = now + 120 * 24 * 60 * 60 * 1_000,
): UtdEventCandidate[] {
  const candidates: UtdEventCandidate[] = [];
  const anchorPattern = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;

  for (const match of html.matchAll(anchorPattern)) {
    const title = cleanTitle(match[2]);
    if (title.length < 5 || title.length > 180 || GENERIC_TITLES.test(title)) continue;
    const index = match.index ?? 0;
    const { before, after } = nearbyContexts(html, index, index + match[0].length);
    const afterDate = parseDate(`${title} ${after}`, now);
    const parsedDate = afterDate ?? parseDate(`${title} ${before}`, now);
    if (parsedDate === null) continue;
    const timingContext = afterDate !== null ? `${title} ${after}` : `${title} ${before} ${after}`;
    const timing = eventTiming(parsedDate, timingContext);
    if (outsideWindow(timing, now, cutoff)) continue;
    const href = absoluteUrl(match[1], source.url);
    const location = eventLocation(after);
    const context = `${before} ${title} ${after}`.replace(/\s+/g, " ").trim();

    candidates.push({
      externalId: externalId(source.id, title, parsedDate),
      title,
      start: new Date(timing.start).toISOString(),
      end: new Date(timing.end).toISOString(),
      allDay: timing.allDay,
      ...(location ? { location } : {}),
      description: `${source.organizer} · ${context}`.slice(0, 600),
      organizer: source.organizer,
      url: href,
      sourceIds: [source.id],
    });
  }

  const seen = new Set<string>();
  return candidates
    .filter((event) => {
      const key = `${event.title.toLowerCase()}|${event.start}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((left, right) => left.start.localeCompare(right.start));
}

export function normalizeStudentEmailArchive(
  html: string,
  now = Date.now(),
  cutoff = now + 120 * 24 * 60 * 60 * 1_000,
): UtdEventCandidate[] {
  const source: SpecialtyPageSource = {
    id: "student-emails",
    label: "Student Emails",
    url: "https://sites.utdallas.edu/emails/1883-2/",
    organizer: "UT Dallas Student Communications",
  };
  const candidates: UtdEventCandidate[] = [];
  const anchorPattern = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;

  for (const match of html.matchAll(anchorPattern)) {
    const title = cleanTitle(match[2]);
    if (title.length < 8 || title.length > 180 || GENERIC_TITLES.test(title)) continue;
    // The archive keeps more than a year of emails, so a headline's year follows its posting date.
    const listingEnd = (match.index ?? 0) + match[0].length;
    const posted = parseDate(stripHtml(html.slice(listingEnd, listingEnd + 300).split(/<a\b/i, 1)[0]), now);
    const reference = posted ? Date.UTC(posted.year, posted.month - 1, posted.day, 12) : now;
    const parsedDate = parseDate(title, reference);
    if (parsedDate === null) continue;
    const timing = eventTiming(parsedDate, title);
    if (outsideWindow(timing, now, cutoff)) continue;
    const looksActionable = /rsvp|register|deadline|apply|applications?|conference|workshop|fair|game|event|lecture|panel|competition|audition|concert|night|summit|class|training|open house|pop-?up/i.test(title);
    if (!looksActionable) continue;
    const href = absoluteUrl(match[1], source.url);

    candidates.push({
      externalId: externalId(source.id, title, parsedDate),
      title,
      start: new Date(timing.start).toISOString(),
      end: new Date(timing.end).toISOString(),
      allDay: timing.allDay,
      description: "Public UT Dallas student announcement with an explicit upcoming date.",
      organizer: source.organizer,
      url: href,
      sourceIds: studentEmailSourceIds(title),
    });
  }

  return candidates.sort((left, right) => left.start.localeCompare(right.start));
}
