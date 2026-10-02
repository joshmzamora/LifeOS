"use client";
import { profileLocalStorage, profileSessionStorage } from "@/lib/storage/profile-storage";

import type { Event as LifeOSEvent } from "@lifeos/core";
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
import { expandEvents } from "@/lib/dates/calendar";
import { loadComparePreferences, saveComparePreferences } from "@/lib/personalization/calendar-compare-preferences";
import { getPersonalProfile, resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace";
import { WorkerLifeOSRepository } from "@/lib/storage/worker-repository";
import styles from "./calendar-profile-compare.module.css";

type ProfileId = "josh" | "joel" | "arav";

type ComparableEvent = {
  title: string;
  start: string;
  end: string;
  category?: string;
  notes?: string;
  recurrence?: unknown;
};

type DayEvent = {
  key: string;
  title: string;
  start: Date;
  end: Date;
  category?: string;
  notes?: string;
};

type DaySchedules = Record<ProfileId, DayEvent[]>;

const PROFILE_IDS: ProfileId[] = ["josh", "joel", "arav"];
const PROFILE_LABELS: Record<ProfileId, string> = {
  josh: "Josh",
  joel: "Joel",
  arav: "Arav",
};
const PROFILE_EVENTS: Record<ProfileId, ComparableEvent[]> = {
  josh: getPersonalProfile("josh").events,
  joel: getPersonalProfile("joel").events,
  arav: getPersonalProfile("arav").events,
};
const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];
const PIXELS_PER_MINUTE = 1.05;

function weekRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-week-calendar="true"]');
}

function headerActionsHost(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('header [class*="controls"]');
}

