/**
 * Validated shared-suite operation format and deterministic projection.
 *
 * The suite board is truly shared across Josh, Joel and Arav through one
 * Durable Object (see worker/lifeos-user-with-shared-suite.ts). Clients
 * queue the same idempotent operations the server applies, so offline
 * edits paint immediately and reconcile to the authoritative snapshot.
 * XP lives in the suite ledger: completing a chore instance awards its
 * template XP to the completer exactly once per completion, and gym
 * finishes post XP events by workout id so retries cannot double-pay.
 * The suite's orca (lib/suite/orca.ts) is derived from this ledger; only
 * its name is stored, as `pet`.
 */
import { WORKSPACE_HEADER, WORKSPACE_ID_PATTERN } from "./workspace-identity";
import {
  SUITE_EPOCH_MONDAY,
  isSuitePersonId,
  mondayKeyOf,
  monthKeyOf,
  weekIndexForMonday,
  type SuiteInstance,
  type SuitePersonId,
} from "@/lib/suite/suite-model";

export const SUITE_WORKSPACE = "lifeos-shared-suite-v1";
export const SUITE_PROFILE_HEADER = "x-lifeos-profile";

export type XpEventKind = "chore" | "gym" | "quest" | "gym-reversal" | "chore-reversal";

export interface XpEvent {
  /** Idempotency key; a second event with the same id never pays twice. */
  id: string;
  actor: SuitePersonId;
  kind: XpEventKind;
  /** Chore instance id, workout id, or quest key the XP came from. */
  refId: string;
  templateId?: string;
  xp: number;
  at: string;
  rcw?: boolean;
  pr?: boolean;
}

/** The shared orca's stored settings. Everything else about it is derived. */
export interface SuitePet {
  name: string;
}

export type SharedChoreRepeat = "once" | "daily" | "weekly" | "biweekly" | "monthly";

/**
 * A chore a roommate added. It sits beside the rotation and pays no XP, so adding
 * chores can't change the standings. A repeating one is open again when its next day, week
 * or month starts (see sharedChoreDone), so nothing has to be rescheduled.
 */
export interface SharedChore {
  id: string;
  title: string;
  /** null: whoever gets to it first. */
  assignee: SuitePersonId | null;
  repeat: SharedChoreRepeat;
  completedBy: SuitePersonId | null;
  completedAt: string | null;
  /** See SuiteInstance.claimedAt. */
  claimedAt?: string;
}

/** Something to go to together. The event is copied here, because its source drops it once it is over. */
export interface SharedPlan {
  id: string;
  title: string;
  start: string;
  end: string;
  url: string;
  venue?: string;
  image?: string;
  allDay?: boolean;
  /** Which calendar it came from, such as "visit-plano". */
  source?: string;
  going: SuitePersonId[];
}

/** Deliberately limited to short, manually shared windows. Never copy calendar content. */
export const SUITE_ACTIVITIES = { free: "Free now", dinner: "Dining Hall West", gym: "Gym", study: "Study", hang: "Hang out" } as const;
export type SuiteActivity = keyof typeof SUITE_ACTIVITIES;
export type MeetupReply = "in" | "maybe" | "pass";
export interface Meetup {
  id: string;
  host: SuitePersonId;
  activity: SuiteActivity;
  start: number;
  end: number;
  replies: Partial<Record<SuitePersonId, MeetupReply>>;
}

function isReply(value: unknown): value is MeetupReply {
  return value === "in" || value === "maybe" || value === "pass";
}

function parseMeetup(value: unknown): Meetup | null {
  if (!value || typeof value !== "object") return null;
  const { id, host, activity, start, end, replies } = value as Partial<Meetup>;
  if (!validId(id) || !isSuitePersonId(host) || typeof activity !== "string" || !Object.hasOwn(SUITE_ACTIVITIES, activity)
    || typeof start !== "number" || typeof end !== "number" || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)
    || start < 1 || end > 8.64e15 || ![30, 60, 90, 120].includes((end - start) / 60_000)) return null;
  const clean: Meetup["replies"] = {};
  if (activity !== "free" && replies) {
    for (const [person, reply] of Object.entries(replies)) {
      if (isSuitePersonId(person) && person !== host && isReply(reply)) clean[person] = reply;
    }
  }
  return { id, host, activity, start, end, replies: clean };
}

