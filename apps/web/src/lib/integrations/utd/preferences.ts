import { UTD_INTEGRATIONS } from "./registry";

export interface UtdIntegrationPreferences {
  enabled: boolean;
  sourceIds: string[];
}

export const UTD_INTEGRATIONS_STORAGE_KEY = "lifeos.utd-integrations.v1";

export const DEFAULT_UTD_INTEGRATION_PREFERENCES: UtdIntegrationPreferences = {
  enabled: false,
  sourceIds: [],
};

export interface UtdIntegrationStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const KNOWN_IDS = new Set(UTD_INTEGRATIONS.map((item) => item.id));
export const PUBLIC_UTD_INTEGRATION_IDS = UTD_INTEGRATIONS
  .filter((item) => item.availability !== "requires-netid")
  .map((item) => item.id);

export function normalizeUtdIntegrationPreferences(value: unknown): UtdIntegrationPreferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_UTD_INTEGRATION_PREFERENCES };
  }
  const record = value as { enabled?: unknown; sourceIds?: unknown };
  const sourceIds = Array.isArray(record.sourceIds)
    ? [...new Set(record.sourceIds.filter((item): item is string => typeof item === "string" && KNOWN_IDS.has(item)))]
    : [];
  return {
    enabled: record.enabled === true,
    sourceIds,
  };
}

export function loadUtdIntegrationPreferences(storage: UtdIntegrationStorage): UtdIntegrationPreferences {
  const raw = storage.getItem(UTD_INTEGRATIONS_STORAGE_KEY);
  if (!raw) return { ...DEFAULT_UTD_INTEGRATION_PREFERENCES };
  try {
    return normalizeUtdIntegrationPreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_UTD_INTEGRATION_PREFERENCES };
  }
}

export function saveUtdIntegrationPreferences(
  storage: UtdIntegrationStorage,
  preferences: UtdIntegrationPreferences,
): UtdIntegrationPreferences {
  const normalized = normalizeUtdIntegrationPreferences(preferences);
  storage.setItem(UTD_INTEGRATIONS_STORAGE_KEY, JSON.stringify(normalized));
  return normalized;
}

export function setUtdIntegrationEnabled(
  preferences: UtdIntegrationPreferences,
  enabled: boolean,
): UtdIntegrationPreferences {
  if (!enabled) return { ...preferences, enabled: false };
  return {
    enabled: true,
    sourceIds: [...PUBLIC_UTD_INTEGRATION_IDS],
  };
}

export function toggleUtdIntegrationSource(
  preferences: UtdIntegrationPreferences,
  sourceId: string,
  active: boolean,
): UtdIntegrationPreferences {
  if (!KNOWN_IDS.has(sourceId)) return preferences;
  const sourceIds = new Set(preferences.sourceIds);
  if (active) sourceIds.add(sourceId);
  else sourceIds.delete(sourceId);
  return { ...preferences, sourceIds: [...sourceIds] };
}
