"use client";

/**
 * Owns shell/store/editor composition; preserve independent navigation and cached workspace readiness.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */
import type { ApplyLifeChangeProposalResponse } from "@lifeos/commands";
import type { Task } from "@lifeos/core";
import { RefreshCw, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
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
import { schedulePrimaryViewPreloads } from "@/lib/navigation/view-preload";
import { useLifeOSEditors } from "@/lib/hooks/use-lifeos-editors";
import { useLifeOSCalendarSession } from "@/lib/hooks/use-lifeos-calendar-session";
import { useLifeOSPreferences } from "@/lib/preferences/use-lifeos-preferences";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { browserActiveProfileId, isBasicProfile, resolveRestrictedView } from "@/lib/personalization/profile-access";

function subscribeActiveProfile(onStoreChange: () => void): () => void {
  window.addEventListener("storage", onStoreChange);
  return () => window.removeEventListener("storage", onStoreChange);
}

function utdSectionFromHash(): UtdSection | undefined {
  const hash = window.location.hash.slice(1);
  return hash === "gym" || hash === "hours" || hash === "dining" ? hash : undefined;
}

// Editors are only needed after an explicit action, not to display a saved plan.
const AddItemSheet = dynamic(() => import("@/components/add-item-sheet").then(module => module.AddItemSheet));
const TodoTaskActions = dynamic(() => import("@/components/todo-task-actions").then(module => module.TodoTaskActions));
const RoutineSheet = dynamic(() => import("@/components/routine-sheet").then(module => module.RoutineSheet));
// The default Upcoming screen does not need the Week calendar DOM enhancements.
const MobileCalendarNextUp = dynamic(() => import("@/components/mobile-calendar-next-up").then(module => module.MobileCalendarNextUp));
const MobileCalendarGestures = dynamic(() => import("@/components/mobile-calendar-gestures").then(module => module.MobileCalendarGestures));

export function LifeOSApp() {
  const profileId = useSyncExternalStore(subscribeActiveProfile, browserActiveProfileId, () => "josh");
  const basic = isBasicProfile(profileId);
  const { activeView, ready: navigationReady, navigate } = useAppNavigation();
  const [visited, setVisited] = useState<Set<AppView>>(() => new Set());
  const activeViewRef = useRef(activeView);
  useLayoutEffect(() => { activeViewRef.current = activeView; }, [activeView]);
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
  const store = useLifeOSStore({ refreshVisibleCalendar: true });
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
  const proposeEventStore = store.proposeEvent;
  const applyStoreProposal = store.applyLifeChangeProposal;
  const calendarEvents = store.data.events;

  const changeActiveView = useCallback((requestedView: AppView, requestedSection?: UtdSection) => {
    const route = resolveRestrictedView(profileId, requestedView, requestedSection);
    const view = route.view;
    const utdSection = route.utdSection;
    setChangeError(null);
    window.dispatchEvent(new Event("lifeos:close-profiles"));
    // Keep navigation callbacks stable so previously mounted, memoized workspaces
    // are not recomputed on every tab switch. Preserve the view being left.
    const previousView = activeViewRef.current;
    activeViewRef.current = view;
    setVisited((previous) => previous.has(previousView) && previous.has(view)
      ? previous : new Set([...previous, previousView, view]));
    navigate(view, utdSection);
    // Upcoming already owns its own cache/load lifecycle. Only warm UTD's
    // independent menu source when opening Dining, after navigation paint.
    if (view === "utd" && (!utdSection || utdSection === "dining")) {
      window.requestAnimationFrame(() => warmLifeOSView("utd"));
    }
  }, [navigate, profileId]);

  // Deep links and saved sessions can restore a view basic profiles may not
  // open (Week/To Do/More/Settings/Hours). Redirect once navigation is ready.
  useEffect(() => {
    if (!navigationReady || !basic) return;
    const requestedSection = utdSectionFromHash();
    const route = resolveRestrictedView(profileId, activeView, requestedSection);
    const currentSection = requestedSection ?? "dining";
    if (route.view !== activeView || (route.view === "utd" && route.utdSection !== currentSection)) {
      const frame = window.requestAnimationFrame(() => changeActiveView(route.view, route.utdSection));
      return () => window.cancelAnimationFrame(frame);
    }
  }, [activeView, basic, changeActiveView, navigationReady, profileId]);

  useEffect(() => {
    if (!navigationReady) return;
    return schedulePrimaryViewPreloads();
  }, [navigationReady]);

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

  const rescheduleWeekEvent = useCallback(async (id: string, start: Date, end: Date): Promise<void> => {
    const event = calendarEvents.find((item) => item.id === id);
    if (!event) throw new Error("That event no longer exists. LifeOS refreshed your calendar.");
    await applyTrackedMutation(async () => {
      const proposal = await proposeEventStore({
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
      const applied = await applyStoreProposal(proposal.id);
      const date = start.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
      const time = `${start.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}–${end.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
      return { ...applied, summary: `Updated ${event.title} · ${date} · ${time}.` };
    }, "LifeOS couldn’t update that calendar event.");
  }, [calendarEvents, proposeEventStore, applyStoreProposal, applyTrackedMutation]);

  const addUpcomingEvent = useCallback(async (event: UtdEventCandidate): Promise<void> => {
    await applyTrackedMutation(async () => {
      const proposal = await proposeEventStore({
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
      const applied = await applyStoreProposal(proposal.id);
      return { ...applied, summary: `Added ${event.title} to Calendar.` };
    }, "LifeOS couldn’t add that event to Calendar.");
  }, [applyTrackedMutation, proposeEventStore, applyStoreProposal]);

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

  const addDetailedTask = useCallback(() => openAdd("task"), [openAdd]);
  const editDetailedTask = useCallback((id: string) => { setDeletedDetailTask(null); setDetailTaskId(id); }, []);

  const detailTask = sharedTodos.tasks.find(task => task.id === detailTaskId) ?? deletedDetailTask;

  return (
    <div className="app-shell" data-active-view={activeView}>
      <MobilePwaLaunchScreen ready={navigationReady} />
      <MobileInstallGate />
      <MobileProfilesSurface />
      <LifeOSNavigationShell
        activeView={activeView}
        navigationReady={navigationReady}
        onChange={view => changeActiveView(view === "week" ? "upcoming" : view)}
        onUtdShortcut={section => changeActiveView("utd", section)}
        basic={basic}
        profileInitial={basic ? profileId.charAt(0).toUpperCase() : null}
        onAdd={() => {
          if (activeView === "todo") window.dispatchEvent(new Event("lifeos:focus-todo-composer"));
          else if (activeView === "week" || activeView === "upcoming") openCalendarAdd(selectedDate);
          else openAdd("event");
        }}
        onCalendarAdd={() => openCalendarAdd(selectedDate)}
        loading={store.loading}
        connection={store.connection}
      />


      <main id="lifeos-main-content" tabIndex={-1} className="workspace" aria-label="LifeOS workspace">
        {changeError && <div className="error-banner lifeos-workspace-banner" role="alert">
          <span>{changeError}</span>
          <button type="button" aria-label="Dismiss error" onClick={() => setChangeError(null)}><X size={16} aria-hidden="true" /></button>
        </div>}
        {store.connection === "cached" && (
          <div className="connection-banner" role="status">
            <span>You’re offline. You can read your last saved plan; changes will resume when LifeOS reconnects.</span>
            <button type="button" onClick={() => void store.refresh()}><RefreshCw aria-hidden="true" size={14} /> Try again</button>
          </div>
        )}
        {store.error && <div className="error-banner lifeos-workspace-banner" role="alert">
          <span>{store.error}</span>
          <button type="button" onClick={() => void store.refresh()}><RefreshCw size={15} aria-hidden="true" /> Retry</button>
        </div>}
        <LifeOSWorkspaceViews
          basic={basic}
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
          onAddTask={addDetailedTask}
          onCreateClassTask={createClassTask}
          onAddUpcomingEvent={addUpcomingEvent}
          onChangeView={changeActiveView}
          onOpenUtd={section => changeActiveView("utd", section)}
          onEditEvent={openEditEvent}
          onEditTask={editDetailedTask}
          onApplyTrackedMutation={applyTrackedMutation}
          onRescheduleEvent={rescheduleWeekEvent}
          onChangePreferences={updatePreferences}
          onAddRoutine={openNewRoutine}
          onEditRoutine={openEditRoutine}
          onRunTrackedMutation={runTrackedMutation}
        />
      </main>



      {navigationReady && !basic && activeView === "week" && <MobileCalendarNextUp />}
      {navigationReady && !basic && (activeView === "week" || activeView === "roommates") && <MobileCalendarGestures />}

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
