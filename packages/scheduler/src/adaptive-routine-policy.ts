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

function boundedNumber(value: number, minimum: number, maximum: number, fallback: number): number {
  if (Number.isNaN(value)) return fallback;
  if (value === Infinity) return maximum;
  if (value === -Infinity) return minimum;
  if (!Number.isFinite(value)) return fallback;
  return Math.max(minimum, Math.min(maximum, value));
}

export function normalizeAdaptiveRoutinePolicy(policy: AdaptiveRoutinePolicy): AdaptiveRoutinePolicy {
  const preferredDays = [...new Set(policy.preferredDays ?? [])].filter(validWeekday).sort((a, b) => a - b);
  const avoidDays = [...new Set(policy.avoidDays ?? [])].filter(validWeekday).sort((a, b) => a - b);
  const timesPerWeek = Math.round(boundedNumber(policy.timesPerWeek, 1, 7, 1));
  return {
    timesPerWeek,
    ...(preferredDays.length > 0 ? { preferredDays } : {}),
    ...(avoidDays.length > 0 ? { avoidDays } : {}),
    ...(policy.recoveryHours !== undefined
      ? { recoveryHours: boundedNumber(policy.recoveryHours, 0, 168, 0) }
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

interface RoutineSelectionState {
  score: number;
  selected: AdaptiveRoutineCandidate[];
}

function selectionKey(selected: AdaptiveRoutineCandidate[]): string {
  return selected.map((candidate) => `${candidate.start}:${candidate.id}`).join("|");
}

function betterSelection(
  current: RoutineSelectionState | null,
  candidate: RoutineSelectionState | null,
): RoutineSelectionState | null {
  if (!candidate) return current;
  if (!current) return candidate;
  if (candidate.score !== current.score) return candidate.score > current.score ? candidate : current;
  return selectionKey(candidate.selected).localeCompare(selectionKey(current.selected)) < 0 ? candidate : current;
}

export function selectAdaptiveRoutineCandidates(
  policyInput: AdaptiveRoutinePolicy,
  candidates: AdaptiveRoutineCandidate[],
): AdaptiveRoutineSelection {
  const policy = normalizeAdaptiveRoutinePolicy(policyInput);
  const avoided = new Set(policy.avoidDays ?? []);
  const recoveryMs = (policy.recoveryHours ?? 0) * HOUR_MS;
  const eligible = candidates
    .filter((candidate) =>
      validWeekday(candidate.dayOfWeek)
      && !avoided.has(candidate.dayOfWeek)
      && candidate.availableMinutes > 0
      && Number.isFinite(parseInstant(candidate.start))
      && Number.isFinite(parseInstant(candidate.end))
      && parseInstant(candidate.end) > parseInstant(candidate.start))
    .sort((left, right) => {
      const endDelta = parseInstant(left.end) - parseInstant(right.end);
      return endDelta || left.start.localeCompare(right.start) || left.id.localeCompare(right.id);
    });

  const previousCompatible = eligible.map((candidate, index) => {
    const start = parseInstant(candidate.start);
    for (let previous = index - 1; previous >= 0; previous -= 1) {
      if (parseInstant(eligible[previous].end) + recoveryMs <= start) return previous;
    }
    return -1;
  });

  const limit = policy.timesPerWeek;
  const best: Array<Array<RoutineSelectionState | null>> = Array.from(
    { length: eligible.length + 1 },
    () => Array<RoutineSelectionState | null>(limit + 1).fill(null),
  );
  best[0][0] = { score: 0, selected: [] };

  for (let index = 0; index < eligible.length; index += 1) {
    for (let count = 0; count <= limit; count += 1) {
      best[index + 1][count] = betterSelection(best[index + 1][count], best[index][count]);
    }

    const candidate = eligible[index];
    const priorRow = previousCompatible[index] + 1;
    for (let count = 1; count <= limit; count += 1) {
      const prior = best[priorRow][count - 1];
      if (!prior) continue;
      best[index + 1][count] = betterSelection(best[index + 1][count], {
        score: prior.score + scoreCandidate(candidate, policy),
        selected: [...prior.selected, candidate],
      });
    }
  }

  let selected: AdaptiveRoutineCandidate[] = [];
  for (let count = limit; count >= 0; count -= 1) {
    const state = best[eligible.length][count];
    if (!state) continue;
    selected = state.selected;
    break;
  }

  selected.sort((left, right) => left.start.localeCompare(right.start) || left.id.localeCompare(right.id));
  return {
    selected,
    shortfall: Math.max(0, policy.timesPerWeek - selected.length),
  };
}
