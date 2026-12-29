"use client";

import type { Routine } from "@lifeos/core";
import { ChartNoAxesColumn, ChevronLeft, ChevronRight, MonitorSmartphone, Pencil, Plus, Power, ScanFace, Trash2, Wrench } from "lucide-react";
import { useEffect, useState } from "react";
import { formatClockTime } from "@/lib/dates/calendar";
import { DEFAULT_PREFERENCES, type LifeOSPreferences } from "@/lib/preferences/preferences";
import { preferencesStyles as preferenceStyles, routineManagementStyles as styles, settingsWorkspaceStyles as layoutStyles } from "@/components/lifeos-style-classes";
import { SettingsCustomize, SettingsGroup } from "./settings-customize";
import { DeviceLinkSettings } from "./device-link-settings";
import { ProfileLockSettings } from "./profile-lock-settings";
import { browserActiveProfileId } from "@/lib/personalization/profile-access";
import { useCounting } from "@/lib/stats/use-counting";
import { checkOfflineApp } from "@/lib/pwa/reload-app";
import { preloadLifeOSView } from "@/lib/navigation/view-preload";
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

function daysLabel(daysOfWeek: number[]): string {
  const normalized = [...new Set(daysOfWeek)].sort((a, b) => a - b);
  if (normalized.length === 7) return "Every day";
  if (normalized.join(",") === "1,2,3,4,5") return "Weekdays";
  if (normalized.join(",") === "0,6") return "Weekends";
  return normalized.map((day) => DAY_NAMES[day] ?? "?").join(", ");
}

/** Not for guests, and not in the website's demo: neither has any. */
function PodStatsLink() {
  const { person } = useCounting();
  useEffect(() => { if (person) preloadLifeOSView("stats"); }, [person]);
  if (!person) return null;
  return (
    <button type="button" className="settings-group settings-link" onClick={() => window.dispatchEvent(new CustomEvent("lifeos:open-screen", { detail: { view: "stats" } }))}>
      <ChartNoAxesColumn size={19} aria-hidden="true" /><strong>Pod stats</strong><ChevronRight size={17} aria-hidden="true" />
    </button>
  );
}

function OfflineAppCheck() {
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState("Check for updates and save Pod on this device.");
  async function check() {
    setChecking(true);
    try {
      setStatus(await checkOfflineApp());
    } catch {
      setStatus("Couldn’t check the saved files. Try again.");
    } finally {
      setChecking(false);
    }
  }
  return (
    <section className="simple-notice lifeos-retry" aria-label="Offline access">
      <span><strong>Offline access</strong><br /><span role="status">{checking ? "Checking app files…" : status}</span></span>
      <button type="button" className="lifeos-action" disabled={checking} onClick={check}>Check now</button>
    </section>
  );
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
  const orderedRoutines = [...routines].sort(
    (a, b) => Number(b.active) - Number(a.active) || a.title.localeCompare(b.title),
  );

  return (
    <>
      <div className={`view settings-view ${layoutStyles.view}`}>
        {onBack && <button className="lifeos-back-link" type="button" onClick={onBack}><ChevronLeft size={18} aria-hidden="true" /> Back</button>}
        <header className="lifeos-page-header"><h1 className="lifeos-page-title">Settings</h1></header>

        <SettingsCustomize preferences={preferences} onChange={onChangePreferences}>

        <SettingsGroup label="Use Pod on another device" icon={MonitorSmartphone}><DeviceLinkSettings /></SettingsGroup>

        {/* A visitor's list opens only with this device's own key already. */}
        {browserActiveProfileId() !== "none" && <SettingsGroup label="Lock with Face ID" icon={ScanFace}><ProfileLockSettings /></SettingsGroup>}
        <PodStatsLink />

        {/* Rarely or never needed again, and some of it can't be made again, so it is here and not gone. */}
        <SettingsGroup label="Advanced" icon={Wrench}>
          <OfflineAppCheck />
          <div className={preferenceStyles.preferenceList}>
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
          <CalendarFeedSettings />

          <section className="settings-routines" aria-labelledby="routine-settings">
          <div className={styles.settingsSectionHeading}>
            <div>
              <h2 id="routine-settings">Routines</h2>
              <p>Times that Find time keeps free.</p>
            </div>
            <button className="add-button" type="button" onClick={onAddRoutine}>
              <Plus aria-hidden="true" size={16} /> <span>Add routine</span>
            </button>
          </div>

          {orderedRoutines.length === 0 ? (
            <div className={styles.routineEmpty}>
              <p>None yet.</p>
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
          <button type="button" className="lifeos-action" onClick={() => setResetting(true)}>Reset look, tabs and layouts</button>
          {/* A page of its own (public/lab), so a check that goes wrong can't touch the app. */}
          <div className={preferenceStyles.preferenceList}>
            <a className={preferenceStyles.preferenceRow} href="/lab/"><span>iPhone checks</span><ChevronRight aria-hidden="true" size={17} /></a>
          </div>
        </SettingsGroup>
        </SettingsCustomize>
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
