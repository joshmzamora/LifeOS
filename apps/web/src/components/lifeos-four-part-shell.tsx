"use client";

import {
  Activity,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Dumbbell,
  ExternalLink,
  ListChecks,
  MapPin,
  RefreshCw,
  Search,
  Sparkles,
  Store,
  UtensilsCrossed,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ComponentType } from "react";
import type { UtdFacilityStatus } from "@/lib/integrations/utd/campus-status";
import type { UtdDiningDayId, UtdDiningDaySchedule, UtdDiningLocation, UtdDiningMenuPeriod, UtdDiningScheduleItem } from "@/lib/integrations/utd/dining";
import { GymSurfaceWithoutLocationAutoFind } from "@/components/gym-surface-without-location-auto-find";
import { TrackerDashboardV2 } from "@/components/tracker-dashboard-v2";

export type LifeOSPart = "tracker" | "gym" | "hours" | "dining";

interface LifeOSFourPartShellProps {
  embedded?: boolean;
  showTracker?: boolean;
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

interface RcwPlan {
  id: string;
  name: string;
  duration: string;
  place: string;
  description: string;
  steps: string[];
}

interface RcwSession {
  planId: string;
  startedAt: string;
  completedSteps: number[];
}

const PARTS: Array<{
  id: LifeOSPart;
  label: string;
  eyebrow: string;
  description: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number; "aria-hidden"?: boolean }>;
}> = [
  { id: "tracker", label: "Tracker", eyebrow: "Daily rhythm", description: "Habits, health, and life upkeep", icon: ListChecks },
  { id: "gym", label: "RCW Gym", eyebrow: "Rec Center West", description: "Train for the space you actually use", icon: Dumbbell },
  { id: "hours", label: "UTD Hours", eyebrow: "Open now", description: "Campus facilities and food", icon: Clock3 },
  { id: "dining", label: "DHW Menu", eyebrow: "Dining Hall West", description: "Today’s live dining lineup", icon: UtensilsCrossed },
];

const CAMPUS_PARTS = PARTS.filter((part) => part.id !== "tracker");

const RCW_PLANS: RcwPlan[] = [
  {
    id: "cardio-reset",
    name: "Cardio reset",
    duration: "35 min",
    place: "Cardio fitness space",
    description: "A compact session for a busy class day.",
    steps: ["5 min easy warm-up", "20 min steady cardio", "5 min gradually ease down", "5 min mobility in the multipurpose room"],
  },
  {
    id: "court-ready",
    name: "Court ready",
    duration: "18 min",
    place: "Multipurpose room → courts",
    description: "Prepare for badminton or volleyball without burning out first.",
    steps: ["3 min light movement", "5 min hips, ankles, and shoulders", "5 min lateral footwork", "5 min easy court warm-up"],
  },
  {
    id: "between-classes",
    name: "Between classes",
    duration: "20 min",
    place: "Multipurpose room",
    description: "No complicated setup; just move and get back to campus.",
    steps: ["4 min mobility flow", "3 rounds of bodyweight movement", "4 min core work", "2 min breathing and reset"],
  },
];

const UREC_URL = "https://urec.utdallas.edu/";
const RCW_FACILITIES_URL = "https://urec.utdallas.edu/urec-facilities/";
const RCW_RESERVATIONS_URL = "https://urec.utdallas.edu/urec-facilities/reservations-and-rentals/";
const UTD_DINING_URL = "https://services.utdallas.edu/dining/";
const DHW_MENU_URL = "https://dineoncampus.com/utdallasdining/whats-on-the-menu";
const DHW_LOCATION_ID = "5871478b3191a200db4e6a2b";
const RCW_SESSION_KEY = "lifeos.rcw.session.v1";
const TRACKER_STORAGE_KEY = "lifeos.trackers.v1";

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

function readRcwSession(): RcwSession | null {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(RCW_SESSION_KEY) ?? "null") as Partial<RcwSession> | null;
    if (!parsed || typeof parsed.planId !== "string" || typeof parsed.startedAt !== "string" || !Array.isArray(parsed.completedSteps)) return null;
    return { planId: parsed.planId, startedAt: parsed.startedAt, completedSteps: parsed.completedSteps.filter((step): step is number => Number.isInteger(step)) };
  } catch {
    return null;
  }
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

