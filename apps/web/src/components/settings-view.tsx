import type { Routine } from "@lifeos/core";
import { Database, Laptop, Pencil, Plus, Power, ShieldCheck, Trash2 } from "lucide-react";
import styles from "./routine-management.module.css";

interface SettingsViewProps {
  routines: Routine[];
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
                    {daysLabel(routine.daysOfWeek)} · {routine.preferredWindow.start}–{routine.preferredWindow.end} · {routine.estimatedMinutes} min
                  </p>
                  {routine.planned && routine.planned.length > 0 && (
                    <small>{routine.planned.length} committed block{routine.planned.length === 1 ? "" : "s"}</small>
                  )}
                </div>
                <div className={styles.routineActions} aria-label={`Manage ${routine.title}`}>
                  <button type="button" onClick={() => onEditRoutine(routine)}>
                    <Pencil aria-hidden="true" size={15} /> Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetRoutineActive(routine.id, !routine.active)}
                  >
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
        <dl className="settings-list">
          <div>
            <dt>Week starts</dt>
            <dd>Monday</dd>
          </div>
          <div>
            <dt>Planning day</dt>
            <dd>7:00 AM to 10:00 PM</dd>
          </div>
          <div>
            <dt>Time format</dt>
            <dd>12 hour</dd>
          </div>
        </dl>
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
