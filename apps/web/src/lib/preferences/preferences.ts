export type WeekStartsOn = 0 | 1;
export type TimeFormat = "12-hour" | "24-hour";

export interface LifeOSPreferences {
  weekStartsOn: WeekStartsOn;
  planningDayStart: string;
  planningDayEnd: string;
  timeFormat: TimeFormat;
}

export interface PreferenceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const PREFERENCES_STORAGE_KEY = "lifeos.preferences";
const SUNDAY_WEEK_START_MIGRATION_KEY = "lifeos.preferences.sunday-week-start.v1";

export const DEFAULT_PREFERENCES: LifeOSPreferences = {
  weekStartsOn: 0,
  planningDayStart: "07:00",
  planningDayEnd: "22:00",
  timeFormat: "12-hour",
};

const TIME_PATTERN = /^(\d{2}):(\d{2})$/;

function isClockTime(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = TIME_PATTERN.exec(value);
  if (!match) return false;
  return Number(match[1]) <= 23 && Number(match[2]) <= 59;
}

export function normalizePreferences(value: unknown): LifeOSPreferences {
  const record = value && typeof value === "object" && !Array.isArray(value)
    ? value as Partial<Record<keyof LifeOSPreferences, unknown>>
    : {};

  return {
    weekStartsOn: record.weekStartsOn === 0 || record.weekStartsOn === 1
      ? record.weekStartsOn
      : DEFAULT_PREFERENCES.weekStartsOn,
    planningDayStart: isClockTime(record.planningDayStart)
      ? record.planningDayStart
      : DEFAULT_PREFERENCES.planningDayStart,
    planningDayEnd: isClockTime(record.planningDayEnd)
      ? record.planningDayEnd
      : DEFAULT_PREFERENCES.planningDayEnd,
    timeFormat: record.timeFormat === "12-hour" || record.timeFormat === "24-hour"
      ? record.timeFormat
      : DEFAULT_PREFERENCES.timeFormat,
  };
}

function migrateWeekStartPreference(
  storage: PreferenceStorage,
  preferences: LifeOSPreferences,
): LifeOSPreferences {
  try {
    if (storage.getItem(SUNDAY_WEEK_START_MIGRATION_KEY) === "true") return preferences;
  } catch {
    // If the migration marker cannot be read, preserve the preferences we
    // successfully loaded rather than guessing that the migration is pending.
    return preferences;
  }

  const migrated = { ...preferences, weekStartsOn: 0 as const };
  try {
    storage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(migrated));
    storage.setItem(SUNDAY_WEEK_START_MIGRATION_KEY, "true");
  } catch {
    // Preferences remain usable in memory when persistent browser storage is unavailable.
  }
  return migrated;
}

export function loadPreferences(storage: PreferenceStorage): LifeOSPreferences {
  let serialized: string | null;
  try {
    serialized = storage.getItem(PREFERENCES_STORAGE_KEY);
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }

  if (!serialized) return migrateWeekStartPreference(storage, { ...DEFAULT_PREFERENCES });
  try {
    return migrateWeekStartPreference(storage, normalizePreferences(JSON.parse(serialized)));
  } catch {
    return migrateWeekStartPreference(storage, { ...DEFAULT_PREFERENCES });
  }
}

export function savePreferences(storage: PreferenceStorage, preferences: LifeOSPreferences): void {
  try {
    storage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(normalizePreferences(preferences)));
    // An explicit save is necessarily post-migration. Mark it so a fresh or
    // partially initialized store cannot later overwrite the user's chosen
    // Monday week start with the one-time Sunday migration.
    storage.setItem(SUNDAY_WEEK_START_MIGRATION_KEY, "true");
  } catch {
    // The active preferences still live in React state even when persistence is blocked.
  }
}

export function planningRulesForPreferences(preferences: LifeOSPreferences): {
  dayStartsAt: string;
  dayEndsAt: string;
  timeZone: string;
} {
  return {
    dayStartsAt: preferences.planningDayStart,
    dayEndsAt: preferences.planningDayEnd,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  };
}

export function planningDayHours(preferences: LifeOSPreferences): number {
  const [startHour, startMinute] = preferences.planningDayStart.split(":").map(Number);
  const [endHour, endMinute] = preferences.planningDayEnd.split(":").map(Number);
  const start = startHour * 60 + startMinute;
  const end = endHour * 60 + endMinute;
  const minutes = end > start ? end - start : end + 24 * 60 - start;
  return minutes / 60;
}