export function LifeOSFourPartShell({ embedded = false, showTracker = true }: LifeOSFourPartShellProps = {}) {
  const availableParts = showTracker ? PARTS : CAMPUS_PARTS;
  const [activePart, setActivePart] = useState<LifeOSPart>(() => showTracker ? "tracker" : "gym");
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

        {embedded && (
          <nav className="four-part-embedded-tabs" aria-label="Campus sections">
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
          {activePart === "gym" && <RcwGymPanel rcw={rcw} loading={loading} />}
          {activePart === "hours" && <UtdHoursPanel campus={campus} dining={dining} loading={loading} />}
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

function RcwGymPanel({ rcw, loading }: { rcw?: UtdFacilityStatus; loading: boolean }) {
  const [session, setSession] = useState<RcwSession | null>(null);
  const [ready, setReady] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSession(readRcwSession());
      setReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      if (session) window.localStorage.setItem(RCW_SESSION_KEY, JSON.stringify(session));
      else window.localStorage.removeItem(RCW_SESSION_KEY);
    } catch {
      // An in-progress session remains usable in memory when storage is blocked.
    }
  }, [ready, session]);

  useEffect(() => {
    if (!session) return;
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [session]);

  const activePlan = session ? RCW_PLANS.find((plan) => plan.id === session.planId) : null;
  const elapsed = session ? Math.max(1, Math.floor((now - new Date(session.startedAt).getTime()) / 60_000)) : 0;

  const startPlan = (planId: string) => setSession({ planId, startedAt: new Date().toISOString(), completedSteps: [] });
  const toggleStep = (index: number) => setSession((current) => current ? {
    ...current,
    completedSteps: current.completedSteps.includes(index)
      ? current.completedSteps.filter((step) => step !== index)
      : [...current.completedSteps, index],
  } : current);
  const finishSession = () => {
    markGymTrackerComplete();
    setSession(null);
  };
  const openWorkoutLog = () => window.dispatchEvent(new Event("lifeos:open-gym"));

  return (
    <div className="rcw-panel">
      <section className="rcw-hero">
        <div className="rcw-hero-copy">
          <span className="rcw-kicker"><MapPin size={14} aria-hidden /> Next to Andromeda Hall + Dining Hall West</span>
          <h2>Train around campus,<br />not around an app.</h2>
          <p>Short sessions built around the spaces UTD confirms at Rec Center West: cardio, multipurpose training, badminton, and volleyball.</p>
          <div className="rcw-hero-actions">
            <button type="button" onClick={openWorkoutLog}><Dumbbell size={17} aria-hidden /> Open workout log</button>
            <a href={RCW_FACILITIES_URL} target="_blank" rel="noreferrer">Facility details <ArrowUpRight size={15} aria-hidden /></a>
          </div>
        </div>
        <div className="rcw-status-card" data-open={rcw?.open === true}>
          <span>{loading ? "Checking live hours" : statusText(rcw)}</span>
          <strong>{rcw?.hoursToday ?? "Hours unavailable"}</strong>
          <small>Official UTD University Recreation hours</small>
          <a href={UREC_URL} target="_blank" rel="noreferrer">View UREC hours <ExternalLink size={13} aria-hidden /></a>
        </div>
      </section>

      {activePlan && session ? (
        <section className="rcw-active-session">
          <div className="rcw-session-heading">
            <div><span>Session in progress · {elapsed} min</span><h2>{activePlan.name}</h2><p>{activePlan.place}</p></div>
            <div className="rcw-progress-ring"><strong>{session.completedSteps.length}/{activePlan.steps.length}</strong><small>steps</small></div>
          </div>
          <div className="rcw-session-steps">
            {activePlan.steps.map((step, index) => <button type="button" key={step} data-complete={session.completedSteps.includes(index)} onClick={() => toggleStep(index)}><span><Check size={15} aria-hidden /></span><strong>{step}</strong></button>)}
          </div>
          <div className="rcw-session-actions">
            <button type="button" className="secondary" onClick={() => setSession(null)}>End without saving</button>
            <button type="button" className="primary" onClick={finishSession}>Finish + mark Gym done</button>
          </div>
        </section>
      ) : (
        <section className="rcw-plans-section">
          <div className="four-part-section-heading"><div><span>Pick a lane</span><h2>What fits today?</h2></div><p>Each plan is intentionally short enough to fit between classes.</p></div>
          <div className="rcw-plan-grid">
            {RCW_PLANS.map((plan, index) => <article key={plan.id}>
              <span className="rcw-plan-number">0{index + 1}</span>
              <div className="rcw-plan-meta"><span>{plan.duration}</span><span>{plan.place}</span></div>
              <h3>{plan.name}</h3><p>{plan.description}</p>
              <button type="button" onClick={() => startPlan(plan.id)}>Start plan <ChevronRight size={16} aria-hidden /></button>
            </article>)}
          </div>
        </section>
      )}

      <section className="rcw-facility-strip">
        <div><Activity size={20} aria-hidden /><span><strong>Cardio fitness</strong><small>Steady work or a quick reset</small></span></div>
        <div><Sparkles size={20} aria-hidden /><span><strong>Multipurpose room</strong><small>Mobility and flexible training</small></span></div>
        <div><Store size={20} aria-hidden /><span><strong>Badminton + volleyball</strong><small>Courts prioritize both sports</small></span></div>
        <a href={RCW_RESERVATIONS_URL} target="_blank" rel="noreferrer">Reserve badminton <ArrowUpRight size={15} aria-hidden /></a>
      </section>
    </div>
  );
}

function UtdHoursPanel({ campus, dining, loading }: { campus: CampusStatusResponse | null; dining: DiningResponse | null; loading: boolean }) {
  const [query, setQuery] = useState("");
  const [selectedDay, setSelectedDay] = useState<UtdDiningDayId | "">("");
  const [showClosed, setShowClosed] = useState(false);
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
    for (const item of activeDay?.items ?? []) {
      if (!showClosed && item.closed) continue;
      if (normalizedQuery && !`${item.area} ${item.venue}`.toLowerCase().includes(normalizedQuery)) continue;
      groups.set(item.area, [...(groups.get(item.area) ?? []), item]);
    }
    return [...groups.entries()];
  }, [activeDay, query, showClosed]);
  const visibleFacilities = facilities.filter((facility) => `${facility.name} campus facility`.toLowerCase().includes(query.trim().toLowerCase()));
  const scheduledCount = activeDay?.items.filter((item) => !item.closed).length ?? 0;
  const openNowCount = activeDay?.id === today
    ? activeDay.items.filter((item) => liveLocationFor(item, dining?.locations ?? [])?.open === true).length
    : 0;
  const hasResults = groupedDining.length > 0 || visibleFacilities.length > 0;

  return (
    <div className="utd-hours-panel">
      <section className="hours-summary">
        <div className="hours-metrics">
          <span>{activeDay?.id === today ? "Today at UTD" : activeDay?.label ?? "UTD dining"}</span>
          <div><strong>{loading ? "—" : scheduledCount}</strong><small>dining locations scheduled</small></div>
          {activeDay?.id === today && !loading && <div><strong>{openNowCount}</strong><small>reporting open now</small></div>}
        </div>
        <label><Search size={18} aria-hidden /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find DHW, Starbucks, RCW…" aria-label="Search UTD places" /></label>
      </section>

      {schedule.length > 0 && <nav className="hours-day-strip" aria-label="Dining schedule days">
        {schedule.map((day) => {
          const [weekday, date] = day.label.split(",").map((part) => part.trim());
          return <button type="button" key={day.id} data-active={activeDay?.id === day.id} aria-pressed={activeDay?.id === day.id} onClick={() => setSelectedDay(day.id)}><strong>{weekday.slice(0, 3)}</strong><span>{date || weekday}</span>{day.id === today && <small>Today</small>}</button>;
        })}
      </nav>}

      <div className="hours-toolbar">
        <div className="hours-source-note"><span className="four-part-live-dot" data-open={dining?.scheduleSource === "live"} /><span>{dining?.scheduleSource === "official-snapshot" ? `Official schedule snapshot, checked ${dateLabel(dining.scheduleCheckedAt ?? "2026-08-29")}. Live open-now status is still shown.` : "Official weekly schedule with live open-now status where available."}</span></div>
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
                  <strong>{item.venue}</strong>
                  <div className="hours-window-list">{item.closed ? <span>No service</span> : item.windows.map((window) => <span key={window}><Clock3 size={13} aria-hidden />{window}</span>)}</div>
                </article>;
              })}
            </div>
          </section>)}

          {visibleFacilities.length > 0 && <section className="hours-area-group hours-facilities">
            <header><Activity size={15} aria-hidden /><h2>Campus facilities · today</h2><span>{visibleFacilities.length}</span></header>
            <div>{visibleFacilities.map((facility) => <article className="hours-venue-row" key={facility.id}>
              <span className="hours-status" data-status={facility.open === true ? "open" : facility.open === false ? "closed-now" : "scheduled"}>{facility.open === true ? "Open now" : facility.open === false ? "Closed now" : "Check source"}</span>
              <strong>{facility.name}</strong>
              <div className="hours-window-list"><span><Clock3 size={13} aria-hidden />{facility.hoursToday ?? "Hours unavailable"}</span></div>
            </article>)}</div>
          </section>}
        </div>
      )}
      <div className="hours-links"><a href={UREC_URL} target="_blank" rel="noreferrer">UREC hours <ExternalLink size={13} /></a><a href={`${UTD_DINING_URL}#${activeDay?.id ?? today}`} target="_blank" rel="noreferrer">Official {activeDay?.id ?? today} schedule <ExternalLink size={13} /></a></div>
    </div>
  );
}

