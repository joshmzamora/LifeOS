import type { UtdFacilityStatus } from "@/lib/integrations/utd/campus-status";
import type {
  UtdDiningDayId,
  UtdDiningLocation,
  UtdDiningMenuCategory,
  UtdDiningScheduleItem,
} from "@/lib/integrations/utd/dining";

/** What goes on or beside a meal. One row for all of them, under the food. */
export const isSideStation = (name: string) => /condiments?|toppings?|dressings?|sauces?|fixings|salad bar|beverages?|drinks?/i.test(name);

// Put meals before condiment counters. Keep original relative order inside each group.
export function orderedDiningCategories(categories: UtdDiningMenuCategory[]): UtdDiningMenuCategory[] {
  return [...categories].sort((a, b) => Number(isSideStation(a.name)) - Number(isSideStation(b.name)));
}

export function campusStatusText(status: UtdFacilityStatus | null | undefined): string {
  if (!status || status.open === null) return "Status unavailable";
  if (status.open) return status.closesAt ? `Open until ${status.closesAt}` : "Open now";
  return status.opensAt ? `Closed · opens ${status.opensAt}` : "Closed now";
}

export function dallasDate(offset = 0): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const date = new Date(`${values.year}-${values.month}-${values.day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function shiftCampusDate(value: string, offset: number): string {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function campusDateLabel(value: string): string {
  const today = dallasDate();
  const tomorrow = dallasDate(1);
  if (value === today) return "Today";
  if (value === tomorrow) return "Tomorrow";
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T12:00:00Z`));
}

export function dallasWeekday(): UtdDiningDayId {
  return new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "America/Chicago" })
    .format(new Date())
    .toLowerCase() as UtdDiningDayId;
}

function comparableDiningName(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|utd|university|of|texas|at|dallas)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function liveDiningLocationFor(
  item: UtdDiningScheduleItem,
  locations: UtdDiningLocation[],
): UtdDiningLocation | undefined {
  const venue = comparableDiningName(item.venue);
  const candidates = locations.filter((location) => comparableDiningName(location.venue) === venue);
  if (candidates.length < 2) return candidates[0];
  const area = comparableDiningName(item.area.replace(/\([^)]*\)/g, " "));
  return candidates.find((location) => (
    comparableDiningName(location.area).includes(area)
    || area.includes(comparableDiningName(location.area))
  ));
}

/** A future day's schedule must not be overridden by today's live status. */
export function isDiningClosedForDay(
  item: UtdDiningScheduleItem,
  live: UtdDiningLocation | undefined,
  viewingToday: boolean,
): boolean {
  return item.closed || (viewingToday && live?.open === false);
}

/** Only a scheduled, explicitly live-open venue counts as open now. */
export function isDiningOpenNow(
  item: UtdDiningScheduleItem,
  live: UtdDiningLocation | undefined,
  viewingToday: boolean,
): boolean {
  return viewingToday && !item.closed && live?.open === true;
}
