/**
 * Counts opened screens and a few uses on this device and sends them to Pod now and then.
 *
 * Counts wait in `pod.stats.v1.<person>`, one record per person and device. Before sending, the
 * waiting days are set aside as a batch with an id, saved first and sent unchanged until the Worker
 * has answered, so a retry can't count twice and a lost answer can't lose any. Nothing is counted
 * before the person has seen the note (pod-stats-notice.tsx). Failures are silent: Pod must never
 * be slower or show an error because of this.
 */
import { isSuitePersonId, type SuitePersonId } from "../suite/suite-model";
import { SUITE_PROFILE_HEADER } from "../storage/shared-suite";
import { PERSONAL_PROFILE_STORAGE_KEY } from "../personalization/personal-profile";
import { profileLocalStorage } from "../storage/profile-storage";
import { getWorkspaceId, WORKSPACE_HEADER } from "../storage/workspace";
import { toDateInputValue } from "../dates/calendar";
import { BATCH_DAYS, KEPT_DAYS, MOST_PER_DAY, STATS_API, addDays, type PodStats, type StatDays, type StatName, type StatScreen, type StatUse, type StatsChange, type StatsPerson } from "./pod-stats";
import { SETTLE_MS, isVisit, type LastSeen } from "./visits";

interface Saved {
  /** This person has seen the note. */
  told?: true;
  /** The Worker said they haven't, so the note can be there from the start next time. */
  tell?: true;
  counting?: boolean;
  round?: number;
  /** A choice the Worker doesn't know yet. */
  choice?: "told" | "on" | "off";
  days?: StatDays;
  batch?: { id: string; round: number; days: StatDays };
  last?: LastSeen;
}

const KEY = "pod.stats.v1.";
const SEND_EVERY_MS = 15 * 60_000;
const FIRST_SEND_MS = 6_000;
/** Moving a slider or petting twice is one use. These count once per visit. */
const ONCE_A_VISIT: ReadonlySet<StatUse> = new Set(["look", "tide-pet", "extras"]);
const CHANGED = "pod-stats:changed";

/** Whom to count here: only the three, and only in the real app, not on the website, its demo or /lab. */
export function countedPerson(): SuitePersonId | null {
  try {
    if (window.location.pathname !== "/" || window.top !== window) return null;
    // An unknown older choice opens Josh's data, but it isn't known to be Josh.
    const choice = window.localStorage.getItem(PERSONAL_PROFILE_STORAGE_KEY);
    if (choice !== null && !isSuitePersonId(choice.trim().toLowerCase())) return null;
    // Fixed until a reload, like everything else saved for a profile.
    const id = profileLocalStorage().getItem(PERSONAL_PROFILE_STORAGE_KEY);
    return isSuitePersonId(id) ? id : null;
  } catch { return null; }
}

function read(person: SuitePersonId): Saved {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(KEY + person) ?? "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch { return {}; }
}
/** Reads again right before writing, so another tab's counts stay. False when the device can't save. */
function change(person: SuitePersonId, edit: (saved: Saved) => void): boolean {
  const saved = read(person);
  edit(saved);
  try { window.localStorage.setItem(KEY + person, JSON.stringify(saved)); } catch { return false; }
  window.dispatchEvent(new Event(CHANGED));
  return true;
}
const forget = (saved: Saved) => { delete saved.days; delete saved.batch; };

function add(person: SuitePersonId, name: StatName): void {
  change(person, (saved) => {
    const today = toDateInputValue(new Date());
    const oldest = addDays(today, -KEPT_DAYS);
    const days = Object.fromEntries(Object.entries(saved.days ?? {}).filter(([day]) => day >= oldest));
    const counts = days[today] ?? {};
    saved.days = { ...days, [today]: { ...counts, [name]: Math.min(MOST_PER_DAY, (counts[name] ?? 0) + 1) } };
  });
}

/* ---------- Counting ---------- */

let shown: StatScreen | null = null;
/** The person went to the screen that is shown, and it hasn't been looked at since. */
let chosen = false;
let settling: ReturnType<typeof setTimeout> | undefined;
const usedThisVisit = new Set<StatUse>();

