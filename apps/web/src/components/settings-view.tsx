"use client";

import type { Routine } from "@lifeos/core";
import { Pencil, Plus, Power, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { readOfflineMutations } from "@/lib/storage/indexed-db-snapshot-cache";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { getWorkspaceId, setWorkspaceId, WORKSPACE_HEADER } from "@/lib/storage/workspace";
import { TODO_PROFILE_HEADER, makeTodoDeviceLinkCode, parseTodoDeviceLinkCode } from "@/lib/storage/profile-todos-routing";
import { readTodoSnapshotCache, TODO_QUEUE_STORAGE_PREFIX } from "@/lib/todos/todo-local-store";
import { legacyTodoCandidates, readLegacyTodoState } from "@/lib/todos/simple-todo-persistence";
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

function DeviceSyncSettings() {
  const [thisDeviceCode, setThisDeviceCode] = useState<string | null>(null);
  const [enteredCode, setEnteredCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Resolve browser profile/workspace after mount, never during server pre-render.
    try {
      const profile = resolvePersonalProfile(profileLocalStorage())?.id ?? "none";
      setThisDeviceCode(makeTodoDeviceLinkCode(profile, getWorkspaceId()));
    } catch { setThisDeviceCode(null); }
  }, []);

  async function copyCode() {
    if (!thisDeviceCode) return;
    try {
      await navigator.clipboard.writeText(thisDeviceCode);
      setMessage("Device code copied. Paste it into Settings on your other device.");
    } catch {
      setMessage("Clipboard unavailable. Select and copy the code shown below.");
    }
  }

  async function connectDevice() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const storage = profileLocalStorage();
      const profile = resolvePersonalProfile(storage)?.id ?? "none";
      const workspaceId = parseTodoDeviceLinkCode(enteredCode, profile);
      if (!workspaceId) throw new Error("That code is invalid or belongs to a different profile.");
      const previousWorkspaceId = getWorkspaceId();
      if (workspaceId === previousWorkspaceId) {
        setMessage("This device is already connected to that workspace.");
        return;
      }
      if (navigator.onLine === false) throw new Error("Connect to the internet before linking devices.");

      // A queue item from the old workspace must never be posted to the linked workspace.
      // Include malformed queue entries: those must remain recoverable.
      for (let index = 0; index < storage.length; index++) {
        if (storage.key(index)?.startsWith(TODO_QUEUE_STORAGE_PREFIX)) {
          throw new Error("This device has unsent To Do changes. Wait for sync or recover those edits before linking.");
        }
      }
      const cached = readTodoSnapshotCache(storage);
      const legacy = readLegacyTodoState(storage);
      if (cached?.tasks.length || (legacy && legacyTodoCandidates(legacy).length)) {
        throw new Error("This device has its own saved To Do tasks. Linking is blocked to avoid hiding them. Save or move those tasks first.");
      }
      const offline = await readOfflineMutations(previousWorkspaceId);
      if (offline.some(item => item.status !== "synced")) {
        throw new Error("This device has pending calendar or routine edits. Sync or resolve them before linking.");
      }

      const readTasks = async (id: string): Promise<unknown[]> => {
        const response = await fetch("/api/shared-todos", {
          cache: "no-store",
          signal: AbortSignal.timeout(10_000),
          headers: { [WORKSPACE_HEADER]: id, [TODO_PROFILE_HEADER]: profile },
        });
        if (!response.ok) throw new Error("Could not verify the workspace. Try again when both devices are online.");
        const snapshot = await response.json() as { revision?: unknown; tasks?: unknown };
        if (typeof snapshot.revision !== "number" || !Number.isSafeInteger(snapshot.revision) || !Array.isArray(snapshot.tasks)) {
          throw new Error("Could not verify the workspace\'s task data.");
        }
        return snapshot.tasks;
      };
      if ((await readTasks(previousWorkspaceId)).length > 0) {
        throw new Error("This device already has tasks on its own workspace. Linking is blocked to avoid hiding them.");
      }
      await readTasks(workspaceId);

      // Keep a recovery reference even after linking; no server data is deleted.
      storage.setItem("lifeos.previous-workspace.v1", previousWorkspaceId);
      setWorkspaceId(workspaceId);
      if (storage.getItem(`lifeos.profile-workspace.${profile}.v1`) !== workspaceId) {
        throw new Error("Browser storage blocked the connection. Enable storage and retry.");
      }
      // Safe to clear only because this device was verified to have no existing tasks.
      storage.removeItem("lifeos.shared-josh-todos.cache.v1");
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not link these devices.");
    } finally { setBusy(false); }
  }

  return (
    <section className="settings-section lifeos-device-sync" aria-labelledby="device-sync-settings">
      <h2 id="device-sync-settings">Sync across devices</h2>
      <p>Use the same profile and workspace on your phone and computer to keep To Do and Calendar together. On the device with your tasks, copy its code. On the other device, paste it below.</p>
      <div className="lifeos-device-sync-actions">
        <button type="button" className="lifeos-action" disabled={!thisDeviceCode} onClick={() => void copyCode()}>Copy this device\'s code</button>
        {thisDeviceCode && <input aria-label="This device\'s code" readOnly value={thisDeviceCode} onFocus={event => event.currentTarget.select()} />}
      </div>
      <label htmlFor="device-sync-code">Code from your other device</label>
      <div className="lifeos-device-sync-actions">
        <input id="device-sync-code" value={enteredCode} autoComplete="off" spellCheck={false} onChange={event => setEnteredCode(event.target.value)} placeholder="Paste device code" />
        <button type="button" className="lifeos-action" disabled={busy || !enteredCode.trim()} onClick={() => void connectDevice()}>{busy ? "Checking…" : "Connect"}</button>
      </div>
      <p className="lifeos-device-sync-note">Connecting changes this device\'s workspace, including its calendar. Existing workspaces are not deleted. A device with its own saved tasks or unsent changes cannot be switched automatically. Keep this code private.</p>
      {message && <p role="status" className="lifeos-device-sync-message">{message}</p>}
    </section>
  );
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
  const orderedRoutines = [...routines].sort(
    (a, b) => Number(b.active) - Number(a.active) || a.title.localeCompare(b.title),
  );

  return (
    <>
      <div className={`view settings-view ${layoutStyles.view}`}>
        <header className="view-header">
          <div>
            <h1 className="lifeos-page-title">Settings</h1>
          </div>
        </header>

        <nav className={layoutStyles.sectionNav} aria-label="Settings sections">
          <a href="#appearance-settings">
            <strong>Appearance</strong>
            <span>Light + dark</span>
          </a>
          <a href="#routine-settings">
            <strong>Routines</strong>
            <span>{orderedRoutines.length} saved</span>
          </a>
          <a href="#calendar-settings">
            <strong>Calendar</strong>
            <span>Planning + feeds</span>
          </a>
        </nav>

        <section className="settings-section optional-sections" aria-labelledby="optional-sections-title">
          <h2 id="optional-sections-title">Your navigation</h2>
          <p>Keep the sections you use close. Hidden sections remain available in More.</p>
          <label><span>Roommates in navigation</span><input type="checkbox" checked={sections.roommates} onChange={event => updateSections("roommates", event.target.checked)} /></label>
          <label><span>Track in To Do</span><input type="checkbox" checked={sections.track} onChange={event => updateSections("track", event.target.checked)} /></label>
        </section>

        <DeviceSyncSettings />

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
            Choose light, dark, or follow your device. This applies across LifeOS immediately.
          </p>
          <AppearancePreference />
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
