"use client";

import { CalendarDays, Plus, Sparkles, X } from "lucide-react";
import { formatTime } from "@/lib/dates/calendar";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import type { UpcomingFilter } from "@/lib/planning/week-view-presentation";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import { weekViewStyles as styles } from "@/components/lifeos-style-classes";

interface WeekDiscoveryPanelProps {
  filter: UpcomingFilter;
  onFilterChange(filter: UpcomingFilter): void;
  freeOnly: boolean;
  onFreeOnlyChange(value: boolean): void;
  loading: boolean;
  error: string | null;
  events: UtdEventCandidate[];
  timeFormat: LifeOSPreferences["timeFormat"];
  addingEventId: string | null;
  canAdd: boolean;
  onClose(): void;
  onSelectEvent(event: UtdEventCandidate): void;
  onAddEvent(event: UtdEventCandidate): Promise<void>;
}

export function WeekDiscoveryPanel({
  filter,
  onFilterChange,
  freeOnly,
  onFreeOnlyChange,
  loading,
  error,
  events,
  timeFormat,
  addingEventId,
  canAdd,
  onClose,
  onSelectEvent,
  onAddEvent,
}: WeekDiscoveryPanelProps) {
  return (
    <aside className={styles.discoveryPanel} aria-label="Discover events">
      <header className={styles.discoveryHeader}>
        <div>
          <span><Sparkles aria-hidden="true" size={14} /> Optional</span>
          <h2>Discover</h2>
          <p>Browse ideas here. Nothing enters your calendar until you add it.</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close Discover"><X aria-hidden="true" size={16} /></button>
      </header>

      <div className={styles.discoveryFilters} role="group" aria-label="Discover filters">
        {([["all", "All"], ["career", "Career"], ["engineering", "Engineering"]] as const).map(([value, label]) => (
          <button key={value} type="button" data-active={filter === value || undefined} onClick={() => onFilterChange(value)}>{label}</button>
        ))}
        <label data-active={freeOnly || undefined}>
          <input type="checkbox" checked={freeOnly} onChange={(event) => onFreeOnlyChange(event.target.checked)} />
          <span>Free time</span>
        </label>
      </div>

      {loading || error ? (
        <p className={styles.discoveryStatus} role={error ? "alert" : "status"}>{error ?? "Finding events…"}</p>
      ) : events.length === 0 ? (
        <div className={styles.discoveryEmpty}><CalendarDays aria-hidden="true" size={18} /><strong>No suggestions this week</strong><span>Your personal calendar stays exactly as it is.</span></div>
      ) : (
        <ol className={styles.discoveryList}>
          {events.slice(0, 12).map((event) => {
            const start = new Date(event.start);
            const end = new Date(event.end);
            return (
              <li key={event.externalId}>
                <button type="button" className={styles.discoveryEvent} onClick={() => onSelectEvent(event)}>
                  <span>{start.toLocaleDateString("en", { weekday: "short", month: "short", day: "numeric" })}</span>
                  <strong>{event.title}</strong>
                  <small>{event.allDay ? "All day" : `${formatTime(start, timeFormat)}–${formatTime(end, timeFormat)}`}{event.location ? ` · ${event.location}` : ""}</small>
                </button>
                <button
                  type="button"
                  className={styles.discoveryAdd}
                  aria-label={`Add ${event.title} to Calendar`}
                  disabled={!canAdd || addingEventId === event.externalId}
                  onClick={() => void onAddEvent(event)}
                >
                  {addingEventId === event.externalId ? "…" : <Plus aria-hidden="true" size={14} />}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </aside>
  );
}
