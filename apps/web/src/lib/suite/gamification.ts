/**
 * Pure gamification derivations for the shared suite: levels, badges,
 * forgiving weekly streaks, weekly quests and the leaderboard, plus the
 * gym XP formula. Everything here takes plain values and returns plain
 * values so the suite board, gym finish flow and tests share one owner.
 *
 * Streaks are weekly, never daily: a gym week qualifies with 2+ workouts
 * and a chore week qualifies when every assigned instance was fulfilled.
 * The current (still-open) week can never break a streak, and one missed
 * week is forgiven as a freeze. Copy derived from these values stays
 * positive; there is no shame state.
 */
import {
  MONTHLY_TEMPLATES,
  WEEKLY_TEMPLATES,
  addWeekKey,
  mondayKeyOf,
  type SuiteInstance,
  type SuitePersonId,
} from "./suite-model";
import type { SuiteState, XpEvent } from "@/lib/storage/shared-suite";

export const LEVEL_THRESHOLDS = [0, 100, 250, 450, 700, 1000, 1400, 1900, 2500, 3200] as const;

function thresholdForLevel(level: number): number {
  if (level <= LEVEL_THRESHOLDS.length) return LEVEL_THRESHOLDS[level - 1];
  let threshold = LEVEL_THRESHOLDS[LEVEL_THRESHOLDS.length - 1];
  let step = 800;
  for (let current = LEVEL_THRESHOLDS.length + 1; current <= level; current += 1) {
    threshold += step;
    step += 100;
  }
  return threshold;
}

export interface LevelProgress {
  /** 1-based level. */
  level: number;
  threshold: number;
  nextThreshold: number | null;
  xpIntoLevel: number;
  xpToNext: number | null;
  /** 0..1 through the current level; 1 at the final defined threshold. */
  progress: number;
}

export function levelForXp(xp: number): LevelProgress {
  const total = Math.max(0, Math.floor(xp));
  let level = 1;
  while (thresholdForLevel(level + 1) <= total) level += 1;
  const threshold = thresholdForLevel(level);
  const nextThreshold = thresholdForLevel(level + 1);
  const span = nextThreshold - threshold;
  return {
    level,
    threshold,
    nextThreshold,
    xpIntoLevel: total - threshold,
    xpToNext: nextThreshold - total,
    progress: (total - threshold) / span,
  };
}

export interface ActorTotals {
  total: number;
  chore: number;
  gym: number;
}

export function xpTotals(events: XpEvent[], actor?: SuitePersonId): Record<SuitePersonId, ActorTotals> {
  const totals: Record<SuitePersonId, ActorTotals> = {
    josh: { total: 0, chore: 0, gym: 0 },
    joel: { total: 0, chore: 0, gym: 0 },
    arav: { total: 0, chore: 0, gym: 0 },
  };
  for (const event of events) {
    if (actor && event.actor !== actor) continue;
    const bucket = totals[event.actor];
    bucket.total += event.xp;
    if (event.kind === "chore" || event.kind === "chore-reversal") bucket.chore += event.xp;
    if (event.kind === "gym" || event.kind === "gym-reversal") bucket.gym += event.xp;
  }
  return totals;
}

function weekKeyOfIso(at: string): string {
  return mondayKeyOf(new Date(at));
}

/**
 * Current streak over qualifying week keys with one forgiven miss.
 * The week containing `now` is skipped while still unqualified so an
 * open week never breaks a streak; the longest run is kept separately.
 */
export function currentWeeklyStreak(qualifiedWeeks: ReadonlySet<string>, now: Date = new Date()): number {
  const current = mondayKeyOf(now);
  let cursor = qualifiedWeeks.has(current) ? current : addWeekKey(current, -1);
  let streak = 0;
  let missed = false;
  for (let steps = 0; steps < 520; steps += 1) {
    if (qualifiedWeeks.has(cursor)) {
      streak += 1;
    } else if (!missed && streak > 0) {
      missed = true;
    } else {
      break;
    }
    cursor = addWeekKey(cursor, -1);
  }
  return streak;
}

export function longestWeeklyStreak(qualifiedWeeks: ReadonlySet<string>): number {
  // Same one-miss rule as the current streak, so a streak that was reached stays reached.
  // Midday UTC stays on that Monday in America/Chicago (midnight UTC is Sunday evening).
  return Math.max(0, ...[...qualifiedWeeks].map((week) =>
    currentWeeklyStreak(qualifiedWeeks, new Date(`${week}T12:00:00Z`))));
}

