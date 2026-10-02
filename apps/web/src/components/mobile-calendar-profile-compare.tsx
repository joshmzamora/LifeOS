"use client";
import { profileLocalStorage, profileSessionStorage } from "@/lib/storage/profile-storage";

import type { Event as LifeOSEvent } from "@lifeos/core";
import { Check, ChevronDown, ChevronLeft, ChevronRight, UsersRound, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { PHONE_COMPARE_QUERY, usesMobileCalendarCompare } from "@/lib/calendar-compare-layout";
import { expandEvents } from "@/lib/dates/calendar";
import { loadComparePreferences, saveComparePreferences } from "@/lib/personalization/calendar-compare-preferences";
import { getPersonalProfile, resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace";
import { WorkerLifeOSRepository } from "@/lib/storage/worker-repository";
import styles from "./mobile-calendar-profile-compare.module.css";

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
type FreeWindow = { start: Date; end: Date };

const PROFILE_IDS: ProfileId[] = ["josh", "joel", "arav"];
const PROFILE_LABELS: Record<ProfileId, string> = { josh: "Josh", joel: "Joel", arav: "Arav" };
const PROFILE_INITIALS: Record<ProfileId, string> = { josh: "J", joel: "Jo", arav: "A" };
const PROFILE_EVENTS: Record<ProfileId, ComparableEvent[]> = {
  josh: getPersonalProfile("josh").events,
  joel: getPersonalProfile("joel").events,
  arav: getPersonalProfile("arav").events,
};
const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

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

function weekRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-week-calendar="true"]');
}

function selectedCalendarDate(): Date {
  const root = weekRoot();
  if (!root) return startOfDay(new Date());
  const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('section[aria-label="Week calendar"] button[class*="dayTab"]'));
  if (tabs.length !== 7) return startOfDay(new Date());
  const selectedIndex = Math.max(0, tabs.findIndex((tab) => tab.dataset.selected === "true" || tab.getAttribute("aria-pressed") === "true"));
  const firstDayNumber = Number(tabs[0]?.querySelector("strong")?.textContent);
  if (!Number.isFinite(firstDayNumber)) return startOfDay(new Date());
  const title = root.querySelector<HTMLElement>("header h1");
  const range = root.querySelector<HTMLElement>('header [class*="range"]');
  const titleText = `${title?.textContent ?? ""} ${range?.textContent ?? ""}`.toLowerCase();
  const monthIndex = MONTHS.findIndex((month) => titleText.includes(month));
  let year = Number(titleText.match(/\b(20\d{2})\b/)?.[1]);
  if (!Number.isFinite(year)) {
    try {
      const stored = profileSessionStorage().getItem("lifeos.week-anchor.v1");
      const anchor = stored ? new Date(stored) : null;
      if (anchor && Number.isFinite(anchor.getTime())) year = anchor.getFullYear();
    } catch {
      // Current year fallback below.
    }
  }
  if (!Number.isFinite(year)) year = new Date().getFullYear();
  const first = new Date(year, monthIndex >= 0 ? monthIndex : new Date().getMonth(), firstDayNumber);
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
  start.setHours(templateStart.getHours(), templateStart.getMinutes(), templateStart.getSeconds(), templateStart.getMilliseconds());
  if (recurrence.until && start.getTime() > Date.parse(recurrence.until)) return null;
  const end = new Date(start.getTime() + Math.max(1, templateEnd.getTime() - templateStart.getTime()));
  return { key: `${event.title}-${start.toISOString()}`, title: event.title, start, end, category: event.category, notes: event.notes };
}

function staticEventsForDay(events: ComparableEvent[], date: Date): DayEvent[] {
  const dayStart = startOfDay(date);
  const dayEnd = addDays(dayStart, 1);
  const result: DayEvent[] = [];
  for (const event of events) {
    if (recurrenceRecord(event)) {
      for (const occurrenceDate of [addDays(dayStart, -1), dayStart]) {
        const occurrence = recurringOccurrence(event, occurrenceDate);
        if (occurrence && occurrence.end > dayStart && occurrence.start < dayEnd) result.push(occurrence);
      }
      continue;
    }
    const start = new Date(event.start);
    const end = new Date(event.end);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) continue;
    if (end <= dayStart || start >= dayEnd) continue;
    result.push({ key: `${event.title}-${start.toISOString()}`, title: event.title, start, end, category: event.category, notes: event.notes });
  }
  return result.sort((a, b) => a.start.getTime() - b.start.getTime() || a.end.getTime() - b.end.getTime());
}

