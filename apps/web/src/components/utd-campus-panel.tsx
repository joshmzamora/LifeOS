"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import {
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Dumbbell,
  ExternalLink,
  MapPin,
  Search,
  UtensilsCrossed,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { recommendNextGymRoutine } from "@/lib/gym/gym-intelligence";
import { allGymExercises, loadGymState, type GymState } from "@/lib/gym/gym-model";
import type { UtdFacilityStatus } from "@/lib/integrations/utd/campus-status";
import {
  CAMPUS_STATUS_CACHE,
  DINING_STATUS_CACHE,
  diningMenuCache,
  fetchClientViewSnapshot,
  readClientViewSnapshot,
} from "@/lib/integrations/utd/client-view-cache";
import { preferredDiningMenuPeriodId, type UtdDiningDayId, type UtdDiningDaySchedule, type UtdDiningLocation, type UtdDiningMenuPeriod, type UtdDiningScheduleItem } from "@/lib/integrations/utd/dining";
import { GymSurfaceWithoutLocationAutoFind } from "@/components/gym-surface-without-location-auto-find";
import { matchesCampusPlace } from "@/lib/integrations/utd/place-search";
import discovery from "./utd-discovery.module.css";

interface UtdCampusPanelProps {
  part: "gym" | "hours" | "dining";
  onOpenDining?(): void;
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
    const parsed = JSON.parse(profileLocalStorage().getItem(TRACKER_STORAGE_KEY) ?? "null") as { trackers?: Array<{ id: string; logs?: Record<string, number> }> } | null;
    const today = dallasDate();
    const trackers = parsed?.trackers ?? [{ id: "gym", name: "Gym", category: "Health", type: "done", logs: {} }];
    const hasGym = trackers.some((tracker) => tracker.id === "gym");
    const nextTrackers = trackers.map((tracker) => tracker.id === "gym"
      ? { ...tracker, logs: { ...(tracker.logs ?? {}), [today]: 1 } }
      : tracker);
    if (!hasGym) nextTrackers.push({ id: "gym", name: "Gym", category: "Health", type: "done", logs: { [today]: 1 } });
    profileLocalStorage().setItem(TRACKER_STORAGE_KEY, JSON.stringify({ trackers: nextTrackers }));
    window.dispatchEvent(new Event("lifeos:tracker-updated"));
  } catch {
    // Completing a session should still work if browser storage is temporarily unavailable.
  }
}

