export type WeekStartsOn = 0 | 1;
export type TimeFormat = "12-hour" | "24-hour";

/** Everything that can sit in the tab bar. The profile button is always last and can't be removed. */
export const TAB_KEYS = ["home", "calendar", "gym", "chores", "dining", "tide", "hours", "todo", "settings"] as const;
export type TabKey = typeof TAB_KEYS[number];
/** Six buttons with the profile button, the most a 320px phone fits at full tap size. */
export const MAX_TABS = 5;

/** Simple shows only what to do next. Detailed adds XP, quests, programs and filters. */
export type ScreenLayout = "simple" | "detailed";
export const ACCENTS = ["pod", "tab", "blue", "green", "purple", "orange", "pink", "teal", "ink"] as const;
export type Accent = typeof ACCENTS[number];
export const TEXT_SIZES = ["small", "standard", "large"] as const;
export type TextSize = typeof TEXT_SIZES[number];
/** The face of titles, names, buttons and numbers. All of them are already on the phone. */
export const LETTERINGS = ["round", "clean", "bookish", "typed", "poster"] as const;
export type Lettering = typeof LETTERINGS[number];
export const CORNERS = ["soft", "round", "sharp"] as const;
export type Corners = typeof CORNERS[number];
/** How everything moves. The phone's own Reduce Motion always wins. */
export const MOTIONS = ["bouncy", "calm", "snappy", "off"] as const;
export type Motion = typeof MOTIONS[number];

/** Cards on Home, the dashboard computers open on. */
export const HOME_CARDS = ["todo", "chores", "gym", "calendar", "dining", "tide"] as const;
export type HomeCardId = typeof HOME_CARDS[number];

export interface LifeOSPreferences {
  weekStartsOn: WeekStartsOn;
  planningDayStart: string;
  planningDayEnd: string;
  timeFormat: TimeFormat;
  /** Tab bar and sidebar, in order. */
  tabs: TabKey[];
  /** The screen a fresh launch opens. */
  startTab: TabKey;
  /** The same, on a computer. */
  desktopStartTab: TabKey;
  /** Home's cards in order, and the ones two columns wide. No cards is a valid choice. */
  homeCards: HomeCardId[];
  homeWide: HomeCardId[];
  gymLayout: ScreenLayout;
  choresLayout: ScreenLayout;
  /** Tide's strip above Events and Dining, and above Gym and Chores in Detailed, for a bar without the Tide tab. */
  tideBar: boolean;
  /** Set once this copy knows Tide has a tab. An older copy that never changed its tabs gets it. */
  tideTab: true;
  accent: Accent;
  textSize: TextSize;
  lettering: Lettering;
  corners: Corners;
  motion: Motion;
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
  tabs: ["calendar", "gym", "chores", "dining", "tide"],
  tideTab: true,
  startTab: "calendar",
  desktopStartTab: "home",
  homeCards: [...HOME_CARDS],
  homeWide: ["dining"],
  gymLayout: "simple",
  choresLayout: "simple",
  tideBar: true,
  accent: "pod",
  textSize: "standard",
  lettering: "round",
  corners: "soft",
  motion: "bouncy",
};

const TIME_PATTERN = /^(\d{2}):(\d{2})$/;

function isClockTime(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = TIME_PATTERN.exec(value);
  if (!match) return false;
  return Number(match[1]) <= 23 && Number(match[2]) <= 59;
}

function oneOf<T extends string>(options: readonly T[], value: unknown, fallback: T): T {
  return options.includes(value as T) ? value as T : fallback;
}

export function normalizeTabs(value: unknown): TabKey[] {
  if (!Array.isArray(value)) return [...DEFAULT_PREFERENCES.tabs];
  const tabs = [...new Set(value)].filter((tab): tab is TabKey => TAB_KEYS.includes(tab as TabKey)).slice(0, MAX_TABS);
  return tabs.length ? tabs : [...DEFAULT_PREFERENCES.tabs];
}

const TABS_BEFORE_TIDE = "calendar,gym,chores,dining";
/** Tide got its own tab. Someone who arranged their tabs, or hid Tide, keeps what they chose. */
function tabsWithTide(record: { tabs?: unknown; tideTab?: unknown; tideBar?: unknown }): TabKey[] {
  const tabs = normalizeTabs(record.tabs);
  return !record.tideTab && record.tideBar !== false && tabs.join() === TABS_BEFORE_TIDE ? [...tabs, "tide"] : tabs;
}

function homeCards(value: unknown, fallback: HomeCardId[]): HomeCardId[] {
  return Array.isArray(value) ? [...new Set(value)].filter((card): card is HomeCardId => HOME_CARDS.includes(card as HomeCardId)) : [...fallback];
}

/**
 * A copy without lettering was saved by a version from before looks. "By tab" was only its default (and what
 * it made of colors it didn't know), so it says nothing: keep what this device knows, or Pod's own look.
 * Every device reads such a copy the same way, so none can undo a look another one chose.
 */
