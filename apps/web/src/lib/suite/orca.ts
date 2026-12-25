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
import { activeAwards } from "./gamification";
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

export type OrcaTrickId = "hoop" | "spin" | "splash" | "flip" | "roll" | "ring" | "leap";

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
  { id: "roll", label: "Barrel roll", hoops: 80 },
  { id: "ring", label: "Bubble ring", hoops: 115 },
  { id: "leap", label: "Big leap", hoops: 160 },
];

/**
 * What the suite has made of Tide's home. Every weekly goal met, chores or workouts, counts one, and
 * what it brings stays for good. Drawn by tide-world.tsx.
 */
export type WorldThingId = "kelp" | "coral" | "shoal" | "shells" | "jellies" | "wreck" | "turtle" | "lights" | "treasure" | "whale";
export interface WorldThing { id: WorldThingId; label: string; line: string; goals: number }
export const TIDE_WORLD: readonly WorldThing[] = [
  { id: "kelp", label: "Kelp forest", line: "A place to play hide and seek.", goals: 1 },
  { id: "coral", label: "Coral garden", line: "The sea floor has colors now.", goals: 2 },
  { id: "shoal", label: "School of fish", line: "New neighbors. They always travel together.", goals: 4 },
  { id: "shells", label: "Starfish and shells", line: "Someone started a collection.", goals: 6 },
  { id: "jellies", label: "Jellyfish", line: "They glow after dark.", goals: 9 },
  { id: "wreck", label: "Shipwreck", line: "Nobody knows how it got here.", goals: 12 },
  { id: "turtle", label: "Sea turtle", line: "An old friend who drops by.", goals: 16 },
  { id: "lights", label: "Northern lights", line: "Look up on a clear night.", goals: 20 },
  { id: "treasure", label: "Treasure chest", line: "It was in the wreck all along.", goals: 26 },
  { id: "whale", label: "Blue whale", line: "Once in a while, something huge goes by.", goals: 34 },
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
  /** The Monday this week's fish and hoops are counted from. */
  weekKey: string;
  fish: number;
  hoops: number;
  mood: OrcaMood;
  moodLine: string;
  lifetimeHoops: number;
  tricks: Array<OrcaTrick & { learned: boolean }>;
  helpers: OrcaHelper[];
  /** Newest first. */
  moments: OrcaMoment[];
  /** Weekly goals met since the start, two a week at most. */
  goalsMet: number;
  world: WorldThing[];
  nextThing: WorldThing | null;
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
  if (progress >= 1) return { mood: "thrilled", line: "Both weekly goals met!" };
  if (progress >= expected * .9) return { mood: "happy", line: `${name} is on a roll.` };
  if (dayOfWeek === 0 && progress === 0) return { mood: "content", line: "A fresh week for the pod." };
  if (progress >= expected * .5) return { mood: "content", line: `${name} is swimming along.` };
  return { mood: "waiting", line: "Suite chores earn fish. Workouts earn hoops." };
}

export function orcaState(snapshot: Pick<SuiteSnapshot, "xpEvents" | "pet">, now: Date = new Date()): OrcaState {
  const name = snapshot.pet?.name ?? ORCA_DEFAULT_NAME;
  const weekKey = mondayKeyOf(now);
  const chores = activeAwards(snapshot.xpEvents, "chore");
  const workouts = activeAwards(snapshot.xpEvents, "gym");
  const thisWeek = (event: XpEvent) => mondayKeyOf(new Date(event.at)) === weekKey;
  const weekChores = chores.filter(thisWeek);
  const weekWorkouts = workouts.filter(thisWeek);

  const goalsMet = weeksWith(chores, FISH_GOAL) + weeksWith(workouts, HOOP_GOAL);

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
    weekKey,
    fish: weekChores.length,
    hoops: weekWorkouts.length,
    mood,
    moodLine: line,
    lifetimeHoops: workouts.length,
    tricks: ORCA_TRICKS.map((trick) => ({ ...trick, learned: workouts.length >= trick.hoops })),
    helpers,
    moments,
    goalsMet,
    world: TIDE_WORLD.filter((thing) => goalsMet >= thing.goals),
    nextThing: TIDE_WORLD.find((thing) => goalsMet < thing.goals) ?? null,
  };
}