export interface ActorStreaks {
  gym: number;
  gymLongest: number;
  chores: number;
  choresLongest: number;
}

/** Date each event by the award it belongs to: an undo by the XP it takes
 * back, a restored workout by when it was first logged. Otherwise editing
 * an old week changes this week's standings, hoops and quests. */
function datedByAward(events: XpEvent[]): XpEvent[] {
  const awardedAt = new Map<string, string>();
  return events.map((event) => {
    if (event.kind === "quest") return event;
    const key = `${event.kind.replace("-reversal", "")}:${event.refId}`;
    const at = awardedAt.get(key);
    if (at && event.kind !== "chore") return { ...event, at };
    if (event.kind === "chore" || event.kind === "gym") awardedAt.set(key, event.at);
    return event;
  });
}

/** Replay the append-only ledger in operation order. Re-completing a
 * chore can change its owner, and a restored workout counts only once. */
export function activeAwards(events: XpEvent[], kind: "gym" | "chore"): XpEvent[] {
  const active = new Map<string, XpEvent>();
  for (const event of datedByAward(events)) {
    if (event.kind === kind && event.xp > 0) active.set(event.refId, event);
    if (event.kind === `${kind}-reversal`) active.delete(event.refId);
  }
  return [...active.values()];
}

export function qualifiedGymWeeks(events: XpEvent[], actor: SuitePersonId): Set<string> {
  const counts = new Map<string, number>();
  for (const event of activeAwards(events, "gym")) {
    if (event.actor !== actor) continue;
    const key = weekKeyOfIso(event.at);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, count]) => count >= 2).map(([key]) => key));
}

export function qualifiedChoreWeeks(instances: SuiteInstance[], actor: SuitePersonId): Set<string> {
  const byWeek = new Map<string, SuiteInstance[]>();
  for (const instance of instances) {
    if (instance.cadence !== "weekly" || instance.assignee !== actor) continue;
    const group = byWeek.get(instance.periodKey) ?? [];
    group.push(instance);
    byWeek.set(instance.periodKey, group);
  }
  const qualified = new Set<string>();
  for (const [week, group] of byWeek) {
    if (group.every((instance) => instance.completedBy !== null)) qualified.add(week);
  }
  return qualified;
}

export function actorStreaks(state: SuiteState, actor: SuitePersonId, now: Date = new Date()): ActorStreaks {
  const gymWeeks = qualifiedGymWeeks(state.xpEvents, actor);
  const choreWeeks = qualifiedChoreWeeks(state.instances, actor);
  return {
    gym: currentWeeklyStreak(gymWeeks, now),
    gymLongest: longestWeeklyStreak(gymWeeks),
    chores: currentWeeklyStreak(choreWeeks, now),
    choresLongest: longestWeeklyStreak(choreWeeks),
  };
}

const TRASH_TEMPLATE_IDS = new Set(["trash-mon", "trash-wed", "trash-fri"]);
const BATHROOM_TEMPLATE_IDS = new Set(["shower", "toilet", "bathroom-deep"]);
const MONTHLY_TEMPLATE_IDS = new Set(MONTHLY_TEMPLATES.map((template) => template.id));

export interface BadgeDefinition {
  id: string;
  label: string;
  description: string;
}

export const BADGE_DEFINITIONS: BadgeDefinition[] = [
  { id: "first-sweep", label: "First Sweep", description: "Complete your first suite chore" },
  { id: "trash-captain", label: "Trash Captain", description: "Complete 10 trash & recycling runs" },
  { id: "bathroom-boss", label: "Bathroom Boss", description: "Complete 8 bathroom chores" },
  { id: "deep-clean-demon", label: "Deep-Clean Demon", description: "Complete 3 monthly deep cleans" },
  { id: "perfect-week", label: "Perfect Week", description: "Finish every assigned chore in one week" },
  { id: "clean-sweep", label: "Clean Sweep", description: "Finish every suite chore in one week" },
  { id: "west-regular", label: "West Regular", description: "Work out at Rec Center West 10 times" },
  { id: "pr-crusher", label: "PR Crusher", description: "Earn a PR bonus in the gym" },
  { id: "consistent-4", label: "4-Week Consistent", description: "Reach a 4-week gym streak" },
  { id: "level-5", label: "Level 5", description: "Reach level 5" },
  { id: "level-10", label: "Level 10", description: "Reach level 10" },
  { id: "suite-star", label: "Suite Star", description: "Earn 1,000 suite XP" },
];

