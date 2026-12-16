"use client";

import type { Task } from "@lifeos/core";
import { useCallback, useEffect, useRef } from "react";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import type { NewTaskInput } from "@/lib/hooks/use-lifeos-store";
import type { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import { hasTodoImportMarker, markTodoImported } from "@/lib/todos/todo-local-store";
import {
  TODO_LEGACY_ID_PREFIX,
  todoListMarker,
} from "@/lib/todos/simple-todo-model";
import {
  legacyTodoCandidates,
  readLegacyTodoState,
} from "@/lib/todos/simple-todo-persistence";

type TodoMutation = ReturnType<typeof useSharedTodos>["mutate"];

function legacyTodoId(input: NewTaskInput): string | null {
  const marker = input.notes
    ?.split("\n")
    .find(line => line.startsWith(TODO_LEGACY_ID_PREFIX));
  return marker?.slice(TODO_LEGACY_ID_PREFIX.length) ?? null;
}

export function useSimpleTodoTaskCreation(tasks: Task[], mutate: TodoMutation) {
  const migrated = useRef(new Set<string>());

  const createTask = useCallback(async (input: NewTaskInput, completed = false) => {
    const legacyId = legacyTodoId(input);
    const taskId = legacyId ? `legacy:${legacyId}` : crypto.randomUUID();
    await mutate(legacyId ? "import" : "create", taskId, { ...input, completed });
  }, [mutate]);

  useEffect(() => {
    const storage = profileLocalStorage();
    const legacy = readLegacyTodoState(storage);
    if (!legacy) return;

    const pending = legacyTodoCandidates(legacy).filter(({ item }) =>
      !migrated.current.has(item.id)
      // Once queued, an item missing from the list was deleted; don't offer it again.
      && !hasTodoImportMarker(storage, `legacy:${item.id}`)
      && !tasks.some(task => task.notes?.includes(`${TODO_LEGACY_ID_PREFIX}${item.id}`)));

    if (pending.length === 0) return;

    let cancelled = false;
    const migrate = async () => {
      for (const { item, list } of pending) {
        if (cancelled) return;

        migrated.current.add(item.id);
        try {
          await createTask({
            title: item.text,
            priority: "normal",
            schedulingType: "flexible",
            notes: `${todoListMarker(list)}\n${TODO_LEGACY_ID_PREFIX}${item.id}`,
          }, item.done);
          markTodoImported(storage, `legacy:${item.id}`);
        } catch {
          // One unsaveable item must not hold back the others; it stays in the old list to retry.
          migrated.current.delete(item.id);
        }
      }
    };

    void migrate();
    return () => { cancelled = true; };
  }, [createTask, tasks]);

  return createTask;
}
