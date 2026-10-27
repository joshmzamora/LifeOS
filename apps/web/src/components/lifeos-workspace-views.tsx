"use client";

/**
 * Owns React Activity retained screens and lazy imports; Week stays eager and secondary screens load on demand.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */

import type { ApplyLifeChangeProposalResponse } from "@lifeos/commands";
import dynamic from "next/dynamic";
import { Activity } from "react";
import { LifeOSMoreView } from "@/components/lifeos-more-view";
import { CalendarKindSwitcher } from "@/components/calendar-kind-switcher";
import { GoogleDocsTodoView } from "@/components/google-docs-todo-view";
import { WeekView } from "@/components/week-view";
import type { AppView } from "@/components/navigation";
import type { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import type { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";

// Keep the main Week experience ready immediately; load secondary workspaces on demand.
const UpcomingView = dynamic(() => import("@/components/upcoming-view").then((module) => module.UpcomingView));
const SimpleTodoView = dynamic(() => import("@/components/simple-todo-view").then((module) => module.SimpleTodoView));
const RoommatesView = dynamic(() => import("@/components/roommates-view").then((module) => module.RoommatesView));
const UtdHub = dynamic(() => import("@/components/utd-hub").then((module) => module.UtdHub));
const SettingsView = dynamic(() => import("@/components/settings-view").then((module) => module.SettingsView));

interface LifeOSWorkspaceViewsProps {
  activeView: AppView;
  visited: Set<AppView>;
  navigationReady: boolean;
  store: ReturnType<typeof useLifeOSStore>;
  sharedTodos: ReturnType<typeof useSharedTodos>;
  todoUsesGoogleDoc: boolean;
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
  activeView,
  visited,
  navigationReady,
  store,
  sharedTodos,
  todoUsesGoogleDoc,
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
  onEditEvent,
  onEditTask,
  onApplyTrackedMutation,
  onRescheduleEvent,
  onChangePreferences,
  onAddRoutine,
  onEditRoutine,
  onRunTrackedMutation,
}: LifeOSWorkspaceViewsProps) {
  return (
    <>
      {navigationReady && (activeView === "week" || activeView === "upcoming") && (
        <CalendarKindSwitcher activeView={activeView} onChangeView={onChangeView} />
      )}
      {navigationReady && (activeView === "week" || visited.has("week")) && (
        <Activity mode={activeView === "week" ? "visible" : "hidden"}>
          <WeekView
            data={{ ...store.data, tasks: sharedTodos.tasks }}
            anchorDate={weekAnchor}
            selectedDate={selectedDate}
            onChangeAnchor={onChangeWeekAnchor}
            onSelectDate={onSelectFromWeek}
            onAddOnDate={onAddOnDate}
            onAddTask={onAddTask}
            onCreateClassTask={onCreateClassTask}
            onAddUpcomingEvent={onAddUpcomingEvent}
            onOpenTasks={() => onChangeView("todo")}
            onEditEvent={onEditEvent}
            onEditTask={onEditTask}
            onToggleTask={async (id) => { const task = sharedTodos.tasks.find(item => item.id === id); if (task) await sharedTodos.mutate("update", id, { completed: !task.completed }); }}
            onDeleteEvent={(id) => onApplyTrackedMutation(() => store.deleteEvent(id), "LifeOS couldn’t delete that event.").catch(() => undefined)}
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
            onAddEvent={onAddUpcomingEvent}
          />
        </Activity>
      )}

      {navigationReady && (activeView === "todo" || visited.has("todo")) && (
        <Activity mode={activeView === "todo" ? "visible" : "hidden"}>
          {todoUsesGoogleDoc
            ? <GoogleDocsTodoView tasks={sharedTodos.tasks} />
            : <SimpleTodoView shared={sharedTodos} workSessions={store.data.workSessions} onAddDetailed={onAddTask} onOpenTask={onEditTask} />}
        </Activity>
      )}

      {navigationReady && (activeView === "roommates" || visited.has("roommates")) && (
        <Activity mode={activeView === "roommates" ? "visible" : "hidden"}>
          <div className="view unified-campus-view"><RoommatesView /></div>
        </Activity>
      )}

      {navigationReady && (activeView === "utd" || visited.has("utd")) && (
        <Activity mode={activeView === "utd" ? "visible" : "hidden"}>
          <div className="view unified-campus-view"><UtdHub /></div>
        </Activity>
      )}

      {navigationReady && (activeView === "more" || visited.has("more")) && (
        <Activity mode={activeView === "more" ? "visible" : "hidden"}>
          <LifeOSMoreView
            onSettings={() => onChangeView("settings")}
            onRoommates={() => onChangeView("roommates")}
            onTrack={() => { onChangeView("todo"); requestAnimationFrame(() => window.dispatchEvent(new Event("lifeos:open-track"))); }}
          />
        </Activity>
      )}

      {navigationReady && (activeView === "settings" || visited.has("settings")) && (
        <Activity mode={activeView === "settings" ? "visible" : "hidden"}>
          <SettingsView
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
