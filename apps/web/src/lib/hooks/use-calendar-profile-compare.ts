"use client";

import { useEffect, useMemo, useState } from "react";
import { usesMobileCalendarCompare } from "@/lib/calendar-compare-layout";
import { loadComparePreferences, saveComparePreferences } from "@/lib/personalization/calendar-compare-preferences";
import {
  PROFILE_IDS,
  currentProfileId,
  emptySchedules,
  profileEventsForDay,
  selectedCalendarDate,
  startOfDay,
  type DaySchedules,
  type ProfileId,
} from "@/lib/planning/calendar-profile-compare-data";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

type CompareMode = "desktop" | "mobile";

export function useCalendarProfileCompare(mode: CompareMode) {
  const [open, setOpen] = useState(false);
  const [openVersion, setOpenVersion] = useState(0);
  const [date, setDate] = useState(() => startOfDay(new Date()));
  const [activeProfile, setActiveProfile] = useState<ProfileId>("josh");
  const [selectedProfiles, setSelectedProfiles] = useState<ProfileId[]>(
    mode === "mobile" ? () => [...PROFILE_IDS] : ["josh"],
  );
  const [classesOnly, setClassesOnly] = useState(true);
  const [loaded, setLoaded] = useState<{ key: string; schedules: DaySchedules; fallbackProfiles: ProfileId[] }>(() => ({
    key: "",
    schedules: emptySchedules(),
    fallbackProfiles: [],
  }));

  useEffect(() => {
    const show = () => {
      const mobile = usesMobileCalendarCompare();
      if ((mode === "mobile") !== mobile) return;

      const current = currentProfileId();
      setActiveProfile(current);
      const preferences = mode === "desktop"
        ? loadComparePreferences(profileLocalStorage(), current, [current])
        : loadComparePreferences(profileLocalStorage(), current);
      setSelectedProfiles(preferences.profiles);
      setClassesOnly(preferences.classesOnly);
      setDate(selectedCalendarDate());
      setOpenVersion((value) => value + 1);
      setOpen(true);
    };

    window.addEventListener("lifeos:open-calendar-profile-compare", show);
    return () => window.removeEventListener("lifeos:open-calendar-profile-compare", show);
  }, [mode]);

  useEffect(() => {
    if (open) saveComparePreferences(profileLocalStorage(), selectedProfiles, classesOnly);
  }, [classesOnly, open, selectedProfiles]);

  const requestedProfiles = useMemo(() => selectedProfiles.length ? selectedProfiles : [activeProfile], [activeProfile, selectedProfiles]);
  const requestedProfilesKey = requestedProfiles.join(",");
  const requestKey = `${date.getTime()}:${requestedProfilesKey}:${activeProfile}`;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const fallbackProfiles: ProfileId[] = [];

    void Promise.all(
      requestedProfiles.map(async (profileId) => [
        profileId,
        await profileEventsForDay(profileId, date, profileId === activeProfile, () => fallbackProfiles.push(profileId)),
      ] as const),
    ).then((entries) => {
      if (cancelled) return;
      const schedules = emptySchedules();
      for (const [profileId, events] of entries) schedules[profileId] = events;
      setLoaded({ key: requestKey, schedules, fallbackProfiles });
    });

    return () => { cancelled = true; };
  }, [activeProfile, date, open, requestKey, requestedProfiles]);

  const loading = open && loaded.key !== requestKey;
  // The selected day and profile chips update before the asynchronous request
  // resolves. Never display the previous selection under the new heading.
  const schedules = useMemo(() => loading ? emptySchedules() : loaded.schedules, [loaded.schedules, loading]);
  const fallbackProfiles = loading ? [] : loaded.fallbackProfiles;

  const visibleSchedules = useMemo<DaySchedules>(() => {
    if (!classesOnly) return schedules;
    return {
      josh: schedules.josh.filter((event) => event.category === "UT Dallas"),
      joel: schedules.joel.filter((event) => event.category === "UT Dallas"),
      arav: schedules.arav.filter((event) => event.category === "UT Dallas"),
    };
  }, [classesOnly, schedules]);

  const orderedProfiles = useMemo<ProfileId[]>(() => [
    activeProfile,
    ...PROFILE_IDS.filter((profileId) => profileId !== activeProfile && selectedProfiles.includes(profileId)),
  ], [activeProfile, selectedProfiles]);

  const allSelected = PROFILE_IDS.every((profileId) => selectedProfiles.includes(profileId));

  function toggleProfile(profileId: ProfileId) {
    if (profileId === activeProfile) return;
    setSelectedProfiles((current) => {
      const next = new Set(current);
      if (next.has(profileId)) next.delete(profileId);
      else next.add(profileId);
      next.add(activeProfile);
      return PROFILE_IDS.filter((id) => next.has(id));
    });
  }

  function toggleAllProfiles() {
    setSelectedProfiles(allSelected ? [activeProfile] : [...PROFILE_IDS]);
  }

  return {
    open,
    setOpen,
    openVersion,
    date,
    setDate,
    activeProfile,
    selectedProfiles,
    setSelectedProfiles,
    classesOnly,
    setClassesOnly,
    schedules,
    visibleSchedules,
    loading,
    fallbackProfiles,
    orderedProfiles,
    allSelected,
    toggleProfile,
    toggleAllProfiles,
  };
}
