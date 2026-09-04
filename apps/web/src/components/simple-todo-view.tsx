"use client";

import { Check, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { JOSH_FALL_2026_COURSES } from "@/lib/personalization/josh-courses";
import { hydratePersonalState, queuePersonalStateSync } from "@/lib/storage/personal-state-client";
import styles from "./simple-todo-view.module.css";

type TodoTab = "academic" | "personal";

interface SimpleTodoItem {
  id: string;
  text: string;
  done: boolean;
}

interface SimpleTodoState {
  academic: Record<string, SimpleTodoItem[]>;
  personal: SimpleTodoItem[];
}

const STORAGE_KEY = "lifeos.simple-todo.v1";

function emptyState(): SimpleTodoState {
  return {
    academic: Object.fromEntries(JOSH_FALL_2026_COURSES.map((course) => [course.id, []])),
    personal: [],
  };
}

const EMPTY_TODO_STATE = emptyState();

function subscribeToHydration(): () => void {
  return () => undefined;
}

function normalizeState(value: unknown): SimpleTodoState {
  const fallback = emptyState();
  if (!value || typeof value !== "object" || Array.isArray(value)) return fallback;
  const parsed = value as Partial<SimpleTodoState>;
  const academic = { ...fallback.academic };

  if (parsed.academic && typeof parsed.academic === "object") {
    for (const course of JOSH_FALL_2026_COURSES) {
      const items = parsed.academic[course.id];
      if (Array.isArray(items)) academic[course.id] = items;
    }
  }

  return {
    academic,
    personal: Array.isArray(parsed.personal) ? parsed.personal : [],
  };
}

function loadState(): SimpleTodoState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? normalizeState(JSON.parse(raw) as unknown) : emptyState();
  } catch {
    return emptyState();
  }
}

function makeItem(text: string): SimpleTodoItem {
  return {
    id: crypto.randomUUID(),
    text: text.trim(),
    done: false,
  };
}

