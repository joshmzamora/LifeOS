"use client";

import type { LifeOSCommand } from "@lifeos/commands";
import {
  BookOpen,
  CalendarDays,
  ChevronRight,
  ExternalLink,
  GraduationCap,
  MapPin,
  Search,
} from "lucide-react";
import type { FormEvent } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { requestApplyLifeChangeProposal, requestLifeChangeProposal } from "@/lib/commands/life-change-client";
import type { UtdCourseBookClass } from "@/lib/integrations/utd/coursebook";
import { courseBookSearchUrl } from "@/lib/integrations/utd/coursebook";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import {
  loadUtdIntegrationPreferences,
  type UtdIntegrationPreferences,
} from "@/lib/integrations/utd/preferences";
import type { UtdTransitSnapshot } from "@/lib/integrations/utd/transit";
import styles from "./utd-next-tier-layer.module.css";

const ADDED_EVENTS_KEY = "lifeos.utd-added-events.v1";
const ACADEMIC_CALENDAR_URL = "https://www.utdallas.edu/academics/calendar/";
const REGISTRAR_URL = "https://registrar.utdallas.edu/";
const COURSEBOOK_URL = "https://coursebook.utdallas.edu/search";
const CATALOG_URL = "https://catalog.utdallas.edu/2026/undergraduate/home";
const ORION_URL = "https://www.utdallas.edu/galaxy/";
const CAMPUS_MAP_URL = "https://map.utdallas.edu/";
const CRUISER_URL = "https://services.utdallas.edu/transit/cruiser/";
const DART_883_URL = "https://www.dart.org/guide/transit-and-use/bus-routes/bus-route-detail/bus-route-883-utd-comet-cruiser";

type NextTierSection = "campus" | "academics";

interface TransitResponse extends Partial<UtdTransitSnapshot> {
  unavailable?: boolean;
  message?: string;
}

interface AcademicResponse {
  events?: UtdEventCandidate[];
  unavailable?: boolean;
}

interface CourseBookResponse {
  classes?: UtdCourseBookClass[];
  unavailable?: boolean;
  message?: string;
  sourceUrl?: string;
}

const DESTINATIONS = [
  { code: "SU", name: "Student Union", detail: "Dining, services, activities" },
  { code: "ECSW", name: "Engineering & Computer Science West", detail: "Engineering classrooms and labs" },
  { code: "ECSS", name: "Engineering & Computer Science South", detail: "ECS classrooms and offices" },
  { code: "JSOM", name: "Naveen Jindal School of Management", detail: "Management school" },
  { code: "MC", name: "Eugene McDermott Library", detail: "Library and study spaces" },
  { code: "AB", name: "Activity Center", detail: "UREC and recreation" },
  { code: "RH", name: "University Commons", detail: "Residence halls" },
  { code: "SCI", name: "Sciences Building", detail: "Science classrooms and labs" },
] as const;

function initialPreferences(): UtdIntegrationPreferences {
  if (typeof window === "undefined") return { enabled: false, sourceIds: [] };
  return loadUtdIntegrationPreferences(window.localStorage);
}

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
    // The authoritative LifeOS event remains saved even if this convenience cache cannot be written.
  }
}

