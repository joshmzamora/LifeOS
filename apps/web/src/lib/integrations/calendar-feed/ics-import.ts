import type { RecurrenceRule } from "@lifeos/core";
import type { EventInput } from "@/lib/items/item-operations";

const DEFAULT_TIME_ZONE = "America/Chicago";
const MAX_EXPANDED_DAYS = 2_000;
/** LifeOS rejects longer notes, which would stop the import at that event. */
const MAX_NOTES_LENGTH = 4_000;

/** Windows zone names that Outlook and Exchange write as TZID. */
const WINDOWS_TIME_ZONES: Record<string, string> = {
  "Central Standard Time": "America/Chicago",
  "Eastern Standard Time": "America/New_York",
  "Mountain Standard Time": "America/Denver",
  "Pacific Standard Time": "America/Los_Angeles",
  "US Mountain Standard Time": "America/Phoenix",
  "US Eastern Standard Time": "America/Indiana/Indianapolis",
  "Alaskan Standard Time": "America/Anchorage",
  "Hawaiian Standard Time": "Pacific/Honolulu",
  "Atlantic Standard Time": "America/Halifax",
  "Central Standard Time (Mexico)": "America/Mexico_City",
  "Central America Standard Time": "America/Guatemala",
  "SA Pacific Standard Time": "America/Bogota",
  "E. South America Standard Time": "America/Sao_Paulo",
  "GMT Standard Time": "Europe/London",
  "Greenwich Standard Time": "Atlantic/Reykjavik",
  "W. Europe Standard Time": "Europe/Berlin",
  "Romance Standard Time": "Europe/Paris",
  "Central Europe Standard Time": "Europe/Budapest",
  "Central European Standard Time": "Europe/Warsaw",
  "Arabian Standard Time": "Asia/Dubai",
  "Pakistan Standard Time": "Asia/Karachi",
  "India Standard Time": "Asia/Kolkata",
  "SE Asia Standard Time": "Asia/Bangkok",
  "Singapore Standard Time": "Asia/Singapore",
  "China Standard Time": "Asia/Shanghai",
  "Tokyo Standard Time": "Asia/Tokyo",
  "Korea Standard Time": "Asia/Seoul",
  "AUS Eastern Standard Time": "Australia/Sydney",
  "tzone://Microsoft/Utc": "UTC",
  // Exchange display names.
  "Central Time (US & Canada)": "America/Chicago",
  "Eastern Time (US & Canada)": "America/New_York",
  "Mountain Time (US & Canada)": "America/Denver",
  "Pacific Time (US & Canada)": "America/Los_Angeles",
  "Arizona": "America/Phoenix",
  "Coordinated Universal Time": "UTC",
};

const DAY_INDEX: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

interface IcsProperty {
  name: string;
  params: Record<string, string>;
  value: string;
}

interface RawIcsEvent {
  properties: IcsProperty[];
}

interface ParsedDateTime {
  iso: string;
  localKey: string;
  timeZone: string;
  allDay: boolean;
}

interface ParsedEvent {
  uid: string;
  recurrenceId?: string;
  recurrenceIdKey?: string;
  title: string;
  start: ParsedDateTime;
  end: ParsedDateTime;
  description?: string;
  location?: string;
  categories?: string;
  status?: string;
  rrule?: Record<string, string>;
  /** Deleted occurrences, as local keys. */
  excluded: string[];
  /** Days from the UTC weekday of a UTC start to its local weekday. */
  weekdayShift: number;
}

export interface OutlookIcsImportItem {
  key: string;
  uid: string;
  recurrenceKey?: string;
  input: EventInput;
}

export interface OutlookIcsImportResult {
  items: OutlookIcsImportItem[];
  sourceEventCount: number;
  warnings: string[];
}

function unfoldIcs(text: string): string[] {
  return text
    .replace(/\r\n[ \t]/g, "")
    .replace(/\n[ \t]/g, "")
    .split(/\r?\n/);
}

