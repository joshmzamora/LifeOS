/** What the website and the demo in its frame say to each other. The frame has no origin of its own, so both sides check the sender instead. */
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import type { TabKey } from "@/lib/preferences/preferences";
import type { Look } from "@/lib/preferences/vibes";

/** Things a visitor can do that the website notices. */
export type Deed = "event" | "set" | "chore" | "dish" | "tide" | "vibe" | "todo";

export type ToDemo =
  /** Tide's body. The demo may not load anything itself. */
  | { pod: "model"; bytes: ArrayBuffer | null }
  /** The real public calendar, or nothing when it didn't answer. */
  | { pod: "events"; events: UtdEventCandidate[] }
  | { pod: "open"; tab: TabKey }
  | { pod: "look"; look: Look };

export type FromDemo =
  /** Listening: send the model and the calendar. */
  | { pod: "hello" }
  /** The first screen is up. */
  | { pod: "ready" }
  | { pod: "tab"; tab: TabKey }
  | { pod: "did"; deed: Deed }
  /** Someone changed the look inside the demo. */
  | { pod: "wears"; look: Look };

/** Handed over as the frame's name, because it is there before the first paint and survives a reload of the frame. */
export interface DemoStart { tab: TabKey; look: Look; theme: string; appearance: string }

export const isMessage = (value: unknown): value is { pod: string } =>
  Boolean(value) && typeof value === "object" && typeof (value as { pod?: unknown }).pod === "string";
