import type {
  UtdDiningDayId,
  UtdDiningDaySchedule,
  UtdDiningLocation,
  UtdDiningScheduleItem,
} from "./dining";

function canonical(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|utd|university|of|texas|at|dallas)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function canonicalArea(value: string): string {
  return canonical(value.replace(/\([^)]*\)/g, " "));
}

function parseClock(value: string): number | null {
  const match = value.trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?$/);
  if (!match) return null;
  const minute = Number(match[2] ?? 0);
  if (minute > 59) return null;
  let hour = Number(match[1]);
  if (hour < 1 || hour > 12) return null;
  hour %= 12;
  if (match[3] === "p") hour += 12;
  return hour * 60 + minute;
}

function dallasClock(now: Date): { day: UtdDiningDayId; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    day: (values.weekday ?? "sunday").toLowerCase() as UtdDiningDayId,
    minutes: Number(values.hour ?? 0) * 60 + Number(values.minute ?? 0),
  };
}

export function isDiningServiceWindowOpen(window: string, nowMinutes: number): boolean {
  const parts = window.split(/\s*[–—-]\s*/);
  if (parts.length !== 2) return false;
  const start = parseClock(parts[0]);
  const end = parseClock(parts[1]);
  if (start === null || end === null) return false;

  if (end > start) return nowMinutes >= start && nowMinutes < end;
  if (end === start) return false;
  return nowMinutes >= start || nowMinutes < end;
}

function scheduleItemForLocation(
  location: UtdDiningLocation,
  items: UtdDiningScheduleItem[],
): UtdDiningScheduleItem | undefined {
  const venue = canonical(location.venue);
  const area = canonicalArea(location.area);
  const exact = items.find((item) => canonical(item.venue) === venue && canonicalArea(item.area) === area);
  if (exact) return exact;

  const venueMatches = items.filter((item) => canonical(item.venue) === venue);
  return venueMatches.length === 1 ? venueMatches[0] : undefined;
}

export function scheduledDiningOpenState(
  location: UtdDiningLocation,
  schedule: UtdDiningDaySchedule[],
  now = new Date(),
): boolean | undefined {
  const clock = dallasClock(now);
  const today = schedule.find((day) => day.id === clock.day);
  if (!today) return undefined;
  const item = scheduleItemForLocation(location, today.items);
  if (!item) return undefined;
  if (item.closed || item.windows.length === 0) return false;
  return item.windows.some((window) => isDiningServiceWindowOpen(window, clock.minutes));
}

export function reconcileDiningOpenStates(
  locations: UtdDiningLocation[],
  schedule: UtdDiningDaySchedule[],
  now = new Date(),
): UtdDiningLocation[] {
  const clock = dallasClock(now);
  const today = schedule.find((day) => day.id === clock.day);
  return locations.map((location) => {
    const scheduledOpen = scheduledDiningOpenState(location, schedule, now);
    if (scheduledOpen === undefined) return location;
    const scheduledItem = today ? scheduleItemForLocation(location, today.items) : undefined;

    // Dine On Campus can report every location as closed even while the published
    // UT Dallas schedule is inside an active service window. Keep positive live
    // signals, but pair the reconciled state with the official service windows
    // instead of retaining an upstream status message that may contradict it.
    const open = location.open === true || scheduledOpen;
    return {
      ...location,
      open,
      ...(scheduledItem && !scheduledItem.closed && scheduledItem.windows.length > 0
        ? { hours: scheduledItem.windows.join(" · ") }
        : {}),
      statusLabel: open ? "Open" : location.statusLabel,
    };
  });
}
