"use client";
import { resolveIcsTimeZone, splitIcsLine, unescapeIcsText } from "@/lib/integrations/calendar-feed/ics-import";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

const OUTLOOK_LINK_KEY = "lifeos.outlook.calendar.private-link.v1";
const OUTLOOK_SELECTED_KEY = "lifeos.outlook.study.calendars.v1";
const PRIVATE_CALENDAR_ID = "outlook-private-link";
const DEFAULT_TIME_ZONE = "America/Chicago";
const DAY_MS = 86_400_000;

export interface OutlookCalendarConnectionState {
  configured: boolean;
  connected: boolean;
  accountLabel?: string;
}

export interface OutlookCalendarChoice {
  id: string;
  name: string;
}

export interface OutlookCalendarEvent {
  id: string;
  calendarId: string;
  calendarName: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location?: string;
}

interface IcsProperty {
  value: string;
  params: Record<string, string>;
}

interface IcsDate {
  date: Date;
  allDay: boolean;
  timeZone: string;
  parts: {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
  };
}

interface IcsEvent {
  uid: string;
  title: string;
  location: string;
  start: IcsDate;
  end: IcsDate;
  rule?: Record<string, string>;
  exdates: Date[];
}

function storageAvailable(): boolean {
  return typeof window !== "undefined" && typeof profileLocalStorage() !== "undefined";
}

function privateCalendarUrl(): string {
  if (!storageAvailable()) return "";
  return profileLocalStorage().getItem(OUTLOOK_LINK_KEY)?.trim() ?? "";
}

function normalizePublishedUrl(raw: string): string | null {
  const value = raw.trim().replace(/^webcal:\/\//i, "https://");
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase();
    const looksLikeOutlook = host.includes("outlook") || host.includes("office365") || host.includes("office.com");
    if (!looksLikeOutlook) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function getOutlookCalendarConnectionState(): OutlookCalendarConnectionState {
  const connected = Boolean(privateCalendarUrl());
  return {
    configured: true,
    connected,
    ...(connected ? { accountLabel: "Private calendar link" } : {}),
  };
}

export async function beginOutlookCalendarAuthorization(): Promise<void> {
  if (typeof window === "undefined") return;
  const existing = privateCalendarUrl();
  const raw = window.prompt(
    "Paste your private Outlook ICS calendar link.\n\nGet it in Outlook web: Settings → Calendar → Shared calendars → Publish a calendar → choose details → Publish → copy the ICS link.\n\nLifeOS keeps the link on this device and uses it only to read your calendar.",
    existing,
  );
  if (raw === null) return;
  const normalized = normalizePublishedUrl(raw);
  if (!normalized) {
    window.alert("That does not look like an Outlook published ICS link. Copy the ICS link from Outlook's Publish a calendar section.");
    return;
  }
  profileLocalStorage().setItem(OUTLOOK_LINK_KEY, normalized);
  profileLocalStorage().setItem(OUTLOOK_SELECTED_KEY, JSON.stringify([PRIVATE_CALENDAR_ID]));
  window.location.reload();
}

export async function completeOutlookCalendarAuthorization(): Promise<boolean> {
  return false;
}

export function disconnectOutlookCalendar(): void {
  if (!storageAvailable()) return;
  profileLocalStorage().removeItem(OUTLOOK_LINK_KEY);
  profileLocalStorage().removeItem(OUTLOOK_SELECTED_KEY);
}

export async function listOutlookCalendars(): Promise<OutlookCalendarChoice[]> {
  if (!privateCalendarUrl()) return [];
  return [{ id: PRIVATE_CALENDAR_ID, name: "Outlook calendar" }];
}

function unfoldIcs(input: string): string[] {
  return input
    .replace(/\r\n[ \t]/g, "")
    .replace(/\n[ \t]/g, "")
    .split(/\r?\n/)
    .map((line) => line.trimEnd());
}

function parseProperty(line: string): { name: string; property: IcsProperty } | null {
  const split = splitIcsLine(line);
  if (!split) return null;
  const { head: pieces, value } = split;
  const name = (pieces.shift() ?? "").toUpperCase();
  if (!name) return null;
  const params: Record<string, string> = {};
  for (const piece of pieces) {
    const equals = piece.indexOf("=");
    if (equals <= 0) continue;
    params[piece.slice(0, equals).toUpperCase()] = piece.slice(equals + 1).replace(/^"|"$/g, "");
  }
  return { name, property: { value, params } };
}

function normalizedTimeZone(raw?: string): string {
  return (raw && resolveIcsTimeZone(raw)) || Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TIME_ZONE;
}

function partsInZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const record = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return {
    year: Number(record.year),
    month: Number(record.month),
    day: Number(record.day),
    hour: Number(record.hour),
    minute: Number(record.minute),
    second: Number(record.second),
  };
}

function zonedDate(parts: IcsDate["parts"], timeZone: string): Date {
  const desired = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  let guess = desired;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const actual = partsInZone(new Date(guess), timeZone);
    const rendered = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second);
    const difference = desired - rendered;
    guess += difference;
    if (difference === 0) break;
  }
  return new Date(guess);
}

