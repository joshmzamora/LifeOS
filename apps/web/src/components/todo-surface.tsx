"use client";

import type { ApplyLifeChangeProposalResponse, LifeChangeProposal } from "@lifeos/commands";
import type { Task } from "@lifeos/core";
import { AlertCircle, RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AddItemSheet } from "@/components/add-item-sheet";
import { LIFEOS_CORE_VIEW_CHANGED_EVENT } from "@/components/navigation";
import { TodoView } from "@/components/todo-view";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import { DEFAULT_PREFERENCES, loadPreferences, type LifeOSPreferences } from "@/lib/preferences/preferences";

function activeCoreView(): string | undefined {
  return document.documentElement.dataset.lifeosActiveView;
}

export function TodoSurface() {
  const store = useLifeOSStore();
  const refresh = store.refresh;
  const toggleStoreTask = store.toggleTask;
  const deleteStoreTask = store.deleteTask;
  const undoStoreChange = store.undoChangeSet;
  const [workspace, setWorkspace] = useState<HTMLElement | null>(null);
  const [active, setActive] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [preferences] = useState<LifeOSPreferences>(() =>
    typeof window === "undefined" ? DEFAULT_PREFERENCES : loadPreferences(window.localStorage));
  const [receipt, setReceipt] = useState<ApplyLifeChangeProposalResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [undoing, setUndoing] = useState(false);
  const wasActive = useRef(false);

  useEffect(() => {
    let frame = 0;
    const root = document.documentElement;
    const sync = () => {
      frame = 0;
      const nextWorkspace = document.querySelector<HTMLElement>(".workspace");
      setWorkspace((current) => current === nextWorkspace ? current : nextWorkspace);
      const nextActive = activeCoreView() === "todo";
      setActive(nextActive);
      if (nextActive) {
        root.dataset.lifeosTodoView = "true";
        if (!wasActive.current) void refresh();
      } else {
        delete root.dataset.lifeosTodoView;
        if (wasActive.current) {
          // Other LifeOS surfaces keep their own store instance. The existing
          // resume refresh hook makes this a lightweight cross-surface sync.
          window.dispatchEvent(new Event("pageshow"));
        }
      }
      wasActive.current = nextActive;
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(sync);
    };

    const workspaceObserver = new MutationObserver(schedule);
    workspaceObserver.observe(document.body, { childList: true, subtree: true });
    window.addEventListener(LIFEOS_CORE_VIEW_CHANGED_EVENT, schedule);
    schedule();
    return () => {
      workspaceObserver.disconnect();
      window.removeEventListener(LIFEOS_CORE_VIEW_CHANGED_EVENT, schedule);
      if (frame) window.cancelAnimationFrame(frame);
      delete root.dataset.lifeosTodoView;
    };
  }, [refresh]);

  const openAdd = useCallback(() => {
    setEditingTask(null);
    setSheetOpen(true);
    setError(null);
  }, []);

  const openEdit = useCallback((id: string) => {
    const task = store.data.tasks.find((item) => item.id === id);
    if (!task) return;
    setEditingTask(task);
    setSheetOpen(true);
    setError(null);
  }, [store.data.tasks]);

  const applyMutation = useCallback(async (
    action: () => Promise<ApplyLifeChangeProposalResponse>,
    fallback: string,
  ) => {
    setError(null);
    try {
      const result = await action();
      setReceipt(result);
      return result;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : fallback);
      throw cause;
    }
  }, []);

  const toggleTask = useCallback((id: string) => {
    void applyMutation(() => toggleStoreTask(id), "LifeOS couldn’t update that task.").catch(() => undefined);
  }, [applyMutation, toggleStoreTask]);

  const deleteTask = useCallback(async (id: string) => {
    await applyMutation(() => deleteStoreTask(id), "LifeOS couldn’t delete that task.");
  }, [applyMutation, deleteStoreTask]);

  const proposalApplied = useCallback((result: ApplyLifeChangeProposalResponse) => {
    setReceipt(result);
    setError(null);
    setSheetOpen(false);
    setEditingTask(null);
  }, []);

  const undo = useCallback(async () => {
    if (!receipt || undoing) return;
    setUndoing(true);
    setError(null);
    try {
      await undoStoreChange(receipt.changeSetId);
      setReceipt(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "LifeOS couldn’t undo that change.");
    } finally {
      setUndoing(false);
    }
  }, [receipt, undoStoreChange, undoing]);

  if (!workspace || !active) return null;

  const surface = (
    <>
      {receipt && (
        <div className="change-receipt" role="status" data-todo-receipt="true">
          <span>{receipt.summary}</span>
          <button type="button" onClick={() => void undo()} disabled={undoing}>
            <RotateCcw aria-hidden="true" size={14} /> {undoing ? "Undoing…" : "Undo"}
          </button>
          <button type="button" className="change-receipt-close" onClick={() => setReceipt(null)} aria-label="Dismiss">
            <X aria-hidden="true" size={15} />
          </button>
        </div>
      )}
      {error && (
        <div className="error-banner" role="alert" data-todo-error="true">
          <AlertCircle aria-hidden="true" size={15} /> {error}
        </div>
      )}
      <TodoView
        tasks={store.data.tasks}
        workSessions={store.data.workSessions}
        onAdd={openAdd}
        onToggleTask={toggleTask}
        onEditTask={openEdit}
        onDeleteTask={deleteTask}
      />
    </>
  );

  return (
    <>
      {createPortal(surface, workspace)}
      {sheetOpen && (
        <AddItemSheet
          open
          initialKind="task"
          editingEvent={null}
          editingTask={editingTask}
          onClose={() => {
            setSheetOpen(false);
            setEditingTask(null);
          }}
          onProposeEvent={store.proposeEvent}
          onProposeTask={(input, requestedOutcome): Promise<LifeChangeProposal> =>
            store.proposeTask(input, requestedOutcome, new Date(), preferences)}
          onProposeTaskUpdate={store.proposeTaskUpdate}
          onApplyProposal={store.applyLifeChangeProposal}
          onProposalApplied={proposalApplied}
          onDeleteTask={editingTask ? () => deleteTask(editingTask.id) : undefined}
        />
      )}
    </>
  );
}
