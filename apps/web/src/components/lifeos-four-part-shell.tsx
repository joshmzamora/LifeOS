"use client";

import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Dumbbell,
  ExternalLink,
  ListChecks,
  MapPin,
  RefreshCw,
  Search,
  UtensilsCrossed,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ComponentType } from "react";
import { recommendNextGymRoutine } from "@/lib/gym/gym-intelligence";
import { allGymExercises, loadGymState, type GymState } from "@/lib/gym/gym-model";
import type { UtdFacilityStatus } from "@/lib/integrations/utd/campus-status";
import type { UtdDiningDayId, UtdDiningDaySchedule, UtdDiningLocation, UtdDiningMenuPeriod, UtdDiningScheduleItem } from "@/lib/integrations/utd/dining";
import { GymSurfaceWithoutLocationAutoFind } from "@/components/gym-surface-without-location-auto-find";
import { TrackerDashboardV2 } from "@/components/tracker-dashboard-v2";

export type LifeOSPart = "tracker" | "gym" | "hours" | "dining";

interface LifeOSFourPartShellProps {
  embedded?: boolean;
  showTracker?: boolean;
  section?: "gym" | "utd";
  onScheduleWorkout?(name: string, durationMinutes: number): Promise<void>;
}

interface CampusStatusResponse {
  recreation: UtdFacilityStatus[];
  library: UtdFacilityStatus | null;
  fetchedAt: string;
  sources: {
    recreation?: { available?: boolean; sourceUrl?: string };
    library?: { available?: boolean; sourceUrl?: string };
  };
}

interface DiningResponse {
  openNow: UtdDiningLocation[];
  locations: UtdDiningLocation[];
  schedule: UtdDiningDaySchedule[];
  scheduleSource?: "live" | "official-snapshot";
  scheduleCheckedAt?: string;
  unavailable: boolean;
  message: string | null;
  fetchedAt: string;
  sourceUrl: string;
}

interface MenuResponse {
  periods: UtdDiningMenuPeriod[];
  unavailable: boolean;
  message?: string;
  date?: string;
  fetchedAt?: string;
  sourceUrl: string;
}

const PARTS: Array<{
  id: LifeOSPart;
  label: string;
  eyebrow: string;
  description: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number; "aria-hidden"?: boolean }>;
}> = [
  { id: "tracker", label: "Tracker", eyebrow: "Daily rhythm", description: "Habits, health, and life upkeep", icon: ListChecks },
  { id: "gym", label: "RCW Gym", eyebrow: "Rec Center West", description: "Hours and workout access", icon: Dumbbell },
  { id: "hours", label: "UTD Hours", eyebrow: "Open now", description: "Facility and dining hours", icon: Clock3 },
  { id: "dining", label: "DHW Menu", eyebrow: "Dining Hall West", description: "Menu by meal and station", icon: UtensilsCrossed },
];

const CAMPUS_PARTS = PARTS.filter((part) => part.id !== "tracker");
const GYM_PARTS = PARTS.filter((part) => part.id === "gym");
const UTD_PARTS = PARTS.filter((part) => part.id === "hours" || part.id === "dining");

const SPLIT_META: Record<string, { day: string; focus: string }> = {
  "upper-a": { day: "Day 1", focus: "Chest · back · shoulders" },
  "lower-a": { day: "Day 2", focus: "Squat · hamstrings · core" },
  "upper-b": { day: "Day 3", focus: "Back · chest · arms" },
  "lower-b": { day: "Day 4", focus: "Hinge · quads · glutes" },
};

const DINING_FILTERS = [
  { id: "vegetarian", label: "Vegetarian", terms: ["vegetarian"] },
  { id: "vegan", label: "Vegan", terms: ["vegan"] },
  { id: "gluten", label: "Gluten-friendly", terms: ["gluten"] },
] as const;

const UREC_URL = "https://urec.utdallas.edu/";
const RCW_FACILITIES_URL = "https://urec.utdallas.edu/urec-facilities/";
const UTD_DINING_URL = "https://services.utdallas.edu/dining/";
const DHW_MENU_URL = "https://dineoncampus.com/utdallasdining/whats-on-the-menu";
const DHW_LOCATION_ID = "5871478b3191a200db4e6a2b";
const TRACKER_STORAGE_KEY = "lifeos.trackers.v1";
const OPEN_GYM_EVENT = "lifeos:open-gym";
const GYM_UPDATED_EVENT = "lifeos:gym-updated";
const GYM_COMPLETED_EVENT = "lifeos:gym-workout-completed";

