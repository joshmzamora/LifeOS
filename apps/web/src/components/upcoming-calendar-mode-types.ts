import type { Event as LifeOSEvent } from "@lifeos/core";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import type { CalendarAvailability } from "@/lib/planning/calendar-availability";

export interface UpcomingModeSharedProps {
  calendarEvents: LifeOSEvent[];
  availabilityById: Record<string, CalendarAvailability>;
  weekAvailabilityLoading: boolean;
  onSelect(event: UtdEventCandidate): void;
}