/** Split on separators outside quotes: TZID="(UTC-06:00) Central Time (US & Canada)". */
export function splitIcsLine(line: string): { head: string[]; value: string } | null {
  const match = /^((?:[^":]|"[^"]*")+):(.*)$/.exec(line);
  if (!match) return null;
  return { head: match[1].match(/(?:[^";]|"[^"]*")+/g) ?? [], value: match[2] };
}

function splitProperty(line: string): IcsProperty | null {
  const split = splitIcsLine(line);
  if (!split) return null;
  const { value, head: [rawName, ...rawParams] } = split;
  const params: Record<string, string> = {};
  for (const rawParam of rawParams) {
    const equals = rawParam.indexOf("=");
    if (equals <= 0) continue;
    params[rawParam.slice(0, equals).toUpperCase()] = rawParam.slice(equals + 1).replace(/^"|"$/g, "");
  }
  return { name: rawName.toUpperCase(), params, value };
}

function rawEvents(text: string): RawIcsEvent[] {
  const events: RawIcsEvent[] = [];
  let current: IcsProperty[] | null = null;
  // An alarm inside an event has its own DESCRIPTION and SUMMARY.
  let nested = 0;
  for (const line of unfoldIcs(text)) {
    if (line === "BEGIN:VEVENT") {
      current = [];
      nested = 0;
      continue;
    }
    if (line === "END:VEVENT") {
      if (current) events.push({ properties: current });
      current = null;
      continue;
    }
    if (!current) continue;
    if (line.startsWith("BEGIN:")) nested += 1;
    if (line.startsWith("END:")) nested -= 1;
    if (nested > 0 || line.startsWith("END:")) continue;
    const property = splitProperty(line);
    if (property) current.push(property);
  }
  return events;
}

function property(event: RawIcsEvent, name: string): IcsProperty | undefined {
  return event.properties.find((item) => item.name === name);
}

/** One pass, so an escaped backslash before an "n" stays a backslash. */
export function unescapeIcsText(value: string): string {
  return value
    .replace(/\\([\\;,n])/gi, (_, escaped: string) => escaped.toLowerCase() === "n" ? "\n" : escaped)
    .trim();
}

/** The IANA zone for a TZID, or null when it is not one we can place in time. */
export function resolveIcsTimeZone(tzid: string): string | null {
  const name = tzid.replace(/^"|"$/g, "").replace(/^\((?:UTC|GMT)[^)]*\)\s*/i, "").trim();
  // Some apps prefix the zone with a vendor path: /mozilla.org/20050126_1/America/Chicago.
  const suffix = /[A-Za-z]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?$/.exec(name)?.[0];
  for (const zone of [WINDOWS_TIME_ZONES[name], name, suffix]) {
    if (!zone) continue;
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: zone });
      return zone;
    } catch {
      // Try the next reading of the name.
    }
  }
  return null;
}

function timeZoneFor(propertyValue: IcsProperty, fallback = DEFAULT_TIME_ZONE): string | null {
  const raw = propertyValue.params.TZID;
  return raw ? resolveIcsTimeZone(raw) : fallback;
}

function dateTimeParts(value: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} | null {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?Z?$/.exec(value);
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

function formatterParts(date: Date, timeZone: string): Record<string, number> {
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
      .map((part) => [part.type, Number(part.value)]),
  );
}

function localPartsToIso(parts: NonNullable<ReturnType<typeof dateTimeParts>>, timeZone: string): string {
  const target = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  let guess = target;
  for (let pass = 0; pass < 3; pass += 1) {
    const displayed = formatterParts(new Date(guess), timeZone);
    const displayedUtc = Date.UTC(
      displayed.year,
      displayed.month - 1,
      displayed.day,
      displayed.hour,
      displayed.minute,
      displayed.second,
    );
    const delta = target - displayedUtc;
    guess += delta;
    if (delta === 0) break;
  }
  return new Date(guess).toISOString();
}

function localKey(parts: NonNullable<ReturnType<typeof dateTimeParts>>, allDay = false): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const date = `${parts.year}${pad(parts.month)}${pad(parts.day)}`;
  if (allDay) return date;
  return `${date}T${pad(parts.hour)}${pad(parts.minute)}${pad(parts.second)}`;
}

function formatInstantAsLocalKey(iso: string, timeZone: string): string {
  const displayed = formatterParts(new Date(iso), timeZone);
  return localKey({
    year: displayed.year,
    month: displayed.month,
    day: displayed.day,
    hour: displayed.hour,
    minute: displayed.minute,
    second: displayed.second,
  });
}

function parseDateTime(value: IcsProperty, fallbackTimeZone = DEFAULT_TIME_ZONE): ParsedDateTime | null {
  const allDay = value.params.VALUE?.toUpperCase() === "DATE" || /^\d{8}$/.test(value.value);
  const parts = dateTimeParts(value.value);
  if (!parts) return null;
  const timeZone = timeZoneFor(value, fallbackTimeZone);
  if (!timeZone) return null;
  if (value.value.endsWith("Z")) {
    const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second));
    const iso = date.toISOString();
    return {
      iso,
      localKey: allDay ? localKey(parts, true) : formatInstantAsLocalKey(iso, timeZone),
      timeZone,
      allDay,
    };
  }
  return {
    iso: localPartsToIso(parts, timeZone),
    localKey: localKey(parts, allDay),
    timeZone,
    allDay,
  };
}

