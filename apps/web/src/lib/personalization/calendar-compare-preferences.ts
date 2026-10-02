export type CompareProfileId = "josh" | "joel" | "arav";
const IDS: CompareProfileId[] = ["josh", "joel", "arav"];
const KEY = "lifeos.calendar-compare.v1";
export function loadComparePreferences(storage: Pick<Storage, "getItem">, active: CompareProfileId, defaults: CompareProfileId[] = IDS) {
  try {
    const saved = JSON.parse(storage.getItem(KEY) ?? "null") as { profiles?: unknown; classesOnly?: unknown } | null;
    const requested = saved?.profiles;
    const profiles = Array.isArray(requested) ? IDS.filter(id => id === active || requested.includes(id)) : defaults;
    return { profiles: [active, ...profiles.filter(id => id !== active)], classesOnly: saved?.classesOnly !== false };
  } catch { return { profiles: [active, ...defaults.filter(id => id !== active)], classesOnly: true }; }
}
export function saveComparePreferences(storage: Pick<Storage, "setItem">, profiles: CompareProfileId[], classesOnly: boolean): void {
  try { storage.setItem(KEY, JSON.stringify({ profiles, classesOnly })); } catch { /* Optional view preference. */ }
}
