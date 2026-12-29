export type UtdParkingGarageId = "PS1" | "PS3" | "PS4";

export interface UtdParkingSpaceGroup {
  level: string;
  permit: string;
  available: number;
}

export interface UtdParkingGarage {
  id: UtdParkingGarageId;
  available: number;
  lastChecked?: string;
  spaces: UtdParkingSpaceGroup[];
}

export interface UtdFacilityStatus {
  id: string;
  name: string;
  hoursToday: string | null;
  open: boolean | null;
  closesAt?: string;
  opensAt?: string;
}

interface HoursWindow {
  startMinutes: number;
  /** Past 1440 when it closes after midnight. */
  endMinutes: number;
}

interface HoursRule {
  days: number[];
  windows: HoursWindow[];
}

interface HeadingSection {
  name: string;
  body: string;
}

const DAY_INDEX: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

function decodeHtml(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;|&#0*38;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ndash;|&#8211;/gi, "–")
    .replace(/&mdash;|&#8212;/gi, "—")
    .replace(/&#8217;/g, "’");
}

function cleanCell(value: string): string {
  return decodeHtml(value)
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function blockText(value: string): string {
  return decodeHtml(value)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|li|div|section|article|h[1-6]|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n+ */g, "\n")
    .trim();
}

function tableRows(html: string): string[][] {
  return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
    .map((row) => [...row[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)]
      .map((cell) => cleanCell(cell[1]))
      .filter(Boolean))
    .filter((cells) => cells.length > 0);
}

export function parseUtdParkingGarages(html: string): UtdParkingGarage[] {
  const markers = [...html.matchAll(/>\s*(PS[134])\s*</gi)]
    .map((match) => ({ id: match[1].toUpperCase() as UtdParkingGarageId, index: match.index ?? 0 }));
  const firstByGarage = new Map<UtdParkingGarageId, number>();
  for (const marker of markers) {
    if (!firstByGarage.has(marker.id)) firstByGarage.set(marker.id, marker.index);
  }

  const ordered = (["PS1", "PS3", "PS4"] as UtdParkingGarageId[])
    .flatMap((id) => firstByGarage.has(id) ? [{ id, index: firstByGarage.get(id) as number }] : [])
    .sort((left, right) => left.index - right.index);

  return ordered.flatMap((marker, index) => {
    const end = ordered[index + 1]?.index ?? html.length;
    const section = html.slice(marker.index, end);
    const spaces = tableRows(section).flatMap((cells) => {
      if (cells.length < 3 || /level/i.test(cells[0]) || /available spaces/i.test(cells.join(" "))) return [];
      const available = Number.parseInt(cells[cells.length - 1].replace(/[^0-9-]/g, ""), 10);
      if (!Number.isFinite(available)) return [];
      return [{
        level: cells[0],
        permit: cells.slice(1, -1).join(" "),
        available: Math.max(0, available),
      } satisfies UtdParkingSpaceGroup];
    });
    if (spaces.length === 0) return [];
    const text = blockText(section);
    const lastChecked = text.match(/Last Checked\s+(.+?)\s+Check Again/i)?.[1]?.trim();
    return [{
      id: marker.id,
      available: spaces.reduce((sum, item) => sum + item.available, 0),
      ...(lastChecked ? { lastChecked } : {}),
      spaces,
    } satisfies UtdParkingGarage];
  });
}

function normalizeDayToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z]/g, "");
}

function parseDays(value: string): number[] {
  const normalized = value
    .replace(/\bthrough\b|\bto\b/gi, "-")
    .replace(/[–—]/g, "-")
    .replace(/\band\b|&/gi, ",");
  const range = normalized.match(/^\s*([A-Za-z]+)\s*-\s*([A-Za-z]+)\s*$/);
  if (range) {
    const start = DAY_INDEX[normalizeDayToken(range[1])];
    const end = DAY_INDEX[normalizeDayToken(range[2])];
    if (start === undefined || end === undefined) return [];
    const output: number[] = [start];
    let current = start;
    while (current !== end && output.length < 7) {
      current = (current + 1) % 7;
      output.push(current);
    }
    return output;
  }
  return [...new Set(normalized.split(/[;,]/)
    .map((item) => DAY_INDEX[normalizeDayToken(item)])
    .filter((day): day is number => day !== undefined))];
}

