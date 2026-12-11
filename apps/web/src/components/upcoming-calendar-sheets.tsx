"use client";

import type { Event as LifeOSEvent } from "@lifeos/core";
import { ExternalLink, Plus, X } from "lucide-react";
import { ModalSheet } from "./modal-sheet";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import type { CalendarAvailability } from "@/lib/planning/calendar-availability";
import {
  UPCOMING_PRIORITY_LABELS as PRIORITY_LABELS,
  isOngoingUpcomingEvent,
  upcomingCategoryLabel as categoryLabel,
  upcomingConflictTime as conflictTime,
  upcomingEventDay as eventDay,
  upcomingEventStatus as eventStatus,
  upcomingEventTime as eventTime,
  upcomingSourceLabel as sourceLabel,
} from "@/lib/planning/upcoming-calendar-presentation";
import { upcomingCalendarViewStyles as styles } from "@/components/lifeos-style-classes";

interface UpcomingDaySheetProps {
  date: Date;
  events: UtdEventCandidate[];
  onClose(): void;
  onSelect(event: UtdEventCandidate): void;
}

export function UpcomingDaySheet({ date, events, onClose, onSelect }: UpcomingDaySheetProps) {
  return (
    <ModalSheet label="Day events" onClose={onClose} busy={false} className={styles.sheet}>
      <div className={styles.sheetHeader}>
        <div><span>Day view</span><h2>{date.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</h2></div>
        <button type="button" aria-label="Close" onClick={onClose}><X size={18} /></button>
      </div>
      <div className={styles.sheetList}>
        {events.length === 0 ? <p>No matching events.</p> : events.map((event) => (
          <button key={`day-${event.externalId}`} type="button" onClick={() => onSelect(event)}>
            <span>{eventTime(event)}</span>
            <strong>{event.title}</strong>
            <small>{[categoryLabel(event), event.location].filter(Boolean).join(" · ")}</small>
          </button>
        ))}
      </div>
    </ModalSheet>
  );
}

interface UpcomingOverflowSheetProps {
  events: UtdEventCandidate[];
  onClose(): void;
  onSelect(event: UtdEventCandidate): void;
}

export function UpcomingOverflowSheet({ events, onClose, onSelect }: UpcomingOverflowSheetProps) {
  return (
    <ModalSheet label="More events" onClose={onClose} busy={false} className={styles.sheet}>
      <div className={styles.sheetHeader}>
        <div><span>Crowded time</span><h2>{events.length} more events</h2></div>
        <button type="button" aria-label="Close" onClick={onClose}><X size={18} /></button>
      </div>
      <div className={styles.sheetList}>
        {events.map((event) => (
          <button key={`overflow-${event.externalId}`} type="button" onClick={() => onSelect(event)}>
            <span>{eventTime(event)}</span>
            <strong>{event.title}</strong>
            <small>{[categoryLabel(event), event.location].filter(Boolean).join(" · ")}</small>
          </button>
        ))}
      </div>
    </ModalSheet>
  );
}

interface UpcomingDetailSheetProps {
  event: UtdEventCandidate;
  calendarEvents: LifeOSEvent[];
  availabilityById: Record<string, CalendarAvailability>;
  availability: CalendarAvailability | null;
  availabilityLoading: boolean;
  alreadyAdded: boolean;
  adding: boolean;
  onClose(): void;
  onAdd?(): void;
}

export function UpcomingDetailSheet({
  event,
  calendarEvents,
  availabilityById,
  availability,
  availabilityLoading,
  alreadyAdded,
  adding,
  onClose,
  onAdd,
}: UpcomingDetailSheetProps) {
  const status = eventStatus(event, calendarEvents, availabilityById, availabilityLoading);
  // A term-long span isn't one meeting; adding it would block months of My Calendar.
  const ongoing = isOngoingUpcomingEvent(event);

  return (
    <ModalSheet label={event.title} onClose={onClose} busy={adding} className={styles.detailSheet}>
      <div className={styles.detailHeader}>
        <div>
          <span>{categoryLabel(event)} · {sourceLabel(event)}</span>
          <h2>{event.title}</h2>
          <div className={styles.detailPills}>
            {event.priority && event.priority !== "skip" && <span data-priority={event.priority}>{PRIORITY_LABELS[event.priority]}</span>}
            {status && <span data-state={status.state}>{status.label}</span>}
          </div>
        </div>
        <button type="button" aria-label="Close" onClick={onClose}><X size={18} /></button>
      </div>

      <div className={styles.detailBody}>
        <div className={styles.detailWhen}><strong>{eventDay(event)}</strong><span>{eventTime(event)}</span>{event.location && <span>{event.location}</span>}</div>
        {ongoing && (
          <div className={styles.availabilityBox} data-state="ongoing">
            <strong>Ongoing event</strong>
            <div><span>Check the official page for meeting days and times, then add the one you&rsquo;ll attend.</span></div>
          </div>
        )}
        {!alreadyAdded && !ongoing && (
          <div className={styles.availabilityBox} data-state={availabilityLoading ? "checking" : availability?.free ? "free" : availability ? "conflict" : "unknown"}>
            <strong>{availabilityLoading ? "Checking your schedule…" : availability?.free ? "This fits your schedule" : availability ? "This conflicts with your schedule" : "Availability unavailable"}</strong>
            {availability && !availability.free && (
              <div>{availability.conflicts.slice(0, 4).map((conflict) => <span key={`${conflict.kind}-${conflict.id}-${conflict.start}`}>{conflict.title} · {conflictTime(conflict.start, conflict.end)}</span>)}</div>
            )}
          </div>
        )}
        {event.priorityReason && <div className={styles.reasonBox}><span>Why LifeOS surfaced it</span><p>{event.priorityReason}</p></div>}
        {event.description && <p className={styles.description}>{event.description}</p>}
      </div>

      <div className={styles.detailActions}>
        <a href={event.url} target="_blank" rel="noreferrer"><ExternalLink size={15} /> Official source</a>
        {!ongoing && onAdd && (
          <button type="button" className={styles.addButton} disabled={adding || alreadyAdded} onClick={onAdd}>
            <Plus size={15} />
            {alreadyAdded ? "Already in My Calendar" : adding ? "Adding…" : availability && !availability.free ? "Add anyway" : "Add to My Calendar"}
          </button>
        )}
      </div>
    </ModalSheet>
  );
}
