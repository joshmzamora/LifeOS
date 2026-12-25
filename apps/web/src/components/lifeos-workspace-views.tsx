"use client";

/**
 * Mounts the four tabs and the More screens. Visited screens stay mounted in
 * React Activity so switching back is instant and keeps scroll and drafts.
 * Events loads eagerly; everything else loads on first visit.
 */
import type { ApplyLifeChangeProposalResponse } from "@lifeos/commands";
import { ChevronLeft } from "lucide-react";
import dynamic from "next/dynamic";
import { Activity, memo, type ReactNode } from "react";
import { GuestChores } from "@/components/guest-chores";
import { isGuest } from "@/lib/personalization/profile-access";
import { EventsView as EventsViewComponent } from "@/components/events-view";
import type { AppView } from "@/components/navigation";
import { useDesktop } from "@/lib/hooks/use-desktop";
import type { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import type { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import type { LifeOSPreferences, TabKey } from "@/lib/preferences/preferences";

const HomeView = dynamic(() => import("@/components/home-view").then((module) => module.HomeView));
const RoommatesView = memo(dynamic(() => import("@/components/roommates-view").then((module) => module.RoommatesView)));
const UtdHub = memo(dynamic(() => import("@/components/utd-hub").then((module) => module.UtdHub)));
const TideView = dynamic(() => import("@/components/tide-view").then((module) => module.TideView));
const TodoWorkspace = dynamic(() => import("@/components/todo-workspace").then((module) => module.TodoWorkspace));
const SettingsView = dynamic(() => import("@/components/settings-view").then((module) => module.SettingsView));
const PodStatsView = dynamic(() => import("@/components/pod-stats").then((module) => module.PodStatsView));
const EventsView = memo(EventsViewComponent);

type Store = ReturnType<typeof useLifeOSStore>;

interface LifeOSWorkspaceViewsProps {
  activeView: AppView;
  visited: Set<AppView>;
  navigationReady: boolean;
  store: Store;
  sharedTodos: ReturnType<typeof useSharedTodos>;
  preferences: LifeOSPreferences;
  profileName: string;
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
  activeView, visited, navigationReady, store, sharedTodos, preferences, profileName,
  onBack, onAddTask, onEditTask, onChangePreferences, onAddRoutine, onEditRoutine, onRunTrackedMutation,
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
          <HomeView profileName={profileName} preferences={preferences} store={store} shared={sharedTodos} onChange={onChangePreferences} onOpenTask={onEditTask} />
        </Activity>
      )}

      {shown("upcoming") && (
        <Activity mode={mode("upcoming")}>
          {back("calendar") && <button className="lifeos-back-link" type="button" onClick={onBack}><ChevronLeft size={18} aria-hidden="true" /> Back</button>}
          <EventsView />
        </Activity>
      )}

      {shown("roommates") && (
        <Activity mode={mode("roommates")}>
          {back("chores") && <button className="lifeos-back-link" type="button" onClick={onBack}><ChevronLeft size={18} aria-hidden="true" /> Back</button>}
          <div className="view unified-campus-view">{isGuest() ? <GuestChores /> : <RoommatesView />}</div>
        </Activity>
      )}

      {shown("utd") && (
        <Activity mode={mode("utd")}>
          <div className="view unified-campus-view"><UtdHub onBack={desktop ? undefined : onBack} /></div>
        </Activity>
      )}

      {shown("tide") && (
        <Activity mode={mode("tide")}>
          <TideView onBack={back("tide")} />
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
              onSetRoutineActive={(id, active) => onRunTrackedMutation(() => store.setRoutineActive(id, active), "Pod couldn’t update that routine.")}
              onDeleteRoutine={(id) => onRunTrackedMutation(() => store.deleteRoutine(id), "Pod couldn’t delete that routine.")}
            />
          </MoreScreen>
        </Activity>
      )}

      {/* A page of Settings, so it has a way back on a computer too. */}
      {shown("stats") && (
        <Activity mode={mode("stats")}>
          <MoreScreen onBack={onBack}><PodStatsView /></MoreScreen>
        </Activity>
      )}
    </>
  );
}
