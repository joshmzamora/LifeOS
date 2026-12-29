/**
 * Shared-suite chore templates and the deterministic 3-person rotation.
 *
 * Weekly cadence has 6 instances (one trash run plus five cleaning
 * chores) and monthly cadence has 6, so every period splits evenly across
 * Josh, Joel and Arav: 2 weekly and 2 monthly instances each. Rotation is
 * pure and testable: assignee = PEOPLE[(templateIndex + periodIndex) % 3],
 * where periodIndex counts weeks (or months) from the epoch stored in
 * suite state. Over any 3 consecutive periods everyone has done every
 * chore exactly once. Manual swaps override the computed assignee.
 */
export const SUITE_PEOPLE = ["josh", "joel", "arav"] as const;
export type SuitePersonId = (typeof SUITE_PEOPLE)[number];

export const SUITE_PERSON_LABELS: Record<SuitePersonId, string> = {
  josh: "Josh",
  joel: "Joel",
  arav: "Arav",
};

export function isSuitePersonId(value: unknown): value is SuitePersonId {
  return SUITE_PEOPLE.includes(value as SuitePersonId);
}

/** First Monday of launch week; stored in suite state and changeable there. */
export const SUITE_EPOCH_MONDAY = "2026-12-07";

export type SuiteCadence = "weekly" | "monthly";

export interface SuiteTemplate {
  id: string;
  title: string;
  cadence: SuiteCadence;
  xp: number;
  /** UTC weekday (Mon=1..Sun=0) a weekly instance falls due, when pinned. */
  dueWeekday?: number;
  detail?: string;
}

export const WEEKLY_TEMPLATES: SuiteTemplate[] = [
  { id: "trash-mon", title: "Trash & recycling run", cadence: "weekly", xp: 10 },
  { id: "vacuum", title: "Vacuum common area", cadence: "weekly", xp: 15 },
  { id: "mop", title: "Mop hard floors", cadence: "weekly", xp: 20 },
  { id: "shower", title: "Shower/tub scrub", cadence: "weekly", xp: 20 },
  { id: "toilet", title: "Toilet + bathroom sink/mirror", cadence: "weekly", xp: 15 },
  { id: "reset", title: "Common-area reset (couch/entry)", cadence: "weekly", xp: 10 },
];

export const MONTHLY_TEMPLATES: SuiteTemplate[] = [
  { id: "couch-deep", title: "Deep clean behind/under couch", cadence: "monthly", xp: 30 },
  { id: "fridge", title: "Fridge wipe + expired-food toss", cadence: "monthly", xp: 25 },
  { id: "kitchen-deep", title: "Wipe shared surfaces", cadence: "monthly", xp: 35, detail: "Tables, shelves and baseboards" },
  { id: "bathroom-deep", title: "Bathroom deep clean", cadence: "monthly", xp: 30, detail: "Grout, faucets, cabinets, exhaust fan" },
  { id: "dust", title: "Dust fans, fixtures + blinds", cadence: "monthly", xp: 20 },
  { id: "windows", title: "Windows, mirrors + entry tidy", cadence: "monthly", xp: 20 },
];

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

