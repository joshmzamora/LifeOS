"use client";

import type { Routine } from "@lifeos/core";
import { Pencil, Plus, Power, Trash2 } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { isTouchFeedbackEnabled, playHaptic, serverTouchFeedbackEnabled, setTouchFeedbackEnabled, subscribeTouchFeedback } from "@/lib/haptics";
import { formatClockTime } from "@/lib/dates/calendar";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import { preferencesStyles as preferenceStyles, routineManagementStyles as styles, settingsWorkspaceStyles as layoutStyles } from "@/components/lifeos-style-classes";
import { useOptionalSections } from "@/lib/preferences/use-optional-sections";
import { AppearancePreference } from "./appearance-preference";
import { CalendarFeedSettings } from "./calendar-feed-settings";
import { ConfirmActionSheet } from "./confirm-action-sheet";

interface SettingsViewProps {
  routines: Routine[];
  preferences: LifeOSPreferences;
  onChangePreferences(patch: Partial<LifeOSPreferences>): void;
  onAddRoutine(): void;
  onEditRoutine(routine: Routine): void;
  onSetRoutineActive(id: string, active: boolean): void;
  onDeleteRoutine(id: string): void;
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function daysLabel(daysOfWeek: number[]): string {
  const normalized = [...new Set(daysOfWeek)].sort((a, b) => a - b);
  if (normalized.length === 7) return "Every day";
  if (normalized.join(",") === "1,2,3,4,5") return "Weekdays";
  if (normalized.join(",") === "0,6") return "Weekends";
  return normalized.map((day) => DAY_NAMES[day] ?? "?").join(", ");
}

export function SettingsView({
  routines,
  preferences,
  onChangePreferences,
  onAddRoutine,
  onEditRoutine,
  onSetRoutineActive,
  onDeleteRoutine,
}: SettingsViewProps) {
  const { sections, update: updateSections } = useOptionalSections();
  const [deleteRoutine, setDeleteRoutine] = useState<Routine | null>(null);
  const [activeSettingsSection, setActiveSettingsSection] = useState("todo-settings");
  const touchFeedback = useSyncExternalStore(subscribeTouchFeedback, isTouchFeedbackEnabled, serverTouchFeedbackEnabled);
  const orderedRoutines = [...routines].sort(
    (a, b) => Number(b.active) - Number(a.active) || a.title.localeCompare(b.title),
  );

  useEffect(() => {
    const ids = ["todo-settings", "appearance-settings", "routine-settings", "calendar-settings"];
    const targets = ids.map((id) => document.getElementById(id)).filter((target): target is HTMLElement => Boolean(target));
    if (targets.length === 0 || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting)
        .sort((left, right) => left.boundingClientRect.top - right.boundingClientRect.top);
      const id = visible[0]?.target.id;
      if (id) setActiveSettingsSection(id);
    }, { rootMargin: "-12% 0px -72% 0px", threshold: [0, 1] });
    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div className={`view settings-view ${layoutStyles.view}`}>
        <header className="view-header">
          <div>
            <h1 className="lifeos-page-title">Settings</h1>
          </div>
        </header>

        <nav className={layoutStyles.sectionNav} aria-label="Settings sections">
          <a href="#todo-settings" data-active={activeSettingsSection === "todo-settings"} aria-current={activeSettingsSection === "todo-settings" ? "location" : undefined}>
            <strong>To Do</strong>
            <span>Track visibility</span>
          </a>
          <a href="#appearance-settings" data-active={activeSettingsSection === "appearance-settings"} aria-current={activeSettingsSection === "appearance-settings" ? "location" : undefined}>
            <strong>Appearance</strong>
            <span>Light + dark</span>
          </a>
          <a href="#routine-settings" data-active={activeSettingsSection === "routine-settings"} aria-current={activeSettingsSection === "routine-settings" ? "location" : undefined}>
            <strong>Routines</strong>
            <span>{orderedRoutines.length} saved</span>
          </a>
          <a href="#calendar-settings" data-active={activeSettingsSection === "calendar-settings"} aria-current={activeSettingsSection === "calendar-settings" ? "location" : undefined}>
            <strong>Calendar</strong>
            <span>Planning + feeds</span>
          </a>
        </nav>

        <section id="todo-settings" className="settings-section optional-sections" aria-labelledby="optional-sections-title">
          <h2 id="optional-sections-title">To Do sections</h2>
          <p>Choose whether Track appears in To Do. Roommates is available in More.</p>
          <label><span>Track in To Do</span><input type="checkbox" checked={sections.track} onChange={event => updateSections("track", event.target.checked)} /></label>
        </section>

        <div className={layoutStyles.settingsGrid}>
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
                      <Pencil aria-hidden="true" size={15} /> Edit
                    </button>
                    <button type="button" onClick={() => onSetRoutineActive(routine.id, !routine.active)}>
                      <Power aria-hidden="true" size={15} />
                      {routine.active ? "Deactivate" : "Activate"}
                    </button>
                    <button
                      type="button"
                      className={styles.danger}
                      onClick={() => setDeleteRoutine(routine)}
                    >
                      <Trash2 aria-hidden="true" size={15} /> Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          </section>

          <section className={`settings-section ${layoutStyles.calendarSection}`} aria-label="Appearance and calendar settings">
          <h2 id="appearance-settings">Appearance</h2>
          <p className={preferenceStyles.preferenceNote}>
            Auto follows Dallas sunrise and sunset. You can also choose light, dark, or your device theme.
          </p>
          <AppearancePreference />
          <div className={preferenceStyles.preferenceList}>
            <label className={preferenceStyles.preferenceRow}>
              <span>Touch feedback</span>
              <input type="checkbox" checked={touchFeedback} onChange={event => {
                const enabled = event.currentTarget.checked;
                setTouchFeedbackEnabled(enabled);
                if (enabled) playHaptic("selection");
              }} />
            </label>
          </div>
          <p className={preferenceStyles.preferenceNote}>Subtle haptics on compatible touch devices. On iPhone, the web app may only provide visual press feedback. Saved on this device.</p>
          <div className={layoutStyles.subsectionDivider} />
          <h2 id="calendar-settings">Calendar</h2>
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
          </section>
        </div>
      </div>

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