async function profileEventsForDay(profileId: ProfileId, date: Date, active: boolean): Promise<DayEvent[]> {
  try {
    const workspaceId = active ? undefined : profileWorkspaceId(profileId) ?? undefined;
    if (!active && !workspaceId) return staticEventsForDay(PROFILE_EVENTS[profileId], date);
    const snapshot = await new WorkerLifeOSRepository({ workspaceId }).getSnapshot();
    return normalizeExpandedEvents(snapshot.events, date);
  } catch {
    return staticEventsForDay(PROFILE_EVENTS[profileId], date);
  }
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString([], { hour: "numeric", minute: date.getMinutes() ? "2-digit" : undefined });
}

function formatRange(start: Date, end: Date): string {
  const startText = start.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const endText = end.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return `${startText}–${endText}`;
}

function isClass(event: DayEvent): boolean {
  return event.category === "UT Dallas";
}

function sharedFreeWindows(profiles: ProfileId[], schedules: DaySchedules, date: Date): FreeWindow[] {
  if (profiles.length < 2) return [];
  const windowStart = new Date(date);
  windowStart.setHours(8, 0, 0, 0);
  const windowEnd = new Date(date);
  windowEnd.setHours(22, 0, 0, 0);
  const busy = profiles
    .flatMap((profileId) => schedules[profileId])
    .map((event) => ({ start: event.start < windowStart ? windowStart : event.start, end: event.end > windowEnd ? windowEnd : event.end }))
    .filter((item) => item.end > windowStart && item.start < windowEnd)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const merged: FreeWindow[] = [];
  for (const item of busy) {
    const last = merged.at(-1);
    if (!last || item.start > last.end) merged.push({ start: new Date(item.start), end: new Date(item.end) });
    else if (item.end > last.end) last.end = new Date(item.end);
  }
  const free: FreeWindow[] = [];
  let cursor = new Date(windowStart);
  for (const item of merged) {
    if (item.start.getTime() - cursor.getTime() >= 30 * 60_000) free.push({ start: new Date(cursor), end: new Date(item.start) });
    if (item.end > cursor) cursor = new Date(item.end);
  }
  if (windowEnd.getTime() - cursor.getTime() >= 30 * 60_000) free.push({ start: cursor, end: windowEnd });
  return free;
}

function eventsDuringHour(events: DayEvent[], hourStart: Date, hourEnd: Date): DayEvent[] {
  return events.filter((event) => event.start < hourEnd && event.end > hourStart);
}

function closeDesktopCompareMirror(): void {
  document.querySelector<HTMLButtonElement>('button[class*="calendar-profile-compare_backdrop"]')?.click();
}

