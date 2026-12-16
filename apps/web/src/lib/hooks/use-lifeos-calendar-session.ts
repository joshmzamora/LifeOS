"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toDateInputValue } from "@/lib/dates/calendar";
import { useLocalDay } from "@/lib/dates/use-local-day";
import { profileSessionStorage } from "@/lib/storage/profile-storage";

const SELECTED_DATE_STORAGE_KEY = "lifeos.selected-date.v1";
const WEEK_ANCHOR_STORAGE_KEY = "lifeos.week-anchor.v1";

/** Today is not saved: a later reload should open on that day, not on the day Today was tapped. */
function saveSessionDate(key: string, date: Date): void {
  try {
    if (toDateInputValue(date) === toDateInputValue(new Date())) profileSessionStorage().removeItem(key);
    else profileSessionStorage().setItem(key, date.toISOString());
  } catch {
    // Session restoration is optional.
  }
}

export function useLifeOSCalendarSession() {
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [weekAnchor, setWeekAnchor] = useState<Date>(() => new Date());

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const date = profileSessionStorage().getItem(SELECTED_DATE_STORAGE_KEY);
        const anchor = profileSessionStorage().getItem(WEEK_ANCHOR_STORAGE_KEY);
        if (date && Number.isFinite(Date.parse(date))) setSelectedDate(new Date(date));
        if (anchor && Number.isFinite(Date.parse(anchor))) setWeekAnchor(new Date(anchor));
      } catch {
        // Optional session memory.
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  // While the calendar sits on today, follow it into the next day and week. A week the user opened stays.
  const today = useLocalDay();
  const followedDay = useRef(today);
  useEffect(() => {
    const previous = followedDay.current;
    if (previous === today) return;
    followedDay.current = today;
    const follow = (date: Date) => toDateInputValue(date) === previous ? new Date() : date;
    setSelectedDate(follow);
    setWeekAnchor(follow);
  }, [today]);

  const changeSelectedDate = useCallback((date: Date) => {
    setSelectedDate(date);
    saveSessionDate(SELECTED_DATE_STORAGE_KEY, date);
  }, []);

  const changeWeekAnchor = useCallback((date: Date) => {
    setWeekAnchor(date);
    saveSessionDate(WEEK_ANCHOR_STORAGE_KEY, date);
  }, []);

  const selectFromWeek = useCallback((date: Date) => {
    changeSelectedDate(date);
    changeWeekAnchor(date);
  }, [changeSelectedDate, changeWeekAnchor]);

  return {
    selectedDate,
    weekAnchor,
    changeSelectedDate,
    changeWeekAnchor,
    selectFromWeek,
  };
}
