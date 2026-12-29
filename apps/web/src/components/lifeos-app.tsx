"use client";

/**
 * The app shell: navigation, the orca bar, the screens and the editors they
 * open. Every profile gets the same shell; the profile only selects data.
 * See docs/UI_ARCHITECTURE.md for how the pieces connect.
 */
import type { ApplyLifeChangeProposalResponse } from "@lifeos/commands";
import type { Task } from "@lifeos/core";
import { RefreshCw, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { LifeOSNavigationShell } from "@/components/lifeos-navigation-shell";
import { MobilePwaLaunchScreen } from "@/components/mobile-pwa-launch-screen";
import { LifeOSWorkspaceViews } from "@/components/lifeos-workspace-views";
import { MobileProfilesSurface } from "@/components/mobile-profiles-surface";
import { LockEndedBanner, LockStartingBanner } from "@/components/profile-lock-notice";
import { PodStatsNotice } from "@/components/pod-stats-notice";
import { CommandPalette } from "@/components/command-palette";
import { OrcaBar } from "@/components/orca-bar";
import { DESTINATIONS, ProfileCorner, sidebarOrder, tabFor, tabKeyFor, type AppView, type UtdSection } from "@/components/navigation";
import { requestManualProposal } from "@/lib/commands/life-change-client";
import { planningWindowForDate } from "@/lib/planning/planning-window";
import { planningRulesForPreferences } from "@/lib/preferences/preferences";
import { useAppNavigation } from "@/lib/hooks/use-app-navigation";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import { SharedSuiteProvider } from "@/lib/hooks/use-shared-suite";
import { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import { useFreeFinishedTime } from "@/lib/work-sessions/use-free-finished-time";
import { warmLifeOSView } from "@/lib/integrations/utd/client-view-cache";
import { TaskEditorPress } from "./task-editor-press";
import { pressFor, prepareOnPress, preloadLifeOSView, schedulePrimaryViewPreloads, settleViewPreload, shareViewLoad } from "@/lib/navigation/view-preload";
import { ChevronRight, Dumbbell } from "lucide-react";
import { requestGymOpen } from "@/lib/gym/gym-open-request";
import { completedSetCount, gymAfter, GYM_STORAGE_KEY, type ActiveGymWorkout } from "@/lib/gym/gym-model";
import { PERSONAL_STATE_APPLIED_EVENT } from "@/lib/preferences/personal-state-events";
import { profileStorageEventKey } from "@/lib/storage/profile-storage";
import { playHaptic } from "@/lib/haptics";
import { isDesktop, useDesktop } from "@/lib/hooks/use-desktop";
import { enterScreen } from "@/lib/pwa/entrance";
import { moveScreen, setBackSource, settleScreenMotion } from "@/lib/pwa/screen-motion";
import { useLifeOSEditors } from "@/lib/hooks/use-lifeos-editors";
import { useLifeOSCalendarSession } from "@/lib/hooks/use-lifeos-calendar-session";
import { PreferencesProvider, useLifeOSPreferences } from "@/lib/preferences/use-lifeos-preferences";
import { isSuitePersonId, personLabel } from "@/lib/suite/suite-model";
import { browserActiveProfileId } from "@/lib/personalization/profile-access";

function subscribeActiveProfile(onStoreChange: () => void): () => void {
  window.addEventListener("storage", onStoreChange);
  return () => window.removeEventListener("storage", onStoreChange);
}

/** The screen itself is on the page, not only on its way. */
function isShown({ view, section }: Screen): boolean {
  return document.querySelector<HTMLElement>(".app-shell")?.dataset.activeView === view
    && (view !== "utd" || !section || document.querySelector(`[data-utd-active-section="${section}"]`) !== null);
}

function utdSectionFromHash(): UtdSection {
  const hash = window.location.hash.slice(1);
  return hash === "gym" || hash === "hours" ? hash : "dining";
}

interface Screen { view: AppView; section?: UtdSection }
/** Gym, Dining and Campus hours are sections of one view, so a screen is both. */
const currentScreen = (view: AppView): Screen => view === "utd" ? { view, section: utdSectionFromHash() } : { view };
const sameScreen = (left: Screen, right: Screen) => left.view === right.view && left.section === right.section;

// Editors are only needed after an explicit action, not to display a saved plan.
const loadTask = shareViewLoad(() => import("@/components/todo-task-actions"));
const loadAdd = shareViewLoad(() => import("@/components/add-item-sheet"));
const taskEditorPress = {
  task: prepareOnPress(() => { void settleViewPreload(loadTask()); }),
  add: prepareOnPress(() => { void settleViewPreload(loadAdd()); }),
};
const AddItemSheet = dynamic(() => loadAdd().then(module => module.AddItemSheet));
const TodoTaskActions = dynamic(() => loadTask().then(module => module.TodoTaskActions));
const RoutineSheet = dynamic(() => import("@/components/routine-sheet").then(module => module.RoutineSheet));

export function LifeOSApp() {
  const profileId = useSyncExternalStore(subscribeActiveProfile, () => browserActiveProfileId(), () => "josh");
  const profileName = isSuitePersonId(profileId) ? personLabel(profileId) : "You";
  const { activeView, ready: navigationReady, navigate } = useAppNavigation();
  const [visited, setVisited] = useState<Set<AppView>>(() => new Set());
  const activeViewRef = useRef(activeView);
  /** Tabs used before this screen, latest last. Back and swiping back walk down it. */
  const trail = useRef<Screen[]>([]);
  useLayoutEffect(() => { activeViewRef.current = activeView; }, [activeView]);
  // Gym, Dining and Campus hours share the utd view; follow the section too.
  const [section, setSection] = useState<UtdSection>("dining");
  useEffect(() => {
    const sync = () => setSection(utdSectionFromHash());
    sync();
    window.addEventListener("hashchange", sync);
    window.addEventListener("lifeos:utd-route", sync);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("lifeos:utd-route", sync);
    };
  }, []);
  // Start the selected feed while the UTD screen code is still downloading.
  useEffect(() => {
    if (!navigationReady || activeView !== "utd") return;
    const part = utdSectionFromHash();
    warmLifeOSView(part === "dining" ? "utd" : part);
  }, [activeView, navigationReady, section]);
  const { selectedDate } = useLifeOSCalendarSession();
  const { preferences, preferencesReady, updatePreferences } = useLifeOSPreferences();
  const { tabs } = preferences;
  const isTab = useCallback((view: AppView, shownSection: UtdSection) =>
    isDesktop() || tabs.includes(tabKeyFor(view, shownSection)), [tabs]);
  // lifeos.css reads both from <html>, like the theme. Until the saved choices are read,
  // the ones app/layout.tsx set before the first paint stay.
  useLayoutEffect(() => {
    if (!preferencesReady) return;
    document.documentElement.dataset.lifeosAccent = preferences.accent;
    document.documentElement.dataset.lifeosText = preferences.textSize;
    document.documentElement.dataset.lifeosLettering = preferences.lettering;
    document.documentElement.dataset.lifeosCorners = preferences.corners;
    document.documentElement.dataset.lifeosMotion = preferences.motion;
  }, [preferencesReady, preferences.accent, preferences.corners, preferences.lettering, preferences.motion, preferences.textSize]);
  const [opened, setOpened] = useState(false);
  const onOpened = useCallback(() => setOpened(true), []);
  const [changeError, setChangeError] = useState<string | null>(null);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [lastDetailTask, setLastDetailTask] = useState<Task | null>(null);
  const store = useLifeOSStore({ refreshVisibleCalendar: true });
  const sharedTodos = useSharedTodos(store.data.tasks);
  useFreeFinishedTime(sharedTodos.tasks, store.data.workSessions, store.skipWorkSession);
  const editors = useLifeOSEditors({
    loading: store.loading,
    events: store.data.events,
    tasks: store.data.tasks,
    routines: store.data.routines,
  });
  const {
    sheetOpen, initialKind, editingEvent, editingTask, calendarAddPreset,
    routineSheetOpen, editingRoutine, openAdd, closeItemSheet, openNewRoutine, openEditRoutine, closeRoutineSheet,
  } = editors;

  const show = useCallback(({ view, section: utdSection }: Screen, options?: { replace: boolean }) => {
    setChangeError(null);
    window.dispatchEvent(new Event("lifeos:close-profiles"));
    const previousView = activeViewRef.current;
    activeViewRef.current = view;
    // Keep the screen being left mounted so returning to it is instant.
    setVisited((previous) => previous.has(previousView) && previous.has(view)
      ? previous : new Set([...previous, previousView, view]));
    navigate(view, utdSection, options);
  }, [navigate]);

  const changeActiveView = useCallback((view: AppView, utdSection?: UtdSection) => {
    settleScreenMotion();
    const here = currentScreen(activeViewRef.current);
    const next: Screen = { view, section: utdSection };
    const same = here.view === view && (view !== "utd" || !utdSection || here.section === utdSection);
    if (!same && isTab(here.view, here.section ?? "dining")) trail.current = [...trail.current, here].slice(-12);
    if (!same && (view === "stats" || !tabs.includes(tabKeyFor(view, utdSection ?? "dining")))) moveScreen("push", () => show(next), () => isShown(next));
    else {
      const from = tabs.indexOf(tabKeyFor(here.view, here.section ?? "dining"));
      const to = tabs.indexOf(tabKeyFor(view, utdSection ?? "dining"));
      // On screen first, so what arrives is already there to be tapped.
      flushSync(() => show(next));
      if (!same) enterScreen(isDesktop() || from < 0 ? "below" : to > from ? "right" : "left", () => isShown(next));
    }
  }, [isTab, show, tabs]);

  /** Where Back leads. A tab opened first has nothing behind it. */
  const behind = useCallback((): Screen | null => {
    const here = currentScreen(activeViewRef.current);
    if (here.view === "stats") return { view: "settings" };
    // The browser's own Back can already have returned to the latest one.
    return trail.current.filter((screen) => !sameScreen(screen, here)).at(-1)
      ?? (isTab(here.view, here.section ?? "dining") ? null : DESTINATIONS[tabs[0]]);
  }, [isTab, tabs]);
  /** Forgets the way back to a screen once it is open again. */
  const leaveTrail = useCallback((target: Screen) => {
    const index = trail.current.map((screen) => sameScreen(screen, target)).lastIndexOf(true);
    if (index >= 0) trail.current = trail.current.slice(0, index);
  }, []);

  const goBack = useCallback(() => {
    settleScreenMotion();
    const target = behind() ?? { view: "upcoming" };
    leaveTrail(target);
    moveScreen("pop", () => show(target), () => isShown(target));
  }, [behind, leaveTrail, show]);

  useEffect(() => {
    setBackSource(() => {
      const target = behind();
      if (!target) return null;
      const here = currentScreen(activeViewRef.current);
      return {
        reveal: () => show(target, { replace: true }),
        undo: () => show(here, { replace: true }),
        commit: () => leaveTrail(target),
      };
    });
    return () => setBackSource(null);
  }, [behind, leaveTrail, show]);

  // Profiles opens More screens through this event.
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<{ view: AppView; section?: UtdSection }>).detail;
      if (detail) changeActiveView(detail.view, detail.section);
    };
    window.addEventListener("lifeos:open-screen", open);
    return () => window.removeEventListener("lifeos:open-screen", open);
  }, [changeActiveView]);

  useEffect(() => {
    if (!opened || !navigationReady) return;
    return schedulePrimaryViewPreloads(tabs, preloadLifeOSView, (view, section) =>
      sameScreen(currentScreen(activeViewRef.current), { view, section }));
  }, [opened, navigationReady, tabs]);

  useEffect(() => {
    if (!navigationReady) return;
    // Browser history can bypass our click handler; retain the restored screen.
    const frame = window.requestAnimationFrame(() => {
      setVisited((previous) => previous.has(activeView) ? previous : new Set([...previous, activeView]));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeView, navigationReady]);

  const applyTrackedMutation = useCallback(async (
    action: () => Promise<ApplyLifeChangeProposalResponse>,
    fallback: string,
  ): Promise<void> => {
    setChangeError(null);
    try {
      await action();
    } catch (error) {
      setChangeError(error instanceof Error ? error.message : fallback);
      throw error;
    }
  }, []);

  const runTrackedMutation = useCallback((action: () => Promise<ApplyLifeChangeProposalResponse>, fallback: string) => {
    void applyTrackedMutation(action, fallback).catch(() => undefined);
  }, [applyTrackedMutation]);

  const addDetailedTask = useCallback(() => openAdd("task"), [openAdd]);
  const liveDetailTask = detailTaskId ? sharedTodos.tasks.find(task => task.id === detailTaskId) : undefined;
  if (liveDetailTask && liveDetailTask !== lastDetailTask) setLastDetailTask(liveDetailTask);
  // Deleted here or on another device, the open sheet stays: it can restore the task and may hold unsaved text.
  const detailTask = liveDetailTask ?? (lastDetailTask?.id === detailTaskId ? lastDetailTask : undefined);
  const tab = tabFor(activeView, section);
  const destinations = useMemo(() => { const { main, rest } = sidebarOrder(tabs); return [...main, ...rest]; }, [tabs]);
  // Simple Gym and Chores leave Tide out completely; its screen is in Profiles and the tab bar.
  const celebrates = (preferences.tideBar || tabs.includes("tide")) && tab !== "more" && tab !== "home" && tab !== "tide"
    && !(tab === "gym" && preferences.gymLayout === "simple") && !(tab === "chores" && preferences.choresLayout === "simple");

  return (
    <PreferencesProvider value={preferences}>
    <SharedSuiteProvider>
    <TaskEditorPress value={taskEditorPress}>
      <div className="app-shell" data-active-view={activeView}>
        <MobilePwaLaunchScreen ready={navigationReady && preferencesReady} onOpened={onOpened} />
        <MobileProfilesSurface />
        <LifeOSNavigationShell
          activeView={activeView}
          onChange={changeActiveView}
          onUtdShortcut={section => changeActiveView("utd", section)}
          profileName={profileName}
          tabs={tabs}
          onTabsChange={(next) => updatePreferences({ tabs: next })}
          loading={store.loading}
          connection={store.connection}
        />

        <WorkoutReturn key={profileId} inGym={activeView === "utd" && section === "gym"} onResume={() => {
          playHaptic("selection");
          changeActiveView("utd", "gym");
          requestGymOpen();
        }} />
        <div className="app-main">
          <OrcaBar visible={celebrates} strip={celebrates && !tabs.includes("tide")} onHide={() => updatePreferences({ tideBar: false })} />
          <ProfileCorner profileName={profileName} current={!tabs.includes(tabKeyFor(activeView, section))} />
          {/* Outside the scrolling page, so it is seen wherever the page is scrolled. */}
          {store.failedMutationCount > 0 && <div className="connection-banner lifeos-workspace-banner" role="status">
            <span>{store.failedMutationCount === 1 ? `1 change didn’t save: ${store.failedMutationSummary}` : `${store.failedMutationCount} changes didn’t save`}</span>
            <button type="button" disabled={store.syncingMutations} onClick={() => void store.retryFailedOfflineMutations()}>Retry</button>
            <button type="button" disabled={store.syncingMutations || store.connection !== "online"} onClick={() => void store.discardFailedOfflineMutations()}>Discard</button>
          </div>}
          <LockStartingBanner notice={sharedTodos.lockNotice} />
          <LockEndedBanner ended={sharedTodos.lockEnded} />
          <main id="lifeos-main-content" tabIndex={-1} className="workspace" aria-label="Pod workspace">
            {changeError && <div className="error-banner lifeos-workspace-banner" role="alert">
              <span>{changeError}</span>
              <button type="button" aria-label="Dismiss error" onClick={() => setChangeError(null)}><X size={16} aria-hidden="true" /></button>
            </div>}
            {store.connection === "cached" && (
              <div className="connection-banner lifeos-workspace-banner" role="status">
                <span>You’re offline. This is what’s saved here.</span>
                <button type="button" onClick={() => void store.refresh()}><RefreshCw aria-hidden="true" size={14} /> Try again</button>
              </div>
            )}
            {store.error && <div className="error-banner lifeos-workspace-banner" role="alert">
              <span>{store.error}</span>
              <button type="button" onClick={() => void store.refresh()}><RefreshCw size={15} aria-hidden="true" /> Retry</button>
            </div>}
            <PodStatsNotice screen={activeView === "stats" ? "stats" : tabKeyFor(activeView, section)} ready={navigationReady} onOpenStats={() => changeActiveView("stats")} />
            <LifeOSWorkspaceViews
              activeView={activeView}
              visited={visited}
              navigationReady={navigationReady}
              store={store}
              sharedTodos={sharedTodos}
              preferences={preferences}
              profileName={profileName}
              onBack={goBack}
              onAddTask={addDetailedTask}
              onEditTask={setDetailTaskId}
              onChangePreferences={updatePreferences}
              onAddRoutine={openNewRoutine}
              onEditRoutine={openEditRoutine}
              onRunTrackedMutation={runTrackedMutation}
            />
          </main>
        </div>

        <CommandPalette destinations={destinations} tasks={sharedTodos.locked ? [] : sharedTodos.tasks} onOpenTask={setDetailTaskId}
          onAddTask={(title) => sharedTodos.mutate("create", crypto.randomUUID(), { title, priority: "normal", schedulingType: "flexible", completed: false })} />

        {detailTaskId && detailTask && <TodoTaskActions key={detailTaskId} task={detailTask} tasks={sharedTodos.tasks} sessions={store.data.workSessions} timeFormat={preferences.timeFormat}
            onSave={(patch, notesParts) => sharedTodos.mutate(liveDetailTask ? "update" : "restore", detailTask.id, patch, notesParts)}
            onToggle={() => sharedTodos.mutate("update", detailTask.id, { completed: !detailTask.completed })}
            missing={!liveDetailTask}
            onDelete={() => sharedTodos.mutate("delete", detailTask.id, {})}
            onPreview={async (date, details) => { await sharedTodos.flush(); return requestManualProposal({ kind: "schedule_task", taskId: detailTask.id, task: details, window: planningWindowForDate(date), rules: planningRulesForPreferences(preferences) }, "Reserve time for “" + detailTask.title + "”."); }}
            onApply={async id => { const result = await store.applyLifeChangeProposal(id); await sharedTodos.retry(); return result; }}
            onClose={() => setDetailTaskId(null)} />}

        {sheetOpen && (
          <AddItemSheet
            open
            initialKind={initialKind}
            initialDate={calendarAddPreset?.start ?? selectedDate}
            initialEndDate={calendarAddPreset?.end}
            editingEvent={editingEvent}
            editingTask={editingTask}
            onClose={closeItemSheet}
            onProposeEvent={store.proposeEvent}
            onProposeTask={(input, requestedOutcome) => store.proposeTask(input, requestedOutcome, selectedDate, preferences)}
            onProposeTaskUpdate={store.proposeTaskUpdate}
            onApplyProposal={store.applyLifeChangeProposal}
            onProposalApplied={() => setChangeError(null)}
            onDeleteEvent={editingEvent ? () => applyTrackedMutation(() => store.deleteEvent(editingEvent.id), "Pod couldn’t delete that event.") : undefined}
            onDeleteTask={editingTask ? () => applyTrackedMutation(() => store.deleteTask(editingTask.id), "Pod couldn’t delete that task.") : undefined}
          />
        )}

        {routineSheetOpen && (
          <RoutineSheet
            open
            routine={editingRoutine}
            onClose={closeRoutineSheet}
            onPropose={(input) => store.proposeRoutine(input, editingRoutine?.id)}
            onApplyProposal={store.applyLifeChangeProposal}
            onProposalApplied={() => setChangeError(null)}
          />
        )}
      </div>
    </TaskEditorPress>
    </SharedSuiteProvider>
    </PreferencesProvider>
  );
}

function WorkoutReturn({ inGym, onResume }: { inGym: boolean; onResume(): void }) {
  const desktop = useDesktop();
  const [workout, setWorkout] = useState<ActiveGymWorkout | null>(null);
  useEffect(() => {
    if (desktop) return;
    // The first frame belongs to the current screen. A live change before
    // the idle read already supplies the current workout.
    let refreshed = false;
    const refresh = (event?: Event) => {
      refreshed = true;
      setWorkout(gymAfter(event).activeWorkout);
    };
    const applied = (event: Event) => {
      if ((event as CustomEvent).detail?.namespace === "gym") refresh();
    };
    const stored = (event: StorageEvent) => {
      if (profileStorageEventKey(event.key) === GYM_STORAGE_KEY) refresh();
    };
    let idle: number | undefined;
    let timer: number | undefined;
    const initial = () => { if (!refreshed) refresh(); };
    const frame = requestAnimationFrame(() => {
      if (refreshed) return;
      if (typeof window.requestIdleCallback === "function") idle = window.requestIdleCallback(initial, { timeout: 300 });
      else timer = window.setTimeout(initial, 0);
    });
    window.addEventListener("lifeos:gym-updated", refresh);
    window.addEventListener(PERSONAL_STATE_APPLIED_EVENT, applied);
    window.addEventListener("storage", stored);
    return () => {
      cancelAnimationFrame(frame);
      if (idle !== undefined) window.cancelIdleCallback(idle);
      window.clearTimeout(timer);
      window.removeEventListener("lifeos:gym-updated", refresh);
      window.removeEventListener(PERSONAL_STATE_APPLIED_EVENT, applied);
      window.removeEventListener("storage", stored);
    };
  }, [desktop]);
  if (!workout || desktop || inGym) return null;
  const done = completedSetCount(workout);
  const total = workout.exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0);
  return (
    <button type="button" className="workout-return" data-lifeos-haptic="manual" {...pressFor.workout} onClick={onResume}>
      <Dumbbell size={20} aria-hidden="true" />
      <span><span className="lifeos-visually-hidden">Resume </span>{workout.name || "Workout"}</span>
      {total > 0 && <small>{done}/{total} sets</small>}
      <WorkoutClock started={workout.startedAt} until={workout.restEndsAt} />
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  );
}

// Keep clock ticks out of the workspace and use wall time across phone locks.
function WorkoutClock({ started, until }: { started: string; until?: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: number | undefined;
    const tick = () => setNow(Date.now());
    const resume = () => {
      window.clearInterval(timer);
      if (document.hidden) return;
      tick();
      timer = window.setInterval(tick, 1000);
    };
    resume();
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, []);
  const resting = until && until > now;
  const seconds = resting ? Math.ceil((until - now) / 1000) : Math.max(0, Math.floor((now - Date.parse(started)) / 1000) || 0);
  return <strong>{resting ? "Rest " : ""}{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</strong>;
}