export function MobileCalendarProfileCompare() {
  const [mobile, setMobile] = useState(false);
  const [open, setOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [date, setDate] = useState(() => startOfDay(new Date()));
  const [activeProfile, setActiveProfile] = useState<ProfileId>("josh");
  const [selectedProfiles, setSelectedProfiles] = useState<ProfileId[]>(() => [...PROFILE_IDS]);
  const [classesOnly, setClassesOnly] = useState(true);
  const [loaded, setLoaded] = useState<{ key: string; schedules: DaySchedules }>({ key: "", schedules: emptySchedules() });
  const swipe = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const pickerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const query = window.matchMedia(PHONE_COMPARE_QUERY);
    const sync = () => {
      const phone = usesMobileCalendarCompare();
      setMobile(phone);
      if (!phone) {
        setOpen(false);
        setPickerOpen(false);
        closeDesktopCompareMirror();
      }
    };
    const frame = window.requestAnimationFrame(sync);
    query.addEventListener?.("change", sync);
    window.addEventListener("resize", sync);
    return () => {
      window.cancelAnimationFrame(frame);
      query.removeEventListener?.("change", sync);
      window.removeEventListener("resize", sync);
    };
  }, []);

  useEffect(() => {
    const show = () => {
      if (!usesMobileCalendarCompare()) return;
      const current = currentProfileId();
      setActiveProfile(current);
      const preferences = loadComparePreferences(profileLocalStorage(), current);
      setSelectedProfiles(preferences.profiles);
      setClassesOnly(preferences.classesOnly);
      setDate(selectedCalendarDate());
      setPickerOpen(false);
      setOpen(true);
    };
    window.addEventListener("lifeos:open-calendar-profile-compare", show);
    return () => window.removeEventListener("lifeos:open-calendar-profile-compare", show);
  }, []);

  useEffect(() => {
    if (open) saveComparePreferences(profileLocalStorage(), selectedProfiles, classesOnly);
  }, [classesOnly, open, selectedProfiles]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !mobile) return;
    const panel = panelRef.current;
    if (!panel) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const scope = pickerOpen ? pickerRef.current : panel;
    const items = () => Array.from(scope?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? []);
    items()[0]?.focus({ preventScroll: true });
    const backgrounds = Array.from(document.body.children).filter((element): element is HTMLElement => element instanceof HTMLElement && element !== panel);
    const wasInert = backgrounds.map((element) => element.inert);
    backgrounds.forEach((element) => { element.inert = true; });
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (pickerOpen) setPickerOpen(false); else setOpen(false);
      }
      if (event.key !== "Tab") return;
      const buttons = items();
      const first = buttons[0];
      const last = buttons.at(-1);
      if (!first || !last) return;
      if (!scope?.contains(document.activeElement) || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener("keydown", keydown);
    return () => {
      document.removeEventListener("keydown", keydown);
      backgrounds.forEach((element, index) => { element.inert = wasInert[index]; });
      previous?.focus({ preventScroll: true });
    };
  }, [mobile, open, pickerOpen]);


  const requestedProfilesKey = (selectedProfiles.length ? selectedProfiles : [activeProfile]).join(",");
  const requestKey = `${date.getTime()}:${requestedProfilesKey}:${activeProfile}`;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const profiles = requestedProfilesKey.split(",").filter(Boolean) as ProfileId[];
    void Promise.all(profiles.map(async (profileId) => [profileId, await profileEventsForDay(profileId, date, profileId === activeProfile)] as const))
      .then((entries) => {
        if (cancelled) return;
        const schedules = emptySchedules();
        for (const [profileId, events] of entries) schedules[profileId] = events;
        setLoaded({ key: requestKey, schedules });
      });
    return () => { cancelled = true; };
  }, [activeProfile, date, open, requestKey, requestedProfilesKey]);

  const visibleSchedules = useMemo<DaySchedules>(() => {
    if (loaded.key !== requestKey) return emptySchedules();
    if (!classesOnly) return loaded.schedules;
    return {
      josh: loaded.schedules.josh.filter(isClass),
      joel: loaded.schedules.joel.filter(isClass),
      arav: loaded.schedules.arav.filter(isClass),
    };
  }, [classesOnly, loaded, requestKey]);

  const orderedProfiles = useMemo(() => [activeProfile, ...PROFILE_IDS.filter((profileId) => profileId !== activeProfile && selectedProfiles.includes(profileId))], [activeProfile, selectedProfiles]);
  const freeWindows = useMemo(() => sharedFreeWindows(orderedProfiles, loaded.key === requestKey ? loaded.schedules : emptySchedules(), date).slice(0, 4), [date, loaded, orderedProfiles, requestKey]);
  const loading = open && loaded.key !== requestKey;
  const allEvents = orderedProfiles.flatMap((profileId) => visibleSchedules[profileId]);
  const earliestHour = allEvents.length ? Math.max(6, Math.min(8, Math.floor(Math.min(...allEvents.map((event) => event.start.getHours()))))) : 8;
  const latestHour = allEvents.length ? Math.min(24, Math.max(22, Math.ceil(Math.max(...allEvents.map((event) => event.end.getHours() + event.end.getMinutes() / 60))))) : 22;
  const hours = Array.from({ length: Math.max(1, latestHour - earliestHour) }, (_, index) => earliestHour + index);
  const allSelected = PROFILE_IDS.every((profileId) => selectedProfiles.includes(profileId));

  function closeCompare() {
    setOpen(false);
    setPickerOpen(false);
    closeDesktopCompareMirror();
  }

  function toggleProfile(profileId: ProfileId) {
    if (profileId === activeProfile) return;
    setSelectedProfiles((current) => {
      const next = new Set(current);
      if (next.has(profileId)) next.delete(profileId); else next.add(profileId);
      next.add(activeProfile);
      return PROFILE_IDS.filter((id) => next.has(id));
    });
  }

  function toggleAll() {
    setSelectedProfiles(allSelected ? [activeProfile] : PROFILE_IDS);
  }

  function startSwipe(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
    swipe.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function finishSwipe(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = swipe.current;
    swipe.current = null;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.35) return;
    setDate((current) => addDays(current, dx < 0 ? 1 : -1));
  }

  if (!mobile || !open) return null;

  return createPortal(
    <section ref={panelRef} className={styles.panel} role="dialog" aria-modal="true" aria-label="Compare profile calendars on mobile">
      <header className={styles.header}>
        <div>
          <span>Calendar</span>
          <h2>Compare</h2>
          <p>{date.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}</p>
        </div>
        <button type="button" className={styles.close} aria-label="Close comparison" onClick={closeCompare}><X aria-hidden="true" size={22} /></button>
      </header>

      <div className={styles.controls}>
        <div className={styles.dateControls}>
          <button type="button" aria-label="Previous day" onClick={() => setDate((current) => addDays(current, -1))}><ChevronLeft aria-hidden="true" size={20} /></button>
          <button type="button" onClick={() => setDate(startOfDay(new Date()))}>Today</button>
          <button type="button" aria-label="Next day" onClick={() => setDate((current) => addDays(current, 1))}><ChevronRight aria-hidden="true" size={20} /></button>
        </div>
        <button type="button" className={styles.peopleButton} onClick={() => setPickerOpen(true)}>
          <UsersRound aria-hidden="true" size={17} />
          <span>{orderedProfiles.map((profileId) => PROFILE_LABELS[profileId]).join(" + ")}</span>
          <ChevronDown aria-hidden="true" size={15} />
        </button>
        <div className={styles.segmented} role="group" aria-label="Comparison event filter">
          <button type="button" aria-pressed={classesOnly} data-active={classesOnly} onClick={() => setClassesOnly(true)}>Classes</button>
          <button type="button" aria-pressed={!classesOnly} data-active={!classesOnly} onClick={() => setClassesOnly(false)}>All</button>
        </div>
      </div>

      {orderedProfiles.length > 1 && !loading ? (
        <section className={styles.freeTogether} aria-label="Shared free time">
          <div><span>Everyone free</span><small>{freeWindows.length ? "Tap a window to scan it" : "No 30+ minute windows from 8 AM–10 PM"}</small></div>
          {freeWindows.length ? <div className={styles.freeChips}>{freeWindows.map((window) => <button type="button" key={window.start.toISOString()} onClick={() => {
            document.getElementById(`mobile-compare-hour-${window.start.getHours()}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
          }}>{formatRange(window.start, window.end)}</button>)}</div> : null}
        </section>
      ) : null}

      {orderedProfiles.length === 1 ? (
        <button type="button" className={styles.addPersonHint} onClick={() => setPickerOpen(true)}>Add someone to compare with {PROFILE_LABELS[activeProfile]}</button>
      ) : null}

      <div className={styles.timeline} onPointerDown={startSwipe} onPointerUp={finishSwipe} onPointerCancel={() => { swipe.current = null; }}>
        {loading ? <div className={styles.loading}>Loading schedules…</div> : null}
        {hours.map((hour) => {
          const hourStart = new Date(date);
          hourStart.setHours(hour, 0, 0, 0);
          const hourEnd = new Date(hourStart.getTime() + 60 * 60_000);
          const now = new Date();
          const currentHour = startOfDay(now).getTime() === startOfDay(date).getTime() && now >= hourStart && now < hourEnd;
          return (
            <section className={styles.hourBlock} data-current={currentHour || undefined} id={`mobile-compare-hour-${hour}`} key={hour}>
              <header><time>{formatTime(hourStart)}</time>{currentHour ? <span>Now</span> : null}</header>
              <div className={styles.lanes} data-count={orderedProfiles.length}>
                {orderedProfiles.map((profileId) => {
                  const events = eventsDuringHour(visibleSchedules[profileId], hourStart, hourEnd);
                  return (
                    <div className={styles.lane} data-profile={profileId} key={profileId}>
                      <div className={styles.person}><span>{PROFILE_INITIALS[profileId]}</span><strong>{PROFILE_LABELS[profileId]}</strong></div>
                      <div className={styles.busyArea}>
                        {events.length ? events.map((event) => (
                          <article className={styles.event} key={`${profileId}-${hour}-${event.key}`}>
                            <strong>{event.title}</strong>
                            <span>{formatRange(event.start, event.end)}</span>
                          </article>
                        )) : <span className={styles.free}>Free</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {pickerOpen ? (
        <>
          <button type="button" className={styles.pickerBackdrop} aria-label="Close people picker" onClick={() => setPickerOpen(false)} />
          <section ref={pickerRef} className={styles.picker} role="dialog" aria-modal="true" aria-label="Choose people to compare">
            <div className={styles.pickerHandle} aria-hidden="true" />
            <header><div><span>Compare with</span><h3>People</h3></div><button type="button" aria-label="Close people picker" onClick={() => setPickerOpen(false)}><X aria-hidden="true" size={20} /></button></header>
            <button type="button" className={styles.selectAll} onClick={toggleAll}><span><strong>Select all</strong><small>Show every profile</small></span>{allSelected ? <Check aria-hidden="true" size={19} /> : null}</button>
            <div className={styles.choices}>
              {PROFILE_IDS.map((profileId) => {
                const current = profileId === activeProfile;
                const selected = selectedProfiles.includes(profileId);
                return (
                  <button type="button" className={styles.choice} data-profile={profileId} data-selected={selected} disabled={current} onClick={() => toggleProfile(profileId)} key={profileId}>
                    <span className={styles.choiceAvatar}>{PROFILE_INITIALS[profileId]}</span>
                    <span><strong>{PROFILE_LABELS[profileId]}</strong><small>{current ? "You · always included" : selected ? "Included" : "Tap to include"}</small></span>
                    {selected ? <Check aria-hidden="true" size={19} /> : null}
                  </button>
                );
              })}
            </div>
            <button type="button" className={styles.done} onClick={() => setPickerOpen(false)}>Done</button>
          </section>
        </>
      ) : null}
    </section>,
    document.body,
  );
}

