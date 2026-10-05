"use client";

import { useId, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { submitTodoDraft, todoDraftTitles } from "@/lib/todos/todo-draft";
import styles from "./simple-todo-view.module.css";

interface TodoTaskComposerProps {
  label: string;
  create(title: string): Promise<void>;
  inputRef(node: HTMLTextAreaElement | null): void;
  onFocus(): void;
}

export function TodoTaskComposer({ label, create, inputRef, onFocus }: TodoTaskComposerProps) {
  const hintId = useId();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);
  const input = useRef<HTMLTextAreaElement | null>(null);
  const count = todoDraftTitles(draft).length;

  async function submit() {
    if (submitting.current || count === 0) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await submitTodoDraft(draft, create);
      setDraft(result.remaining);
      setError(result.error);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not add tasks.");
    } finally {
      submitting.current = false;
      setBusy(false);
      requestAnimationFrame(() => input.current?.focus());
    }
  }

  return (
    <div className={styles.composer}>
      <form className={styles.addRow} onSubmit={event => { event.preventDefault(); void submit(); }} aria-label={`Add tasks to ${label}`}>
        <span className={styles.bullet} aria-hidden="true"><Plus size={14} /></span>
        <textarea
          ref={node => { input.current = node; inputRef(node); }}
          value={draft}
          rows={Math.min(6, Math.max(1, draft.split("\n").length))}
          disabled={busy}
          onFocus={onFocus}
          onChange={event => { setDraft(event.target.value); setError(null); }}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void submit();
            }
          }}
          placeholder="Add a task or paste several…"
          aria-label={`Add task to ${label}`}
          aria-describedby={hintId}
          aria-invalid={Boolean(error)}
        />
        <button type="submit" disabled={busy || count === 0} aria-label={count > 1 ? `Add ${count} tasks to ${label}` : `Add task to ${label}`}>
          {busy ? "Adding…" : count > 1 ? `Add ${count}` : "Add"}
        </button>
      </form>
      <small className={styles.composerHint} id={hintId}>Enter to add · Shift+Enter for another task</small>
      {error && <p className={styles.composerError} role="alert">{error}</p>}
    </div>
  );
}