function parseRule(value: string | undefined): Record<string, string> | undefined {
  if (!value) return undefined;
  return Object.fromEntries(
    value.split(";")
      .map((part) => part.split("=", 2))
      .filter((entry): entry is [string, string] => entry.length === 2 && Boolean(entry[0]) && Boolean(entry[1]))
      .map(([key, ruleValue]) => [key.toUpperCase(), ruleValue]),
  );
}

function keyDay(key: string): number {
  return Date.UTC(Number(key.slice(0, 4)), Number(key.slice(4, 6)) - 1, Number(key.slice(6, 8)));
}

function parseEvent(event: RawIcsEvent, warnings: string[]): ParsedEvent | null {
  const uidValue = property(event, "UID")?.value?.trim();
  const startValue = property(event, "DTSTART");
  const endValue = property(event, "DTEND");
  if (!uidValue || !startValue || !endValue) {
    warnings.push("Skipped an Outlook item that did not contain UID, DTSTART, and DTEND.");
    return null;
  }
  const unknownZone = [startValue, endValue].map((value) => value.params.TZID).find((zone) => zone && !resolveIcsTimeZone(zone));
  if (unknownZone) {
    const title = unescapeIcsText(property(event, "SUMMARY")?.value ?? "") || "Untitled event";
    warnings.push(`Skipped “${title}” because its time zone, ${unknownZone}, is not recognized.`);
    return null;
  }
  const start = parseDateTime(startValue);
  const end = parseDateTime(endValue, start?.timeZone);
  if (!start || !end || Date.parse(end.iso) <= Date.parse(start.iso)) {
    warnings.push(`Skipped ${uidValue.slice(0, 12)}… because its time range could not be read.`);
    return null;
  }
  const recurrence = property(event, "RECURRENCE-ID");
  const recurrenceDate = recurrence ? parseDateTime(recurrence, start.timeZone) : null;
  return {
    uid: uidValue,
    recurrenceId: recurrence?.value,
    recurrenceIdKey: recurrenceDate?.localKey,
    title: unescapeIcsText(property(event, "SUMMARY")?.value ?? "") || "Untitled event",
    start,
    end,
    description: unescapeIcsText(property(event, "DESCRIPTION")?.value ?? "") || undefined,
    location: unescapeIcsText(property(event, "LOCATION")?.value ?? "") || undefined,
    categories: unescapeIcsText(property(event, "CATEGORIES")?.value ?? "") || undefined,
    status: property(event, "STATUS")?.value?.trim().toUpperCase(),
    rrule: parseRule(property(event, "RRULE")?.value),
    excluded: event.properties
      .filter((item) => item.name === "EXDATE")
      .flatMap((item) => item.value.split(",").map((value) => parseDateTime({ ...item, value: value.trim() }, start.timeZone)?.localKey))
      .filter((key): key is string => Boolean(key)),
    weekdayShift: startValue.value.endsWith("Z")
      ? Math.round((keyDay(start.localKey) - keyDay(startValue.value)) / 86_400_000)
      : 0,
  };
}

function categoryFor(event: ParsedEvent): string {
  if (event.categories) return event.categories.split(",")[0]?.trim() || "Imported";
  if (event.uid.toLowerCase().endsWith("@lifeos")) return "UT Dallas";
  return "Imported";
}

function notesFor(event: ParsedEvent, recurrenceKey?: string): string | undefined {
  const before = event.location ? [`Location: ${event.location}`] : [];
  const after: string[] = [];
  if (event.start.allDay) after.push("All-day event imported from Outlook.");
  after.push(`Outlook ICS UID: ${event.uid}`);
  if (recurrenceKey) after.push(`Outlook recurrence: ${recurrenceKey}`);
  const room = MAX_NOTES_LENGTH - [...before, "", ...after].join("\n\n").length;
  const description = event.description && event.description.length > room
    ? `${event.description.slice(0, Math.max(0, room - 1)).trimEnd()}…`
    : event.description;
  return [...before, description, ...after].filter(Boolean).join("\n\n") || undefined;
}

function baseItem(event: ParsedEvent, recurrence?: RecurrenceRule, recurrenceKey?: string): OutlookIcsImportItem {
  return {
    key: `${event.uid}::${recurrenceKey ?? "master"}`,
    uid: event.uid,
    ...(recurrenceKey ? { recurrenceKey } : {}),
    input: {
      title: event.title,
      start: event.start.iso,
      end: event.end.iso,
      category: categoryFor(event),
      schedulingType: "fixed",
      ...(recurrence ? { recurrence } : {}),
      ...(notesFor(event, recurrenceKey) ? { notes: notesFor(event, recurrenceKey) } : {}),
    },
  };
}

