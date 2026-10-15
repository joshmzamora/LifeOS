"use client";

import type { Routine } from "@lifeos/core";
import { Pencil, Plus, Power, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { getWorkspaceId, WORKSPACE_HEADER } from "@/lib/storage/workspace";
import { LINKED_TODO_WORKSPACE_KEY, TODO_PROFILE_HEADER, activeTodoWorkspaceId, makeTodoDeviceLinkCode, parseTodoDeviceLinkCode } from "@/lib/storage/profile-todos-routing";
import { readTodoSnapshotCache, TODO_QUEUE_STORAGE_PREFIX } from "@/lib/todos/todo-local-store";
import { planTodoDeviceMerge, verifyTodoDeviceMerge, todoDeviceImportOperation } from "@/lib/todos/todo-device-merge";
import { TODO_LEGACY_ID_PREFIX } from "@/lib/todos/simple-todo-model";
import type { TodoSnapshot } from "@/lib/storage/shared-todos";
import { legacyTodoCandidates, readLegacyTodoState } from "@/lib/todos/simple-todo-persistence";
import { makeTodoSyncLink, readTodoSyncInput, TODO_SYNC_LINK_PARAM } from "@/lib/todos/todo-sync-link";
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

function ensureNoPendingTasks(storage: Storage) {
  for (let index = 0; index < storage.length; index++) {
    // Even a malformed or unparseable queued operation must be retained on its original workspace.
    if (storage.key(index)?.startsWith(TODO_QUEUE_STORAGE_PREFIX)) {
      throw new Error("This device has unsent To Do changes. Open To Do, wait for All saved, then retry.");
    }
  }
}

async function readTasks(workspace: string, profile: string): Promise<TodoSnapshot> {
  const response = await fetch("/api/shared-todos", {
    method: "GET", cache: "no-store", signal: AbortSignal.timeout(10_000),
    headers: { [WORKSPACE_HEADER]: workspace, [TODO_PROFILE_HEADER]: profile },
  });
  if (!response.ok) throw new Error(`Unable to load the To Do list (${response.status}). Retry when both devices are online.`);
  const snapshot = await response.json() as TodoSnapshot;
  if (!Number.isSafeInteger(snapshot.revision) || !Array.isArray(snapshot.tasks)) {
    throw new Error("Invalid task data from the server. No workspace changes were made.");
  }
  return snapshot;
}

function DeviceSyncSettings() {
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [enteredCode, setEnteredCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [linked, setLinked] = useState(false);

  useEffect(() => {
    try {
      const storage = profileLocalStorage();
      const profile = resolvePersonalProfile(storage)?.id ?? "none";
      const workspace = getWorkspaceId();
      setLinked(activeTodoWorkspaceId(storage, workspace) !== workspace);
      const code = makeTodoDeviceLinkCode(profile, activeTodoWorkspaceId(storage, workspace));
      setShareUrl(code ? makeTodoSyncLink(window.location.origin, code) : null);
    } catch { setShareUrl(null); }
  }, []);

  async function shareLink() {
    if (!shareUrl) return;
    try {
      if (navigator.share) {
        await navigator.share({ title: "LifeOS To Do", text: "Open this private link on your other device to merge To Do lists.", url: shareUrl });
      } else {
        await navigator.clipboard.writeText(shareUrl);
        setMessage("Sync link copied. Open it on your other device, then confirm Merge and connect.");
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setMessage("Sharing was unavailable. Select and copy the link below.");
    }
  }

  const connectDevice = useCallback(async (input: string) => {
    if (busy) return;
    setBusy(true);
    setMessage("Checking both task lists…");
    try {
      const storage = profileLocalStorage();
      const profile = resolvePersonalProfile(storage)?.id ?? "none";
      const code = readTodoSyncInput(input, window.location.origin);
      const targetWorkspace = code ? parseTodoDeviceLinkCode(code, profile) : null;
      if (!targetWorkspace) throw new Error("This link is invalid, from a different site, or for a different profile. Choose the same profile on both devices.");
      const sourceWorkspace = activeTodoWorkspaceId(storage, getWorkspaceId());
      if (targetWorkspace === sourceWorkspace) {
        setMessage("These devices are already using the same To Do list.");
        return;
      }
      if (navigator.onLine === false) throw new Error("Connect to the internet before linking.");
      ensureNoPendingTasks(storage);
      const [source, target] = await Promise.all([
        readTasks(sourceWorkspace, profile), readTasks(targetWorkspace, profile),
      ]);
      // Block if local cache or old browser tasks are not yet represented on the server.
      const cached = readTodoSnapshotCache(storage);
      if (cached?.tasks.some(task => !source.tasks.some(saved => saved.id === task.id))) {
        throw new Error("This device has locally saved tasks that have not reached the server. Open To Do and sync them before linking.");
      }
      const legacy = readLegacyTodoState(storage);
      if (legacy && legacyTodoCandidates(legacy).some(({ item }) =>
        !source.tasks.some(task => task.id === `legacy:${item.id}` || task.notes?.includes(`${TODO_LEGACY_ID_PREFIX}${item.id}`)))) {
        throw new Error("This device has older To Do tasks still waiting to migrate. Open To Do and wait for them to save.");
      }
      const missing = planTodoDeviceMerge(source, target);
      if (missing.length) setMessage(`Importing ${missing.length} task${missing.length === 1 ? "" : "s"} without changing the existing computer list…`);
      for (const task of missing) {
        const operation = await todoDeviceImportOperation(task, sourceWorkspace);
        const response = await fetch("/api/shared-todos", {
          method: "POST", cache: "no-store", signal: AbortSignal.timeout(10_000),
          headers: { [WORKSPACE_HEADER]: targetWorkspace, [TODO_PROFILE_HEADER]: profile, "content-type": "application/json" },
          body: JSON.stringify(operation),
        });
        if (!response.ok) throw new Error(`Import stopped (${response.status}). Original tasks are safe. Retry to resume.`);
      }
      // Detect newly edited tasks, tombstones or mid-merge conflicts before linking.
      const [finalSource, finalTarget] = await Promise.all([
        readTasks(sourceWorkspace, profile), readTasks(targetWorkspace, profile),
      ]);
      verifyTodoDeviceMerge(finalSource, finalTarget);
      ensureNoPendingTasks(storage);
      // Only To Do changes workspace. Calendar, routines and personal state remain on this device.
      storage.setItem("lifeos.previous-todo-workspace.v1", sourceWorkspace);
      storage.setItem(LINKED_TODO_WORKSPACE_KEY, targetWorkspace);
      if (storage.getItem(LINKED_TODO_WORKSPACE_KEY) !== targetWorkspace) {
        throw new Error("Could not persist the link. Check browser storage and retry.");
      }
      // Old server tasks are retained; the cache is recreated from the new task workspace.
      storage.removeItem("lifeos.shared-josh-todos.cache.v1");
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not safely merge these lists.");
    } finally { setBusy(false); }
  }, [busy]);

  // Opening a shared link prepares the existing guarded merge without typing a code.
  // Remove the bearer link from the address immediately to avoid retaining it in history.
  useEffect(() => {
    const url = new URL(window.location.href);
    const sharedCode = url.searchParams.get(TODO_SYNC_LINK_PARAM);
    if (!sharedCode) return;
    url.searchParams.delete(TODO_SYNC_LINK_PARAM);
    window.history.replaceState(window.history.state, "", url.toString());
    setEnteredCode(sharedCode);
    setMessage("This device is ready to sync. Tap Merge and connect to approve sharing its tasks with the linked workspace.");
  }, []);

  async function connectFromClipboard() {
    try {
      const value = await navigator.clipboard.readText();
      if (!value.trim()) throw new Error("No sync link found in your clipboard.");
      setEnteredCode(value);
      await connectDevice(value);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to read the clipboard. Paste your sync link below.");
    }
  }

  function disconnect() {
    if (busy) return;
    try {
      const storage = profileLocalStorage();
      ensureNoPendingTasks(storage);
      storage.removeItem(LINKED_TODO_WORKSPACE_KEY);
      storage.removeItem("lifeos.shared-josh-todos.cache.v1");
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not restore this device's original list.");
    }
  }

  return (
    <section className="settings-section lifeos-device-sync" aria-labelledby="device-sync-settings">
      <h2 id="device-sync-settings">Sync To Do across devices</h2>
      <p>Share a private sync link once. Open it on your other device and confirm Merge and connect; then every new To Do change syncs online automatically. No account or password needed.</p>
      <div className="lifeos-device-sync-actions">
        <button type="button" className="lifeos-action" disabled={!shareUrl} onClick={() => void shareLink()}>Share sync link</button>
        {shareUrl && <input aria-label="Private To Do sync link" readOnly value={shareUrl} onFocus={event => event.currentTarget.select()} />}
      </div>
      <label htmlFor="device-sync-code">Using the installed phone app? Connect from the copied link</label>
      <div className="lifeos-device-sync-actions">
        <input id="device-sync-code" value={enteredCode} autoComplete="off" spellCheck={false} onChange={event => setEnteredCode(event.target.value)} placeholder="Paste a sync link" />
        <button type="button" className="lifeos-action" disabled={busy || !enteredCode.trim()} onClick={() => void connectDevice(enteredCode)}>{busy ? "Merging…" : "Merge and connect"}</button>
        <button type="button" className="lifeos-action" disabled={busy} onClick={() => void connectFromClipboard()}>Connect from clipboard</button>
        {linked && <button type="button" className="lifeos-action" disabled={busy} onClick={disconnect}>Return to original list</button>}
      </div>
      <p className="lifeos-device-sync-note">Only To Do is linked, not Calendar or routines. If a shared link opens in Safari instead of an installed app, copy it and tap Connect from clipboard inside the installed app. Both original lists stay saved for recovery. Anyone with the link could access these tasks, so keep it private.</p>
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
