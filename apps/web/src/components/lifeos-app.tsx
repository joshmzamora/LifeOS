"use client";
import { profileLocalStorage, profileSessionStorage, profileStorageEventKey } from "@/lib/storage/profile-storage";

import type { ApplyLifeChangeProposalResponse } from "@lifeos/commands";
import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { AddItemSheet } from "@/components/add-item-sheet";
import { MobileInstallGate } from "@/components/ios-install-prompt";
import { LifeOSNavigationShell } from "@/components/lifeos-navigation-shell";
import { LifeOSWorkspaceViews } from "@/components/lifeos-workspace-views";
import { MobileProfilesSurface } from "@/components/mobile-profiles-surface";
import type { AppView } from "@/components/navigation";
import { NotificationActionReview } from "@/components/notification-action-review";
import { RoutineSheet } from "@/components/routine-sheet";
import { PERSONAL_STATE_APPLIED_EVENT } from "@/components/workspace-personal-state-sync";
import { useAppNavigation } from "@/lib/hooks/use-app-navigation";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import { warmLifeOSView } from "@/lib/integrations/utd/client-view-cache";
import { useLifeOSEditors } from "@/lib/hooks/use-lifeos-editors";
import {
  DEFAULT_PREFERENCES,
  PREFERENCES_STORAGE_KEY,
  loadPreferences,
  normalizePreferences,
  savePreferences,
  type LifeOSPreferences,
} from "@/lib/preferences/preferences";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { useNotificationActionHandoff } from "@/lib/notifications/use-notification-action-handoff";

const ACTIVE_VIEW_STORAGE_KEY = "lifeos.active-view.v1";
const SELECTED_DATE_STORAGE_KEY = "lifeos.selected-date.v1";
const WEEK_ANCHOR_STORAGE_KEY = "lifeos.week-anchor.v1";

function saveStandaloneSessionValue(key: string, value: string): void {
  try {
    profileSessionStorage().setItem(key, value);
  } catch {
    // Restored navigation state is a convenience; the app remains usable without session storage.
  }
}

