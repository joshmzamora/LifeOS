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

function serviceWindowMinutes(window: string): { start: number; end: number } | null {
  const parts = window.split(/\s*[–—-]\s*/);
  if (parts.length !== 2) return null;
  const start = parseClock(parts[0]);
  const end = parseClock(parts[1]);
  return start === null || end === null ? null : { start, end };
}

export function isDiningServiceWindowOpen(window: string, nowMinutes: number): boolean {
  const times = serviceWindowMinutes(window);
  if (!times || times.end === times.start) return false;
  return times.end > times.start
    ? nowMinutes >= times.start && nowMinutes < times.end
    : nowMinutes >= times.start || nowMinutes < times.end;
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

const DINING_DAYS: UtdDiningDayId[] = [
  "sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday",
];

function diningScheduleState(
  location: UtdDiningLocation,
  schedule: UtdDiningDaySchedule[],
  clock: { day: UtdDiningDayId; minutes: number },
): { open: boolean; item: UtdDiningScheduleItem; windows: string[] } | undefined {
  // After midnight, only yesterday's overnight service can carry into today.
  // Today's own overnight window must not open until its evening start time.
  const previousDay = DINING_DAYS[(DINING_DAYS.indexOf(clock.day) + 6) % 7];
  const yesterday = schedule.find((day) => day.id === previousDay);
  const yesterdayItem = yesterday && scheduleItemForLocation(location, yesterday.items);
  const carryover = yesterdayItem?.closed ? undefined : yesterdayItem?.windows.find((window) => {
    const times = serviceWindowMinutes(window);
    return times !== null && times.end < times.start && clock.minutes < times.end;
  });
  if (carryover && yesterdayItem) {
    return { open: true, item: yesterdayItem, windows: [carryover] };
  }

  const today = schedule.find((day) => day.id === clock.day);
  const item = today && scheduleItemForLocation(location, today.items);
  if (!item) return undefined;
  if (item.closed) return { open: false, item, windows: [] };

  const open = item.windows.some((window) => {
    const times = serviceWindowMinutes(window);
    if (!times || times.end === times.start) return false;
    return times.end > times.start
      ? clock.minutes >= times.start && clock.minutes < times.end
      : clock.minutes >= times.start;
  });
  return { open, item, windows: item.windows };
}

export function scheduledDiningOpenState(
  location: UtdDiningLocation,
  schedule: UtdDiningDaySchedule[],
  now = new Date(),
): boolean | undefined {
  return diningScheduleState(location, schedule, dallasClock(now))?.open;
}

/**
 * Add today's scheduled places that no live feed named. UT Dallas lists only open
 * places and Dine On Campus uses other names, so a closed place would otherwise have
 * no status, or take the status of another building's venue with the same name.
 * Only a schedule read from the live page decides whether the added places are open.
 */
export function withScheduledDiningLocations(
  locations: UtdDiningLocation[],
  schedule: UtdDiningDaySchedule[],
  scheduleLive: boolean,
  now = new Date(),
): UtdDiningLocation[] {
  const clock = dallasClock(now);
  const items = schedule.find((day) => day.id === clock.day)?.items ?? [];
  const named = new Set(locations.map((location) => scheduleItemForLocation(location, items)));
  return [...locations, ...items.filter((item) => !named.has(item)).map((item): UtdDiningLocation => {
    const location: UtdDiningLocation = {
      area: item.area,
      venue: item.venue,
      hours: scheduleLive ? item.windows.join(" · ") || "Closed" : "",
      closingSoon: false,
      boost: false,
      deliveryRobot: false,
      sourceIds: ["utd-auxiliary"],
    };
    const open = scheduleLive ? diningScheduleState(location, schedule, clock)?.open : undefined;
    return open === undefined ? location : { ...location, open, statusLabel: open ? "Open" : "Closed" };
  })];
}

/** Apply a schedule read from the live page. Never pass the built-in snapshot: it knows nothing about breaks. */
export function reconcileDiningOpenStates(
  locations: UtdDiningLocation[],
  schedule: UtdDiningDaySchedule[],
  now = new Date(),
): UtdDiningLocation[] {
  const clock = dallasClock(now);
  return locations.map((location) => {
    const scheduled = diningScheduleState(location, schedule, clock);
    if (!scheduled) return location;

    // Keep positive live signals while correcting a blanket false upstream status.
    const open = location.open === true || scheduled.open;
    return {
      ...location,
      open,
      ...(!scheduled.item.closed && scheduled.windows.length > 0
        ? { hours: scheduled.windows.join(" · ") }
        // Closed all day. The live sentence may name another day's opening time.
        : scheduled.item.closed && !open ? { hours: "Closed" } : {}),
      statusLabel: open ? "Open" : location.statusLabel,
    };
  });
}