export interface SuiteSnapshot {
  revision: number;
  epochMonday: string;
  instances: SuiteInstance[];
  xpEvents: XpEvent[];
  /** Absent until someone names the orca (snapshots before 2026-12-11). */
  pet?: SuitePet;
  /** Absent until someone adds a chore (snapshots before 2026-12-15). */
  chores?: SharedChore[];
  /** Absent until someone is in for an event (snapshots before 2026-12-22). */
  plans?: SharedPlan[];
  meetups?: Meetup[];
}

export interface SuiteState {
  instances: SuiteInstance[];
  xpEvents: XpEvent[];
  pet?: SuitePet;
  chores?: SharedChore[];
  plans?: SharedPlan[];
  meetups?: Meetup[];
}

export const SHARED_CHORE_LIMIT = 100;
export const SHARED_PLAN_LIMIT = 60;
export const SHARED_CHORE_FIELDS = ["title", "assignee", "repeat"] as const;
export type SharedChoreField = (typeof SHARED_CHORE_FIELDS)[number];
const REPEATS: SharedChoreRepeat[] = ["once", "daily", "weekly", "biweekly", "monthly"];

/** Saved dates belong in this range. */
const FIRST_DATE = 0;
const LAST_DATE = Date.UTC(2100, 0, 1);
/** Before Pod existed: a phone that says so has lost its clock. */
const FIRST_OPERATION = Date.UTC(2020, 0, 1);
const inDateRange = (ms: number) => ms >= FIRST_DATE && ms < LAST_DATE;

/** A saved time in the one form every browser reads alike, or null when it is damaged. */
function savedTime(value: unknown): string | null {
  const ms = typeof value === "string" ? Date.parse(value) : NaN;
  return inDateRange(ms) ? new Date(ms).toISOString() : null;
}

/** The apartment's calendar day. Phones and the UTC Worker must agree on it. */
const apartmentDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" });

export function parseChoreTitle(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const title = value.trim().replace(/\s+/g, " ");
  return title && title.length <= 120 ? title : null;
}

/** Done for now: ever, for a one-off; this day, week or month, for a repeating chore. */
export function sharedChoreDone(chore: SharedChore, now: Date): boolean {
  if (!chore.completedBy || !chore.completedAt) return false;
  if (chore.repeat === "daily") return apartmentDay.format(new Date(chore.completedAt)) === apartmentDay.format(now);
  if (chore.repeat === "biweekly") {
    const weeks = weekIndexForMonday(mondayKeyOf(now)) - weekIndexForMonday(mondayKeyOf(chore.completedAt));
    return weeks >= 0 && weeks < 2;
  }
  if (chore.repeat === "weekly") return mondayKeyOf(chore.completedAt) === mondayKeyOf(now);
  if (chore.repeat === "monthly") return monthKeyOf(chore.completedAt) === monthKeyOf(now);
  return true;
}

/** Letters, numbers, spaces and . ' - ; 1–24 characters after trimming. */
export function parsePetName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  // iPhone keyboards type a curly apostrophe by default.
  const name = value.trim().replace(/\s+/g, " ").replace(/[\u2018\u2019]/g, "'");
  return /^[\p{L}\p{N} .'-]{1,24}$/u.test(name) ? name : null;
}

