import type { Event } from "@lifeos/core";
import { eventOccurrencesInWindow, type SchedulerWindow } from "@lifeos/scheduler";
import { defaultCampusTransition, estimateTransition } from "@/lib/planning/transition-time";

interface LocatedOccurrence {
  event: Event;
  start: string;
  end: string;
  location?: string;
}

function locationFromNotes(notes?: string): string | undefined {
  const match = notes?.match(/(?:^|\n)Location:\s*([^\n]+)/i);
  return match?.[1]?.trim() || undefined;
}

function occurrences(events: Event[], window: SchedulerWindow, timeZone: string): LocatedOccurrence[] {
  return events
    .filter((event) => event.schedulingType === "fixed")
    .flatMap((event) => eventOccurrencesInWindow(event, window, timeZone).map((occurrence) => ({
      event,
      ...occurrence,
      location: locationFromNotes(event.notes),
    })))
    .sort((left, right) => left.start.localeCompare(right.start) || left.end.localeCompare(right.end) || left.event.id.localeCompare(right.event.id));
}

/**
 * Creates ephemeral fixed events used only by the scheduler. They never enter the user's
 * calendar/snapshot; they simply make known travel/preparation time unavailable to flexible work.
 */
export function transitionReservations(
  events: Event[],
  window: SchedulerWindow,
  timeZone: string,
): Event[] {
  const fixed = occurrences(events, window, timeZone);
  const windowStart = Date.parse(window.start);
  const result: Event[] = [];

  for (let index = 0; index < fixed.length; index += 1) {
    const current = fixed[index];
    if (!current.location) continue;

    let previousLocation: string | undefined;
    for (let previousIndex = index - 1; previousIndex >= 0; previousIndex -= 1) {
      const previous = fixed[previousIndex];
      if (Date.parse(previous.end) > Date.parse(current.start)) continue;
      if (previous.location) previousLocation = previous.location;
      break;
    }

    const estimate = estimateTransition(
      current.start,
      defaultCampusTransition(previousLocation, current.location),
    );
    const start = Math.max(windowStart, Date.parse(estimate.leaveBy));
    const end = Date.parse(current.start);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;

    const createdAt = window.start;
    result.push({
      id: `transition:${current.event.id}:${current.start}`,
      title: `Transition to ${current.location}`,
      start: new Date(start).toISOString(),
      end: new Date(end).toISOString(),
      category: "Transition",
      schedulingType: "fixed",
      notes: `Location: ${current.location}`,
      createdAt,
      updatedAt: createdAt,
      source: { kind: "integration", provider: "lifeos-transition" },
    });
  }

  return result;
}
