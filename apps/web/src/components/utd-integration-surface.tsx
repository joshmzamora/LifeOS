"use client";

import type { LifeOSCommand } from "@lifeos/commands";
import {
  CalendarDays,
  ExternalLink,
  MapPin,
  School,
  Utensils,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  requestApplyLifeChangeProposal,
  requestLifeChangeProposal,
} from "@/lib/commands/life-change-client";
import type { UtdDiningLocation } from "@/lib/integrations/utd/dining";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import {
  DEFAULT_UTD_INTEGRATION_PREFERENCES,
  PUBLIC_UTD_INTEGRATION_IDS,
  loadUtdIntegrationPreferences,
  saveUtdIntegrationPreferences,
  setUtdIntegrationEnabled,
  toggleUtdIntegrationSource,
  type UtdIntegrationPreferences,
} from "@/lib/integrations/utd/preferences";
import {
  UTD_INTEGRATIONS,
  type UtdIntegrationDefinition,
} from "@/lib/integrations/utd/registry";
import styles from "./utd-integration-surface.module.css";

const ADDED_EVENTS_KEY = "lifeos.utd-added-events.v1";
const ACTIVE_VIEW_STORAGE_KEY = "lifeos.active-view.v1";
const DINING_SOURCE = UTD_INTEGRATIONS.find((item) => item.id === "dining");
const CALENDAR_SOURCE = UTD_INTEGRATIONS.find((item) => item.id === "comet-calendar");
const MAP_SOURCE = UTD_INTEGRATIONS.find((item) => item.id === "campus-map");

const ACADEMIC_TOOL_IDS = new Set([
  "academic-calendar",
  "ecs-events",
  "honors-events",
  "career-events",
  "research-events",
  "innovation-events",
  "coursebook",
  "catalog",
  "student-success",
  "registrar",
  "financial-aid",
  "bursar",
]);

