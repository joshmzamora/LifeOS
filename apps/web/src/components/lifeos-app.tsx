"use client";

import type { SchedulePlan } from "@lifeos/scheduler";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AddItemSheet } from "@/components/add-item-sheet";
import { InboxView } from "@/components/inbox-view";
import { Navigation, type AppView } from "@/components/navigation";
import { SettingsView } from "@/components/settings-view";
import { TodayView } from "@/components/today-view";
import { WeekView } from "@/components/week-view";
import type { ExecutableEntityType } from "@/lib/execution";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";

export function LifeOSApp() {
  const [activeView, setActiveView] = useState<AppView>("today");
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [weekAnchor, setWeekAnchor] = useState<Date>(() => new Date());
  const [sheetOpen, setSheetOpen] = useState(false);
  const [initialKind, setInitialKind] = useState<"event" | "task">("event");
  const [plan, setPlan] = useState<SchedulePlan | null>(null);
  const [planning, setPlanning] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [executionError, setExecutionError] = useState<string | null>(null);
  const [executionPendingId, setExecutionPendingId] = useState<string | null>(null);
  const {
    data,
    loading,
    error,
    addEvent,
    addTask,
    toggleTask,
    startExecution,
    completeExecution,
    planDay,
  } = useLifeOSStore();

  const openAdd = useCallback((kind: "event" | "task" = "event") => {
    setInitialKind(kind);
    setSheetOpen(true);
  }, []);

  useEffect(() => {
    if (loading || activeView !== "today") return;
    let active = true;

    void Promise.resolve()
      .then(() => {
        if (!active) return null;
        setPlan(null);
        setPlanning(true);
        setPlanError(null);
        return planDay(selectedDate);
      })
      .then((nextPlan) => {
        if (active && nextPlan) setPlan(nextPlan);
      })
      .catch((planningError: unknown) => {
        if (!active) return;
        setPlan(null);
        setPlanError(
          planningError instanceof Error ? planningError.message : "LifeOS could not plan this day.",
        );
      })
      .finally(() => {
        if (active) setPlanning(false);
      });

    return () => {
      active = false;
    };
  }, [activeView, data, loading, planDay, selectedDate]);

  const runExecutionAction = useCallback(async (
    action: "start" | "complete",
    entityType: ExecutableEntityType,
    id: string,
  ) => {
    setExecutionPendingId(id);
    setExecutionError(null);
    try {
      if (action === "start") await startExecution(entityType, id);
      else await completeExecution(entityType, id);
    } catch (executionFailure) {
      setExecutionError(
        executionFailure instanceof Error
          ? executionFailure.message
          : "LifeOS could not update execution state.",
      );
    } finally {
      setExecutionPendingId(null);
    }
  }, [completeExecution, startExecution]);

  function selectFromWeek(date: Date) {
    setSelectedDate(date);
    setActiveView("today");
  }

  if (loading) {
    return (
      <main className="app-loading">
        <span className="brand-mark" aria-hidden="true">L</span>
        <p>Opening your day</p>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">L</span>
          <strong>LifeOS</strong>
        </div>
        <Navigation activeView={activeView} onChange={setActiveView} />
        <button className="sidebar-add" type="button" onClick={() => openAdd()}>
          <Plus aria-hidden="true" size={18} /> New item
        </button>
        <p className="local-note"><span />Saved to your LifeOS Worker</p>
      </aside>

      <section className="workspace">
        {error && <div className="error-banner" role="alert">{error}</div>}
        {activeView === "today" && (
          <TodayView
            data={data}
            selectedDate={selectedDate}
            plan={plan}
            planning={planning}
            planError={planError}
            executionError={executionError}
            executionPendingId={executionPendingId}
            onSelectDate={setSelectedDate}
            onAdd={() => openAdd("event")}
            onToggleTask={(id) => void toggleTask(id)}
            onStartExecution={(entityType, id) => void runExecutionAction("start", entityType, id)}
            onCompleteExecution={(entityType, id) => void runExecutionAction("complete", entityType, id)}
          />
        )}
        {activeView === "week" && (
          <WeekView
            events={data.events}
            anchorDate={weekAnchor}
            onChangeAnchor={setWeekAnchor}
            onSelectDate={selectFromWeek}
          />
        )}
        {activeView === "inbox" && (
          <InboxView
            tasks={data.tasks}
            onAdd={() => openAdd("task")}
            onToggleTask={(id) => void toggleTask(id)}
          />
        )}
        {activeView === "settings" && <SettingsView />}
      </section>

      <div className="mobile-nav-wrap">
        <Navigation activeView={activeView} onChange={setActiveView} />
      </div>

      {sheetOpen && (
        <AddItemSheet
          open
          initialKind={initialKind}
          onClose={() => setSheetOpen(false)}
          onAddEvent={addEvent}
          onAddTask={addTask}
        />
      )}
    </main>
  );
}
