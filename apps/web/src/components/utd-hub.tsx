"use client";

import type { LifeOSCommand } from "@lifeos/commands";
import {
  BookOpen,
  Briefcase,
  Bus,
  CalendarDays,
  Car,
  ChevronRight,
  Dumbbell,
  ExternalLink,
  GraduationCap,
  Home,
  MapPin,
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
import type { UtdDiningLocation } from "@/lib/integrations/utd/dining";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import {
  PUBLIC_UTD_INTEGRATION_IDS,
  toggleUtdIntegrationSource,
  type UtdIntegrationPreferences,
} from "@/lib/integrations/utd/preferences";
import { UTD_INTEGRATIONS } from "@/lib/integrations/utd/registry";
import type { UtdTransitSnapshot } from "@/lib/integrations/utd/transit";
import { UtdDiningPanel } from "./utd-dining-panel";
import styles from "./utd-app-layer.module.css";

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

type UtdSection = "home" | "dining" | "parking" | "events" | "campus" | "academics";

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

const DESTINATIONS = [
  ["SU", "Student Union"],
  ["ECSW", "Engineering & Computer Science West"],
  ["ECSS", "Engineering & Computer Science South"],
  ["JSOM", "Naveen Jindal School of Management"],
  ["MC", "Eugene McDermott Library"],
  ["AB", "Activity Center"],
] as const;

function readAddedEvents(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const parsed = JSON.parse(window.localStorage.getItem(ADDED_EVENTS_KEY) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : []);
  } catch {
    return new Set();
  }
}