export type SuiteOperation =
  | { id: string; kind: "complete-instance"; instanceId: string; actor: SuitePersonId; at?: number }
  /** `completedAt` names the completion being undone; older queued operations lack it. */
  | { id: string; kind: "uncomplete-instance"; instanceId: string; actor: SuitePersonId; completedAt?: string; at?: number }
  | { id: string; kind: "reassign-instance"; instanceId: string; assignee: SuitePersonId; at?: number }
  | { id: string; kind: "post-xp"; event: Omit<XpEvent, "at"> & { at?: string }; at?: number }
  | { id: string; kind: "rename-pet"; name: string; at?: number }
  /** Adds the chore, or replaces its title, person and repeat when the id exists.
   * `changed` marks an edit: only those fields are replaced, and a removed chore stays removed.
   * A Worker from before it ignores the field, so the other fields must be complete. */
  | { id: string; kind: "save-chore"; choreId: string; title: string; assignee: SuitePersonId | null; repeat: SharedChoreRepeat; changed?: SharedChoreField[]; at?: number }
  | { id: string; kind: "delete-chore"; choreId: string; at?: number }
  | { id: string; kind: "complete-chore"; choreId: string; actor: SuitePersonId; at?: number }
  /** `completedAt` names the completion being undone, so a late undo can't erase a newer one. */
  | { id: string; kind: "uncomplete-chore"; choreId: string; completedAt: string; at?: number }
  | { id: string; kind: "meet"; actor: SuitePersonId; activity: SuiteActivity; start: number; end: number; at?: number }
  | { id: string; kind: "cancel-meet"; actor: SuitePersonId; meetId: string; at?: number }
  | { id: string; kind: "reply-meet"; actor: SuitePersonId; meetId: string; reply: MeetupReply; at?: number }
  | { id: string; kind: "join-plan"; plan: Omit<SharedPlan, "going">; actor: SuitePersonId; at?: number }
  | { id: string; kind: "leave-plan"; planId: string; actor: SuitePersonId; at?: number };

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** A suite operation before id/timestamp assignment by the sync hook. */
export type SuiteOperationDraft = DistributiveOmit<SuiteOperation, "id" | "at"> & { id?: string };

const ID_PATTERN = /^[\w:-]{1,200}$/;

function validId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

function parseXpEvent(value: unknown): Omit<XpEvent, "at"> & { at?: string } | null {
  if (!value || typeof value !== "object") return null;
  const event = value as Partial<XpEvent>;
  if (!validId(event.id) || !isSuitePersonId(event.actor) || !validId(event.refId)) return null;
  if (event.kind !== "chore" && event.kind !== "gym" && event.kind !== "quest"
    && event.kind !== "gym-reversal" && event.kind !== "chore-reversal") return null;
  if (typeof event.xp !== "number" || !Number.isInteger(event.xp) || event.xp === 0 || Math.abs(event.xp) > 500) return null;
  if (event.templateId !== undefined && !validId(event.templateId)) return null;
  if (event.at !== undefined && (typeof event.at !== "string" || !Number.isFinite(Date.parse(event.at)))) return null;
  return {
    id: event.id,
    actor: event.actor,
    kind: event.kind,
    refId: event.refId,
    ...(event.templateId ? { templateId: event.templateId } : {}),
    xp: event.xp,
    ...(event.at ? { at: event.at } : {}),
    ...(event.rcw === true ? { rcw: true } : {}),
    ...(event.pr === true ? { pr: true } : {}),
  };
}

/** Event ids come from many calendars, so they are only kept short and printable. */
const validPlanId = (value: unknown): value is string => typeof value === "string" && /^[^\s<>"']{1,200}$/.test(value);
const webAddress = (value: unknown): value is string => typeof value === "string" && value.length <= 600 && /^https:\/\/[^\s"'<>]+$/i.test(value);
const isDayKey = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value) && savedTime(value)?.slice(0, 10) === value;
const isMonthKey = (value: unknown): value is string => typeof value === "string" && isDayKey(`${value}-01`);

/** An event's time as its calendar wrote it, or rewritten when Safari and the server could read it differently. */
function planTime(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 40) return null;
  const time = savedTime(value);
  return time && /^[\d-]{10}(T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)?)?$/.test(value) && isDayKey(value.slice(0, 10)) ? value : time;
}

export function parsePlan(value: unknown): Omit<SharedPlan, "going"> | null {
  if (!value || typeof value !== "object") return null;
  const plan = value as Record<string, unknown>;
  const title = typeof plan.title === "string" ? plan.title.trim().replace(/\s+/g, " ").slice(0, 160) : "";
  const [start, end] = [planTime(plan.start), planTime(plan.end)];
  if (!validPlanId(plan.id) || !title || !start || !end || !webAddress(plan.url)) return null;
  const venue = typeof plan.venue === "string" ? plan.venue.trim().slice(0, 120) : "";
  return {
    id: plan.id, title, start, end, url: plan.url,
    ...(venue ? { venue } : {}),
    ...(webAddress(plan.image) ? { image: plan.image } : {}),
    ...(plan.allDay === true ? { allDay: true } : {}),
    ...(typeof plan.source === "string" && /^[\w-]{1,40}$/.test(plan.source) ? { source: plan.source } : {}),
  };
}

