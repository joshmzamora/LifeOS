"use client";

import { useCallback, useEffect, useState } from "react";
import {
  completeOutlookCalendarAuthorization,
  disconnectOutlookCalendar,
  fetchSelectedOutlookEvents,
  getOutlookCalendarConnectionState,
  listOutlookCalendars,
  type OutlookCalendarChoice,
  type OutlookCalendarConnectionState,
  type OutlookCalendarEvent,
} from "@/lib/integrations/outlook/outlook-calendar-access";
import {
  readSelectedCalendars,
  saveSelectedCalendars,
} from "@/lib/trackers/tracker-storage";

export function useTrackerOutlook(ready: boolean) {
  const [outlook, setOutlook] = useState<OutlookCalendarConnectionState>({ configured: false, connected: false });
  const [calendars, setCalendars] = useState<OutlookCalendarChoice[]>([]);
  const [selectedCalendarIds, setSelectedCalendarIds] = useState<string[]>([]);
  const [events, setEvents] = useState<OutlookCalendarEvent[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const refreshEvents = useCallback(async (calendarIds: string[]) => {
    if (calendarIds.length === 0 || !getOutlookCalendarConnectionState().connected) {
      setEvents([]);
      return;
    }

    setLoading(true);
    setError("");
    try {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setDate(end.getDate() + 1);
      setEvents(await fetchSelectedOutlookEvents(calendarIds, start, end));
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : "Could not refresh Outlook.");
      setOutlook(getOutlookCalendarConnectionState());
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshCalendars = useCallback(async () => {
    const connection = getOutlookCalendarConnectionState();
    setOutlook(connection);
    if (!connection.connected) {
      setCalendars([]);
      setEvents([]);
      return;
    }

    setLoading(true);
    setError("");
    try {
      const nextCalendars = await listOutlookCalendars();
      setCalendars(nextCalendars);
      setSelectedCalendarIds((current) => current.filter((id) => nextCalendars.some((calendar) => calendar.id === id)));
    } catch (calendarError) {
      setError(calendarError instanceof Error ? calendarError.message : "Could not read Outlook calendars.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    const boot = async () => {
      const savedCalendars = readSelectedCalendars();
      setSelectedCalendarIds(savedCalendars);

      try {
        const justConnected = await completeOutlookCalendarAuthorization();
        if (cancelled) return;

        const connection = getOutlookCalendarConnectionState();
        setOutlook(connection);
        if (!connection.connected) return;

        const nextCalendars = await listOutlookCalendars();
        if (cancelled) return;

        setCalendars(nextCalendars);
        const validSaved = savedCalendars.filter((id) => nextCalendars.some((calendar) => calendar.id === id));
        setSelectedCalendarIds(validSaved);
        if (justConnected) setOpen(true);
        if (validSaved.length > 0) await refreshEvents(validSaved);
      } catch (bootError) {
        if (!cancelled) setError(bootError instanceof Error ? bootError.message : "Outlook connection failed.");
      }
    };

    void boot();
    return () => { cancelled = true; };
  }, [refreshEvents]);

  useEffect(() => {
    if (!ready) return;
    saveSelectedCalendars(selectedCalendarIds);
    const timer = window.setTimeout(() => void refreshEvents(selectedCalendarIds), 0);
    return () => window.clearTimeout(timer);
  }, [ready, refreshEvents, selectedCalendarIds]);

  useEffect(() => {
    if (!ready || selectedCalendarIds.length === 0 || !outlook.connected) return;
    const refresh = () => void refreshEvents(selectedCalendarIds);
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, [outlook.connected, ready, refreshEvents, selectedCalendarIds]);

  function toggleCalendar(id: string) {
    setSelectedCalendarIds((current) => current.includes(id)
      ? current.filter((value) => value !== id)
      : [...current, id]);
  }

  function disconnect() {
    disconnectOutlookCalendar();
    setOutlook(getOutlookCalendarConnectionState());
    setCalendars([]);
    setSelectedCalendarIds([]);
    setEvents([]);
    setError("");
    setOpen(false);
  }

  return {
    outlook,
    calendars,
    selectedCalendarIds,
    events,
    open,
    loading,
    error,
    setOpen,
    refreshCalendars,
    toggleCalendar,
    disconnect,
  };
}
