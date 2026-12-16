"use client";

import { useSyncExternalStore } from "react";

/** The one layout breakpoint, the same as section 6 of lifeos.css. */
const DESKTOP = "(min-width: 721px) and (min-height: 501px), (min-width: 1025px)";

export function isDesktop(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(DESKTOP).matches;
}

function subscribe(onChange: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(DESKTOP);
  query.addEventListener?.("change", onChange);
  return () => query.removeEventListener?.("change", onChange);
}

export function useDesktop(): boolean {
  return useSyncExternalStore(subscribe, isDesktop, () => false);
}