function look(): void {
  const person = countedPerson();
  if (!person || !shown || document.visibilityState === "hidden") return;
  // A finger is still swiping back; this may only be the screen behind.
  if (document.documentElement.dataset.lifeosMove === "swipe") { settle(); return; }
  const saved = read(person);
  if (!saved.told || !saved.counting) return;
  const screen = shown;
  const now = Date.now();
  if (isVisit(saved.last, screen, now, chosen)) {
    usedThisVisit.clear();
    add(person, screen);
  }
  chosen = false;
  change(person, (next) => { next.last = { screen, at: now }; });
}
function settle(): void {
  clearTimeout(settling);
  settling = setTimeout(look, SETTLE_MS);
}

/** The app shell says which screen is open; visits.ts decides whether that is a visit. */
export function showScreen(screen: StatScreen): void {
  if (screen === shown) return;
  chosen = shown !== null;
  shown = screen;
  settle();
}

/** Counts one use of a feature. Safe to call anywhere: it does nothing unless this person is counted. */
export function countUse(use: StatUse): void {
  const person = countedPerson();
  if (!person) return;
  const { told, counting } = read(person);
  if (!told || !counting) return;
  if (ONCE_A_VISIT.has(use)) {
    if (usedThisVisit.has(use)) return;
    usedThisVisit.add(use);
  }
  add(person, use);
}

/* ---------- Sending ---------- */

async function ask(person: SuitePersonId, sent?: StatsChange, leaving = false): Promise<Response> {
  return fetch(STATS_API, {
    method: sent ? "POST" : "GET",
    cache: "no-store",
    // Lets the last one finish after the phone has put Pod away.
    keepalive: leaving,
    signal: AbortSignal.timeout(8_000),
    headers: { "content-type": "application/json", [WORKSPACE_HEADER]: getWorkspaceId(), [SUITE_PROFILE_HEADER]: person },
    ...(sent ? { body: JSON.stringify(sent) } : {}),
  });
}

/** Takes on what the Worker knows, such as a choice made on this person's other phone. */
function adopt(saved: Saved, you: StatsPerson | undefined): void {
  if (!you) return;
  delete saved.tell;
  if (saved.choice === "on" || saved.choice === "off") return;
  if (!you.counting || (saved.round !== undefined && saved.round !== you.round)) forget(saved);
  saved.told = true;
  saved.counting = you.counting;
  saved.round = you.round;
}

let sending: Promise<boolean> | null = null;
/** True when nothing is left to send. */
export function sendCounts(leaving = false): Promise<boolean> {
  return sending ??= sendAll(leaving).catch(() => false).finally(() => { sending = null; });
}

async function sendAll(leaving: boolean): Promise<boolean> {
  const person = countedPerson();
  if (!person) return true;
  // Each turn sends one thing, so this ends; what is left waits for the next time.
  for (let turn = 0; turn < 12; turn += 1) {
    const saved = read(person);
    if (!saved.told) return true;
    let sent: StatsChange;
    if (saved.choice) sent = { kind: saved.choice };
    else if (saved.batch) sent = { kind: "count", ...saved.batch };
    else {
      const days = Object.keys(saved.days ?? {}).sort().slice(0, BATCH_DAYS);
      if (!days.length) return true;
      const id = crypto.randomUUID();
      // Unsaved, it could be sent twice under two ids.
      const kept = change(person, (next) => {
        next.batch = { id, round: next.round ?? 0, days: {} };
        for (const day of days) if (next.days?.[day]) { next.batch.days[day] = next.days[day]; delete next.days[day]; }
      });
      if (!kept) return false;
      continue;
    }
    const response = await ask(person, sent, leaving);
    // Refused for good: sending the same again can't help. Anything else, such as an older Worker, may pass.
    const refused = sent.kind === "count" && (response.status === 400 || response.status === 413);
    if (!response.ok && !refused) return false;
    const answer = response.ok ? await response.json() as { you?: StatsPerson } : {};
    const done = change(person, (next) => {
      if (sent.kind === "count") { if (next.batch?.id === sent.id) delete next.batch; }
      else if (next.choice === sent.kind) delete next.choice;
      adopt(next, answer.you);
    });
    if (!done) return false;
  }
  return false;
}

