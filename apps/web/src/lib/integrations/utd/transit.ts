export type UtdCometCruiserRouteId = "883-east" | "883-west";

export interface UtdTransitRouteSchedule {
  id: UtdCometCruiserRouteId;
  label: string;
  serviceWindow: string;
  frequencyMinutes: number | null;
  departureMinutes: number[];
  nextDepartures: string[];
}

export interface UtdTransitSnapshot {
  dayLabel: string;
  routes: UtdTransitRouteSchedule[];
  sourceUrl: string;
  trackerUrl: string;
  scheduled: true;
}

const CRUISER_URL = "https://services.utdallas.edu/transit/cruiser/";
const DART_883_URL = "https://www.dart.org/guide/transit-and-use/bus-routes/bus-route-detail/bus-route-883-utd-comet-cruiser";

function decodeHtml(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&ndash;|&#8211;/gi, "–")
    .replace(/&mdash;|&#8212;/gi, "—")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"');
}

export function utdTransitText(html: string): string {
  return decodeHtml(html)
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<\/(?:h[1-6]|p|li|div|section|article)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function serviceDay(now: Date): { label: string; match: string } {
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", weekday: "long" }).format(now);
  if (["Monday", "Tuesday", "Wednesday", "Thursday"].includes(weekday)) return { label: weekday, match: "Monday-Thursday" };
  return { label: weekday, match: weekday };
}

function parseClock(value: string): number | null {
  const match = value.match(/(\d{1,2}):(\d{2})\s*([ap])\.?m\.?/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = match[3].toLowerCase();
  if (hour === 12) hour = 0;
  if (meridiem === "p") hour += 12;
  return hour * 60 + minute;
}

function routeBlock(dayBlock: string, label: string, nextLabel?: string): string {
  const start = dayBlock.indexOf(label);
  if (start < 0) return "";
  const tail = dayBlock.slice(start + label.length);
  if (!nextLabel) return tail;
  const end = tail.indexOf(nextLabel);
  return end >= 0 ? tail.slice(0, end) : tail;
}

function nextScheduledDepartures(
  now: Date,
  serviceWindow: string,
  departureMinutes: number[],
  count = 5,
): string[] {
  const clocks = serviceWindow.match(/\d{1,2}:\d{2}\s*[ap]\.?m\.?/gi) ?? [];
  const start = clocks[0] ? parseClock(clocks[0]) : null;
  const end = clocks[1] ? parseClock(clocks[1]) : null;
  if (start === null || end === null || departureMinutes.length === 0) return [];

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const current = Number(values.hour) * 60 + Number(values.minute);
  const output: number[] = [];

  for (let hour = Math.floor(start / 60); hour <= Math.floor(end / 60) && output.length < count; hour += 1) {
    for (const minute of departureMinutes) {
      const candidate = hour * 60 + minute;
      if (candidate < start || candidate > end || candidate < current) continue;
      output.push(candidate);
      if (output.length >= count) break;
    }
  }

  return output.map((total) => {
    const hour24 = Math.floor(total / 60);
    const minute = total % 60;
    const hour12 = hour24 % 12 || 12;
    const meridiem = hour24 >= 12 ? "PM" : "AM";
    return `${hour12}:${String(minute).padStart(2, "0")} ${meridiem}`;
  });
}

function parseRoute(dayBlock: string, id: UtdCometCruiserRouteId, now: Date): UtdTransitRouteSchedule | null {
  const label = id === "883-east" ? "Route 883 East" : "Route 883 West";
  const nextLabel = id === "883-east" ? "Route 883 West" : undefined;
  const block = routeBlock(dayBlock, label, nextLabel);
  if (!block) return null;

  const serviceWindow = block.match(/Service runs\s+([^\n]+)/i)?.[1]?.trim() ?? "Published schedule";
  const transitCenterLine = block.match(/Departs from the University Transit Center\s*([^\n]+)/i)?.[1] ?? "";
  const frequency = transitCenterLine.match(/every\s+(\d+)\s+minutes/i);
  const departureMinutes = [...transitCenterLine.matchAll(/:(\d{2})\b/g)]
    .map((match) => Number(match[1]))
    .filter((minute, index, values) => minute >= 0 && minute < 60 && values.indexOf(minute) === index)
    .sort((left, right) => left - right);

  return {
    id,
    label,
    serviceWindow,
    frequencyMinutes: frequency ? Number(frequency[1]) : null,
    departureMinutes,
    nextDepartures: nextScheduledDepartures(now, serviceWindow, departureMinutes),
  };
}

export function parseUtdCometCruiserSchedule(html: string, now = new Date()): UtdTransitSnapshot | null {
  const text = utdTransitText(html);
  const day = serviceDay(now);
  const start = text.indexOf(day.match);
  if (start < 0) return null;
  const tail = text.slice(start + day.match.length);
  const nextHeading = ["Friday", "Saturday", "Sunday"].find((heading) => heading !== day.match && tail.indexOf(heading) >= 0);
  const dayBlock = nextHeading ? tail.slice(0, tail.indexOf(nextHeading)) : tail;
  const routes = [parseRoute(dayBlock, "883-east", now), parseRoute(dayBlock, "883-west", now)]
    .filter((route): route is UtdTransitRouteSchedule => Boolean(route));
  if (routes.length === 0) return null;
  return {
    dayLabel: day.label,
    routes,
    sourceUrl: CRUISER_URL,
    trackerUrl: DART_883_URL,
    scheduled: true,
  };
}
