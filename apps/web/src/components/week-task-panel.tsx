"use client";

import type { LifeOSSnapshot } from "@lifeos/core";
import { ArrowRight, Check, ListTodo, Plus } from "lucide-react";
import { taskCalendarLabel } from "@/lib/planning/week-view-presentation";
import { weekViewStyles as styles } from "@/components/lifeos-style-classes";

export type WeekTaskPanelFilter = "selected" | "overdue" | "unscheduled";

interface WeekTaskPanelProps {
  selectedDay: Date;
  filter: WeekTaskPanelFilter;
  onFilterChange(filter: WeekTaskPanelFilter): void;
  tasks: LifeOSSnapshot["tasks"];
  openTaskCount: number;
  plannedTaskIds: Set<string>;
  now: Date;
  savingTaskId: string | null;
  onAddTask?(): void;
  onCompleteTask(id: string): Promise<void>;
  onEditTask?(id: string): void;
  onOpenTasks?(): void;
}

export function WeekTaskPanel({
  selectedDay,
  filter,
  onFilterChange,
  tasks,
  openTaskCount,
  plannedTaskIds,
  now,
  savingTaskId,
  onAddTask,
  onCompleteTask,
  onEditTask,
  onOpenTasks,
}: WeekTaskPanelProps) {
  return (
    <aside className={styles.taskPanel} aria-label="Tasks synced with To Do">
      <header className={styles.taskPanelHeader}>
        <div><span><ListTodo aria-hidden="true" size={15} /> Live with To Do</span><h2>Tasks</h2></div>
        {onAddTask && <button type="button" onClick={onAddTask}><Plus aria-hidden="true" size={15} /> Task</button>}
      </header>

      <div className={styles.taskPanelFilters} role="tablist" aria-label="Task context">
        <button type="button" role="tab" aria-selected={filter === "selected"} data-active={filter === "selected" || undefined} onClick={() => onFilterChange("selected")}>
          {selectedDay.toLocaleDateString("en", { weekday: "short", day: "numeric" })}
        </button>
        <button type="button" role="tab" aria-selected={filter === "overdue"} data-active={filter === "overdue" || undefined} onClick={() => onFilterChange("overdue")}>Overdue</button>
        <button type="button" role="tab" aria-selected={filter === "unscheduled"} data-active={filter === "unscheduled" || undefined} onClick={() => onFilterChange("unscheduled")}>Unscheduled</button>
      </div>

      <p className={styles.taskPanelIntro}>
        {filter === "selected"
          ? `Tasks due ${selectedDay.toLocaleDateString("en", { weekday: "long", month: "short", day: "numeric" })}.`
          : filter === "overdue"
            ? "Past-due tasks that still need attention."
            : "Open tasks without a due date yet."}
      </p>

      {tasks.length === 0 ? (
        <div className={styles.taskPanelEmpty}><Check aria-hidden="true" size={18} /><strong>Nothing here</strong><span>Switch task context or open To Do for the full list.</span></div>
      ) : (
        <ul className={styles.taskPanelList}>
          {tasks.slice(0, 6).map((task) => {
            const dueLabel = taskCalendarLabel(task, now);
            const overdue = dueLabel === "Overdue";
            return (
              <li key={task.id} data-overdue={overdue || undefined} data-calendar-task="true">
                <button type="button" className={styles.taskCheck} disabled={savingTaskId === task.id} onClick={() => void onCompleteTask(task.id)} aria-label={`Mark ${task.title} complete`}>
                  {savingTaskId === task.id ? <span aria-hidden="true">···</span> : <Check aria-hidden="true" size={13} />}
                </button>
                <button type="button" className={styles.taskPanelTask} onClick={() => onEditTask?.(task.id)}>
                  <strong>{task.title}</strong>
                  <span>{dueLabel}{plannedTaskIds.has(task.id) ? " · Planned" : task.estimatedMinutes ? ` · ${task.estimatedMinutes} min` : ""}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {openTaskCount > 0 && onOpenTasks && (
        <button type="button" className={styles.taskPanelFooter} onClick={onOpenTasks}>
          <span>{openTaskCount > 6 ? `View all ${openTaskCount} tasks` : "Open To Do"}</span>
          <ArrowRight aria-hidden="true" size={15} />
        </button>
      )}
    </aside>
  );
}
