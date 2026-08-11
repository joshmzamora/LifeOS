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
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  requestApplyLifeChangeProposal,
  requestLifeChangeProposal,
} from "@/lib/commands/life-change-client";
import type {
  UtdFacilityStatus,
  UtdParkingGarage,
} from "@/lib/integrations/utd/campus-status";
import type { UtdDiningLocation } from "@/lib/integrations/utd/dining";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import {
  DEFAULT_UTD_INTEGRATION_PREFERENCES,
  PUBLIC_UTD_INTEGRATION_IDS,
  loadUtdIntegrationPreferences,
  saveUtdIntegrationPreferences,
  toggleUtdIntegrationSource,
  type UtdIntegrationPreferences,
} from "@/lib/integrations/utd/preferences";
import { UTD_INTEGRATIONS } from "@/lib/integrations/utd/registry";
import { UtdDiningPanel } from "./utd-dining-panel";
import styles from "./utd-app-layer.module.css";

const ADDED_EVENTS_KEY = "lifeos.utd-added-events.v1";
const PARKING_URL = "https://services.utdallas.edu/services/transit/garages/";
const LIBRARY_URL = "https://library.utdallas.edu/about-the-library/contacts-hours-location/";
const UREC_URL = "https://urec.utdallas.edu/";

type CampusSection = "home" | "dining" | "parking" | "events";

interface CampusStatusResponse {
  parking?: UtdParkingGarage[];
  library?: UtdFacilityStatus | null;
  recreation?: UtdFacilityStatus[];
  fetchedAt?: string;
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
  message?: string | null;
}

function initialPreferences(): UtdIntegrationPreferences {
  if (typeof window === "undefined") return DEFAULT_UTD_INTEGRATION_PREFERENCES;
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
    // This is only a convenience cache. LifeOS remains authoritative.
  }
}

function eventNotes(event: UtdEventCandidate): string {
  return [
    event.location ? `Location: ${event.location}` : "",
    event.description?.slice(0, 1_800) ?? "",
    `UT Dallas source: ${event.url}`,
  ].filter(Boolean).join("\n\n");
}

