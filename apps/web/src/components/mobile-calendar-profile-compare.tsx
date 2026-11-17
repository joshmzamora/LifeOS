"use client";
import { Check, ChevronDown, ChevronLeft, ChevronRight, UsersRound, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { PHONE_COMPARE_QUERY, usesMobileCalendarCompare } from "@/lib/calendar-compare-layout";
import {
  PROFILE_IDS,
  PROFILE_LABELS,
  addDays,
  startOfDay,
  type DayEvent,
  type DaySchedules,
  type ProfileId,
} from "@/lib/planning/calendar-profile-compare-data";
import { useCalendarProfileCompare } from "@/lib/hooks/use-calendar-profile-compare";
import { mobileCalendarProfileCompareStyles as styles } from "@/components/lifeos-style-classes";

type FreeWindow = { start: Date; end: Date };

const PROFILE_INITIALS: Record<ProfileId, string> = { josh: "J", joel: "Jo", arav: "A" };

function formatTime(date: Date): string {
  return date.toLocaleTimeString([], { hour: "numeric", minute: date.getMinutes() ? "2-digit" : undefined });
}

function formatRange(start: Date, end: Date): string {
  const startText = start.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const endText = end.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return `${startText}–${endText}`;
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
  const [pickerOpen, setPickerOpen] = useState(false);
  const swipe = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const pickerRef = useRef<HTMLElement>(null);

  const compare = useCalendarProfileCompare("mobile");
  const {
    open,
    setOpen,
    openVersion,
    date,
    setDate,
    activeProfile,
    selectedProfiles,
    classesOnly,
    setClassesOnly,
    loading,
    fallbackProfiles,
    schedules,
    visibleSchedules,
    orderedProfiles,
    allSelected,
    toggleProfile,
    toggleAllProfiles,
  } = compare;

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
  }, [setOpen]);

  const [lastOpenVersion, setLastOpenVersion] = useState(openVersion);
  if (lastOpenVersion !== openVersion) {
    setLastOpenVersion(openVersion);
    setPickerOpen(false);
  }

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
  }, [mobile, open, pickerOpen, setOpen]);


  const freeWindows = useMemo(() => fallbackProfiles.length || loading ? [] : sharedFreeWindows(orderedProfiles, schedules, date).slice(0, 4), [date, fallbackProfiles.length, loading, orderedProfiles, schedules]);
  const allEvents = orderedProfiles.flatMap((profileId) => visibleSchedules[profileId]);
  const earliestHour = allEvents.length ? Math.max(6, Math.min(8, Math.floor(Math.min(...allEvents.map((event) => event.start.getHours()))))) : 8;
  const latestHour = allEvents.length ? Math.min(24, Math.max(22, Math.ceil(Math.max(...allEvents.map((event) => event.end.getHours() + event.end.getMinutes() / 60))))) : 22;
  const hours = Array.from({ length: Math.max(1, latestHour - earliestHour) }, (_, index) => earliestHour + index);

  function closeCompare() {
    setOpen(false);
    setPickerOpen(false);
    closeDesktopCompareMirror();
  }

  function startSwipe(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
    if (swipe.current) return;
    swipe.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function finishSwipe(event: ReactPointerEvent<HTMLDivElement>) {
    const gesture = swipe.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    swipe.current = null;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.35) return;
    setDate((current) => addDays(current, dx < 0 ? 1 : -1));
  }

  function cancelSwipe(event: ReactPointerEvent<HTMLDivElement>) {
    if (swipe.current?.pointerId === event.pointerId) swipe.current = null;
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

      {fallbackProfiles.length > 0 && <p className="lifeos-compare-fallback" role="status">
        Showing example schedules for {fallbackProfiles.map(profile => PROFILE_LABELS[profile]).join(", ")}. Live calendar data could not be confirmed, so shared free time is unavailable.
      </p>}
      {orderedProfiles.length > 1 && !loading && fallbackProfiles.length === 0 ? (
        <section className={styles.freeTogether} aria-label="Shared free time">
          <div><span>Everyone free</span><small>{freeWindows.length ? "Tap a window to scan it" : "No 30+ minute windows from 8 AM–10 PM"}</small></div>
          {freeWindows.length ? <div className={styles.freeChips}>{freeWindows.map((window) => <button type="button" key={window.start.toISOString()} onClick={() => {
            document.getElementById(`mobile-compare-hour-${window.start.getHours()}`)?.scrollIntoView({ block: "start", behavior: globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
          }}>{formatRange(window.start, window.end)}</button>)}</div> : null}
        </section>
      ) : null}

      {orderedProfiles.length === 1 ? (
        <button type="button" className={styles.addPersonHint} onClick={() => setPickerOpen(true)}>Add someone to compare with {PROFILE_LABELS[activeProfile]}</button>
      ) : null}

      <div className={styles.timeline} onPointerDown={startSwipe} onPointerUp={finishSwipe} onPointerCancel={cancelSwipe}>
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
                        )) : loading ? <span className={styles.free}>Checking…</span> : <span className={styles.free}>Free</span>}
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
            <button type="button" className={styles.selectAll} onClick={toggleAllProfiles}><span><strong>Select all</strong><small>Show every profile</small></span>{allSelected ? <Check aria-hidden="true" size={19} /> : null}</button>
            <div className="lifeos-list-stack">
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

