"use client";

import type { Task } from "@lifeos/core";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { TodoList } from "@/lib/todos/simple-todo-model";
import { simpleTodoViewStyles as styles } from "@/components/lifeos-style-classes";

interface TodoTaskActionsProps {
  task: Task;
  list: TodoList;
  options: { value: TodoList; label: string }[];
  onMove(list: TodoList): Promise<void>;
  onDelete(): Promise<void>;
  onClose(): void;
}

/** One tap-accessible action sheet for both phones and desktop. */
export function TodoTaskActions({ task, list, options, onMove, onDelete, onClose }: TodoTaskActionsProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const sheet = dialog.current!;
    sheet.showModal();
    return () => sheet.close();
  }, []);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update this task.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className={styles.taskActions} aria-labelledby="task-actions-title"
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <header><h2 id="task-actions-title">{task.title}</h2><button type="button" aria-label="Close task options" disabled={busy} onClick={onClose}><X size={20} aria-hidden="true" /></button></header>
      {!task.completed && <label>Move to list
        <select aria-label={`Move ${task.title} to list`} value={list} disabled={busy}
          onChange={event => { const target = event.currentTarget.value as TodoList; void run(() => onMove(target)); }}>
          {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>}
      <button className={styles.taskDelete} data-lifeos-task-delete="true" type="button" disabled={busy} onClick={() => void run(onDelete)}>Delete task</button>
      {error && <p role="alert">{error}</p>}
    </dialog>
  );
}
