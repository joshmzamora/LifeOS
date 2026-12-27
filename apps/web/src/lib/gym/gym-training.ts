import { allGymExercises, isCardioWorkoutExercise, workoutDurationMinutes, type GymState, type GymSet } from "./gym-model";

export type ReportDays = 7 | 30 | 90 | 0;

function totals() {
  return { sessions: 0, minutes: 0, sets: 0, volume: 0 };
}

/** Rolling windows like workoutsInLastDays. Each set gets exactly one primary muscle. */
export function trainingReport(state: Pick<GymState, "history" | "customExercises">, days: ReportDays, now: number) {
  const library = new Map(allGymExercises(state).map(item => [item.id, item]));
  const current = totals(), previous = totals();
  const groups = new Map<string, { muscle: string; count: number; prior: number; lifts: Map<string, number> }>();
  const span = days ? days * 86_400_000 : Infinity;
  for (const log of state.history) {
    const age = now - Date.parse(log.endedAt);
    if (!Number.isFinite(age) || age < 0 || age >= span * 2) continue;
    const period = age < span ? current : previous;
    period.sessions++;
    period.minutes += workoutDurationMinutes(log) || 0;
    for (const lift of log.exercises) {
      const definition = library.get(lift.exerciseId);
      if (isCardioWorkoutExercise(lift, definition)) continue;
      const muscle = definition?.muscle || "Other";
      let count = 0;
      for (const set of lift.sets) {
        if (!set.completed || set.type === "warmup" || set.cardio) continue;
        count++;
        period.volume += (set.weight ?? 0) * (set.reps ?? 0);
      }
      if (!count) continue;
      period.sets += count;
      const row = groups.get(muscle) ?? { muscle, count: 0, prior: 0, lifts: new Map<string, number>() };
      if (period === current) {
        row.count += count;
        row.lifts.set(lift.name, (row.lifts.get(lift.name) ?? 0) + count);
      } else row.prior += count;
      groups.set(muscle, row);
    }
  }
  return { current, previous, groups: [...groups.values()].sort((a,b) => b.count - a.count || a.muscle.localeCompare(b.muscle)) };
}

/** Round to available loads, omit duplicate steps and never reach the working weight. */
export function warmupPlan(target: number, minimum: number, step: number, quick: boolean) {
  const rows: { weight: number; reps: number }[] = [];
  if (![target, minimum, step].every(Number.isFinite) || target <= minimum || minimum < 0 || step < 0.01) return rows;
  for (const [percent, reps] of quick ? [[50, 6], [75, 3]] : [[40, 8], [60, 5], [80, 3]]) {
    const steps = Math.max(0, Math.round((target * percent / 100 - minimum) / step));
    const weight = Math.round((minimum + steps * step) * 100) / 100;
    if (weight > 0 && weight < target && weight !== rows.at(-1)?.weight) rows.push({ weight, reps });
  }
  return rows;
}

/** Warm-ups must never displace the previous working numbers, or vice versa. */
export function matchingSet(last: GymSet[], sets: GymSet[], index: number, fallback = false) {
  const warm = sets[index]?.type === "warmup";
  const matches = (set: GymSet) => (set.type === "warmup") === warm;
  let position = 0;
  for (let i = 0; i < index; i++) if (matches(sets[i])) position++;
  const previous = last.filter(matches);
  return previous[position]?.completed ? previous[position] : fallback ? previous.reverse().find(set => set.completed) : undefined;
}

/** Actual loads at exactly the logged rep count, never estimated maxes. */
export function repRecords(history: GymState["history"], exerciseId: string) {
  const records = new Map<number, { reps: number; weight: number; date: string }>();
  for (const log of history) for (const lift of log.exercises) {
    if (lift.exerciseId !== exerciseId) continue;
    for (const set of lift.sets) {
      const { reps, weight } = set;
      if (!set.completed || set.type === "warmup" || set.cardio || !reps || reps < 1 || !weight || weight <= 0) continue;
      const best = records.get(reps);
      if (!best || weight > best.weight || (weight === best.weight && log.endedAt < best.date)) {
        records.set(reps, { reps, weight, date: log.endedAt });
      }
    }
  }
  return [...records.values()].sort((a,b) => a.reps - b.reps);
}
