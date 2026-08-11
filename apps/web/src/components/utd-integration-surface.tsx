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
  loadUtdIntegrationPreferences,
  saveUtdIntegrationPreferences,
  toggleUtdIntegrationSource,
  type UtdIntegrationPreferences,
} from "@/lib/integrations/utd/preferences";
import {
  UTD_INTEGRATIONS,
  type UtdIntegrationDefinition,
} from "@/lib/integrations/utd/registry";
import styles from "./utd-integration-surface.module.css";

const ADDED_EVENTS_KEY = "lifeos.utd-added-events.v1";

function readAddedEvents(): Set<string> {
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
    // The authoritative LifeOS event remains saved even if this convenience cache is unavailable.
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
  const id = `utd-event:${event.externalId}`;
  return {
    schemaVersion: 1,
    id,
    receivedAt,
    input: {
      modality: "external",
      text: `Add UT Dallas event: ${event.title}`,
    },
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

  const setAllPublic = (active: boolean) => {
    onChange({
      ...preferences,
      sourceIds: active ? publicSources.map((item) => item.id) : [],
    });
  };

  return (
    <section className={styles.settingsPanel} aria-labelledby="utd-integrations-title">
      <div className={styles.headingRow}>
        <div className={styles.headingCopy}>
          <h2 id="utd-integrations-title">UT Dallas</h2>
          <p>Campus data is opt in. Suggestions never become LifeOS commitments until you add them.</p>
        </div>
        <button
          type="button"
          className={styles.masterSwitch}
          role="switch"
          aria-checked={preferences.enabled}
          aria-label="Enable UT Dallas integrations"
          data-active={preferences.enabled}
          onClick={() => onChange({ ...preferences, enabled: !preferences.enabled })}
        />
      </div>

      <div className={styles.quickActions}>
        <button type="button" disabled={!preferences.enabled} onClick={() => setAllPublic(true)}>Select all public</button>
        <button type="button" disabled={!preferences.enabled} onClick={() => setAllPublic(false)}>Clear public</button>
      </div>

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
                <div className={styles.sourceMeta}>
                  <span className={styles.badge} data-kind={source.availability}>{availabilityLabel(source)}</span>
                </div>
              </div>
              <a className={styles.portalLink} href={source.officialUrl} target="_blank" rel="noreferrer">
                Open <ExternalLink aria-hidden="true" size={12} />
              </a>
            </div>
          ))}
        </div>
        <p className={styles.note}>LifeOS does not ask for or store your NetID password. Portal-only sources stay links until UT Dallas exposes a supported authorization path.</p>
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
  const [dining, setDining] = useState<UtdDiningLocation[]>([]);
  const [eventError, setEventError] = useState<string | null>(null);
  const [diningError, setDiningError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<Set<string>>(() => new Set());
  const [expanded, setExpanded] = useState(false);

  const selected = useMemo(
    () => UTD_INTEGRATIONS.filter((item) => preferences.sourceIds.includes(item.id)),
    [preferences.sourceIds],
  );
  const eventSourceIds = useMemo(
    () => selected.filter((item) => item.kind === "events" && item.availability === "live").map((item) => item.id),
    [selected],
  );
  const diningEnabled = preferences.sourceIds.includes("dining");
  const quickLinks = selected.filter((item) => item.kind !== "events" && item.id !== "dining");

  useEffect(() => setAdded(readAddedEvents()), []);

  useEffect(() => {
    if (!preferences.enabled || eventSourceIds.length === 0) {
      setEvents([]);
      setEventError(null);
      return;
    }
    const controller = new AbortController();
    const params = new URLSearchParams({ days: "60" });
    eventSourceIds.forEach((id) => params.append("source", id));
    void fetch(`/api/integrations/utd/events?${params}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as { events?: UtdEventCandidate[]; error?: string };
        if (!response.ok) throw new Error(body.error || "UTD events are unavailable.");
        setEvents(body.events ?? []);
        setEventError(null);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setEventError(error instanceof Error ? error.message : "UTD events are unavailable.");
      });
    return () => controller.abort();
  }, [preferences.enabled, eventSourceIds]);

  useEffect(() => {
    if (!preferences.enabled || !diningEnabled) {
      setDining([]);
      setDiningError(null);
      return;
    }
    const controller = new AbortController();
    void fetch("/api/integrations/utd/dining", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as { openNow?: UtdDiningLocation[]; error?: string };
        if (!response.ok) throw new Error(body.error || "UTD Dining is unavailable.");
        setDining(body.openNow ?? []);
        setDiningError(null);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setDiningError(error instanceof Error ? error.message : "UTD Dining is unavailable.");
      });
    return () => controller.abort();
  }, [preferences.enabled, diningEnabled]);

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

  return (
    <section className={styles.campusCard} aria-labelledby="utd-campus-title">
      <div className={styles.cardHeader}>
        <div>
          <h2 id="utd-campus-title"><School aria-hidden="true" size={15} /> UT Dallas</h2>
          <p>Your selected campus sources. Nothing below blocks your schedule until you add it.</p>
        </div>
        {(events.length > eventLimit || dining.length > diningLimit) && (
          <button className={styles.officialLink} type="button" onClick={() => setExpanded((value) => !value)}>
            {expanded ? "Show less" : "Browse more"}
          </button>
        )}
      </div>

      {eventSourceIds.length > 0 && (
        <div className={styles.section}>
          <h3><CalendarDays aria-hidden="true" size={12} /> Campus events</h3>
          {eventError && <p className={styles.empty} role="status">{eventError}</p>}
          {!eventError && events.length === 0 && <p className={styles.empty}>No matching upcoming events right now.</p>}
          <div className={styles.eventList}>
            {events.slice(0, eventLimit).map((event) => {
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
          {diningError && <p className={styles.empty} role="status">{diningError}</p>}
          {!diningError && dining.length === 0 && <p className={styles.empty}>No dining locations are listed as open right now.</p>}
          <div className={styles.diningList}>
            {dining.slice(0, diningLimit).map((location) => (
              <div className={styles.diningRow} key={`${location.area}:${location.venue}:${location.hours}`}>
                <div>
                  <strong>{location.venue}</strong>
                  <small>{location.area}{location.boost ? " · Boost" : ""}{location.deliveryRobot ? " · Robot delivery" : ""}</small>
                </div>
                <span className={styles.diningHours} data-closing={location.closingSoon}>{location.hours}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {quickLinks.length > 0 && (
        <div className={styles.section}>
          <h3>Campus shortcuts</h3>
          <div className={styles.quickActions}>
            {quickLinks.map((source) => (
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
  const [preferences, setPreferences] = useState<UtdIntegrationPreferences>(DEFAULT_UTD_INTEGRATION_PREFERENCES);
  const [settingsHost, setSettingsHost] = useState<HTMLElement | null>(null);
  const [todayHost, setTodayHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setPreferences(loadUtdIntegrationPreferences(window.localStorage));
  }, []);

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
        settings.append(nextSettings);
      }

      const today = document.querySelector<HTMLElement>(".today-view");
      let nextToday = today?.querySelector<HTMLElement>("[data-lifeos-utd-today-host]") ?? null;
      if (today && !nextToday) {
        nextToday = document.createElement("div");
        nextToday.dataset.lifeosUtdTodayHost = "true";
        const dayStrip = today.querySelector(".day-strip");
        if (dayStrip?.parentElement) dayStrip.insertAdjacentElement("afterend", nextToday);
        else today.prepend(nextToday);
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