export function parseSuiteOperation(value: unknown): SuiteOperation | null {
  if (!value || typeof value !== "object") return null;
  const op = value as Record<string, unknown>;
  if (!validId(op.id)) return null;
  // A time no Date can hold counts as no time; the change itself is still good.
  const at = typeof op.at === "number" && op.at > 0 && Number.isFinite(new Date(op.at).getTime()) ? op.at : undefined;
  if (op.kind === "meet") {
    const slot = parseMeetup({ id: op.id, host: op.actor, activity: op.activity, start: op.start, end: op.end });
    return slot ? { id: slot.id, kind: op.kind, actor: slot.host, activity: slot.activity, start: slot.start, end: slot.end, at } : null;
  }
  if (op.kind === "cancel-meet" || op.kind === "reply-meet") {
    if (!isSuitePersonId(op.actor) || !validId(op.meetId)) return null;
    const common = { id: op.id, actor: op.actor, meetId: op.meetId, at };
    if (op.kind === "cancel-meet") return { ...common, kind: op.kind };
    return isReply(op.reply) ? { ...common, kind: op.kind, reply: op.reply } : null;
  }
  if (op.kind === "complete-instance" || op.kind === "uncomplete-instance") {
    if (!validId(op.instanceId) || !isSuitePersonId(op.actor)) return null;
    const base = { id: op.id, instanceId: op.instanceId, actor: op.actor, at };
    if (op.kind === "complete-instance") return { ...base, kind: op.kind };
    return { ...base, kind: op.kind, ...(typeof op.completedAt === "string" ? { completedAt: op.completedAt } : {}) };
  }
  if (op.kind === "reassign-instance") {
    if (!validId(op.instanceId) || !isSuitePersonId(op.assignee)) return null;
    return { id: op.id, kind: "reassign-instance", instanceId: op.instanceId, assignee: op.assignee, at };
  }
  if (op.kind === "post-xp") {
    const event = parseXpEvent(op.event);
    return event ? { id: op.id, kind: "post-xp", event, at } : null;
  }
  if (op.kind === "rename-pet") {
    const name = parsePetName(op.name);
    return name ? { id: op.id, kind: "rename-pet", name, at } : null;
  }
  if (op.kind === "join-plan") {
    const plan = parsePlan(op.plan);
    return plan && isSuitePersonId(op.actor) ? { id: op.id, kind: op.kind, plan, actor: op.actor, at } : null;
  }
  if (op.kind === "leave-plan") {
    return validPlanId(op.planId) && isSuitePersonId(op.actor) ? { id: op.id, kind: op.kind, planId: op.planId, actor: op.actor, at } : null;
  }
  if (!validId(op.choreId)) return null;
  const chore = { id: op.id, choreId: op.choreId, at };
  if (op.kind === "save-chore") {
    const title = parseChoreTitle(op.title);
    const assignee = op.assignee ?? null;
    if (!title || !REPEATS.includes(op.repeat as SharedChoreRepeat) || (assignee !== null && !isSuitePersonId(assignee))) return null;
    return { ...chore, kind: op.kind, title, assignee, repeat: op.repeat as SharedChoreRepeat,
      ...(Array.isArray(op.changed) ? { changed: SHARED_CHORE_FIELDS.filter((field) => (op.changed as unknown[]).includes(field)) } : {}) };
  }
  if (op.kind === "delete-chore") return { ...chore, kind: op.kind };
  if (op.kind === "complete-chore") return isSuitePersonId(op.actor) ? { ...chore, kind: op.kind, actor: op.actor } : null;
  if (op.kind === "uncomplete-chore") return typeof op.completedAt === "string" ? { ...chore, kind: op.kind, completedAt: op.completedAt } : null;
  return null;
}

/** Profile-scoped offline queue key shared by the suite hook and XP posters. */
export const SUITE_QUEUE_STORAGE_KEY = "lifeos.shared-suite.queue.v1";

/** Queues this device could not store (full or blocked storage), kept until they are delivered. */
const unstoredQueues = new WeakMap<object, SuiteOperation[]>();

export function suiteQueueIsVolatile(storage: object): boolean {
  return Boolean(unstoredQueues.get(storage)?.length);
}

