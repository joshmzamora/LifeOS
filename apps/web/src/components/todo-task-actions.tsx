"use client";

import type { ApplyLifeChangeProposalResponse, LifeChangeProposal } from "@lifeos/commands";
import type { Task, WorkSession } from "@lifeos/core";
import { CalendarClock, Check, X } from "lucide-react";
import { useRef, useState } from "react";
import { ModalSheet } from "@/components/modal-sheet";
import { formatTime, toDateInputValue } from "@/lib/dates/calendar";
import { taskDueFromDateInput } from "@/lib/items/item-form-defaults";
import type { TodoTaskPatch } from "@/lib/storage/shared-todos";
import { personalTodoList, todoHumanNotes, todoDetailNotes, todoDueTime, todoSavedList, type TodoNotesPart } from "@/lib/todos/simple-todo-model";
import { useSimpleTodoLists } from "@/lib/todos/use-simple-todo-lists";
import { simpleTodoViewStyles as styles } from "@/components/lifeos-style-classes";
import { sheetSaved } from "@/lib/pwa/sheet-motion";

interface TodoTaskActionsProps {
  task: Task;
  /** No longer in the list; `task` is how it last looked. */
  missing?: boolean;
  tasks: Task[];
  sessions: WorkSession[];
  timeFormat: "12-hour" | "24-hour";
  onSave(patch: TodoTaskPatch, notesParts?: TodoNotesPart[]): Promise<void>;
  onPreview(date: Date, details: Pick<Task, "title" | "due" | "estimatedMinutes" | "priority">): Promise<LifeChangeProposal>;
  onApply(proposalId: string): Promise<ApplyLifeChangeProposalResponse>;
  onToggle(): Promise<void>;
  onDelete(): Promise<void>;
  onClose(): void;
}

const noop = () => {};

function dueDate(task: Task): string {
  const due = todoDueTime(task);
  return due === null ? "" : toDateInputValue(new Date(due));
}

function savedDetails(task: Task) {
  return {
    title: task.title,
    due: dueDate(task),
    minutes: task.estimatedMinutes?.toString() ?? "",
    priority: task.priority,
    list: todoSavedList(task),
    notes: todoHumanNotes(task),
  };
}

