"use client";

import type { ApplyLifeChangeProposalResponse, LifeChangeProposal } from "@lifeos/commands";
import type { Event as LifeOSEvent, Routine, Task } from "@lifeos/core";
import { CalendarClock, ChevronRight, Plus, RefreshCw, RotateCcw, School, Settings, X } from "lucide-react";
import { Activity, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AddItemSheet } from "@/components/add-item-sheet";
import { MobileInstallGate } from "@/components/ios-install-prompt";
import { LifeOSFourPartShell } from "@/components/lifeos-four-part-shell";
import { Navigation, type AppView } from "@/components/navigation";
import { NotificationActionReview } from "@/components/notification-action-review";
import { PlanDaySheet } from "@/components/plan-day-sheet";
import { RoutineSheet } from "@/components/routine-sheet";
import { SettingsView } from "@/components/settings-view";
import { SimpleTodoView } from "@/components/simple-todo-view";
import { TodayView } from "@/components/today-view";
import { UpcomingView } from "@/components/upcoming-view";
import { WeekView } from "@/components/week-view";
import { useAppNavigation } from "@/lib/hooks/use-app-navigation";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import { warmLifeOSView } from "@/lib/integrations/utd/client-view-cache";
import {
  clearEditorRecoveryState,
  readEditorRecoveryState,
  writeEditorRecoveryState,
} from "@/lib/pwa/editor-recovery";
import {
  DEFAULT_PREFERENCES,
  loadPreferences,
  normalizePreferences,
  savePreferences,
  type LifeOSPreferences,
} from "@/lib/preferences/preferences";
import {
  createWorkspaceBackup,
  downloadWorkspaceBackup,
  parseWorkspaceBackup,
} from "@/lib/storage/workspace-backup";
import { getWorkspaceId, setWorkspaceId } from "@/lib/storage/workspace";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { handleNotificationAction } from "@/lib/notifications/notification-action-handler";
import {
  disablePushNotifications,
} from "@/lib/notifications/notification-client";
import {
  clearNotificationActionHandoff,
  notificationActionSignature,
  parseNotificationActionHandoff,
  type NotificationActionHandoff,
} from "@/lib/notifications/notification-actions";

type EditingItem =
  | { kind: "event"; item: LifeOSEvent }
  | { kind: "task"; item: Task }
  | null;

type CalendarAddPreset = { start: Date; end?: Date } | null;

const ACTIVE_VIEW_STORAGE_KEY = "lifeos.active-view.v1";
const SELECTED_DATE_STORAGE_KEY = "lifeos.selected-date.v1";
const WEEK_ANCHOR_STORAGE_KEY = "lifeos.week-anchor.v1";

function saveStandaloneSessionValue(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Restored navigation state is a convenience; the app remains usable without session storage.
  }
}

