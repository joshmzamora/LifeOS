"use client";

/**
 * Inline task entry shared by class lists; preserve drafts, multiline paste and unsaved suffix after errors.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */

import { useEffect, useId, useRef, useState } from "react";
import { submitTodoDraft, todoDraftTitles } from "@/lib/todos/todo-draft";
import { simpleTodoViewStyles as styles } from "@/components/lifeos-style-classes";

interface TodoTaskComposerProps {
  label: string;
  create(title: string): Promise<void>;
  inputRef(node: HTMLTextAreaElement | null): void;
  destination?: { value: string };
  appearance?: "inline" | "bar";
  active?: boolean;
}

export function TodoTaskComposer({ label, create, inputRef, destination, appearance = "bar", active = true }: TodoTaskComposerProps) {
  const errorId = useId();
  const draftKey = destination?.value ?? label;
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const draft = drafts[draftKey] ?? "";
  const error = errors[draftKey] ?? null;
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const input = useRef<HTMLTextAreaElement | null>(null);
  const currentDestination = useRef(draftKey);
  useEffect(() => { currentDestination.current = draftKey; }, [draftKey]);
  const activeRef = useRef(active);
  useEffect(() => { activeRef.current = active; }, [active]);
  const count = todoDraftTitles(draft).length;

  async function submit() {
    if (submitting.current || count === 0) return;
    submitting.current = true;
    const submittedTo = draftKey;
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
      // A save can finish after the user filters lists, opens Completed or visits Track.
      // Only restore typing focus while this destination is still visible.
      requestAnimationFrame(() => {
        if (currentDestination.current !== submittedTo || !activeRef.current) return;
        if (document.activeElement !== document.body && document.activeElement !== input.current) return;
        input.current?.focus();
      });
    }
  }

  return (
    <div className={`${styles.composer}${appearance === "inline" ? " todo-inline-entry" : ""}`}>
      <form className={styles.addRow} data-has-draft={appearance === "inline" && (count > 0 || busy) ? "true" : undefined} onSubmit={event => { event.preventDefault(); void submit(); }} aria-label={`Add tasks to ${label}`}>
        <textarea
          ref={node => { input.current = node; inputRef(node); }}
          value={draft}
          rows={Math.min(6, Math.max(1, draft.split("\n").length))}
          enterKeyHint="done"
          disabled={busy}
          onChange={event => { setDrafts(current => ({ ...current, [draftKey]: event.target.value })); setErrors(current => ({ ...current, [draftKey]: null })); }}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void submit();
            }
          }}
          placeholder={appearance === "inline" ? "Write a task…" : "Add a task…"}
          aria-label={`Add task to ${label}`}
          aria-describedby={error ? errorId : undefined}
          aria-invalid={Boolean(error)}
        />
        {(appearance !== "inline" || count > 0 || busy) && (
          <button
            className={appearance === "inline" ? "todo-inline-save" : undefined}
            type="submit"
            disabled={busy || count === 0}
            aria-label={count > 1 ? `Add ${count} tasks to ${label}` : `Add task to ${label}`}
          >
            {busy ? "Adding…" : count > 1 ? `Add ${count}` : "Add"}
          </button>
        )}
      </form>
      {error && <p className={styles.composerError} id={errorId} role="alert">{error}</p>}
    </div>
  );
}
