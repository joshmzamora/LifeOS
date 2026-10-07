"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  UsersRound,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { usesMobileCalendarCompare } from "@/lib/calendar-compare-layout";
import { loadComparePreferences, saveComparePreferences } from "@/lib/personalization/calendar-compare-preferences";
import {
  PROFILE_IDS,
  PROFILE_LABELS,
  addDays,
  currentProfileId,
  emptySchedules,
  profileEventsForDay,
  selectedCalendarDate,
  startOfDay,
  type DayEvent,
  type DaySchedules,
  type ProfileId,
} from "@/lib/planning/calendar-profile-compare-data";
import styles from "./calendar-profile-compare.module.css";

const PIXELS_PER_MINUTE = 1.05;

function minutesIntoDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

function timeLabel(date: Date): string {
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function locationLabel(notes?: string): string | null {
  if (!notes) return null;
  const first = notes.split("\n").map((line) => line.trim()).find(Boolean);
  if (!first) return null;
  return first.replace(/^Location:\s*/i, "");
}

export function CalendarProfileCompare() {
  const [open, setOpen] = useState(false);
  const [profilePickerOpen, setProfilePickerOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [date, setDate] = useState(() => startOfDay(new Date()));
  const [activeProfile, setActiveProfile] = useState<ProfileId>("josh");
  const [selectedProfiles, setSelectedProfiles] = useState<ProfileId[]>(["josh"]);
  const [classesOnly, setClassesOnly] = useState(true);
  const [loadedSchedules, setLoadedSchedules] = useState<{
    requestKey: string;
    schedules: DaySchedules;
  }>(() => ({ requestKey: "", schedules: emptySchedules() }));

  useEffect(() => {
    const openCompare = () => {
      if (usesMobileCalendarCompare()) return;
      const current = currentProfileId();
      setActiveProfile(current);
      const preferences = loadComparePreferences(profileLocalStorage(), current, [current]);
      setSelectedProfiles(preferences.profiles);
      setClassesOnly(preferences.classesOnly);
      setDate(selectedCalendarDate());
      setFullscreen(false);
      setProfilePickerOpen(true);
      setOpen(true);
    };
    window.addEventListener("lifeos:open-calendar-profile-compare", openCompare);
    return () => window.removeEventListener("lifeos:open-calendar-profile-compare", openCompare);
  }, []);

  useEffect(() => {
    if (open) saveComparePreferences(profileLocalStorage(), selectedProfiles, classesOnly);
  }, [classesOnly, open, selectedProfiles]);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (profilePickerOpen) {
        setProfilePickerOpen(false);
      } else if (fullscreen) {
        setFullscreen(false);
      } else {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [fullscreen, open, profilePickerOpen]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const requestedProfiles = selectedProfiles.length ? selectedProfiles : [activeProfile];
    const requestKey = `${date.getTime()}:${requestedProfiles.join(",")}:${activeProfile}`;

    void Promise.all(
      requestedProfiles.map(async (profileId) => [
        profileId,
        await profileEventsForDay(profileId, date, profileId === activeProfile),
      ] as const),
    ).then((entries) => {
      if (cancelled) return;
      const next = emptySchedules();
      for (const [profileId, events] of entries) next[profileId] = events;
      setLoadedSchedules({ requestKey, schedules: next });
    });

    return () => {
      cancelled = true;
    };
  }, [activeProfile, date, open, selectedProfiles]);

  const requestedProfiles = selectedProfiles.length ? selectedProfiles : [activeProfile];
  const requestKey = `${date.getTime()}:${requestedProfiles.join(",")}:${activeProfile}`;
  const loading = open && loadedSchedules.requestKey !== requestKey;
  const schedules = loadedSchedules.schedules;

  const orderedProfiles = useMemo<ProfileId[]>(() => [
    activeProfile,
    ...PROFILE_IDS.filter(
      (profileId) => profileId !== activeProfile && selectedProfiles.includes(profileId),
    ),
  ], [activeProfile, selectedProfiles]);

  const comparedProfiles = useMemo(
    () => orderedProfiles.filter((profileId) => profileId !== activeProfile),
    [activeProfile, orderedProfiles],
  );
  const allSelected = PROFILE_IDS.every((profileId) => selectedProfiles.includes(profileId));

  const visibleSchedules = useMemo<DaySchedules>(() => {
    if (!classesOnly) return schedules;
    return {
      josh: schedules.josh.filter((event) => event.category === "UT Dallas"),
      joel: schedules.joel.filter((event) => event.category === "UT Dallas"),
      arav: schedules.arav.filter((event) => event.category === "UT Dallas"),
    };
  }, [classesOnly, schedules]);

  const range = useMemo(() => {
    const events = orderedProfiles.flatMap((profileId) => visibleSchedules[profileId]);
    const starts = events.map((event) => minutesIntoDay(event.start));
    const ends = events.map((event) => minutesIntoDay(event.end));
    const earliest = starts.length ? Math.min(...starts) : 8 * 60;
    const latest = ends.length ? Math.max(...ends) : 18 * 60;
    const startMinute = Math.max(0, Math.min(8 * 60, Math.floor((earliest - 30) / 60) * 60));
    const endMinute = Math.min(24 * 60, Math.max(18 * 60, Math.ceil((latest + 30) / 60) * 60));
    return { startMinute, endMinute };
  }, [orderedProfiles, visibleSchedules]);

  const canvasHeight = Math.max(540, (range.endMinute - range.startMinute) * PIXELS_PER_MINUTE);
  const hourMarks = useMemo(() => {
    const marks: number[] = [];
    for (let minute = range.startMinute; minute <= range.endMinute; minute += 60) {
      marks.push(minute);
    }
    return marks;
  }, [range.endMinute, range.startMinute]);

  const toggleProfile = (profileId: ProfileId) => {
    if (profileId === activeProfile) return;
    setSelectedProfiles((current) => {
      const next = new Set(current);
      if (next.has(profileId)) next.delete(profileId);
      else next.add(profileId);
      next.add(activeProfile);
      return PROFILE_IDS.filter((id) => next.has(id));
    });
  };

  const toggleAllProfiles = () => {
    setSelectedProfiles(allSelected ? [activeProfile] : PROFILE_IDS);
  };

  if (!open) return null;

  const renderColumn = (profileId: ProfileId) => {
    const events = visibleSchedules[profileId];
    return (
      <section
        className={styles.profileColumn}
        data-profile={profileId}
        key={profileId}
        aria-label={`${PROFILE_LABELS[profileId]} schedule`}
      >
        <header className={styles.profileHeader}>
          <span className={styles.avatar} aria-hidden="true">{PROFILE_LABELS[profileId][0]}</span>
          <div>
            <strong>{PROFILE_LABELS[profileId]}</strong>
            <small>{profileId === activeProfile ? "Current profile" : "Compared profile"}</small>
          </div>
        </header>
        <div className={styles.columnCanvas} style={{ height: canvasHeight }}>
          {hourMarks.map((minute) => (
            <span
              key={minute}
              className={styles.hourLine}
              style={{ top: (minute - range.startMinute) * PIXELS_PER_MINUTE }}
              aria-hidden="true"
            />
          ))}
          {!loading && events.length === 0 ? <p className={styles.empty}>Nothing scheduled.</p> : null}
          {events.map((event) => {
            const dayStart = startOfDay(date);
            const dayEnd = addDays(dayStart, 1);
            const clippedStart = event.start < dayStart ? dayStart : event.start;
            const clippedEnd = event.end > dayEnd ? dayEnd : event.end;
            const top = Math.max(
              0,
              (minutesIntoDay(clippedStart) - range.startMinute) * PIXELS_PER_MINUTE,
            );
            const rawHeight = Math.max(
              1,
              (clippedEnd.getTime() - clippedStart.getTime()) / 60_000,
            ) * PIXELS_PER_MINUTE;
            const eventStyle: CSSProperties = {
              top,
              height: Math.max(38, rawHeight),
            };
            const location = locationLabel(event.notes);
            return (
              <article
                className={styles.event}
                style={eventStyle}
                key={event.key}
                title={`${event.title} · ${timeLabel(event.start)}–${timeLabel(event.end)}`}
              >
                <strong>{event.title}</strong>
                <span>{timeLabel(event.start)}–{timeLabel(event.end)}</span>
                {location ? <small>{location}</small> : null}
              </article>
            );
          })}
        </div>
      </section>
    );
  };

  const comparison = createPortal(
    <>
      <button
        className={styles.backdrop}
        type="button"
        aria-label="Close schedule comparison"
        onClick={() => setOpen(false)}
      />
      <section
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-label="Compare profile calendars"
        data-fullscreen={fullscreen}
        data-profile-count={orderedProfiles.length}
      >
        <header className={styles.panelHeader}>
          <div className={styles.headingCopy}>
            <span className={styles.eyebrow}>Calendar</span>
            <h2>Compare schedules</h2>
            <p>
              {date.toLocaleDateString([], {
                weekday: "long",
                month: "long",
                day: "numeric",
                year: "numeric",
              })}
            </p>
          </div>
          <div className={styles.headerActions}>
            <button
              className={styles.fullscreenButton}
              type="button"
              aria-label={fullscreen ? "Exit full screen comparison" : "Open comparison full screen"}
              onClick={() => setFullscreen((current) => !current)}
            >
              {fullscreen
                ? <Minimize2 aria-hidden="true" size={18} />
                : <Maximize2 aria-hidden="true" size={18} />}
              <span>{fullscreen ? "Exit full screen" : "Full screen"}</span>
            </button>
            <button
              className={styles.close}
              type="button"
              aria-label="Close comparison"
              onClick={() => setOpen(false)}
            >
              <X aria-hidden="true" size={22} />
            </button>
          </div>
        </header>

        <div className={styles.toolbar}>
          <div className={styles.dateControls}>
            <button
              type="button"
              aria-label="Previous day"
              onClick={() => setDate((current) => addDays(current, -1))}
            >
              <ChevronLeft aria-hidden="true" size={19} />
            </button>
            <button type="button" onClick={() => setDate(startOfDay(new Date()))}>Today</button>
            <button
              type="button"
              aria-label="Next day"
              onClick={() => setDate((current) => addDays(current, 1))}
            >
              <ChevronRight aria-hidden="true" size={19} />
            </button>
          </div>

          <div className={styles.toolbarActions}>
            <div className={styles.peoplePickerWrap}>
              <button
                type="button"
                className={styles.peopleButton}
                data-active={profilePickerOpen}
                aria-expanded={profilePickerOpen}
                aria-haspopup="dialog"
                onClick={() => setProfilePickerOpen((current) => !current)}
              >
                <UsersRound aria-hidden="true" size={17} />
                <span>{orderedProfiles.length} {orderedProfiles.length === 1 ? "person" : "people"}</span>
              </button>

              {profilePickerOpen ? (
                <div className={styles.profilePicker} role="dialog" aria-label="Choose profiles to compare">
                  <div className={styles.profilePickerHeader}>
                    <div>
                      <strong>Compare with</strong>
                      <small>{PROFILE_LABELS[activeProfile]} is included automatically.</small>
                    </div>
                    <button
                      type="button"
                      aria-label="Close profile picker"
                      onClick={() => setProfilePickerOpen(false)}
                    >
                      <X aria-hidden="true" size={18} />
                    </button>
                  </div>

                  <label className={styles.selectAllRow}>
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAllProfiles}
                    />
                    <span>
                      <strong>Select all</strong>
                      <small>Add every other profile</small>
                    </span>
                  </label>

                  <div className={styles.profileChoices}>
                    {PROFILE_IDS.map((profileId) => {
                      const isCurrent = profileId === activeProfile;
                      const checked = selectedProfiles.includes(profileId);
                      return (
                        <label
                          className={styles.profileChoice}
                          data-current={isCurrent}
                          key={profileId}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={isCurrent}
                            onChange={() => toggleProfile(profileId)}
                          />
                          <span
                            className={styles.choiceAvatar}
                            data-profile={profileId}
                            aria-hidden="true"
                          >
                            {PROFILE_LABELS[profileId][0]}
                          </span>
                          <span className={styles.choiceCopy}>
                            <strong>{PROFILE_LABELS[profileId]}</strong>
                            <small>{isCurrent ? "You · always included" : "Include in comparison"}</small>
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  <div className={styles.profilePickerFooter}>
                    <span>
                      {comparedProfiles.length > 0
                        ? `Comparing with ${comparedProfiles.length} ${comparedProfiles.length === 1 ? "profile" : "profiles"}`
                        : "Choose someone to compare with"}
                    </span>
                    <button type="button" onClick={() => setProfilePickerOpen(false)}>Done</button>
                  </div>
                </div>
              ) : null}
            </div>

            <button
              type="button"
              className={styles.filter}
              data-active={classesOnly}
              aria-pressed={classesOnly}
              onClick={() => setClassesOnly((current) => !current)}
            >
              Classes only
            </button>
          </div>
        </div>

        {comparedProfiles.length === 0 ? (
          <button
            type="button"
            className={styles.selectionHint}
            onClick={() => setProfilePickerOpen(true)}
          >
            Choose at least one profile to compare with {PROFILE_LABELS[activeProfile]}.
          </button>
        ) : null}

        <div className={styles.timelineScroller}>
          {loading ? <div className={styles.loading}>Loading selected schedules…</div> : null}
          <div className={styles.timelineGrid}>
            <aside className={styles.timeRail} style={{ height: canvasHeight }} aria-hidden="true">
              {hourMarks.map((minute) => {
                const labelDate = new Date(date);
                labelDate.setHours(Math.floor(minute / 60), minute % 60, 0, 0);
                return (
                  <span key={minute} style={{ top: (minute - range.startMinute) * PIXELS_PER_MINUTE }}>
                    {labelDate.toLocaleTimeString([], { hour: "numeric" })}
                  </span>
                );
              })}
            </aside>
            <div className={styles.columns} data-count={orderedProfiles.length}>
              {orderedProfiles.map(renderColumn)}
            </div>
          </div>
        </div>
      </section>
    </>,
    document.body,
  );

  return comparison;
}