const CAMPUS_TOOL_IDS = new Set([
  "student-organizations",
  "urec-events",
  "urec-hours",
  "library-events",
  "library-hours",
  "health-events",
  "arts-events",
  "athletics-events",
  "dining",
  "parking",
  "transit",
  "housing",
  "bookstore",
  "campus-map",
]);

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
    // LifeOS remains authoritative even if this convenience cache is unavailable.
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
  const receivedAt = new Date().toISOString();
  return {
    schemaVersion: 1,
    id: `utd-event:${event.externalId}`,
    receivedAt,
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

function availabilityLabel(source: UtdIntegrationDefinition): string {
  if (source.availability === "live") return "Live";
  if (source.availability === "requires-netid") return "NetID";
  return "Official";
}

function formatEventTime(event: UtdEventCandidate): string {
  const start = new Date(event.start);
  if (event.allDay) {
    return start.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  }
  return `${start.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} · ${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

function sameElements(current: HTMLElement[], next: HTMLElement[]): boolean {
  return current.length === next.length && current.every((item, index) => item === next[index]);
}

function toolGroups(sources: UtdIntegrationDefinition[]) {
  return {
    academics: sources.filter((source) => ACADEMIC_TOOL_IDS.has(source.id)),
    campus: sources.filter((source) => CAMPUS_TOOL_IDS.has(source.id)),
    technology: sources.filter((source) => !ACADEMIC_TOOL_IDS.has(source.id) && !CAMPUS_TOOL_IDS.has(source.id) && source.id !== "comet-calendar"),
  };
}

function UtdSettings({
  preferences,
  onChange,
}: {
  preferences: UtdIntegrationPreferences;
  onChange(next: UtdIntegrationPreferences): void;
}) {
  const selectedPublicCount = preferences.sourceIds.filter((id) => PUBLIC_UTD_INTEGRATION_IDS.includes(id)).length;

  return (
    <section className={styles.settingsPanel} aria-labelledby="utd-integrations-title">
      <div className={styles.settingsTop}>
        <div>
          <p className={styles.eyebrow}>Campus</p>
          <h2 id="utd-integrations-title">UT Dallas</h2>
          <p className={styles.settingsDescription}>
            Turn this on once and LifeOS adds a dedicated UTD tab with every public campus source enabled.
          </p>
        </div>
        <button
          type="button"
          className={styles.masterSwitch}
          role="switch"
          aria-checked={preferences.enabled}
          aria-label="Enable UT Dallas integrations"
          data-active={preferences.enabled}
          onClick={() => onChange(setUtdIntegrationEnabled(preferences, !preferences.enabled))}
        />
      </div>

      {preferences.enabled && (
        <div className={styles.settingsEnabled}>
          <div>
            <strong>UTD tab enabled</strong>
            <span>{selectedPublicCount} of {PUBLIC_UTD_INTEGRATION_IDS.length} public sources on</span>
          </div>
          <div className={styles.settingsActions}>
            <button type="button" onClick={() => onChange({ ...preferences, sourceIds: [...PUBLIC_UTD_INTEGRATION_IDS] })}>
              All on
            </button>
            <button type="button" onClick={() => onChange({ ...preferences, sourceIds: [] })}>
              All off
            </button>
          </div>
        </div>
      )}

      <p className={styles.settingsNote}>
        Campus events still use discover → choose → Add to LifeOS. NetID systems open the official UTD portal and LifeOS never stores your password.
      </p>
    </section>
  );
}

function ToolSection({ title, sources }: { title: string; sources: UtdIntegrationDefinition[] }) {
  if (sources.length === 0) return null;
  return (
    <section className={styles.toolSection}>
      <div className={styles.sectionTitleRow}>
        <h2>{title}</h2>
        <span>{sources.length}</span>
      </div>
      <div className={styles.toolGrid}>
        {sources.map((source) => (
          <a className={styles.toolCard} key={source.id} href={source.officialUrl} target="_blank" rel="noreferrer">
            <div>
              <strong>{source.name}</strong>
              <p>{source.description}</p>
            </div>
            <div className={styles.toolMeta}>
              <span data-kind={source.availability}>{availabilityLabel(source)}</span>
              <ExternalLink aria-hidden="true" size={13} />
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}

function UtdCampusHub({
  preferences,
  onChange,
}: {
  preferences: UtdIntegrationPreferences;
  onChange(next: UtdIntegrationPreferences): void;
}) {
  const [events, setEvents] = useState<UtdEventCandidate[]>([]);
  const [loadedEventKey, setLoadedEventKey] = useState("");
  const [eventsUnavailable, setEventsUnavailable] = useState(false);
  const [eventsMessage, setEventsMessage] = useState<string | null>(null);
  const [dining, setDining] = useState<UtdDiningLocation[]>([]);
  const [diningLoaded, setDiningLoaded] = useState(false);
  const [diningUnavailable, setDiningUnavailable] = useState(false);
  const [diningMessage, setDiningMessage] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<string>>(readAddedEvents);
  const [showAllEvents, setShowAllEvents] = useState(false);

  const selected = useMemo(
    () => UTD_INTEGRATIONS.filter((item) => preferences.sourceIds.includes(item.id)),
    [preferences.sourceIds],
  );
  const eventSourceIds = useMemo(
    () => selected.filter((item) => item.kind === "events" && item.availability === "live").map((item) => item.id),
    [selected],
  );
  const eventKey = eventSourceIds.join("|");
  const diningEnabled = preferences.sourceIds.includes("dining");
  const publicTools = selected.filter((item) => item.availability !== "requires-netid");
  const groups = toolGroups(publicTools);
  const portalSources = UTD_INTEGRATIONS.filter((item) => item.availability === "requires-netid");
  const eventLimit = showAllEvents ? 18 : 6;

  useEffect(() => {
    if (!preferences.enabled || !eventKey) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ days: "60" });
    eventSourceIds.forEach((id) => params.append("source", id));
    void fetch(`/api/integrations/utd/events?${params}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as {
          events?: UtdEventCandidate[];
          unavailable?: boolean;
          message?: string;
          error?: string;
        };
        if (!response.ok) throw new Error(body.error || "UTD events are unavailable.");
        setEvents(body.events ?? []);
        setLoadedEventKey(eventKey);
        setEventsUnavailable(body.unavailable === true);
        setEventsMessage(body.message ?? null);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setEvents([]);
        setLoadedEventKey(eventKey);
        setEventsUnavailable(true);
        setEventsMessage("Live Comet Calendar events are temporarily unavailable.");
      });
    return () => controller.abort();
  }, [eventKey, eventSourceIds, preferences.enabled]);

  useEffect(() => {
    if (!preferences.enabled || !diningEnabled) return;
    const controller = new AbortController();
    void fetch("/api/integrations/utd/dining", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as {
          openNow?: UtdDiningLocation[];
          unavailable?: boolean;
          message?: string;
          error?: string;
        };
        if (!response.ok) throw new Error(body.error || "UTD Dining is unavailable.");
        setDining(body.openNow ?? []);
        setDiningLoaded(true);
        setDiningUnavailable(body.unavailable === true);
        setDiningMessage(body.message ?? null);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setDining([]);
        setDiningLoaded(true);
        setDiningUnavailable(true);
        setDiningMessage("Live dining hours are temporarily unavailable.");
      });
    return () => controller.abort();
  }, [diningEnabled, preferences.enabled]);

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
    } catch {
      // The event remains discoverable and can be retried without changing LifeOS state.
    } finally {
      setAdding(null);
    }
  }, [adding]);

  return (
    <div className={styles.hub}>
      <header className={styles.hubHeader}>
        <div className={styles.hubTitle}>
          <p className={styles.eyebrow}>Campus hub</p>
          <h1><span className={styles.utdMark}>U</span> UT Dallas</h1>
          <p>Events, campus services, academic resources and student portals in one place.</p>
          <div className={styles.hubStatus}>
            <span>{preferences.sourceIds.length} public sources on</span>
            <span>{portalSources.length} student portals</span>
          </div>
        </div>
        <div className={styles.hubHeaderActions}>
          {CALENDAR_SOURCE && (
            <a href={CALENDAR_SOURCE.officialUrl} target="_blank" rel="noreferrer">
              <CalendarDays aria-hidden="true" size={16} /> Calendar
            </a>
          )}
          {MAP_SOURCE && (
            <a href={MAP_SOURCE.officialUrl} target="_blank" rel="noreferrer">
              <MapPin aria-hidden="true" size={16} /> Map
            </a>
          )}
        </div>
      </header>

      <div className={styles.dashboardGrid}>
        <section className={`${styles.panel} ${styles.eventsPanel}`}>
          <div className={styles.panelHeader}>
            <div>
              <span className={styles.panelKicker}>Discover</span>
              <h2>Coming up at UTD</h2>
            </div>
            {events.length > 6 && (
              <button type="button" onClick={() => setShowAllEvents((value) => !value)}>
                {showAllEvents ? "Show less" : "See all"}
              </button>
            )}
          </div>

          {eventSourceIds.length === 0 ? (
            <p className={styles.emptyState}>Turn on a campus event source below to see upcoming events.</p>
          ) : eventsUnavailable && loadedEventKey === eventKey ? (
            <div className={styles.serviceNotice} role="status">
              <div>
                <strong>Calendar temporarily unavailable</strong>
                <p>{eventsMessage ?? "UT Dallas is not publishing live calendar data right now."}</p>
              </div>
              {CALENDAR_SOURCE && (
                <a href={CALENDAR_SOURCE.officialUrl} target="_blank" rel="noreferrer">
                  Open Calendar <ExternalLink aria-hidden="true" size={12} />
                </a>
              )}
            </div>
          ) : loadedEventKey === eventKey && events.length === 0 ? (
            <p className={styles.emptyState}>No matching upcoming events right now.</p>
          ) : (
            <div className={styles.eventList}>
              {events.slice(0, eventLimit).map((event) => {
                const alreadyAdded = added.has(event.externalId);
                return (
                  <article className={styles.eventRow} key={event.externalId}>
                    <div className={styles.eventCopy}>
                      <span>{formatEventTime(event)}</span>
                      <strong>{event.title}</strong>
                      {event.location && <small>{event.location}</small>}
                    </div>
                    <div className={styles.eventActions}>
                      <button
                        type="button"
                        disabled={alreadyAdded || adding === event.externalId}
                        onClick={() => void addEvent(event)}
                      >
                        {alreadyAdded ? "Added" : adding === event.externalId ? "Adding…" : "Add"}
                      </button>
                      <a href={event.url} target="_blank" rel="noreferrer" aria-label={`Open ${event.title} details`}>
                        <ExternalLink aria-hidden="true" size={15} />
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section className={`${styles.panel} ${styles.diningPanel}`}>
          <div className={styles.panelHeader}>
            <div>
              <span className={styles.panelKicker}>Right now</span>
              <h2><Utensils aria-hidden="true" size={16} /> Dining</h2>
            </div>
            {DINING_SOURCE && (
              <a className={styles.iconLink} href={DINING_SOURCE.officialUrl} target="_blank" rel="noreferrer" aria-label="Open UT Dallas Dining">
                <ExternalLink aria-hidden="true" size={15} />
              </a>
            )}
          </div>

          {!diningEnabled ? (
            <p className={styles.emptyState}>Dining is off in your campus sources.</p>
          ) : diningUnavailable && diningLoaded ? (
            <div className={styles.serviceNotice} role="status">
              <div>
                <strong>Live hours temporarily unavailable</strong>
                <p>{diningMessage ?? "UT Dallas Dining is not publishing live hours right now."}</p>
              </div>
              {DINING_SOURCE && (
                <a href={DINING_SOURCE.officialUrl} target="_blank" rel="noreferrer">
                  Open Dining <ExternalLink aria-hidden="true" size={12} />
                </a>
              )}
            </div>
          ) : diningLoaded && dining.length === 0 ? (
            <p className={styles.emptyState}>No dining locations are listed as open right now.</p>
          ) : (
            <div className={styles.diningList}>
              {dining.slice(0, 7).map((location) => (
                <div className={styles.diningRow} key={`${location.area}:${location.venue}:${location.hours}`}>
                  <div>
                    <strong>{location.venue}</strong>
                    <small>{location.area}{location.boost ? " · Boost" : ""}{location.deliveryRobot ? " · Robot" : ""}</small>
                  </div>
                  <span data-closing={location.closingSoon}>{location.hours}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <ToolSection title="Academics & career" sources={groups.academics} />
      <ToolSection title="Campus life" sources={groups.campus} />
      <ToolSection title="Technology & services" sources={groups.technology} />
      <ToolSection title="Student portals" sources={portalSources} />

      <details className={styles.sourceManager}>
        <summary>
          <span>
            <School aria-hidden="true" size={16} />
            Customize campus sources
          </span>
          <small>{preferences.sourceIds.length} on</small>
        </summary>
        <div className={styles.sourceManagerActions}>
          <button type="button" onClick={() => onChange({ ...preferences, sourceIds: [...PUBLIC_UTD_INTEGRATION_IDS] })}>All on</button>
          <button type="button" onClick={() => onChange({ ...preferences, sourceIds: [] })}>All off</button>
        </div>
        <div className={styles.sourceChipGrid}>
          {UTD_INTEGRATIONS.filter((source) => source.availability !== "requires-netid").map((source) => {
            const active = preferences.sourceIds.includes(source.id);
            return (
              <button
                type="button"
                key={source.id}
                data-active={active}
                aria-pressed={active}
                onClick={() => onChange(toggleUtdIntegrationSource(preferences, source.id, !active))}
              >
                <span>{source.name}</span>
                <small>{active ? "On" : "Off"}</small>
              </button>
            );
          })}
        </div>
      </details>

      <p className={styles.securityNote}>
        NetID links always open UT Dallas directly. LifeOS does not request, scrape or store your UTD password.
      </p>
    </div>
  );
}

export function UtdIntegrationSurface() {
  const [preferences, setPreferences] = useState<UtdIntegrationPreferences>(initialPreferences);
  const [settingsHost, setSettingsHost] = useState<HTMLElement | null>(null);
  const [workspaceHost, setWorkspaceHost] = useState<HTMLElement | null>(null);
  const [navHosts, setNavHosts] = useState<HTMLElement[]>([]);
  const [utdActive, setUtdActive] = useState(false);
  const restoredUtdView = useRef(false);

  const openUtdView = useCallback(() => {
    setUtdActive(true);
    document.documentElement.dataset.lifeosUtdView = "true";
    try {
      window.sessionStorage.setItem(ACTIVE_VIEW_STORAGE_KEY, "utd");
    } catch {
      // Tab restoration is a convenience.
    }
    document.querySelector<HTMLElement>(".workspace")?.scrollTo({ top: 0, behavior: "auto" });
  }, []);

  const closeUtdView = useCallback(() => {
    setUtdActive(false);
    delete document.documentElement.dataset.lifeosUtdView;
  }, []);

  const changePreferences = useCallback((next: UtdIntegrationPreferences) => {
    const saved = saveUtdIntegrationPreferences(window.localStorage, next);
    setPreferences(saved);
    if (!saved.enabled) closeUtdView();
  }, [closeUtdView]);

  useEffect(() => {
    if (preferences.enabled) document.documentElement.dataset.lifeosUtdEnabled = "true";
    else delete document.documentElement.dataset.lifeosUtdEnabled;
    return () => {
      delete document.documentElement.dataset.lifeosUtdEnabled;
    };
  }, [preferences.enabled]);

  useEffect(() => {
    if (restoredUtdView.current) return;
    restoredUtdView.current = true;
    if (!preferences.enabled) return;
    let frame: number | null = null;
    try {
      if (window.sessionStorage.getItem(ACTIVE_VIEW_STORAGE_KEY) === "utd") {
        frame = window.requestAnimationFrame(openUtdView);
      }
    } catch {
      // Tab restoration is a convenience.
    }
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [openUtdView, preferences.enabled]);

  useEffect(() => {
    const handleNavigationClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const button = target.closest<HTMLButtonElement>(".primary-nav .nav-item");
      if (!button || button.dataset.lifeosUtdNav === "true") return;
      closeUtdView();
    };
    document.addEventListener("click", handleNavigationClick, true);
    return () => document.removeEventListener("click", handleNavigationClick, true);
  }, [closeUtdView]);

  useEffect(() => {
    let frame = 0;
    const syncHosts = () => {
      frame = 0;
      const nextSettings = document.querySelector<HTMLElement>(".settings-view");
      const nextWorkspace = document.querySelector<HTMLElement>(".workspace");
      const nextNavHosts = [...document.querySelectorAll<HTMLElement>(".primary-nav")];
      setSettingsHost((current) => current === nextSettings ? current : nextSettings);
      setWorkspaceHost((current) => current === nextWorkspace ? current : nextWorkspace);
      setNavHosts((current) => sameElements(current, nextNavHosts) ? current : nextNavHosts);
    };

    const scheduleSync = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(syncHosts);
    };
    const observer = new MutationObserver(scheduleSync);
    observer.observe(document.body, { childList: true, subtree: true });
    scheduleSync();
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <>
      {settingsHost && createPortal(
        <UtdSettings preferences={preferences} onChange={changePreferences} />,
        settingsHost,
      )}

      {preferences.enabled && navHosts.map((host, index) => createPortal(
        <button
          type="button"
          className={`nav-item ${styles.utdNavItem}`}
          data-active={utdActive}
          data-lifeos-utd-nav="true"
          aria-current={utdActive ? "page" : undefined}
          onClick={openUtdView}
        >
          <span className={styles.utdTabGlyph} aria-hidden="true">U</span>
          <span>UTD</span>
        </button>,
        host,
        `utd-nav-${index}`,
      ))}

      {workspaceHost && createPortal(
        <section className={`view ${styles.utdViewHost}`} data-lifeos-utd-view-host="true">
          <UtdCampusHub preferences={preferences} onChange={changePreferences} />
        </section>,
        workspaceHost,
      )}
    </>
  );
}
