/**
 * The suite's shared orca. Pure: everything is derived from the shared
 * suite ledger (chore instances and XP events), so every phone shows the
 * same animal without new storage. Only its name is stored (`pet`).
 *
 * Design rules (see docs/ORCA.md):
 * - Chores feed it (fish). Gym workouts train it (hoops). Both count for the
 *   whole suite, whoever did them.
 * - Goals are weekly, not daily, and reset every Monday (UTC, like the chore
 *   rotation). Missing a day never costs anything.
 * - It never gets sick, sad or dies. The lowest mood is "waiting".
 * - It grows from lifetime suite XP and learns tricks from lifetime hoops.
 */
import type { SuiteSnapshot, XpEvent } from "@/lib/storage/shared-suite";
import { SUITE_PEOPLE, mondayKeyOf, personLabel, type SuitePersonId } from "@/lib/suite/suite-model";

/** Original name until the suite picks one in the orca sheet. */
export const ORCA_DEFAULT_NAME = "Tide";
/** Two workouts each per week, matching the gym streak rule. */
export const HOOP_GOAL = 6;
/** One fish per weekly chore in the rotation. */
export const FISH_GOAL = 6;

export interface OrcaStage {
  id: "calf" | "juvenile" | "young" | "adult" | "leader";
  label: string;
  minXp: number;
  /** Drawing scale; a calf is visibly smaller. */
  scale: number;
}

export const ORCA_STAGES: readonly OrcaStage[] = [
  { id: "calf", label: "Calf", minXp: 0, scale: .74 },
  { id: "juvenile", label: "Juvenile", minXp: 400, scale: .82 },
  { id: "young", label: "Young orca", minXp: 1200, scale: .9 },
  { id: "adult", label: "Adult", minXp: 3000, scale: .96 },
  { id: "leader", label: "Pod leader", minXp: 6000, scale: 1 },
];

export type OrcaTrickId = "hoop" | "spin" | "splash" | "flip";

export interface OrcaTrick {
  id: OrcaTrickId;
  label: string;
  /** Lifetime hoops needed to learn it. */
  hoops: number;
}

export const ORCA_TRICKS: readonly OrcaTrick[] = [
  { id: "hoop", label: "Hoop jump", hoops: 0 },
  { id: "spin", label: "Spin", hoops: 10 },
  { id: "splash", label: "Tail splash", hoops: 25 },
  { id: "flip", label: "Backflip", hoops: 50 },
];

export type OrcaMood = "thrilled" | "happy" | "content" | "waiting";

export interface OrcaMoment {
  id: string;
  actor: SuitePersonId;
  kind: "fed" | "trained" | "quest";
  at: string;
  xp: number;
}

export interface OrcaHelper {
  actor: SuitePersonId;
  fish: number;
  hoops: number;
}

export interface OrcaState {
  name: string;
  named: boolean;
  totalXp: number;
  stage: OrcaStage;
  nextStage: OrcaStage | null;
  /** 0–1 toward the next stage; 1 at the last stage. */
  stageProgress: number;
  fish: number;
  hoops: number;
  mood: OrcaMood;
  moodLine: string;
  lifetimeHoops: number;
  tricks: Array<OrcaTrick & { learned: boolean }>;
  helpers: OrcaHelper[];
  /** Newest first. */
  moments: OrcaMoment[];
}

/** Each chore completion or workout counts once, net of undo and delete. */
function netByRef(events: XpEvent[], kinds: [XpEvent["kind"], XpEvent["kind"]]): Map<string, XpEvent> {
  const totals = new Map<string, { xp: number; first: XpEvent }>();
  for (const event of events) {
    if (event.kind !== kinds[0] && event.kind !== kinds[1]) continue;
    const entry = totals.get(event.refId);
    if (entry) entry.xp += event.xp;
    else totals.set(event.refId, { xp: event.xp, first: event });
  }
  const net = new Map<string, XpEvent>();
  for (const [ref, entry] of totals) if (entry.xp > 0) net.set(ref, entry.first);
  return net;
}

export function stageForXp(totalXp: number): { stage: OrcaStage; next: OrcaStage | null; progress: number } {
  let index = 0;
  for (let at = 0; at < ORCA_STAGES.length; at += 1) if (totalXp >= ORCA_STAGES[at].minXp) index = at;
  const stage = ORCA_STAGES[index];
  const next = ORCA_STAGES[index + 1] ?? null;
  const progress = next ? (totalXp - stage.minXp) / (next.minXp - stage.minXp) : 1;
  return { stage, next, progress: Math.max(0, Math.min(1, progress)) };
}

