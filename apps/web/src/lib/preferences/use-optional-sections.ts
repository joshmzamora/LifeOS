"use client";
import { useCallback, useEffect, useState } from "react";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

const KEY = "lifeos.optional-sections.v1";
const EVENT = "lifeos:optional-sections-changed";
export interface OptionalSections { roommates: boolean; track: boolean }
const DEFAULTS: OptionalSections = { roommates: true, track: true };

export function useOptionalSections() {
  const [sections, setSections] = useState(DEFAULTS);
  useEffect(() => {
    const read = () => {
      try {
        const saved = JSON.parse(profileLocalStorage().getItem(KEY) ?? "{}") as Partial<OptionalSections>;
        setSections({ roommates: saved.roommates !== false, track: saved.track !== false });
      } catch { setSections(DEFAULTS); }
    };
    const frame = requestAnimationFrame(read);
    window.addEventListener(EVENT, read);
    return () => { cancelAnimationFrame(frame); window.removeEventListener(EVENT, read); };
  }, []);
  const update = useCallback((key: keyof OptionalSections, value: boolean) => {
    const next = { ...sections, [key]: value };
    try { profileLocalStorage().setItem(KEY, JSON.stringify(next)); }
    catch { /* Navigation preferences remain usable for this session. */ }
    setSections(next);
    window.dispatchEvent(new Event(EVENT));
  }, [sections]);
  return { sections, update };
}
