"use client";

import { prefersStill } from "@/lib/pwa/motion-tokens";
import type { Routine } from "@lifeos/core";
import { ChevronLeft, Pencil, Plus, Power, Trash2 } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { formatClockTime } from "@/lib/dates/calendar";
import { DEFAULT_PREFERENCES, type LifeOSPreferences } from "@/lib/preferences/preferences";
import { preferencesStyles as preferenceStyles, routineManagementStyles as styles, settingsWorkspaceStyles as layoutStyles } from "@/components/lifeos-style-classes";
import { SettingsCustomize } from "./settings-customize";
import { DeviceLinkSettings } from "./device-link-settings";
import { CalendarFeedSettings } from "./calendar-feed-settings";
import { ConfirmActionSheet } from "./confirm-action-sheet";

interface SettingsViewProps {
  onBack?: () => void;
  routines: Routine[];
  preferences: LifeOSPreferences;
  onChangePreferences(patch: Partial<LifeOSPreferences>): void;
  onAddRoutine(): void;
  onEditRoutine(routine: Routine): void;
  onSetRoutineActive(id: string, active: boolean): void;
  onDeleteRoutine(id: string): void;
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const SECTION_LINKS = [
  { id: "appearance-settings", label: "Look" },
  { id: "tab-settings", label: "Tabs" },
  { id: "screen-settings", label: "Gym & Chores" },
  { id: "tide-settings", label: "Tide" },
  { id: "calendar-settings", label: "Calendar & devices" },
  { id: "routine-settings", label: "Routines" },
] as const;
type SettingsSectionId = typeof SECTION_LINKS[number]["id"];

/**
 * Marks the section nearest the sticky section nav as current while the
 * workspace scrolls, so the segmented control always shows where you are.
 * Listens in the capture phase because the scroll container is an ancestor.
 */
function useCurrentSettingsSection(navRef: RefObject<HTMLElement | null>): SettingsSectionId {
  const [current, setCurrent] = useState<SettingsSectionId>(SECTION_LINKS[0].id);
  useEffect(() => {
    let frame = 0;
    let scroller: Element | null = null;
    const update = () => {
      frame = 0;
      const line = (navRef.current?.getBoundingClientRect().bottom ?? 0) + 72;
      let next: SettingsSectionId = SECTION_LINKS[0].id;
      for (const { id } of SECTION_LINKS) {
        const top = document.getElementById(id)?.getBoundingClientRect().top;
        if (top !== undefined && top <= line) next = id;
      }
      // The last section can be too short to reach the line; at the end of the
      // scroll it is the one being read.
      if (scroller && scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) {
        next = SECTION_LINKS[SECTION_LINKS.length - 1].id;
      }
      setCurrent(next);
    };
    const schedule = (event: Event) => {
      if (event.target instanceof Element && event.target.contains(navRef.current)) scroller = event.target;
      if (!frame) frame = requestAnimationFrame(update);
    };
    document.addEventListener("scroll", schedule, { capture: true, passive: true });
    return () => {
      document.removeEventListener("scroll", schedule, { capture: true });
      if (frame) cancelAnimationFrame(frame);
    };
  }, [navRef]);
  useEffect(() => {
    // Keep the current chip in view on a phone, where the row of sections scrolls sideways.
    const nav = navRef.current;
    const chip = nav?.querySelector<HTMLElement>('[aria-current="location"]');
    if (nav && chip) nav.scrollTo?.({ left: chip.offsetLeft - (nav.clientWidth - chip.offsetWidth) / 2, behavior: prefersStill() ? "auto" : "smooth" });
  }, [current, navRef]);
  return current;
}

function daysLabel(daysOfWeek: number[]): string {
  const normalized = [...new Set(daysOfWeek)].sort((a, b) => a - b);
  if (normalized.length === 7) return "Every day";
  if (normalized.join(",") === "1,2,3,4,5") return "Weekdays";
  if (normalized.join(",") === "0,6") return "Weekends";
  return normalized.map((day) => DAY_NAMES[day] ?? "?").join(", ");
}

export function SettingsView({
  onBack,
  routines,
  preferences,
  onChangePreferences,
  onAddRoutine,
  onEditRoutine,
  onSetRoutineActive,
  onDeleteRoutine,
}: SettingsViewProps) {
  const [resetting, setResetting] = useState(false);
  const [deleteRoutine, setDeleteRoutine] = useState<Routine | null>(null);
  const sectionNavRef = useRef<HTMLElement>(null);
  const currentSection = useCurrentSettingsSection(sectionNavRef);
  const orderedRoutines = [...routines].sort(
    (a, b) => Number(b.active) - Number(a.active) || a.title.localeCompare(b.title),
  );

  return (
    <>
      <div className={`view settings-view ${layoutStyles.view}`}>
        <header className="view-header">
          <div className="lifeos-secondary-heading">
            {onBack && <button className="lifeos-back-link" type="button" onClick={onBack}><ChevronLeft size={17} aria-hidden="true" /> More</button>}
            <h1 className="lifeos-page-title">Settings</h1>
          </div>
        </header>

        <nav ref={sectionNavRef} className={layoutStyles.sectionNav} aria-label="Settings sections">
          {SECTION_LINKS.map(({ id, label }) => (
            <a key={id} href={`#${id}`} aria-current={currentSection === id ? "location" : undefined}>
              {label}{id === "routine-settings" && orderedRoutines.length > 0 && <span>{orderedRoutines.length}</span>}
            </a>
          ))}
        </nav>

        <SettingsCustomize preferences={preferences} onChange={onChangePreferences} />

        <div className={layoutStyles.settingsGrid}>
          <section className={`settings-section ${layoutStyles.calendarSection}`} aria-labelledby="calendar-settings">
          <h2 id="calendar-settings">Calendar and devices</h2>
          <div className={preferenceStyles.preferenceList}>
            <label className={preferenceStyles.preferenceRow}>
              <span>Week starts</span>
              <select
                aria-label="Week starts"
                value={preferences.weekStartsOn}
                onChange={(event) => onChangePreferences({ weekStartsOn: Number(event.currentTarget.value) as 0 | 1 })}
              >
                <option value={1}>Monday</option>
                <option value={0}>Sunday</option>
              </select>
            </label>
            <div className={preferenceStyles.preferenceRow}>
              <span>Planning day</span>
              <div className={preferenceStyles.timeRange}>
                <input
                  type="time"
                  aria-label="Planning day starts"
                  value={preferences.planningDayStart}
                  onChange={(event) => onChangePreferences({ planningDayStart: event.currentTarget.value })}
                />
                <span>to</span>
                <input
                  type="time"
                  aria-label="Planning day ends"
                  value={preferences.planningDayEnd}
                  onChange={(event) => onChangePreferences({ planningDayEnd: event.currentTarget.value })}
                />
              </div>
            </div>
            <label className={preferenceStyles.preferenceRow}>
              <span>Time format</span>
              <select
                aria-label="Time format"
                value={preferences.timeFormat}
                onChange={(event) => onChangePreferences({
                  timeFormat: event.currentTarget.value as LifeOSPreferences["timeFormat"],
                })}
              >
                <option value="12-hour">12 hour</option>
                <option value="24-hour">24 hour</option>
              </select>
            </label>
          </div>
          <p className={preferenceStyles.preferenceNote}>
            These preferences sync with this workspace and immediately affect calendar and day planning.
          </p>
          <CalendarFeedSettings />
          <DeviceLinkSettings />
          </section>

          <section className="settings-section" aria-labelledby="routine-settings">
          <div className={styles.settingsSectionHeading}>
            <div>
              <h2 id="routine-settings">Routines</h2>
              <p>Manage repeating commitments and habits.</p>
            </div>
            <button className="add-button" type="button" onClick={onAddRoutine}>
              <Plus aria-hidden="true" size={16} /> <span>Add routine</span>
            </button>
          </div>

          {orderedRoutines.length === 0 ? (
            <div className={styles.routineEmpty}>
              <p>No routines yet. Add a repeating habit, preparation block, or daily reset.</p>
            </div>
          ) : (
            <ul className={styles.routineList} aria-label="Saved routines">
              {orderedRoutines.map((routine) => (
                <li key={routine.id} data-active={routine.active}>
                  <div className={styles.routineCopy}>
                    <div className={styles.routineTitleRow}>
                      <strong>{routine.title}</strong>
                      <span className="type-label" data-type={routine.schedulingType}>
                        {routine.schedulingType}
                      </span>
                      <span className={styles.routineStatus} data-active={routine.active}>
                        {routine.active ? "Active" : "Inactive"}
                      </span>
                    </div>
                    <p>
                      {daysLabel(routine.daysOfWeek)} · {formatClockTime(routine.preferredWindow.start, preferences.timeFormat)}–{formatClockTime(routine.preferredWindow.end, preferences.timeFormat)} · {routine.estimatedMinutes} min
                    </p>
                    {routine.planned && routine.planned.length > 0 && (
                      <small>{routine.planned.length} scheduled session{routine.planned.length === 1 ? "" : "s"}</small>
                    )}
                  </div>
                  <div className={styles.routineActions} aria-label={`Manage ${routine.title}`}>
                    <button type="button" onClick={() => onEditRoutine(routine)}>
                      <Pencil aria-hidden="true" size={15} /> <span className={styles.actionLabel}>Edit</span>
                    </button>
                    <button type="button" onClick={() => onSetRoutineActive(routine.id, !routine.active)}>
                      <Power aria-hidden="true" size={15} />
                      <span className={styles.actionLabel}>{routine.active ? "Deactivate" : "Activate"}</span>
                    </button>
                    <button
                      type="button"
                      className={styles.danger}
                      onClick={() => setDeleteRoutine(routine)}
                    >
                      <Trash2 aria-hidden="true" size={15} /> <span className={styles.actionLabel}>Delete</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          </section>
        </div>
      </div>

      <div className="settings-reset">
        <button type="button" className="lifeos-action" onClick={() => setResetting(true)}>Reset look, tabs and layouts</button>
      </div>
      <ConfirmActionSheet
        open={resetting}
        title="Reset to default?"
        message="Colors, text size, tabs and layouts go back to how Pod started. Your workouts, chores and calendar stay."
        confirmLabel="Reset"
        onCancel={() => setResetting(false)}
        onConfirm={() => {
          const { tabs, startTab, desktopStartTab, homeCards, homeWide, gymLayout, choresLayout, tideBar, accent, textSize, lettering, corners, motion } = DEFAULT_PREFERENCES;
          onChangePreferences({ tabs: [...tabs], startTab, desktopStartTab, homeCards: [...homeCards], homeWide: [...homeWide], gymLayout, choresLayout, tideBar, accent, textSize, lettering, corners, motion });
          setResetting(false);
        }}
      />

      <ConfirmActionSheet
        open={deleteRoutine !== null}
        title="Delete routine?"
        message={deleteRoutine ? `“${deleteRoutine.title}” will be removed. This cannot be undone.` : ""}
        confirmLabel="Delete Routine"
        destructive
        onCancel={() => setDeleteRoutine(null)}
        onConfirm={() => {
          if (!deleteRoutine) return;
          onDeleteRoutine(deleteRoutine.id);
          setDeleteRoutine(null);
        }}
      />
    </>
  );
}
