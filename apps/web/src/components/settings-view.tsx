"use client";

import type { Routine } from "@lifeos/core";
import { Database, Download, Laptop, Pencil, Plus, Power, ShieldCheck, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { formatClockTime } from "@/lib/dates/calendar";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import preferenceStyles from "./preferences.module.css";
import styles from "./routine-management.module.css";
import { ConfirmActionSheet } from "./confirm-action-sheet";
import { CoordinatorSettings } from "./coordinator-settings";

interface SettingsViewProps {
  routines: Routine[];
  preferences: LifeOSPreferences;
  onChangePreferences(patch: Partial<LifeOSPreferences>): void;
  onAddRoutine(): void;
  onEditRoutine(routine: Routine): void;
  onSetRoutineActive(id: string, active: boolean): void;
  onDeleteRoutine(id: string): void;
  onDownloadBackup(): void;
  onInspectBackup(file: File): Promise<{ itemCount: number; changingWorkspace: boolean }>;
  onRestoreBackup(file: File): Promise<boolean>;
}

type RestoreRequest = {
  file: File;
  itemCount: number;
  changingWorkspace: boolean;
};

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
  onDownloadBackup,
  onInspectBackup,
  onRestoreBackup,
}: SettingsViewProps) {
  const restoreInput = useRef<HTMLInputElement>(null);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [deleteRoutine, setDeleteRoutine] = useState<Routine | null>(null);
  const [restoreRequest, setRestoreRequest] = useState<RestoreRequest | null>(null);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const orderedRoutines = [...routines].sort(
    (a, b) => Number(b.active) - Number(a.active) || a.title.localeCompare(b.title),
  );

  async function confirmRestoreBackup() {
    if (!restoreRequest || restoringBackup) return;
    setRestoringBackup(true);
    setBackupMessage("Restoring backup…");
    try {
      const restored = await onRestoreBackup(restoreRequest.file);
      if (!restored) {
        setBackupMessage("Restore cancelled. Nothing changed.");
        setRestoreRequest(null);
      }
    } catch (error) {
      setBackupMessage(error instanceof Error ? error.message : "This backup could not be restored.");
      setRestoreRequest(null);
    } finally {
      setRestoringBackup(false);
    }
  }

  return (
    <>
      <div className="view settings-view">
        <header className="view-header">
          <div>
            <p className="eyebrow">Your LifeOS</p>
            <h1>Settings</h1>
          </div>
        </header>

        <section className="settings-section" aria-labelledby="routine-settings">
          <div className={styles.settingsSectionHeading}>
            <div>
              <h2 id="routine-settings">Routines</h2>
              <p>Repeating parts of your week. Active routines are considered whenever you preview a day.</p>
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
            These preferences stay on this device and immediately affect Week and day planning.
          </p>
        </section>

        <section className="settings-section" aria-labelledby="data-settings">
          <h2 id="data-settings">Backup and recovery</h2>
          <div className={preferenceStyles.backupPanel}>
            <div>
              <strong>Keep your personal workspace recoverable</strong>
              <p>
                Your backup includes the private recovery key and a copy of your current LifeOS data.
                Restore it to reconnect this or another device to the same workspace.
              </p>
            </div>
            <div className={preferenceStyles.backupActions}>
              <button
                type="button"
                onClick={() => {
                  onDownloadBackup();
                  setBackupMessage("Backup downloaded. Store it somewhere private.");
                }}
              >
                <Download aria-hidden="true" size={15} /> Download backup
              </button>
              <button type="button" onClick={() => restoreInput.current?.click()} disabled={restoringBackup}>
                <Upload aria-hidden="true" size={15} /> Restore backup
              </button>
              <input
                ref={restoreInput}
                className={preferenceStyles.hiddenInput}
                type="file"
                accept="application/json,.json"
                aria-label="Choose LifeOS backup file"
                onChange={async (event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (!file) return;
                  setBackupMessage("Checking backup…");
                  try {
                    const preview = await onInspectBackup(file);
                    setRestoreRequest({ file, ...preview });
                    setBackupMessage(null);
                  } catch (error) {
                    setBackupMessage(error instanceof Error ? error.message : "This backup could not be restored.");
                  }
                }}
              />
            </div>
          </div>
          {backupMessage && <p className={preferenceStyles.backupMessage} role="status">{backupMessage}</p>}
          <div className="architecture-notes">
            <div>
              <Database aria-hidden="true" size={20} />
              <span><strong>Saved automatically</strong><small>Changes are stored in your private LifeOS workspace, with a recent copy kept on this device.</small></span>
            </div>
            <div>
              <ShieldCheck aria-hidden="true" size={20} />
              <span><strong>Keep the backup private</strong><small>Anyone with that file can open this workspace, so treat it like a password.</small></span>
            </div>
            <div>
              <Laptop aria-hidden="true" size={20} />
              <span><strong>Your plan works without AI</strong><small>Forms, your saved data, and deterministic scheduling keep working when no model is connected.</small></span>
            </div>
          </div>
        </section>

        <CoordinatorSettings />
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

      <ConfirmActionSheet
        open={restoreRequest !== null}
        title="Restore LifeOS backup?"
        message={restoreRequest
          ? `Reconnect this device to the backed-up LifeOS workspace with ${restoreRequest.itemCount} saved item${restoreRequest.itemCount === 1 ? "" : "s"}.${restoreRequest.changingWorkspace ? " Background notifications on this device will need to be enabled again for the restored workspace." : ""}`
          : ""}
        confirmLabel="Restore Backup"
        pending={restoringBackup}
        onCancel={() => {
          setRestoreRequest(null);
          setBackupMessage("Restore cancelled. Nothing changed.");
        }}
        onConfirm={() => void confirmRestoreBackup()}
      />
    </>
  );
}