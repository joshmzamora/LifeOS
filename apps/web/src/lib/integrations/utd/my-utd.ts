import type { LifeOSSnapshot } from "@lifeos/core";
import { expandEvents } from "@/lib/dates/calendar";

export type UtdHomeModuleId = "dining" | "parking" | "transit" | "library" | "recreation";
export type UtdFavoriteId =
  | "campus-map"
  | "coursebook"
  | "elearning"
  | "galaxy"
  | "dining"
  | "parking"
  | "ps3"
  | "events"
  | "transit"
  | "883-west"
  | "library"
  | "urec"
  | "ecsw";

export interface UtdHomePreferences {
  moduleOrder: UtdHomeModuleId[];
  hiddenModules: UtdHomeModuleId[];
  favorites: UtdFavoriteId[];
  autoRank: boolean;
}

export type UtdHomeUsage = Partial<Record<UtdHomeModuleId, number>>;

export interface UtdNextCommitment {
  kind: "event" | "work-session";
  id: string;
  title: string;
  start: string;
  end: string;
  location?: string;
}

export const UTD_HOME_STORAGE_KEY = "lifeos.utd-home.v1";
export const UTD_HOME_USAGE_STORAGE_KEY = "lifeos.utd-home-usage.v1";

export const DEFAULT_UTD_HOME_PREFERENCES: UtdHomePreferences = {
  moduleOrder: ["dining", "parking", "transit", "library", "recreation"],
  hiddenModules: [],
  favorites: ["campus-map", "coursebook", "elearning", "galaxy"],
  autoRank: true,
};

const MOBILE_AUTO_PRIORITY: UtdHomeModuleId[] = ["dining", "recreation", "library", "parking", "transit"];

const MODULE_IDS = new Set<UtdHomeModuleId>(DEFAULT_UTD_HOME_PREFERENCES.moduleOrder);
const FAVORITE_IDS = new Set<UtdFavoriteId>([
  "campus-map",
  "coursebook",
  "elearning",
  "galaxy",
  "dining",
  "parking",
  "ps3",
  "events",
  "transit",
  "883-west",
  "library",
  "urec",
  "ecsw",
]);
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function uniqueKnown<T extends string>(value: unknown, known: Set<T>): T[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is T => typeof item === "string" && known.has(item as T)))];
}

export function normalizeUtdHomePreferences(value: unknown): UtdHomePreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_UTD_HOME_PREFERENCES };
  }
  const record = value as Partial<UtdHomePreferences>;
  const storedOrder = uniqueKnown(record.moduleOrder, MODULE_IDS);
  const moduleOrder = [
    ...storedOrder,
    ...DEFAULT_UTD_HOME_PREFERENCES.moduleOrder.filter((id) => !storedOrder.includes(id)),
  ];
  return {
    moduleOrder,
    hiddenModules: uniqueKnown(record.hiddenModules, MODULE_IDS),
    favorites: uniqueKnown(record.favorites, FAVORITE_IDS).slice(0, 8),
    autoRank: record.autoRank !== false,
  };
}

export function readUtdHomePreferences(storage: Pick<Storage, "getItem">): UtdHomePreferences {
  try {
    const raw = storage.getItem(UTD_HOME_STORAGE_KEY);
    return raw ? normalizeUtdHomePreferences(JSON.parse(raw)) : { ...DEFAULT_UTD_HOME_PREFERENCES };
  } catch {
    return { ...DEFAULT_UTD_HOME_PREFERENCES };
  }
}

export function saveUtdHomePreferences(
  storage: Pick<Storage, "setItem">,
  value: UtdHomePreferences,
): UtdHomePreferences {
  const normalized = normalizeUtdHomePreferences(value);
  storage.setItem(UTD_HOME_STORAGE_KEY, JSON.stringify(normalized));
  return normalized;
}