function parseClock(value: string): number | null {
  const clean = value.trim().toLowerCase().replace(/\./g, "");
  if (clean === "noon") return 12 * 60;
  if (clean === "midnight") return 0;
  const match = clean.match(/^(\d{1,2})(?::(\d{2}))?\s*([ap]m)$/);
  if (!match) return null;
  let hour = Number(match[1]) % 12;
  const minute = Number(match[2] ?? 0);
  if (match[3] === "pm") hour += 12;
  return hour * 60 + minute;
}

function formatClock(minutes: number): string {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  const hour24 = Math.floor(normalized / 60);
  const minute = normalized % 60;
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour = hour24 % 12 || 12;
  return `${hour}:${String(minute).padStart(2, "0")} ${suffix}`;
}

const TIME = "(?:Noon|Midnight|\\d{1,2}(?::\\d{2})?\\s*[ap]\\.?m\\.?)";
const DAY = "(?:Sun(?:day)?|Mon(?:day)?|Tue(?:s|sday)?|Wed(?:nesday)?|Thu(?:r|rs|rsday)?|Fri(?:day)?|Sat(?:urday)?)";

const WINDOW = `${TIME}\\s*[–—-]\\s*${TIME}`;
/** One day can have two sessions: "7 a.m. – 1 p.m. & 4 p.m. – 10 p.m." */
const WINDOWS = `${WINDOW}(?:\\s*(?:&|,|;|and)\\s*${WINDOW})*`;

function parseWindows(value: string): HoursWindow[] {
  return [...value.matchAll(new RegExp(`(${TIME})\\s*[–—-]\\s*(${TIME})`, "gi"))].flatMap(([, opens, closes]) => {
    const start = parseClock(opens);
    const end = parseClock(closes);
    return start === null || end === null ? [] : [{ startMinutes: start, endMinutes: end <= start ? end + 1440 : end }];
  });
}

