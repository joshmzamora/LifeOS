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
  const current = new Date(now);
  let year = current.getFullYear();
  const candidate = new Date(year, month, day, 12, 0, 0, 0).getTime();
  if (candidate < now - 45 * 24 * 60 * 60 * 1_000) year += 1;
  return year;
}

function parseDate(value: string, now: number): number | null {
  const normalized = value.replace(/\./g, "").replace(/\s+/g, " ");
  const monthFirst = normalized.match(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:,?\s+(20\d{2}))?\b/i);
  if (monthFirst) {
    const month = MONTHS[monthFirst[1].toLowerCase()];
    const day = Number(monthFirst[2]);
    const year = inferredYear(month, day, now, monthFirst[3] ? Number(monthFirst[3]) : undefined);
    return new Date(year, month, day, 12, 0, 0, 0).getTime();
  }

  const dayFirst = normalized.match(/\b(\d{1,2})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?:\s+(20\d{2}))?\b/i);
  if (dayFirst) {
    const month = MONTHS[dayFirst[2].toLowerCase()];
    const day = Number(dayFirst[1]);
    const year = inferredYear(month, day, now, dayFirst[3] ? Number(dayFirst[3]) : undefined);
    return new Date(year, month, day, 12, 0, 0, 0).getTime();
  }

  const numeric = normalized.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2}|20\d{2})\b/);
  if (numeric) {
    const yearRaw = Number(numeric[3]);
    const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
    return new Date(year, Number(numeric[1]) - 1, Number(numeric[2]), 12, 0, 0, 0).getTime();
  }

  return null;
}

function parseTime(value: string): { hour: number; minute: number } | null {
  const match = value.match(/\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i);
  if (!match) return null;
  let hour = Number(match[1]) % 12;
  if (/p/i.test(match[3])) hour += 12;
  return { hour, minute: Number(match[2] ?? 0) };
}

function eventStart(dateMs: number, context: string): number {
  const date = new Date(dateMs);
  const time = parseTime(context);
  if (!time) {
    date.setHours(12, 0, 0, 0);
    return date.getTime();
  }
  date.setHours(time.hour, time.minute, 0, 0);
  return date.getTime();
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

function externalId(sourceId: string, title: string, start: number): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70);
  return `${sourceId}:${slug}:${new Date(start).toISOString().slice(0, 10)}`;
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
    const start = eventStart(parsedDate, timingContext);
    if (start < now - 3 * 60 * 60 * 1_000 || start > cutoff) continue;
    const time = parseTime(timingContext);
    const end = start + (time ? 60 : 24 * 60) * 60 * 1_000;
    const href = absoluteUrl(match[1], source.url);
    const location = eventLocation(after);
    const context = `${before} ${title} ${after}`.replace(/\s+/g, " ").trim();

    candidates.push({
      externalId: externalId(source.id, title, start),
      title,
      start: new Date(start).toISOString(),
      end: new Date(end).toISOString(),
      allDay: !time,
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
    const parsedDate = parseDate(title, now);
    if (parsedDate === null) continue;
    const start = eventStart(parsedDate, title);
    if (start < now - 3 * 60 * 60 * 1_000 || start > cutoff) continue;
    const looksActionable = /rsvp|register|deadline|apply|applications?|conference|workshop|fair|game|event|lecture|panel|competition|audition|concert|night|summit|class|training|open house|pop-?up/i.test(title);
    if (!looksActionable) continue;
    const time = parseTime(title);
    const href = absoluteUrl(match[1], source.url);

    candidates.push({
      externalId: externalId(source.id, title, start),
      title,
      start: new Date(start).toISOString(),
      end: new Date(start + (time ? 60 : 24 * 60) * 60 * 1_000).toISOString(),
      allDay: !time,
      description: "Public UT Dallas student announcement with an explicit upcoming date.",
      organizer: source.organizer,
      url: href,
      sourceIds: studentEmailSourceIds(title),
    });
  }

  return candidates.sort((left, right) => left.start.localeCompare(right.start));
}