function rawParts(value: string): IcsDate["parts"] | null {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?/.exec(value);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4] ?? 0),
    minute: Number(match[5] ?? 0),
    second: Number(match[6] ?? 0),
  };
}

function parseIcsDate(property: IcsProperty): IcsDate | null {
  const value = property.value.trim();
  const parts = rawParts(value);
  if (!parts) return null;
  const allDay = property.params.VALUE?.toUpperCase() === "DATE" || !value.includes("T");
  // A UTC series repeats on its UTC weekday and hour.
  const timeZone = /Z$/i.test(value) ? "UTC" : normalizedTimeZone(property.params.TZID);
  let date: Date;
  if (/Z$/i.test(value)) {
    date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second));
  } else {
    date = zonedDate(parts, timeZone);
  }
  return Number.isFinite(date.getTime()) ? { date, allDay, timeZone, parts } : null;
}

function parseRule(value: string): Record<string, string> {
  const rule: Record<string, string> = {};
  for (const piece of value.split(";")) {
    const equals = piece.indexOf("=");
    if (equals <= 0) continue;
    rule[piece.slice(0, equals).toUpperCase()] = piece.slice(equals + 1);
  }
  return rule;
}

function eventBlocks(input: string): Map<string, IcsProperty[]>[] {
  const blocks: Map<string, IcsProperty[]>[] = [];
  let current: Map<string, IcsProperty[]> | null = null;
  for (const line of unfoldIcs(input)) {
    if (line === "BEGIN:VEVENT") {
      current = new Map();
      continue;
    }
    if (line === "END:VEVENT") {
      if (current) blocks.push(current);
      current = null;
      continue;
    }
    if (!current) continue;
    const parsed = parseProperty(line);
    if (!parsed) continue;
    const values = current.get(parsed.name) ?? [];
    values.push(parsed.property);
    current.set(parsed.name, values);
  }
  return blocks;
}

function first(block: Map<string, IcsProperty[]>, name: string): IcsProperty | undefined {
  return block.get(name)?.[0];
}

function parseEvents(input: string): IcsEvent[] {
  const events: IcsEvent[] = [];
  // A changed or cancelled occurrence replaces the one its series would show.
  const replaced = new Map<string, Date[]>();
  for (const block of eventBlocks(input)) {
    const recurrenceId = first(block, "RECURRENCE-ID");
    const original = recurrenceId ? parseIcsDate(recurrenceId) : null;
    if (original) {
      const series = unescapeIcsText(first(block, "UID")?.value ?? "");
      replaced.set(series, [...(replaced.get(series) ?? []), original.date]);
    }
    if (first(block, "STATUS")?.value.toUpperCase() === "CANCELLED") continue;
    const startProperty = first(block, "DTSTART");
    if (!startProperty) continue;
    const start = parseIcsDate(startProperty);
    if (!start) continue;
    const endProperty = first(block, "DTEND");
    const parsedEnd = endProperty ? parseIcsDate(endProperty) : null;
    const fallbackMs = start.allDay ? DAY_MS : 60 * 60_000;
    const end: IcsDate = parsedEnd ?? {
      ...start,
      date: new Date(start.date.getTime() + fallbackMs),
    };
    if (end.date <= start.date) end.date = new Date(start.date.getTime() + fallbackMs);
    const exdates = (block.get("EXDATE") ?? []).flatMap((property) => property.value.split(",").flatMap((value) => {
      const parsed = parseIcsDate({ ...property, value });
      return parsed ? [parsed.date] : [];
    }));
    const uid = unescapeIcsText(first(block, "UID")?.value ?? crypto.randomUUID());
    events.push({
      uid,
      title: unescapeIcsText(first(block, "SUMMARY")?.value ?? "Untitled event") || "Untitled event",
      location: unescapeIcsText(first(block, "LOCATION")?.value ?? ""),
      start,
      end,
      ...(first(block, "RRULE") ? { rule: parseRule(first(block, "RRULE")!.value) } : {}),
      exdates,
    });
  }
  for (const event of events) if (event.rule) event.exdates.push(...(replaced.get(event.uid) ?? []));
  return events;
}

function weekdayCode(date: Date): string {
  return ["SU", "MO", "TU", "WE", "TH", "FR", "SA"][date.getUTCDay()];
}

function untilDate(value: string | undefined, timeZone: string): Date | null {
  if (!value) return null;
  // A bare date includes that whole day.
  const through = /^\d{8}$/.test(value.trim()) ? `${value.trim()}T235959` : value;
  return parseIcsDate({ value: through, params: { TZID: timeZone } })?.date ?? null;
}

function occurrenceEvent(event: IcsEvent, start: Date, duration: number): OutlookCalendarEvent {
  return {
    id: `${event.uid}:${start.toISOString()}`,
    calendarId: PRIVATE_CALENDAR_ID,
    calendarName: "Outlook calendar",
    title: event.title,
    start: start.toISOString(),
    end: new Date(start.getTime() + duration).toISOString(),
    allDay: event.start.allDay,
    ...(event.location ? { location: event.location } : {}),
  };
}