function statusText(status: UtdFacilityStatus | null | undefined): string {
  if (!status || status.open === null) return "Status unavailable";
  if (status.open) return status.closesAt ? `Open · closes ${status.closesAt}` : "Open now";
  return status.opensAt ? `Closed · opens ${status.opensAt}` : "Closed now";
}

function dallasDate(offset = 0): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const date = new Date(`${values.year}-${values.month}-${values.day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function shiftDate(value: string, offset: number): string {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function dateLabel(value: string): string {
  const today = dallasDate();
  const tomorrow = dallasDate(1);
  if (value === today) return "Today";
  if (value === tomorrow) return "Tomorrow";
  return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })
    .format(new Date(`${value}T12:00:00Z`));
}

function dallasWeekday(): UtdDiningDayId {
  return new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "America/Chicago" })
    .format(new Date())
    .toLowerCase() as UtdDiningDayId;
}

function comparableDiningName(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|utd|university|of|texas|at|dallas)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function liveLocationFor(item: UtdDiningScheduleItem, locations: UtdDiningLocation[]): UtdDiningLocation | undefined {
  const venue = comparableDiningName(item.venue);
  const candidates = locations.filter((location) => comparableDiningName(location.venue) === venue);
  if (candidates.length < 2) return candidates[0];
  const area = comparableDiningName(item.area.replace(/\([^)]*\)/g, " "));
  return candidates.find((location) => comparableDiningName(location.area).includes(area) || area.includes(comparableDiningName(location.area)));
}

function markGymTrackerComplete(): void {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(TRACKER_STORAGE_KEY) ?? "null") as { trackers?: Array<{ id: string; logs?: Record<string, number> }> } | null;
    const today = dallasDate();
    const trackers = parsed?.trackers ?? [{ id: "gym", name: "Gym", category: "Health", type: "done", logs: {} }];
    const hasGym = trackers.some((tracker) => tracker.id === "gym");
    const nextTrackers = trackers.map((tracker) => tracker.id === "gym"
      ? { ...tracker, logs: { ...(tracker.logs ?? {}), [today]: 1 } }
      : tracker);
    if (!hasGym) nextTrackers.push({ id: "gym", name: "Gym", category: "Health", type: "done", logs: { [today]: 1 } });
    window.localStorage.setItem(TRACKER_STORAGE_KEY, JSON.stringify({ trackers: nextTrackers }));
    window.dispatchEvent(new Event("lifeos:tracker-updated"));
  } catch {
    // Completing a session should still work if browser storage is temporarily unavailable.
  }
}

export function LifeOSFourPartShell({ embedded = false, showTracker = true, section, onScheduleWorkout }: LifeOSFourPartShellProps = {}) {
  const availableParts = section === "gym"
    ? GYM_PARTS
    : section === "utd"
      ? UTD_PARTS
      : showTracker
        ? PARTS
        : CAMPUS_PARTS;
  const [activePart, setActivePart] = useState<LifeOSPart>(() => section === "gym"
    ? "gym"
    : section === "utd"
      ? "hours"
      : showTracker
        ? "tracker"
        : "gym");
  const [campus, setCampus] = useState<CampusStatusResponse | null>(null);
  const [dining, setDining] = useState<DiningResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadCampus = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const [campusResponse, diningResponse] = await Promise.all([
        fetch("/api/integrations/utd/campus-status", { cache: "no-store" }),
        fetch("/api/integrations/utd/dining", { cache: "no-store" }),
      ]);
      if (!campusResponse.ok || !diningResponse.ok) throw new Error("Live UTD status could not be loaded.");
      const [campusBody, diningBody] = await Promise.all([
        campusResponse.json() as Promise<CampusStatusResponse>,
        diningResponse.json() as Promise<DiningResponse>,
      ]);
      setCampus(campusBody);
      setDining(diningBody);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Live UTD status could not be loaded.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const hash = window.location.hash.slice(1) as LifeOSPart;
    const hashTimer = availableParts.some((part) => part.id === hash)
      ? window.setTimeout(() => setActivePart(hash), 0)
      : undefined;
    const loadTimer = window.setTimeout(() => void loadCampus(), 0);
    return () => {
      if (hashTimer !== undefined) window.clearTimeout(hashTimer);
      window.clearTimeout(loadTimer);
    };
  }, [availableParts, loadCampus]);

  useEffect(() => {
    const refresh = () => void loadCampus(true);
    const timer = window.setInterval(refresh, 5 * 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [loadCampus]);

  useEffect(() => {
    window.addEventListener(GYM_COMPLETED_EVENT, markGymTrackerComplete);
    return () => window.removeEventListener(GYM_COMPLETED_EVENT, markGymTrackerComplete);
  }, []);

  const choosePart = (part: LifeOSPart) => {
    if (!availableParts.some((item) => item.id === part)) return;
    setActivePart(part);
    window.history.replaceState(null, "", `#${part}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const active = availableParts.find((part) => part.id === activePart) ?? availableParts[0];
  const rcw = campus?.recreation.find((facility) => /rec\s*center\s*west/i.test(facility.name));
  const diningHallWest = dining
    ? dining.locations.find((location) => /dining\s*hall\s*west/i.test(location.venue)) ?? {
      id: DHW_LOCATION_ID,
      area: "Dining Hall West",
      venue: "Dining Hall West",
      hours: "Status unavailable",
      closingSoon: false,
      boost: false,
      deliveryRobot: false,
      sourceIds: ["dine-on-campus"],
      menuUrl: DHW_MENU_URL,
    } satisfies UtdDiningLocation
    : undefined;

  return (
    <div className="four-part-shell" data-active-view={activePart} data-embedded={embedded || undefined}>
      {!embedded && <aside className="four-part-sidebar">
        <button className="four-part-brand" type="button" onClick={() => choosePart("tracker")} aria-label="Open LifeOS Tracker">
          <span>L</span>
          <div><strong>LifeOS</strong><small>UT Dallas edition</small></div>
        </button>
        <nav className="four-part-nav" aria-label="LifeOS main sections">
          {availableParts.map((part, index) => {
            const Icon = part.icon;
            return (
              <button type="button" key={part.id} data-active={activePart === part.id} aria-current={activePart === part.id ? "page" : undefined} onClick={() => choosePart(part.id)}>
                <span className="four-part-nav-index">0{index + 1}</span>
                <Icon size={19} strokeWidth={1.9} aria-hidden />
                <span><strong>{part.label}</strong><small>{part.eyebrow}</small></span>
                <ChevronRight size={16} aria-hidden />
              </button>
            );
          })}
        </nav>
        <div className="four-part-live-card">
          <span className="four-part-live-dot" data-open={rcw?.open === true} />
          <div><small>Rec Center West</small><strong>{loading ? "Checking…" : statusText(rcw)}</strong></div>
        </div>
        <p className="four-part-local-note">Your tracker and workouts stay on this device.</p>
      </aside>}

      <main className="four-part-main">
        {!embedded && <header className="four-part-mobile-header">
          <button className="four-part-brand" type="button" onClick={() => choosePart("tracker")} aria-label="Open LifeOS Tracker">
            <span>L</span><div><strong>LifeOS</strong><small>UT Dallas edition</small></div>
          </button>
          <button className="four-part-refresh" type="button" onClick={() => void loadCampus(true)} disabled={refreshing} aria-label="Refresh UTD status">
            <RefreshCw size={17} aria-hidden />
          </button>
        </header>}

        {embedded && availableParts.length > 1 && (
          <nav className="four-part-embedded-tabs" aria-label={section === "utd" ? "UTD sections" : "Campus sections"}>
            {availableParts.map((part) => {
              const Icon = part.icon;
              return (
                <button type="button" key={part.id} data-active={activePart === part.id} aria-current={activePart === part.id ? "page" : undefined} onClick={() => choosePart(part.id)}>
                  <Icon size={17} strokeWidth={1.9} aria-hidden />
                  <span>{part.id === "dining" ? "Dining" : part.label.replace("RCW ", "").replace("UTD ", "")}</span>
                </button>
              );
            })}
          </nav>
        )}

        <div className="four-part-view-header">
          <div><span>{active.eyebrow}</span><h1>{active.label}</h1><p>{active.description}</p></div>
          <button className="four-part-refresh four-part-refresh-desktop" type="button" onClick={() => void loadCampus(true)} disabled={refreshing}>
            <RefreshCw size={15} aria-hidden /> {refreshing ? "Refreshing" : "Refresh live data"}
          </button>
        </div>

        {error && <div className="four-part-alert"><strong>Live UTD data is unavailable.</strong><span>{error}</span><button type="button" onClick={() => void loadCampus()}>Try again</button></div>}

        <section className="four-part-content" aria-live="polite">
          {activePart === "tracker" && <TrackerDashboardV2 embedded showStudyPanel={false} />}
          {activePart === "gym" && <RcwGymPanel rcw={rcw} loading={loading} onScheduleWorkout={onScheduleWorkout} />}
          {activePart === "hours" && <UtdHoursPanel campus={campus} dining={dining} loading={loading} onOpenDining={() => choosePart("dining")} />}
          {activePart === "dining" && <DhwMenuPanel location={diningHallWest} loadingLocations={loading} />}
        </section>
      </main>

      {!embedded && <nav className="four-part-mobile-nav" aria-label="LifeOS main sections">
        {availableParts.map((part) => {
          const Icon = part.icon;
          return <button type="button" key={part.id} data-active={activePart === part.id} aria-current={activePart === part.id ? "page" : undefined} onClick={() => choosePart(part.id)}><Icon size={20} aria-hidden /><span>{part.id === "dining" ? "Menu" : part.label.replace("RCW ", "").replace("UTD ", "")}</span></button>;
        })}
      </nav>}
      <GymSurfaceWithoutLocationAutoFind />
    </div>
  );
}