export function readUtdHomeUsage(storage: Pick<Storage, "getItem">): UtdHomeUsage {
  try {
    const raw = storage.getItem(UTD_HOME_USAGE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return Object.fromEntries(
      Object.entries(parsed).filter(([id, value]) => MODULE_IDS.has(id as UtdHomeModuleId) && typeof value === "number" && Number.isFinite(value) && value >= 0),
    ) as UtdHomeUsage;
  } catch {
    return {};
  }
}

export function recordUtdHomeUsage(
  storage: Pick<Storage, "getItem" | "setItem">,
  id: UtdHomeModuleId,
): UtdHomeUsage {
  const current = readUtdHomeUsage(storage);
  const next = { ...current, [id]: (current[id] ?? 0) + 1 };
  storage.setItem(UTD_HOME_USAGE_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function rankUtdHomeModules(
  preferences: UtdHomePreferences,
  usage: UtdHomeUsage,
  limit = 3,
): UtdHomeModuleId[] {
  const visible = preferences.moduleOrder.filter((id) => !preferences.hiddenModules.includes(id));
  if (!preferences.autoRank) return visible.slice(0, limit);
  const priority = new Map(MOBILE_AUTO_PRIORITY.map((id, index) => [id, index]));
  return [...visible].sort((left, right) => {
    const usageDifference = (usage[right] ?? 0) - (usage[left] ?? 0);
    if (usageDifference !== 0) return usageDifference;
    return (priority.get(left) ?? 99) - (priority.get(right) ?? 99);
  }).slice(0, limit);
}

function eventLocation(notes: string | undefined): string | undefined {
  const match = notes?.match(/(?:^|\n)Location:\s*([^\n]+)/i);
  return match?.[1]?.trim() || undefined;
}

export function nextUtdLifeCommitment(
  snapshot: LifeOSSnapshot,
  now = new Date(),
): UtdNextCommitment | null {
  const nowMs = now.getTime();
  const directEvents: UtdNextCommitment[] = snapshot.events
    .filter((event) => !event.recurrence && Date.parse(event.end) >= nowMs)
    .map((event) => {
      const location = eventLocation(event.notes);
      return {
        kind: "event" as const,
        id: event.id,
        title: event.title,
        start: event.start,
        end: event.end,
        ...(location ? { location } : {}),
      };
    });

  const recurringEvents = snapshot.events.filter((event) => event.recurrence);
  const maxIntervalWeeks = recurringEvents.reduce((largest, event) => {
    const interval = event.recurrence?.interval;
    return Number.isFinite(interval) && interval && interval > 0
      ? Math.max(largest, interval)
      : largest;
  }, 1);
  const recurrenceWindowEnd = new Date(nowMs + (maxIntervalWeeks + 1) * WEEK_MS);
  const recurringOccurrences: UtdNextCommitment[] = expandEvents(recurringEvents, now, recurrenceWindowEnd)
    .map((occurrence) => {
      const location = eventLocation(occurrence.notes);
      return {
        kind: "event" as const,
        id: occurrence.eventId,
        title: occurrence.title,
        start: occurrence.start.toISOString(),
        end: occurrence.end.toISOString(),
        ...(location ? { location } : {}),
      };
    });

  const tasks = new Map(snapshot.tasks.map((task) => [task.id, task]));
  const sessions: UtdNextCommitment[] = snapshot.workSessions
    .filter((session) => (session.status === "planned" || session.status === "in_progress") && Date.parse(session.plannedEnd) >= nowMs)
    .map((session) => ({
      kind: "work-session" as const,
      id: session.id,
      title: tasks.get(session.taskId)?.title ?? "Work session",
      start: session.plannedStart,
      end: session.plannedEnd,
    }));

  return [...directEvents, ...recurringOccurrences, ...sessions]
    .filter((item) => Number.isFinite(Date.parse(item.start)) && Number.isFinite(Date.parse(item.end)))
    .sort((left, right) => {
      const leftStart = Math.max(nowMs, Date.parse(left.start));
      const rightStart = Math.max(nowMs, Date.parse(right.start));
      return leftStart - rightStart || Date.parse(left.end) - Date.parse(right.end);
    })[0] ?? null;
}

export function moveUtdHomeModule(
  preferences: UtdHomePreferences,
  id: UtdHomeModuleId,
  direction: -1 | 1,
): UtdHomePreferences {
  const order = [...preferences.moduleOrder];
  const index = order.indexOf(id);
  const nextIndex = index + direction;
  if (index < 0 || nextIndex < 0 || nextIndex >= order.length) return preferences;
  [order[index], order[nextIndex]] = [order[nextIndex], order[index]];
  return { ...preferences, moduleOrder: order };
}
