"use client";

import type { LifeOSCommand } from "@lifeos/commands";
import { CalendarDays, ExternalLink, School, Utensils } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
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
const DINING_SOURCE = UTD_INTEGRATIONS.find((item) => item.id === "dining");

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
  if (source.availability === "requires-netid") return "NetID portal";
  return "Official link";
}

function UtdSettings({
  preferences,
  onChange,
}: {
  preferences: UtdIntegrationPreferences;
  onChange(next: UtdIntegrationPreferences): void;
}) {
  const publicSources = UTD_INTEGRATIONS.filter((item) => item.availability !== "requires-netid");
  const portalSources = UTD_INTEGRATIONS.filter((item) => item.availability === "requires-netid");
  const selectedPublicCount = preferences.sourceIds.filter((id) => PUBLIC_UTD_INTEGRATION_IDS.includes(id)).length;

  return (
    <section className={styles.settingsPanel} aria-labelledby="utd-integrations-title">
      <div className={styles.headingRow}>
        <div className={styles.headingCopy}>
          <h2 id="utd-integrations-title">UT Dallas</h2>
          <p>One opt-in turns on every public campus source. Turn off anything you do not want below.</p>
          <div className={styles.integrationSummary}>
            <span data-active={preferences.enabled}>{preferences.enabled ? "Campus hub on" : "Off by default"}</span>
            {preferences.enabled && <small>{selectedPublicCount} of {PUBLIC_UTD_INTEGRATION_IDS.length} public sources enabled</small>}
          </div>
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
        <div className={styles.quickActions}>
          <button
            type="button"
            onClick={() => onChange({ ...preferences, sourceIds: [...PUBLIC_UTD_INTEGRATION_IDS] })}
          >
            Turn all on
          </button>
          <button
            type="button"
            onClick={() => onChange({ ...preferences, sourceIds: [] })}
          >
            Turn all off
          </button>
        </div>
      )}

      <div className={styles.group}>
        <h3 className={styles.groupTitle}>Public campus sources</h3>
        <div className={styles.sourceList}>
          {publicSources.map((source) => {
            const active = preferences.sourceIds.includes(source.id);
            return (
              <div className={styles.sourceRow} key={source.id}>
                <div className={styles.sourceCopy}>
                  <strong>{source.name}</strong>
                  <p>{source.description}</p>
                  <div className={styles.sourceMeta}>
                    <span className={styles.badge} data-kind={source.availability}>{availabilityLabel(source)}</span>
                    <a className={styles.officialLink} href={source.officialUrl} target="_blank" rel="noreferrer">
                      Official <ExternalLink aria-hidden="true" size={11} />
                    </a>
                  </div>
                </div>
                <button
                  type="button"
                  className={styles.sourceSwitch}
                  role="switch"
                  aria-checked={active}
                  aria-label={`${active ? "Disable" : "Enable"} ${source.name}`}
                  data-active={active}
                  disabled={!preferences.enabled}
                  onClick={() => onChange(toggleUtdIntegrationSource(preferences, source.id, !active))}
                />
              </div>
            );
          })}
        </div>
      </div>

      <div className={styles.group}>
        <h3 className={styles.groupTitle}>NetID systems</h3>
        <div className={styles.sourceList}>
          {portalSources.map((source) => (
            <div className={styles.sourceRow} key={source.id}>
              <div className={styles.sourceCopy}>
                <strong>{source.name}</strong>
                <p>{source.description}</p>
                <span className={styles.badge} data-kind={source.availability}>{availabilityLabel(source)}</span>
              </div>
              <a className={styles.portalLink} href={source.officialUrl} target="_blank" rel="noreferrer">
                Open <ExternalLink aria-hidden="true" size={12} />
              </a>
            </div>
          ))}
        </div>
        <p className={styles.note}>LifeOS never asks for or stores your NetID password. These remain official portal links until UT Dallas exposes a supported authorization path.</p>
      </div>
    </section>
  );
}

