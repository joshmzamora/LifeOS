"use client";

/**
 * Mounts the four tabs and the More screens. Visited screens stay mounted in
 * React Activity so switching back is instant and keeps scroll and drafts.
 * Calendar loads eagerly; everything else loads on first visit.
 */
import type { ApplyLifeChangeProposalResponse } from "@lifeos/commands";
import { ChevronLeft } from "lucide-react";
import dynamic from "next/dynamic";
import { Activity, memo, type ReactNode } from "react";
import { UpcomingView as UpcomingViewComponent } from "@/components/upcoming-view";
import type { AppView } from "@/components/navigation";
import { useDesktop } from "@/lib/hooks/use-desktop";
import type { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import type { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import type { LifeOSPreferences, TabKey } from "@/lib/preferences/preferences";

const HomeView = dynamic(() => import("@/components/home-view").then((module) => module.HomeView));
const RoommatesView = memo(dynamic(() => import("@/components/roommates-view").then((module) => module.RoommatesView)));
const UtdHub = memo(dynamic(() => import("@/components/utd-hub").then((module) => module.UtdHub)));
const TodoWorkspace = dynamic(() => import("@/components/todo-workspace").then((module) => module.TodoWorkspace));
const SettingsView = dynamic(() => import("@/components/settings-view").then((module) => module.SettingsView));
const UpcomingView = memo(UpcomingViewComponent);

type Store = ReturnType<typeof useLifeOSStore>;

interface LifeOSWorkspaceViewsProps {
  activeView: AppView;
  visited: Set<AppView>;
  navigationReady: boolean;
  store: Store;
  sharedTodos: ReturnType<typeof useSharedTodos>;
  weekAnchor: Date;
  preferences: LifeOSPreferences;
  profileName: string;
  onChangeWeekAnchor(date: Date): void;
  onBack(): void;
  onAddTask(): void;
  onEditTask(id: string): void;
  onChangePreferences(patch: Partial<LifeOSPreferences>): void;
  onAddRoutine(): void;
  onEditRoutine(routine: Store["data"]["routines"][number]): void;
  onRunTrackedMutation(action: () => Promise<ApplyLifeChangeProposalResponse>, fallback: string): void;
}

/** A More screen (no Back once it is in the tab bar) opened from the profile button: one Back control, then the screen. */
function MoreScreen({ onBack, children }: { onBack?: () => void; children: ReactNode }) {
  return (
    <div className="lifeos-more-screen">
      {onBack && <button className="lifeos-back-link" type="button" onClick={onBack}><ChevronLeft size={18} aria-hidden="true" /> Back</button>}
      {children}
    </div>
  );
}

export function LifeOSWorkspaceViews({
  activeView, visited, navigationReady, store, sharedTodos, weekAnchor, preferences, profileName,
  onChangeWeekAnchor, onBack, onAddTask, onEditTask, onChangePreferences, onAddRoutine, onEditRoutine, onRunTrackedMutation,
}: LifeOSWorkspaceViewsProps) {
  const shown = (view: AppView) => navigationReady && (activeView === view || visited.has(view));
  // The sidebar lists every screen, so a computer never needs Back.
  const desktop = useDesktop();
  const back = (tab: TabKey) => desktop || preferences.tabs.includes(tab) ? undefined : onBack;
  const mode = (view: AppView) => activeView === view ? "visible" : "hidden";

  return (
    <>
      {shown("home") && (
        <Activity mode={mode("home")}>
          <HomeView profileName={profileName} preferences={preferences} shared={sharedTodos} onChange={onChangePreferences} onOpenTask={onEditTask} />
        </Activity>
      )}

      {shown("upcoming") && (
        <Activity mode={mode("upcoming")}>
          <UpcomingView
            anchorDate={weekAnchor}
            weekStartsOn={preferences.weekStartsOn}
            onChangeAnchor={onChangeWeekAnchor}
            calendarEvents={store.data.events}
            workSessions={store.data.workSessions}
            tasks={store.data.tasks}
            discoveryOnly
          />
        </Activity>
      )}

      {shown("roommates") && (
        <Activity mode={mode("roommates")}>
          <div className="view unified-campus-view"><RoommatesView /></div>
        </Activity>
      )}

      {shown("utd") && (
        <Activity mode={mode("utd")}>
          <div className="view unified-campus-view"><UtdHub onBack={back("hours")} /></div>
        </Activity>
      )}

      {shown("todo") && (
        <Activity mode={mode("todo")}>
          <MoreScreen onBack={back("todo")}>
            <TodoWorkspace shared={sharedTodos} workSessions={store.data.workSessions} onAddDetailed={onAddTask} onOpenTask={onEditTask} />
          </MoreScreen>
        </Activity>
      )}

      {shown("settings") && (
        <Activity mode={mode("settings")}>
          <MoreScreen onBack={back("settings")}>
            <SettingsView
              routines={store.data.routines}
              preferences={preferences}
              onChangePreferences={onChangePreferences}
              onAddRoutine={onAddRoutine}
              onEditRoutine={onEditRoutine}
              onSetRoutineActive={(id, active) => onRunTrackedMutation(() => store.setRoutineActive(id, active), "LifeOS couldn’t update that routine.")}
              onDeleteRoutine={(id) => onRunTrackedMutation(() => store.deleteRoutine(id), "LifeOS couldn’t delete that routine.")}
            />
          </MoreScreen>
        </Activity>
      )}
    </>
  );
}