function coreRecurrence(event: ParsedEvent): RecurrenceRule | null {
  if (!event.rrule || event.rrule.FREQ !== "WEEKLY") return null;
  const interval = Math.max(1, Number(event.rrule.INTERVAL || 1) || 1);
  const daysOfWeek = (event.rrule.BYDAY ?? "")
    .split(",")
    .map((day) => DAY_INDEX[day.toUpperCase()])
    .filter((day): day is number => Number.isInteger(day))
    .map((day) => (day + event.weekdayShift + 7) % 7);
  let until: string | undefined;
  if (event.rrule.UNTIL) {
    const untilProperty: IcsProperty = {
      name: "UNTIL",
      params: event.rrule.UNTIL.endsWith("Z") ? {} : { TZID: event.start.timeZone },
      // A bare date includes that whole day, not just its first minute.
      value: /^\d{8}$/.test(event.rrule.UNTIL) && !event.start.allDay ? `${event.rrule.UNTIL}T235959` : event.rrule.UNTIL,
    };
    until = parseDateTime(untilProperty, event.start.timeZone)?.iso;
  }
  return {
    frequency: "weekly",
    interval,
    ...(daysOfWeek.length ? { daysOfWeek } : {}),
    ...(until ? { until } : {}),
  };
}

function recurrenceCount(rule: Record<string, string> | undefined): number | undefined {
  const raw = rule?.COUNT;
  if (raw === undefined || !/^[0-9]+$/.test(raw)) return undefined;
  const count = Number(raw);
  return Number.isSafeInteger(count) && count > 0 ? count : undefined;
}

function durationMs(event: ParsedEvent): number {
  return Date.parse(event.end.iso) - Date.parse(event.start.iso);
}

function exceptionChangesOccurrence(master: ParsedEvent, exception: ParsedEvent): boolean {
  if (exception.status === "CANCELLED") return true;
  if (!exception.recurrenceIdKey) return true;
  const sameLocalStart = exception.start.localKey === exception.recurrenceIdKey;
  return !sameLocalStart ||
    exception.title !== master.title ||
    durationMs(exception) !== durationMs(master) ||
    (exception.location ?? "") !== (master.location ?? "") ||
    (exception.description ?? "") !== (master.description ?? "");
}

