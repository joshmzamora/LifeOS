"use client";

import { useCallback, useEffect, useState } from "react";
import { profileSessionStorage } from "@/lib/storage/profile-storage";

const SELECTED_DATE_STORAGE_KEY = "lifeos.selected-date.v1";
const WEEK_ANCHOR_STORAGE_KEY = "lifeos.week-anchor.v1";

function saveSessionValue(key: string, value: string): void {
  try {
    profileSessionStorage().setItem(key, value);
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

  const changeSelectedDate = useCallback((date: Date) => {
    setSelectedDate(date);
    saveSessionValue(SELECTED_DATE_STORAGE_KEY, date.toISOString());
  }, []);

  const changeWeekAnchor = useCallback((date: Date) => {
    setWeekAnchor(date);
    saveSessionValue(WEEK_ANCHOR_STORAGE_KEY, date.toISOString());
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