export function LifeOSApp() {
  const { activeView, ready: navigationReady, navigate } = useAppNavigation();
  const [visited, setVisited] = useState<Set<AppView>>(new Set());
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [weekAnchor, setWeekAnchor] = useState<Date>(() => new Date());
  const [planOpen, setPlanOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [initialKind, setInitialKind] = useState<"event" | "task">("event");
  const [editingItem, setEditingItem] = useState<EditingItem>(null);
  const [calendarAddPreset, setCalendarAddPreset] = useState<CalendarAddPreset>(null);
  const [routineSheetOpen, setRoutineSheetOpen] = useState(false);
  const [editingRoutine, setEditingRoutine] = useState<Routine | null>(null);
  const [preferences, setPreferences] = useState<LifeOSPreferences>(DEFAULT_PREFERENCES);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [lastChange, setLastChange] = useState<ApplyLifeChangeProposalResponse | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [changeError, setChangeError] = useState<string | null>(null);
  const [notificationStatus, setNotificationStatus] = useState<string | null>(null);
  const [notificationProposal, setNotificationProposal] = useState<LifeChangeProposal | null>(null);
  const [notificationProposalBusy, setNotificationProposalBusy] = useState(false);
  const handledNotificationActions = useRef(new Set<string>());
  const restoredEditorRecovery = useRef(false);
  const store = useLifeOSStore();
  const sharedTodos = useSharedTodos(store.data.tasks);
  const refreshStore = store.refresh;
  const proposeStoreCommand = store.proposeCommand;
  const applyStoreProposal = store.applyLifeChangeProposal;
  const proposeTaskStore = store.proposeTask;
  const proposeReplanStore = store.proposeReplan;
  const toggleTaskStore = store.toggleTask;

  const changeActiveView = useCallback((view: AppView) => {
    if (view === "upcoming" || view === "utd" || view === "roommates") warmLifeOSView(view === "roommates" ? "gym" : view);
    navigate(view);
    saveStandaloneSessionValue(ACTIVE_VIEW_STORAGE_KEY, view);
  }, [navigate]);

  if (navigationReady && !visited.has(activeView)) setVisited(new Set([...visited, activeView]));

  useLayoutEffect(() => {
    try {
      const date = sessionStorage.getItem(SELECTED_DATE_STORAGE_KEY);
      const anchor = sessionStorage.getItem(WEEK_ANCHOR_STORAGE_KEY);
      // Restore browser state before the calendar first paints.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (date && Number.isFinite(Date.parse(date))) setSelectedDate(new Date(date));
      if (anchor && Number.isFinite(Date.parse(anchor))) setWeekAnchor(new Date(anchor));
    } catch { /* Optional session memory. */ }
  }, []);

  useEffect(() => {
    warmLifeOSView();
  }, []);

  const changeSelectedDate = useCallback((date: Date) => {
    setSelectedDate(date);
    saveStandaloneSessionValue(SELECTED_DATE_STORAGE_KEY, date.toISOString());
  }, []);

  const changeWeekAnchor = useCallback((date: Date) => {
    setWeekAnchor(date);
    saveStandaloneSessionValue(WEEK_ANCHOR_STORAGE_KEY, date.toISOString());
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setPreferences(loadPreferences(window.localStorage));
      setPreferencesReady(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (store.loading || restoredEditorRecovery.current) return;
    const frame = window.requestAnimationFrame(() => {
      if (restoredEditorRecovery.current) return;
      restoredEditorRecovery.current = true;
      const recovery = readEditorRecoveryState();
      if (!recovery) return;

      if (recovery.type === "item") {
        setInitialKind(recovery.kind);
        if (!recovery.editingId) {
          setEditingItem(null);
          setSheetOpen(true);
          return;
        }
        if (recovery.kind === "event") {
          const item = store.data.events.find((event) => event.id === recovery.editingId);
          if (item) {
            setEditingItem({ kind: "event", item });
            setSheetOpen(true);
            return;
          }
        } else {
          const item = store.data.tasks.find((task) => task.id === recovery.editingId);
          if (item) {
            setEditingItem({ kind: "task", item });
            setSheetOpen(true);
            return;
          }
        }
        clearEditorRecoveryState();
        return;
      }

      if (!recovery.editingId) {
        setEditingRoutine(null);
        setRoutineSheetOpen(true);
        return;
      }
      const routine = store.data.routines.find((item) => item.id === recovery.editingId);
      if (routine) {
        setEditingRoutine(routine);
        setRoutineSheetOpen(true);
      } else {
        clearEditorRecoveryState();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [store.data, store.loading]);

  const updatePreferences = useCallback((patch: Partial<LifeOSPreferences>) => {
    setPreferences((current) => {
      const next = normalizePreferences({ ...current, ...patch });
      savePreferences(window.localStorage, next);
      return next;
    });
  }, []);

  const consumeNotificationAction = useCallback(async (handoff: NotificationActionHandoff) => {
    const signature = notificationActionSignature(handoff);
    if (handledNotificationActions.current.has(signature)) return;
    handledNotificationActions.current.add(signature);
    setChangeError(null);
    setNotificationStatus(null);
    try {
      const snapshot = await refreshStore();
      if (!snapshot) throw new Error("LifeOS could not refresh the current schedule for this notification.");
      const outcome = await handleNotificationAction(handoff, {
        snapshot,
        preferences,
        propose: proposeStoreCommand,
        apply: applyStoreProposal,
      });
      if (outcome.session) {
        const sessionDate = new Date(outcome.session.plannedStart);
        changeSelectedDate(sessionDate);
        changeWeekAnchor(sessionDate);
      }
      changeActiveView("today");
      if (outcome.kind === "applied") {
        setLastChange(outcome.result);
      } else if (outcome.kind === "review") {
        setNotificationProposal(outcome.proposal);
        setNotificationStatus(outcome.message);
      } else if (outcome.kind === "defer") {
        setNotificationStatus(outcome.message);
      } else {
        setNotificationStatus(outcome.message);
      }
    } catch (error) {
      handledNotificationActions.current.delete(signature);
      await refreshStore();
      setChangeError(error instanceof Error ? error.message : "LifeOS could not handle that notification action.");
      changeActiveView("today");
    }
  }, [applyStoreProposal, changeActiveView, changeSelectedDate, changeWeekAnchor, preferences, proposeStoreCommand, refreshStore]);

  useEffect(() => {
    if (!preferencesReady) return;
    let initialFrame: number | undefined;
    const initial = parseNotificationActionHandoff(new URL(window.location.href));
    if (initial) {
      const url = clearNotificationActionHandoff(new URL(window.location.href));
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      initialFrame = window.requestAnimationFrame(() => void consumeNotificationAction(initial));
    }
    const receive = (event: MessageEvent<unknown>) => {
      const handoff = parseNotificationActionHandoff(event.data);
      if (handoff) void consumeNotificationAction(handoff);
    };
    navigator.serviceWorker?.addEventListener("message", receive);
    return () => {
      if (initialFrame !== undefined) window.cancelAnimationFrame(initialFrame);
      navigator.serviceWorker?.removeEventListener("message", receive);
    };
  }, [consumeNotificationAction, preferencesReady]);

  const downloadBackup = useCallback(() => {
    downloadWorkspaceBackup(createWorkspaceBackup(store.data, getWorkspaceId()));
  }, [store.data]);

  const inspectBackup = useCallback(async (file: File) => {
    const backup = parseWorkspaceBackup(await file.text());
    const itemCount = backup.snapshot.events.length
      + backup.snapshot.tasks.length
      + backup.snapshot.routines.length
      + backup.snapshot.workSessions.length;
    return {
      itemCount,
      changingWorkspace: backup.workspaceId !== getWorkspaceId(),
    };
  }, []);

  const restoreBackup = useCallback(async (file: File): Promise<boolean> => {
    const backup = parseWorkspaceBackup(await file.text());
    const changingWorkspace = backup.workspaceId !== getWorkspaceId();
    if (changingWorkspace) {
      await disablePushNotifications().catch(() => {
        // The browser subscription is removed in the client's cleanup path even if the old workspace is offline.
      });
    }
    setWorkspaceId(backup.workspaceId);
    window.location.reload();
    return true;
  }, []);

  const openAdd = useCallback((kind: "event" | "task" = "event", preset: CalendarAddPreset = null) => {
    setEditingItem(null);
    setCalendarAddPreset(preset);
    setInitialKind(kind);
    setSheetOpen(true);
    writeEditorRecoveryState({ type: "item", kind });
  }, []);

  function openEditEvent(id: string) {
    const event = store.data.events.find((item) => item.id === id);
    if (!event) return;
    setCalendarAddPreset(null);
    setEditingItem({ kind: "event", item: event });
    setInitialKind("event");
    setSheetOpen(true);
    writeEditorRecoveryState({ type: "item", kind: "event", editingId: id });
  }

  function openEditTask(id: string) {
    const task = store.data.tasks.find((item) => item.id === id);
    if (!task) return;
    setCalendarAddPreset(null);
    setEditingItem({ kind: "task", item: task });
    setInitialKind("task");
    setSheetOpen(true);
    writeEditorRecoveryState({ type: "item", kind: "task", editingId: id });
  }

  function closeItemSheet() {
    clearEditorRecoveryState();
    setSheetOpen(false);
    setEditingItem(null);
    setCalendarAddPreset(null);
  }

  function openCalendarAdd(date: Date, durationMinutes?: number) {
    selectFromWeek(date);
    openAdd("event", {
      start: date,
      end: durationMinutes ? new Date(date.getTime() + durationMinutes * 60_000) : undefined,
    });
  }

  function openNewRoutine() {
    setEditingRoutine(null);
    setRoutineSheetOpen(true);
    writeEditorRecoveryState({ type: "routine" });
  }

  function openEditRoutine(routine: Routine) {
    setEditingRoutine(routine);
    setRoutineSheetOpen(true);
    writeEditorRecoveryState({ type: "routine", editingId: routine.id });
  }

  function closeRoutineSheet() {
    clearEditorRecoveryState();
    setRoutineSheetOpen(false);
    setEditingRoutine(null);
  }

  function selectFromWeek(date: Date) {
    changeSelectedDate(date);
    changeWeekAnchor(date);
  }

  async function undoLastChange() {
    if (!lastChange) return;
    setUndoing(true);
    setChangeError(null);
    try {
      await store.undoChangeSet(lastChange.changeSetId);
      setLastChange(null);
    } catch (error) {
      setChangeError(error instanceof Error ? error.message : "LifeOS could not undo that change.");
    } finally {
      setUndoing(false);
    }
  }

  const applyTrackedMutation = useCallback(async (
    action: () => Promise<ApplyLifeChangeProposalResponse>,
    fallback: string,
  ): Promise<void> => {
    setChangeError(null);
    try {
      const result = await action();
      setLastChange(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : fallback;
      setChangeError(message);
      throw error;
    }
  }, []);

  const runTrackedMutation = useCallback((
    action: () => Promise<ApplyLifeChangeProposalResponse>,
    fallback: string,
  ) => {
    void applyTrackedMutation(action, fallback).catch(() => undefined);
  }, [applyTrackedMutation]);

  async function rescheduleWeekEvent(id: string, start: Date, end: Date): Promise<void> {
    const event = store.data.events.find((item) => item.id === id);
    if (!event) throw new Error("That event no longer exists. LifeOS refreshed your calendar.");
    await applyTrackedMutation(async () => {
      const proposal = await store.proposeEvent({
        title: event.title,
        start: start.toISOString(),
        end: end.toISOString(),
        category: event.category,
        schedulingType: event.schedulingType,
        recurrence: event.recurrence,
        notes: event.notes,
      }, event.id);
      if (proposal.status !== "ready_for_review") {
        throw new Error(proposal.clarifications[0]?.question ?? "LifeOS needs one more detail before moving that event.");
      }
      const applied = await store.applyLifeChangeProposal(proposal.id);
      const date = start.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
      const time = `${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}–${end.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
      return { ...applied, summary: `Updated ${event.title} · ${date} · ${time}.` };
    }, "LifeOS couldn’t update that calendar event.");
  }

  async function addUpcomingEvent(event: UtdEventCandidate): Promise<void> {
    await applyTrackedMutation(async () => {
      const proposal = await store.proposeEvent({
        title: event.title,
        start: event.start,
        end: event.end,
        category: "UT Dallas",
        schedulingType: "fixed",
        notes: [
          event.location ? `Location: ${event.location}` : "",
          event.description?.slice(0, 1_800) ?? "",
          `UTD event ID: ${event.externalId}`,
          `Official source: ${event.url}`,
        ].filter(Boolean).join("\n\n"),
      });
      if (proposal.status !== "ready_for_review") {
        throw new Error(proposal.clarifications[0]?.question ?? "LifeOS needs one more detail before adding that event.");
      }
      const applied = await store.applyLifeChangeProposal(proposal.id);
      return { ...applied, summary: `Added ${event.title} to Calendar.` };
    }, "LifeOS couldn’t add that event to Calendar.");
  }

  const createTodoTask = useCallback(async (input: Parameters<typeof proposeTaskStore>[0], completed = false, silent = false): Promise<void> => {
    const proposal = await proposeTaskStore(input, "capture", selectedDate, preferences);
    if (proposal.status !== "ready_for_review") {
      throw new Error(proposal.clarifications[0]?.question ?? "LifeOS needs one more detail before adding that task.");
    }
    const applied = await applyStoreProposal(proposal.id);
    if (!silent) setLastChange(applied);
    if (completed) {
      const snapshot = await refreshStore();
      const legacyMarker = input.notes?.split("\n").find((line) => line.startsWith("Legacy To Do ID: "));
      const created = snapshot?.tasks.find((task) => legacyMarker ? task.notes?.includes(legacyMarker) : task.title === input.title);
      if (created && !created.completed) await toggleTaskStore(created.id);
    }
  }, [applyStoreProposal, preferences, proposeTaskStore, refreshStore, selectedDate, toggleTaskStore]);

  const planSelectedDay = useCallback(async (): Promise<void> => { setPlanOpen(true); }, []);

  async function applyNotificationProposal() {
    if (!notificationProposal) return;
    setNotificationProposalBusy(true);
    setChangeError(null);
    try {
      const result = await store.applyLifeChangeProposal(notificationProposal.id);
      setLastChange(result);
      setNotificationProposal(null);
      setNotificationStatus(null);
    } catch (error) {
      await store.refresh();
      setNotificationProposal(null);
      setChangeError(error instanceof Error ? error.message : "LifeOS could not apply that notification proposal.");
    } finally {
      setNotificationProposalBusy(false);
    }
  }

  const editingEvent = editingItem?.kind === "event" ? editingItem.item : null;
  const editingTask = editingItem?.kind === "task" ? editingItem.item : null;

  return (
    <main className="app-shell" data-active-view={activeView}>
      <MobileInstallGate />
      <aside className="sidebar">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">L</span>
          <strong>LifeOS</strong>
        </div>
        <Navigation activeView={activeView} onChange={changeActiveView} />
        <button className="sidebar-add" type="button" onClick={() => openAdd()}>
          <Plus aria-hidden="true" size={18} /> New item
        </button>
        <p className="local-note" data-connection={store.connection}>
          <span />
          {store.loading
            ? "Opening saved workspace…"
            : store.connection === "online"
            ? "Your workspace is up to date"
            : store.connection === "cached"
              ? "Offline · showing your saved plan"
              : "Workspace unavailable"}
        </p>
      </aside>

      <section className="workspace">
        {lastChange && (
          <div className="change-receipt" role="status">
            <span>{lastChange.summary}</span>
            <button type="button" onClick={() => void undoLastChange()} disabled={undoing}>
              <RotateCcw aria-hidden="true" size={14} /> {undoing ? "Undoing…" : "Undo"}
            </button>
            <button type="button" className="change-receipt-close" onClick={() => setLastChange(null)} aria-label="Dismiss">
              <X aria-hidden="true" size={15} />
            </button>
          </div>
        )}
        {changeError && <div className="error-banner" role="alert">{changeError}</div>}
        {store.connection === "cached" && (
          <div className="connection-banner" role="status">
            <span>You’re offline. You can read your last saved plan; changes will resume when LifeOS reconnects.</span>
            <button type="button" onClick={() => void store.refresh()}><RefreshCw aria-hidden="true" size={14} /> Try again</button>
          </div>
        )}
        {notificationStatus && !notificationProposal && (
          <div className="change-receipt" role="status">
            <span>{notificationStatus}</span>
            <button type="button" className="change-receipt-close" onClick={() => setNotificationStatus(null)} aria-label="Dismiss notification result">
              <X aria-hidden="true" size={15} />
            </button>
          </div>
        )}
        {store.error && <div className="error-banner" role="alert">{store.error}</div>}
        {navigationReady && (activeView === "today" || visited.has("today")) && (<Activity mode={activeView === "today" ? "visible" : "hidden"}>
          <TodayView
            data={store.data}
            selectedDate={selectedDate}
            onSelectDate={changeSelectedDate}
            onAdd={() => openAdd("event", { start: selectedDate })}
            onAddTask={() => openAdd("task")}
            onAddRoutine={openNewRoutine}
            onToggleTask={(id) => runTrackedMutation(() => store.toggleTask(id), "LifeOS couldn’t update that task.")}
            onEditEvent={openEditEvent}
            onDeleteEvent={(id) => applyTrackedMutation(() => store.deleteEvent(id), "LifeOS couldn’t delete that event.").catch(() => undefined)}
            onEditTask={openEditTask}
            onDeleteTask={(id) => applyTrackedMutation(() => store.deleteTask(id), "LifeOS couldn’t delete that task.").catch(() => undefined)}
            onStartSession={(id) => runTrackedMutation(() => store.startWorkSession(id), "LifeOS couldn’t start that work session.")}
            onCompleteSession={(id) => runTrackedMutation(() => store.completeWorkSession(id), "LifeOS couldn’t complete that work session.")}
            onSkipSession={(id) => runTrackedMutation(() => store.skipWorkSession(id), "LifeOS couldn’t skip that work session.")}
            onProposeDeferSession={store.proposeDeferWorkSession}
            onProposeReplan={store.proposeReplan}
            onApplyProposal={store.applyLifeChangeProposal}
            onProposeCommand={store.proposeCommand}
            onProposalApplied={(result) => {
              setLastChange(result);
              setChangeError(null);
            }}
            preferences={preferences}
          />
        </Activity>)}
        {navigationReady && (activeView === "week" || visited.has("week")) && (<Activity mode={activeView === "week" ? "visible" : "hidden"}>
          <WeekView
            data={store.data}
            anchorDate={weekAnchor}
            selectedDate={selectedDate}
            onChangeAnchor={changeWeekAnchor}
            onSelectDate={selectFromWeek}
            onAddOnDate={openCalendarAdd}
            onAddTask={() => openAdd("task")}
            onOpenTasks={() => changeActiveView("todo")}
            onEditEvent={openEditEvent}
            onEditTask={openEditTask}
            onToggleTask={(id) => applyTrackedMutation(() => store.toggleTask(id), "LifeOS couldn’t update that task.")}
            onDeleteEvent={(id) => applyTrackedMutation(() => store.deleteEvent(id), "LifeOS couldn’t delete that event.").catch(() => undefined)}
            onRescheduleEvent={rescheduleWeekEvent}
            preferences={preferences}
          />
        </Activity>)}
        {navigationReady && (activeView === "upcoming" || visited.has("upcoming")) && (<Activity mode={activeView === "upcoming" ? "visible" : "hidden"}>
          <UpcomingView calendarEvents={store.data.events} onAddEvent={addUpcomingEvent} />
        </Activity>)}
        {navigationReady && (activeView === "todo" || visited.has("todo")) && (<Activity mode={activeView === "todo" ? "visible" : "hidden"}>
          <SimpleTodoView
            shared={sharedTodos}
            tasks={store.data.tasks}
            workSessions={store.data.workSessions}
            onCreateTask={createTodoTask}
            onToggleTask={(id) => runTrackedMutation(() => store.toggleTask(id), "LifeOS couldn’t update that task.")}
            onEditTask={openEditTask}
            onDeleteTask={(id) => applyTrackedMutation(() => store.deleteTask(id), "LifeOS couldn’t delete that task.")}
            onAddDetailed={() => openAdd("task")}
            onPlanDay={planSelectedDay}
          />
        </Activity>)}
        {navigationReady && (activeView === "roommates" || visited.has("roommates")) && (<Activity mode={activeView === "roommates" ? "visible" : "hidden"}>
          <div className="view unified-campus-view">
            <LifeOSFourPartShell embedded section="gym" />
          </div>
        </Activity>)}
        {navigationReady && (activeView === "utd" || visited.has("utd")) && (<Activity mode={activeView === "utd" ? "visible" : "hidden"}>
          <div className="view unified-campus-view">
            <LifeOSFourPartShell embedded section="utd" />
          </div>
        </Activity>)}
        {navigationReady && (activeView === "more" || visited.has("more")) && (<Activity mode={activeView === "more" ? "visible" : "hidden"}>
          <div className="view unified-more-view">
            <header className="unified-section-header"><span>LifeOS</span><h1>More</h1><p>Campus, events, and preferences.</p></header>
            <nav className="unified-more-list" aria-label="More sections">
              <button type="button" onClick={() => changeActiveView("utd")}><School aria-hidden="true" size={18} /><span><strong>UTD</strong><small>Campus hours, recreation, and dining</small></span><ChevronRight aria-hidden="true" size={16} /></button>
              <button type="button" onClick={() => changeActiveView("upcoming")}><CalendarClock aria-hidden="true" size={18} /><span><strong>Upcoming events</strong><small>Campus activities, clubs, and events</small></span><ChevronRight aria-hidden="true" size={16} /></button>
              <button type="button" onClick={() => changeActiveView("settings")}>
                <Settings aria-hidden="true" size={18} /><span><strong>Settings</strong><small>Routines, calendar, appearance, and backup</small></span><ChevronRight aria-hidden="true" size={16} />
              </button>
            </nav>
          </div>
        </Activity>)}
        {navigationReady && (activeView === "settings" || visited.has("settings")) && (<Activity mode={activeView === "settings" ? "visible" : "hidden"}>
          <SettingsView
            routines={store.data.routines}
            preferences={preferences}
            onChangePreferences={updatePreferences}
            onAddRoutine={openNewRoutine}
            onEditRoutine={openEditRoutine}
            onSetRoutineActive={(id, active) => runTrackedMutation(() => store.setRoutineActive(id, active), "LifeOS couldn’t update that routine.")}
            onDeleteRoutine={(id) => runTrackedMutation(() => store.deleteRoutine(id), "LifeOS couldn’t delete that routine.")}
            onDownloadBackup={downloadBackup}
            onInspectBackup={inspectBackup}
            onRestoreBackup={restoreBackup}
          />
        </Activity>)}
      </section>

      <div className="mobile-nav-wrap">
        <Navigation activeView={activeView} onChange={changeActiveView} />
      </div>

      {activeView !== "settings" && activeView !== "utd" && activeView !== "roommates" && activeView !== "more" && (
        <button className="mobile-quick-add" type="button" aria-label="Add a new item" onClick={() => openAdd(activeView === "todo" ? "task" : "event", activeView === "today" ? { start: selectedDate } : null)}>
          <Plus aria-hidden="true" size={23} strokeWidth={2} />
        </button>
      )}

      {planOpen && <PlanDaySheet date={selectedDate} preferences={preferences} tasks={store.data.tasks} propose={proposeReplanStore} apply={async (id) => { setLastChange(await applyStoreProposal(id)); }} onClose={() => setPlanOpen(false)} />}
      {sheetOpen && (
        <AddItemSheet
          open
          initialKind={initialKind}
          initialDate={calendarAddPreset?.start}
          initialEndDate={calendarAddPreset?.end}
          editingEvent={editingEvent}
          editingTask={editingTask}
          onClose={closeItemSheet}
          onProposeEvent={store.proposeEvent}
          onProposeTask={(input, requestedOutcome) =>
            store.proposeTask(input, requestedOutcome, selectedDate, preferences)}
          onProposeTaskUpdate={store.proposeTaskUpdate}
          onApplyProposal={store.applyLifeChangeProposal}
          onProposalApplied={(result) => {
            setLastChange(result);
            setChangeError(null);
          }}
          onDeleteEvent={editingEvent ? () => applyTrackedMutation(() => store.deleteEvent(editingEvent.id), "LifeOS couldn’t delete that event.") : undefined}
          onDeleteTask={editingTask ? () => applyTrackedMutation(() => store.deleteTask(editingTask.id), "LifeOS couldn’t delete that task.") : undefined}
        />
      )}

      {routineSheetOpen && (
        <RoutineSheet
          open
          routine={editingRoutine}
          onClose={closeRoutineSheet}
          onPropose={(input) => store.proposeRoutine(input, editingRoutine?.id)}
          onApplyProposal={store.applyLifeChangeProposal}
          onProposalApplied={(result) => {
            setLastChange(result);
            setChangeError(null);
          }}
        />
      )}

      {notificationProposal && (
        <NotificationActionReview
          proposal={notificationProposal}
          busy={notificationProposalBusy}
          onCancel={() => {
            setNotificationProposal(null);
            setNotificationStatus(null);
          }}
          onApply={() => void applyNotificationProposal()}
        />
      )}
    </main>
  );
}