export function UtdCampusPanel({ part, onOpenDining = () => {} }: UtdCampusPanelProps) {
  const [initialCampus] = useState(() => readClientViewSnapshot<CampusStatusResponse>(CAMPUS_STATUS_CACHE.key, CAMPUS_STATUS_CACHE.maxAgeMs));
  const [initialDining] = useState(() => part === "gym" ? null : readClientViewSnapshot<DiningResponse>(DINING_STATUS_CACHE.key, DINING_STATUS_CACHE.maxAgeMs));
  const [campus, setCampus] = useState<CampusStatusResponse | null>(initialCampus);
  const [dining, setDining] = useState<DiningResponse | null>(initialDining);
  const [loading, setLoading] = useState(() => !initialCampus && (part === "gym" || !initialDining));
  const [error, setError] = useState("");
  const initialLoadIsQuiet = useRef(Boolean(initialCampus && (part === "gym" || initialDining)));

  const loadCampus = useCallback(async (quiet = false, force = quiet) => {
    if (!quiet) setLoading(true);
    setError("");
    try {
      const tasks: Array<Promise<unknown>> = [
        fetchClientViewSnapshot<CampusStatusResponse>(
          CAMPUS_STATUS_CACHE.key,
          CAMPUS_STATUS_CACHE.url,
          { ...CAMPUS_STATUS_CACHE, force },
        ).then(setCampus),
      ];
      if (part !== "gym") {
        tasks.push(fetchClientViewSnapshot<DiningResponse>(
          DINING_STATUS_CACHE.key,
          DINING_STATUS_CACHE.url,
          { ...DINING_STATUS_CACHE, force },
        ).then(setDining));
      }
      const results = await Promise.allSettled(tasks);
      if (results.every((result) => result.status === "rejected")) throw new Error("Live UTD status could not be loaded.");
    } catch (loadError) {
      if (!quiet) setError(loadError instanceof Error ? loadError.message : "Live UTD status could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [part]);

  useEffect(() => {
    const loadTimer = window.setTimeout(() => void loadCampus(initialLoadIsQuiet.current, false), 0);
    return () => {
      window.clearTimeout(loadTimer);
    };
  }, [loadCampus]);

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
  const contentLoading = loading && !campus && (part === "gym" || !dining);

  return (
    <div className="utd-campus-shell" data-active-view={part} data-embedded="true">
      <main className="utd-campus-main">
        {error && <div className="utd-campus-alert"><strong>Live UTD data is unavailable.</strong><span>{error}</span><button type="button" onClick={() => void loadCampus()}>Try again</button></div>}
        <section className="utd-campus-content" aria-live="polite">
          {part === "gym" && <RcwGymPanel rcw={rcw} loading={contentLoading} />}
          {part === "hours" && <UtdHoursPanel campus={campus} dining={dining} loading={contentLoading} onOpenDining={onOpenDining} />}
          {part === "dining" && <DhwMenuPanel location={diningHallWest} loadingLocations={loading && !dining} />}
        </section>
      </main>
      <GymSurfaceWithoutLocationAutoFind />
    </div>
  );
}

function RcwGymPanel({ rcw, loading }: { rcw?: UtdFacilityStatus; loading: boolean }) {
  const [gymState, setGymState] = useState<GymState>(loadGymState);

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

      <section className="rcw-plans-section">
        <div className="utd-campus-section-heading">
          <h2>{splitIsUpperLower ? "Upper / lower · 4 days" : "Your workout rotation"}</h2>
        </div>
        <div className="rcw-plan-grid" aria-label="Workout rotation">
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
      if (!matchesCampusPlace(normalizedQuery, `${item.area} ${item.venue} dining`)) continue;
      groups.set(item.area, [...(groups.get(item.area) ?? []), item]);
    }
    return [...groups.entries()];
  }, [activeDay, dining?.locations, filter, query, showClosed, today]);
  const visibleFacilities = facilities.filter((facility) => {
    if (filter === "dining") return false;
    if (filter === "open" && facility.open !== true) return false;
    return matchesCampusPlace(query, `${facility.name} campus facility ${campus?.library?.id === facility.id ? "library" : "recreation"}`);
  });
  const scheduledCount = activeDay?.items.filter((item) => !item.closed).length ?? 0;
  const viewingToday = activeDay?.id === today;
  const openDiningCount = viewingToday
    ? (activeDay?.items ?? []).filter((item) => liveLocationFor(item, dining?.locations ?? [])?.open === true).length
    : scheduledCount;
  const openFacilityCount = facilities.filter((facility) => facility.open === true).length;
  const hasResults = groupedDining.length > 0 || visibleFacilities.length > 0;
  const chooseDay = (day: UtdDiningDayId) => {
    setSelectedDay(day);
    if (day !== today && filter === "open") setFilter("all");
  };

  return (
    <div className="utd-hours-panel">
      <section className="hours-overview" aria-label="UTD hours summary">
        <div><span>{viewingToday ? "Open now" : activeDay?.label ?? "Selected day"}</span><strong>{openDiningCount}</strong><small>{viewingToday ? "dining locations" : "dining locations scheduled"}</small></div>
        <div><span>Campus facilities</span><strong>{openFacilityCount}</strong><small>open right now</small></div>
      </section>
      <nav className={discovery.shortcuts} aria-label="UTD quick access">
        <button type="button" onClick={onOpenDining}><UtensilsCrossed size={18} aria-hidden />DHW menu</button>
        <button type="button" onClick={() => { setQuery(""); setSelectedDay(today); setFilter("open"); }}><Clock3 size={18} aria-hidden />Open now</button>
        <button type="button" onClick={() => { setQuery("library"); setFilter("facilities"); }}><Search size={18} aria-hidden />Library hours</button>
        <button type="button" onClick={() => { setQuery("gym"); setFilter("facilities"); }}><Dumbbell size={18} aria-hidden />Recreation hours</button>
      </nav>
      <section className="hours-controls" aria-label="Filter campus hours">
        <label><Search size={18} aria-hidden /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search DHW, Starbucks, RCW…" aria-label="Search UTD places" /></label>
        <nav className="hours-filter-tabs lifeos-filters" aria-label="Place type">
          {([ ["all", "All"], ["open", "Open now"], ["dining", "Dining"], ["facilities", "Facilities"] ] as Array<[HoursFilter, string]>).map(([id, label]) => (
            <button type="button" key={id} data-active={filter === id} aria-pressed={filter === id} disabled={id === "open" && activeDay?.id !== today} onClick={() => setFilter(id)}>{label}</button>
          ))}
        </nav>
      </section>

      {(query || filter !== "all") && <button className={discovery.reset} type="button" onClick={() => { setQuery(""); setFilter("all"); }}>Clear search & filters</button>}
      {schedule.length > 0 && <details className={discovery.days}>
        <summary><strong>{activeDay?.id === today ? "Today" : activeDay?.label}</strong>Change day</summary>
        <nav className="hours-day-strip" aria-label="Dining schedule days">
        {schedule.map((day) => {
          const [weekday, date] = day.label.split(",").map((part) => part.trim());
          return <button type="button" key={day.id} data-active={activeDay?.id === day.id} aria-pressed={activeDay?.id === day.id} onClick={() => chooseDay(day.id)}><strong>{weekday.slice(0, 3)}</strong><span>{date || weekday}</span>{day.id === today && <small>Today</small>}</button>;
        })}
      </nav></details>}

      {!loading && visibleFacilities.length > 0 && <section className={`hours-facility-rail ${discovery.facilities}`} aria-label="Campus facilities today">
        <div>{visibleFacilities.map((facility) => <article key={facility.id} data-open={facility.open === true}>
          <span className="utd-campus-live-dot" data-open={facility.open === true} />
          <div><strong>{facility.name}</strong><small>{facility.hoursToday ?? "Hours unavailable"}</small></div>
          <b>{facility.open === true ? "Open" : facility.open === false ? "Closed" : "Check source"}</b>
        </article>)}</div>
      </section>}

      <div className="hours-toolbar">
        <button type="button" data-active={showClosed} aria-pressed={showClosed} onClick={() => setShowClosed((current) => !current)}>{showClosed ? "Showing closed" : "Closed hidden"}</button>
      </div>

      {loading ? <LoadingRows /> : !hasResults ? <div className="utd-campus-empty"><Search size={24} aria-hidden /><strong>No matching places</strong><p>Try a shorter search or show closed locations.</p></div> : (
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
      <div className="hours-links"><span>{scheduledCount} dining locations{dining?.scheduleSource === "official-snapshot" ? ` · snapshot ${dateLabel(dining.scheduleCheckedAt ?? "2026-08-29")}` : ""}</span><a href={UREC_URL} target="_blank" rel="noreferrer">UREC hours <ExternalLink size={13} /></a><a href={`${UTD_DINING_URL}#${activeDay?.id ?? today}`} target="_blank" rel="noreferrer">Official schedule <ExternalLink size={13} /></a></div>
    </div>
  );
}

function DhwMenuPanel({ location, loadingLocations }: { location?: UtdDiningLocation; loadingLocations: boolean }) {
  const [date, setDate] = useState(() => dallasDate());
  const [menu, setMenu] = useState<MenuResponse | null>(null);
  const [periodId, setPeriodId] = useState("");
  const [followCurrentPeriod, setFollowCurrentPeriod] = useState(true);
  const [clock, setClock] = useState(() => new Date());
  const [menuQuery, setMenuQuery] = useState("");
  const [dietFilter, setDietFilter] = useState("all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(new Set());

  const initialCollapsedCategories = useCallback((periods: UtdDiningMenuPeriod[], nextPeriodId: string) => {
    if (!window.matchMedia("(max-width: 720px)").matches) return new Set<string>();
    const period = periods.find((item) => item.id === nextPeriodId) ?? periods[0];
    return new Set((period?.categories ?? []).slice(1).map((category) => category.id));
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!location?.id) return;
    let cancelled = false;
    const locationId = location.id;
    const load = async () => {
      const cache = diningMenuCache(locationId, date);
      const cached = readClientViewSnapshot<MenuResponse>(cache.key, cache.maxAgeMs);
      setLoading(!cached);
      setError("");
      if (cached) {
        setMenu(cached);
        const nextPeriodId = preferredDiningMenuPeriodId(cached.periods, date) ?? "";
        setPeriodId(nextPeriodId);
        setCollapsedCategories(initialCollapsedCategories(cached.periods, nextPeriodId));
        setFollowCurrentPeriod(true);
      }
      try {
        const body = await fetchClientViewSnapshot<MenuResponse>(cache.key, cache.url, cache);
        if (cancelled) return;
        setMenu(body);
        const nextPeriodId = preferredDiningMenuPeriodId(body.periods, date) ?? "";
        setPeriodId(nextPeriodId);
        setCollapsedCategories(initialCollapsedCategories(body.periods, nextPeriodId));
        setFollowCurrentPeriod(true);
      } catch (loadError) {
        if (!cancelled && !cached) setError(loadError instanceof Error ? loadError.message : "Dining Hall West menu could not be loaded.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [date, initialCollapsedCategories, location?.id]);

  const resolvedPeriodId = followCurrentPeriod && menu
    ? preferredDiningMenuPeriodId(menu.periods, date, clock)
    : periodId;
  const activePeriod = menu?.periods.find((period) => period.id === resolvedPeriodId) ?? menu?.periods[0];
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
    setFollowCurrentPeriod(true);
    setMenuQuery("");
    setDietFilter("all");
  };
  const choosePeriod = (nextPeriodId: string) => {
    setPeriodId(nextPeriodId);
    setCollapsedCategories(initialCollapsedCategories(menu?.periods ?? [], nextPeriodId));
    setFollowCurrentPeriod(false);
    setMenuQuery("");
    setDietFilter("all");
  };

  return (
    <div className="dhw-panel">
      <div className="dhw-date-bar">
        <button type="button" onClick={() => changeDate(-1)} disabled={!canGoBack} aria-label="Previous day"><ChevronLeft size={18} /></button>
        <div><span>Menu for</span><strong>{dateLabel(date)}</strong><small>{new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`))}</small></div>
        <button type="button" onClick={() => changeDate(1)} aria-label="Next day"><ChevronRight size={18} /></button>
      </div>

      <section className="dhw-location-summary" data-open={location?.open === true || undefined} aria-label="Dining Hall West status">
        <div><span className="utd-campus-live-dot" data-open={location?.open === true} /><span><strong>Dining Hall West</strong><small>{location?.hours || "Live hours unavailable"}</small></span></div>
        <b>{loadingLocations ? "Checking" : location?.open === true ? location.closingSoon ? "Closing soon" : "Open now" : location?.open === false ? "Closed now" : "Check hours"}</b>
      </section>

      {loadingLocations || loading ? <LoadingRows /> : !location?.id ? (
        <div className="utd-campus-empty"><UtensilsCrossed size={24} aria-hidden /><strong>Menu source is not reporting yet</strong><p>Dining Hall West was not returned by the live location feed. Check the official menu while it refreshes.</p><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">Open official menu <ArrowUpRight size={14} /></a></div>
      ) : error || menu?.unavailable ? (
        <div className="utd-campus-empty"><UtensilsCrossed size={24} aria-hidden /><strong>Today’s menu is temporarily unavailable</strong><p>{error || menu?.message}</p><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">Open Dine On Campus <ArrowUpRight size={14} /></a></div>
      ) : !menu || menu.periods.length === 0 ? (
        <div className="utd-campus-empty"><UtensilsCrossed size={24} aria-hidden /><strong>No menu is posted for this day</strong><p>That usually means the dining provider has not published this date yet.</p><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">Check official menu <ArrowUpRight size={14} /></a></div>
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
            <div className="utd-campus-empty"><Search size={24} aria-hidden /><strong>No dishes match</strong><p>Try another term or clear the dietary filter.</p><button type="button" onClick={() => { setMenuQuery(""); setDietFilter("all"); }}>Show the full menu</button></div>
          ) : <div className="dhw-menu-grid">
            {filteredCategories.map((category) => {
              const collapsed = !menuQuery && dietFilter === "all" && collapsedCategories.has(category.id);
              return <section key={category.id} data-collapsed={collapsed || undefined}>
                <button className="dhw-category-heading" type="button" aria-expanded={!collapsed} onClick={() => setCollapsedCategories((current) => {
                  const next = new Set(current);
                  if (next.has(category.id)) next.delete(category.id);
                  else next.add(category.id);
                  return next;
                })}><h3>{category.name}</h3><span>{category.items.length}</span><ChevronDown size={16} aria-hidden data-open={!collapsed || undefined} /></button>
                {!collapsed && <div className="dhw-item-list">{category.items.map((item) => <article key={item.id}><div><strong>{item.name}</strong>{item.description && <p>{item.description}</p>}</div><div>{item.calories && <span>{item.calories}</span>}{item.labels.slice(0, 3).map((label) => <em key={label}>{label}</em>)}</div></article>)}</div>}
              </section>;
            })}
          </div>}
        </>
      )}
      <div className="dhw-source"><span>Menu data: Dine On Campus</span><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">View source <ExternalLink size={13} /></a></div>
    </div>
  );
}

function LoadingRows() {
  return <div className="utd-campus-loading" aria-label="Loading live data"><span /><span /><span /></div>;
}