export function withLook(value: unknown, known: Partial<LifeOSPreferences> = DEFAULT_PREFERENCES): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value) || "lettering" in value) return value;
  const { accent, lettering, corners, motion } = { ...DEFAULT_PREFERENCES, ...known };
  const saved = (value as { accent?: unknown }).accent;
  return { ...value, accent: saved === undefined || saved === "tab" ? accent : saved, lettering, corners, motion };
}

const LOOK = ["accent", "lettering", "corners", "motion"] as const;
const hasLook = (value: unknown) => Boolean(value) && typeof value === "object" && "lettering" in (value as object);

/**
 * What to save or sync. A look nobody chose yet is left out, so an assumed one can never replace a chosen
 * one on another device: `previous` is the copy being replaced, and it knows whether one was chosen.
 */
export function savedForm(preferences: LifeOSPreferences, previous: unknown): Partial<LifeOSPreferences> {
  if (hasLook(previous)) return preferences;
  const assumed = normalizePreferences(withLook(previous ?? {}));
  if (LOOK.some((key) => preferences[key] !== assumed[key])) return preferences;
  const rest: Partial<LifeOSPreferences> = { ...preferences };
  for (const key of LOOK) delete rest[key];
  const accent = (previous as Partial<LifeOSPreferences> | null)?.accent;
  return accent === undefined ? rest : { ...rest, accent };
}

function readSaved(storage: PreferenceStorage): unknown {
  try { return JSON.parse(storage.getItem(PREFERENCES_STORAGE_KEY) ?? "null"); } catch { return null; }
}

/** This device's copy for the other devices. */
export function preferencesToSync(storage: PreferenceStorage): Partial<LifeOSPreferences> {
  const preferences = loadPreferences(storage);
  return savedForm(preferences, readSaved(storage));
}

/** A copy from a version without the Tide tab says nothing about it, so what this device chose stands. */
function withTideTab(value: unknown, local: unknown): unknown {
  if (!isRecord(value) || value.tideTab || !isRecord(local) || !local.tideTab) return value;
  const tabs = normalizeTabs(value.tabs);
  const untouched = tabs.join() === TABS_BEFORE_TIDE && normalizeTabs(local.tabs).includes("tide");
  return { ...value, tideTab: true, tabs: untouched ? [...tabs, "tide"] : tabs };
}
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Another device's copy, as this one should save it. */
export function preferencesFromSync(incoming: unknown, storage: PreferenceStorage): Partial<LifeOSPreferences> {
  const local = readSaved(storage);
  const payload = withTideTab(incoming, local);
  return hasLook(payload) || hasLook(local)
    ? normalizePreferences(withLook(payload, normalizePreferences(local)))
    : savedForm(normalizePreferences(withLook(payload)), payload);
}

/** Merges what two devices changed. A look counts only from the side where one was chosen. */
export function mergePreferences(merge: (base: unknown, local: unknown, remote: unknown) => unknown, base: unknown, local: unknown, theirs: unknown): unknown {
  const remote = withTideTab(theirs, local);
  if (!hasLook(local) && !hasLook(remote)) return merge(base, local, remote);
  return merge(withLook(base), withLook(local), withLook(remote, withLook(local) as Partial<LifeOSPreferences>));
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
    tabs: tabsWithTide(record),
    tideTab: true,
    startTab: oneOf(TAB_KEYS, record.startTab, "calendar"),
    desktopStartTab: oneOf(TAB_KEYS, record.desktopStartTab, "home"),
    homeCards: homeCards(record.homeCards, DEFAULT_PREFERENCES.homeCards),
    homeWide: homeCards(record.homeWide, DEFAULT_PREFERENCES.homeWide),
    gymLayout: oneOf(["simple", "detailed"], record.gymLayout, DEFAULT_PREFERENCES.gymLayout),
    choresLayout: oneOf(["simple", "detailed"], record.choresLayout, DEFAULT_PREFERENCES.choresLayout),
    tideBar: record.tideBar !== false,
    accent: oneOf(ACCENTS, record.accent, DEFAULT_PREFERENCES.accent),
    textSize: oneOf(TEXT_SIZES, record.textSize, DEFAULT_PREFERENCES.textSize),
    lettering: oneOf(LETTERINGS, record.lettering, DEFAULT_PREFERENCES.lettering),
    corners: oneOf(CORNERS, record.corners, DEFAULT_PREFERENCES.corners),
    motion: oneOf(MOTIONS, record.motion, DEFAULT_PREFERENCES.motion),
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
    storage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(savedForm(migrated, readSaved(storage))));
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
    return migrateWeekStartPreference(storage, normalizePreferences(withLook(JSON.parse(serialized))));
  } catch {
    return migrateWeekStartPreference(storage, { ...DEFAULT_PREFERENCES });
  }
}

export function savePreferences(storage: PreferenceStorage, preferences: LifeOSPreferences): void {
  try {
    storage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(savedForm(normalizePreferences(preferences), readSaved(storage))));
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
