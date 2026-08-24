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

function normalizedMinutes(value: number | undefined, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.round(value as number));
}

export function estimateTransition(
  eventStart: string,
  rule: TransitionRule,
): TransitionEstimate {
  const start = new Date(eventStart);
  const travelMinutes = normalizedMinutes(rule.minutes, 0);
  const preparationMinutes = normalizedMinutes(rule.preparationMinutes, 5);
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
