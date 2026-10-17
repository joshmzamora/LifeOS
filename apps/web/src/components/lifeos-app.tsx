"use client";

/**
 * Owns shell/store/editor composition; preserve independent navigation and cached workspace readiness.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */
import { profileSessionStorage } from "@/lib/storage/profile-storage";

import type { ApplyLifeChangeProposalResponse } from "@lifeos/commands";
import type { Task } from "@lifeos/core";
import { RefreshCw } from "lucide-react";
import { startTransition, useCallback, useEffect, useState } from "react";
import { AddItemSheet } from "@/components/add-item-sheet";
import { MobileInstallGate } from "@/components/ios-install-prompt";
import { LifeOSNavigationShell } from "@/components/lifeos-navigation-shell";
import { MobilePwaLaunchScreen } from "@/components/mobile-pwa-launch-screen";
import { LifeOSWorkspaceViews } from "@/components/lifeos-workspace-views";
import { MobileProfilesSurface } from "@/components/mobile-profiles-surface";
import type { AppView } from "@/components/navigation";
import { TodoTaskActions } from "@/components/todo-task-actions";
import { requestManualProposal } from "@/lib/commands/life-change-client";
import { planningWindowForDate } from "@/lib/planning/plan-preview-client";
import { planningRulesForPreferences } from "@/lib/preferences/preferences";
import { RoutineSheet } from "@/components/routine-sheet";
import { useAppNavigation } from "@/lib/hooks/use-app-navigation";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import { warmLifeOSView } from "@/lib/integrations/utd/client-view-cache";
import { useLifeOSEditors } from "@/lib/hooks/use-lifeos-editors";
import { useLifeOSCalendarSession } from "@/lib/hooks/use-lifeos-calendar-session";
import { useLifeOSPreferences } from "@/lib/preferences/use-lifeos-preferences";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";

const ACTIVE_VIEW_STORAGE_KEY = "lifeos.active-view.v1";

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
  const {
    selectedDate,
    weekAnchor,
    changeSelectedDate,
    changeWeekAnchor,
    selectFromWeek,
  } = useLifeOSCalendarSession();
  const { preferences, updatePreferences } = useLifeOSPreferences();
  const [changeError, setChangeError] = useState<string | null>(null);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [deletedDetailTask, setDeletedDetailTask] = useState<Task | null>(null);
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
    closeItemSheet,
    openNewRoutine,
    openEditRoutine,
    closeRoutineSheet,
  } = editors;
  const proposeTaskStore = store.proposeTask;
  const applyStoreProposal = store.applyLifeChangeProposal;

  const changeActiveView = useCallback((view: AppView) => {
    window.dispatchEvent(new Event("lifeos:close-profiles"));
    // Keep the outgoing screen alive without a render-phase state update.
    setVisited((previous) => previous.has(activeView) ? previous : new Set([...previous, activeView]));
    navigate(view);
    if (view === "upcoming" || view === "utd") {
      window.requestAnimationFrame(() => warmLifeOSView(view));
    }
    saveStandaloneSessionValue(ACTIVE_VIEW_STORAGE_KEY, view);
  }, [activeView, navigate]);

  useEffect(() => {
    if (!navigationReady) return;
    const frame = window.requestAnimationFrame(() => {
      setVisited((previous) => previous.has(activeView) ? previous : new Set([...previous, activeView]));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeView, navigationReady]);

  useEffect(() => {
    if (!navigationReady) return;
    // Prepare retained screens incrementally while the browser is idle. Switching to
    // any warmed screen only changes React Activity visibility; no first-visit mount.
    const views: AppView[] = ["todo", "utd", "roommates", "more", "settings", "upcoming"];
    let canceled = false;
    let timer: number | undefined;
    let idle: number | undefined;
    const warm = (index: number) => {
      if (canceled || index === views.length) return;
      const perform = () => {
        if (canceled) return;
        const view = views[index];
        startTransition(() => setVisited((previous) => previous.has(view) ? previous : new Set([...previous, view])));
        timer = window.setTimeout(() => warm(index + 1), 320);
      };
      if (window.requestIdleCallback) idle = window.requestIdleCallback(perform, { timeout: 2_000 });
      else timer = window.setTimeout(perform, 220);
    };
    timer = window.setTimeout(() => warm(0), 450);
    return () => {
      canceled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      if (idle !== undefined) window.cancelIdleCallback?.(idle);
    };
  }, [navigationReady]);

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

  const detailTask = sharedTodos.tasks.find(task => task.id === detailTaskId) ?? deletedDetailTask;

  return (
    <main className="app-shell" data-active-view={activeView}>
      <MobilePwaLaunchScreen ready={navigationReady && !store.loading} />
      <MobileInstallGate />
      <MobileProfilesSurface />
      <LifeOSNavigationShell
        activeView={activeView}
        navigationReady={navigationReady}
        onChange={changeActiveView}
        onAdd={() => openAdd()}
        onCalendarAdd={() => openCalendarAdd(selectedDate)}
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
          onEditTask={id => { setDeletedDetailTask(null); setDetailTaskId(id); }}
          onApplyTrackedMutation={applyTrackedMutation}
          onRescheduleEvent={rescheduleWeekEvent}
          onChangePreferences={updatePreferences}
          onAddRoutine={openNewRoutine}
          onEditRoutine={openEditRoutine}
          onRunTrackedMutation={runTrackedMutation}
        />
      </section>



      {detailTaskId && detailTask && <TodoTaskActions key={detailTaskId} task={detailTask} tasks={sharedTodos.tasks} sessions={store.data.workSessions} timeFormat={preferences.timeFormat}
          onSave={patch => sharedTodos.mutate(deletedDetailTask ? "restore" : "update", detailTask.id, patch).then(() => { setDeletedDetailTask(null); })}
          onToggle={() => sharedTodos.mutate("update", detailTask.id, { completed: !detailTask.completed })}
          onDelete={async () => {
            // Keep the sheet mounted when the offline queue removes the row immediately.
            setDeletedDetailTask(detailTask);
            try { await sharedTodos.mutate("delete", detailTask.id, {}); }
            catch (error) { setDeletedDetailTask(null); throw error; }
          }}
          onPreview={async date => { await sharedTodos.flush(); return requestManualProposal({ kind: "schedule_task", taskId: detailTask.id, window: planningWindowForDate(date), rules: planningRulesForPreferences(preferences) }, "Reserve time for “" + detailTask.title + "”."); }}
          onApply={async id => { const result = await store.applyLifeChangeProposal(id); await sharedTodos.retry(); return result; }}
          onOpenCalendar={date => { changeSelectedDate(date); changeWeekAnchor(date); changeActiveView("week"); }}
          onClose={() => { setDetailTaskId(null); setDeletedDetailTask(null); }} />}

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

    </main>
  );
}