function extractHoursRules(value: string): HoursRule[] {
  const text = blockText(value);
  const pattern = new RegExp(`^\\s*(${DAY}(?:\\s*(?:[–—-]|to|through|and|&|,)\\s*${DAY})*)\\s*(?:\\|)?\\s*(${WINDOWS})`, "gim");
  return [...text.matchAll(pattern)].flatMap((match) => {
    const days = parseDays(match[1]);
    const windows = parseWindows(match[2]);
    return days.length > 0 && windows.length > 0 ? [{ days, windows }] : [];
  });
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\\.?";
const DATE_NUMBER = "(\\d{1,2})(?:st|nd|rd|th)?";

const DAYS_BEFORE_MONTH = [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335];

/** Published hours for one date, such as "Winter Break: Dec. 17 – Jan. 10 | Closed"; undefined when that date is not listed. */
function datedHours(value: string, date: { month: number; date: number }): HoursWindow[] | "closed" | undefined {
  const pattern = new RegExp(`^\\s*(?:[^\\n:|]+:\\s*)?(?:${DAY}\\.?,?\\s+)?(${MONTH})\\s*${DATE_NUMBER}(?:\\s*[–—-]\\s*(${MONTH})?\\s*${DATE_NUMBER})?\\s*\\|\\s*(?:(closed)|(${WINDOWS}))`, "gim");
  const ordinal = (month: string, day: string) => (MONTHS.indexOf(month.slice(0, 3).toLowerCase()) + 1) * 100 + Number(day);
  const dayOfYear = (month: string, day: string) => DAYS_BEFORE_MONTH[MONTHS.indexOf(month.slice(0, 3).toLowerCase())] + Number(day);
  const target = date.month * 100 + date.date;
  // UREC sometimes appends single-day open hours right below a wider break closure range.
  let best: { span: number; value: HoursWindow[] | "closed" } | undefined;
  for (const [, firstMonth, firstDay, lastMonth, lastDay, closed, windows] of blockText(value).matchAll(pattern)) {
    const first = ordinal(firstMonth, firstDay);
    const last = lastDay ? ordinal(lastMonth ?? firstMonth, lastDay) : first;
    // A range such as Dec. 17 – Jan. 10 crosses the new year.
    if (first <= last ? target < first || target > last : target < first && target > last) continue;
    const span = lastDay ? (dayOfYear(lastMonth ?? firstMonth, lastDay) - dayOfYear(firstMonth, firstDay) + 366) % 366 : 0;
    const parsed = closed ? "closed" as const : parseWindows(windows);
    if (parsed !== "closed" && parsed.length === 0) continue;
    if (!best || span <= best.span) best = { span, value: parsed };
  }
  return best?.value;
}

function dallasParts(now: Date): { day: number; minutes: number; month: number; date: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    weekday: "short",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const day = DAY_INDEX[(values.weekday ?? "").toLowerCase()] ?? 0;
  const minutes = Number(values.hour ?? 0) * 60 + Number(values.minute ?? 0);
  return { day, minutes, month: Number(values.month ?? 1), date: Number(values.day ?? 1) };
}

function facilityStatus(id: string, name: string, rules: HoursRule[], now: Date, adjustments = ""): UtdFacilityStatus {
  const { day, minutes } = dallasParts(now);
  const hoursOn = (weekday: number, at: Date) => datedHours(adjustments, dallasParts(at))
    ?? rules.find((rule) => rule.days.includes(weekday))?.windows;
  const hours = hoursOn(day, now);
  const today = !hours || hours === "closed" ? [] : hours;
  // Two hours before midnight is the previous Dallas date, even on DST days.
  const earlier = hoursOn((day + 6) % 7, new Date(now.getTime() - (minutes + 121) * 60_000));
  const current = today.find((window) => minutes >= window.startMinutes && minutes < window.endMinutes)
    // Last night's closing time can be after midnight.
    ?? (Array.isArray(earlier) ? earlier.find((window) => minutes < window.endMinutes - 1440) : undefined);
  const open = current !== undefined;
  const closesAt = current && formatClock(current.endMinutes);
  const next = open ? undefined : today.find((window) => minutes < window.startMinutes);
  const opensAt = next && formatClock(next.startMinutes);
  const hoursToday = today.length > 0
    ? today.map((window) => `${formatClock(window.startMinutes)} – ${formatClock(window.endMinutes)}`).join(" · ")
    : hours === "closed" ? "Closed" : null;

  return {
    id,
    name,
    hoursToday,
    open: rules.length > 0 || hours ? open : null,
    ...(closesAt ? { closesAt } : {}),
    ...(opensAt ? { opensAt } : {}),
  };
}

function headingSections(html: string, level: 2 | 3): HeadingSection[] {
  const pattern = new RegExp(`<h${level}\\b[^>]*>([\\s\\S]*?)<\\/h${level}>`, "gi");
  const headings = [...html.matchAll(pattern)];
  return headings.map((heading, index) => ({
    name: cleanCell(heading[1]),
    body: html.slice((heading.index ?? 0) + heading[0].length, headings[index + 1]?.index ?? html.length),
  }));
}

function h3Sections(html: string): HeadingSection[] {
  return headingSections(html, 3);
}

function namedSeason(value: string): "spring" | "summer" | "fall" | "winter" | null {
  const match = value.toLowerCase().match(/\b(spring|summer|fall|winter)\b/);
  return match ? match[1] as "spring" | "summer" | "fall" | "winter" : null;
}

function seasonMatchesMonth(season: ReturnType<typeof namedSeason>, month: number): boolean {
  if (!season) return true;
  if (season === "winter") return month === 12 || month === 1;
  if (season === "spring") return month >= 2 && month <= 5;
  if (season === "summer") return month >= 5 && month <= 8;
  return month >= 8 && month <= 11;
}

function currentSeasonalSection(sections: HeadingSection[], now: Date): HeadingSection | undefined {
  const { month } = dallasParts(now);
  const seasonal = sections.filter((section) => /\b(?:spring|summer|fall|winter)\b.*\bhours\b/i.test(section.name));
  return seasonal.find((section) => seasonMatchesMonth(namedSeason(section.name), month));
}

export function parseUtdLibraryStatus(html: string, now = new Date()): UtdFacilityStatus {
  const sections = h3Sections(html);
  const seasonal = currentSeasonalSection(sections, now);
  const building = sections.find((section) => /^library building$/i.test(section.name));
  const seasonalRules = seasonal ? extractHoursRules(seasonal.body) : [];
  const buildingRules = building ? extractHoursRules(building.body) : [];
  const rules = seasonalRules.length > 0 ? seasonalRules : buildingRules;
  // Breaks and holidays have their own section. Never read dates from the rest of the page.
  const adjustments = sections.filter((section) => /\b(?:holidays?|intersession|breaks?|closures?|closed)\b/i.test(section.name))
    .map((section) => section.body).join("\n");
  return facilityStatus("library", "McDermott Library", rules, now, adjustments);
}

function currentFacilityHoursBlock(html: string, now: Date): string | null {
  const blocks = headingSections(html, 2).filter((section) => /\bfacility hours\b/i.test(section.name));
  if (blocks.length === 0) {
    const facilityStart = html.search(/Facility Hours/i);
    return facilityStart >= 0 ? html.slice(facilityStart) : null;
  }

  const { month, date } = dallasParts(now);
  // Spring starts in mid-January. Its hours apply from the January date it gives, or when nothing else covers January.
  // Any other date is a leftover, such as "Fall hours will begin August 24th".
  const spring = month === 1 ? blocks.find((section) => namedSeason(section.name) === "spring") : undefined;
  const begins = spring && blockText(spring.body).match(new RegExp(`\\bbegins?\\b[^\\n|]*?\\bJan(?:uary)?\\.?\\s*${DATE_NUMBER}`, "i"));
  const started = !begins || Number(begins[1]) <= date;
  if (spring && begins && started) return spring.body;
  const matching = blocks.find((section) => seasonMatchesMonth(namedSeason(section.name), month));
  if (matching) return matching.body;

  const generic = blocks.find((section) => namedSeason(section.name) === null);
  // The fall term runs into December. Winter break closures arrive as dated adjustments.
  const fall = month === 12 ? blocks.find((section) => namedSeason(section.name) === "fall") : undefined;
  return (generic ?? fall ?? (started ? spring : undefined))?.body ?? null;
}

export function parseUtdRecreationStatuses(html: string, now = new Date()): UtdFacilityStatus[] {
  const sections = h3Sections(currentFacilityHoursBlock(html, now) ?? "");
  const adjustedSections = headingSections(html, 2)
    .filter((section) => /\badjusted hours\b/i.test(section.name))
    .flatMap((section) => h3Sections(section.body));
  const targets = [
    { id: "activity-center", name: "Activity Center", pattern: /^activity center$/i },
    { id: "rec-center-west", name: "Rec Center West", pattern: /^rec center\s*west$/i },
    { id: "natatorium", name: "Natatorium", pattern: /^natatorium$/i },
  ];
  return targets.flatMap((target) => {
    const matches = (section: HeadingSection) => target.pattern.test(section.name);
    const rules = extractHoursRules(sections.find(matches)?.body ?? "");
    const adjustments = adjustedSections.find(matches)?.body ?? "";
    if (rules.length === 0 && !datedHours(adjustments, dallasParts(now))) return [];
    return [facilityStatus(target.id, target.name, rules, now, adjustments)];
  });
}