export function SimpleTodoView() {
  const [tab, setTab] = useState<TodoTab>("academic");
  const [state, setState] = useState<SimpleTodoState>(() => (
    typeof window === "undefined" ? EMPTY_TODO_STATE : loadState()
  ));
  const hydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  const [cloudReady, setCloudReady] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [personalDraft, setPersonalDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const editRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Local persistence is best effort.
    }
    if (!cloudReady) return;
    const timer = window.setTimeout(() => void queuePersonalStateSync("todos", state), 450);
    return () => window.clearTimeout(timer);
  }, [cloudReady, hydrated, state]);

  useEffect(() => {
    if (!editingId) return;
    editRef.current?.focus();
    editRef.current?.select();
  }, [editingId]);

  useEffect(() => {
    let cancelled = false;
    const refreshFromWorkspace = async () => {
      const local = loadState();
      let hasLocal = false;
      try {
        hasLocal = window.localStorage.getItem(STORAGE_KEY) !== null;
      } catch {
        // Cloud hydration still works when direct local storage checks are blocked.
      }
      try {
        const result = await hydratePersonalState("todos", local, hasLocal);
        if (!cancelled && result.changed) setState(normalizeState(result.payload));
      } catch {
        // To Do stays fully usable from local storage while workspace sync is offline.
      } finally {
        if (!cancelled) setCloudReady(true);
      }
    };
    void refreshFromWorkspace();
    const onFocus = () => void refreshFromWorkspace();
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  const visibleState = hydrated ? state : EMPTY_TODO_STATE;

  function addAcademic(courseId: string) {
    const text = drafts[courseId]?.trim();
    if (!text) return;
    setState((current) => ({
      ...current,
      academic: {
        ...current.academic,
        [courseId]: [...(current.academic[courseId] ?? []), makeItem(text)],
      },
    }));
    setDrafts((current) => ({ ...current, [courseId]: "" }));
  }

  function addPersonal() {
    const text = personalDraft.trim();
    if (!text) return;
    setState((current) => ({ ...current, personal: [...current.personal, makeItem(text)] }));
    setPersonalDraft("");
  }

  function toggleAcademic(courseId: string, itemId: string) {
    setState((current) => ({
      ...current,
      academic: {
        ...current.academic,
        [courseId]: (current.academic[courseId] ?? []).map((item) =>
          item.id === itemId ? { ...item, done: !item.done } : item),
      },
    }));
  }

  function togglePersonal(itemId: string) {
    setState((current) => ({
      ...current,
      personal: current.personal.map((item) => item.id === itemId ? { ...item, done: !item.done } : item),
    }));
  }

  function updateAcademic(courseId: string, itemId: string, text: string) {
    const clean = text.trim();
    setEditingId(null);
    if (!clean) {
      deleteAcademic(courseId, itemId);
      return;
    }
    setState((current) => ({
      ...current,
      academic: {
        ...current.academic,
        [courseId]: (current.academic[courseId] ?? []).map((item) =>
          item.id === itemId ? { ...item, text: clean } : item),
      },
    }));
  }

  function updatePersonal(itemId: string, text: string) {
    const clean = text.trim();
    setEditingId(null);
    if (!clean) {
      deletePersonal(itemId);
      return;
    }
    setState((current) => ({
      ...current,
      personal: current.personal.map((item) => item.id === itemId ? { ...item, text: clean } : item),
    }));
  }

  function deleteAcademic(courseId: string, itemId: string) {
    setState((current) => ({
      ...current,
      academic: {
        ...current.academic,
        [courseId]: (current.academic[courseId] ?? []).filter((item) => item.id !== itemId),
      },
    }));
  }

  function deletePersonal(itemId: string) {
    setState((current) => ({
      ...current,
      personal: current.personal.filter((item) => item.id !== itemId),
    }));
  }

  function renderItem(
    item: SimpleTodoItem,
    onToggle: () => void,
    onUpdate: (text: string) => void,
    onDelete: () => void,
  ) {
    const editing = editingId === item.id;
    return (
      <li className={styles.item} key={item.id} data-done={item.done}>
        <button className={styles.check} type="button" onClick={onToggle} aria-label={item.done ? "Mark incomplete" : "Mark complete"}>
          {item.done ? <Check aria-hidden="true" size={13} strokeWidth={3} /> : null}
        </button>
        {editing ? (
          <input
            ref={editRef}
            className={styles.editInput}
            defaultValue={item.text}
            onBlur={(event) => onUpdate(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") setEditingId(null);
            }}
            aria-label="Edit to do item"
          />
        ) : (
          <button className={styles.itemText} type="button" onClick={() => setEditingId(item.id)}>
            {item.text}
          </button>
        )}
        <button className={styles.delete} type="button" onClick={onDelete} aria-label={`Delete ${item.text}`}>
          <Trash2 aria-hidden="true" size={15} />
        </button>
      </li>
    );
  }

  return (
    <div className={`view ${styles.view}`} data-simple-todo-view="true">
      <header className={styles.header}>
        <h1>To Do</h1>
        <div className={styles.tabs} role="tablist" aria-label="To do lists">
          <button type="button" role="tab" aria-selected={tab === "academic"} data-active={tab === "academic"} onClick={() => setTab("academic")}>
            Academic
          </button>
          <button type="button" role="tab" aria-selected={tab === "personal"} data-active={tab === "personal"} onClick={() => setTab("personal")}>
            Personal
          </button>
        </div>
      </header>

      {tab === "academic" ? (
        <main className={styles.document} role="tabpanel">
          {JOSH_FALL_2026_COURSES.map((course) => {
            const items = visibleState.academic[course.id] ?? [];
            const openItems = items.filter((item) => !item.done);
            const completedItems = items.filter((item) => item.done);
            return (
              <section className={styles.section} key={course.id}>
                <div className={styles.courseHeading}>
                  <h2>{course.code}</h2>
                  {course.title !== course.code ? <span>{course.title}</span> : null}
                </div>
                <ul className={styles.list}>
                  {openItems.map((item) => renderItem(
                    item,
                    () => toggleAcademic(course.id, item.id),
                    (text) => updateAcademic(course.id, item.id, text),
                    () => deleteAcademic(course.id, item.id),
                  ))}
                  <li className={styles.addRow}>
                    <span className={styles.bullet} aria-hidden="true">•</span>
                    <input
                      value={drafts[course.id] ?? ""}
                      onChange={(event) => setDrafts((current) => ({ ...current, [course.id]: event.target.value }))}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") addAcademic(course.id);
                      }}
                      placeholder="Add item"
                      aria-label={`Add to do for ${course.code}`}
                    />
                    <button type="button" onClick={() => addAcademic(course.id)} aria-label={`Add item to ${course.code}`}>
                      <Plus aria-hidden="true" size={16} />
                    </button>
                  </li>
                </ul>
                {completedItems.length > 0 && (
                  <details className={styles.completed}>
                    <summary>Completed <span>{completedItems.length}</span></summary>
                    <ul className={styles.list}>
                      {completedItems.map((item) => renderItem(
                        item,
                        () => toggleAcademic(course.id, item.id),
                        (text) => updateAcademic(course.id, item.id, text),
                        () => deleteAcademic(course.id, item.id),
                      ))}
                    </ul>
                  </details>
                )}
              </section>
            );
          })}
        </main>
      ) : (
        <main className={styles.document} role="tabpanel">
          <section className={styles.section}>
            <div className={styles.personalHeading}>
              <h2>Personal</h2>
            </div>
            <ul className={styles.list}>
              {visibleState.personal.filter((item) => !item.done).map((item) => renderItem(
                item,
                () => togglePersonal(item.id),
                (text) => updatePersonal(item.id, text),
                () => deletePersonal(item.id),
              ))}
              <li className={styles.addRow}>
                <span className={styles.bullet} aria-hidden="true">•</span>
                <input
                  value={personalDraft}
                  onChange={(event) => setPersonalDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") addPersonal();
                  }}
                  placeholder="Add item"
                  aria-label="Add personal to do"
                />
                <button type="button" onClick={addPersonal} aria-label="Add personal item">
                  <Plus aria-hidden="true" size={16} />
                </button>
              </li>
            </ul>
            {visibleState.personal.some((item) => item.done) && (
              <details className={styles.completed}>
                <summary>Completed <span>{visibleState.personal.filter((item) => item.done).length}</span></summary>
                <ul className={styles.list}>
                  {visibleState.personal.filter((item) => item.done).map((item) => renderItem(
                    item,
                    () => togglePersonal(item.id),
                    (text) => updatePersonal(item.id, text),
                    () => deletePersonal(item.id),
                  ))}
                </ul>
              </details>
            )}
          </section>
        </main>
      )}
    </div>
  );
}
