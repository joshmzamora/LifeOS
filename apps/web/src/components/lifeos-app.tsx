"use client";

/**
 * Owns shell/store/editor composition; preserve independent navigation and cached workspace readiness.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */
import type { ApplyLifeChangeProposalResponse } from "@lifeos/commands";
import type { Task } from "@lifeos/core";
import { RefreshCw } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { MobileInstallGate } from "@/components/ios-install-prompt";
import { LifeOSNavigationShell } from "@/components/lifeos-navigation-shell";
import { MobilePwaLaunchScreen } from "@/components/mobile-pwa-launch-screen";
import { LifeOSWorkspaceViews } from "@/components/lifeos-workspace-views";
import { MobileProfilesSurface } from "@/components/mobile-profiles-surface";
import type { AppView, UtdSection } from "@/components/navigation";
import { requestManualProposal } from "@/lib/commands/life-change-client";
import { planningWindowForDate } from "@/lib/planning/plan-preview-client";
import { planningRulesForPreferences } from "@/lib/preferences/preferences";
import { useAppNavigation } from "@/lib/hooks/use-app-navigation";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import { warmLifeOSView } from "@/lib/integrations/utd/client-view-cache";
import { useLifeOSEditors } from "@/lib/hooks/use-lifeos-editors";
import { useLifeOSCalendarSession } from "@/lib/hooks/use-lifeos-calendar-session";
import { useLifeOSPreferences } from "@/lib/preferences/use-lifeos-preferences";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { JOSH_TODO_GOOGLE_DOC_URL } from "@/components/google-docs-todo-view";

// Editors are only needed after an explicit action, not to display a saved plan.
const AddItemSheet = dynamic(() => import("@/components/add-item-sheet").then(module => module.AddItemSheet));
const TodoTaskActions = dynamic(() => import("@/components/todo-task-actions").then(module => module.TodoTaskActions));
const RoutineSheet = dynamic(() => import("@/components/routine-sheet").then(module => module.RoutineSheet));

export function LifeOSApp() {
  const { activeView, ready: navigationReady, navigate } = useAppNavigation();
  const [visited, setVisited] = useState<Set<AppView>>(() => new Set());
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
  const [todoUsesGoogleDoc, setTodoUsesGoogleDoc] = useState(false);
  useEffect(() => {
    // Resolve profile after hydration; never read browser storage during render.
    const frame = window.requestAnimationFrame(() => {
      try { setTodoUsesGoogleDoc(resolvePersonalProfile(window.localStorage)?.id === "josh"); }
      catch { setTodoUsesGoogleDoc(false); }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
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

  const changeActiveView = useCallback((view: AppView, utdSection?: UtdSection) => {
    window.dispatchEvent(new Event("lifeos:close-profiles"));
    // React batches these updates into one navigation render while retaining visited screens.
    setVisited((previous) => previous.has(activeView) && previous.has(view)
      ? previous : new Set([...previous, activeView, view]));
    navigate(view, utdSection);
    if (view === "upcoming" || (view === "utd" && (!utdSection || utdSection === "dining"))) {
      window.requestAnimationFrame(() => warmLifeOSView(view));
    }
  }, [activeView, navigate]);

  useEffect(() => {
    if (!navigationReady) return;
    // Browser history can bypass our click handler; retain the restored screen.
    const frame = window.requestAnimationFrame(() => {
      setVisited((previous) => previous.has(activeView) ? previous : new Set([...previous, activeView]));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeView, navigationReady]);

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
    <div className="app-shell" data-active-view={activeView}>
      <MobilePwaLaunchScreen ready={navigationReady && !store.loading} />
      <MobileInstallGate />
      <MobileProfilesSurface />
      <LifeOSNavigationShell
        activeView={activeView}
        navigationReady={navigationReady}
        onChange={view => changeActiveView(view)}
        onUtdShortcut={section => changeActiveView("utd", section)}
        onAdd={() => {
          if (activeView === "todo") {
            if (todoUsesGoogleDoc) window.open(JOSH_TODO_GOOGLE_DOC_URL, "_blank", "noopener,noreferrer");
            else window.dispatchEvent(new Event("lifeos:focus-todo-composer"));
          } else openAdd("event");
        }}
        todoUsesGoogleDoc={todoUsesGoogleDoc}
        onCalendarAdd={() => openCalendarAdd(selectedDate)}
        loading={store.loading}
        connection={store.connection}
      />


      <main className="workspace" aria-label="LifeOS workspace">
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
          todoUsesGoogleDoc={todoUsesGoogleDoc}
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
      </main>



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

    </div>
  );
}
