"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import type { LifeOSCommand } from "@lifeos/commands";
import type { LifeOSSnapshot } from "@lifeos/core";
import {
  BookOpen,
  Briefcase,
  Bus,
  CalendarDays,
  Car,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Dumbbell,
  ExternalLink,
  Eye,
  EyeOff,
  GraduationCap,
  Home,
  MapPin,
  Pencil,
  RefreshCw,
  School,
  Settings,
  Shield,
  ShoppingBag,
  Users,
  Utensils,
} from "lucide-react";
import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { requestApplyLifeChangeProposal, requestLifeChangeProposal } from "@/lib/commands/life-change-client";
import type { UtdFacilityStatus, UtdParkingGarage } from "@/lib/integrations/utd/campus-status";
import type { UtdDiningDaySchedule, UtdDiningLocation } from "@/lib/integrations/utd/dining";
import { isDiningServiceWindowOpen } from "@/lib/integrations/utd/dining-status";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import {
  DEFAULT_UTD_HOME_PREFERENCES,
  moveUtdHomeModule,
  nextUtdLifeCommitment,
  rankUtdHomeModules,
  readUtdHomePreferences,
  readUtdHomeUsage,
  recordUtdHomeUsage,
  saveUtdHomePreferences,
  type UtdFavoriteId,
  type UtdHomeModuleId,
  type UtdHomePreferences,
} from "@/lib/integrations/utd/my-utd";
import {
  PUBLIC_UTD_INTEGRATION_IDS,
  toggleUtdIntegrationSource,
  type UtdIntegrationPreferences,
} from "@/lib/integrations/utd/preferences";
import { UTD_INTEGRATIONS } from "@/lib/integrations/utd/registry";
import type { UtdTransitSnapshot } from "@/lib/integrations/utd/transit";
import { WorkerLifeOSRepository } from "@/lib/storage/worker-repository";
import { UtdDiningPanel } from "./utd-dining-panel";
import styles from "./utd-app-layer.module.css";
import homeStyles from "./utd-my-home.module.css";

const ADDED_EVENTS_KEY = "lifeos.utd-added-events.v1";
const PARKING_URL = "https://services.utdallas.edu/services/transit/garages/";
const LIBRARY_URL = "https://library.utdallas.edu/";
const UREC_URL = "https://urec.utdallas.edu/";
const CAMPUS_MAP_URL = "https://map.utdallas.edu/";
const COURSEBOOK_URL = "https://coursebook.utdallas.edu/search";
const ACADEMIC_CALENDAR_URL = "https://www.utdallas.edu/academics/calendar/";
const REGISTRAR_URL = "https://registrar.utdallas.edu/";
const CATALOG_URL = "https://catalog.utdallas.edu/";
const GALAXY_URL = "https://www.utdallas.edu/galaxy/";
const ELEARNING_URL = "https://elearning.utdallas.edu/";
const CRUISER_URL = "https://services.utdallas.edu/transit/cruiser/";
const DART_883_URL = "https://www.dart.org/guide/transit-and-use/bus-routes/bus-route-detail/bus-route-883-utd-comet-cruiser";

type UtdSection = "home" | "explore" | "campus" | "academics";
type CampusPanel = "overview" | "dining" | "parking" | "transit";

interface CampusStatusResponse {
  parking?: UtdParkingGarage[];
  library?: UtdFacilityStatus | null;
  recreation?: UtdFacilityStatus[];
  sources?: {
    parking?: { available?: boolean };
    library?: { available?: boolean };
    recreation?: { available?: boolean };
  };
}

interface DiningResponse {
  openNow?: UtdDiningLocation[];
  schedule?: UtdDiningDaySchedule[];
  unavailable?: boolean;
  message?: string | null;
}

interface EventResponse {
  events?: UtdEventCandidate[];
  unavailable?: boolean;
}

interface TransitResponse extends Partial<UtdTransitSnapshot> {
  unavailable?: boolean;
  message?: string;
}

interface UtdHubProps {
  preferences: UtdIntegrationPreferences;
  onChangePreferences(next: UtdIntegrationPreferences): void;
}

interface FavoriteDefinition {
  id: UtdFavoriteId;
  label: string;
  detail: string;
  href?: string;
  section?: UtdSection;
  campusPanel?: CampusPanel;
}

const DESTINATIONS = [
  ["SU", "Student Union"],
  ["ECSW", "Engineering & Computer Science West"],
  ["ECSS", "Engineering & Computer Science South"],
  ["JSOM", "Naveen Jindal School of Management"],
  ["MC", "Eugene McDermott Library"],
  ["AB", "Activity Center"],
] as const;

const HOME_MODULE_LABELS: Record<UtdHomeModuleId, string> = {
  dining: "Dining",
  parking: "Parking",
  transit: "Transit",
  library: "McDermott Library",
  recreation: "UREC",
};

const FAVORITES: FavoriteDefinition[] = [
  { id: "campus-map", label: "Campus Map", detail: "Buildings + rooms", href: CAMPUS_MAP_URL },
  { id: "coursebook", label: "CourseBook", detail: "Classes + syllabi", href: COURSEBOOK_URL },
  { id: "elearning", label: "eLearning", detail: "Courses + assignments", href: ELEARNING_URL },
  { id: "galaxy", label: "Galaxy", detail: "Student services", href: GALAXY_URL },
  { id: "dining", label: "Dining", detail: "Open now + menus", section: "campus", campusPanel: "dining" },
  { id: "parking", label: "Parking", detail: "Live garages", section: "campus", campusPanel: "parking" },
  { id: "events", label: "Events", detail: "Discover campus", section: "explore" },
  { id: "transit", label: "Transit", detail: "883 departures", section: "campus", campusPanel: "transit" },
  { id: "library", label: "McDermott", detail: "Library", href: LIBRARY_URL },
  { id: "urec", label: "UREC", detail: "Recreation", href: UREC_URL },
  { id: "ecsw", label: "ECSW", detail: "Directions", href: "https://www.google.com/maps/search/?api=1&query=Engineering%20and%20Computer%20Science%20West%2C%20UT%20Dallas" },
];

