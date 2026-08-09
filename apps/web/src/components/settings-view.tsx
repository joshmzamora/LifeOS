import type { Routine } from "@lifeos/core";
import { Database, Laptop, Pencil, Plus, Power, ShieldCheck, Trash2 } from "lucide-react";
import { formatClockTime } from "@/lib/dates/calendar";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import preferenceStyles from "./preferences.module.css";
import styles from "./routine-management.module.css";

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
  const orderedRoutines = [...routines].sort(
    (a, b) => Number(b.active) - Number(a.active) || a.title.localeCompare(b.title),
  );

  return (
    <div className="view settings-view">
      <header className="view-header">
        <div>
          <p className="eyebrow">Preferences</p>
          <h1>Settings</h1>
        </div>
      </header>

      <section className="settings-section" aria-labelledby="routine-settings">
        <div className={styles.settingsSectionHeading}>
          <div>
            <h2 id="routine-settings">Routines</h2>
            <p>Reusable blocks that Plan My Day can place around fixed commitments.</p>
          </div>
          <button className="add-button" type="button" onClick={onAddRoutine}>
            <Plus aria-hidden="true" size={16} /> <span>Add routine</span>
          </button>
        </div>

        {orderedRoutines.length === 0 ? (
          <div className={styles.routineEmpty}>
            <p>No routines yet. Add one for recurring habits, preparation blocks, or daily resets.</p>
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
                    <small>{routine.planned.length} committed block{routine.planned.length === 1 ? "" : "s"}</small>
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
                    onClick={() => {
                      if (window.confirm(`Delete “${routine.title}”? This cannot be undone.`)) {
                        onDeleteRoutine(routine.id);
                      }
                    }}
                  >
                    <Trash2 aria-hidden="true" size={15} /> Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="settings-section" aria-labelledby="calendar-settings">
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
          Calendar preferences are saved in this browser and immediately affect Week and Plan My Day.
        </p>
      </section>

      <section className="settings-section" aria-labelledby="data-settings">
        <h2 id="data-settings">Data and architecture</h2>
        <div className="architecture-notes">
          <div>
            <Database aria-hidden="true" size={20} />
            <span><strong>LifeOS owns the data</strong><small>Stored in one SQLite Durable Object, with IndexedDB as an offline backup.</small></span>
          </div>
          <div>
            <ShieldCheck aria-hidden="true" size={20} />
            <span><strong>Review before import</strong><small>Future imports propose changes before anything is saved.</small></span>
          </div>
          <div>
            <Laptop aria-hidden="true" size={20} />
            <span><strong>AI stays replaceable</strong><small>No model is required to open or manage your schedule.</small></span>
          </div>
        </div>
      </section>
    </div>
  );
}