export function LifeOSApp() {
  const { activeView, ready: navigationReady, navigate } = useAppNavigation();
  const [visited, setVisited] = useState<Set<AppView>>(new Set());
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [weekAnchor, setWeekAnchor] = useState<Date>(() => new Date());
  const [preferences, setPreferences] = useState<LifeOSPreferences>(DEFAULT_PREFERENCES);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [changeError, setChangeError] = useState<string | null>(null);
  const store = useLifeOSStore();
  const sharedTodos = useSharedTodos(store.data.tasks);
  const editors = useLifeOSEditors({
    loading: store.loading,
    events: store.data.events,
    tasks: store.data.tasks,
    routines: store.data.routines,
  });
  const {
    sheetOpen,
    initialKind,
    editingEvent,
    editingTask,
    calendarAddPreset,
    routineSheetOpen,
    editingRoutine,
    openAdd,
    openEditEvent,
    openEditTask,
    closeItemSheet,
    openNewRoutine,
    openEditRoutine,
    closeRoutineSheet,
  } = editors;
  const refreshStore = store.refresh;
  const applyStoreProposal = store.applyLifeChangeProposal;
  const proposeTaskStore = store.proposeTask;

  const changeActiveView = useCallback((view: AppView) => {
    window.dispatchEvent(new Event("lifeos:close-profiles"));
    if (view === "upcoming" || view === "utd" || view === "roommates") warmLifeOSView(view === "roommates" ? "gym" : view);
    navigate(view);
    saveStandaloneSessionValue(ACTIVE_VIEW_STORAGE_KEY, view);
  }, [navigate]);

  if (navigationReady && !visited.has(activeView)) setVisited(new Set([...visited, activeView]));

  useLayoutEffect(() => {
    try {
      const date = profileSessionStorage().getItem(SELECTED_DATE_STORAGE_KEY);
      const anchor = profileSessionStorage().getItem(WEEK_ANCHOR_STORAGE_KEY);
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
    const onRemotePreferences = (event: Event) => {
      const detail = (event as CustomEvent<{ namespace: string; payload: unknown }>).detail;
      if (detail?.namespace === "preferences") setPreferences(normalizePreferences(detail.payload));
    };
    const onStorage = (event: StorageEvent) => {
      if (profileStorageEventKey(event.key) === PREFERENCES_STORAGE_KEY) {
        setPreferences(loadPreferences(profileLocalStorage()));
      }
    };
    window.addEventListener(PERSONAL_STATE_APPLIED_EVENT, onRemotePreferences);
    window.addEventListener("storage", onStorage);
    const frame = window.requestAnimationFrame(() => {
      setPreferences(loadPreferences(profileLocalStorage()));
      setPreferencesReady(true);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener(PERSONAL_STATE_APPLIED_EVENT, onRemotePreferences);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const notificationActions = useNotificationActionHandoff({
    ready: preferencesReady,
    preferences,
    refreshStore,
    proposeStoreCommand: store.proposeCommand,
    applyStoreProposal,
    onSessionDate: (date) => {
      changeSelectedDate(date);
      changeWeekAnchor(date);
    },
    onOpenWeek: () => changeActiveView("week"),
    onError: setChangeError,
  });
  const {
    notificationProposal,
    notificationProposalBusy,
    cancelNotificationProposal,
    applyNotificationProposal,
  } = notificationActions;

  const updatePreferences = useCallback((patch: Partial<LifeOSPreferences>) => {
    setPreferences((current) => {
      const next = normalizePreferences({ ...current, ...patch });
      savePreferences(profileLocalStorage(), next);
      return next;
    });
  }, []);

  function selectFromWeek(date: Date) {
    changeSelectedDate(date);
    changeWeekAnchor(date);
  }

  const openCalendarAdd = useCallback((date: Date, durationMinutes?: number) => {
    changeSelectedDate(date);
    openAdd("event", {
      start: date,
      end: durationMinutes === undefined
        ? undefined
        : new Date(date.getTime() + durationMinutes * 60_000),
    });
  }, [changeSelectedDate, openAdd]);

  const applyTrackedMutation = useCallback(async (
    action: () => Promise<ApplyLifeChangeProposalResponse>,
    fallback: string,
  ): Promise<void> => {
    setChangeError(null);
    try {
      await action();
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

  const createClassTask = useCallback(async (classTitle: string, taskTitle: string, dueDate?: string): Promise<void> => {
    const proposal = await proposeTaskStore({
      title: taskTitle,
      due: dueDate ? new Date(`${dueDate}T23:59:59.999`).toISOString() : undefined,
      priority: "normal",
      schedulingType: "flexible",
      notes: `Class: ${classTitle}`,
    }, "capture", selectedDate, preferences);
    if (proposal.status !== "ready_for_review") {
      throw new Error(proposal.clarifications[0]?.question ?? "LifeOS needs one more detail before adding that class task.");
    }
    await applyStoreProposal(proposal.id);
    setChangeError(null);
  }, [applyStoreProposal, preferences, proposeTaskStore, selectedDate]);

  return (
    <main className="app-shell" data-active-view={activeView}>
      <MobileInstallGate />
      <MobileProfilesSurface />
      <LifeOSNavigationShell
        activeView={activeView}
        onChange={changeActiveView}
        onAdd={() => openAdd()}
        loading={store.loading}
        connection={store.connection}
      />


      <section className="workspace">
        {changeError && <div className="error-banner" role="alert">{changeError}</div>}
        {store.connection === "cached" && (
          <div className="connection-banner" role="status">
            <span>You’re offline. You can read your last saved plan; changes will resume when LifeOS reconnects.</span>
            <button type="button" onClick={() => void store.refresh()}><RefreshCw aria-hidden="true" size={14} /> Try again</button>
          </div>
        )}
        {store.error && <div className="error-banner" role="alert">{store.error}</div>}
        <LifeOSWorkspaceViews
          activeView={activeView}
          visited={visited}
          navigationReady={navigationReady}
          store={store}
          sharedTodos={sharedTodos}
          weekAnchor={weekAnchor}
          selectedDate={selectedDate}
          preferences={preferences}
          onChangeWeekAnchor={changeWeekAnchor}
          onSelectFromWeek={selectFromWeek}
          onAddOnDate={openCalendarAdd}
          onAddTask={() => openAdd("task")}
          onCreateClassTask={createClassTask}
          onAddUpcomingEvent={addUpcomingEvent}
          onChangeView={changeActiveView}
          onEditEvent={openEditEvent}
          onEditTask={openEditTask}
          onApplyTrackedMutation={applyTrackedMutation}
          onRescheduleEvent={rescheduleWeekEvent}
          onChangePreferences={updatePreferences}
          onAddRoutine={openNewRoutine}
          onEditRoutine={openEditRoutine}
          onRunTrackedMutation={runTrackedMutation}
        />
      </section>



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
          onProposalApplied={() => {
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
          onProposalApplied={() => {
            setChangeError(null);
          }}
        />
      )}

      {notificationProposal && (
        <NotificationActionReview
          proposal={notificationProposal}
          busy={notificationProposalBusy}
          onCancel={cancelNotificationProposal}
          onApply={() => void applyNotificationProposal()}
        />
      )}
    </main>
  );
}