export interface BadgeProgress extends BadgeDefinition {
  unlocked: boolean;
}

export function evaluateBadges(state: SuiteState, actor: SuitePersonId, now: Date = new Date()): BadgeProgress[] {
  const events = state.xpEvents.filter((event) => event.actor === actor);
  const choreEvents = activeAwards(state.xpEvents, "chore").filter((event) => event.actor === actor);
  const workouts = activeAwards(state.xpEvents, "gym").filter((event) => event.actor === actor);
  const total = xpTotals(events)[actor].total;
  const level = levelForXp(total).level;
  const streaks = actorStreaks(state, actor, now);

  const cleanSweep = (() => {
    const byWeek = new Map<string, SuiteInstance[]>();
    for (const instance of state.instances) {
      if (instance.cadence !== "weekly") continue;
      const group = byWeek.get(instance.periodKey) ?? [];
      group.push(instance);
      byWeek.set(instance.periodKey, group);
    }
    return [...byWeek.values()].some((group) => group.length >= WEEKLY_TEMPLATES.length
      && group.every((instance) => instance.completedBy !== null));
  })();

  const unlocked: Record<string, boolean> = {
    "first-sweep": choreEvents.length >= 1,
    "trash-captain": choreEvents.filter((event) => event.templateId && TRASH_TEMPLATE_IDS.has(event.templateId)).length >= 10,
    "bathroom-boss": choreEvents.filter((event) => event.templateId && BATHROOM_TEMPLATE_IDS.has(event.templateId)).length >= 8,
    "deep-clean-demon": choreEvents.filter((event) => event.templateId && MONTHLY_TEMPLATE_IDS.has(event.templateId)).length >= 3,
    "perfect-week": qualifiedChoreWeeks(state.instances, actor).size >= 1,
    "clean-sweep": cleanSweep,
    "west-regular": workouts.filter((event) => event.rcw).length >= 10,
    "pr-crusher": workouts.some((event) => event.pr),
    "consistent-4": streaks.gym >= 4 || streaks.gymLongest >= 4,
    "level-5": level >= 5,
    "level-10": level >= 10,
    "suite-star": total >= 1000,
  };
  return BADGE_DEFINITIONS.map((definition) => ({ ...definition, unlocked: unlocked[definition.id] ?? false }));
}

export interface WeeklyQuest {
  id: string;
  title: string;
  description: string;
  rewardXp: number;
  progress: number;
  goal: number;
  complete: boolean;
  claimed: boolean;
}

export interface QuestDefinition {
  id: string;
  title: string;
  description: string;
  rewardXp: number;
  goal: number;
}

export const QUEST_DEFINITIONS: QuestDefinition[] = [
  // Preserve claim IDs so a rule change never pays the same week twice.
  { id: "westside-2", title: "Gym", description: "Log two workouts", rewardXp: 40, goal: 2 },
  { id: "clean-sweep", title: "Clean sweep", description: "Clear your weekly chores", rewardXp: 30, goal: 2 },
  { id: "trash-trio", title: "Trash run", description: "Take out the recycling and trash", rewardXp: 25, goal: 1 },
];

export function questEventId(weekKey: string, questId: string, actor: SuitePersonId): string {
  return `xp:quest:${weekKey}:${questId}:${actor}`;
}

export function weeklyQuestProgress(state: SuiteState, actor: SuitePersonId, now: Date = new Date()): WeeklyQuest[] {
  const weekKey = mondayKeyOf(now);
  const inWeek = (at: string) => weekKeyOfIso(at) === weekKey;
  const events = state.xpEvents.filter((event) => event.actor === actor);
  const assigned = state.instances.filter((instance) =>
    instance.cadence === "weekly" && instance.periodKey === weekKey && instance.assignee === actor);
  const assignedDone = assigned.filter((instance) => instance.completedBy !== null).length;
  const trashDone = activeAwards(state.xpEvents, "chore").some((event) =>
    event.actor === actor && event.templateId && TRASH_TEMPLATE_IDS.has(event.templateId) && inWeek(event.at));
  const progressById: Record<string, number> = {
    "westside-2": activeAwards(state.xpEvents, "gym").filter((event) => event.actor === actor && inWeek(event.at)).length,
    "clean-sweep": assignedDone,
    "trash-trio": Number(trashDone),
  };
  const claimed = (id: string) => events.some((event) => event.id === questEventId(weekKey, id, actor));
  return QUEST_DEFINITIONS.filter(({ id }) => {
    if (claimed(id)) return true;
    if (id === "trash-trio") return trashDone || assigned.some((item) => TRASH_TEMPLATE_IDS.has(item.templateId) && !item.completedBy);
    if (id === "clean-sweep") return assigned.length > 0;
    return true;
  }).map((definition) => {
    const goal = definition.id === "clean-sweep" && assigned.length ? assigned.length : definition.goal;
    const progress = Math.min(goal, progressById[definition.id] ?? 0);
    return {
      ...definition,
      goal,
      progress,
      complete: progress >= goal,
      claimed: claimed(definition.id),
    };
  });
}