function DhwMenuPanel({ location, loadingLocations }: { location?: UtdDiningLocation; loadingLocations: boolean }) {
  const [date, setDate] = useState(() => dallasDate());
  const [menu, setMenu] = useState<MenuResponse | null>(null);
  const [periodId, setPeriodId] = useState("");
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

  return (
    <div className="dhw-panel">
      <section className="dhw-hero">
        <div><span>Dining Hall West</span><h2>What’s on the menu?</h2><p>The actual Dine On Campus lineup, organized by meal and station.</p></div>
        <div className="dhw-open-state" data-open={location?.open === true}><span>{location?.open === true ? "Open now" : location?.open === false ? "Closed now" : "Checking status"}</span><strong>{location?.hours || location?.statusLabel || "Hours unavailable"}</strong></div>
      </section>

      <div className="dhw-date-bar">
        <button type="button" onClick={() => setDate((current) => shiftDate(current, -1))} disabled={!canGoBack} aria-label="Previous day"><ChevronLeft size={18} /></button>
        <div><span>Menu for</span><strong>{dateLabel(date)}</strong><small>{new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`))}</small></div>
        <button type="button" onClick={() => setDate((current) => shiftDate(current, 1))} aria-label="Next day"><ChevronRight size={18} /></button>
      </div>

      {loadingLocations || loading ? <LoadingRows /> : !location?.id ? (
        <div className="four-part-empty"><UtensilsCrossed size={24} aria-hidden /><strong>Menu source is not reporting yet</strong><p>Dining Hall West was not returned by the live location feed. Check the official menu while it refreshes.</p><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">Open official menu <ArrowUpRight size={14} /></a></div>
      ) : error || menu?.unavailable ? (
        <div className="four-part-empty"><UtensilsCrossed size={24} aria-hidden /><strong>Today’s menu is temporarily unavailable</strong><p>{error || menu?.message}</p><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">Open Dine On Campus <ArrowUpRight size={14} /></a></div>
      ) : !menu || menu.periods.length === 0 ? (
        <div className="four-part-empty"><UtensilsCrossed size={24} aria-hidden /><strong>No menu is posted for this day</strong><p>That usually means the dining provider has not published this date yet.</p><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">Check official menu <ArrowUpRight size={14} /></a></div>
      ) : (
        <>
          <nav className="dhw-period-tabs" aria-label="Meal periods">{menu.periods.map((period) => <button type="button" key={period.id} data-active={activePeriod?.id === period.id} onClick={() => setPeriodId(period.id)}>{period.name}</button>)}</nav>
          <div className="dhw-menu-grid">
            {activePeriod?.categories.map((category) => <section key={category.id}>
              <div className="dhw-category-heading"><h3>{category.name}</h3><span>{category.items.length}</span></div>
              <div className="dhw-item-list">{category.items.map((item) => <article key={item.id}><div><strong>{item.name}</strong>{item.description && <p>{item.description}</p>}</div><div>{item.calories && <span>{item.calories}</span>}{item.labels.slice(0, 3).map((label) => <em key={label}>{label}</em>)}</div></article>)}</div>
            </section>)}
          </div>
        </>
      )}
      <div className="dhw-source"><span>Menu data: Dine On Campus</span><a href={DHW_MENU_URL} target="_blank" rel="noreferrer">View source <ExternalLink size={13} /></a></div>
    </div>
  );
}

function LoadingRows() {
  return <div className="four-part-loading" aria-label="Loading live data"><span /><span /><span /></div>;
}