function academicCommand(event: UtdEventCandidate): LifeOSCommand {
  return {
    schemaVersion: 1,
    id: `utd-academic:${event.externalId}`,
    receivedAt: new Date().toISOString(),
    input: { modality: "external", text: `Add UT Dallas academic date: ${event.title}` },
    source: { clientId: "lifeos-utd-campus", clientKind: "integration", implementation: "utd-academic-calendar" },
    intent: {
      kind: "create_event",
      event: {
        title: event.title,
        start: event.start,
        end: event.end,
        category: "UT Dallas Academic",
        schedulingType: "fixed",
        notes: `Official UT Dallas academic calendar: ${event.url}`,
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

function dateLabel(event: UtdEventCandidate): string {
  const date = new Date(event.start);
  return date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

function directionsUrl(destination: string): string {
  const query = encodeURIComponent(`${destination}, University of Texas at Dallas, Richardson TX`);
  return `https://www.google.com/maps/search/?api=1&query=${query}`;
}

function sourceEnabled(preferences: UtdIntegrationPreferences, id: string): boolean {
  return preferences.enabled && preferences.sourceIds.includes(id);
}

function SourceOff({ name }: { name: string }) {
  return <div className={styles.sourceOff}><strong>{name} is off</strong><span>Turn it on from the UTD source controls to load this integration.</span></div>;
}

export function UtdNextTierLayer() {
  const [appHost, setAppHost] = useState<HTMLElement | null>(null);
  const [navHost, setNavHost] = useState<HTMLElement | null>(null);
  const [section, setSection] = useState<NextTierSection | null>(null);
  const [preferences, setPreferences] = useState<UtdIntegrationPreferences>(initialPreferences);
  const [transit, setTransit] = useState<TransitResponse | null>(null);
  const [academicEvents, setAcademicEvents] = useState<UtdEventCandidate[]>([]);
  const [academicLoaded, setAcademicLoaded] = useState(false);
  const [academicUnavailable, setAcademicUnavailable] = useState(false);
  const [courseQuery, setCourseQuery] = useState("");
  const [courseResults, setCourseResults] = useState<UtdCourseBookClass[]>([]);
  const [courseLoading, setCourseLoading] = useState(false);
  const [courseUnavailable, setCourseUnavailable] = useState(false);
  const [courseMessage, setCourseMessage] = useState<string | null>(null);
  const [courseSourceUrl, setCourseSourceUrl] = useState(COURSEBOOK_URL);
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<string>>(readAddedEvents);

  const transitEnabled = sourceEnabled(preferences, "transit");
  const mapEnabled = sourceEnabled(preferences, "campus-map");
  const academicEnabled = sourceEnabled(preferences, "academic-calendar");
  const courseBookEnabled = sourceEnabled(preferences, "coursebook");
  const academicPreview = useMemo(() => academicEvents.slice(0, 8), [academicEvents]);

  useEffect(() => {
    let frame = 0;
    const sync = () => {
      frame = 0;
      setAppHost(document.querySelector<HTMLElement>("[data-lifeos-utd-app-layer]"));
      setNavHost(document.querySelector<HTMLElement>('nav[aria-label="UT Dallas campus sections"]'));
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(sync);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    schedule();
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    const host = document.querySelector<HTMLElement>("[data-lifeos-utd-app-layer]");
    if (!host) return;
    if (section) host.dataset.lifeosUtdSecondaryView = "true";
    else delete host.dataset.lifeosUtdSecondaryView;
    return () => {
      delete host.dataset.lifeosUtdSecondaryView;
    };
  }, [section]);

  useEffect(() => {
    const handlePrimaryNavigation = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const button = target.closest('nav[aria-label="UT Dallas campus sections"] button');
      if (!button || button.hasAttribute("data-lifeos-utd-next-nav")) return;
      setSection(null);
    };
    document.addEventListener("click", handlePrimaryNavigation, true);
    return () => document.removeEventListener("click", handlePrimaryNavigation, true);
  }, []);

  const openSection = useCallback((next: NextTierSection) => {
    setPreferences(loadUtdIntegrationPreferences(window.localStorage));
    setSection(next);
    document.querySelector<HTMLElement>(".workspace")?.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  useEffect(() => {
    if (section !== "campus" || !transitEnabled) return;
    const controller = new AbortController();
    void fetch("/api/integrations/utd/transit", { signal: controller.signal, cache: "no-store" })
      .then((response) => response.json() as Promise<TransitResponse>)
      .then((body) => {
        if (!controller.signal.aborted) setTransit(body);
      })
      .catch(() => {
        if (!controller.signal.aborted) setTransit({ unavailable: true, message: "Comet Cruiser schedule could not be loaded." });
      });
    return () => controller.abort();
  }, [section, transitEnabled]);

  useEffect(() => {
    if (section !== "academics" || !academicEnabled) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ days: "220" });
    params.append("source", "academic-calendar");
    void fetch(`/api/integrations/utd/events?${params}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as AcademicResponse;
        if (!response.ok) throw new Error();
        return body;
      })
      .then((body) => {
        if (controller.signal.aborted) return;
        setAcademicEvents(body.events ?? []);
        setAcademicUnavailable(body.unavailable === true);
        setAcademicLoaded(true);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setAcademicEvents([]);
        setAcademicUnavailable(true);
        setAcademicLoaded(true);
      });
    return () => controller.abort();
  }, [academicEnabled, section]);

  const addAcademicDate = useCallback(async (event: UtdEventCandidate) => {
    if (adding) return;
    setAdding(event.externalId);
    try {
      const proposal = await requestLifeChangeProposal(academicCommand(event));
      await requestApplyLifeChangeProposal(proposal.id);
      setAdded((current) => {
        const next = new Set(current);
        next.add(event.externalId);
        saveAddedEvents(next);
        return next;
      });
      window.dispatchEvent(new Event("pageshow"));
    } catch {
      // Keep the official date visible so it can be retried.
    } finally {
      setAdding(null);
    }
  }, [adding]);

  const searchCourseBook = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = courseQuery.trim();
    if (!query || !courseBookEnabled || courseLoading) return;
    setCourseLoading(true);
    setCourseUnavailable(false);
    setCourseMessage(null);
    try {
      const response = await fetch(`/api/integrations/utd/coursebook?q=${encodeURIComponent(query)}`, { cache: "no-store" });
      const body = await response.json() as CourseBookResponse;
      if (!response.ok) throw new Error(body.message || "CourseBook lookup failed.");
      setCourseResults(body.classes ?? []);
      setCourseUnavailable(body.unavailable === true);
      setCourseMessage(body.message ?? null);
      setCourseSourceUrl(body.sourceUrl ?? courseBookSearchUrl(query));
    } catch {
      setCourseResults([]);
      setCourseUnavailable(true);
      setCourseMessage("CourseBook lookup could not be loaded inside LifeOS.");
      setCourseSourceUrl(courseBookSearchUrl(query));
    } finally {
      setCourseLoading(false);
    }
  }, [courseBookEnabled, courseLoading, courseQuery]);

  if (!appHost || !navHost) return null;

  const campusPanel = (
    <main className={styles.panel} data-lifeos-utd-next-panel="true">
      <div className={styles.titleRow}>
        <div><span>Campus mobility</span><h2>Transit & map</h2><p>Scheduled Comet Cruiser departures plus fast directions to the places you actually use.</p></div>
        <a href={CAMPUS_MAP_URL} target="_blank" rel="noreferrer"><MapPin size={15} /> UTD Map</a>
      </div>

      <section className={styles.block}>
        <div className={styles.blockHeader}><div><span>Comet Cruiser</span><h3>Route 883 from Transit Center</h3></div><a href={DART_883_URL} target="_blank" rel="noreferrer">Find bus <ExternalLink size={11} /></a></div>
        {!transitEnabled ? <SourceOff name="Transit" /> : !transit ? (
          <div className={styles.loadingCard}>Loading the published schedule…</div>
        ) : transit.unavailable ? (
          <div className={styles.notice}><strong>Schedule unavailable</strong><span>{transit.message ?? "Open the official route tools instead."}</span><div><a href={CRUISER_URL} target="_blank" rel="noreferrer">UTD schedule</a><a href={DART_883_URL} target="_blank" rel="noreferrer">DART 883</a></div></div>
        ) : (
          <div className={styles.routeGrid}>
            {(transit.routes ?? []).map((route) => <article key={route.id}>
              <div className={styles.routeTop}><span>{route.id === "883-east" ? "East" : "West"}</span><small>{route.frequencyMinutes ? `about every ${route.frequencyMinutes} min` : route.serviceWindow}</small></div>
              <strong>{route.nextDepartures?.[0] ?? "No more today"}</strong>
              <p>Next from University Transit Center</p>
              <div className={styles.departures}>{route.nextDepartures?.slice(1, 5).map((time) => <span key={time}>{time}</span>)}</div>
              <small className={styles.serviceWindow}>{route.serviceWindow}</small>
            </article>)}
          </div>
        )}
        <p className={styles.disclaimer}>Departure times are calculated from UTD&apos;s published schedule, not live vehicle GPS. Use DART&apos;s route page for the live/interactive bus view.</p>
      </section>

      <section className={styles.block}>
        <div className={styles.blockHeader}><div><span>Campus map</span><h3>Quick destinations</h3></div><a href={CAMPUS_MAP_URL} target="_blank" rel="noreferrer">Full map <ExternalLink size={11} /></a></div>
        {!mapEnabled ? <SourceOff name="Campus Map" /> : (
          <div className={styles.destinationGrid}>
            {DESTINATIONS.map((destination) => <article key={destination.code}>
              <span>{destination.code}</span>
              <div><strong>{destination.name}</strong><small>{destination.detail}</small></div>
              <a href={directionsUrl(destination.name)} target="_blank" rel="noreferrer" aria-label={`Directions to ${destination.name}`}><ChevronRight size={14} /></a>
            </article>)}
          </div>
        )}
      </section>
    </main>
  );

  const academicsPanel = (
    <main className={styles.panel} data-lifeos-utd-next-panel="true">
      <div className={styles.titleRow}>
        <div><span>Academic hub</span><h2>Classes & deadlines</h2><p>CourseBook lookup, registrar dates and the official academic tools without mixing them into your LifeOS schedule automatically.</p></div>
        <a href={ACADEMIC_CALENDAR_URL} target="_blank" rel="noreferrer"><CalendarDays size={15} /> Calendar</a>
      </div>

      <section className={styles.block}>
        <div className={styles.blockHeader}><div><span>CourseBook</span><h3>Find a class</h3></div><a href={COURSEBOOK_URL} target="_blank" rel="noreferrer">Open CourseBook <ExternalLink size={11} /></a></div>
        {!courseBookEnabled ? <SourceOff name="CourseBook" /> : <>
          <form className={styles.courseSearch} onSubmit={(event) => void searchCourseBook(event)}>
            <Search size={15} aria-hidden="true" />
            <input value={courseQuery} onChange={(event) => setCourseQuery(event.target.value)} placeholder="MECH 2310, ENGR 2300, instructor…" aria-label="Search UT Dallas CourseBook" />
            <button type="submit" disabled={!courseQuery.trim() || courseLoading}>{courseLoading ? "Searching" : "Search"}</button>
          </form>
          {courseUnavailable && <div className={styles.inlineNotice}><span>{courseMessage ?? "CourseBook lookup is unavailable."}</span><a href={courseSourceUrl} target="_blank" rel="noreferrer">Open result</a></div>}
          {courseResults.length > 0 && <div className={styles.courseResults}>
            {courseResults.slice(0, 10).map((course) => <article key={course.id}>
              <div className={styles.courseStatus} data-status={course.status?.toLowerCase() ?? "unknown"}>{course.status ?? course.term ?? "Class"}</div>
              <div className={styles.courseCopy}><strong>{course.section}</strong>{course.title && <span>{course.title}</span>}<small>{[course.instructor, course.schedule].filter(Boolean).join(" · ")}</small></div>
              <a href={course.sourceUrl} target="_blank" rel="noreferrer" aria-label={`Open ${course.section} in CourseBook`}><ExternalLink size={13} /></a>
            </article>)}
          </div>}
          {!courseLoading && !courseUnavailable && courseQuery.trim() && courseResults.length === 0 && <p className={styles.searchHint}>Search results will appear here. If CourseBook changes its public layout, the official result link remains available.</p>}
        </>}
      </section>

      <section className={styles.block}>
        <div className={styles.blockHeader}><div><span>Registrar</span><h3>Upcoming academic dates</h3></div><a href={ACADEMIC_CALENDAR_URL} target="_blank" rel="noreferrer">Full calendar <ExternalLink size={11} /></a></div>
        {!academicEnabled ? <SourceOff name="Academic Calendar" /> : !academicLoaded ? <div className={styles.loadingCard}>Loading registrar dates…</div> : academicUnavailable ? <div className={styles.notice}><strong>Academic dates unavailable</strong><span>Use the official academic calendar while the feed is unavailable.</span></div> : (
          <div className={styles.deadlineList}>
            {academicPreview.map((event) => <article key={event.externalId}>
              <time dateTime={event.start}>{dateLabel(event)}</time>
              <div><strong>{event.title}</strong><small>Office of the Registrar · Academic Calendar</small></div>
              <button type="button" disabled={added.has(event.externalId) || adding === event.externalId} onClick={() => void addAcademicDate(event)}>{added.has(event.externalId) ? "Added" : adding === event.externalId ? "Adding" : "Add"}</button>
            </article>)}
            {academicPreview.length === 0 && <p className={styles.searchHint}>No upcoming academic dates were returned.</p>}
          </div>
        )}
      </section>

      <section className={styles.academicLinks}>
        <a href={REGISTRAR_URL} target="_blank" rel="noreferrer"><CalendarDays size={16} /><span><strong>Registrar</strong><small>Registration + records</small></span></a>
        <a href={CATALOG_URL} target="_blank" rel="noreferrer"><BookOpen size={16} /><span><strong>2026 Catalog</strong><small>Degrees + prerequisites</small></span></a>
        <a href={ORION_URL} target="_blank" rel="noreferrer"><GraduationCap size={16} /><span><strong>Orion</strong><small>Enrollment + student center</small></span></a>
      </section>
    </main>
  );

  return <>
    {createPortal(<>
      <button type="button" data-lifeos-utd-next-nav="true" data-active={section === "campus"} onClick={() => openSection("campus")}>Campus</button>
      <button type="button" data-lifeos-utd-next-nav="true" data-active={section === "academics"} onClick={() => openSection("academics")}>Academics</button>
    </>, navHost)}
    {section && createPortal(section === "campus" ? campusPanel : academicsPanel, appHost)}
  </>;
}
