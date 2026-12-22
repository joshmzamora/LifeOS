/** Ready-made looks. A vibe only fills in the four choices below it, and each can be changed on its own. */
import type { LifeOSPreferences } from "@/lib/preferences/preferences";

export type Look = Pick<LifeOSPreferences, "accent" | "lettering" | "corners" | "motion">;
export interface Vibe { id: string; label: string; look: Look }

export const VIBES: Vibe[] = [
  { id: "pod", label: "Pod", look: { accent: "pod", lettering: "round", corners: "soft", motion: "bouncy" } },
  { id: "sunday", label: "Sunday", look: { accent: "orange", lettering: "bookish", corners: "round", motion: "calm" } },
  { id: "bubblegum", label: "Bubblegum", look: { accent: "pink", lettering: "round", corners: "round", motion: "bouncy" } },
  { id: "varsity", label: "Varsity", look: { accent: "blue", lettering: "poster", corners: "sharp", motion: "snappy" } },
  { id: "arcade", label: "Arcade", look: { accent: "purple", lettering: "typed", corners: "sharp", motion: "snappy" } },
  { id: "quiet", label: "Quiet", look: { accent: "ink", lettering: "clean", corners: "soft", motion: "calm" } },
];

/** The vibe that matches every choice, or none once something was changed. */
export function vibeOf(preferences: Look): Vibe | undefined {
  return VIBES.find(({ look }) => (Object.keys(look) as (keyof Look)[]).every((key) => look[key] === preferences[key]));
}
