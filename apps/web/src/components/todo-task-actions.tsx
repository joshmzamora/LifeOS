"use client";

import type { ApplyLifeChangeProposalResponse, LifeChangeProposal } from "@lifeos/commands";
import type { Task, WorkSession } from "@lifeos/core";
import { CalendarClock, Check, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatTime, toDateInputValue } from "@/lib/dates/calendar";
import { taskDueFromDateInput } from "@/lib/items/item-form-defaults";
import type { TodoTaskPatch } from "@/lib/storage/shared-todos";
import { personalTodoList, todoHumanNotes, todoDetailNotes, todoSavedList } from "@/lib/todos/simple-todo-model";
import { useSimpleTodoLists } from "@/lib/todos/use-simple-todo-lists";
import { simpleTodoViewStyles as styles } from "@/components/lifeos-style-classes";

interface TodoTaskActionsProps {
  task: Task;
  tasks: Task[];
  sessions: WorkSession[];
  timeFormat: "12-hour" | "24-hour";
  onSave(patch: TodoTaskPatch): Promise<void>;
  onPreview(date: Date): Promise<LifeChangeProposal>;
  onApply(proposalId: string): Promise<ApplyLifeChangeProposalResponse>;
  onToggle(): Promise<void>;
  onDelete(): Promise<void>;
  onOpenCalendar(date: Date): void;
  onClose(): void;
}

const noop = () => {};