function initialHomePreferences(): UtdHomePreferences {
  if (typeof window === "undefined") return DEFAULT_UTD_HOME_PREFERENCES;
  return readUtdHomePreferences(profileLocalStorage());
}

function initialHomeUsage() {
  if (typeof window === "undefined") return {};
  return readUtdHomeUsage(profileLocalStorage());
}

function readAddedEvents(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const parsed = JSON.parse(profileLocalStorage().getItem(ADDED_EVENTS_KEY) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : []);
  } catch {
    return new Set();
  }
}

function saveAddedEvents(ids: Set<string>): void {
  try {
    profileLocalStorage().setItem(ADDED_EVENTS_KEY, JSON.stringify([...ids].slice(-500)));
  } catch {
    // LifeOS remains authoritative even when the convenience cache is unavailable.
  }
}

function eventNotes(event: UtdEventCandidate): string {
  return [
    event.location ? `Location: ${event.location}` : "",
    event.description?.slice(0, 1_800) ?? "",
    `UT Dallas source: ${event.url}`,
  ].filter(Boolean).join("\n\n");
}

function integrationCommand(event: UtdEventCandidate, academic = false): LifeOSCommand {
  return {
    schemaVersion: 1,
    id: `${academic ? "utd-academic" : "utd-event"}:${event.externalId}`,
    receivedAt: new Date().toISOString(),
    input: { modality: "external", text: `Add UT Dallas ${academic ? "academic date" : "event"}: ${event.title}` },
    source: {
      clientId: "lifeos-utd-campus",
      clientKind: "integration",
      implementation: academic ? "utd-academic-calendar" : "utd-comet-calendar",
    },
    intent: {
      kind: "create_event",
      event: {
        title: event.title,
        start: event.start,
        end: event.end,
        category: academic ? "UT Dallas Academic" : "UT Dallas",
        schedulingType: "fixed",
        notes: eventNotes(event),
      },
    },
    interpretation: {
      summary: `Add “${event.title}” to LifeOS.`,
      extracted: [
        { path: "event.externalId", value: event.externalId },
        { path: "event.sourceUrl", value: event.url },
      ],
      missing: [],
      clarifications: [],
    },
  };
}

