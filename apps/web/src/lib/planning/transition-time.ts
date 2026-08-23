export type TravelMode = "walk" | "bike" | "car" | "transit" | "unknown";

export interface TransitionRule {
  from?: string;
  to?: string;
  mode?: TravelMode;
  minutes: number;
  preparationMinutes?: number;
}

export interface TransitionEstimate {
  travelMinutes: number;
  preparationMinutes: number;
  totalMinutes: number;
  leaveBy: string;
}

export function estimateTransition(
  eventStart: string,
  rule: TransitionRule,
): TransitionEstimate {
  const start = new Date(eventStart);
  const travelMinutes = Math.max(0, Math.round(rule.minutes));
  const preparationMinutes = Math.max(0, Math.round(rule.preparationMinutes ?? 5));
  const totalMinutes = travelMinutes + preparationMinutes;
  const leaveBy = new Date(start.getTime() - totalMinutes * 60_000).toISOString();
  return { travelMinutes, preparationMinutes, totalMinutes, leaveBy };
}

function normalizedLocation(value?: string): string | undefined {
  const normalized = value?.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
  return normalized || undefined;
}

export function defaultCampusTransition(from?: string, to?: string): TransitionRule {
  const normalizedFrom = normalizedLocation(from);
  const normalizedTo = normalizedLocation(to);
  if (!normalizedFrom || !normalizedTo || normalizedFrom === normalizedTo) {
    return { from, to, mode: "walk", minutes: 5, preparationMinutes: 5 };
  }
  return { from, to, mode: "walk", minutes: 10, preparationMinutes: 5 };
}
