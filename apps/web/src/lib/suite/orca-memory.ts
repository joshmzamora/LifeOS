/** What this device has already celebrated about Tide, and when each person last visited. Display memory only. */
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { recentMomentIds, type OrcaState } from "@/lib/suite/orca";

const SEEN_KEY = "lifeos.orca.seen.v1";
const SHOWN_KEY = "lifeos.orca.shown.v1";
const MILESTONE_KEY = "lifeos.orca.milestones.v1";
const VISIT_KEY = "lifeos.orca.visit.v1";

export interface Milestones { stage: string; level: number; badges: string[] }
/** What was known then: the recent moments, and how much of the world was there. */
export interface Visit { at: string; goals: number; moments: string[] }

function read<T>(key: string): T | null {
  try { return JSON.parse(profileLocalStorage().getItem(key) ?? "null") as T | null; } catch { return null; }
}
function write(key: string, value: unknown): void {
  try { profileLocalStorage().setItem(key, JSON.stringify(value)); } catch { /* Celebrations are optional. */ }
}

export function readCelebrated(): { seen: string | null; shown: string[] | null; milestones: Milestones | null } {
  const shown = read<string[]>(SHOWN_KEY);
  return { seen: read<string>(SEEN_KEY), shown: Array.isArray(shown) ? shown : null, milestones: read<Milestones>(MILESTONE_KEY) };
}

export function rememberCelebrated(state: OrcaState, milestones: Milestones): void {
  const { seen, shown } = readCelebrated();
  const latest = state.moments[0]?.at ?? new Date(0).toISOString();
  write(MILESTONE_KEY, milestones);
  // Never move back: a late moment is older than what was already shown.
  if (!seen || latest > seen) write(SEEN_KEY, latest);
  write(SHOWN_KEY, [...new Set([...recentMomentIds(state.moments), ...shown ?? []])].slice(0, 200));
}

export function readVisit(): Visit | null {
  const visit = read<Visit>(VISIT_KEY);
  return visit && typeof visit.at === "string" && typeof visit.goals === "number" && Array.isArray(visit.moments) ? visit : null;
}
export function rememberVisit(state: OrcaState, now = new Date()): void {
  // A phone with a fast clock can have sent something from a little later.
  const at = [now.toISOString(), state.moments[0]?.at ?? ""].sort().at(-1)!;
  write(VISIT_KEY, { at, goals: state.goalsMet, moments: recentMomentIds(state.moments).slice(0, 200) } satisfies Visit);
}