/** One detail sheet and task identity from either To Do or Calendar. */
export function TodoTaskActions({ task, tasks, sessions, timeFormat, onSave, onPreview, onApply, onToggle, onDelete, onOpenCalendar, onClose }: TodoTaskActionsProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const openedTask = useRef(task);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [title, setTitle] = useState(task.title);
  const [due, setDue] = useState(task.due ? toDateInputValue(new Date(task.due)) : "");
  const [minutes, setMinutes] = useState(task.estimatedMinutes?.toString() ?? "");
  const [priority, setPriority] = useState(task.priority);
  const [notes, setNotes] = useState(todoHumanNotes(task));
  const [list, setList] = useState(() => todoSavedList(task));
  const [date, setDate] = useState(() => toDateInputValue(new Date()));
  const [proposal, setProposal] = useState<LifeChangeProposal | null>(null);
  const [deleted, setDeleted] = useState(false);
  const { courses, personalLists } = useSimpleTodoLists(tasks, setError, noop);
  const options = [
    { value: "personal", label: "Personal" },
    ...personalLists.map(name => ({ value: personalTodoList(name), label: name })),
    ...courses.map(course => ({ value: "academic:" + course.id, label: course.code })),
  ];
  if (!options.some(option => option.value === list)) options.push({ value: list, label: list || "Saved list" });
  const activeSessions = sessions.filter(session => session.taskId === task.id && (session.status === "planned" || session.status === "in_progress"));

  useEffect(() => {
    const sheet = dialog.current!;
    sheet.showModal();
    return () => sheet.close();
  }, []);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError(null); setNotice(null);
    try { await action(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update this task."); }
    finally { setBusy(false); }
  }

  async function save(onlyIfChanged = false) {
    if (!title.trim()) throw new Error("Give this task a title.");
    const estimate = minutes ? Number(minutes) : null;
    if (estimate !== null && (!Number.isSafeInteger(estimate) || estimate < 1 || estimate > 10080)) throw new Error("Enter a duration from 1 to 10,080 minutes.");
    const initial = openedTask.current;
    const initialDue = initial.due ? toDateInputValue(new Date(initial.due)) : "";
    const currentDue = task.due ? toDateInputValue(new Date(task.due)) : "";
    const initialEstimate = initial.estimatedMinutes?.toString() ?? "";
    const currentEstimate = task.estimatedMinutes?.toString() ?? "";
    const initialList = todoSavedList(initial);
    const currentList = todoSavedList(task);
    const initialNotes = todoHumanNotes(initial);
    const currentNotes = todoHumanNotes(task);
    if (onlyIfChanged
      && title.trim() === initial.title && due === initialDue
      && minutes === initialEstimate && priority === initial.priority
      && list === initialList && notes === initialNotes) return;
    const changes = [
      [title.trim(), initial.title, task.title],
      [due, initialDue, currentDue],
      [minutes, initialEstimate, currentEstimate],
      [priority, initial.priority, task.priority],
      [list, initialList, currentList],
      [notes, initialNotes, currentNotes],
    ];
    if (changes.some(([local, before, latest]) => local !== before && latest !== before && local !== latest)) {
      throw new Error("This task changed on another device. Close and reopen it to review the latest details before saving.");
    }
    // Fresh synced fields win when the user has not changed them in this sheet.
    const chosenList = list === initialList ? currentList : list;
    const chosenNotes = notes === initialNotes ? currentNotes : notes;
    await onSave({
      title: title.trim() === initial.title ? task.title : title.trim(),
      due: due === initialDue ? task.due ?? null : due ? taskDueFromDateInput(due) : null,
      estimatedMinutes: minutes === initialEstimate ? task.estimatedMinutes ?? null : estimate,
      priority: priority === initial.priority ? task.priority : priority,
      notes: todoDetailNotes(task, chosenList, chosenNotes),
    });
  }

  async function preview() {
    if (!minutes) throw new Error("Add an estimated duration to find calendar time.");
    if (!date) throw new Error("Choose a day to schedule this task.");
    await save();
    const result = await onPreview(new Date(date + "T12:00:00"));
    if (result.status !== "ready_for_review") throw new Error(result.clarifications[0]?.question ?? "Check the task details and try again.");
    setProposal(result);
  }

  const blocks = proposal?.preview?.schedule.blocks ?? [];
  return (
    <dialog ref={dialog} className={styles.taskActions} data-task-detail="true" aria-labelledby="task-actions-title"
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <header><div><p className="task-detail-kicker">{deleted ? "Deleted task" : task.completed ? "Completed task" : "Task details"}</p><h2 id="task-actions-title">{deleted ? "Task deleted" : proposal ? "Reserve calendar time" : "Your task"}</h2></div><button type="button" aria-label="Close task options" disabled={busy} onClick={onClose}><X size={20} aria-hidden="true" /></button></header>
      {deleted ? <div className="task-detail-body"><p>{task.title}</p><p>Undo restores this task to its original list.</p><button className="lifeos-action" type="button" disabled={busy} onClick={() => void run(async () => { await onSave({ ...task }); setDeleted(false); setNotice("Task restored."); })}>Undo delete</button></div>
        : proposal ? <div className="task-detail-body">
          <p className="task-detail-summary">{title}</p>
          {blocks.length ? <ul className="task-schedule-preview">{blocks.map(block => <li key={block.id}><CalendarClock size={18} aria-hidden="true" /><div><strong>{new Date(block.start).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</strong><span>{formatTime(new Date(block.start), timeFormat)}–{formatTime(new Date(block.end), timeFormat)}</span></div></li>)}</ul> : <p role="status">No new time was found. Your task is saved; try another day or check its existing sessions.</p>}
          {proposal.preview?.schedule.unscheduled.map(item => <p key={item.entityId} className="task-detail-hint">{item.detail}</p>)}
          <div className="task-detail-footer"><button className="lifeos-action" type="button" disabled={busy} onClick={() => setProposal(null)}>Back to details</button><button className="lifeos-action task-detail-primary" type="button" disabled={busy || !blocks.length} onClick={() => void run(async () => { await onApply(proposal.id); onOpenCalendar(new Date(blocks[0].start)); onClose(); })}>{busy ? "Saving…" : "Reserve time"}</button></div>
        </div> : <form onSubmit={event => { event.preventDefault(); void run(async () => { await save(); setNotice("Task saved."); }); }}>
          <div className="task-detail-body"><label>Title<input disabled={busy} className="lifeos-field" aria-label="Task title" value={title} maxLength={500} onChange={event => setTitle(event.target.value)} required /></label>
            <label>List<select disabled={busy} value={list} aria-label="Task list" onChange={event => setList(event.target.value)}>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
            <div className="task-detail-fields"><label>Due date<input disabled={busy} className="lifeos-field" type="date" aria-label="Task due date" value={due} onInput={event => setDue(event.currentTarget.value)} /></label><label>Minutes<input disabled={busy} className="lifeos-field" type="number" aria-label="Estimated minutes" min={1} max={10080} value={minutes} placeholder="e.g. 30" onChange={event => setMinutes(event.target.value)} /></label></div>
            <label>Priority<select disabled={busy} aria-label="Task priority" value={priority} onChange={event => setPriority(event.target.value as Task["priority"])}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></label>
            <label>Notes<textarea disabled={busy} className="lifeos-field" aria-label="Task notes" value={notes} maxLength={18000} rows={3} onChange={event => setNotes(event.target.value)} /></label>
            {activeSessions.length > 0 && <section className="task-existing-sessions" aria-label="Scheduled work"><h3>On your calendar</h3>{activeSessions.map(session => <button className="lifeos-action" key={session.id} type="button" disabled={busy} onClick={() => { onOpenCalendar(new Date(session.plannedStart)); onClose(); }}>{new Date(session.plannedStart).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} · {formatTime(new Date(session.plannedStart), timeFormat)}</button>)}</section>}
            {!task.completed && <section className="task-schedule-controls" aria-label="Schedule task"><h3>Find time</h3><p className="task-detail-hint">Choose a day. Review the available time before saving.</p><label>Schedule on<input disabled={busy} className="lifeos-field" type="date" aria-label="Schedule on" value={date} min={toDateInputValue(new Date())} onInput={event => setDate(event.currentTarget.value)} /></label><button className="lifeos-action" type="button" disabled={busy} onClick={() => void run(preview)}><CalendarClock size={18} aria-hidden="true" /> Find available time</button></section>}
          </div>
          <div className="task-detail-footer"><button className="lifeos-action" type="button" disabled={busy} onClick={() => void run(async () => { await save(true); await onToggle(); onClose(); })}><Check size={16} aria-hidden="true" />{task.completed ? "Reopen" : "Complete"}</button><button className="lifeos-action task-detail-primary" type="submit" disabled={busy}>{busy ? "Saving…" : "Save details"}</button></div>
          <button className={styles.taskDelete} data-lifeos-task-delete="true" type="button" disabled={busy} onClick={() => void run(async () => { await onDelete(); setDeleted(true); })}>Delete task</button>
        </form>}
      {notice && <p className="task-detail-feedback" role="status">{notice}</p>}{error && <p className="task-detail-feedback" role="alert">{error}</p>}
    </dialog>
  );
}
