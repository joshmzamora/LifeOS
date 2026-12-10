"use client";

/**
 * Owns React Activity retained screens and lazy imports; default Upcoming stays eager, other screens load on demand.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */

import type { ApplyLifeChangeProposalResponse } from "@lifeos/commands";
import dynamic from "next/dynamic";
import { Activity, memo, useCallback, useMemo, useRef, useState } from "react";
import { LifeOSMoreView as LifeOSMoreViewComponent } from "@/components/lifeos-more-view";
import { CalendarKindSwitcher } from "@/components/calendar-kind-switcher";
import { UpcomingView as UpcomingViewComponent } from "@/components/upcoming-view";
import type { AppView, UtdSection } from "@/components/navigation";
import type { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import type { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";

// Heavy screens retain state across navigation, but cannot recompute their
// data models on every unrelated tab tap.
const WeekView = memo(dynamic(() => import("@/components/week-view").then((module) => module.WeekView)));
const TodoWorkspace = memo(
  dynamic(() => import("@/components/todo-workspace").then((module) => module.TodoWorkspace)),
  (previous, next) => (
    previous.shared.tasks === next.shared.tasks
    && previous.shared.status === next.shared.status
    && previous.shared.mutate === next.shared.mutate
    && previous.shared.retry === next.shared.retry
    && previous.shared.flush === next.shared.flush
    && previous.workSessions === next.workSessions
    && previous.onAddDetailed === next.onAddDetailed
    && previous.onOpenTask === next.onOpenTask
    && previous.trackOpenRequest === next.trackOpenRequest
    && previous.onTrackRequestHandled === next.onTrackRequestHandled
  ),
);
const RoommatesView = memo(dynamic(() => import("@/components/roommates-view").then((module) => module.RoommatesView)));
const UtdHub = memo(dynamic(() => import("@/components/utd-hub").then((module) => module.UtdHub)));
const SettingsView = dynamic(() => import("@/components/settings-view").then((module) => module.SettingsView));
const UpcomingView = memo(UpcomingViewComponent);
const LifeOSMoreView = memo(LifeOSMoreViewComponent);

interface LifeOSWorkspaceViewsProps {
  basic?: boolean;
  activeView: AppView;
  visited: Set<AppView>;
  navigationReady: boolean;
  store: ReturnType<typeof useLifeOSStore>;
  sharedTodos: ReturnType<typeof useSharedTodos>;
  weekAnchor: Date;
  selectedDate: Date;
  preferences: LifeOSPreferences;
  onChangeWeekAnchor(date: Date): void;
  onSelectFromWeek(date: Date): void;
  onAddOnDate(date: Date, durationMinutes?: number): void;
  onAddTask(): void;
  onCreateClassTask(classTitle: string, taskTitle: string, dueDate?: string): Promise<void>;
  onAddUpcomingEvent(event: UtdEventCandidate): Promise<void>;
  onChangeView(view: AppView): void;
  onOpenUtd(section: UtdSection): void;
  onEditEvent(id: string): void;
  onEditTask(id: string): void;
  onApplyTrackedMutation(
    action: () => Promise<ApplyLifeChangeProposalResponse>,
    fallback: string,
  ): Promise<void>;
  onRescheduleEvent(id: string, start: Date, end: Date): Promise<void>;
  onChangePreferences(patch: Partial<LifeOSPreferences>): void;
  onAddRoutine(): void;
  onEditRoutine(routine: ReturnType<typeof useLifeOSStore>["data"]["routines"][number]): void;
  onRunTrackedMutation(
    action: () => Promise<ApplyLifeChangeProposalResponse>,
    fallback: string,
  ): void;
}

export function LifeOSWorkspaceViews({
  basic = false,
  activeView,
  visited,
  navigationReady,
  store,
  sharedTodos,
  weekAnchor,
  selectedDate,
  preferences,
  onChangeWeekAnchor,
  onSelectFromWeek,
  onAddOnDate,
  onAddTask,
  onCreateClassTask,
  onAddUpcomingEvent,
  onChangeView,
  onOpenUtd,
  onEditEvent,
  onEditTask,
  onApplyTrackedMutation,
  onRescheduleEvent,
  onChangePreferences,
  onAddRoutine,
  onEditRoutine,
  onRunTrackedMutation,
}: LifeOSWorkspaceViewsProps) {
  // An inline spread produces new data on every tab tap, forcing the costly
  // personal calendar derivations to run even when no event or task changed.
  const weekData = useMemo(
    () => ({ ...store.data, tasks: sharedTodos.tasks }),
    [store.data, sharedTodos.tasks],
  );
  const onOpenTasks = useCallback(() => onChangeView("todo"), [onChangeView]);
  const sharedTasks = sharedTodos.tasks;
  const mutateSharedTask = sharedTodos.mutate;
  const deleteStoredEvent = store.deleteEvent;
  const onToggleWeekTask = useCallback(async (id: string) => {
    const task = sharedTasks.find((item) => item.id === id);
    if (task) await mutateSharedTask("update", id, { completed: !task.completed });
  }, [sharedTasks, mutateSharedTask]);
  const onDeleteWeekEvent = useCallback(
    (id: string) => onApplyTrackedMutation(() => deleteStoredEvent(id), "LifeOS couldn’t delete that event.").then(() => undefined, () => undefined),
    [onApplyTrackedMutation, deleteStoredEvent],
  );
  const onOpenSettings = useCallback(() => onChangeView("settings"), [onChangeView]);
  const onOpenRoommates = useCallback(() => onChangeView("roommates"), [onChangeView]);
  const [trackOpenRequest, setTrackOpenRequest] = useState(0);
  const [previousView, setPreviousView] = useState(activeView);
  if (previousView !== activeView) {
    // Adjust the pending intent during the route transition, before any lazy
    // To Do child can consume a request abandoned on a different screen.
    setPreviousView(activeView);
    if (activeView !== "todo" && trackOpenRequest !== 0) setTrackOpenRequest(0);
  }
  const trackRequestSequence = useRef(0);
  const onTrackRequestHandled = useCallback((request: number) => {
    setTrackOpenRequest((current) => current === request ? 0 : current);
  }, []);
  const onOpenTrack = useCallback(() => {
    // Keep intent in React state until the lazily loaded To Do screen mounts.
    // One animation frame is not enough on a slow connection or first visit.
    setTrackOpenRequest(++trackRequestSequence.current);
    onChangeView("todo");
  }, [onChangeView]);

  return (
    <>
      {navigationReady && !basic && (activeView === "week" || activeView === "upcoming") && (
        <CalendarKindSwitcher activeView={activeView} onChangeView={onChangeView} />
      )}
      {navigationReady && !basic && (activeView === "week" || visited.has("week")) && (
        <Activity mode={activeView === "week" ? "visible" : "hidden"}>
          <WeekView
            data={weekData}
            anchorDate={weekAnchor}
            selectedDate={selectedDate}
            onChangeAnchor={onChangeWeekAnchor}
            onSelectDate={onSelectFromWeek}
            onAddOnDate={onAddOnDate}
            onAddTask={onAddTask}
            onCreateClassTask={onCreateClassTask}
            onAddUpcomingEvent={onAddUpcomingEvent}
            onOpenTasks={onOpenTasks}
            onEditEvent={onEditEvent}
            onEditTask={onEditTask}
            onToggleTask={onToggleWeekTask}
            onDeleteEvent={onDeleteWeekEvent}
            onRescheduleEvent={onRescheduleEvent}
            preferences={preferences}
          />
        </Activity>
      )}

      {navigationReady && (activeView === "upcoming" || visited.has("upcoming")) && (
        <Activity mode={activeView === "upcoming" ? "visible" : "hidden"}>
          <UpcomingView
            anchorDate={weekAnchor}
            weekStartsOn={preferences.weekStartsOn}
            onChangeAnchor={onSelectFromWeek}
            calendarEvents={store.data.events}
            workSessions={store.data.workSessions}
            tasks={store.data.tasks}
            discoveryOnly={basic}
            onAddEvent={basic ? undefined : onAddUpcomingEvent}
          />
        </Activity>
      )}

      {navigationReady && !basic && (activeView === "todo" || visited.has("todo")) && (
        <Activity mode={activeView === "todo" ? "visible" : "hidden"}>
          <TodoWorkspace shared={sharedTodos} workSessions={store.data.workSessions} onAddDetailed={onAddTask} onOpenTask={onEditTask} trackOpenRequest={trackOpenRequest} onTrackRequestHandled={onTrackRequestHandled} />
        </Activity>
      )}

      {navigationReady && (activeView === "roommates" || visited.has("roommates")) && (
        <Activity mode={activeView === "roommates" ? "visible" : "hidden"}>
          <div className="view unified-campus-view"><RoommatesView basic={basic} onBack={basic ? undefined : () => onChangeView("more")} /></div>
        </Activity>
      )}

      {navigationReady && (activeView === "utd" || visited.has("utd")) && (
        <Activity mode={activeView === "utd" ? "visible" : "hidden"}>
          <div className="view unified-campus-view"><UtdHub basic={basic} /></div>
        </Activity>
      )}

      {navigationReady && !basic && (activeView === "more" || visited.has("more")) && (
        <Activity mode={activeView === "more" ? "visible" : "hidden"}>
          <LifeOSMoreView
            onSettings={onOpenSettings}
            onRoommates={onOpenRoommates}
            onTrack={onOpenTrack}
            onOpenUtd={onOpenUtd}
          />
        </Activity>
      )}

      {navigationReady && !basic && (activeView === "settings" || visited.has("settings")) && (
        <Activity mode={activeView === "settings" ? "visible" : "hidden"}>
          <SettingsView
            onBack={() => onChangeView("more")}
            routines={store.data.routines}
            preferences={preferences}
            onChangePreferences={onChangePreferences}
            onAddRoutine={onAddRoutine}
            onEditRoutine={onEditRoutine}
            onSetRoutineActive={(id, active) => onRunTrackedMutation(() => store.setRoutineActive(id, active), "LifeOS couldn’t update that routine.")}
            onDeleteRoutine={(id) => onRunTrackedMutation(() => store.deleteRoutine(id), "LifeOS couldn’t delete that routine.")}
          />
        </Activity>
      )}
    </>
  );
}
