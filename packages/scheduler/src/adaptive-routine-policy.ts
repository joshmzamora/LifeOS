import type { AdaptiveRoutinePolicy } from "@lifeos/core";

export interface AdaptiveRoutineCandidate {
  id: string;
  start: string;
  end: string;
  dayOfWeek: number;
  availableMinutes: number;
}

export interface AdaptiveRoutineSelection {
  selected: AdaptiveRoutineCandidate[];
  shortfall: number;
}

const HOUR_MS = 60 * 60 * 1000;

function validWeekday(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 6;
}

export function normalizeAdaptiveRoutinePolicy(policy: AdaptiveRoutinePolicy): AdaptiveRoutinePolicy {
  const preferredDays = [...new Set(policy.preferredDays ?? [])].filter(validWeekday).sort((a, b) => a - b);
  const avoidDays = [...new Set(policy.avoidDays ?? [])].filter(validWeekday).sort((a, b) => a - b);
  return {
    timesPerWeek: Math.max(1, Math.min(7, Math.round(policy.timesPerWeek))),
    ...(preferredDays.length > 0 ? { preferredDays } : {}),
    ...(avoidDays.length > 0 ? { avoidDays } : {}),
    ...(policy.recoveryHours !== undefined
      ? { recoveryHours: Math.max(0, Math.min(168, policy.recoveryHours)) }
      : {}),
  };
}

function parseInstant(value: string): number {
  const result = Date.parse(value);
  return Number.isFinite(result) ? result : Number.NaN;
}

function scoreCandidate(
  candidate: AdaptiveRoutineCandidate,
  policy: AdaptiveRoutinePolicy,
): number {
  let score = 0;
  if (policy.preferredDays?.includes(candidate.dayOfWeek)) score += 100;
  score += Math.min(60, Math.max(0, candidate.availableMinutes)) / 10;
  return score;
}

function satisfiesRecovery(
  candidate: AdaptiveRoutineCandidate,
  selected: AdaptiveRoutineCandidate[],
  recoveryHours: number,
): boolean {
  if (recoveryHours <= 0) return true;
  const start = parseInstant(candidate.start);
  const end = parseInstant(candidate.end);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
  const recoveryMs = recoveryHours * HOUR_MS;
  return selected.every((existing) => {
    const existingStart = parseInstant(existing.start);
    const existingEnd = parseInstant(existing.end);
    return end + recoveryMs <= existingStart || start >= existingEnd + recoveryMs;
  });
}

export function selectAdaptiveRoutineCandidates(
  policyInput: AdaptiveRoutinePolicy,
  candidates: AdaptiveRoutineCandidate[],
): AdaptiveRoutineSelection {
  const policy = normalizeAdaptiveRoutinePolicy(policyInput);
  const avoided = new Set(policy.avoidDays ?? []);
  const recoveryHours = policy.recoveryHours ?? 0;
  const eligible = candidates
    .filter((candidate) =>
      validWeekday(candidate.dayOfWeek)
      && !avoided.has(candidate.dayOfWeek)
      && candidate.availableMinutes > 0
      && Number.isFinite(parseInstant(candidate.start))
      && Number.isFinite(parseInstant(candidate.end))
      && parseInstant(candidate.end) > parseInstant(candidate.start))
    .sort((left, right) => {
      const scoreDelta = scoreCandidate(right, policy) - scoreCandidate(left, policy);
      return scoreDelta || left.start.localeCompare(right.start) || left.id.localeCompare(right.id);
    });

  const selected: AdaptiveRoutineCandidate[] = [];
  for (const candidate of eligible) {
    if (selected.length >= policy.timesPerWeek) break;
    if (!satisfiesRecovery(candidate, selected, recoveryHours)) continue;
    selected.push(candidate);
  }

  selected.sort((left, right) => left.start.localeCompare(right.start) || left.id.localeCompare(right.id));
  return {
    selected,
    shortfall: Math.max(0, policy.timesPerWeek - selected.length),
  };
}