function weeksWith(events: XpEvent[], goal: number): number {
  const weeks = new Map<string, number>();
  for (const event of events) { const week = mondayKeyOf(new Date(event.at)); weeks.set(week, (weeks.get(week) ?? 0) + 1); }
  return [...weeks.values()].filter((count) => count >= goal).length;
}

let visiting = false;
/** The website's demo opens at any hour. Tide stays up for a visitor, in evening light instead of the dark. */
export const keepTideUp = (): void => { visiting = true; };

/** Tide keeps the suite's hours: asleep late at night, and gold light around sunset. */
export function tideHour(now: Date): { daytime: "day" | "dusk" | "night"; asleep: boolean } {
  const hour = now.getHours() + now.getMinutes() / 60;
  const winter = [10, 11, 0, 1].includes(now.getMonth());
  const sunset = winter ? 17.5 : 19.75;
  if (visiting) return { daytime: hour < 7.5 || hour >= sunset - 1 ? "dusk" : "day", asleep: false };
  return {
    daytime: hour < 6 || hour >= sunset + 1 ? "night" : hour < 7.5 || hour >= sunset - 1 ? "dusk" : "day",
    asleep: hour < 6.5 || hour >= 23,
  };
}

/** What roommates did for Tide, in one line. Null when it was only you, or nobody. */
export function newsLine(state: OrcaState, viewer: SuitePersonId | null, moments: OrcaMoment[]): string | null {
  const news = moments.filter((moment) => moment.actor !== viewer && moment.kind !== "quest");
  if (!news.length) return null;
  const people = SUITE_PEOPLE.filter((person) => news.some((moment) => moment.actor === person));
  const parts = people.map((person) => {
    const fish = news.filter((moment) => moment.actor === person && moment.kind === "fed").length;
    const hoops = news.filter((moment) => moment.actor === person && moment.kind === "trained").length;
    const did = [fish && (fish === 1 ? `fed ${state.name}` : `fed ${state.name} ${fish} times`), hoops && (hoops === 1 ? "worked out" : `worked out ${hoops} times`)].filter(Boolean);
    return `${personLabel(person)} ${did.join(" and ")}`;
  });
  return `${parts.join(". ")}.`;
}

/** How long after it happened a moment from an offline phone can still be celebrated. */
const LATE_MS = 7 * 86_400_000;

/** Ids of the moments recent enough that a late arrival must be told apart from them. */
export function recentMomentIds(moments: OrcaMoment[]): string[] {
  const since = Date.parse(moments[0]?.at ?? "") - LATE_MS;
  return moments.filter((moment) => Date.parse(moment.at) >= since).map((moment) => moment.id);
}

/** Moments this device has not celebrated, newest first. `shown` is null on a
 * device that so far only remembers the time of its newest moment. */
export function unseenMoments(moments: OrcaMoment[], seenAt: string, shown: string[] | null): OrcaMoment[] {
  const since = Date.parse(seenAt) - LATE_MS;
  return moments.filter((moment) => moment.at > seenAt
    || (shown !== null && Date.parse(moment.at) > since && !shown.includes(moment.id)));
}

/** The trick a new workout shows off: the newest one learned, rotating through the rest. */
export function trickForWorkout(lifetimeHoops: number): OrcaTrickId {
  const learned = ORCA_TRICKS.filter((trick) => lifetimeHoops >= trick.hoops);
  const newest = learned[learned.length - 1];
  return learned[(lifetimeHoops - newest.hoops + learned.length - 1) % learned.length]?.id ?? "hoop";
}

/** One line for the celebration toast. */
export function momentLine(moment: OrcaMoment, state: OrcaState, viewer: SuitePersonId | null): string {
  const who = moment.actor === viewer ? "You" : personLabel(moment.actor);
  if (moment.kind === "quest") return `${who} claimed a weekly reward`;
  const fed = moment.kind === "fed";
  const did = `${who} ${fed ? "fed" : "trained"} ${state.name}`;
  // Last week's, from a phone that was away: this week's count isn't about it.
  if (mondayKeyOf(new Date(moment.at)) < state.weekKey) return did;
  const count = fed ? state.fish : state.hoops;
  const goal = fed ? FISH_GOAL : HOOP_GOAL;
  const progress = count === goal ? "Goal reached!" : count > goal ? `+${count - goal} past goal` : `${count} of ${goal} ${fed ? "fish" : "hoops"}`;
  return `${did} · ${progress}`;
}
