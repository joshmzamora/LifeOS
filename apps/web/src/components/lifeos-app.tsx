"use client";

import type { Event, Routine, Task } from "@lifeos/core";
import { Plus } from "lucide-react";
import { useCallback, useState } from "react";
import { AddItemSheet } from "@/components/add-item-sheet";
import { InboxView } from "@/components/inbox-view";
import { Navigation, type AppView } from "@/components/navigation";
import { RoutineSheet } from "@/components/routine-sheet";
import { SettingsView } from "@/components/settings-view";
import { TodayView } from "@/components/today-view";
import { WeekView } from "@/components/week-view";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";

export function LifeOSApp() {
  const [activeView, setActiveView] = useState<AppView>("today");
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [weekAnchor, setWeekAnchor] = useState<Date>(() => new Date());
  const [sheetOpen, setSheetOpen] = useState(false);
  const [initialKind, setInitialKind] = useState<"event" | "task">("event");
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [routineSheetOpen, setRoutineSheetOpen] = useState(false);
  const [editingRoutine, setEditingRoutine] = useState<Routine | null>(null);
  const store = useLifeOSStore();

  const openAdd = useCallback((kind: "event" | "task" = "event") => {
    setEditingEvent(null);
    setEditingTask(null);
    setInitialKind(kind);
    setSheetOpen(true);
  }, []);

  function openEditEvent(id: string) {
    const event = store.data.events.find((item) => item.id === id);
    if (!event) return;
    setEditingTask(null);
    setEditingEvent(event);
    setInitialKind("event");
    setSheetOpen(true);
  }

  function openEditTask(id: string) {
    const task = store.data.tasks.find((item) => item.id === id);
    if (!task) return;
    setEditingEvent(null);
    setEditingTask(task);
    setInitialKind("task");
    setSheetOpen(true);
  }

  function closeItemSheet() {
    setSheetOpen(false);
    setEditingEvent(null);
    setEditingTask(null);
  }

  function openNewRoutine() {
    setEditingRoutine(null);
    setRoutineSheetOpen(true);
  }

  function openEditRoutine(routine: Routine) {
    setEditingRoutine(routine);
    setRoutineSheetOpen(true);
  }

  function closeRoutineSheet() {
    setRoutineSheetOpen(false);
    setEditingRoutine(null);
  }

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
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            onAdd={() => openAdd("event")}
            onToggleTask={(id) => void store.toggleTask(id)}
            onEditTask={openEditTask}
            onDeleteTask={(id) => void store.deleteTask(id)}
            onEditEvent={openEditEvent}
            onDeleteEvent={(id) => void store.deleteEvent(id)}
            onReload={store.refresh}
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
            onEditTask={openEditTask}
            onDeleteTask={(id) => void store.deleteTask(id)}
          />
        )}
        {activeView === "settings" && (
          <SettingsView
            routines={store.data.routines}
            onAddRoutine={openNewRoutine}
            onEditRoutine={openEditRoutine}
            onSetRoutineActive={(id, active) => void store.setRoutineActive(id, active)}
            onDeleteRoutine={(id) => void store.deleteRoutine(id)}
          />
        )}
      </section>

      <div className="mobile-nav-wrap">
        <Navigation activeView={activeView} onChange={setActiveView} />
      </div>

      {sheetOpen && (
        <AddItemSheet
          open
          initialKind={initialKind}
          event={editingEvent}
          task={editingTask}
          onClose={closeItemSheet}
          onAddEvent={store.addEvent}
          onUpdateEvent={store.updateEvent}
          onAddTask={store.addTask}
          onUpdateTask={store.updateTask}
        />
      )}

      {routineSheetOpen && (
        <RoutineSheet
          open
          routine={editingRoutine}
          onClose={closeRoutineSheet}
          onSave={(input) =>
            editingRoutine
              ? store.updateRoutine(editingRoutine.id, input)
              : store.addRoutine(input)
          }
        />
      )}
    </main>
  );
}