function eventTime(event: UtdEventCandidate): string {
  const start = new Date(event.start);
  if (event.allDay) return start.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  return `${start.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} · ${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

function facilitySummary(status: UtdFacilityStatus | null | undefined): string {
  if (!status || status.open === null) return "Hours unavailable";
  if (status.open) return status.closesAt ? `Open until ${status.closesAt}` : "Open now";
  if (status.opensAt) return `Opens ${status.opensAt}`;
  return "Closed now";
}

function permitTotals(garage: UtdParkingGarage): Array<[string, number]> {
  const totals = new Map<string, number>();
  for (const space of garage.spaces) {
    const label = space.permit.replace(/\s+Permit$/i, "").replace(/Pay-By-Space/i, "Metered");
    totals.set(label, (totals.get(label) ?? 0) + space.available);
  }
  return [...totals.entries()].sort((left, right) => right[1] - left[1]);
}

function directionsUrl(destination: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${destination}, University of Texas at Dallas, Richardson TX`)}`;
}

function relativeCommitment(start: string, end: string, now: Date): string {
  const startMs = Date.parse(start);
  const endMs = Date.parse(end);
  const nowMs = now.getTime();
  if (startMs <= nowMs && endMs > nowMs) return "Now";
  const minutes = Math.max(0, Math.round((startMs - nowMs) / 60_000));
  if (minutes < 60) return `In ${minutes} min`;
  if (minutes < 24 * 60) return `In ${Math.round(minutes / 60)} hr`;
  return new Date(start).toLocaleDateString(undefined, { weekday: "short" });
}

function commitmentTime(start: string): string {
  const date = new Date(start);
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function campusClockMinutes(now: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return Number(values.hour ?? 0) * 60 + Number(values.minute ?? 0);
}

function parseDiningClock(value: string): number | null {
  const match = value.trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?$/);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  if (hour < 1 || hour > 12 || minute > 59) return null;
  hour %= 12;
  if (match[3] === "p") hour += 12;
  return hour * 60 + minute;
}

function compactDiningTime(value: string): string {
  const match = value.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?$/i);
  if (!match) return value.trim();
  const minute = match[2] && match[2] !== "00" ? `:${match[2]}` : "";
  return `${Number(match[1])}${minute} ${match[3].toUpperCase()}M`;
}

function ActionTile({ href, label, detail, icon, onClick }: {
  href?: string;
  label: string;
  detail: string;
  icon: ReactNode;
  onClick?: () => void;
}) {
  const content = <>
    <span className={styles.actionIcon}>{icon}</span>
    <span className={styles.actionCopy}><strong>{label}</strong><small>{detail}</small></span>
    <ChevronRight aria-hidden="true" size={14} />
  </>;
  return href
    ? <a className={styles.actionTile} href={href} target="_blank" rel="noreferrer">{content}</a>
    : <button className={styles.actionTile} type="button" onClick={onClick}>{content}</button>;
}

function StatusCard({ label, value, detail, icon, onClick, href, live }: {
  label: string;
  value: string;
  detail: string;
  icon: ReactNode;
  onClick?: () => void;
  href?: string;
  live?: boolean;
}) {
  const content = <>
    <div className={styles.statusTop}>
      <span className={styles.statusIcon}>{icon}</span>
      {live && <span className={styles.liveDot}>Live</span>}
    </div>
    <span className={styles.statusLabel}>{label}</span>
    <strong>{value}</strong>
    <small>{detail}</small>
  </>;
  return href
    ? <a className={styles.statusCard} href={href} target="_blank" rel="noreferrer" onClick={onClick}>{content}</a>
    : <button className={styles.statusCard} type="button" onClick={onClick}>{content}</button>;
}

export function UtdHub({ preferences, onChangePreferences }: UtdHubProps) {
  const [section, setSection] = useState<UtdSection>("home");
  const [campusPanel, setCampusPanel] = useState<CampusPanel>("overview");
  const [campus, setCampus] = useState<CampusStatusResponse>({});
  const [dining, setDining] = useState<UtdDiningLocation[]>([]);
  const [diningSchedule, setDiningSchedule] = useState<UtdDiningDaySchedule[]>([]);
  const [diningLoaded, setDiningLoaded] = useState(false);
  const [diningUnavailable, setDiningUnavailable] = useState(false);
  const [diningMessage, setDiningMessage] = useState<string | null>(null);
  const [events, setEvents] = useState<UtdEventCandidate[]>([]);
  const [eventsLoaded, setEventsLoaded] = useState(false);
  const [eventsUnavailable, setEventsUnavailable] = useState(false);
  const [transit, setTransit] = useState<TransitResponse | null>(null);
  const [lifeSnapshot, setLifeSnapshot] = useState<LifeOSSnapshot | null>(null);
  const [lifeContextLoaded, setLifeContextLoaded] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<string>>(readAddedEvents);
  const [refreshToken, setRefreshToken] = useState(0);
  const [showSources, setShowSources] = useState(false);
  const [showHomeEditor, setShowHomeEditor] = useState(false);
  const [homePreferences, setHomePreferences] = useState<UtdHomePreferences>(initialHomePreferences);
  const [homeUsage, setHomeUsage] = useState(initialHomeUsage);

  const enabled = useCallback((id: string) => preferences.enabled && preferences.sourceIds.includes(id), [preferences.enabled, preferences.sourceIds]);
  const eventSourceIds = useMemo(() => UTD_INTEGRATIONS
    .filter((item) => enabled(item.id) && item.kind === "events" && item.availability === "live")
    .map((item) => item.id), [enabled]);
  const eventSourceKey = eventSourceIds.join("|");
  const diningEnabled = enabled("dining");
  const parkingEnabled = enabled("parking");
  const libraryEnabled = enabled("library-hours");
  const recreationEnabled = enabled("urec-hours");
  const campusStatusEnabled = parkingEnabled || libraryEnabled || recreationEnabled;
  const transitEnabled = enabled("transit");
  const mapEnabled = enabled("campus-map");
  const academicEnabled = enabled("academic-calendar");
  const activityCenter = campus.recreation?.find((item) => item.id === "activity-center") ?? null;
  const reportedSpaces = campus.parking?.reduce((sum, garage) => sum + garage.available, 0) ?? 0;
  const preferredGarage = campus.parking?.find((garage) => garage.id === "PS3") ?? campus.parking?.slice().sort((a, b) => b.available - a.available)[0];
  const preferredTransit = transit?.routes?.find((route) => route.id === "883-west") ?? transit?.routes?.[0];
  const academicEvents = useMemo(() => events.filter((event) => event.sourceIds.includes("academic-calendar")), [events]);
  const compactEventRows = events.filter((event) => !event.sourceIds.includes("academic-calendar")).slice(0, 3);
  const publicSources = UTD_INTEGRATIONS.filter((source) => source.availability !== "requires-netid");
  const nextCommitment = useMemo(() => lifeSnapshot ? nextUtdLifeCommitment(lifeSnapshot, now) : null, [lifeSnapshot, now]);
  const visibleModules = homePreferences.moduleOrder.filter((id) => !homePreferences.hiddenModules.includes(id));
  const mobileAnswerModules = rankUtdHomeModules(homePreferences, homeUsage, 5);
  const favoriteDefinitions = homePreferences.favorites
    .map((id) => FAVORITES.find((favorite) => favorite.id === id))
    .filter((favorite): favorite is FavoriteDefinition => Boolean(favorite));
  const diningHallWest = dining.find((location) => /dining hall west/i.test(location.venue)) ?? null;
  const dallasWeekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    weekday: "long",
  }).format(now).toLowerCase();
  const diningHallSchedule = diningSchedule
    .find((day) => day.id === dallasWeekday)
    ?.items.find((item) => /dining hall west/i.test(item.venue));
  const diningNowMinutes = campusClockMinutes(now);
  const activeDiningWindow = diningHallSchedule?.windows.find((window) => isDiningServiceWindowOpen(window, diningNowMinutes));
  const nextDiningWindow = diningHallSchedule?.windows.find((window) => {
    const [start] = window.split(/\s*[–—-]\s*/);
    const startMinutes = parseDiningClock(start ?? "");
    return startMinutes !== null && startMinutes > diningNowMinutes;
  });
  const activeDiningEnd = activeDiningWindow?.split(/\s*[–—-]\s*/)[1];
  const nextDiningStart = nextDiningWindow?.split(/\s*[–—-]\s*/)[0];
  const diningHallStatus = !diningEnabled
    ? "Off"
    : !diningLoaded
      ? "Checking…"
      : diningUnavailable
        ? "Unavailable"
        : activeDiningEnd
          ? `Open until ${compactDiningTime(activeDiningEnd)}`
          : nextDiningStart
            ? `Opens ${compactDiningTime(nextDiningStart)}`
            : diningHallWest?.open
              ? "Open now"
              : "Closed today";

  const noteHomeUse = useCallback((id: UtdHomeModuleId) => {
    setHomeUsage(recordUtdHomeUsage(profileLocalStorage(), id));
  }, []);

  const selectCampusPanel = useCallback((panel: CampusPanel) => {
    if (panel === "dining") noteHomeUse("dining");
    if (panel === "parking") noteHomeUse("parking");
    if (panel === "transit") noteHomeUse("transit");
    setCampusPanel(panel);
  }, [noteHomeUse]);

  const openCampus = useCallback((panel: CampusPanel = "overview") => {
    selectCampusPanel(panel);
    setSection("campus");
  }, [selectCampusPanel]);

  const updateHomePreferences = useCallback((next: UtdHomePreferences) => {
    const saved = saveUtdHomePreferences(profileLocalStorage(), next);
    setHomePreferences(saved);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const repository = new WorkerLifeOSRepository();
    const load = () => {
      void repository.getSnapshot()
        .then((snapshot) => {
          if (!cancelled) setLifeSnapshot(snapshot);
        })
        .catch(() => undefined)
        .finally(() => {
          if (!cancelled) setLifeContextLoaded(true);
        });
    };
    load();
    window.addEventListener("pageshow", load);
    return () => {
      cancelled = true;
      window.removeEventListener("pageshow", load);
    };
  }, [refreshToken]);

  useEffect(() => {
    if (!campusStatusEnabled) return;
    const controller = new AbortController();
    void fetch("/api/integrations/utd/campus-status", { signal: controller.signal, cache: "no-store" })
      .then((response) => response.json() as Promise<CampusStatusResponse>)
      .then((body) => { if (!controller.signal.aborted) setCampus(body); })
      .catch(() => { if (!controller.signal.aborted) setCampus({}); });
    return () => controller.abort();
  }, [campusStatusEnabled, refreshToken]);

  useEffect(() => {
    if (!diningEnabled) return;
    const controller = new AbortController();
    void fetch("/api/integrations/utd/dining", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as DiningResponse;
        if (!response.ok) throw new Error();
        return body;
      })
      .then((body) => {
        if (controller.signal.aborted) return;
        setDining(body.openNow ?? []);
        setDiningSchedule(body.schedule ?? []);
        setDiningUnavailable(body.unavailable === true);
        setDiningMessage(body.message ?? null);
        setDiningLoaded(true);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setDining([]);
        setDiningSchedule([]);
        setDiningUnavailable(true);
        setDiningMessage("Live dining data could not be loaded.");
        setDiningLoaded(true);
      });
    return () => controller.abort();
  }, [diningEnabled, refreshToken]);

  useEffect(() => {
    if (!eventSourceKey) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ days: "120" });
    eventSourceIds.forEach((id) => params.append("source", id));
    void fetch(`/api/integrations/utd/events?${params}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as EventResponse;
        if (!response.ok) throw new Error();
        return body;
      })
      .then((body) => {
        if (controller.signal.aborted) return;
        setEvents(body.events ?? []);
        setEventsUnavailable(body.unavailable === true);
        setEventsLoaded(true);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setEvents([]);
        setEventsUnavailable(true);
        setEventsLoaded(true);
      });
    return () => controller.abort();
  }, [eventSourceIds, eventSourceKey, refreshToken]);

  useEffect(() => {
    if (!transitEnabled) return;
    const controller = new AbortController();
    void fetch("/api/integrations/utd/transit", { signal: controller.signal, cache: "no-store" })
      .then((response) => response.json() as Promise<TransitResponse>)
      .then((body) => { if (!controller.signal.aborted) setTransit(body); })
      .catch(() => { if (!controller.signal.aborted) setTransit({ unavailable: true, message: "Transit schedule could not be loaded." }); });
    return () => controller.abort();
  }, [refreshToken, transitEnabled]);

  const addEvent = useCallback(async (event: UtdEventCandidate, academic = false) => {
    if (adding) return;
    setAdding(event.externalId);
    try {
      const proposal = await requestLifeChangeProposal(integrationCommand(event, academic));
      await requestApplyLifeChangeProposal(proposal.id);
      setAdded((current) => {
        const next = new Set(current);
        next.add(event.externalId);
        saveAddedEvents(next);
        return next;
      });
      window.dispatchEvent(new Event("pageshow"));
    } finally {
      setAdding(null);
    }
  }, [adding]);

  const renderHomeModule = (id: UtdHomeModuleId) => {
    if (id === "dining") return <StatusCard key={id} label="Dining" value={diningEnabled ? diningLoaded ? `${dining.length} open` : "Loading" : "Off"} detail={dining[0]?.name ?? (diningUnavailable ? "Sources unavailable" : "Locations + menus")} icon={<Utensils size={17} />} onClick={() => openCampus("dining")} live={diningEnabled && diningLoaded && !diningUnavailable} />;
    if (id === "parking") return <StatusCard key={id} label="Parking" value={!parkingEnabled ? "Off" : preferredGarage ? `${preferredGarage.id} · ${preferredGarage.available}` : "Checking"} detail={preferredGarage ? "reported open spaces" : "PS1 · PS3 · PS4"} icon={<Car size={17} />} onClick={() => openCampus("parking")} live={parkingEnabled && campus.sources?.parking?.available} />;
    if (id === "transit") return <StatusCard key={id} label="Transit" value={!transitEnabled ? "Off" : preferredTransit?.nextDepartures?.[0] ?? "Checking"} detail={preferredTransit?.label ?? "Route 883"} icon={<Bus size={17} />} onClick={() => openCampus("transit")} live={transitEnabled && Boolean(preferredTransit?.nextDepartures?.length)} />;
    if (id === "library") return <StatusCard key={id} label="McDermott" value={!libraryEnabled ? "Off" : facilitySummary(campus.library)} detail={campus.library?.hoursToday ?? "Official library"} icon={<BookOpen size={17} />} href={LIBRARY_URL} onClick={() => noteHomeUse("library")} live={libraryEnabled && campus.sources?.library?.available} />;
    return <StatusCard key={id} label="Activity Center" value={!recreationEnabled ? "Off" : facilitySummary(activityCenter)} detail={activityCenter?.hoursToday ?? "Official UREC"} icon={<Dumbbell size={17} />} href={UREC_URL} onClick={() => noteHomeUse("recreation")} live={recreationEnabled && campus.sources?.recreation?.available} />;
  };

  const openFavorite = (favorite: FavoriteDefinition) => {
    if (favorite.campusPanel) openCampus(favorite.campusPanel);
    else if (favorite.section) setSection(favorite.section);
  };

  return (
    <div className={styles.app} data-lifeos-utd-app-layer="true">
      <header className={styles.appHeader}>
        <div className={styles.brandRow}>
          <div className={styles.brandMark}>UTD</div>
          <div className={styles.brandCopy}><span>Campus</span><h1>UT Dallas</h1></div>
        </div>
        <div className={styles.headerActions}>
          <a href={CAMPUS_MAP_URL} target="_blank" rel="noreferrer" aria-label="Open campus map"><MapPin size={17} /></a>
          <button type="button" onClick={() => setRefreshToken((value) => value + 1)} aria-label="Refresh campus data"><RefreshCw size={17} /></button>
          <button type="button" onClick={() => setShowSources(true)} aria-label="Customize UTD sources"><Settings size={17} /></button>
        </div>
      </header>

      <nav className={styles.segmented} aria-label="UT Dallas campus sections">
        {([ ["home", "My UTD"], ["explore", "Explore"], ["campus", "Campus"], ["academics", "Academics"] ] as Array<[UtdSection, string]>).map(([id, label]) => (
          <button key={id} type="button" data-active={section === id} onClick={() => setSection(id)}>{label}</button>
        ))}
      </nav>

      {section === "home" && <main className={styles.homeView}>
        <section className={homeStyles.mobileCampusNow} aria-label="UT Dallas quick answers">
          <div className={homeStyles.mobileAnswerList}>
            {mobileAnswerModules.map((id) => {
              if (id === "dining") return <button key={id} type="button" onClick={() => openCampus("dining")}><strong>Dining Hall West</strong><span>{diningHallStatus}</span></button>;
              if (id === "parking") return <button key={id} type="button" onClick={() => openCampus("parking")}><strong>{preferredGarage ? preferredGarage.id + " Parking" : "Parking"}</strong><span>{!parkingEnabled ? "Off" : preferredGarage ? preferredGarage.available + " spaces" : "Checking…"}</span></button>;
              if (id === "transit") return <button key={id} type="button" onClick={() => openCampus("transit")}><strong>Route 883</strong><span>{!transitEnabled ? "Off" : preferredTransit?.nextDepartures?.[0] ? "Next " + preferredTransit.nextDepartures[0] : "Checking…"}</span></button>;
              if (id === "recreation") return <a key={id} href={UREC_URL} target="_blank" rel="noreferrer" onClick={() => noteHomeUse("recreation")}><strong>Activity Center</strong><span>{!recreationEnabled ? "Off" : facilitySummary(activityCenter)}</span></a>;
              return <a key={id} href={LIBRARY_URL} target="_blank" rel="noreferrer" onClick={() => noteHomeUse("library")}><strong>McDermott Library</strong><span>{!libraryEnabled ? "Off" : facilitySummary(campus.library)}</span></a>;
            })}
          </div>
        </section>

        <section className={`${homeStyles.homeIntro} ${homeStyles.desktopHomeOnly}`}>
          <div><span className={styles.sectionEyebrow}>My UTD</span><h2>Your campus, around your day.</h2><p>LifeOS puts what matters next above the directory stuff UTD already does well.</p></div>
          <button type="button" onClick={() => setShowHomeEditor(true)}><Pencil size={13} /> Edit Home</button>
        </section>

        <section className={`${homeStyles.nextCard} ${homeStyles.desktopHomeOnly}`} aria-label="Next LifeOS commitment">
          <div className={homeStyles.nextCopy}>
            <span>Next in LifeOS</span>
            {!lifeContextLoaded ? <strong>Checking your day…</strong> : nextCommitment ? <>
              <strong>{nextCommitment.title}</strong>
              <p>{commitmentTime(nextCommitment.start)}{nextCommitment.location ? ` · ${nextCommitment.location}` : ""}</p>
            </> : <><strong>Nothing scheduled next</strong><p>Your next event or planned work session will show here.</p></>}
          </div>
          {nextCommitment && <div className={homeStyles.nextWhen} data-now={relativeCommitment(nextCommitment.start, nextCommitment.end, now) === "Now"}>{relativeCommitment(nextCommitment.start, nextCommitment.end, now)}</div>}
        </section>

        <section className={`${styles.moduleSection} ${homeStyles.desktopHomeOnly}`}>
          <div className={styles.sectionHeader}><div><span className={styles.sectionEyebrow}>Right now</span><h2>Campus at a glance</h2></div><button type="button" onClick={() => setShowHomeEditor(true)}>Customize</button></div>
          <div className={`${styles.statusGrid} ${homeStyles.glanceGrid}`}>{visibleModules.map(renderHomeModule)}</div>
        </section>

        <section className={`${styles.moduleSection} ${homeStyles.desktopHomeOnly}`}>
          <div className={styles.sectionHeader}><div><span className={styles.sectionEyebrow}>Favorites</span><h2>One tap away</h2></div></div>
          <div className={homeStyles.favoritesRow}>
            {favoriteDefinitions.map((favorite) => favorite.href
              ? <a key={favorite.id} href={favorite.href} target="_blank" rel="noreferrer"><strong>{favorite.label}</strong><small>{favorite.detail}</small></a>
              : <button key={favorite.id} type="button" onClick={() => openFavorite(favorite)}><strong>{favorite.label}</strong><small>{favorite.detail}</small></button>)}
            {favoriteDefinitions.length === 0 && <button type="button" onClick={() => setShowHomeEditor(true)}><strong>Add favorites</strong><small>Choose the UTD tools you actually use</small></button>}
          </div>
        </section>

        <section className={`${styles.moduleSection} ${homeStyles.desktopHomeOnly}`}>
          <div className={styles.sectionHeader}><div><span className={styles.sectionEyebrow}>Coming up</span><h2>Worth knowing about</h2></div><button type="button" onClick={() => setSection("explore")}>Explore</button></div>
          <div className={styles.compactEvents}>
            {!eventsLoaded && eventSourceKey ? <p className={styles.emptyState}>Loading campus events…</p> : eventsUnavailable ? <p className={styles.emptyState}>Campus events are temporarily unavailable.</p> : compactEventRows.length === 0 ? <p className={styles.emptyState}>No upcoming events from your enabled sources.</p> : compactEventRows.map((event) => (
              <article key={event.externalId}>
                <span>{eventTime(event)}</span>
                <div><strong>{event.title}</strong><small>{event.location || "UT Dallas"}</small></div>
                <button type="button" disabled={added.has(event.externalId) || adding === event.externalId} onClick={() => void addEvent(event)}>{added.has(event.externalId) ? "Added" : adding === event.externalId ? "Adding" : "Add"}</button>
              </article>
            ))}
          </div>
        </section>
      </main>}

      {section === "explore" && <main className={styles.sectionView}>
        <div className={styles.viewTitle}><div><span className={styles.sectionEyebrow}>Explore</span><h2>Campus events</h2></div><p>Browse enabled Comet Calendar sources, then add only the events you actually want in LifeOS.</p></div>
        <div className={styles.eventList}>
          {!eventSourceKey ? <p className={styles.emptyState}>Turn on an event source to see campus events.</p> : !eventsLoaded ? <p className={styles.emptyState}>Loading campus events…</p> : eventsUnavailable ? <p className={styles.emptyState}>Comet Calendar is temporarily unavailable.</p> : events.filter((event) => !event.sourceIds.includes("academic-calendar")).slice(0, 24).map((event) => (
            <article key={event.externalId}>
              <div className={styles.eventDate}>{eventTime(event)}</div>
              <div className={styles.eventBody}><strong>{event.title}</strong><small>{event.location || "UT Dallas"}</small></div>
              <div className={styles.eventActions}><button type="button" disabled={added.has(event.externalId) || adding === event.externalId} onClick={() => void addEvent(event)}>{added.has(event.externalId) ? "Added" : adding === event.externalId ? "Adding…" : "Add"}</button><a href={event.url} target="_blank" rel="noreferrer" aria-label={`Open ${event.title}`}><ExternalLink size={14} /></a></div>
            </article>
          ))}
        </div>
      </main>}

      {section === "campus" && <main className={styles.sectionView}>
        <div className={styles.viewTitle}><div><span className={styles.sectionEyebrow}>Campus</span><h2>{campusPanel === "overview" ? "Get around + get things done" : campusPanel === "dining" ? "Dining" : campusPanel === "parking" ? "Parking" : "Transit"}</h2></div><p>LifeOS keeps the fast answers here and leaves full university tools one tap away.</p></div>
        <nav className={homeStyles.campusSubnav} aria-label="Campus utilities">
          {([ ["overview", "Overview"], ["dining", "Dining"], ["parking", "Parking"], ["transit", "Transit"] ] as Array<[CampusPanel, string]>).map(([id, label]) => <button key={id} type="button" data-active={campusPanel === id} onClick={() => selectCampusPanel(id)}>{label}</button>)}
        </nav>

        {campusPanel === "overview" && <>
          <section className={`${styles.statusGrid} ${homeStyles.campusOverviewGrid}`}>
            <StatusCard label="Dining" value={diningEnabled ? diningLoaded ? `${dining.length} open` : "Loading" : "Off"} detail={dining[0]?.name ?? "Menus + hours"} icon={<Utensils size={17} />} onClick={() => selectCampusPanel("dining")} live={diningEnabled && diningLoaded && !diningUnavailable} />
            <StatusCard label="Parking" value={!parkingEnabled ? "Off" : preferredGarage ? `${preferredGarage.id} · ${preferredGarage.available}` : "Checking"} detail="Live garage availability" icon={<Car size={17} />} onClick={() => selectCampusPanel("parking")} live={parkingEnabled && campus.sources?.parking?.available} />
            <StatusCard label="McDermott" value={!libraryEnabled ? "Off" : facilitySummary(campus.library)} detail={campus.library?.hoursToday ?? "Library"} icon={<BookOpen size={17} />} href={LIBRARY_URL} onClick={() => noteHomeUse("library")} live={libraryEnabled && campus.sources?.library?.available} />
            <StatusCard label="Activity Center" value={!recreationEnabled ? "Off" : facilitySummary(activityCenter)} detail={activityCenter?.hoursToday ?? "UREC"} icon={<Dumbbell size={17} />} href={UREC_URL} onClick={() => noteHomeUse("recreation")} live={recreationEnabled && campus.sources?.recreation?.available} />
          </section>
          <section className={styles.moduleSection}>
            <div className={styles.sectionHeader}><div><span className={styles.sectionEyebrow}>Map</span><h2>Quick destinations</h2></div><a className={styles.inlineOfficialLink} href={CAMPUS_MAP_URL} target="_blank" rel="noreferrer">Full UTD map <ExternalLink size={11} /></a></div>
            {!mapEnabled ? <p className={styles.emptyState}>Campus Map is turned off in UTD sources.</p> : <div className={styles.destinationGrid}>{DESTINATIONS.map(([code, name]) => <a key={code} href={directionsUrl(name)} target="_blank" rel="noreferrer"><span>{code}</span><strong>{name}</strong><ChevronRight size={14} /></a>)}</div>}
          </section>
          <button className={homeStyles.mobileSettingsLink} type="button" onClick={() => setShowSources(true)}>UTD settings</button>
        </>}

        {campusPanel === "dining" && <UtdDiningPanel className={styles.diningShell} enabled={diningEnabled} loaded={diningLoaded} unavailable={diningUnavailable} message={diningMessage} locations={dining} />}

        {campusPanel === "parking" && (!parkingEnabled ? <p className={styles.emptyState}>Parking is turned off in UTD sources.</p> : <>
          <div className={styles.parkingSummary}><strong>{campus.parking?.length ? reportedSpaces.toLocaleString() : "—"}</strong><span>reported open spaces across campus garages</span><a href={PARKING_URL} target="_blank" rel="noreferrer">Official parking <ExternalLink size={12} /></a></div>
          <div className={styles.garageGrid}>{(campus.parking ?? []).map((garage) => <article className={styles.garageCard} key={garage.id}><div className={styles.garageHeader}><div><span>Parking Structure</span><strong>{garage.id}</strong></div><b>{garage.available}</b></div><div className={styles.permitList}>{permitTotals(garage).map(([permit, count]) => <div key={permit}><span>{permit}</span><strong>{count}</strong></div>)}</div>{garage.lastChecked && <small>UTD last checked {garage.lastChecked}</small>}</article>)}</div>
        </>)}

        {campusPanel === "transit" && <section className={styles.moduleSection}>
          <div className={styles.sectionHeader}><div><span className={styles.sectionEyebrow}>Comet Cruiser</span><h2>Next scheduled departures</h2></div><a className={styles.inlineOfficialLink} href={DART_883_URL} target="_blank" rel="noreferrer">DART route <ExternalLink size={11} /></a></div>
          {!transitEnabled ? <p className={styles.emptyState}>Transit is turned off in UTD sources.</p> : !transit ? <p className={styles.emptyState}>Loading the published schedule…</p> : transit.unavailable ? <p className={styles.emptyState}>{transit.message ?? "Transit schedule is unavailable."}</p> : <div className={styles.transitGrid}>{(transit.routes ?? []).map((route) => <article key={route.id} className={styles.transitCard}><span>{route.label}</span><strong>{route.nextDepartures?.[0] ?? "No more today"}</strong><small>{route.serviceWindow}</small><div>{route.nextDepartures?.slice(1, 4).map((time) => <b key={time}>{time}</b>)}</div></article>)}</div>}
          <div className={styles.utilityLinks}><a href={CRUISER_URL} target="_blank" rel="noreferrer">UTD transit</a><a href={DART_883_URL} target="_blank" rel="noreferrer">DART 883</a></div>
        </section>}
      </main>}

      {section === "academics" && <main className={styles.sectionView}>
        <div className={styles.viewTitle}><div><span className={styles.sectionEyebrow}>Academics</span><h2>Quick launch + important dates</h2></div><p>Detailed academic tools stay on UTD’s official sites. LifeOS only keeps schedule-relevant dates close.</p></div>
        <section className={styles.moduleSection}>
          <div className={styles.sectionHeader}><div><span className={styles.sectionEyebrow}>Official tools</span><h2>Open the real thing</h2></div></div>
          <div className={styles.actionGrid}>
            <ActionTile href={COURSEBOOK_URL} label="CourseBook" detail="Classes, syllabi + evaluations" icon={<GraduationCap size={17} />} />
            <ActionTile href={ACADEMIC_CALENDAR_URL} label="Academic Calendar" detail="Semester dates + deadlines" icon={<CalendarDays size={17} />} />
            <ActionTile href={REGISTRAR_URL} label="Registrar" detail="Registration + records" icon={<CalendarDays size={17} />} />
            <ActionTile href={CATALOG_URL} label="Catalog" detail="Degrees + prerequisites" icon={<BookOpen size={17} />} />
            <ActionTile href={ELEARNING_URL} label="eLearning" detail="Courses + assignments" icon={<School size={17} />} />
            <ActionTile href={GALAXY_URL} label="Galaxy / Orion" detail="Student center" icon={<School size={17} />} />
          </div>
        </section>
        <section className={styles.moduleSection}>
          <div className={styles.sectionHeader}><div><span className={styles.sectionEyebrow}>LifeOS useful</span><h2>Upcoming academic dates</h2></div><a className={styles.inlineOfficialLink} href={ACADEMIC_CALENDAR_URL} target="_blank" rel="noreferrer">Full calendar <ExternalLink size={11} /></a></div>
          {!academicEnabled ? <p className={styles.emptyState}>Academic deadlines are turned off in UTD sources.</p> : !eventsLoaded ? <p className={styles.emptyState}>Loading academic dates…</p> : <div className={styles.eventList}>{academicEvents.slice(0, 12).map((event) => <article key={event.externalId}><div className={styles.eventDate}>{eventTime(event)}</div><div className={styles.eventBody}><strong>{event.title}</strong><small>UT Dallas academic calendar</small></div><div className={styles.eventActions}><button type="button" disabled={added.has(event.externalId) || adding === event.externalId} onClick={() => void addEvent(event, true)}>{added.has(event.externalId) ? "Added" : adding === event.externalId ? "Adding…" : "Add"}</button><a href={event.url} target="_blank" rel="noreferrer" aria-label={`Open ${event.title}`}><ExternalLink size={14} /></a></div></article>)}</div>}
        </section>
        <section className={styles.moduleSection}><div className={styles.essentialsGrid}>
          <ActionTile href="https://studentsuccess.utdallas.edu/" label="Student Success" detail="Tutoring + coaching" icon={<GraduationCap size={17} />} />
          <ActionTile href="https://career.utdallas.edu/" label="Career Center" detail="Jobs + recruiting" icon={<Briefcase size={17} />} />
          <ActionTile href="https://soc.utdallas.edu/" label="Student Orgs" detail="Clubs + organizations" icon={<Users size={17} />} />
          <ActionTile href="https://housing.utdallas.edu/" label="Housing" detail="Housing resources" icon={<Home size={17} />} />
          <ActionTile href="https://www.utdallas.edu/safety/" label="Safety" detail="Alerts + emergency info" icon={<Shield size={17} />} />
          <ActionTile href="https://services.utdallas.edu/bookstore/" label="Bookstore" detail="Books + supplies" icon={<ShoppingBag size={17} />} />
        </div></section>
      </main>}

      {showHomeEditor && <div className={styles.sourceBackdrop} role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) setShowHomeEditor(false); }}>
        <section className={`${styles.sourceSheet} ${homeStyles.editorSheet}`} aria-label="Edit My UTD home">
          <div className={styles.sheetGrabber} />
          <div className={styles.sheetHeader}><div><span className={styles.sectionEyebrow}>Personalize</span><h2>Edit My UTD</h2></div><button type="button" onClick={() => setShowHomeEditor(false)}>Done</button></div>
          <p className={homeStyles.editorLead}>Quick answers adapt to what you use. You can hide items or take over the order anytime.</p>
          <div className={homeStyles.autoRankRow}>
            <span><strong>Automatic order</strong><small>Quietly learns from what you open most</small></span>
            <button type="button" data-active={homePreferences.autoRank} onClick={() => updateHomePreferences({ ...homePreferences, autoRank: !homePreferences.autoRank })}>{homePreferences.autoRank ? "On" : "Off"}</button>
          </div>
          <div className={homeStyles.editorSection}>
            <div className={homeStyles.editorTitle}><strong>Campus at a glance</strong><button type="button" onClick={() => updateHomePreferences({ ...DEFAULT_UTD_HOME_PREFERENCES, favorites: homePreferences.favorites })}>Reset</button></div>
            {homePreferences.moduleOrder.map((id, index) => {
              const hidden = homePreferences.hiddenModules.includes(id);
              return <div className={homeStyles.moduleEditorRow} key={id}><span>{HOME_MODULE_LABELS[id]}</span><div><button type="button" aria-label={`Move ${HOME_MODULE_LABELS[id]} up`} disabled={index === 0} onClick={() => updateHomePreferences({ ...moveUtdHomeModule(homePreferences, id, -1), autoRank: false })}><ChevronUp size={15} /></button><button type="button" aria-label={`Move ${HOME_MODULE_LABELS[id]} down`} disabled={index === homePreferences.moduleOrder.length - 1} onClick={() => updateHomePreferences({ ...moveUtdHomeModule(homePreferences, id, 1), autoRank: false })}><ChevronDown size={15} /></button><button type="button" aria-label={`${hidden ? "Show" : "Hide"} ${HOME_MODULE_LABELS[id]}`} onClick={() => updateHomePreferences({ ...homePreferences, hiddenModules: hidden ? homePreferences.hiddenModules.filter((item) => item !== id) : [...homePreferences.hiddenModules, id] })}>{hidden ? <EyeOff size={15} /> : <Eye size={15} />}</button></div></div>;
            })}
          </div>
          <div className={homeStyles.editorSection}>
            <div className={homeStyles.editorTitle}><strong>Favorites</strong><small>Up to 8</small></div>
            <div className={homeStyles.favoriteEditorGrid}>{FAVORITES.map((favorite) => {
              const active = homePreferences.favorites.includes(favorite.id);
              return <button key={favorite.id} type="button" data-active={active} onClick={() => updateHomePreferences({ ...homePreferences, favorites: active ? homePreferences.favorites.filter((id) => id !== favorite.id) : [...homePreferences.favorites, favorite.id].slice(0, 8) })}><strong>{favorite.label}</strong><small>{active ? "Pinned" : favorite.detail}</small></button>;
            })}</div>
          </div>
        </section>
      </div>}

      {showSources && <div className={styles.sourceBackdrop} role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) setShowSources(false); }}>
        <section className={styles.sourceSheet} aria-label="Customize UTD sources">
          <div className={styles.sheetGrabber} />
          <div className={styles.sheetHeader}><div><span className={styles.sectionEyebrow}>Customize</span><h2>Campus sources</h2></div><button type="button" onClick={() => setShowSources(false)}>Done</button></div>
          <button className={homeStyles.quickAnswerSettingsLink} type="button" onClick={() => { setShowSources(false); setShowHomeEditor(true); }}><span><strong>Quick answers</strong><small>{homePreferences.autoRank ? "Adapts automatically" : "Manual order"}</small></span><ChevronRight size={15} /></button>
          <div className={styles.sheetActions}><button type="button" onClick={() => onChangePreferences({ ...preferences, sourceIds: [...PUBLIC_UTD_INTEGRATION_IDS] })}>All on</button><button type="button" onClick={() => onChangePreferences({ ...preferences, sourceIds: [] })}>All off</button></div>
          <div className={styles.sourceGrid}>{publicSources.map((source) => {
            const active = preferences.sourceIds.includes(source.id);
            return <button type="button" key={source.id} data-active={active} aria-pressed={active} onClick={() => onChangePreferences(toggleUtdIntegrationSource(preferences, source.id, !active))}><span>{source.name}</span><small>{active ? "On" : "Off"}</small></button>;
          })}</div>
        </section>
      </div>}
    </div>
  );
}