function formatEventTime(event: UtdEventCandidate): string {
  const start = new Date(event.start);
  if (event.allDay) return start.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  return `${start.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} · ${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

function UtdCampusCard({ preferences }: { preferences: UtdIntegrationPreferences }) {
  const [events, setEvents] = useState<UtdEventCandidate[]>([]);
  const [loadedEventKey, setLoadedEventKey] = useState("");
  const [dining, setDining] = useState<UtdDiningLocation[]>([]);
  const [diningLoaded, setDiningLoaded] = useState(false);
  const [diningUnavailable, setDiningUnavailable] = useState(false);
  const [diningMessage, setDiningMessage] = useState<string | null>(null);
  const [eventError, setEventError] = useState<string | null>(null);
  const [diningError, setDiningError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<string>>(readAddedEvents);
  const [expanded, setExpanded] = useState(false);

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
  const quickLinks = selected.filter((item) => item.kind !== "events" && item.id !== "dining");
  const visibleEvents = loadedEventKey === eventKey ? events : [];
  const visibleDining = diningEnabled && diningLoaded ? dining : [];
  const liveSourceCount = selected.filter((item) => item.availability === "live").length;

  useEffect(() => {
    if (!preferences.enabled || !eventKey) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ days: "60" });
    eventSourceIds.forEach((id) => params.append("source", id));
    void fetch(`/api/integrations/utd/events?${params}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as { events?: UtdEventCandidate[]; error?: string };
        if (!response.ok) throw new Error(body.error || "UTD events are unavailable.");
        setEvents(body.events ?? []);
        setLoadedEventKey(eventKey);
        setEventError(null);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setLoadedEventKey(eventKey);
        setEventError(error instanceof Error ? error.message : "UTD events are unavailable.");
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
        setDiningError(null);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setDining([]);
        setDiningLoaded(true);
        setDiningUnavailable(true);
        setDiningMessage("Live dining hours are temporarily unavailable.");
        setDiningError(error instanceof Error ? error.message : "UTD Dining is unavailable.");
      });
    return () => controller.abort();
  }, [diningEnabled, preferences.enabled]);

  const addEvent = useCallback(async (event: UtdEventCandidate) => {
    if (adding) return;
    setAdding(event.externalId);
    setEventError(null);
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
    } catch (error) {
      setEventError(error instanceof Error ? error.message : "LifeOS could not add that UTD event.");
    } finally {
      setAdding(null);
    }
  }, [adding]);

  const eventLimit = expanded ? 12 : 4;
  const diningLimit = expanded ? 10 : 4;
  const quickLinkLimit = expanded ? 20 : 6;
  const hasExpandableContent = visibleEvents.length > 4 || visibleDining.length > 4 || quickLinks.length > 6;

  return (
    <section className={styles.campusCard} aria-labelledby="utd-campus-title">
      <div className={styles.cardHeader}>
        <div>
          <h2 id="utd-campus-title"><School aria-hidden="true" size={15} /> UT Dallas</h2>
          <p>Live campus info and things worth knowing. Events affect your schedule only after you add them.</p>
          <div className={styles.cardStatus} aria-label="UT Dallas integration status">
            <span>{selected.length} sources on</span>
            <span data-live="true">{liveSourceCount} live</span>
          </div>
        </div>
        {hasExpandableContent && (
          <button className={styles.officialLink} type="button" onClick={() => setExpanded((value) => !value)}>
            {expanded ? "Show less" : "See more"}
          </button>
        )}
      </div>

      {eventSourceIds.length > 0 && (
        <div className={styles.section}>
          <h3><CalendarDays aria-hidden="true" size={12} /> Coming up at UTD</h3>
          {eventError && loadedEventKey === eventKey && <p className={styles.empty} role="status">{eventError}</p>}
          {!eventError && loadedEventKey === eventKey && visibleEvents.length === 0 && <p className={styles.empty}>No matching upcoming events right now.</p>}
          <div className={styles.eventList}>
            {visibleEvents.slice(0, eventLimit).map((event) => {
              const alreadyAdded = added.has(event.externalId);
              return (
                <article className={styles.eventCard} key={event.externalId}>
                  <div className={styles.eventTop}>
                    <strong>{event.title}</strong>
                    <span className={styles.eventTime}>{formatEventTime(event)}</span>
                  </div>
                  {event.location && <div className={styles.eventLocation}>{event.location}</div>}
                  <div className={styles.eventActions}>
                    <button
                      type="button"
                      disabled={alreadyAdded || adding === event.externalId}
                      onClick={() => void addEvent(event)}
                    >
                      {alreadyAdded ? "Added" : adding === event.externalId ? "Adding…" : "Add to LifeOS"}
                    </button>
                    <a href={event.url} target="_blank" rel="noreferrer">Details <ExternalLink aria-hidden="true" size={11} /></a>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {diningEnabled && (
        <div className={styles.section}>
          <h3><Utensils aria-hidden="true" size={12} /> Dining open now</h3>
          {diningUnavailable && diningLoaded ? (
            <div className={styles.serviceNotice} role="status">
              <div>
                <strong>Live hours temporarily unavailable</strong>
                <p>{diningMessage ?? "UT Dallas Dining is not publishing live hours right now."}</p>
              </div>
              {DINING_SOURCE && (
                <a className={styles.portalLink} href={DINING_SOURCE.officialUrl} target="_blank" rel="noreferrer">
                  Open Dining <ExternalLink aria-hidden="true" size={11} />
                </a>
              )}
            </div>
          ) : (
            <>
              {diningError && diningLoaded && <p className={styles.empty} role="status">{diningError}</p>}
              {!diningError && diningLoaded && visibleDining.length === 0 && <p className={styles.empty}>No dining locations are listed as open right now.</p>}
              <div className={styles.diningList}>
                {visibleDining.slice(0, diningLimit).map((location) => (
                  <div className={styles.diningRow} key={`${location.area}:${location.venue}:${location.hours}`}>
                    <div>
                      <strong>{location.venue}</strong>
                      <small>{location.area}{location.boost ? " · Boost" : ""}{location.deliveryRobot ? " · Robot delivery" : ""}</small>
                    </div>
                    <span className={styles.diningHours} data-closing={location.closingSoon}>{location.hours}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {quickLinks.length > 0 && (
        <div className={styles.section}>
          <h3>Campus tools</h3>
          <div className={styles.quickActions}>
            {quickLinks.slice(0, quickLinkLimit).map((source) => (
              <a className={styles.portalLink} key={source.id} href={source.officialUrl} target="_blank" rel="noreferrer">
                {source.name} <ExternalLink aria-hidden="true" size={11} />
              </a>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

export function UtdIntegrationSurface() {
  const [preferences, setPreferences] = useState<UtdIntegrationPreferences>(initialPreferences);
  const [settingsHost, setSettingsHost] = useState<HTMLElement | null>(null);
  const [todayHost, setTodayHost] = useState<HTMLElement | null>(null);

  const changePreferences = useCallback((next: UtdIntegrationPreferences) => {
    const saved = saveUtdIntegrationPreferences(window.localStorage, next);
    setPreferences(saved);
  }, []);

  useEffect(() => {
    let frame = 0;
    const syncHosts = () => {
      frame = 0;
      const settings = document.querySelector<HTMLElement>(".settings-view");
      let nextSettings = settings?.querySelector<HTMLElement>("[data-lifeos-utd-settings-host]") ?? null;
      if (settings && !nextSettings) {
        nextSettings = document.createElement("div");
        nextSettings.dataset.lifeosUtdSettingsHost = "true";
        settings.appendChild(nextSettings);
      }

      const today = document.querySelector<HTMLElement>(".today-view");
      let nextToday = today?.querySelector<HTMLElement>("[data-lifeos-utd-today-host]") ?? null;
      if (today && !nextToday) {
        nextToday = document.createElement("div");
        nextToday.dataset.lifeosUtdTodayHost = "true";
        const dayStrip = today.querySelector<HTMLElement>(".day-strip");
        if (dayStrip?.parentElement) dayStrip.parentElement.insertBefore(nextToday, dayStrip.nextSibling);
        else today.insertBefore(nextToday, today.firstChild);
      }

      setSettingsHost((current) => current === nextSettings ? current : nextSettings);
      setTodayHost((current) => current === nextToday ? current : nextToday);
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
      {todayHost && preferences.enabled && preferences.sourceIds.length > 0 && createPortal(
        <UtdCampusCard preferences={preferences} />,
        todayHost,
      )}
    </>
  );
}