function integrationCommand(event: UtdEventCandidate): LifeOSCommand {
  return {
    schemaVersion: 1,
    id: `utd-event:${event.externalId}`,
    receivedAt: new Date().toISOString(),
    input: { modality: "external", text: `Add UT Dallas event: ${event.title}` },
    source: {
      clientId: "lifeos-utd-campus",
      clientKind: "integration",
      implementation: "utd-comet-calendar",
    },
    intent: {
      kind: "create_event",
      event: {
        title: event.title,
        start: event.start,
        end: event.end,
        category: "UT Dallas",
        schedulingType: "fixed",
        notes: eventNotes(event),
      },
    },
    interpretation: {
      summary: `Add “${event.title}” from UT Dallas to LifeOS.`,
      extracted: [
        { path: "event.externalId", value: event.externalId },
        { path: "event.sourceUrl", value: event.url },
        { path: "event.start", value: event.start },
        { path: "event.end", value: event.end },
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

function ActionTile({
  href,
  label,
  detail,
  icon,
  onClick,
}: {
  href?: string;
  label: string;
  detail: string;
  icon: React.ReactNode;
  onClick?: () => void;
}) {
  const content = (
    <>
      <span className={styles.actionIcon}>{icon}</span>
      <span className={styles.actionCopy}>
        <strong>{label}</strong>
        <small>{detail}</small>
      </span>
      <ChevronRight aria-hidden="true" size={14} />
    </>
  );
  if (href) {
    return <a className={styles.actionTile} href={href} target="_blank" rel="noreferrer">{content}</a>;
  }
  return <button className={styles.actionTile} type="button" onClick={onClick}>{content}</button>;
}

function StatusCard({
  label,
  value,
  detail,
  icon,
  onClick,
  href,
  live,
}: {
  label: string;
  value: string;
  detail: string;
  icon: React.ReactNode;
  onClick?: () => void;
  href?: string;
  live?: boolean;
}) {
  const content = (
    <>
      <div className={styles.statusTop}>
        <span className={styles.statusIcon}>{icon}</span>
        {live && <span className={styles.liveDot}>Live</span>}
      </div>
      <span className={styles.statusLabel}>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </>
  );
  if (href) return <a className={styles.statusCard} href={href} target="_blank" rel="noreferrer">{content}</a>;
  return <button className={styles.statusCard} type="button" onClick={onClick}>{content}</button>;
}

export function UtdAppLayer() {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [active, setActive] = useState(false);
  const [section, setSection] = useState<CampusSection>("home");
  const [preferences, setPreferences] = useState<UtdIntegrationPreferences>(initialPreferences);
  const [campus, setCampus] = useState<CampusStatusResponse>({});
  const [dining, setDining] = useState<UtdDiningLocation[]>([]);
  const [diningLoaded, setDiningLoaded] = useState(false);
  const [diningUnavailable, setDiningUnavailable] = useState(false);
  const [diningMessage, setDiningMessage] = useState<string | null>(null);
  const [events, setEvents] = useState<UtdEventCandidate[]>([]);
  const [eventsLoaded, setEventsLoaded] = useState(false);
  const [eventsUnavailable, setEventsUnavailable] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<string>>(readAddedEvents);
  const [refreshToken, setRefreshToken] = useState(0);
  const [showSources, setShowSources] = useState(false);

  const eventSourceIds = useMemo(
    () => UTD_INTEGRATIONS
      .filter((item) => preferences.sourceIds.includes(item.id) && item.kind === "events" && item.availability === "live")
      .map((item) => item.id),
    [preferences.sourceIds],
  );
  const diningEnabled = preferences.sourceIds.includes("dining");
  const activityCenter = campus.recreation?.find((item) => item.id === "activity-center") ?? null;
  const reportedSpaces = campus.parking?.reduce((sum, garage) => sum + garage.available, 0) ?? 0;

  useEffect(() => {
    let frame = 0;
    const sync = () => {
      frame = 0;
      setHost(document.querySelector<HTMLElement>("[data-lifeos-utd-view-host]"));
      const isActive = document.documentElement.dataset.lifeosUtdView === "true";
      setActive(isActive);
      if (isActive) setPreferences(loadUtdIntegrationPreferences(window.localStorage));
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(sync);
    };
    const bodyObserver = new MutationObserver(schedule);
    const rootObserver = new MutationObserver(schedule);
    bodyObserver.observe(document.body, { childList: true, subtree: true });
    rootObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-lifeos-utd-view"] });
    schedule();
    return () => {
      bodyObserver.disconnect();
      rootObserver.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();

    void fetch("/api/integrations/utd/campus-status", { signal: controller.signal, cache: "no-store" })
      .then((response) => response.json() as Promise<CampusStatusResponse>)
      .then((body) => {
        if (!controller.signal.aborted) setCampus(body);
      })
      .catch(() => {
        if (!controller.signal.aborted) setCampus({});
      });

    if (diningEnabled) {
      setDiningLoaded(false);
      void fetch("/api/integrations/utd/dining", { signal: controller.signal, cache: "no-store" })
        .then(async (response) => {
          const body = await response.json() as DiningResponse;
          if (!response.ok) throw new Error();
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
    } else {
      setDining([]);
      setDiningLoaded(true);
      setDiningUnavailable(false);
      setDiningMessage(null);
    }

    if (eventSourceIds.length > 0) {
      setEventsLoaded(false);
      const params = new URLSearchParams({ days: "45" });
      eventSourceIds.forEach((id) => params.append("source", id));
      void fetch(`/api/integrations/utd/events?${params}`, { signal: controller.signal, cache: "no-store" })
        .then(async (response) => {
          const body = await response.json() as EventResponse;
          if (!response.ok) throw new Error();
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
    } else {
      setEvents([]);
      setEventsLoaded(true);
      setEventsUnavailable(false);
    }

    return () => controller.abort();
  }, [active, diningEnabled, eventSourceIds, refreshToken]);

  const changePreferences = useCallback((next: UtdIntegrationPreferences) => {
    const saved = saveUtdIntegrationPreferences(window.localStorage, next);
    setPreferences(saved);
    setRefreshToken((value) => value + 1);
  }, []);

  const addEvent = useCallback(async (event: UtdEventCandidate) => {
    if (adding) return;
    setAdding(event.externalId);
    try {
      const proposal = await requestLifeChangeProposal(integrationCommand(event));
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

  if (!host) return null;

  return createPortal(
    <div className={styles.app} data-lifeos-utd-app-layer="true" data-visible={active}>
      <header className={styles.appHeader}>
        <div className={styles.brandRow}>
          <div className={styles.brandMark}>UTD</div>
          <div className={styles.brandCopy}>
            <span>Campus</span>
            <h1>UT Dallas</h1>
          </div>
        </div>
        <div className={styles.headerActions}>
          <a href="https://map.utdallas.edu/" target="_blank" rel="noreferrer" aria-label="Open campus map">
            <MapPin aria-hidden="true" size={17} />
          </a>
          <button type="button" onClick={() => setRefreshToken((value) => value + 1)} aria-label="Refresh campus data">
            <RefreshCw aria-hidden="true" size={17} />
          </button>
          <button type="button" onClick={() => setShowSources(true)} aria-label="Customize UTD sources">
            <Settings aria-hidden="true" size={17} />
          </button>
        </div>
      </header>

      <nav className={styles.segmented} aria-label="UT Dallas campus sections">
        {([
          ["home", "Home"],
          ["dining", "Dining"],
          ["parking", "Parking"],
          ["events", "Events"],
        ] as Array<[CampusSection, string]>).map(([id, label]) => (
          <button key={id} type="button" data-active={section === id} onClick={() => setSection(id)}>{label}</button>
        ))}
      </nav>

      {section === "home" && (
        <main className={styles.homeView}>
          <section className={styles.intro}>
            <div>
              <span className={styles.sectionEyebrow}>Today on campus</span>
              <h2>Everything UTD, one tap away.</h2>
              <p>Live campus utilities first, then the official student tools you use most.</p>
            </div>
            <span className={styles.liveBadge}>Live campus</span>
          </section>

          <section className={styles.statusGrid} aria-label="Live campus status">
            <StatusCard
              label="Dining"
              value={diningLoaded ? `${dining.length} open` : "Loading"}
              detail={diningUnavailable ? "Sources unavailable" : "Live locations + menus"}
              icon={<Utensils aria-hidden="true" size={17} />}
              onClick={() => setSection("dining")}
              live={!diningUnavailable}
            />
            <StatusCard
              label="Parking"
              value={campus.parking?.length ? `${reportedSpaces} spaces` : "Checking"}
              detail="PS1 · PS3 · PS4"
              icon={<Car aria-hidden="true" size={17} />}
              onClick={() => setSection("parking")}
              live={campus.sources?.parking?.available}
            />
            <StatusCard
              label="McDermott"
              value={facilitySummary(campus.library)}
              detail={campus.library?.hoursToday ?? "Library hours"}
              icon={<BookOpen aria-hidden="true" size={17} />}
              href={LIBRARY_URL}
              live={campus.sources?.library?.available}
            />
            <StatusCard
              label="Activity Center"
              value={facilitySummary(activityCenter)}
              detail={activityCenter?.hoursToday ?? "UREC hours"}
              icon={<Dumbbell aria-hidden="true" size={17} />}
              href={UREC_URL}
              live={campus.sources?.recreation?.available}
            />
          </section>

          <section className={styles.moduleSection}>
            <div className={styles.sectionHeader}>
              <div>
                <span className={styles.sectionEyebrow}>Quick access</span>
                <h2>Campus tools</h2>
              </div>
              <small>Inspired by the official UTD app modules</small>
            </div>
            <div className={styles.actionGrid}>
              <ActionTile href="https://map.utdallas.edu/" label="Campus Map" detail="Buildings + directions" icon={<MapPin size={17} />} />
              <ActionTile label="Parking" detail="Live garage spaces" icon={<Car size={17} />} onClick={() => setSection("parking")} />
              <ActionTile label="Dining" detail="Open now + menus" icon={<Utensils size={17} />} onClick={() => setSection("dining")} />
              <ActionTile label="Events" detail="Discover + add" icon={<CalendarDays size={17} />} onClick={() => setSection("events")} />
              <ActionTile href="https://elearning.utdallas.edu/" label="eLearning" detail="Courses + assignments" icon={<GraduationCap size={17} />} />
              <ActionTile href="https://www.utdallas.edu/galaxy/" label="Galaxy" detail="Student services" icon={<School size={17} />} />
              <ActionTile href="https://library.utdallas.edu/" label="Library" detail="Research + study" icon={<BookOpen size={17} />} />
              <ActionTile href="https://services.utdallas.edu/transit/cruiser/" label="Comet Cruiser" detail="Routes + buses" icon={<Bus size={17} />} />
            </div>
          </section>

          <section className={styles.moduleSection}>
            <div className={styles.sectionHeader}>
              <div>
                <span className={styles.sectionEyebrow}>Coming up</span>
                <h2>Events at UTD</h2>
              </div>
              <button type="button" onClick={() => setSection("events")}>See all</button>
            </div>
            <div className={styles.compactEvents}>
              {!eventsLoaded ? (
                <p className={styles.emptyState}>Loading campus events…</p>
              ) : eventsUnavailable ? (
                <p className={styles.emptyState}>Campus events are temporarily unavailable.</p>
              ) : events.slice(0, 3).map((event) => (
                <article key={event.externalId}>
                  <span>{eventTime(event)}</span>
                  <div>
                    <strong>{event.title}</strong>
                    <small>{event.location || "UT Dallas"}</small>
                  </div>
                  <button
                    type="button"
                    disabled={added.has(event.externalId) || adding === event.externalId}
                    onClick={() => void addEvent(event)}
                  >
                    {added.has(event.externalId) ? "Added" : adding === event.externalId ? "Adding" : "Add"}
                  </button>
                </article>
              ))}
            </div>
          </section>

          <section className={styles.moduleSection}>
            <div className={styles.sectionHeader}>
              <div>
                <span className={styles.sectionEyebrow}>More</span>
                <h2>Student essentials</h2>
              </div>
            </div>
            <div className={styles.essentialsGrid}>
              <ActionTile href="https://studentsuccess.utdallas.edu/" label="Student Success" detail="Tutoring + coaching" icon={<GraduationCap size={17} />} />
              <ActionTile href="https://soc.utdallas.edu/" label="Student Orgs" detail="Find your community" icon={<Users size={17} />} />
              <ActionTile href="https://career.utdallas.edu/" label="Career Center" detail="Jobs + recruiting" icon={<Briefcase size={17} />} />
              <ActionTile href="https://housing.utdallas.edu/" label="Housing" detail="Housing resources" icon={<Home size={17} />} />
              <ActionTile href="https://www.utdallas.edu/safety/" label="Safety" detail="Alerts + emergency info" icon={<Shield size={17} />} />
              <ActionTile href="https://services.utdallas.edu/bookstore/" label="Bookstore" detail="Books + supplies" icon={<ShoppingBag size={17} />} />
            </div>
          </section>
        </main>
      )}

      {section === "dining" && (
        <main className={styles.sectionView}>
          <div className={styles.viewTitle}>
            <div><span className={styles.sectionEyebrow}>Live utility</span><h2>Dining</h2></div>
            <p>Open-now locations and Dine On Campus menus without leaving LifeOS.</p>
          </div>
          <UtdDiningPanel
            className={styles.diningShell}
            enabled={diningEnabled}
            loaded={diningLoaded}
            unavailable={diningUnavailable}
            message={diningMessage}
            locations={dining}
          />
        </main>
      )}

      {section === "parking" && (
        <main className={styles.sectionView}>
          <div className={styles.viewTitle}>
            <div><span className={styles.sectionEyebrow}>Live utility</span><h2>Parking garages</h2></div>
            <p>Official reported space counts for PS1, PS3 and PS4, broken down by permit type.</p>
          </div>
          <div className={styles.parkingSummary}>
            <strong>{campus.parking?.length ? reportedSpaces.toLocaleString() : "—"}</strong>
            <span>reported open spaces across campus garages</span>
            <a href={PARKING_URL} target="_blank" rel="noreferrer">Official parking <ExternalLink size={12} /></a>
          </div>
          <div className={styles.garageGrid}>
            {(campus.parking ?? []).map((garage) => (
              <article className={styles.garageCard} key={garage.id}>
                <div className={styles.garageHeader}>
                  <div><span>Parking Structure</span><strong>{garage.id}</strong></div>
                  <b>{garage.available}</b>
                </div>
                <div className={styles.permitList}>
                  {permitTotals(garage).map(([permit, count]) => (
                    <div key={permit}><span>{permit}</span><strong>{count}</strong></div>
                  ))}
                </div>
                {garage.lastChecked && <small>UTD last checked {garage.lastChecked}</small>}
              </article>
            ))}
            {campus.parking?.length === 0 && <p className={styles.emptyState}>Live garage counts are temporarily unavailable.</p>}
          </div>
          <div className={styles.utilityLinks}>
            <a href="https://services.utdallas.edu/transit/park/" target="_blank" rel="noreferrer">Parking services</a>
            <a href="https://services.utdallas.edu/transit/" target="_blank" rel="noreferrer">Transportation</a>
            <a href="https://map.utdallas.edu/" target="_blank" rel="noreferrer">Campus map</a>
          </div>
        </main>
      )}

      {section === "events" && (
        <main className={styles.sectionView}>
          <div className={styles.viewTitle}>
            <div><span className={styles.sectionEyebrow}>Discover</span><h2>Campus events</h2></div>
            <p>Browse official Comet Calendar events, then explicitly add the ones you want to LifeOS.</p>
          </div>
          <div className={styles.eventList}>
            {!eventsLoaded ? (
              <p className={styles.emptyState}>Loading campus events…</p>
            ) : eventsUnavailable ? (
              <p className={styles.emptyState}>Comet Calendar is temporarily unavailable.</p>
            ) : events.length === 0 ? (
              <p className={styles.emptyState}>No matching upcoming events right now.</p>
            ) : events.slice(0, 18).map((event) => (
              <article key={event.externalId}>
                <div className={styles.eventDate}>{eventTime(event)}</div>
                <div className={styles.eventBody}>
                  <strong>{event.title}</strong>
                  <small>{event.location || "UT Dallas"}</small>
                </div>
                <div className={styles.eventActions}>
                  <button
                    type="button"
                    disabled={added.has(event.externalId) || adding === event.externalId}
                    onClick={() => void addEvent(event)}
                  >
                    {added.has(event.externalId) ? "Added" : adding === event.externalId ? "Adding…" : "Add"}
                  </button>
                  <a href={event.url} target="_blank" rel="noreferrer" aria-label={`Open ${event.title}`}><ExternalLink size={14} /></a>
                </div>
              </article>
            ))}
          </div>
        </main>
      )}

      {showSources && (
        <div className={styles.sourceBackdrop} role="presentation" onPointerDown={(event) => {
          if (event.target === event.currentTarget) setShowSources(false);
        }}>
          <section className={styles.sourceSheet} aria-label="Customize UTD sources">
            <div className={styles.sheetGrabber} />
            <div className={styles.sheetHeader}>
              <div><span className={styles.sectionEyebrow}>Customize</span><h2>Campus sources</h2></div>
              <button type="button" onClick={() => setShowSources(false)}>Done</button>
            </div>
            <div className={styles.sheetActions}>
              <button type="button" onClick={() => changePreferences({ ...preferences, sourceIds: [...PUBLIC_UTD_INTEGRATION_IDS] })}>All on</button>
              <button type="button" onClick={() => changePreferences({ ...preferences, sourceIds: [] })}>All off</button>
            </div>
            <div className={styles.sourceGrid}>
              {UTD_INTEGRATIONS.filter((source) => source.availability !== "requires-netid").map((source) => {
                const enabled = preferences.sourceIds.includes(source.id);
                return (
                  <button
                    type="button"
                    key={source.id}
                    data-active={enabled}
                    aria-pressed={enabled}
                    onClick={() => changePreferences(toggleUtdIntegrationSource(preferences, source.id, !enabled))}
                  >
                    <span>{source.name}</span><small>{enabled ? "On" : "Off"}</small>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>,
    host,
  );
}
