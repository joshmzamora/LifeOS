/** Events marked "Not for me" on this device, by series. Events and Home's Coming up both leave them out. */
import { useMemo, useSyncExternalStore } from "react";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

const HIDDEN_KEY = "lifeos.events.hidden.v1";
const CHANGED_EVENT = "lifeos:events-hidden";

function stored(): string {
  try { return profileLocalStorage().getItem(HIDDEN_KEY) ?? "[]"; } catch { return "[]"; }
}
function parse(value: string): string[] {
  try {
    const ids: unknown = JSON.parse(value);
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch { return []; }
}
export const readHiddenEvents = (): string[] => parse(stored());

export function saveHiddenEvents(ids: string[]): void {
  try { profileLocalStorage().setItem(HIDDEN_KEY, JSON.stringify(ids)); } catch { return; /* Hidden until the app closes. */ }
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGED_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => { window.removeEventListener(CHANGED_EVENT, onChange); window.removeEventListener("storage", onChange); };
}
/** Follows changes made on Events, also those made while the reader was hidden. */
export function useHiddenEvents(): ReadonlySet<string> {
  const value = useSyncExternalStore(subscribe, stored, () => "[]");
  return useMemo(() => new Set(parse(value)), [value]);
}