function utcMidnightMs(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function isoDateOfMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function parseIsoDateMs(value: string): number {
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : utcMidnightMs(new Date());
}

const SUITE_TIME_ZONE = "America/Chicago";
const chicagoDayFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: SUITE_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function chicagoMidnightUtcMs(date: Date): number {
  try {
    const parts = chicagoDayFormat.formatToParts(date);
    const year = Number(parts.find((part) => part.type === "year")?.value);
    const month = Number(parts.find((part) => part.type === "month")?.value);
    const day = Number(parts.find((part) => part.type === "day")?.value);
    if (Number.isInteger(year) && Number.isInteger(month) && Number.isInteger(day) && year >= 1 && year <= 9999) {
      return Date.UTC(year, month - 1, day);
    }
  } catch {
    // Extreme timestamps can throw RangeError in Intl.DateTimeFormat.
  }
  return utcMidnightMs(date);
}

/** Monday (YYYY-MM-DD, America/Chicago) of the week containing the instant. */
export function mondayKeyOf(value: Date | string | number = new Date()): string {
  const date = value instanceof Date ? value : new Date(value);
  const valid = Number.isFinite(date.getTime()) ? date : new Date();
  const day = chicagoMidnightUtcMs(valid);
  const weekday = new Date(day).getUTCDay();
  const sinceMonday = (weekday + 6) % 7;
  return isoDateOfMs(day - sinceMonday * DAY_MS);
}

export function addWeekKey(mondayKey: string, weeks: number): string {
  return isoDateOfMs(parseIsoDateMs(mondayKey) + weeks * WEEK_MS);
}

export function weekIndexForMonday(mondayKey: string, epochMonday: string = SUITE_EPOCH_MONDAY): number {
  return Math.round((parseIsoDateMs(mondayKey) - parseIsoDateMs(epochMonday)) / WEEK_MS);
}

/** Month key (YYYY-MM, UTC) of the instant. */
export function monthKeyOf(value: Date | string | number = new Date()): string {
  const date = value instanceof Date ? value : new Date(value);
  const valid = Number.isFinite(date.getTime()) ? date : new Date();
  return `${valid.getUTCFullYear()}-${String(valid.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthIndexOfKey(monthKey: string): number {
  const [year, month] = monthKey.split("-");
  return Number(year) * 12 + (Number(month) - 1);
}

export function addMonthKey(monthKey: string, months: number): string {
  const index = monthIndexOfKey(monthKey) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function monthIndexForKey(monthKey: string, epochMonthKey: string = SUITE_EPOCH_MONDAY.slice(0, 7)): number {
  return monthIndexOfKey(monthKey) - monthIndexOfKey(epochMonthKey);
}

/** Deterministic rotation: every 3 periods everyone has done every chore. */
export function assigneeFor(templateIndex: number, periodIndex: number): SuitePersonId {
  const offset = ((templateIndex + periodIndex) % 3 + 3) % 3;
  return SUITE_PEOPLE[offset];
}

export interface SuiteInstance {
  id: string;
  templateId: string;
  title: string;
  cadence: SuiteCadence;
  xp: number;
  /** Monday key for weekly instances, YYYY-MM for monthly ones. */
  periodKey: string;
  assignee: SuitePersonId;
  completedBy: SuitePersonId | null;
  completedAt: string | null;
  /** The phone's own time for this completion, kept when the server had to use its clock instead. */
  claimedAt?: string;
}

export function suiteInstanceId(cadence: SuiteCadence, periodKey: string, templateId: string): string {
  return `${cadence}:${periodKey}:${templateId}`;
}

function buildPeriodInstances(
  templates: SuiteTemplate[],
  periodKey: string,
  periodIndex: number,
): SuiteInstance[] {
  return templates.map((template, templateIndex) => ({
    id: suiteInstanceId(template.cadence, periodKey, template.id),
    templateId: template.id,
    title: template.title,
    cadence: template.cadence,
    xp: template.xp,
    periodKey,
    assignee: assigneeFor(templateIndex, periodIndex),
    completedBy: null,
    completedAt: null,
  }));
}

/** Fresh (all-open) instances for the given week/month period keys. */
export function generateInstances(
  weekMondays: string[],
  monthKeys: string[],
  epochMonday: string = SUITE_EPOCH_MONDAY,
): SuiteInstance[] {
  const instances: SuiteInstance[] = [];
  for (const monday of weekMondays) {
    instances.push(...buildPeriodInstances(WEEKLY_TEMPLATES, monday, weekIndexForMonday(monday, epochMonday)));
  }
  for (const monthKey of monthKeys) {
    instances.push(...buildPeriodInstances(MONTHLY_TEMPLATES, monthKey, monthIndexForKey(monthKey, epochMonday.slice(0, 7))));
  }
  return instances;
}

/**
 * Periods the suite keeps materialized: recent history for streaks and
 * badges, the current period, and the next period so the board is ready.
 */
export function suitePeriodWindow(now: Date = new Date()): {
  weekMondays: string[];
  monthKeys: string[];
} {
  const currentMonday = mondayKeyOf(now);
  const weekMondays = Array.from({ length: 14 }, (_, index) => addWeekKey(currentMonday, index - 12));
  const currentMonth = monthKeyOf(now);
  const monthKeys = Array.from({ length: 6 }, (_, index) => addMonthKey(currentMonth, index - 4));
  return { weekMondays, monthKeys };
}

export function personLabel(personId: SuitePersonId): string {
  return SUITE_PERSON_LABELS[personId];
}