function saveAddedEvents(ids: Set<string>): void {
  try {
    window.localStorage.setItem(ADDED_EVENTS_KEY, JSON.stringify([...ids].slice(-500)));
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
    ? <a className={styles.statusCard} href={href} target="_blank" rel="noreferrer">{content}</a>
    : <button className={styles.statusCard} type="button" onClick={onClick}>{content}</button>;
}

export function UtdHub({ preferences, onChangePreferences }: UtdHubProps) {
  const [section, setSection] = useState<UtdSection>("home");
  const [campus, setCampus] = useState<CampusStatusResponse>({});
  const [dining, setDining] = useState<UtdDiningLocation[]>([]);
  const [diningLoaded, setDiningLoaded] = useState(false);
  const [diningUnavailable, setDiningUnavailable] = useState(false);
  const [diningMessage, setDiningMessage] = useState<string | null>(null);
  const [events, setEvents] = useState<UtdEventCandidate[]>([]);
  const [eventsLoaded, setEventsLoaded] = useState(false);
  const [eventsUnavailable, setEventsUnavailable] = useState(false);
  const [transit, setTransit] = useState<TransitResponse | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<string>>(readAddedEvents);
  const [refreshToken, setRefreshToken] = useState(0);
  const [showSources, setShowSources] = useState(false);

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
  const academicEvents = useMemo(() => events.filter((event) => event.sourceIds.includes("academic-calendar")), [events]);
  const compactEventRows = events.filter((event) => !event.sourceIds.includes("academic-calendar")).slice(0, 3);
  const publicSources = UTD_INTEGRATIONS.filter((source) => source.availability !== "requires-netid");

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
        setDiningUnavailable(body.unavailable === true);
        setDiningMessage(body.message ?? null);
        setDiningLoaded(true);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setDining([]);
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
        {([ ["home", "Home"], ["dining", "Dining"], ["parking", "Parking"], ["events", "Events"], ["campus", "Campus"], ["academics", "Academics"] ] as Array<[UtdSection, string]>).map(([id, label]) => (
          <button key={id} type="button" data-active={section === id} onClick={() => setSection(id)}>{label}</button>
        ))}
      </nav>

      {section === "home" && <main className={styles.homeView}>
        <section className={styles.intro}>
          <div><span className={styles.sectionEyebrow}>My UTD</span><h2>The campus stuff worth checking.</h2><p>LifeOS keeps the live, time-sensitive pieces here and sends deep university tools to their official sites.</p></div>
          <span className={styles.liveBadge}>Opt-in campus</span>
        </section>

        <section className={styles.statusGrid} aria-label="Live campus status">
          <StatusCard label="Dining" value={diningEnabled ? diningLoaded ? `${dining.length} open` : "Loading" : "Off"} detail={diningUnavailable ? "Sources unavailable" : "Locations + menus"} icon={<Utensils size={17} />} onClick={() => setSection("dining")} live={diningEnabled && diningLoaded && !diningUnavailable} />
          <StatusCard label="Parking" value={!parkingEnabled ? "Off" : campus.parking?.length ? `${reportedSpaces} spaces` : "Checking"} detail="PS1 · PS3 · PS4" icon={<Car size={17} />} onClick={() => setSection("parking")} live={parkingEnabled && campus.sources?.parking?.available} />
          <StatusCard label="McDermott" value={!libraryEnabled ? "Off" : facilitySummary(campus.library)} detail={campus.library?.hoursToday ?? "Official library"} icon={<BookOpen size={17} />} href={LIBRARY_URL} live={libraryEnabled && campus.sources?.library?.available} />
          <StatusCard label="Activity Center" value={!recreationEnabled ? "Off" : facilitySummary(activityCenter)} detail={activityCenter?.hoursToday ?? "Official UREC"} icon={<Dumbbell size={17} />} href={UREC_URL} live={recreationEnabled && campus.sources?.recreation?.available} />
        </section>

        <section className={styles.moduleSection}>
          <div className={styles.sectionHeader}><div><span className={styles.sectionEyebrow}>Quick access</span><h2>UTD essentials</h2></div><small>Open the official tool when UTD already does it better</small></div>
          <div className={styles.actionGrid}>
            <ActionTile label="Dining" detail="Open now + menus" icon={<Utensils size={17} />} onClick={() => setSection("dining")} />
            <ActionTile label="Parking" detail="Live garage spaces" icon={<Car size={17} />} onClick={() => setSection("parking")} />
            <ActionTile label="Events" detail="Discover + add" icon={<CalendarDays size={17} />} onClick={() => setSection("events")} />
            <ActionTile label="Campus" detail="Transit + directions" icon={<Bus size={17} />} onClick={() => setSection("campus")} />
            <ActionTile href={COURSEBOOK_URL} label="CourseBook" detail="Classes + syllabi" icon={<GraduationCap size={17} />} />
            <ActionTile href={ELEARNING_URL} label="eLearning" detail="Courses + assignments" icon={<School size={17} />} />
            <ActionTile href={GALAXY_URL} label="Galaxy" detail="Student services" icon={<School size={17} />} />
            <ActionTile href={CAMPUS_MAP_URL} label="Campus Map" detail="Buildings + rooms" icon={<MapPin size={17} />} />
          </div>
        </section>

        <section className={styles.moduleSection}>
          <div className={styles.sectionHeader}><div><span className={styles.sectionEyebrow}>Coming up</span><h2>Events at UTD</h2></div><button type="button" onClick={() => setSection("events")}>See all</button></div>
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

      {section === "dining" && <main className={styles.sectionView}>
        <div className={styles.viewTitle}><div><span className={styles.sectionEyebrow}>Live utility</span><h2>Dining</h2></div><p>Open-now locations and Dine On Campus menus without rebuilding the full dining website.</p></div>
        <UtdDiningPanel className={styles.diningShell} enabled={diningEnabled} loaded={diningLoaded} unavailable={diningUnavailable} message={diningMessage} locations={dining} />
      </main>}

      {section === "parking" && <main className={styles.sectionView}>
        <div className={styles.viewTitle}><div><span className={styles.sectionEyebrow}>Live utility</span><h2>Parking garages</h2></div><p>Fast garage availability here; permits, maps and rules stay on the official UTD site.</p></div>
        {!parkingEnabled ? <p className={styles.emptyState}>Parking is turned off in UTD sources.</p> : <>
          <div className={styles.parkingSummary}><strong>{campus.parking?.length ? reportedSpaces.toLocaleString() : "—"}</strong><span>reported open spaces across campus garages</span><a href={PARKING_URL} target="_blank" rel="noreferrer">Official parking <ExternalLink size={12} /></a></div>
          <div className={styles.garageGrid}>
            {(campus.parking ?? []).map((garage) => <article className={styles.garageCard} key={garage.id}>
              <div className={styles.garageHeader}><div><span>Parking Structure</span><strong>{garage.id}</strong></div><b>{garage.available}</b></div>
              <div className={styles.permitList}>{permitTotals(garage).map(([permit, count]) => <div key={permit}><span>{permit}</span><strong>{count}</strong></div>)}</div>
              {garage.lastChecked && <small>UTD last checked {garage.lastChecked}</small>}
            </article>)}
          </div>
        </>}
      </main>}

      {section === "events" && <main className={styles.sectionView}>
        <div className={styles.viewTitle}><div><span className={styles.sectionEyebrow}>Discover</span><h2>Campus events</h2></div><p>Browse enabled Comet Calendar sources, then add only the events you actually want in LifeOS.</p></div>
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
        <div className={styles.viewTitle}><div><span className={styles.sectionEyebrow}>Get around</span><h2>Campus</h2></div><p>Keep quick transit and directions in LifeOS; use UTD and DART for the full maps and route tools.</p></div>
        <section className={styles.moduleSection}>
          <div className={styles.sectionHeader}><div><span className={styles.sectionEyebrow}>Comet Cruiser</span><h2>Next scheduled departures</h2></div><a className={styles.inlineOfficialLink} href={DART_883_URL} target="_blank" rel="noreferrer">DART route <ExternalLink size={11} /></a></div>
          {!transitEnabled ? <p className={styles.emptyState}>Transit is turned off in UTD sources.</p> : !transit ? <p className={styles.emptyState}>Loading the published schedule…</p> : transit.unavailable ? <p className={styles.emptyState}>{transit.message ?? "Transit schedule is unavailable."}</p> : <div className={styles.transitGrid}>
            {(transit.routes ?? []).map((route) => <article key={route.id} className={styles.transitCard}>
              <span>{route.label}</span><strong>{route.nextDepartures?.[0] ?? "No more today"}</strong><small>{route.serviceWindow}</small>
              <div>{route.nextDepartures?.slice(1, 4).map((time) => <b key={time}>{time}</b>)}</div>
            </article>)}
          </div>}
          <div className={styles.utilityLinks}><a href={CRUISER_URL} target="_blank" rel="noreferrer">UTD transit</a><a href={DART_883_URL} target="_blank" rel="noreferrer">DART 883</a></div>
        </section>
        <section className={styles.moduleSection}>
          <div className={styles.sectionHeader}><div><span className={styles.sectionEyebrow}>Map</span><h2>Quick destinations</h2></div><a className={styles.inlineOfficialLink} href={CAMPUS_MAP_URL} target="_blank" rel="noreferrer">Full UTD map <ExternalLink size={11} /></a></div>
          {!mapEnabled ? <p className={styles.emptyState}>Campus Map is turned off in UTD sources.</p> : <div className={styles.destinationGrid}>{DESTINATIONS.map(([code, name]) => <a key={code} href={directionsUrl(name)} target="_blank" rel="noreferrer"><span>{code}</span><strong>{name}</strong><ChevronRight size={14} /></a>)}</div>}
        </section>
      </main>}

      {section === "academics" && <main className={styles.sectionView}>
        <div className={styles.viewTitle}><div><span className={styles.sectionEyebrow}>Academic hub</span><h2>Academics</h2></div><p>LifeOS shows deadlines that matter to your schedule. Detailed academic tools stay on UTD's official sites.</p></div>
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
          {!academicEnabled ? <p className={styles.emptyState}>Academic deadlines are turned off in UTD sources.</p> : !eventsLoaded ? <p className={styles.emptyState}>Loading academic dates…</p> : <div className={styles.eventList}>{academicEvents.slice(0, 12).map((event) => <article key={event.externalId}><div className={styles.eventDate}>{eventTime(event)}</div><div className={styles.eventBody}><strong>{event.title}</strong><small>UT Dallas academic calendar</small></div><div className={styles.eventActions}><button type="button" disabled={added.has(event.externalId) || adding === event.externalId} onClick={() => void addEvent(event, true)}>{added.has(event.externalId) ? "Added" : adding === event.externalId ? "Adding…" : "Add"}</button><a href={event.url} target="_blank" rel="noreferrer"><ExternalLink size={14} /></a></div></article>)}</div>}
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

      {showSources && <div className={styles.sourceBackdrop} role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) setShowSources(false); }}>
        <section className={styles.sourceSheet} aria-label="Customize UTD sources">
          <div className={styles.sheetGrabber} />
          <div className={styles.sheetHeader}><div><span className={styles.sectionEyebrow}>Customize</span><h2>Campus sources</h2></div><button type="button" onClick={() => setShowSources(false)}>Done</button></div>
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