export function readSuiteQueue(
  storage: Pick<Storage, "getItem">,
): SuiteOperation[] {
  const unstored = unstoredQueues.get(storage);
  if (unstored) return unstored;
  try {
    const parsed = JSON.parse(storage.getItem(SUITE_QUEUE_STORAGE_KEY) ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map(parseSuiteOperation).filter((op): op is SuiteOperation => op !== null);
  } catch {
    return [];
  }
}

export function writeSuiteQueue(
  storage: Pick<Storage, "setItem" | "removeItem">,
  ops: SuiteOperation[],
): void {
  try {
    if (ops.length) storage.setItem(SUITE_QUEUE_STORAGE_KEY, JSON.stringify(ops));
    else storage.removeItem(SUITE_QUEUE_STORAGE_KEY);
    unstoredQueues.delete(storage);
  } catch { unstoredQueues.set(storage, ops); /* Still delivered while the app stays open. */ }
}

/** The phone's time for an operation as it was sent, whether or not it can be right. */
function claimedTime(op: SuiteOperation): string | undefined {
  if (op.at !== undefined) return new Date(op.at).toISOString();
  return op.kind === "post-xp" && op.event.at ? new Date(op.event.at).toISOString() : undefined;
}

/**
 * When an operation happened. A change made offline keeps its own time, however late it arrives.
 * A time that is still to come, or from before Pod existed, means that phone's clock is wrong, so
 * `now` counts instead. On the server `now` is the real time; a phone passes its own clock.
 */
function opTime(op: SuiteOperation, now: string): string {
  const claimed = claimedTime(op);
  if (!claimed) return now;
  const [ms, limit] = [Date.parse(claimed), Date.parse(now)];
  return ms <= limit && (ms >= FIRST_OPERATION || limit < FIRST_OPERATION) ? claimed : now;
}

/** A completion's time. When it isn't the phone's own, that one is kept too, so the phone's undo still finds it. */
function completion(op: SuiteOperation, now: string): { completedAt: string; claimedAt?: string } {
  const [completedAt, claimedAt] = [opTime(op, now), claimedTime(op)];
  return claimedAt && claimedAt !== completedAt ? { completedAt, claimedAt } : { completedAt };
}

const isCompletion = (item: { completedAt: string | null; claimedAt?: string }, time: string) =>
  item.completedAt === time || item.claimedAt === time;

/** Keep `claimedAt` only with the completion it belongs to. */
function withCompletion<T extends SharedChore | SuiteInstance>(item: T, completedBy: SuitePersonId | null, times?: { completedAt: string; claimedAt?: string }): T {
  const next = { ...item, completedBy, completedAt: null, ...times };
  if (!times?.claimedAt) delete next.claimedAt;
  return next;
}

/** Finished before `at`, but open again by then. A completion made since an edit arriving late is not past. */
function isPastCompletion(chore: SharedChore, at: string, now: string): boolean {
  if (!chore.completedAt) return false;
  // A time still to come was saved by a fast clock and never counted.
  return chore.completedAt > now || (chore.completedAt <= at && !sharedChoreDone(chore, new Date(at)));
}

type ChoreOperation = Extract<SuiteOperation, { choreId: string }>;

/** One-offs remain available for undo for two weeks. The form and Worker must count the same rows. */
export function retainedChores(chores: SharedChore[], at: number): SharedChore[] {
  const keepAfter = at - 14 * 86_400_000;
  return chores.filter((chore) => chore.repeat !== "once" || !chore.completedAt || Date.parse(chore.completedAt) > keepAfter);
}

function projectChores(chores: SharedChore[], op: ChoreOperation, now: string): SharedChore[] {
  const existing = chores.find((chore) => chore.id === op.choreId);
  if (op.kind === "save-chore") {
    const details = { title: op.title, assignee: op.assignee, repeat: op.repeat };
    if (!existing && op.changed) return chores;
    if (existing) {
      const kept = op.changed ? SHARED_CHORE_FIELDS.filter((field) => !op.changed!.includes(field)) : [];
      const next = { ...existing, ...details, ...Object.fromEntries(kept.map((field) => [field, existing[field]])) };
      // A completion from an earlier period doesn't count again because the periods got longer.
      return chores.map((chore) => chore !== existing ? chore
        : next.repeat !== existing.repeat && isPastCompletion(existing, opTime(op, now), now) ? withCompletion(next, null) : next);
    }
    const kept = retainedChores(chores, Date.parse(now));
    if (kept.length >= SHARED_CHORE_LIMIT) return chores;
    return [...kept, { id: op.choreId, ...details, completedBy: null, completedAt: null }];
  }
  if (!existing) return chores;
  if (op.kind === "delete-chore") return chores.filter((chore) => chore !== existing);
  const replace = (next: SharedChore) => chores.map((chore) => chore === existing ? next : chore);
  if (op.kind === "uncomplete-chore") {
    return isCompletion(existing, op.completedAt) ? replace(withCompletion(existing, null)) : chores;
  }
  const times = completion(op, now);
  // The first roommate to finish it this period keeps the credit, and a late sync can't move it back.
  if (sharedChoreDone(existing, new Date(times.completedAt))) return chores;
  // A completion saved for a time still to come, by a fast clock, can't hold back a real one.
  if (existing.completedAt && existing.completedAt > times.completedAt && existing.completedAt <= now) return chores;
  return replace(withCompletion(existing, op.actor, times));
}

function projectPlans(plans: SharedPlan[], op: Extract<SuiteOperation, { kind: "join-plan" | "leave-plan" }>, now: string): SharedPlan[] {
  if (op.kind === "leave-plan") {
    if (!plans.some((plan) => plan.id === op.planId && plan.going.includes(op.actor))) return plans;
    return plans.map((plan) => plan.id === op.planId ? { ...plan, going: plan.going.filter((person) => person !== op.actor) } : plan)
      .filter((plan) => plan.going.length > 0);
  }
  const existing = plans.find((plan) => plan.id === op.plan.id);
  if (existing) return existing.going.includes(op.actor) ? plans : plans.map((plan) => plan === existing ? { ...plan, ...op.plan, going: [...plan.going, op.actor] } : plan);
  // What is over makes room for what is next.
  const kept = plans.filter((plan) => Date.parse(plan.end) > Date.parse(now) - 86_400_000);
  return kept.length >= SHARED_PLAN_LIMIT ? plans : [...kept, { ...op.plan, going: [op.actor] }];
}

/**
 * Apply one operation to suite state. Pure: the same operation applied to
 * the same state always yields the same result, which is what makes the
 * client optimistic queue and the server authoritative copy converge.
 */
export function projectSuite(state: SuiteState, op: SuiteOperation, now: string): SuiteState {
  if (op.kind === "meet" || op.kind === "cancel-meet" || op.kind === "reply-meet") {
    const time = Date.parse(now);
    const live = (state.meetups ?? []).filter(item => item.end > time);
    if (op.kind === "meet") {
      // A delayed offline post keeps its original deadline. Each host can have
      // one open invitation and one independent availability window.
      if (op.end <= time || op.start > time + (op.activity === "free" ? 5 : 125) * 60_000
        || live.some(item => item.id === op.id || (item.host === op.actor && (item.activity === "free") === (op.activity === "free")))) return state;
      return { ...state, meetups: [...live, { id: op.id, host: op.actor, activity: op.activity, start: op.start, end: op.end, replies: {} }] };
    }
    const slot = live.find(item => item.id === op.meetId);
    if (!slot) return state;
    if (op.kind === "cancel-meet") {
      return slot.host === op.actor ? { ...state, meetups: live.filter(item => item !== slot) } : state;
    }
    if (slot.activity === "free" || slot.host === op.actor || slot.replies[op.actor] === op.reply) return state;
    return { ...state, meetups: live.map(item => item === slot ? { ...slot, replies: { ...slot.replies, [op.actor]: op.reply } } : item) };
  }
  if (op.kind === "save-chore" || op.kind === "delete-chore" || op.kind === "complete-chore" || op.kind === "uncomplete-chore") {
    const chores = projectChores(state.chores ?? [], op, now);
    return chores === state.chores || (!state.chores && !chores.length) ? state : { ...state, chores };
  }
  if (op.kind === "join-plan" || op.kind === "leave-plan") {
    const plans = projectPlans(state.plans ?? [], op, now);
    return plans === state.plans || (!state.plans && !plans.length) ? state : { ...state, plans };
  }
  if (op.kind === "rename-pet") {
    return state.pet?.name === op.name ? state : { ...state, pet: { name: op.name } };
  }
  if (op.kind === "post-xp") {
    if (state.xpEvents.some((event) => event.id === op.event.id)) return state;
    return { ...state, xpEvents: [...state.xpEvents, { ...op.event, at: opTime(op, now) }] };
  }
  const index = state.instances.findIndex((instance) => instance.id === op.instanceId);
  if (index < 0) return state;
  const instance = state.instances[index];
  if (op.kind === "reassign-instance") {
    if (instance.assignee === op.assignee) return state;
    const instances = [...state.instances];
    instances[index] = { ...instance, assignee: op.assignee };
    return { ...state, instances };
  }
  if (op.kind === "complete-instance") {
    if (instance.completedBy) return state;
    const times = completion(op, now);
    const at = times.completedAt;
    const instances = [...state.instances];
    instances[index] = withCompletion(instance, op.actor, times);
    const event: XpEvent = {
      // Named by the phone's own time, so the phone that sent it knows it as the same event.
      id: `xp:chore:${instance.id}:${times.claimedAt ?? at}`,
      actor: op.actor,
      kind: "chore",
      refId: instance.id,
      templateId: instance.templateId,
      xp: instance.xp,
      at,
    };
    if (state.xpEvents.some((entry) => entry.id === event.id)) return { ...state, instances };
    return { ...state, instances, xpEvents: [...state.xpEvents, event] };
  }
  const completer = instance.completedBy;
  if (!completer || !instance.completedAt) return state;
  // A late undo must not erase a roommate's completion that replaced the one undone.
  if (op.completedAt && !isCompletion(instance, op.completedAt)) return state;
  const at = opTime(op, now);
  const instances = [...state.instances];
  instances[index] = withCompletion(instance, null);
  const event: XpEvent = {
    id: `xp:chore-reversal:${instance.id}:${instance.claimedAt ?? instance.completedAt}`,
    actor: completer,
    kind: "chore-reversal",
    refId: instance.id,
    templateId: instance.templateId,
    xp: -instance.xp,
    at,
  };
  if (state.xpEvents.some((entry) => entry.id === event.id)) return { ...state, instances };
  return { ...state, instances, xpEvents: [...state.xpEvents, event] };
}

export function emptySuiteSnapshot(): SuiteSnapshot {
  return { revision: 0, epochMonday: SUITE_EPOCH_MONDAY, instances: [], xpEvents: [] };
}

const records = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((entry) => entry && typeof entry === "object") : [];

/** Who finished it and when. Half a completion, or one with a damaged time, leaves the chore open. */
function savedCompletion(item: Record<string, unknown>): Pick<SharedChore, "completedBy" | "completedAt" | "claimedAt"> {
  const completedAt = savedTime(item.completedAt);
  if (!completedAt || !isSuitePersonId(item.completedBy)) return { completedBy: null, completedAt: null, claimedAt: undefined };
  return { completedBy: item.completedBy, completedAt, claimedAt: typeof item.claimedAt === "string" ? item.claimedAt : undefined };
}

function savedInstances(value: unknown): SuiteInstance[] {
  return records(value).flatMap((item) => {
    if (!validId(item.id) || typeof item.templateId !== "string" || typeof item.title !== "string" || !Number.isFinite(item.xp)
      || !isSuitePersonId(item.assignee)) return [];
    if (item.cadence === "weekly" ? !isDayKey(item.periodKey) : item.cadence !== "monthly" || !isMonthKey(item.periodKey)) return [];
    return [withoutEmpty({ ...item, ...savedCompletion(item) }) as unknown as SuiteInstance];
  });
}

function savedChores(value: unknown): SharedChore[] {
  return records(value).flatMap((item) => {
    if (!validId(item.id) || !parseChoreTitle(item.title) || !REPEATS.includes(item.repeat as SharedChoreRepeat)) return [];
    const assignee = isSuitePersonId(item.assignee) ? item.assignee : null;
    return [withoutEmpty({ ...item, assignee, ...savedCompletion(item) }) as unknown as SharedChore];
  });
}

const withoutEmpty = (item: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(item).filter(([, entry]) => entry !== undefined));

const XP_KINDS: unknown[] = ["chore", "gym", "quest", "gym-reversal", "chore-reversal"] satisfies XpEventKind[];

/** An award and what takes it back are damaged together: keeping only one half would change the total. */
function savedXpEvents(value: unknown): XpEvent[] {
  const awards = new Map<string, string | null>();
  return records(value).flatMap((item) => {
    const event = item as unknown as XpEvent;
    if (typeof event.id !== "string" || typeof event.refId !== "string" || !isSuitePersonId(event.actor)
      || !XP_KINDS.includes(event.kind) || !Number.isInteger(event.xp) || Math.abs(event.xp) > 500) return [];
    const award = `${event.kind.replace("-reversal", "")}:${event.refId}`;
    let at = savedTime(event.at);
    if (event.kind.endsWith("-reversal")) {
      const awardedAt = awards.get(award);
      if (awardedAt === null) return [];
      at ??= awardedAt ?? null;
    } else if (event.kind !== "quest") awards.set(award, at);
    return at ? [{ ...event, at }] : [];
  });
}

/**
 * Reads a snapshot from the server, or saved on it or on this device. Damaged entries are left out
 * or repaired one by one, so the rest of the suite always stays.
 */
export function parseSuiteSnapshot(value: unknown): SuiteSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const snapshot = value as Partial<SuiteSnapshot>;
  if (!Number.isSafeInteger(snapshot.revision) || (snapshot.revision as number) < 0) return null;
  if (!Array.isArray(snapshot.instances) && !Array.isArray(snapshot.xpEvents)) return null;
  const petName = parsePetName(snapshot.pet?.name);
  const chores = savedChores(snapshot.chores);
  const meetups = Array.isArray(snapshot.meetups) ? snapshot.meetups.map(parseMeetup).filter(item => item !== null) : [];
  const plans = (Array.isArray(snapshot.plans) ? snapshot.plans : []).flatMap((value) => {
    const plan = parsePlan(value);
    const going = Array.isArray(value?.going) ? value.going.filter(isSuitePersonId) : [];
    return plan && going.length ? [{ ...plan, going }] : [];
  });
  return {
    revision: snapshot.revision as number,
    epochMonday: isDayKey(snapshot.epochMonday) ? snapshot.epochMonday : SUITE_EPOCH_MONDAY,
    instances: savedInstances(snapshot.instances),
    xpEvents: savedXpEvents(snapshot.xpEvents),
    ...(petName ? { pet: { name: petName } } : {}),
    ...(chores.length ? { chores } : {}),
    ...(meetups.length ? { meetups } : {}),
    ...(plans.length ? { plans } : {}),
  };
}