function overlaps(start: Date, end: Date, rangeStart: Date, rangeEnd: Date): boolean {
  return start < rangeEnd && end > rangeStart;
}

function expandEvent(event: IcsEvent, rangeStart: Date, rangeEnd: Date): OutlookCalendarEvent[] {
  const duration = Math.max(60_000, event.end.date.getTime() - event.start.date.getTime());
  if (!event.rule) {
    return overlaps(event.start.date, event.end.date, rangeStart, rangeEnd)
      ? [occurrenceEvent(event, event.start.date, duration)]
      : [];
  }

  const frequency = event.rule.FREQ?.toUpperCase();
  if (frequency !== "DAILY" && frequency !== "WEEKLY") {
    return overlaps(event.start.date, event.end.date, rangeStart, rangeEnd)
      ? [occurrenceEvent(event, event.start.date, duration)]
      : [];
  }

  const interval = Math.max(1, Number.parseInt(event.rule.INTERVAL ?? "1", 10) || 1);
  const until = untilDate(event.rule.UNTIL, event.start.timeZone);
  const byDay = (event.rule.BYDAY ?? "")
    .split(",")
    .map((value) => value.replace(/[^A-Z]/gi, "").toUpperCase())
    .filter(Boolean);
  const startLocalDay = Date.UTC(event.start.parts.year, event.start.parts.month - 1, event.start.parts.day);
  const rangeParts = partsInZone(new Date(rangeStart.getTime() - DAY_MS), event.start.timeZone);
  const endParts = partsInZone(new Date(rangeEnd.getTime() + DAY_MS), event.start.timeZone);
  const count = Number.parseInt(event.rule.COUNT ?? "", 10);
  // A limited series has to be counted from its first day.
  const firstDay = count > 0 ? startLocalDay : Math.max(startLocalDay, Date.UTC(rangeParts.year, rangeParts.month - 1, rangeParts.day));
  const weekStart = event.rule.WKST?.toUpperCase() === "SU" ? 0 : 1;
  const firstWeek = startLocalDay - ((new Date(startLocalDay).getUTCDay() - weekStart + 7) % 7) * DAY_MS;
  let counted = 0;
  const lastDay = Date.UTC(endParts.year, endParts.month - 1, endParts.day);
  const result: OutlookCalendarEvent[] = [];

  for (let day = firstDay, iterations = 0; day <= lastDay && iterations < 4000; day += DAY_MS, iterations += 1) {
    const diffDays = Math.floor((day - startLocalDay) / DAY_MS);
    if (diffDays < 0) continue;
    const dayDate = new Date(day);
    const matches = frequency === "DAILY"
      ? diffDays % interval === 0
      : Math.floor((day - firstWeek) / (7 * DAY_MS)) % interval === 0
        && (byDay.length ? byDay.includes(weekdayCode(dayDate)) : weekdayCode(dayDate) === weekdayCode(new Date(startLocalDay)));
    if (!matches) continue;
    counted += 1;
    if (count > 0 && counted > count) break;

    const occurrence = zonedDate({
      year: dayDate.getUTCFullYear(),
      month: dayDate.getUTCMonth() + 1,
      day: dayDate.getUTCDate(),
      hour: event.start.parts.hour,
      minute: event.start.parts.minute,
      second: event.start.parts.second,
    }, event.start.timeZone);
    if (until && occurrence > until) continue;
    if (event.exdates.some((date) => Math.abs(date.getTime() - occurrence.getTime()) < 60_000)) continue;
    const occurrenceEnd = new Date(occurrence.getTime() + duration);
    if (overlaps(occurrence, occurrenceEnd, rangeStart, rangeEnd)) result.push(occurrenceEvent(event, occurrence, duration));
  }
  return result;
}

export function parseOutlookCalendarIcs(input: string, rangeStart: Date, rangeEnd: Date): OutlookCalendarEvent[] {
  if (!input.includes("BEGIN:VCALENDAR")) throw new Error("Outlook did not return a valid ICS calendar.");
  const unique = new Map<string, OutlookCalendarEvent>();
  for (const event of parseEvents(input).flatMap((item) => expandEvent(item, rangeStart, rangeEnd))) {
    unique.set(`${event.id}:${event.start}`, event);
  }
  return [...unique.values()].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

export async function fetchSelectedOutlookEvents(calendarIds: string[], start: Date, end: Date): Promise<OutlookCalendarEvent[]> {
  if (!calendarIds.includes(PRIVATE_CALENDAR_ID)) return [];
  const url = privateCalendarUrl();
  if (!url) return [];
  const response = await fetch("/api/outlook/ics", {
    method: "POST",
    cache: "no-store",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url }),
  });
  if (!response.ok) {
    let message = `Outlook calendar refresh failed with ${response.status}.`;
    try {
      const payload = await response.json() as { error?: unknown };
      if (typeof payload.error === "string" && payload.error.trim()) message = payload.error.trim();
    } catch {
      // Keep the stable fallback.
    }
    throw new Error(message);
  }
  const ics = await response.text();
  return parseOutlookCalendarIcs(ics, start, end);
}