export const WATER_STORAGE_KEY = "lifeos.water.v1";
export const DEFAULT_WATER_GOAL_OZ = 80;

export interface WaterEntry {
  id: string;
  amountOz: number;
  createdAt: string;
  localDate: string;
}

export interface WaterState {
  version: 1;
  goalOz: number;
  entries: WaterEntry[];
}

function freshId(): string {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `water-${random}`;
}

export function localWaterDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function defaultWaterState(): WaterState {
  return {
    version: 1,
    goalOz: DEFAULT_WATER_GOAL_OZ,
    entries: [],
  };
}

export function isWaterState(value: unknown): value is WaterState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Partial<WaterState>;
  return candidate.version === 1
    && typeof candidate.goalOz === "number"
    && Number.isFinite(candidate.goalOz)
    && candidate.goalOz > 0
    && Array.isArray(candidate.entries)
    && candidate.entries.every((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
      const item = entry as Partial<WaterEntry>;
      return typeof item.id === "string"
        && typeof item.amountOz === "number"
        && Number.isFinite(item.amountOz)
        && item.amountOz > 0
        && typeof item.createdAt === "string"
        && typeof item.localDate === "string";
    });
}

export function loadWaterState(): WaterState {
  if (typeof window === "undefined") return defaultWaterState();
  try {
    const parsed = JSON.parse(window.localStorage.getItem(WATER_STORAGE_KEY) ?? "null") as unknown;
    if (!isWaterState(parsed)) return defaultWaterState();
    return {
      version: 1,
      goalOz: parsed.goalOz,
      entries: parsed.entries,
    };
  } catch {
    return defaultWaterState();
  }
}

export function saveWaterState(state: WaterState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(WATER_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Water tracking remains usable in memory if browser storage is unavailable.
  }
}

export function waterTotalForDate(state: WaterState, date: Date): number {
  const key = localWaterDate(date);
  return Math.round(state.entries
    .filter((entry) => entry.localDate === key)
    .reduce((total, entry) => total + entry.amountOz, 0) * 10) / 10;
}

export function addWater(state: WaterState, amountOz: number, date = new Date()): WaterState {
  if (!Number.isFinite(amountOz) || amountOz <= 0) return state;
  return {
    ...state,
    entries: [
      ...state.entries,
      {
        id: freshId(),
        amountOz: Math.round(amountOz * 10) / 10,
        createdAt: date.toISOString(),
        localDate: localWaterDate(date),
      },
    ],
  };
}

export function undoLastWaterEntry(state: WaterState, date = new Date()): WaterState {
  const key = localWaterDate(date);
  let index = -1;
  for (let entryIndex = state.entries.length - 1; entryIndex >= 0; entryIndex -= 1) {
    if (state.entries[entryIndex].localDate === key) {
      index = entryIndex;
      break;
    }
  }
  if (index < 0) return state;
  return {
    ...state,
    entries: state.entries.filter((_, entryIndex) => entryIndex !== index),
  };
}

export function waterStreak(state: WaterState, today = new Date()): number {
  let streak = 0;
  const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  while (true) {
    if (waterTotalForDate(state, cursor) < state.goalOz) return streak;
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
}