export function sameSuiteSnapshot(previous: SuiteSnapshot, incoming: SuiteSnapshot): boolean {
  return previous.revision === incoming.revision
    && previous.epochMonday === incoming.epochMonday
    && JSON.stringify(previous.instances) === JSON.stringify(incoming.instances)
    && JSON.stringify(previous.xpEvents) === JSON.stringify(incoming.xpEvents)
    && previous.pet?.name === incoming.pet?.name
    && JSON.stringify(previous.chores ?? []) === JSON.stringify(incoming.chores ?? [])
    && JSON.stringify(previous.meetups ?? []) === JSON.stringify(incoming.meetups ?? [])
    && JSON.stringify(previous.plans ?? []) === JSON.stringify(incoming.plans ?? []);
}

/** All three suite profiles share one workspace; `none` is rejected. */
export function suiteWorkspaceForProfile(profileId: string | null | undefined): string | null {
  return isSuitePersonId(profileId) ? SUITE_WORKSPACE : null;
}

/** Browser workspace travels only as proof of a live client; routing is fixed. */
export function suiteRoute(request: Request, live = false): { workspaceId: string } | null {
  const url = new URL(request.url);
  const source = live ? url.searchParams.get("workspace") : request.headers.get(WORKSPACE_HEADER);
  const profile = live ? url.searchParams.get("profile") : request.headers.get(SUITE_PROFILE_HEADER);
  if (!source || !WORKSPACE_ID_PATTERN.test(source)) return null;
  const workspaceId = suiteWorkspaceForProfile(profile);
  return workspaceId ? { workspaceId } : null;
}
