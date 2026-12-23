"use client";

import { useMemo } from "react";
import { useLocalDay } from "@/lib/dates/use-local-day";

/** The day a new item starts on: today, also after a night in the background. */
export function useLifeOSCalendarSession(): { selectedDate: Date } {
  const today = useLocalDay();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new day is the only reason for a new date
  const selectedDate = useMemo(() => new Date(), [today]);
  return { selectedDate };
}
