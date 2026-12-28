"use client";

import { useMemo, useSyncExternalStore } from "react";
import { storedProfileId } from "@/lib/storage/profile-storage";

// The provider changes IDs between menus. Only exact normalized dish names carry over.
export const dishKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
function favoriteKey() {
  return "pod.dining.favorites.v1." + storedProfileId(localStorage);
}
function savedDishes() {
  try { return localStorage.getItem(favoriteKey()) || "[]"; } catch { return "[]"; }
}
function subscribeDishes(update: () => void) {
  window.addEventListener("storage", update);
  window.addEventListener("pod-dishes", update);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener("pod-dishes", update);
  };
}
function readDishes(raw: string): Set<string> {
  try {
    const names: unknown = JSON.parse(raw);
    if (Array.isArray(names)) return new Set(names.filter(name => typeof name === "string"));
  } catch { /* Ignore a damaged device preference. */ }
  return new Set();
}

export function useFavoriteDishes() {
  const stored = useSyncExternalStore(subscribeDishes, savedDishes, () => "[]");
  return useMemo(() => readDishes(stored), [stored]);
}

export function toggleFavoriteDish(name: string) {
  const next = readDishes(savedDishes());
  const key = dishKey(name);
  if (!next.delete(key)) next.add(key);
  localStorage.setItem(favoriteKey(), JSON.stringify([...next]));
  window.dispatchEvent(new CustomEvent("pod-dishes", { detail: { added: next.has(key) } }));
}
