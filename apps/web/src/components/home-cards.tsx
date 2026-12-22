"use client";

/** What each Home card shows. Cards read the same sources as their full screens and never keep their own copy. */
import { ArrowUpRight, Check, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { OPEN_TIDE_EVENT, openDestination } from "@/components/navigation";
import { OrcaScene } from "@/components/orca-scene";
import { SimpleChores } from "@/components/simple-chores";
import { orderedDiningCategories } from "@/components/utd-dining-panel";
import { displayDate } from "@/lib/dates/display-date";
import { useLocalDay } from "@/lib/dates/use-local-day";
import { recommendNextGymRoutine } from "@/lib/gym/gym-intelligence";
import { allGymExercises, gymRotation, loadGymState, type GymState } from "@/lib/gym/gym-model";
import { requestGymOpen } from "@/lib/gym/gym-open-request";
import { playHaptic } from "@/lib/haptics";
import { useSuite } from "@/lib/hooks/use-shared-suite";
import type { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import { dallasDate } from "@/lib/integrations/utd/campus-presentation";
import { DHW_LOCATION_ID, UPCOMING_FULL_CACHE, diningMenuCache, fetchClientViewSnapshot, isCacheableDiningMenu, isCompleteUpcomingFeed, isUsableUpcomingFeed, readClientViewSnapshot, type UpcomingFeed } from "@/lib/integrations/utd/client-view-cache";
import { preferredDiningMenuPeriodId, type UtdDiningMenuPeriod } from "@/lib/integrations/utd/dining";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { isOngoingUpcomingEvent, mergeDiscoveryEvents, upcomingEventDay, upcomingEventTime } from "@/lib/planning/upcoming-calendar-presentation";
import { PERSONAL_STATE_APPLIED_EVENT } from "@/lib/preferences/personal-state-events";
import { FISH_GOAL, HOOP_GOAL, orcaState } from "@/lib/suite/orca";
import { isChore } from "@/lib/todos/chore-model";
import { todoDueState, todoDueTime } from "@/lib/todos/simple-todo-model";

const REFRESH_MS = 5 * 60_000;
/** Wait longer after each failure in a row: a source that refuses us shouldn't be asked every minute. */
const RETRY_MS = [60_000, 5 * 60_000, 15 * 60_000];

/** Load now, when the window comes back, and every five minutes while it is in view; sooner after a failure. */
function useLive<T>(load: () => Promise<T>, key = ""): { value: T | null; failed: boolean } {
  const [state, setState] = useState<{ key: string; value: T | null; failed: boolean }>({ key, value: null, failed: false });
  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    let failures = 0;
    const run = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === "hidden") return;
      load().then((value) => {
        if (!active) return;
        failures = 0;
        setState({ key, value, failed: false });
        timer = window.setTimeout(run, REFRESH_MS);
      }, () => {
        if (!active) return;
        setState((current) => ({ key, value: current.key === key ? current.value : null, failed: true }));
        timer = window.setTimeout(run, RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]);
      });
    };
    run();
    document.addEventListener("visibilitychange", run);
    return () => { active = false; window.clearTimeout(timer); document.removeEventListener("visibilitychange", run); };
  }, [key, load]);
  // An answer for another day is never shown.
  return state.key === key ? state : { value: null, failed: false };
}

interface TodoCardProps {
  shared: ReturnType<typeof useSharedTodos>;
  onOpenTask(id: string): void;
}

