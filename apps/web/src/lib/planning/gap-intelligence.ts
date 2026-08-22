export type GapUse = "transition" | "quick-task" | "meal" | "study" | "workout" | "deep-work" | "recovery";

export interface GapContext {
  start: string;
  end: string;
  minutes: number;
  beforeLocation?: string;
  afterLocation?: string;
  hungry?: boolean;
  workoutDue?: boolean;
  highPriorityWorkMinutes?: number;
}

export interface GapSuggestion {
  use: GapUse;
  title: string;
  reason: string;
  usableMinutes: number;
}

function normalizeLocation(value: string | undefined): string | null {
  const normalized = value?.trim().replace(/\s+/g, " ").toLocaleLowerCase();
  return normalized || null;
}

export function classifyGap(context: GapContext): GapSuggestion {
  const minutes = Math.max(0, context.minutes);
  const beforeLocation = normalizeLocation(context.beforeLocation);
  const afterLocation = normalizeLocation(context.afterLocation);
  const changesLocation = Boolean(beforeLocation && afterLocation && beforeLocation !== afterLocation);
  const transitionBuffer = changesLocation ? 15 : 5;
  const usableMinutes = Math.max(0, minutes - transitionBuffer);

  if (usableMinutes < 15) {
    return { use: "transition", title: "Transition", reason: "This gap is better kept open than over-scheduled.", usableMinutes };
  }
  if (context.hungry && usableMinutes >= 30) {
    return { use: "meal", title: "Eat", reason: "There is enough time for a real meal without rushing the next commitment.", usableMinutes };
  }
  if (context.workoutDue && usableMinutes >= 65) {
    return { use: "workout", title: "Workout", reason: "The window is long enough for a full session plus transition time.", usableMinutes };
  }
  if ((context.highPriorityWorkMinutes ?? 0) >= 60 && usableMinutes >= 75) {
    return { use: "deep-work", title: "Deep work", reason: "A long uninterrupted block is available for the highest-value work.", usableMinutes };
  }
  if ((context.highPriorityWorkMinutes ?? 0) > 0 && usableMinutes >= 30) {
    return { use: "study", title: "Focused study", reason: "This gap is long enough to make meaningful progress on priority work.", usableMinutes };
  }
  if (usableMinutes >= 20) {
    return { use: "quick-task", title: "Quick task", reason: "Use the opening for something bounded instead of starting a large task.", usableMinutes };
  }
  return { use: "recovery", title: "Leave it open", reason: "A short recovery buffer is more useful than filling every minute.", usableMinutes };
}
