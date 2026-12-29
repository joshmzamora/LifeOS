"use client";

/** What each Home card shows. Cards read the same sources as their full screens and never keep their own copy. */
import { pressFor } from "@/lib/navigation/view-preload";
import { useTaskEditorPress } from "./task-editor-press";
import { ArrowUpRight, Check, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { openDestination, pressForDestination } from "@/components/navigation";
import { OrcaScene } from "@/components/orca-scene";
import { SimpleChores } from "@/components/simple-chores";
import { TouchClick } from "@/components/touch-click";
import { orderedDiningCategories } from "@/lib/integrations/utd/campus-presentation";
import { displayDate } from "@/lib/dates/display-date";
import { useLocalDay } from "@/lib/dates/use-local-day";
import { metaText, whenText } from "@/lib/events/event-text";
import { buildSections, titleOf } from "@/lib/events/picks";
import { useHiddenEvents } from "@/lib/events/hidden-events";
import { loadAllEvents } from "@/lib/events/use-events";
import { recommendNextGymRoutine } from "@/lib/gym/gym-intelligence";
import { allGymExercises, gymRotation, gymAfter, readGymScreen, type GymState } from "@/lib/gym/gym-model";
import { requestGymOpen } from "@/lib/gym/gym-open-request";
import { playHaptic } from "@/lib/haptics";
import { useSuite } from "@/lib/hooks/use-shared-suite";
import type { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import type { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import { dallasDate } from "@/lib/integrations/utd/campus-presentation";
import { DHW_LOCATION_ID, diningMenuCache, fetchClientViewSnapshot, isCacheableDiningMenu } from "@/lib/integrations/utd/client-view-cache";
import { preferredDiningMenuPeriodId, type UtdDiningMenuPeriod } from "@/lib/integrations/utd/dining";
import { PERSONAL_STATE_APPLIED_EVENT } from "@/lib/preferences/personal-state-events";
import { isGuest } from "@/lib/personalization/profile-access";
import { UnlockList } from "./profile-lock-notice";
import { FISH_GOAL, HOOP_GOAL, orcaState } from "@/lib/suite/orca";
import { dishKey, useFavoriteDishes } from "@/lib/hooks/use-favorite-dishes";
import { isChore } from "@/lib/todos/chore-model";
import { privateChores } from "@/lib/todos/private-chores";
import { todoDueStateAt, todoDueTime } from "@/lib/todos/simple-todo-model";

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
    let pending = false;
    const run = () => {
      window.clearTimeout(timer);
      if (pending || document.visibilityState === "hidden") return;
      pending = true;
      load().then((value) => {
        pending = false;
        if (!active) return;
        failures = 0;
        setState({ key, value, failed: false });
        timer = window.setTimeout(run, REFRESH_MS);
      }, () => {
        pending = false;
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
  const { task: taskPress } = useTaskEditorPress();
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useLocalDay();
  const open = useMemo(() => shared.tasks.filter((task) => !task.completed && !isChore(task))
    .map(task => ({ task, due: todoDueTime(task) }))
    .sort((left, right) => (left.due ?? Infinity) - (right.due ?? Infinity)
      || left.task.createdAt.localeCompare(right.task.createdAt)), [shared.tasks]);

  async function add() {
    if (saving || !title.trim()) return;
    setSaving(true);
    try {
      await shared.mutate("create", crypto.randomUUID(), { title: title.trim(), priority: "normal", schedulingType: "flexible", completed: false });
      setTitle(current => current === title ? "" : current);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That task could not be saved.");
    } finally { setSaving(false); }
  }

  return (
    <>
      <form className="home-add" onSubmit={(event) => { event.preventDefault(); void add(); }}>
        <input className="lifeos-field" value={title} maxLength={500} placeholder="Add a task" aria-label="Add a task" onChange={(event) => setTitle(event.target.value)} />
        <button type="submit" aria-label="Save task" disabled={saving || !title.trim()}><Plus size={18} aria-hidden="true" /></button>
      </form>
      {error && <p className="home-note" role="alert">{error}</p>}
      {shared.locked && !shared.tasks.length ? <UnlockList /> : open.length === 0 ? <p className="home-note">Nothing to do.</p> : (
        <ul className="home-rows">
          {open.slice(0, 8).map(({ task, due }) => {
            return (
              <li key={task.id} data-due-state={todoDueStateAt(due)}>
                <button type="button" className="home-check" aria-label={`Complete ${task.title}`}
                  onClick={() => { setError(null); playHaptic("success"); void shared.mutate("update", task.id, { completed: true })
                    .catch(() => setError("Couldn’t complete that task. Try again.")); }}><Check size={13} strokeWidth={3} aria-hidden="true" /><TouchClick /></button>
                <button type="button" className="home-row-main" {...taskPress} onClick={() => onOpenTask(task.id)}>
                  <strong>{task.title}</strong>{due !== null && <small className="todo-task-due">{displayDate(new Date(due))}</small>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {open.length > 8 && <button type="button" className="home-more" {...pressForDestination("todo")} onClick={() => openDestination("todo")}>{open.length - 8} more</button>}
    </>
  );
}

export function ChoresCard({ store }: { store: ReturnType<typeof useLifeOSStore> }) {
  if (isGuest()) return <p className="home-note">This list belongs to a suite.</p>;
  return <SimpleChores show="mine" {...privateChores(store)} />;
}

export function GymCard() {
  const [state, setState] = useState<GymState>(readGymScreen);
  useEffect(() => {
    const read = (event?: Event | number) => setState(gymAfter(event));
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
        <button type="button" className="lifeos-action button-primary" {...pressFor.workout} onClick={() => start()}>Continue</button>
      </>
    );
  }
  if (!next) {
    return (
      <>
        <p className="home-note">No workouts yet.</p>
        <button type="button" className="lifeos-action" {...pressForDestination("gym")} onClick={() => openDestination("gym")}>Open Gym</button>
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
      <button type="button" className="lifeos-action button-primary" aria-label={`Start ${next.name}`} {...pressFor.workout} onClick={() => start(next.id)}>Start</button>
    </>
  );
}

export function EventsCard() {
  const { value, failed } = useLive(loadAllEvents);
  const hidden = useHiddenEvents();
  const { now } = useSuite();
  if (!value) return <p className="home-note" role="status">{failed ? "Events couldn’t load. Pod will try again by itself." : "Loading events…"}</p>;
  const { top, today, weekend, later } = buildSections(value, { now: now.getTime(), hidden });
  const events = [...(top ? [top] : []), ...today, ...weekend, ...later.flatMap(({ events: list }) => list)].slice(0, 6);
  if (!events.length) return <p className="home-note">Nothing coming up.</p>;
  return (
    <ul className="home-rows">
      {events.map((event) => (
        <li key={event.externalId}>
          <a className="home-row-main" href={event.url} target="_blank" rel="noreferrer">
            <strong>{titleOf(event)}</strong><small>{whenText(event, now.getTime())}{metaText(event) && ` · ${metaText(event)}`}</small>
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
  const favorites = useFavoriteDishes();
  const { now } = useSuite();
  const { value, failed } = useLive(loadMenu, dallasDate());
  if (!value) return <p className="home-note" role="status">{failed ? "The menu couldn’t load. Pod will try again by itself." : "Loading the menu…"}</p>;
  const periodId = preferredDiningMenuPeriodId(value, dallasDate(), now);
  const period = value.find((item) => item.id === periodId);
  if (!period) return <p className="home-note">No menu is posted for today.</p>;
  const categories = orderedDiningCategories(period.categories);
  const liked = new Map<string, string>();
  if (favorites.size) {
    for (const category of categories) {
      for (const item of category.items) {
        const key = dishKey(item.name);
        if (favorites.has(key) && !liked.has(key)) liked.set(key, item.name);
      }
    }
  }
  return (
    <>
      <p className="home-lead">{period.name}</p>
      {liked.size > 0 && <p className="dhw-loved" aria-label="Favorites on the menu">
        ♥ {[...liked.values()].slice(0, 3).join(", ")}{liked.size > 3 && ` and ${liked.size - 3} more`}
      </p>}
      <div className="home-menu">
        {categories.slice(0, 4).map((category) => (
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
    <button type="button" className="home-tide" aria-label={`Open ${state.name}`} {...pressForDestination("tide")} onClick={() => openDestination("tide")}>
      <OrcaScene act={null} scale={state.stage.scale} />
      <span><strong>{state.name}</strong><small>{state.fish} of {FISH_GOAL} chores · {state.hoops} of {HOOP_GOAL} workouts this week</small></span>
    </button>
  );
}
