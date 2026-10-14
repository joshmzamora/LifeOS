"use client";

/**
 * One composer for all lists; preserve per-list drafts, multiline input and unsaved suffix after errors.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */

import { useId, useRef, useState } from "react";
import { submitTodoDraft, todoDraftTitles } from "@/lib/todos/todo-draft";
import { simpleTodoViewStyles as styles } from "@/components/lifeos-style-classes";

interface TodoTaskComposerProps {
  label: string;
  create(title: string): Promise<void>;
  inputRef(node: HTMLTextAreaElement | null): void;
  destination?: {
    value: string;
    options: { value: string; label: string }[];
    onChange(value: string): void;
  };
}

export function TodoTaskComposer({ label, create, inputRef, destination }: TodoTaskComposerProps) {
  const errorId = useId();
  const draftKey = destination?.value ?? label;
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const draft = drafts[draftKey] ?? "";
  const error = errors[draftKey] ?? null;
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const input = useRef<HTMLTextAreaElement | null>(null);
  const count = todoDraftTitles(draft).length;

  async function submit() {
    if (submitting.current || count === 0) return;
    submitting.current = true;
    setBusy(true);
    setErrors(current => ({ ...current, [draftKey]: null }));
    try {
      const result = await submitTodoDraft(draft, create);
      setDrafts(current => ({ ...current, [draftKey]: result.remaining }));
      setErrors(current => ({ ...current, [draftKey]: result.error }));
    } catch (error) {
      setErrors(current => ({ ...current, [draftKey]: error instanceof Error ? error.message : "Could not add tasks." }));
    } finally {
      submitting.current = false;
      setBusy(false);
      requestAnimationFrame(() => input.current?.focus());
    }
  }

  return (
    <div className={styles.composer}>
      <form className={styles.addRow} onSubmit={event => { event.preventDefault(); void submit(); }} aria-label={`Add tasks to ${label}`}>
        {destination && <select className={styles.destination} aria-label="Task list" value={destination.value} disabled={busy} onChange={event => destination.onChange(event.target.value)}>
          {destination.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>}
        <textarea
          ref={node => { input.current = node; inputRef(node); }}
          value={draft}
          rows={Math.min(6, Math.max(1, draft.split("\n").length))}
          disabled={busy}
          onChange={event => { setDrafts(current => ({ ...current, [draftKey]: event.target.value })); setErrors(current => ({ ...current, [draftKey]: null })); }}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void submit();
            }
          }}
          placeholder="Add a task…"
          aria-label={`Add task to ${label}`}
          aria-describedby={error ? errorId : undefined}
          aria-invalid={Boolean(error)}
        />
        <button type="submit" disabled={busy || count === 0} aria-label={count > 1 ? `Add ${count} tasks to ${label}` : `Add task to ${label}`}>
          {busy ? "Adding…" : count > 1 ? `Add ${count}` : "Add"}
        </button>
      </form>
      {error && <p className={styles.composerError} id={errorId} role="alert">{error}</p>}
    </div>
  );
}