function startOfDay(date: Date): Date {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function addDays(date: Date, amount: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

function selectedCalendarDate(): Date {
  const root = weekRoot();
  if (!root) return startOfDay(new Date());

  const tabs = Array.from(
    root.querySelectorAll<HTMLButtonElement>('section[aria-label="Week calendar"] button[class*="dayTab"]'),
  );
  if (tabs.length !== 7) return startOfDay(new Date());

  const selectedIndex = Math.max(
    0,
    tabs.findIndex(
      (tab) => tab.dataset.selected === "true" || tab.getAttribute("aria-pressed") === "true",
    ),
  );
  const firstDayNumber = Number(tabs[0]?.querySelector("strong")?.textContent);
  if (!Number.isFinite(firstDayNumber)) return startOfDay(new Date());

  const title = root.querySelector<HTMLElement>("header h1");
  const range = root.querySelector<HTMLElement>('header [class*="range"]');
  const titleText = `${title?.dataset.outlookMobileMonth ?? title?.textContent ?? ""} ${range?.textContent ?? ""}`.toLowerCase();
  const monthIndex = MONTHS.findIndex((month) => titleText.includes(month));

  let year = Number(titleText.match(/\b(20\d{2})\b/)?.[1]);
  if (!Number.isFinite(year)) {
    try {
      const storedAnchor = profileSessionStorage().getItem("lifeos.week-anchor.v1");
      const anchor = storedAnchor ? new Date(storedAnchor) : null;
      if (anchor && Number.isFinite(anchor.getTime())) year = anchor.getFullYear();
    } catch {
      // Fall back to the current year below.
    }
  }
  if (!Number.isFinite(year)) year = new Date().getFullYear();

  const first = new Date(
    year,
    monthIndex >= 0 ? monthIndex : new Date().getMonth(),
    firstDayNumber,
  );
  first.setHours(0, 0, 0, 0);
  return addDays(first, selectedIndex);
}

function currentProfileId(): ProfileId {
  try {
    const id = resolvePersonalProfile(profileLocalStorage())?.id;
    return PROFILE_IDS.includes(id as ProfileId) ? (id as ProfileId) : "josh";
  } catch {
    return "josh";
  }
}

function profileWorkspaceId(profileId: ProfileId): string | null {
  try {
    const value = profileLocalStorage().getItem(`lifeos.profile-workspace.${profileId}.v1`);
    return value && WORKSPACE_ID_PATTERN.test(value) ? value : null;
  } catch {
    return null;
  }
}

function emptySchedules(): DaySchedules {
  return { josh: [], joel: [], arav: [] };
}

function normalizeExpandedEvents(events: LifeOSEvent[], date: Date): DayEvent[] {
  const start = startOfDay(date);
  const end = addDays(start, 1);
  return expandEvents(events, start, end)
    .map((event) => ({
      key: event.occurrenceId,
      title: event.title,
      start: event.start,
      end: event.end,
      category: event.category,
      notes: event.notes,
    }))
    .filter((event) => event.end > start && event.start < end)
    .sort((a, b) => a.start.getTime() - b.start.getTime() || a.end.getTime() - b.end.getTime());
}

function recurrenceRecord(event: ComparableEvent): {
  frequency?: string;
  interval?: number;
  daysOfWeek?: number[];
  until?: string;
} | null {
  if (!event.recurrence || typeof event.recurrence !== "object") return null;
  return event.recurrence as {
    frequency?: string;
    interval?: number;
    daysOfWeek?: number[];
    until?: string;
  };
}

function recurringOccurrence(event: ComparableEvent, occurrenceDate: Date): DayEvent | null {
  const templateStart = new Date(event.start);
  const templateEnd = new Date(event.end);
  if (!Number.isFinite(templateStart.getTime()) || !Number.isFinite(templateEnd.getTime())) return null;

  const recurrence = recurrenceRecord(event);
  if (!recurrence) return null;

  const candidateDay = startOfDay(occurrenceDate);
  const firstDay = startOfDay(templateStart);
  if (candidateDay < firstDay) return null;

  const interval = Math.max(1, recurrence.interval ?? 1);
  const diffDays = Math.floor((candidateDay.getTime() - firstDay.getTime()) / 86_400_000);
  if (recurrence.frequency === "weekly") {
    if (recurrence.daysOfWeek && !recurrence.daysOfWeek.includes(candidateDay.getDay())) return null;
    if (Math.floor(diffDays / 7) % interval !== 0) return null;
  } else if (recurrence.frequency === "daily") {
    if (diffDays % interval !== 0) return null;
  } else {
    return null;
  }

  const start = new Date(candidateDay);
  start.setHours(
    templateStart.getHours(),
    templateStart.getMinutes(),
    templateStart.getSeconds(),
    templateStart.getMilliseconds(),
  );
  if (recurrence.until && start.getTime() > Date.parse(recurrence.until)) return null;

  const end = new Date(start.getTime() + Math.max(1, templateEnd.getTime() - templateStart.getTime()));
  return {
    key: `${event.title}-${start.toISOString()}`,
    title: event.title,
    start,
    end,
    category: event.category,
    notes: event.notes,
  };
}

function staticEventsForDay(events: ComparableEvent[], date: Date): DayEvent[] {
  const dayStart = startOfDay(date);
  const dayEnd = addDays(dayStart, 1);
  const result: DayEvent[] = [];

  for (const event of events) {
    const recurrence = recurrenceRecord(event);
    if (recurrence) {
      for (const occurrenceDate of [addDays(dayStart, -1), dayStart]) {
        const occurrence = recurringOccurrence(event, occurrenceDate);
        if (occurrence && occurrence.end > dayStart && occurrence.start < dayEnd) {
          result.push(occurrence);
        }
      }
      continue;
    }

    const start = new Date(event.start);
    const end = new Date(event.end);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) continue;
    if (end <= dayStart || start >= dayEnd) continue;
    result.push({
      key: `${event.title}-${start.toISOString()}`,
      title: event.title,
      start,
      end,
      category: event.category,
      notes: event.notes,
    });
  }

  return result.sort((a, b) => a.start.getTime() - b.start.getTime() || a.end.getTime() - b.end.getTime());
}

async function profileEventsForDay(
  profileId: ProfileId,
  date: Date,
  active: boolean,
): Promise<DayEvent[]> {
  try {
    const workspaceId = active ? undefined : profileWorkspaceId(profileId) ?? undefined;
    if (!active && !workspaceId) return staticEventsForDay(PROFILE_EVENTS[profileId], date);
    const snapshot = await new WorkerLifeOSRepository({ workspaceId }).getSnapshot();
    return normalizeExpandedEvents(snapshot.events, date);
  } catch {
    return staticEventsForDay(PROFILE_EVENTS[profileId], date);
  }
}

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
  const [host, setHost] = useState<HTMLElement | null>(null);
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
    let frame = 0;
    const sync = () => {
      frame = 0;
      const root = weekRoot();
      const nextHost = root ? headerActionsHost(root) : null;
      setHost((current) => current === nextHost ? current : nextHost);
      if (!root) {
        setOpen(false);
        setProfilePickerOpen(false);
        setFullscreen(false);
      }
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(sync);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-active-view"],
    });
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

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

  if (!host) return null;

  const launcher = createPortal(
    <div className={styles.action} data-calendar-profile-compare-action="true">
      <button
        type="button"
        aria-label="Compare this day with other profiles"
        aria-expanded={open}
        onClick={() => window.dispatchEvent(new Event("lifeos:open-calendar-profile-compare"))}
      >
        <UsersRound aria-hidden="true" size={20} />
        <span>Compare</span>
      </button>
    </div>,
    host,
  );

  if (!open) return launcher;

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

  return <>{launcher}{comparison}</>;
}