/* ---------- The note, the switch and the page ---------- */

export interface CountingState { person: SuitePersonId | null; told: boolean; tell: boolean; counting: boolean }
export function countingState(): CountingState {
  const person = countedPerson();
  const { told = false, tell = false, counting = false } = person ? read(person) : {};
  return { person, told, tell: tell && !told, counting: told && counting };
}
export function onCountingChange(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => { if (event.key === null || event.key.startsWith(KEY)) listener(); };
  window.addEventListener(CHANGED, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** The person has seen the note. The screen it was on isn't counted; the next one is. */
export function noteSeen(): void {
  const person = countedPerson();
  if (!person || read(person).told) return;
  const screen = shown;
  change(person, (saved) => {
    delete saved.tell;
    saved.told = true;
    saved.counting = true;
    saved.choice = "told";
    if (screen) saved.last = { screen, at: Date.now() };
  });
  chosen = false;
  void sendCounts();
}

/** Off takes effect here at once, and drops what was waiting to be sent. */
export function setCounting(on: boolean): boolean {
  const person = countedPerson();
  if (!person) return false;
  const screen = shown;
  const kept = change(person, (saved) => {
    saved.told = true;
    saved.counting = on;
    saved.choice = on ? "on" : "off";
    forget(saved);
    if (screen) saved.last = { screen, at: Date.now() };
  });
  void sendCounts();
  return kept;
}

async function answerOf(response: Response): Promise<unknown> {
  if (!response.ok) throw new Error(`Stats failed (${response.status}).`);
  return response.json();
}

/** Everyone's counts. Sends this device's first, so they are in it. */
export async function loadStats(): Promise<PodStats> {
  const person = countedPerson();
  if (!person) throw new Error("No stats for this profile.");
  await sendCounts();
  const stats = await answerOf(await ask(person)) as PodStats;
  change(person, (saved) => adopt(saved, stats.people[person]));
  return stats;
}

/** Deletes this person's counts everywhere. Counts waiting on their other phones are dropped when they arrive. */
export async function deleteCounts(): Promise<void> {
  const person = countedPerson();
  if (!person) return;
  await sendCounts();
  const { you } = await answerOf(await ask(person, { kind: "delete" })) as { you?: StatsPerson };
  change(person, (saved) => { forget(saved); adopt(saved, you); });
}

/** Asks the Worker whether this person has seen the note on another device. An older Worker can't say, so then nothing happens. */
async function learn(): Promise<void> {
  const person = countedPerson();
  if (!person || read(person).told) return;
  const stats = await answerOf(await ask(person)) as PodStats;
  change(person, (saved) => {
    if (saved.told) return;
    if (stats.people[person]) adopt(saved, stats.people[person]);
    else saved.tell = true;
  });
}

/** Runs while the app is open. */
export function startCounting(): () => void {
  if (!countedPerson()) return () => undefined;
  const catchUp = () => {
    if (document.visibilityState === "hidden") return;
    void learn().catch(() => undefined);
    void sendCounts();
  };
  const leave = () => {
    clearTimeout(settling);
    const person = countedPerson();
    if (person && read(person).last) change(person, (saved) => { if (saved.last) saved.last.at = Date.now(); });
    void sendCounts(true);
  };
  const onVisibility = () => {
    if (document.visibilityState === "hidden") { leave(); return; }
    settle();
    if (!countingState().told) void learn().catch(() => undefined);
  };
  // Listen in the shell so Dining needn't load the stats and workspace modules.
  const onDishes = (event: Event) => {
    if (event instanceof CustomEvent && event.detail?.added === true) countUse("dish-heart");
  };
  window.addEventListener("pod-dishes", onDishes);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", leave);
  const first = setTimeout(catchUp, FIRST_SEND_MS);
  const often = setInterval(catchUp, SEND_EVERY_MS);
  return () => {
    clearTimeout(settling);
    clearTimeout(first);
    clearInterval(often);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pod-dishes", onDishes);
    window.removeEventListener("pagehide", leave);
  };
}
