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

interface HoursRule {
  days: number[];
  startMinutes: number;
  endMinutes: number;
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
    .replace(/&amp;/gi, "&")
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
const DAY = "(?:Sun(?:day)?|Mon(?:day)?|Tue(?:s|sday|sday)?|Tuesday|Wed(?:nesday)?|Thu(?:r|rs|rsday|rsday)?|Thursday|Fri(?:day)?|Sat(?:urday)?)";

function extractHoursRules(value: string): HoursRule[] {
  const text = blockText(value)
    .replace(new RegExp(`\\s+(?=${DAY}(?:\\s|$))`, "gi"), "\n");
  const pattern = new RegExp(`^\\s*(${DAY}(?:\\s*(?:[–—-]|to|through|and|&|,)\\s*${DAY})*)\\s*(?:\\|)?\\s*(${TIME})\\s*[–—-]\\s*(${TIME})`, "gim");
  return [...text.matchAll(pattern)].flatMap((match) => {
    const days = parseDays(match[1]);
    const start = parseClock(match[2]);
    const end = parseClock(match[3]);
    if (days.length === 0 || start === null || end === null) return [];
    return [{ days, startMinutes: start, endMinutes: end <= start ? end + 1440 : end } satisfies HoursRule];
  });
}

function dallasParts(now: Date): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const day = DAY_INDEX[(values.weekday ?? "").toLowerCase()] ?? 0;
  const minutes = Number(values.hour ?? 0) * 60 + Number(values.minute ?? 0);
  return { day, minutes };
}

function facilityStatus(id: string, name: string, rules: HoursRule[], now: Date): UtdFacilityStatus {
  const { day, minutes } = dallasParts(now);
  const today = rules.find((rule) => rule.days.includes(day));
  const previousDay = (day + 6) % 7;
  const previous = rules.find((rule) => rule.days.includes(previousDay) && rule.endMinutes > 1440);

  let open = false;
  let closesAt: string | undefined;
  if (today && minutes >= today.startMinutes && minutes < today.endMinutes) {
    open = true;
    closesAt = formatClock(today.endMinutes);
  } else if (previous && minutes < previous.endMinutes - 1440) {
    open = true;
    closesAt = formatClock(previous.endMinutes);
  }

  const hoursToday = today
    ? `${formatClock(today.startMinutes)} – ${formatClock(today.endMinutes)}`
    : null;
  const opensAt = !open && today && minutes < today.startMinutes ? formatClock(today.startMinutes) : undefined;

  return {
    id,
    name,
    hoursToday,
    open: rules.length > 0 ? open : null,
    ...(closesAt ? { closesAt } : {}),
    ...(opensAt ? { opensAt } : {}),
  };
}

function h3Sections(html: string): Array<{ name: string; body: string }> {
  const headings = [...html.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi)];
  return headings.map((heading, index) => ({
    name: cleanCell(heading[1]),
    body: html.slice((heading.index ?? 0) + heading[0].length, headings[index + 1]?.index ?? html.length),
  }));
}

export function parseUtdLibraryStatus(html: string, now = new Date()): UtdFacilityStatus {
  const sections = h3Sections(html);
  const seasonal = sections.find((section) => /^(?:spring|summer|fall|winter)\s+hours$/i.test(section.name));
  const building = sections.find((section) => /^library building$/i.test(section.name));
  const rules = seasonal ? extractHoursRules(seasonal.body) : building ? extractHoursRules(building.body) : [];
  return facilityStatus("library", "McDermott Library", rules, now);
}

export function parseUtdRecreationStatuses(html: string, now = new Date()): UtdFacilityStatus[] {
  const facilityStart = html.search(/Facility Hours/i);
  const source = facilityStart >= 0 ? html.slice(facilityStart) : html;
  const sections = h3Sections(source);
  const targets = [
    { id: "activity-center", name: "Activity Center", pattern: /^activity center$/i },
    { id: "rec-center-west", name: "Rec Center West", pattern: /^rec center\s*west$/i },
    { id: "natatorium", name: "Natatorium", pattern: /^natatorium$/i },
  ];
  return targets.flatMap((target) => {
    const section = sections.find((candidate) => target.pattern.test(candidate.name));
    if (!section) return [];
    return [facilityStatus(target.id, target.name, extractHoursRules(section.body), now)];
  });
}