function addCalendarDays(parts: NonNullable<ReturnType<typeof dateTimeParts>>, days: number) {
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return {
    ...parts,
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

function weekIndexFromAnchor(
  candidate: NonNullable<ReturnType<typeof dateTimeParts>>,
  anchor: NonNullable<ReturnType<typeof dateTimeParts>>,
  weekStartsOn: number,
): number {
  const candidateDate = Date.UTC(candidate.year, candidate.month - 1, candidate.day);
  const anchorDate = Date.UTC(anchor.year, anchor.month - 1, anchor.day);
  const anchorDay = new Date(anchorDate).getUTCDay();
  const anchorWeekStart = anchorDate - ((anchorDay - weekStartsOn + 7) % 7) * 86_400_000;
  return Math.floor((candidateDate - anchorWeekStart) / (7 * 86_400_000));
}

function expandRecurringMaster(
  master: ParsedEvent,
  exceptions: ParsedEvent[],
  warnings: string[],
  now: Date,
): OutlookIcsImportItem[] {
  const recurrence = coreRecurrence(master);
  if (!recurrence) {
    warnings.push(`Imported only the first occurrence of “${master.title}” because its recurrence rule is not supported yet.`);
    return [baseItem(master)];
  }
  const startParts = dateTimeParts(master.start.localKey);
  if (!startParts) return [baseItem(master)];
  const rule = master.rrule ?? {};
  const count = recurrenceCount(master.rrule);
  const days = recurrence.daysOfWeek?.length
    ? new Set(recurrence.daysOfWeek)
    : new Set([new Date(Date.UTC(startParts.year, startParts.month - 1, startParts.day)).getUTCDay()]);
  const untilMs = recurrence.until
    ? Date.parse(recurrence.until)
    : count
      ? Number.POSITIVE_INFINITY
      : Math.max(Date.parse(master.start.iso), now.getTime()) + 366 * 86_400_000;
  if (!recurrence.until && !count) warnings.push(`“${master.title}” has no recurrence end date, so LifeOS imported occurrences for the next year.`);
  const weekStartsOn = DAY_INDEX[(rule.WKST ?? "MO").toUpperCase()] ?? 1;
  const exceptionByKey = new Map(exceptions.filter((item) => item.recurrenceIdKey).map((item) => [item.recurrenceIdKey!, item]));
  const result: OutlookIcsImportItem[] = [];
  let cursor = startParts;
  let occurrenceCount = 0;
  for (let dayOffset = 0; dayOffset < MAX_EXPANDED_DAYS; dayOffset += 1) {
    const weekday = new Date(Date.UTC(cursor.year, cursor.month - 1, cursor.day)).getUTCDay();
    const weekIndex = weekIndexFromAnchor(cursor, startParts, weekStartsOn);
    if (weekIndex >= 0 && weekIndex % recurrence.interval === 0 && days.has(weekday)) {
      const occurrenceKey = localKey(cursor);
      const occurrenceStart = localPartsToIso(cursor, master.start.timeZone);
      if (Date.parse(occurrenceStart) > untilMs) break;
      // COUNT includes cancelled occurrences; only emitted items are skipped.
      occurrenceCount += 1;
      // All-day series identify an occurrence by its date alone.
      const dayKey = occurrenceKey.slice(0, 8);
      const exception = exceptionByKey.get(occurrenceKey) ?? exceptionByKey.get(dayKey);
      const deleted = master.excluded.includes(occurrenceKey) || master.excluded.includes(dayKey);
      if (exception ? exception.status !== "CANCELLED" : !deleted) {
        if (exception) {
          result.push(baseItem(exception, undefined, occurrenceKey));
        } else {
          const occurrence: ParsedEvent = {
            ...master,
            start: { ...master.start, iso: occurrenceStart, localKey: occurrenceKey },
            end: {
              ...master.end,
              iso: new Date(Date.parse(occurrenceStart) + durationMs(master)).toISOString(),
              localKey: occurrenceKey,
            },
            rrule: undefined,
          };
          result.push(baseItem(occurrence, undefined, occurrenceKey));
        }
      }
      if (count && occurrenceCount >= count) break;
    }
    cursor = addCalendarDays(cursor, 1);
  }
  if (count && occurrenceCount < count && !recurrence.until) {
    warnings.push(`“${master.title}” exceeded the import expansion limit before all ${count} occurrences were found.`);
  }
  return result;
}

function uniqueWarnings(warnings: string[]): string[] {
  return [...new Set(warnings)];
}

export function parseOutlookIcs(text: string, now = new Date()): OutlookIcsImportResult {
  const warnings: string[] = [];
  const source = rawEvents(text);
  const parsed = source.map((event) => parseEvent(event, warnings)).filter((event): event is ParsedEvent => Boolean(event));
  const grouped = new Map<string, ParsedEvent[]>();
  for (const event of parsed) grouped.set(event.uid, [...(grouped.get(event.uid) ?? []), event]);

  const items: OutlookIcsImportItem[] = [];
  for (const [uid, group] of grouped) {
    const masters = group.filter((event) => !event.recurrenceId);
    const exceptions = group.filter((event) => Boolean(event.recurrenceId));
    const master = masters[0];
    if (!master) {
      for (const exception of exceptions) {
        if (exception.status !== "CANCELLED") items.push(baseItem(exception, undefined, exception.recurrenceIdKey));
      }
      continue;
    }
    if (master.status === "CANCELLED") continue;
    if (!master.rrule) {
      items.push(baseItem(master));
      continue;
    }
    const recurrence = coreRecurrence(master);
    const count = recurrenceCount(master.rrule);
    if (master.rrule.COUNT !== undefined && count === undefined) {
      warnings.push(`Imported only the first occurrence of “${master.title}” because its recurrence COUNT is invalid.`);
      items.push(baseItem(master));
      continue;
    }
    // LifeOS recurrence rules have no COUNT field: expand finite series instead.
    if (recurrence && !count && !master.excluded.length && !exceptions.some((exception) => exceptionChangesOccurrence(master, exception))) {
      items.push(baseItem(master, recurrence));
      continue;
    }
    items.push(...expandRecurringMaster(master, exceptions, warnings, now));
    if (masters.length > 1) warnings.push(`Outlook contained multiple master events for ${uid.slice(0, 12)}…; LifeOS used the first one.`);
  }

  return {
    items: items.sort((left, right) => left.input.start.localeCompare(right.input.start) || left.input.title.localeCompare(right.input.title)),
    sourceEventCount: source.length,
    warnings: uniqueWarnings(warnings),
  };
}