export function TodoCard({ shared, onOpenTask }: TodoCardProps) {
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  useLocalDay();
  const open = useMemo(() => shared.tasks.filter((task) => !task.completed && !isChore(task))
    .sort((left, right) => (todoDueTime(left) ?? Number.MAX_SAFE_INTEGER) - (todoDueTime(right) ?? Number.MAX_SAFE_INTEGER)
      || left.createdAt.localeCompare(right.createdAt)), [shared.tasks]);

  async function add() {
    if (!title.trim()) return;
    try {
      await shared.mutate("create", crypto.randomUUID(), { title: title.trim(), priority: "normal", schedulingType: "flexible", completed: false });
      setTitle("");
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That task could not be saved.");
    }
  }

  return (
    <>
      <form className="home-add" onSubmit={(event) => { event.preventDefault(); void add(); }}>
        <input className="lifeos-field" value={title} maxLength={500} placeholder="Add a task" aria-label="Add a task" onChange={(event) => setTitle(event.target.value)} />
        <button type="submit" aria-label="Save task" disabled={!title.trim()}><Plus size={18} aria-hidden="true" /></button>
      </form>
      {error && <p className="home-note" role="alert">{error}</p>}
      {open.length === 0 ? <p className="home-note">Nothing to do.</p> : (
        <ul className="home-rows">
          {open.slice(0, 8).map((task) => {
            const due = todoDueTime(task);
            return (
              <li key={task.id} data-due-state={todoDueState(task)}>
                <button type="button" className="home-check" aria-label={`Complete ${task.title}`}
                  onClick={() => { playHaptic("success"); void shared.mutate("update", task.id, { completed: true }); }}><Check size={13} strokeWidth={3} aria-hidden="true" /></button>
                <button type="button" className="home-row-main" onClick={() => onOpenTask(task.id)}>
                  <strong>{task.title}</strong>{due !== null && <small className="todo-task-due">{displayDate(new Date(due))}</small>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {open.length > 8 && <button type="button" className="home-more" onClick={() => openDestination("todo")}>{open.length - 8} more</button>}
    </>
  );
}

const nothing = async () => undefined;
export function ChoresCard() {
  return <SimpleChores show="mine" privateTasks={[]} onTogglePrivate={nothing} onDeletePrivate={nothing} />;
}

export function GymCard() {
  const [state, setState] = useState<GymState>(loadGymState);
  useEffect(() => {
    const read = () => setState(loadGymState());
    // Returning to Home reconnects this effect, so a workout finished meanwhile shows.
    const frame = requestAnimationFrame(read);
    window.addEventListener("lifeos:gym-updated", read);
    window.addEventListener(PERSONAL_STATE_APPLIED_EVENT, read);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("lifeos:gym-updated", read);
      window.removeEventListener(PERSONAL_STATE_APPLIED_EVENT, read);
    };
  }, []);
  const library = useMemo(() => allGymExercises(state), [state]);
  const rotation = gymRotation(state);
  const suggested = recommendNextGymRoutine(state)?.routineId;
  const next = rotation.find((routine) => routine.id === suggested) ?? rotation[0];
  const start = (routineId?: string) => {
    openDestination("gym");
    requestGymOpen(routineId ?? {});
  };

  if (state.activeWorkout) {
    const sets = state.activeWorkout.exercises.flatMap((exercise) => exercise.sets);
    return (
      <>
        <p className="home-lead">{state.activeWorkout.name}</p>
        <p className="home-note">{sets.filter((set) => set.completed).length} of {sets.length} sets done</p>
        <button type="button" className="lifeos-action button-primary" onClick={() => start()}>Continue</button>
      </>
    );
  }
  if (!next) {
    return (
      <>
        <p className="home-note">No workouts yet.</p>
        <button type="button" className="lifeos-action" onClick={() => openDestination("gym")}>Open Gym</button>
      </>
    );
  }
  return (
    <>
      <p className="home-lead">{next.name}</p>
      <ul className="home-lines">
        {next.exerciseIds.slice(0, 6).map((id, index) => {
          const target = next.targets?.[id];
          return (
            <li key={`${id}-${index}`}>
              <span>{library.find((exercise) => exercise.id === id)?.name ?? "Exercise"}</span>
              {target && <small>{target.sets} × {target.minReps}{target.maxReps !== target.minReps && `–${target.maxReps}`}</small>}
            </li>
          );
        })}
        {next.exerciseIds.length > 6 && <li><small>{next.exerciseIds.length - 6} more</small></li>}
      </ul>
      <button type="button" className="lifeos-action button-primary" aria-label={`Start ${next.name}`} onClick={() => start(next.id)}>Start</button>
    </>
  );
}

export async function loadEvents(): Promise<UtdEventCandidate[]> {
  const feed = await fetchClientViewSnapshot<UpcomingFeed>(UPCOMING_FULL_CACHE.key, UPCOMING_FULL_CACHE.url,
    { ...UPCOMING_FULL_CACHE, maxAgeMs: REFRESH_MS, shouldCache: isCompleteUpcomingFeed });
  if (!isUsableUpcomingFeed(feed)) throw new Error("Events are unavailable");
  // Part of the campus calendar is missing: the last full list is the better answer.
  const saved = feed.incomplete ? readClientViewSnapshot<UpcomingFeed>(UPCOMING_FULL_CACHE.key, UPCOMING_FULL_CACHE.maxAgeMs) : null;
  return mergeDiscoveryEvents(isUsableUpcomingFeed(saved) ? saved.events : feed.events, []);
}

/** Today's exhibitions run all day; list them after what starts at a certain time today. */
function eventOrder(event: UtdEventCandidate, now: Date): number {
  const start = Date.parse(event.start);
  if (!event.allDay) return start;
  return new Date(Math.max(start, now.getTime())).setHours(23, 59, 0, 0);
}

export function EventsCard() {
  const { value, failed } = useLive(loadEvents);
  const { now } = useSuite();
  if (!value) return <p className="home-note" role="status">{failed ? "Events couldn’t load. LifeOS will try again by itself." : "Loading events…"}</p>;
  const events = value.filter((event) => !isOngoingUpcomingEvent(event) && Date.parse(event.end) > now.getTime())
    .sort((left, right) => eventOrder(left, now) - eventOrder(right, now)).slice(0, 6);
  if (!events.length) return <p className="home-note">No upcoming events.</p>;
  return (
    <ul className="home-rows">
      {events.map((event) => (
        <li key={event.externalId}>
          <a className="home-row-main" href={event.url} target="_blank" rel="noreferrer">
            <strong>{event.title}</strong><small>{upcomingEventDay(event)} · {upcomingEventTime(event)}</small>
          </a>
          <ArrowUpRight size={15} aria-hidden="true" />
        </li>
      ))}
    </ul>
  );
}

async function loadMenu(): Promise<UtdDiningMenuPeriod[]> {
  const date = dallasDate();
  const menu = diningMenuCache(DHW_LOCATION_ID, date);
  const body = await fetchClientViewSnapshot<{ periods: UtdDiningMenuPeriod[]; unavailable?: boolean }>(menu.key, menu.url,
    { ...menu, shouldCache: (value) => isCacheableDiningMenu(value, date) });
  if (body.unavailable || !Array.isArray(body.periods)) throw new Error("The menu is unavailable");
  return body.periods;
}

export function DiningCard() {
  const { now } = useSuite();
  const { value, failed } = useLive(loadMenu, dallasDate());
  if (!value) return <p className="home-note" role="status">{failed ? "The menu couldn’t load. LifeOS will try again by itself." : "Loading the menu…"}</p>;
  const periodId = preferredDiningMenuPeriodId(value, dallasDate(), now);
  const period = value.find((item) => item.id === periodId);
  if (!period) return <p className="home-note">No menu is posted for today.</p>;
  return (
    <>
      <p className="home-lead">{period.name}</p>
      <div className="home-menu">
        {orderedDiningCategories(period.categories).slice(0, 4).map((category) => (
          <section key={category.id}>
            <h3>{category.name}</h3>
            <p>{category.items.slice(0, 5).map((item) => item.name).join(", ")}{category.items.length > 5 && ` and ${category.items.length - 5} more`}</p>
          </section>
        ))}
      </div>
    </>
  );
}

export function TideCard() {
  const { snapshot, now } = useSuite();
  const state = useMemo(() => orcaState(snapshot, now), [snapshot, now]);
  return (
    <button type="button" className="home-tide" aria-label={`Open ${state.name}`} onClick={() => window.dispatchEvent(new Event(OPEN_TIDE_EVENT))}>
      <OrcaScene act={null} scale={state.stage.scale} />
      <span><strong>{state.name}</strong><small>{state.fish} of {FISH_GOAL} chores · {state.hoops} of {HOOP_GOAL} workouts this week</small></span>
    </button>
  );
}