export interface LeaderboardRow {
  actor: SuitePersonId;
  total: number;
  chore: number;
  gym: number;
  level: number;
  gymStreak: number;
  choreStreak: number;
}

export function leaderboard(state: SuiteState, range: "week" | "all", now: Date = new Date()): LeaderboardRow[] {
  const weekKey = mondayKeyOf(now);
  const events = range === "week"
    ? datedByAward(state.xpEvents).filter((event) => weekKeyOfIso(event.at) === weekKey)
    : state.xpEvents;
  const allTotals = xpTotals(state.xpEvents);
  const rangeTotals = xpTotals(events);
  const rows = (Object.keys(rangeTotals) as SuitePersonId[]).map((actor) => {
    const streaks = actorStreaks(state, actor, now);
    return {
      actor,
      total: rangeTotals[actor].total,
      chore: rangeTotals[actor].chore,
      gym: rangeTotals[actor].gym,
      level: levelForXp(allTotals[actor].total).level,
      gymStreak: streaks.gym,
      choreStreak: streaks.chores,
    };
  });
  return rows.sort((left, right) => right.total - left.total || left.actor.localeCompare(right.actor));
}

export interface GymXpInput {
  exercises: Array<{
    exerciseId: string;
    sets: Array<{
      completed: boolean;
      type?: string;
      weight: number | null;
      reps: number | null;
      cardio?: unknown;
    }>;
  }>;
}

export interface GymXpResult {
  xp: number;
  workingSets: number;
  cardioOnly: boolean;
  pr: boolean;
}

/**
 * Gym XP: 40 base for a strength session plus 5 per completed working set
 * (capped at +30), 25 for a cardio-only session, and +15 once when the
 * session beats a previous best weight or set volume. Prior history is
 * the caller's responsibility, which keeps undo/delete reversals honest:
 * recomputing against history without the workout reproduces the award.
 */
export function gymXpForWorkout(workout: GymXpInput, priorHistory: GymXpInput[]): GymXpResult {
  let workingSets = 0;
  let cardioSets = 0;
  for (const exercise of workout.exercises) {
    for (const set of exercise.sets) {
      if (!set.completed) continue;
      if (set.cardio) cardioSets += 1;
      else if (set.type !== "warmup") workingSets += 1;
    }
  }
  const cardioOnly = workingSets === 0 && cardioSets > 0;
  if (cardioOnly) return { xp: 25, workingSets, cardioOnly, pr: false };

  const bestByExercise = new Map<string, { weight: number; volume: number }>();
  for (const log of priorHistory) {
    for (const exercise of log.exercises) {
      const best = bestByExercise.get(exercise.exerciseId) ?? { weight: 0, volume: 0 };
      for (const set of exercise.sets) {
        if (!set.completed || set.cardio || set.type === "warmup") continue;
        const weight = set.weight ?? 0;
        const reps = set.reps ?? 0;
        if (weight > 0 && reps > 0) {
          best.weight = Math.max(best.weight, weight);
          best.volume = Math.max(best.volume, weight * reps);
        }
      }
      bestByExercise.set(exercise.exerciseId, best);
    }
  }

  let pr = false;
  for (const exercise of workout.exercises) {
    const prior = bestByExercise.get(exercise.exerciseId);
    if (!prior || prior.weight <= 0) continue;
    for (const set of exercise.sets) {
      if (!set.completed || set.cardio || set.type === "warmup") continue;
      const weight = set.weight ?? 0;
      const reps = set.reps ?? 0;
      if (weight > prior.weight || (weight > 0 && reps > 0 && weight * reps > prior.volume)) pr = true;
    }
  }

  return {
    xp: 40 + Math.min(30, workingSets * 5) + (pr ? 15 : 0),
    workingSets,
    cardioOnly,
    pr,
  };
}
