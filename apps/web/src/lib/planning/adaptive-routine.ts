export interface AdaptiveRoutinePolicy {
  id: string;
  title: string;
  timesPerWeek: number;
  minimumMinutes: number;
  preferredMinutes: number;
  preferredDays?: number[];
  avoidDays?: number[];
  earliestTime?: string;
  latestTime?: string;
  recoveryHours?: number;
  priority: "optional" | "flexible" | "important";
}

export interface RoutinePlacementCandidate {
  day: number;
  startTime: string;
  availableMinutes: number;
  hoursSincePrevious?: number;
}

export function scoreRoutinePlacement(
  policy: AdaptiveRoutinePolicy,
  candidate: RoutinePlacementCandidate,
): number {
  if (candidate.availableMinutes < policy.minimumMinutes) return Number.NEGATIVE_INFINITY;
  if (policy.avoidDays?.includes(candidate.day)) return Number.NEGATIVE_INFINITY;
  if ((candidate.hoursSincePrevious ?? Infinity) < (policy.recoveryHours ?? 0)) return Number.NEGATIVE_INFINITY;

  let score = 0;
  if (policy.preferredDays?.includes(candidate.day)) score += 30;
  score += Math.min(candidate.availableMinutes, policy.preferredMinutes) / Math.max(1, policy.preferredMinutes) * 20;
  if (policy.earliestTime && candidate.startTime < policy.earliestTime) score -= 20;
  if (policy.latestTime && candidate.startTime > policy.latestTime) score -= 20;
  if (policy.priority === "important") score += 20;
  else if (policy.priority === "flexible") score += 10;
  return score;
}

export function chooseRoutinePlacements(
  policy: AdaptiveRoutinePolicy,
  candidates: RoutinePlacementCandidate[],
): RoutinePlacementCandidate[] {
  return [...candidates]
    .map((candidate) => ({ candidate, score: scoreRoutinePlacement(policy, candidate) }))
    .filter(({ score }) => Number.isFinite(score))
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(0, policy.timesPerWeek))
    .map(({ candidate }) => candidate);
}
