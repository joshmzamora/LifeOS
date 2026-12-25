/**
 * Pod stats: how often each of Josh, Joel and Arav opens a screen or uses a few features, by day.
 * This is the whole format, for the app and the Worker alike. A name from this list, a day and a
 * number are all that can be saved; there is no field for anything a person writes.
 * What counts as opening a screen is in visits.ts.
 */
import type { SuitePersonId } from "../suite/suite-model";

/** Every screen, with the name the page shows. The keys are saved, so never rename or reuse one. */
export const STAT_SCREENS = {
  home: "Home", calendar: "Events", gym: "Gym", chores: "Chores", dining: "Dining", tide: "Tide",
  hours: "Campus hours", todo: "To Do", settings: "Settings", stats: "Pod stats",
} as const;
/** The features worth knowing about before one is cut. */
export const STAT_USES = {
  "chore-done": "Checking off chores", "sticker-scan": "Chore stickers", "set-log": "Logging sets", "task-add": "Adding tasks",
  document: "The To Do document", track: "Track", "event-join": "Joining events", "dish-heart": "Hearting dishes",
  "tide-pet": "Petting Tide", extras: "Tide’s Extras", look: "Changing the look",
} as const;
export type StatScreen = keyof typeof STAT_SCREENS;
export type StatUse = keyof typeof STAT_USES;
export type StatName = StatScreen | StatUse;
/** A name added after the first release goes here with its day, so it isn't called unopened too soon. */
const ADDED_LATER: Partial<Record<StatName, string>> = {};

export const STATS_API = "/api/pod-stats";
/** About six months. Older days are deleted. */
export const KEPT_DAYS = 182;
/** Nothing is called unopened before Pod has counted this long. */
export const FAIR_DAYS = 14;
export const BATCH_DAYS = 31;
export const MOST_PER_DAY = 500;

export type DayCounts = Partial<Record<StatName, number>>;
export type StatDays = Record<string, DayCounts>;
/** One person's part. `round` goes up when they delete their counts or stop counting, so late ones from before are dropped. */
export interface StatsPerson { counting: boolean; since: string; round: number }
export type StatsChange =
  | { kind: "told" | "on" | "off" | "delete" }
  | { kind: "count"; id: string; round: number; days: StatDays };
export interface PodStats {
  /** Someone missing here hasn't seen the note about counting yet, so nothing of theirs is counted. */
  people: Partial<Record<SuitePersonId, StatsPerson & { days: StatDays }>>;
  /** Everything used by anyone in the kept days. */
  used: StatName[];
}

export const isStatScreen = (name: string): name is StatScreen => Object.hasOwn(STAT_SCREENS, name);
const isStatName = (name: string): name is StatName => isStatScreen(name) || Object.hasOwn(STAT_USES, name);

const DAY_MS = 86_400_000;
const dayTime = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const addDays = (day: string, days: number) => new Date(dayTime(day) + days * DAY_MS).toISOString().slice(0, 10);
export const mondayOf = (day: string) => addDays(day, -((new Date(dayTime(day)).getUTCDay() + 6) % 7));
const isDay = (value: string) => /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(dayTime(value)) && addDays(value, 0) === value;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isWhole = (value: unknown, least: number, most: number): value is number => Number.isInteger(value) && (value as number) >= least && (value as number) <= most;

/**
 * Null refuses the change. In a well-formed batch, names this version doesn't know and days out of
 * range are left out one at a time, so a newer app still gets the rest of its counts in.
 */
export function parseStatsChange(value: unknown, today: string): StatsChange | null {
  if (!isRecord(value)) return null;
  const { kind } = value;
  if (kind === "told" || kind === "on" || kind === "off" || kind === "delete") return { kind };
  if (kind !== "count" || typeof value.id !== "string" || !/^[\w-]{16,64}$/.test(value.id) || !isWhole(value.round, 0, 1e6) || !isRecord(value.days)) return null;
  const sent = Object.entries(value.days);
  if (sent.length > BATCH_DAYS) return null;
  const days: StatDays = {};
  for (const [day, counts] of sent) {
    if (!isDay(day) || !isRecord(counts)) return null;
    const kept: DayCounts = {};
    for (const [name, count] of Object.entries(counts)) {
      if (!isWhole(count, 1, MOST_PER_DAY)) return null;
      if (isStatName(name)) kept[name] = count;
    }
    // A day ahead of the Worker's clock is normal east of it.
    if (day >= addDays(today, -KEPT_DAYS) && day <= addDays(today, 1) && Object.keys(kept).length) days[day] = kept;
  }
  return Object.keys(days).length ? { kind, id: value.id, round: value.round, days } : null;
}

export type Period = "week" | "month";
/** This week from Monday, or it and the three weeks before. */
export const periodStart = (period: Period, today: string) => addDays(mondayOf(today), period === "week" ? 0 : -21);

type Line<T> = { name: T; count: number };
/** Folds the days of a period into one count per name, most used first. */
export function foldDays(days: StatDays, from: string, to: string): { screens: Line<StatScreen>[]; uses: Line<StatUse>[]; used: string[] } {
  const total = new Map<StatName, number>();
  const used = Object.keys(days).filter((day) => day >= from && day <= to).sort();
  for (const day of used) for (const [name, count] of Object.entries(days[day])) if (isStatName(name)) total.set(name, (total.get(name) ?? 0) + count);
  const lines = <T extends StatName>(names: object) => (Object.keys(names) as T[]).flatMap((name) => total.has(name) ? [{ name, count: total.get(name)! }] : [])
    .sort((left, right) => right.count - left.count);
  return { screens: lines<StatScreen>(STAT_SCREENS), uses: lines<StatUse>(STAT_USES), used };
}

/** What nobody has opened or used, and since when. `ready` is false until that is fair to say. */
export function unopened(stats: PodStats, today: string): { since: string | null; ready: boolean; screens: StatScreen[]; uses: StatUse[] } {
  const first = Object.values(stats.people).filter(({ counting }) => counting).map(({ since }) => since).sort()[0];
  if (!first) return { since: null, ready: false, screens: [], uses: [] };
  const since = first > addDays(today, -KEPT_DAYS) ? first : addDays(today, -KEPT_DAYS);
  const fair = addDays(today, -FAIR_DAYS);
  const missing = <T extends StatName>(names: object) => (Object.keys(names) as T[]).filter((name) => !stats.used.includes(name) && (ADDED_LATER[name] ?? since) <= fair);
  return { since, ready: since <= fair, screens: missing<StatScreen>(STAT_SCREENS), uses: missing<StatUse>(STAT_USES) };
}
