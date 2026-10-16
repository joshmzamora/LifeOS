"use client";

import type { Event as LifeOSEvent, Routine, Task } from "@lifeos/core";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  clearEditorRecoveryState,
  readEditorRecoveryState,
  writeEditorRecoveryState,
} from "@/lib/pwa/editor-recovery";

type EditingItem =
  | { kind: "event"; item: LifeOSEvent }
  | { kind: "task"; item: Task }
  | null;

export type CalendarAddPreset = { start: Date; end?: Date } | null;

interface LifeOSEditorSource {
  loading: boolean;
  events: LifeOSEvent[];
  tasks: Task[];
  routines: Routine[];
}

export function useLifeOSEditors({ loading, events, tasks, routines }: LifeOSEditorSource) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [initialKind, setInitialKind] = useState<"event" | "task">("event");
  const [editingItem, setEditingItem] = useState<EditingItem>(null);
  const [calendarAddPreset, setCalendarAddPreset] = useState<CalendarAddPreset>(null);
  const [routineSheetOpen, setRoutineSheetOpen] = useState(false);
  const [editingRoutine, setEditingRoutine] = useState<Routine | null>(null);
  const restoredRecovery = useRef(false);

  useEffect(() => {
    if (loading || restoredRecovery.current) return;
    const frame = window.requestAnimationFrame(() => {
      if (restoredRecovery.current) return;
      restoredRecovery.current = true;
      const recovery = readEditorRecoveryState();
      if (!recovery) return;

      if (recovery.type === "item") {
        setInitialKind(recovery.kind);
        if (!recovery.editingId) {
          setEditingItem(null);
          setSheetOpen(true);
          return;
        }

        if (recovery.kind === "event") {
          const item = events.find((event) => event.id === recovery.editingId);
          if (item) {
            setEditingItem({ kind: "event", item });
            setSheetOpen(true);
            return;
          }
        } else {
          const item = tasks.find((task) => task.id === recovery.editingId);
          if (item) {
            setEditingItem({ kind: "task", item });
            setSheetOpen(true);
            return;
          }
        }

        clearEditorRecoveryState();
        return;
      }

      if (!recovery.editingId) {
        setEditingRoutine(null);
        setRoutineSheetOpen(true);
        return;
      }

      const routine = routines.find((item) => item.id === recovery.editingId);
      if (routine) {
        setEditingRoutine(routine);
        setRoutineSheetOpen(true);
      } else {
        clearEditorRecoveryState();
      }
    });

    return () => window.cancelAnimationFrame(frame);
  }, [events, loading, routines, tasks]);

  const openAdd = useCallback((kind: "event" | "task" = "event", preset: CalendarAddPreset = null) => {
    setEditingItem(null);
    setCalendarAddPreset(preset);
    setInitialKind(kind);
    setSheetOpen(true);
    writeEditorRecoveryState({ type: "item", kind });
  }, []);

  const openEditEvent = useCallback((id: string) => {
    const event = events.find((item) => item.id === id);
    if (!event) return;
    setCalendarAddPreset(null);
    setEditingItem({ kind: "event", item: event });
    setInitialKind("event");
    setSheetOpen(true);
    writeEditorRecoveryState({ type: "item", kind: "event", editingId: id });
  }, [events]);

  const openEditTask = useCallback((id: string) => {
    const task = tasks.find((item) => item.id === id);
    if (!task) return;
    setCalendarAddPreset(null);
    setEditingItem({ kind: "task", item: task });
    setInitialKind("task");
    setSheetOpen(true);
    writeEditorRecoveryState({ type: "item", kind: "task", editingId: id });
  }, [tasks]);

  const closeItemSheet = useCallback(() => {
    clearEditorRecoveryState();
    setSheetOpen(false);
    setEditingItem(null);
    setCalendarAddPreset(null);
  }, []);

  const openNewRoutine = useCallback(() => {
    setEditingRoutine(null);
    setRoutineSheetOpen(true);
    writeEditorRecoveryState({ type: "routine" });
  }, []);

  const openEditRoutine = useCallback((routine: Routine) => {
    setEditingRoutine(routine);
    setRoutineSheetOpen(true);
    writeEditorRecoveryState({ type: "routine", editingId: routine.id });
  }, []);

  const closeRoutineSheet = useCallback(() => {
    clearEditorRecoveryState();
    setRoutineSheetOpen(false);
    setEditingRoutine(null);
  }, []);

  return {
    sheetOpen,
    initialKind,
    editingEvent: editingItem?.kind === "event" ? editingItem.item : null,
    editingTask: editingItem?.kind === "task" ? editingItem.item : null,
    calendarAddPreset,
    routineSheetOpen,
    editingRoutine,
    openAdd,
    openEditEvent,
    openEditTask,
    closeItemSheet,
    openNewRoutine,
    openEditRoutine,
    closeRoutineSheet,
  };
}
