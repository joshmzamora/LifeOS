"use client";

import { Plus } from "lucide-react";
import { useCallback, useState } from "react";
import { AddItemSheet } from "@/components/add-item-sheet";
import { AssistantView } from "@/components/assistant-view";
import { InboxView } from "@/components/inbox-view";
import { Navigation, type AppView } from "@/components/navigation";
import { SettingsView } from "@/components/settings-view";
import { TodayView } from "@/components/today-view";
import { WeekView } from "@/components/week-view";
import { useLifeOSExecution } from "@/lib/hooks/use-lifeos-execution";
import { useLifeOSPlan } from "@/lib/hooks/use-lifeos-plan";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import type { ExecutionAction } from "@/worker/execution-orchestration";

interface LifeOSAppProps {
  userId: string;
}

export function LifeOSApp({ userId }: LifeOSAppProps) {
  const [activeView, setActiveView] = useState<AppView>("today");
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [weekAnchor, setWeekAnchor] = useState<Date>(() => new Date());
  const [sheetOpen, setSheetOpen] = useState(false);
  const [initialKind, setInitialKind] = useState<"event" | "task">("event");
  const store = useLifeOSStore(userId);
  const plan = useLifeOSPlan(userId);
  const execution = useLifeOSExecution(userId);

  const openAdd = useCallback((kind: "event" | "task" = "event") => {
    setInitialKind(kind);
    setSheetOpen(true);
  }, []);

  const executeBlock = useCallback(async (
    plannedBlockId: string,
    action: ExecutionAction,
    actualMinutes?: number,
  ) => {
    try {
      const task = await execution.execute(plannedBlockId, action, actualMinutes);
      if (task) store.replaceTask(task);
    } catch {
      // The execution hook exposes the actionable error in Today.
    }
  }, [execution, store]);

  function selectFromWeek(date: Date) {
    setSelectedDate(date);
    setActiveView("today");
  }

  if (store.loading) {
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
        {store.error && <div className="error-banner" role="alert">{store.error}</div>}
        {activeView === "today" && (
          <TodayView
            data={store.data}
            plan={plan.plan}
            planLoading={plan.loading}
            planError={plan.error}
            replanning={plan.replanning}
            executionRecords={execution.records}
            executionLoading={execution.loading}
            executionError={execution.error}
            actingBlockId={execution.actingBlockId}
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            onAdd={() => openAdd("event")}
            onToggleTask={(id) => void store.toggleTask(id)}
            onReplan={() => void plan.replan()}
            onExecute={(blockId, action, actualMinutes) => void executeBlock(blockId, action, actualMinutes)}
          />
        )}
        {activeView === "week" && (
          <WeekView
            events={store.data.events}
            anchorDate={weekAnchor}
            onChangeAnchor={setWeekAnchor}
            onSelectDate={selectFromWeek}
          />
        )}
        {activeView === "inbox" && (
          <InboxView
            tasks={store.data.tasks}
            onAdd={() => openAdd("task")}
            onToggleTask={(id) => void store.toggleTask(id)}
          />
        )}
        {activeView === "assistant" && (
          <AssistantView
            onApplied={async () => {
              await Promise.all([store.refresh(), plan.refresh()]);
            }}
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
          onAddEvent={store.addEvent}
          onAddTask={store.addTask}
        />
      )}
    </main>
  );
}
