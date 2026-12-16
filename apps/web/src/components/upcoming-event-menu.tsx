"use client";

/** The hold menu for every Calendar event, whichever list or grid it is in. */
import { CalendarDays, ExternalLink, Share } from "lucide-react";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useHold, useHoldMenu } from "@/components/hold-menu";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { upcomingEventDay, upcomingEventTime } from "@/lib/planning/upcoming-calendar-presentation";

const EventMenuContext = createContext<(event: UtdEventCandidate) => void>(() => undefined);

export function UpcomingEventMenu({ onSelect, children }: { onSelect(event: UtdEventCandidate): void; children: ReactNode }) {
  const { open, sheet } = useHoldMenu();
  const show = useMemo(() => (event: UtdEventCandidate) => open({
    title: event.title,
    detail: [upcomingEventDay(event), upcomingEventTime(event), event.location].filter(Boolean).join(" · "),
    actions: [
      { label: "Details", icon: CalendarDays, onSelect: () => onSelect(event) },
      { label: "Share", icon: Share, onSelect: () => void shareEvent(event) },
      { label: "Official page", icon: ExternalLink, onSelect: () => window.open(event.url, "_blank", "noopener") },
    ],
  }), [onSelect, open]);
  return <EventMenuContext.Provider value={show}>{children}{sheet}</EventMenuContext.Provider>;
}

/** Spread `hold(event)` on an event's button. */
export function useEventHold() {
  const show = useContext(EventMenuContext);
  const hold = useHold();
  return (event: UtdEventCandidate) => hold(() => show(event));
}

async function shareEvent(event: UtdEventCandidate): Promise<void> {
  try {
    if (navigator.share) await navigator.share({ title: event.title, url: event.url });
    else await navigator.clipboard.writeText(event.url);
  } catch { /* Closing the share sheet is not an error. */ }
}