function RcwGymPanel({ rcw, loading, onScheduleWorkout }: { rcw?: UtdFacilityStatus; loading: boolean; onScheduleWorkout?: (name: string, durationMinutes: number) => Promise<void> }) {
  const [gymState, setGymState] = useState<GymState>(loadGymState);
  const [scheduling, setScheduling] = useState(false);

  useEffect(() => {
    const refresh = () => setGymState(loadGymState());
    window.addEventListener(GYM_UPDATED_EVENT, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener(GYM_UPDATED_EVENT, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  const library = useMemo(() => allGymExercises(gymState), [gymState]);
  const recommendation = useMemo(() => recommendNextGymRoutine(gymState), [gymState]);
  const activeWorkout = gymState.activeWorkout;
  const splitIsUpperLower = ["upper-a", "lower-a", "upper-b", "lower-b"]
    .every((id) => gymState.routines.some((routine) => routine.id === id));

  const openWorkoutLog = (routineId?: string) => window.dispatchEvent(new CustomEvent(OPEN_GYM_EVENT, {
    detail: routineId ? { routineId } : undefined,
  }));
  const nextRoutineId = activeWorkout?.routineId ?? recommendation?.routineId;
  const nextRoutineName = activeWorkout?.name ?? recommendation?.routineName ?? "Choose a workout";
  const nextAction = activeWorkout ? "Resume workout" : recommendation?.ready === false ? "View workout" : "Start workout";

  return (
    <div className="rcw-panel">
      <section className="rcw-summary" aria-label="Rec Center West information">
        <div className="rcw-summary-copy">
          <strong>Rec Center West</strong>
          <span><MapPin size={13} aria-hidden /> Next to Andromeda Hall and Dining Hall West</span>
        </div>
        <div className="rcw-summary-hours" data-open={rcw?.open === true}>
          <strong>{loading ? "Checking hours" : statusText(rcw)}</strong>
          <span>{rcw?.hoursToday ?? "Hours unavailable"}</span>
        </div>
        <div className="rcw-summary-actions">
          <button type="button" onClick={() => openWorkoutLog()}><Dumbbell size={15} aria-hidden /> Workout log</button>
          <a href={RCW_FACILITIES_URL} target="_blank" rel="noreferrer">Facility details <ArrowUpRight size={14} aria-hidden /></a>
          <a href={UREC_URL} target="_blank" rel="noreferrer">Official hours <ExternalLink size={13} aria-hidden /></a>
        </div>
      </section>

      <section className="gym-split-hero" data-ready={recommendation?.ready !== false}>
        <div className="gym-split-next">
          <span>{activeWorkout ? "Workout in progress" : "Next in your rotation"}</span>
          <h2>{nextRoutineName}</h2>
          <p>{activeWorkout
            ? `${activeWorkout.exercises.length} exercises are ready in your workout log.`
            : recommendation?.reason ?? "Your split is ready whenever you are."}</p>
          <div className="gym-split-actions">
            <button type="button" onClick={() => openWorkoutLog(nextRoutineId)}>{nextAction} <ChevronRight size={16} aria-hidden /></button>
            {onScheduleWorkout && <button type="button" className="secondary" disabled={scheduling} onClick={() => {
              setScheduling(true);
              void onScheduleWorkout(nextRoutineName, 75).finally(() => setScheduling(false));
            }}>{scheduling ? "Scheduling…" : "Add to Calendar"}</button>}
            <button type="button" className="secondary" onClick={() => openWorkoutLog()}>Edit split</button>
          </div>
        </div>
        <div className="gym-split-week" aria-label="Suggested four-day training week">
          <span><strong>M</strong><small>Upper A</small></span>
          <span><strong>T</strong><small>Lower A</small></span>
          <span data-rest="true"><strong>W</strong><small>Rest</small></span>
          <span><strong>T</strong><small>Upper B</small></span>
          <span><strong>F</strong><small>Lower B</small></span>
          <span data-rest="true"><strong>W/E</strong><small>Recover</small></span>
        </div>
      </section>

      <section className="rcw-plans-section">
        <div className="four-part-section-heading">
          <div><span className="rcw-kicker">Training split</span><h2>{splitIsUpperLower ? "Upper / lower · 4 days" : "Your workout rotation"}</h2></div>
          <p>Repeat the rotation in order. Rest days can move around classes; the sequence stays intact.</p>
        </div>
        <div className="rcw-plan-grid">
          {gymState.routines.map((routine, index) => {
            const exercises = routine.exerciseIds
              .map((id) => library.find((exercise) => exercise.id === id))
              .filter((exercise) => Boolean(exercise));
            const focus = SPLIT_META[routine.id]?.focus
              ?? [...new Set(exercises.map((exercise) => exercise?.muscle).filter(Boolean))].slice(0, 3).join(" · ")
              ?? "Full workout";
            const isNext = routine.id === nextRoutineId;
            const estimate = Math.min(90, Math.max(40, 20 + routine.exerciseIds.length * 7));
            return <article key={routine.id} data-next={isNext}>
              <span className="rcw-plan-number">{SPLIT_META[routine.id]?.day ?? `Day ${index + 1}`}</span>
              <div className="rcw-plan-meta"><span>{routine.exerciseIds.length} exercises</span><span>~{estimate} min</span></div>
              <h3>{routine.name}</h3>
              <p>{focus}</p>
              <div className="gym-split-exercises">
                {exercises.slice(0, 4).map((exercise) => <span key={exercise?.id}>{exercise?.name}</span>)}
                {exercises.length > 4 && <span>+{exercises.length - 4} more</span>}
              </div>
              <button type="button" onClick={() => openWorkoutLog(routine.id)}>{activeWorkout ? "Open log" : isNext ? "Start next" : "Start"} <ChevronRight size={15} aria-hidden /></button>
            </article>;
          })}
        </div>
      </section>
    </div>
  );
}

type HoursFilter = "all" | "open" | "dining" | "facilities";

function UtdHoursPanel({
  campus,
  dining,
  loading,
  onOpenDining,
}: {
  campus: CampusStatusResponse | null;
  dining: DiningResponse | null;
  loading: boolean;
  onOpenDining: () => void;
}) {
  const [query, setQuery] = useState("");
  const [selectedDay, setSelectedDay] = useState<UtdDiningDayId | "">("");
  const [showClosed, setShowClosed] = useState(false);
  const [filter, setFilter] = useState<HoursFilter>("all");
  const facilities = useMemo(() => [
    ...(campus?.library ? [campus.library] : []),
    ...(campus?.recreation ?? []),
  ], [campus]);
  const today = dallasWeekday();
  const schedule = dining?.schedule ?? [];
  const activeDay = schedule.find((day) => day.id === selectedDay)
    ?? schedule.find((day) => day.id === today)
    ?? schedule[0];
  const groupedDining = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const groups = new Map<string, UtdDiningScheduleItem[]>();
    if (filter === "facilities") return [];
    const ranked = [...(activeDay?.items ?? [])].sort((left, right) => {
      if (activeDay?.id !== today) return left.venue.localeCompare(right.venue);
      const leftLive = liveLocationFor(left, dining?.locations ?? []);
      const rightLive = liveLocationFor(right, dining?.locations ?? []);
      const rank = (item: UtdDiningScheduleItem, live?: UtdDiningLocation) => item.closed ? 3 : live?.open === true ? 0 : live?.open === false ? 2 : 1;
      return rank(left, leftLive) - rank(right, rightLive) || left.venue.localeCompare(right.venue);
    });
    for (const item of ranked) {
      const live = activeDay?.id === today ? liveLocationFor(item, dining?.locations ?? []) : undefined;
      if (!showClosed && item.closed) continue;
      if (filter === "open" && live?.open !== true) continue;
      if (normalizedQuery && !`${item.area} ${item.venue}`.toLowerCase().includes(normalizedQuery)) continue;
      groups.set(item.area, [...(groups.get(item.area) ?? []), item]);
    }
    return [...groups.entries()];
  }, [activeDay, dining?.locations, filter, query, showClosed, today]);
  const visibleFacilities = facilities.filter((facility) => {
    if (filter === "dining") return false;
    if (filter === "open" && facility.open !== true) return false;
    return `${facility.name} campus facility`.toLowerCase().includes(query.trim().toLowerCase());
  });
  const scheduledCount = activeDay?.items.filter((item) => !item.closed).length ?? 0;
  const openNowCount = activeDay?.id === today
    ? activeDay.items.filter((item) => liveLocationFor(item, dining?.locations ?? [])?.open === true).length
    : 0;
  const facilityOpenCount = facilities.filter((facility) => facility.open === true).length;
  const closingSoonCount = dining?.locations.filter((location) => location.open === true && location.closingSoon).length ?? 0;
  const hasResults = groupedDining.length > 0 || visibleFacilities.length > 0;
  const chooseDay = (day: UtdDiningDayId) => {
    setSelectedDay(day);
    if (day !== today && filter === "open") setFilter("all");
  };

  return (
    <div className="utd-hours-panel">
      <section className="hours-command">
        <div className="hours-command-copy">
          <span>Campus hours · {activeDay?.id === today ? "live now" : activeDay?.label ?? "weekly schedule"}</span>
          <h2>Find somewhere open, fast.</h2>
          <p>Dining, recreation, and library hours in one scan. Live status is called out separately from scheduled hours.</p>
        </div>
        <div className="hours-metrics" aria-label="Campus hours summary">
          <div><strong>{loading ? "—" : openNowCount}</strong><small>dining open now</small></div>
          <div><strong>{loading ? "—" : facilityOpenCount}</strong><small>facilities open</small></div>
          <div><strong>{loading ? "—" : closingSoonCount}</strong><small>closing soon</small></div>
        </div>
      </section>

      <section className="hours-controls" aria-label="Filter campus hours">
        <label><Search size={18} aria-hidden /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search DHW, Starbucks, RCW…" aria-label="Search UTD places" /></label>
        <nav className="hours-filter-tabs" aria-label="Place type">
          {([ ["all", "All"], ["open", "Open now"], ["dining", "Dining"], ["facilities", "Facilities"] ] as Array<[HoursFilter, string]>).map(([id, label]) => (
            <button type="button" key={id} data-active={filter === id} aria-pressed={filter === id} disabled={id === "open" && activeDay?.id !== today} onClick={() => setFilter(id)}>{label}</button>
          ))}
        </nav>
      </section>

      {schedule.length > 0 && <nav className="hours-day-strip" aria-label="Dining schedule days">
        {schedule.map((day) => {
          const [weekday, date] = day.label.split(",").map((part) => part.trim());
          return <button type="button" key={day.id} data-active={activeDay?.id === day.id} aria-pressed={activeDay?.id === day.id} onClick={() => chooseDay(day.id)}><strong>{weekday.slice(0, 3)}</strong><span>{date || weekday}</span>{day.id === today && <small>Today</small>}</button>;
        })}
      </nav>}

      {!loading && visibleFacilities.length > 0 && <section className="hours-facility-rail" aria-label="Campus facilities today">
        <header><div><span>Live facilities</span><h2>Library + recreation today</h2></div><small>Today only</small></header>
        <div>{visibleFacilities.map((facility) => <article key={facility.id} data-open={facility.open === true}>
          <span className="four-part-live-dot" data-open={facility.open === true} />
          <div><strong>{facility.name}</strong><small>{facility.hoursToday ?? "Hours unavailable"}</small></div>
          <b>{facility.open === true ? "Open" : facility.open === false ? "Closed" : "Check source"}</b>
        </article>)}</div>
      </section>}

      <div className="hours-toolbar">
        <div className="hours-source-note"><span className="four-part-live-dot" data-open={dining?.scheduleSource === "live"} /><span>{dining?.scheduleSource === "official-snapshot" ? `Official schedule snapshot, checked ${dateLabel(dining.scheduleCheckedAt ?? "2026-08-29")}. Live open-now status remains separate.` : "Official weekly schedule · live open-now status where available."}</span></div>
        <button type="button" data-active={showClosed} aria-pressed={showClosed} onClick={() => setShowClosed((current) => !current)}>{showClosed ? "Showing closed" : "Closed hidden"}</button>
      </div>

      {loading ? <LoadingRows /> : !hasResults ? <div className="four-part-empty"><Search size={24} aria-hidden /><strong>No matching places</strong><p>Try a shorter search or show closed locations.</p></div> : (
        <div className="hours-schedule">
          {groupedDining.map(([area, items]) => <section className="hours-area-group" key={area}>
            <header><MapPin size={15} aria-hidden /><h2>{area}</h2><span>{items.length}</span></header>
            <div>
              {items.map((item) => {
                const live = activeDay?.id === today ? liveLocationFor(item, dining?.locations ?? []) : undefined;
                const status = item.closed ? "closed" : live?.open === true ? "open" : live?.open === false ? "closed-now" : "scheduled";
                const statusLabel = item.closed ? "Closed" : live?.open === true ? "Open now" : live?.open === false ? "Closed now" : "Scheduled";
                return <article className="hours-venue-row" key={`${area}-${item.venue}`}>
                  <span className="hours-status" data-status={status}>{statusLabel}</span>
                  <div className="hours-venue-copy"><strong>{item.venue}</strong><small>{item.closed ? "No service scheduled" : `${item.windows.length} service ${item.windows.length === 1 ? "window" : "windows"}`}</small></div>
                  <div className="hours-window-list">{item.closed ? <span>No service</span> : item.windows.map((window) => <span key={window}><Clock3 size={13} aria-hidden />{window}</span>)}</div>
                  {/dining\s*hall\s*west/i.test(item.venue) && <button className="hours-menu-link" type="button" onClick={onOpenDining}>View menu <ChevronRight size={13} aria-hidden /></button>}
                </article>;
              })}
            </div>
          </section>)}
        </div>
      )}
      <div className="hours-links"><span>{scheduledCount} dining locations scheduled</span><a href={UREC_URL} target="_blank" rel="noreferrer">UREC hours <ExternalLink size={13} /></a><a href={`${UTD_DINING_URL}#${activeDay?.id ?? today}`} target="_blank" rel="noreferrer">Official {activeDay?.id ?? today} schedule <ExternalLink size={13} /></a></div>
    </div>
  );
}

function DhwMenuPanel({ location, loadingLocations }: { location?: UtdDiningLocation; loadingLocations: boolean }) {
  const [date, setDate] = useState(() => dallasDate());
  const [menu, setMenu] = useState<MenuResponse | null>(null);
  const [periodId, setPeriodId] = useState("");
  const [menuQuery, setMenuQuery] = useState("");
  const [dietFilter, setDietFilter] = useState("all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!location?.id) return;
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/integrations/utd/dining/menu?locationId=${encodeURIComponent(location.id ?? "")}&date=${date}`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("Dining Hall West menu could not be loaded.");
        const body = await response.json() as MenuResponse;
        setMenu(body);
        setPeriodId((current) => body.periods.some((period) => period.id === current) ? current : body.periods[0]?.id ?? "");
      } catch (loadError) {
        if ((loadError as { name?: string }).name !== "AbortError") setError(loadError instanceof Error ? loadError.message : "Dining Hall West menu could not be loaded.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    return () => controller.abort();
  }, [date, location?.id]);

  const activePeriod = menu?.periods.find((period) => period.id === periodId) ?? menu?.periods[0];
  const canGoBack = date > dallasDate();
  const allPeriodItems = activePeriod?.categories.flatMap((category) => category.items) ?? [];
  const availableDietFilters = DINING_FILTERS.map((filter) => ({
    ...filter,
    count: allPeriodItems.filter((item) => {
      const searchable = `${item.name} ${item.description ?? ""} ${item.labels.join(" ")}`.toLowerCase();
      return filter.terms.some((term) => searchable.includes(term));
    }).length,
  })).filter((filter) => filter.count > 0);
  const filteredCategories = (activePeriod?.categories ?? []).map((category) => ({
    ...category,
    items: category.items.filter((item) => {
      const searchable = `${item.name} ${item.description ?? ""} ${item.labels.join(" ")}`.toLowerCase();
      if (menuQuery.trim() && !searchable.includes(menuQuery.trim().toLowerCase())) return false;
      if (dietFilter === "all") return true;
      const selected = DINING_FILTERS.find((filter) => filter.id === dietFilter);
      return selected?.terms.some((term) => searchable.includes(term)) ?? true;
    }),
  })).filter((category) => category.items.length > 0);
  const visibleItemCount = filteredCategories.reduce((total, category) => total + category.items.length, 0);
  const changeDate = (offset: number) => {
    setDate((current) => shiftDate(current, offset));
    setMenuQuery("");
    setDietFilter("all");
  };
  const choosePeriod = (nextPeriodId: string) => {
    setPeriodId(nextPeriodId);
    setMenuQuery("");
    setDietFilter("all");
  };

  return (
    <div className="dhw-panel">
      <section className="dhw-hero">
        <div><span>Dining Hall West · live menu</span><h2>Eat before you’re starving.</h2><p>Scan the real lineup by meal, station, or dietary need before you walk over.</p></div>
        <div className="dhw-open-state" data-open={location?.open === true}><span>{location?.open === true ? "Open now" : location?.open === false ? "Closed now" : "Checking status"}</span><strong>{location?.hours || location?.statusLabel || "Hours unavailable"}</strong></div>
      </section>

      <div className="dhw-date-bar">
        <button type="button" onClick={() => changeDate(-1)} disabled={!canGoBack} aria-label="Previous day"><ChevronLeft size={18} /></button>
        <div><span>Menu for</span><strong>{dateLabel(date)}</strong><small>{new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`))}</small></div>
        <button type="button" onClick={() => changeDate(1)} aria-label="Next day"><ChevronRight size={18} /></button>
      </div>

      {loadingLocations || loading ? <LoadingRows /> : !location?.id ? (
        <div className="four-part-empty"><UtensilsCrossed size={24} aria-hidden /><strong>Menu source is not reporting yet</strong><p>Dining Hall West was not returned by the live location feed. Check the official menu while it refreshes.</p><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">Open official menu <ArrowUpRight size={14} /></a></div>
      ) : error || menu?.unavailable ? (
        <div className="four-part-empty"><UtensilsCrossed size={24} aria-hidden /><strong>Today’s menu is temporarily unavailable</strong><p>{error || menu?.message}</p><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">Open Dine On Campus <ArrowUpRight size={14} /></a></div>
      ) : !menu || menu.periods.length === 0 ? (
        <div className="four-part-empty"><UtensilsCrossed size={24} aria-hidden /><strong>No menu is posted for this day</strong><p>That usually means the dining provider has not published this date yet.</p><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">Check official menu <ArrowUpRight size={14} /></a></div>
      ) : (
        <>
          <nav className="dhw-period-tabs" aria-label="Meal periods">{menu.periods.map((period) => <button type="button" key={period.id} data-active={activePeriod?.id === period.id} onClick={() => choosePeriod(period.id)}>{period.name}<span>{period.categories.reduce((total, category) => total + category.items.length, 0)}</span></button>)}</nav>
          <section className="dhw-menu-tools">
            <div className="dhw-serving-summary"><span>Now browsing</span><strong>{activePeriod?.name}</strong><small>{allPeriodItems.length} dishes · {activePeriod?.categories.length ?? 0} stations</small></div>
            <label><Search size={17} aria-hidden /><input value={menuQuery} onChange={(event) => setMenuQuery(event.target.value)} placeholder="Search dishes or stations" aria-label="Search Dining Hall West menu" /></label>
          </section>
          {availableDietFilters.length > 0 && <nav className="dhw-diet-filters" aria-label="Dietary filters">
            <button type="button" data-active={dietFilter === "all"} onClick={() => setDietFilter("all")}>Everything <span>{allPeriodItems.length}</span></button>
            {availableDietFilters.map((filter) => <button type="button" key={filter.id} data-active={dietFilter === filter.id} onClick={() => setDietFilter(filter.id)}>{filter.label} <span>{filter.count}</span></button>)}
          </nav>}
          {(menuQuery || dietFilter !== "all") && <div className="dhw-results-note"><span>{visibleItemCount} matching dishes</span><button type="button" onClick={() => { setMenuQuery(""); setDietFilter("all"); }}>Clear filters</button></div>}
          {filteredCategories.length === 0 ? (
            <div className="four-part-empty"><Search size={24} aria-hidden /><strong>No dishes match</strong><p>Try another term or clear the dietary filter.</p><button type="button" onClick={() => { setMenuQuery(""); setDietFilter("all"); }}>Show the full menu</button></div>
          ) : <div className="dhw-menu-grid">
            {filteredCategories.map((category) => <section key={category.id}>
              <div className="dhw-category-heading"><h3>{category.name}</h3><span>{category.items.length}</span></div>
              <div className="dhw-item-list">{category.items.map((item) => <article key={item.id}><div><strong>{item.name}</strong>{item.description && <p>{item.description}</p>}</div><div>{item.calories && <span>{item.calories}</span>}{item.labels.slice(0, 3).map((label) => <em key={label}>{label}</em>)}</div></article>)}</div>
            </section>)}
          </div>}
        </>
      )}
      <div className="dhw-source"><span>Menu data: Dine On Campus</span><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">View source <ExternalLink size={13} /></a></div>
    </div>
  );
}

function LoadingRows() {
  return <div className="four-part-loading" aria-label="Loading live data"><span /><span /><span /></div>;
}