/** Compare the week's progress with how much of the week has passed. Never negative. */
export function orcaMood(fish: number, hoops: number, now: Date, name: string): { mood: OrcaMood; line: string } {
  const progress = (Math.min(fish, FISH_GOAL) / FISH_GOAL + Math.min(hoops, HOOP_GOAL) / HOOP_GOAL) / 2;
  const dayOfWeek = (now.getUTCDay() + 6) % 7;
  const expected = (dayOfWeek + 1) / 7;
  if (progress >= 1) return { mood: "thrilled", line: `${name} is thrilled. The whole week is done.` };
  if (progress >= expected * .9) return { mood: "happy", line: fish >= hoops ? `${name} is well fed and happy.` : `${name} loved today's training.` };
  // Monday is a fresh start, not a shortfall.
  if (dayOfWeek === 0 && progress === 0) return { mood: "content", line: `New week. ${name} is ready to play.` };
  if (progress >= expected * .5) return { mood: "content", line: `${name} is doing fine.` };
  return {
    mood: "waiting",
    line: fish / FISH_GOAL <= hoops / HOOP_GOAL ? `${name} is waiting by the glass for a fish.` : `${name} is waiting for someone to train.`,
  };
}

export function orcaState(snapshot: Pick<SuiteSnapshot, "xpEvents" | "pet">, now: Date = new Date()): OrcaState {
  const name = snapshot.pet?.name ?? ORCA_DEFAULT_NAME;
  const weekKey = mondayKeyOf(now);
  const chores = [...netByRef(snapshot.xpEvents, ["chore", "chore-reversal"]).values()];
  const workouts = [...netByRef(snapshot.xpEvents, ["gym", "gym-reversal"]).values()];
  const thisWeek = (event: XpEvent) => mondayKeyOf(new Date(event.at)) === weekKey;
  const weekChores = chores.filter(thisWeek);
  const weekWorkouts = workouts.filter(thisWeek);

  const totalXp = Math.max(0, snapshot.xpEvents.reduce((sum, event) => sum + event.xp, 0));
  const { stage, next, progress } = stageForXp(totalXp);
  const { mood, line } = orcaMood(weekChores.length, weekWorkouts.length, now, name);

  const helpers = SUITE_PEOPLE.map((actor) => ({
    actor,
    fish: weekChores.filter((event) => event.actor === actor).length,
    hoops: weekWorkouts.filter((event) => event.actor === actor).length,
  }));

  const quests = snapshot.xpEvents.filter((event) => event.kind === "quest" && event.xp > 0);
  const moments: OrcaMoment[] = [
    ...chores.map((event) => ({ id: event.id, actor: event.actor, kind: "fed" as const, at: event.at, xp: event.xp })),
    ...workouts.map((event) => ({ id: event.id, actor: event.actor, kind: "trained" as const, at: event.at, xp: event.xp })),
    ...quests.map((event) => ({ id: event.id, actor: event.actor, kind: "quest" as const, at: event.at, xp: event.xp })),
  ].sort((left, right) => right.at.localeCompare(left.at));

  return {
    name,
    named: Boolean(snapshot.pet?.name),
    totalXp,
    stage,
    nextStage: next,
    stageProgress: progress,
    fish: weekChores.length,
    hoops: weekWorkouts.length,
    mood,
    moodLine: line,
    lifetimeHoops: workouts.length,
    tricks: ORCA_TRICKS.map((trick) => ({ ...trick, learned: workouts.length >= trick.hoops })),
    helpers,
    moments,
  };
}

/** The trick a new workout shows off: the newest one learned, rotating through the rest. */
export function trickForWorkout(lifetimeHoops: number): OrcaTrickId {
  const learned = ORCA_TRICKS.filter((trick) => lifetimeHoops >= trick.hoops);
  return learned[lifetimeHoops % learned.length]?.id ?? "hoop";
}

/** One line for the celebration toast. */
export function momentLine(moment: OrcaMoment, state: OrcaState, viewer: SuitePersonId | null): string {
  const who = moment.actor === viewer ? "You" : personLabel(moment.actor);
  if (moment.kind === "fed") return `${who} fed ${state.name} · ${Math.min(state.fish, 99)} of ${FISH_GOAL} fish`;
  if (moment.kind === "trained") return `${who} trained ${state.name} · ${Math.min(state.hoops, 99)} of ${HOOP_GOAL} hoops`;
  return `${who} finished a quest for ${state.name}`;
}