/** One detail sheet and task identity from either To Do or Calendar. */
export function TodoTaskActions({ task, missing = false, tasks, sessions, timeFormat, onSave, onPreview, onApply, onToggle, onDelete, onClose }: TodoTaskActionsProps) {
  const header = useRef<HTMLElement>(null);
  // What the fields held when the sheet opened or last saved, to tell edits made
  // here from edits made on another device.
  const [initial, setInitial] = useState(() => savedDetails(task));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [title, setTitle] = useState(task.title);
  const [due, setDue] = useState(() => dueDate(task));
  const [minutes, setMinutes] = useState(task.estimatedMinutes?.toString() ?? "");
  const [priority, setPriority] = useState(task.priority);
  const [notes, setNotes] = useState(todoHumanNotes(task));
  const [list, setList] = useState(() => todoSavedList(task));
  const [date, setDate] = useState(() => toDateInputValue(new Date()));
  const [proposal, setProposal] = useState<LifeChangeProposal | null>(null);
  const [deleted, setDeleted] = useState(false);
  const [asking, setAsking] = useState(false);
  const deletedElsewhere = missing && !deleted;
  const { courses, personalLists } = useSimpleTodoLists(tasks, setError, noop);
  const options = [
    { value: "personal", label: "Personal" },
    ...personalLists.map(name => ({ value: personalTodoList(name), label: name })),
    ...courses.map(course => ({ value: "academic:" + course.id, label: course.code })),
  ];
  if (!options.some(option => option.value === list)) options.push({ value: list, label: list || "Saved list" });
  const activeSessions = sessions.filter(session => session.taskId === task.id && (session.status === "planned" || session.status === "in_progress"));

  const local = { title: title.trim(), due, minutes: minutes && String(Number(minutes)), priority, list, notes: notes.trim() };
  const edited = (Object.keys(local) as (keyof typeof local)[]).filter(key => local[key] !== initial[key]);

  /** Close, a tap outside and Escape: typed changes are never dropped without asking. */
  function close() {
    if (asking) setAsking(false);
    else if (!deleted && edited.length > 0) { setNotice(null); setAsking(true); }
    else onClose();
  }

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
    const current = savedDetails(task);
    if (onlyIfChanged && edited.length === 0) return;
    const changed = new Set(edited);
    if (!deletedElsewhere && edited.some(key => current[key] !== initial[key] && local[key] !== current[key])) {
      throw new Error("This task changed on another device. Close and reopen it to review the latest details before saving.");
    }
    // Send only those edits: the saved copy here can be stale while offline, and
    // resending an untouched field would revert another device's change to it.
    const notesParts: TodoNotesPart[] = [...(changed.has("list") ? ["list" as const] : []), ...(changed.has("notes") ? ["text" as const] : [])];
    await onSave({
      // Bringing a task back sends all of it: the server no longer has the rest.
      ...(deletedElsewhere ? task : {}),
      ...(changed.has("title") ? { title: local.title } : {}),
      ...(changed.has("due") ? { due: due ? taskDueFromDateInput(due) : null } : {}),
      ...(changed.has("minutes") ? { estimatedMinutes: estimate } : {}),
      ...(changed.has("priority") ? { priority } : {}),
      ...(notesParts.length
        ? { notes: todoDetailNotes(task, changed.has("list") ? list : current.list, changed.has("notes") ? notes : current.notes) } : {}),
    }, notesParts);
    setInitial(local);
    const sheet = header.current?.closest("dialog");
    if (sheet) sheetSaved(sheet);
  }

  async function preview() {
    if (!minutes) throw new Error("Add an estimated duration to find calendar time.");
    if (!date) throw new Error("Choose a day to schedule this task.");
    await save();
    // `task` is still the copy from before this save, so pass what the fields hold now.
    const result = await onPreview(new Date(date + "T12:00:00"), {
      title: title.trim(),
      estimatedMinutes: Number(minutes),
      priority,
      ...(due ? { due: due === savedDetails(task).due ? task.due : taskDueFromDateInput(due) } : {}),
    });
    if (result.status !== "ready_for_review") throw new Error(result.clarifications[0]?.question ?? "Check the task details and try again.");
    setProposal(result);
  }

  const heading = deleted ? "Task deleted" : asking ? "Save your changes?" : proposal ? "Reserve calendar time" : "Your task";
  const blocks = proposal?.preview?.schedule.blocks ?? [];
  return (
    <ModalSheet className={styles.taskActions} label={heading} busy={busy} onClose={close}>
      <header ref={header}><div><p className="task-detail-kicker">{deleted || deletedElsewhere ? "Deleted task" : task.completed ? "Completed task" : "Task details"}</p><h2>{heading}</h2></div><button type="button" aria-label="Close task options" disabled={busy} onClick={close}><X size={20} aria-hidden="true" /></button></header>
      {deleted ? <div className="task-detail-body"><p>{task.title}</p><p>Undo restores this task to its original list.</p><button className="lifeos-action" type="button" disabled={busy} onClick={() => void run(async () => { await onSave({ ...task }); setDeleted(false); setNotice("Task restored."); })}>Undo delete</button></div>
        : asking ? <div className="task-detail-body">
          <p>{deletedElsewhere ? "This task was deleted on another device. Saving puts it back with your changes." : "You changed this task and haven’t saved it."}</p>
          <div className="task-detail-footer"><button className="lifeos-action" type="button" disabled={busy} onClick={onClose}>Discard</button><button className="lifeos-action" type="button" autoFocus disabled={busy} onClick={() => setAsking(false)}>Keep editing</button><button className="lifeos-action task-detail-primary" type="button" disabled={busy} onClick={() => { setAsking(false); void run(async () => { await save(); onClose(); }); }}>Save</button></div>
        </div>
        : proposal ? <div className="task-detail-body">
          <p className="task-detail-summary">{title}</p>
          {blocks.length ? <ul className="task-schedule-preview">{blocks.map(block => <li key={block.id}><CalendarClock size={18} aria-hidden="true" /><div><strong>{new Date(block.start).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</strong><span>{formatTime(new Date(block.start), timeFormat)}–{formatTime(new Date(block.end), timeFormat)}</span></div></li>)}</ul> : <p role="status">No new time was found. Your task is saved; try another day or check its existing sessions.</p>}
          {proposal.preview?.schedule.unscheduled.map(item => <p key={item.entityId} className="task-detail-hint">{item.detail}</p>)}
          <div className="task-detail-footer"><button className="lifeos-action" type="button" disabled={busy} onClick={() => setProposal(null)}>Back to details</button><button className="lifeos-action task-detail-primary" type="button" disabled={busy || !blocks.length} onClick={() => void run(async () => { await onApply(proposal.id); onClose(); })}>{busy ? "Saving…" : "Reserve time"}</button></div>
        </div> : <form data-sheet-edited={edited.length ? "" : undefined} onSubmit={event => { event.preventDefault(); void run(async () => { await save(); setNotice(deletedElsewhere ? "Task restored." : "Task saved."); }); }}>
          <div className="task-detail-body">{deletedElsewhere && <p role="status">This task was deleted on another device. You can still put it back.</p>}<label>Title<input disabled={busy} className="lifeos-field" aria-label="Task title" value={title} maxLength={500} onChange={event => setTitle(event.target.value)} required /></label>
            <label>List<select disabled={busy} value={list} aria-label="Task list" onChange={event => setList(event.target.value)}>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
            <div className="task-detail-fields"><label>Due date<input disabled={busy} className="lifeos-field" type="date" aria-label="Task due date" value={due} onInput={event => setDue(event.currentTarget.value)} /></label><label>Minutes<input disabled={busy} className="lifeos-field" type="number" inputMode="numeric" aria-label="Estimated minutes" min={1} max={10080} value={minutes} placeholder="e.g. 30" onChange={event => setMinutes(event.target.value)} /></label></div>
            <label>Priority<select disabled={busy} aria-label="Task priority" value={priority} onChange={event => setPriority(event.target.value as Task["priority"])}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></select></label>
            <label>Notes<textarea disabled={busy} className="lifeos-field" aria-label="Task notes" value={notes} maxLength={18000} rows={3} onChange={event => setNotes(event.target.value)} /></label>
            {activeSessions.length > 0 && <section className="task-existing-sessions" aria-label="Scheduled work"><h3>Scheduled work</h3>{activeSessions.map(session => <p key={session.id}>{new Date(session.plannedStart).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} · {formatTime(new Date(session.plannedStart), timeFormat)}</p>)}</section>}
            {!task.completed && !deletedElsewhere && <section className="task-schedule-controls" aria-label="Schedule task"><h3>Find time</h3><p className="task-detail-hint">Choose a day. Review the available time before saving.</p><label>Schedule on<input disabled={busy} className="lifeos-field" type="date" aria-label="Schedule on" value={date} min={toDateInputValue(new Date())} onInput={event => setDate(event.currentTarget.value)} /></label><button className="lifeos-action" type="button" disabled={busy} onClick={() => void run(preview)}><CalendarClock size={18} aria-hidden="true" /> Find available time</button></section>}
          </div>
          <div className="task-detail-footer">{!deletedElsewhere && <button className="lifeos-action" type="button" disabled={busy} onClick={() => void run(async () => { await save(true); await onToggle(); onClose(); })}><Check size={16} aria-hidden="true" />{task.completed ? "Reopen" : "Complete"}</button>}<button className="lifeos-action task-detail-primary" type="submit" disabled={busy}>{busy ? "Saving…" : deletedElsewhere ? "Restore task" : "Save details"}</button></div>
          {!deletedElsewhere && <button className={styles.taskDelete} data-lifeos-task-delete="true" type="button" disabled={busy} onClick={() => void run(async () => {
            // First, because the task leaves the list before the delete is acknowledged.
            setDeleted(true);
            try { await onDelete(); } catch (cause) { setDeleted(false); throw cause; }
          })}>Delete task</button>}
        </form>}
      {notice && <p className="task-detail-feedback" role="status">{notice}</p>}{error && <p className="task-detail-feedback" role="alert">{error}</p>}
    </ModalSheet>
  );
}
