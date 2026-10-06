"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { displayDate } from "@/lib/dates/display-date";

import type { Task, WorkSession } from "@lifeos/core";
import { Check, Clock3, Ellipsis, Plus } from "lucide-react";
import { Activity, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TodoTaskActions } from "@/components/todo-task-actions";
import { TodoTaskComposer } from "@/components/todo-task-composer";
import { TrackerDashboardV2 } from "@/components/tracker-dashboard-v2";
import type { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import { loadAcademicWorkspace } from "@/lib/academics/academic-workspace";
import {
  buildTodoTaskModel,
  todoDueState,
  todoDueTime,
  todoListMarker,
  todoPlacedNotes,
  todoTaskList,
  todoTasksInList,
  personalTodoList,
  personalTodoListNames,
  type TodoList,
} from "@/lib/todos/simple-todo-model";
import {
  createCustomTodoCourse,
  readCustomTodoCourses,
  readTodoTab,
  readPersonalTodoLists,
  writePersonalTodoLists,
  writeCustomTodoCourses,
  writeTodoTab,
  type TodoCourseSection,
  type TodoTab,
} from "@/lib/todos/simple-todo-persistence";
import { useSimpleTodoTaskCreation } from "@/lib/todos/use-simple-todo-task-creation";
import styles from "./simple-todo-view.module.css";

interface SimpleTodoViewProps {
  shared: ReturnType<typeof useSharedTodos>;
  workSessions: WorkSession[];
  onAddDetailed(): void;
}

function dueLabel(task: Task): string | null {
  const dueAt = todoDueTime(task);
  if (dueAt === null) return null;
  const due = new Date(dueAt);
  if (todoDueState(task) === "overdue") return "Overdue";
  return displayDate(due);
}

export function SimpleTodoView({ shared, workSessions, onAddDetailed }: SimpleTodoViewProps) {
  const tasks = shared.tasks;
  const mutate = shared.mutate;
  const onCreateTask = useSimpleTodoTaskCreation(tasks, mutate);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [tab, setTab] = useState<TodoTab>("tasks");
  const [savedPersonalLists, setSavedPersonalLists] = useState<string[]>([]);
  const [newListKind, setNewListKind] = useState<"personal" | "academic">("personal");
  const [customCourses, setCustomCourses] = useState<TodoCourseSection[]>([]);
  const [profileCourses, setProfileCourses] = useState<TodoCourseSection[]>([]);
  const [activeList, setActiveList] = useState<TodoList>("personal");
  const [showAllLists, setShowAllLists] = useState(true);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [addingList, setAddingList] = useState(false);
  const [listDraft, setListDraft] = useState("");
  const [notice, setNotice] = useState<{ text: string; transient: boolean } | null>(null);
  const message = notice?.text ?? null;
  const setMessage = useCallback((text: string | null, transient = false) => { setNotice(text ? { text, transient } : null); }, []);
  const [undoDeleteVisible, setUndoDeleteVisible] = useState(false);
  const [completingIds, setCompletingIds] = useState<Set<string>>(() => new Set());
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const deletedTasks = useRef<Task[]>([]);
  const draftInputRef = useRef<HTMLTextAreaElement | null>(null);
  const listNameInputRef = useRef<HTMLInputElement | null>(null);

  const courses = useMemo<TodoCourseSection[]>(() => {
    const known = new Map([...profileCourses, ...customCourses].map(course => [course.id, course]));
    for (const task of tasks) {
      const list = todoTaskList(task);
      if (!list?.startsWith("academic:")) continue;
      const id = list.slice("academic:".length);
      if (!known.has(id)) known.set(id, { id, code: id, title: id });
    }
    return [...known.values()];
  }, [customCourses, profileCourses, tasks]);
  const personalLists = useMemo(() => personalTodoListNames(tasks, savedPersonalLists), [tasks, savedPersonalLists]);

  const tasksById = useMemo(() => new Map(tasks.map(task => [task.id, task])), [tasks]);

  const taskModel = useMemo(() => buildTodoTaskModel(tasks), [tasks]);

  const onToggleTask = useCallback((id: string) => {
    const task = tasksById.get(id);
    if (!task) return;

    if (task.completed) {
      void mutate("update", id, { completed: false }).catch(error => {
        setUndoDeleteVisible(false);
        setMessage(error.message);
      });
      return;
    }

    setCompletingIds(current => {
      if (current.has(id)) return current;
      const next = new Set(current);
      next.add(id);
      return next;
    });

    window.setTimeout(() => {
      void mutate("update", id, { completed: true })
        .catch(error => {
          setUndoDeleteVisible(false);
          setMessage(error.message);
        })
        .finally(() => setCompletingIds(current => {
          const next = new Set(current);
          next.delete(id);
          return next;
        }));
    }, 170);
  }, [mutate, tasksById, setMessage]);

  const onDeleteTask = useCallback(async (id: string, propagate = false) => {
    const task = tasksById.get(id);
    if (!task) return;
    deletedTasks.current.push(task);
    try {
      await mutate("delete", id, {});
      setUndoDeleteVisible(true);
      setMessage(`Deleted “${task.title}”`, true);
    } catch (error) {
      const latest = deletedTasks.current.at(-1);
      if (latest?.id === id) deletedTasks.current.pop();
      setUndoDeleteVisible(false);
      setMessage(error instanceof Error ? error.message : "Could not delete task.");
      if (propagate) throw error;
    }
  }, [mutate, tasksById, setMessage]);

  const undoLastDelete = useCallback(async () => {
    const task = deletedTasks.current.pop();
    if (!task) return;
    try {
      // Re-create with a fresh id so undo never depends on a deleted id being reusable server-side.
      await mutate("create", crypto.randomUUID(), task);
      setUndoDeleteVisible(false);
      setMessage(`Restored “${task.title}”`, true);
    } catch (error) {
      deletedTasks.current.push(task);
      setUndoDeleteVisible(true);
      setMessage(error instanceof Error ? error.message : "Could not restore task.");
    }
  }, [mutate, setMessage]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const storage = profileLocalStorage();
        const savedTab = readTodoTab(storage);
        if (savedTab) {
          setTab(savedTab);
          writeTodoTab(storage, savedTab);
        }
        setCustomCourses(readCustomTodoCourses(storage));
        setSavedPersonalLists(readPersonalTodoLists(storage));
        setProfileCourses(loadAcademicWorkspace(profileLocalStorage()).courses.map(({ id, code, title }) => ({ id, code, title })));
      } catch {
        // Remembering view state is a convenience; To Do still works without local storage.
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (addingList) listNameInputRef.current?.focus();
  }, [addingList]);

  const plannedTaskIds = useMemo(() => new Set(workSessions
    .filter(session => session.status === "planned" || session.status === "in_progress")
    .map(session => session.taskId)), [workSessions]);

  function focusComposer(list: TodoList) {
    setActiveList(list);
    setShowAllLists(false);
    window.requestAnimationFrame(() => draftInputRef.current?.focus());
  }

  async function moveTask(draggedId: string, targetList: TodoList, beforeId?: string, propagate = false) {
    const dragged = tasksById.get(draggedId);
    const sourceList = dragged ? todoTaskList(dragged) : null;
    if (!dragged || !sourceList || dragged.completed) return;

    const sourceItems = todoTasksInList(taskModel, sourceList);
    const targetItems = todoTasksInList(taskModel, targetList);

    const nextSource = sourceItems.filter(task => task.id !== draggedId);
    const nextTarget = sourceList === targetList
      ? [...nextSource]
      : targetItems.filter(task => task.id !== draggedId);
    const insertAt = beforeId ? nextTarget.findIndex(task => task.id === beforeId) : nextTarget.length;
    nextTarget.splice(insertAt < 0 ? nextTarget.length : insertAt, 0, dragged);

    const updates = new Map<string, { task: Task; list: TodoList; order: number }>();
    if (sourceList !== targetList) {
      nextSource.forEach((task, index) => updates.set(task.id, { task, list: sourceList, order: (index + 1) * 1000 }));
    }
    nextTarget.forEach((task, index) => updates.set(task.id, { task, list: targetList, order: (index + 1) * 1000 }));

    try {
      await Promise.all([...updates.values()].map(({ task, list, order }) =>
        mutate("update", task.id, { notes: todoPlacedNotes(task, list, order) })));
    } catch (error) {
      setUndoDeleteVisible(false);
      setMessage(error instanceof Error ? error.message : "Could not move task.");
      if (propagate) throw error;
    } finally {
      setDraggingId(null);
    }
  }

  function changeTab(nextTab: TodoTab) {
    setTab(nextTab);
    try {
      writeTodoTab(profileLocalStorage(), nextTab);
    } catch {
      // Keep navigation responsive even if storage is unavailable.
    }
  }

  function openListComposer() {
    setListDraft("");
    setAddingList(true);
  }

  function addList() {
    const title = listDraft.trim();
    if (!title) return;
    try {
      if (newListKind === "personal" && title.toLowerCase() === "personal") {
        focusComposer("personal");
      } else if (newListKind === "personal") {
        const existing = personalLists.find(name => name.toLowerCase() === title.toLowerCase());
        const name = existing ?? title;
        const next = [...new Set([...personalLists, name])];
        writePersonalTodoLists(profileLocalStorage(), next);
        setSavedPersonalLists(next);
        focusComposer(personalTodoList(name));
      } else {
        const existing = courses.find(course => course.code.toLowerCase() === title.toLowerCase());
        const course = existing ?? createCustomTodoCourse(title);
        if (!existing) {
          const next = [...customCourses, course];
          writeCustomTodoCourses(profileLocalStorage(), next);
          setCustomCourses(next);
        }
        focusComposer(`academic:${course.id}`);
      }
      setListDraft("");
      setAddingList(false);
    } catch (error) {
      setUndoDeleteVisible(false);
      setMessage(error instanceof Error ? error.message : "Could not save this list. Try again.");
    }
  }

  function removeList(list: TodoList, label: string) {
    if (tasks.some(task => todoTaskList(task) === list)) {
      setUndoDeleteVisible(false);
      setMessage(`Move or delete the tasks in ${label} before removing this list.`);
      return;
    }
    try {
      if (list.startsWith("personal:")) {
        const next = personalLists.filter(name => personalTodoList(name) !== list);
        writePersonalTodoLists(profileLocalStorage(), next);
        setSavedPersonalLists(next);
      } else {
        const next = customCourses.filter(course => `academic:${course.id}` !== list);
        writeCustomTodoCourses(profileLocalStorage(), next);
        setCustomCourses(next);
      }
      if (activeList === list) setActiveList("personal");
      setUndoDeleteVisible(false);
      setMessage(`Removed ${label}.`, true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not remove this list.");
    }
  }

  useEffect(() => {
    function handleUndoDelete(event: KeyboardEvent) {
      const isUndo = (event.ctrlKey || event.metaKey)
        && !event.altKey
        && !event.shiftKey
        && (event.key.toLowerCase() === "z" || event.code === "KeyZ");
      if (!isUndo || deletedTasks.current.length === 0) return;
      event.preventDefault();
      event.stopPropagation();
      void undoLastDelete();
    }

    window.addEventListener("keydown", handleUndoDelete, true);
    return () => window.removeEventListener("keydown", handleUndoDelete, true);
  }, [undoLastDelete]);

  useEffect(() => {
    function handleQuickAdd(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key !== "n" && event.key !== "N") return;
      const target = event.target;
      if (target instanceof HTMLElement && target.closest("input, textarea, select, button, [contenteditable='true']")) return;
      if (tab !== "tasks") return;
      event.preventDefault();
      window.requestAnimationFrame(() => draftInputRef.current?.focus());
    }

    window.addEventListener("keydown", handleQuickAdd);
    return () => window.removeEventListener("keydown", handleQuickAdd);
  }, [activeList, tab]);

  function renderTask(task: Task, list?: TodoList) {
    const due = dueLabel(task);
    const planned = plannedTaskIds.has(task.id);
    const dueState = todoDueState(task);
    const metadata = [due, task.priority === "high" ? "High" : null, task.estimatedMinutes ? `${task.estimatedMinutes}m` : null, planned ? "Planned" : null].filter(Boolean).join(" · ");
    return (
      <li
        className={styles.item}
        key={task.id}
        data-done={task.completed}
        data-lifeos-task-row="true"
        data-lifeos-task-completed={task.completed}
        data-completing={completingIds.has(task.id)}
        data-dragging={draggingId === task.id}
        data-editing={editingId === task.id}
        data-due-state={dueState}
        data-priority={task.priority}
        draggable={Boolean(list) && !task.completed && editingId !== task.id}
        onDragStart={event => {
          if (!list) return;
          setDraggingId(task.id);
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", task.id);
        }}
        onDragEnd={() => setDraggingId(null)}
        onDragOver={event => {
          if (!list || !draggingId || draggingId === task.id) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }}
        onDrop={event => {
          if (!list) return;
          event.preventDefault();
          event.stopPropagation();
          const draggedId = draggingId ?? event.dataTransfer.getData("text/plain");
          if (draggedId && draggedId !== task.id) void moveTask(draggedId, list, task.id);
        }}
      >
        <button className={styles.check} data-lifeos-task-toggle="true" type="button" onClick={() => onToggleTask(task.id)} aria-label={task.completed ? "Mark incomplete" : "Mark complete"}>
          {task.completed ? <Check aria-hidden="true" size={12} strokeWidth={3} /> : null}
        </button>
        {editingId === task.id ? <input className={styles.inlineTitle} autoFocus value={editingTitle} maxLength={500} aria-label="Edit task title" onChange={event => setEditingTitle(event.target.value)} onBlur={() => {
          if (editingTitle.trim() && editingTitle.trim() !== task.title) {
            void mutate("update", task.id, { title: editingTitle }).then(() => setEditingId(null)).catch(error => {
              setUndoDeleteVisible(false);
              setMessage(error.message);
            });
          } else setEditingId(null);
        }} onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur(); if (event.key === "Escape") setEditingId(null); }} /> : <button className={styles.itemText} data-lifeos-task-edit="true" type="button" onClick={() => { setEditingId(task.id); setEditingTitle(task.title); }}>
          <span>{task.title}</span>
          {metadata && <small>{metadata}</small>}
        </button>}
        {editingId !== task.id ? (
          <button className={styles.rowOptions} type="button" aria-label={`Options for ${task.title}`} onClick={() => setSelectedTask(task)}>
            <Ellipsis aria-hidden="true" size={18} />
          </button>
        ) : <span className={styles.rowActionSpacer} aria-hidden="true" />}
      </li>
    );
  }

  function renderList(items: Task[], list: TodoList) {
    return <ul className={styles.list}>{items.map(task => renderTask(task, list))}</ul>;
  }

  const personalTasks = taskModel.personal;
  const completedTasks = taskModel.completed;
  const listOptions = [
    { value: "personal" as TodoList, label: "Personal" },
    ...personalLists.map(name => ({ value: personalTodoList(name), label: name })),
    ...courses.map(course => ({ value: `academic:${course.id}` as TodoList, label: course.code })),
  ];
  const selectedList = listOptions.find(option => option.value === activeList)?.value ?? "personal";
  const activeLabel = listOptions.find(option => option.value === selectedList)!.label;
  const activeListRemovable = selectedList.startsWith("personal:") || customCourses.some(course => `academic:${course.id}` === selectedList);
  const visibleCourses = courses.filter(course => (taskModel.academic.get(course.id)?.length ?? 0) > 0 && (showAllLists || selectedList === `academic:${course.id}`));
  const actionsTask = selectedTask ? tasksById.get(selectedTask.id) ?? selectedTask : null;
  useEffect(() => {
    if (!notice?.transient) return;
    const timer = window.setTimeout(() => { setNotice(null); setUndoDeleteVisible(false); }, 8000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const undoAvailable = undoDeleteVisible;
  const saved = shared.status.startsWith("All changes saved");


  return (
    <div className={`view ${styles.view}`} data-simple-todo-view="true" data-active-tab={tab}>
      <header className={styles.header}>
        <h1>To Do</h1>
        <button className={styles.syncStatus} data-saved={saved} type="button" onClick={() => void shared.retry()} aria-label={`Retry task sync. ${shared.status}`} title={shared.status}><span className={styles.statusDot} aria-hidden="true" /><span role="status">{saved ? "All saved" : shared.status}</span></button>
      </header>

      <div className={styles.tabs} role="tablist" aria-label="To do sections">
        {(["tasks", "completed", "daily"] as const).map(item => <button key={item} type="button" role="tab" aria-selected={tab === item} data-active={tab === item} onClick={() => changeTab(item)}>{item === "tasks" ? "Tasks" : item === "completed" ? "Completed" : "Track"}</button>)}
      </div>

      <Activity mode={tab === "tasks" ? "visible" : "hidden"}>
        <div className={styles.commandBar}
          data-drop-target={Boolean(draggingId)}
          onDragOver={event => { if (draggingId) event.preventDefault(); }}
          onDrop={event => {
            if (!draggingId) return;
            event.preventDefault();
            void moveTask(draggingId, selectedList);
          }}>
          <TodoTaskComposer
            label={activeLabel}
            destination={{ value: selectedList, options: listOptions, onChange: value => { setActiveList(value as TodoList); setShowAllLists(false); } }}
            inputRef={node => { draftInputRef.current = node; }}
            create={title => onCreateTask({ title, priority: "normal", schedulingType: "flexible", notes: todoListMarker(selectedList) })}
          />
          <div className={styles.docToolbar} role="toolbar" aria-label="To do actions">
            <div className={styles.listTools}><button type="button" data-active={showAllLists} aria-pressed={showAllLists} onClick={() => setShowAllLists(true)}>All lists</button><button type="button" onClick={openListComposer}><Plus size={14} /> New list</button></div>
            <details className={styles.moreActions}>
              <summary aria-label="Task options"><Ellipsis size={18} aria-hidden="true" /></summary>
              <div className={styles.actionMenu}>
                <button type="button" onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); onAddDetailed(); }}>Task details</button>
                {activeListRemovable && <button type="button" onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); removeList(selectedList, activeLabel); }} aria-label={`Remove ${activeLabel}`}>Remove list</button>}
              </div>
            </details>
          </div>
        </div>
      </Activity>

      {tab === "tasks" && addingList && (
        <form className={styles.listComposer} onSubmit={event => { event.preventDefault(); addList(); }} aria-label="New to do list">
          <select aria-label="List type" value={newListKind} onChange={event => setNewListKind(event.target.value as "personal" | "academic")}>
            <option value="personal">Personal list</option>
            <option value="academic">Class list</option>
          </select>
          <input ref={listNameInputRef} value={listDraft} maxLength={120} onChange={event => setListDraft(event.target.value)} onKeyDown={event => { if (event.key === "Escape") setAddingList(false); }} placeholder="List name" aria-label="New list name" />
          <button type="submit" disabled={!listDraft.trim()}>Create list</button>
          <button type="button" onClick={() => setAddingList(false)}>Cancel</button>
        </form>
      )}

      {message && <div className={styles.message} role="status"><span>{message}</span>{undoAvailable ? <button type="button" onClick={() => void undoLastDelete()}>Undo</button> : null}</div>}

      <Activity mode={tab === "tasks" ? "visible" : "hidden"}>
        <main className={`${styles.document} ${styles.tasksDocument}`} role="tabpanel">
          {todoTasksInList(taskModel, selectedList).length === 0 && !showAllLists && <p className={styles.completedEmpty}>No tasks in {activeLabel}.</p>}
          {personalTasks.length > 0 && (showAllLists || selectedList === "personal") && <section
            className={styles.personalSection}
            onDragOver={event => { if (draggingId) event.preventDefault(); }}
            onDrop={event => {
              event.preventDefault();
              const draggedId = draggingId ?? event.dataTransfer.getData("text/plain");
              if (draggedId) void moveTask(draggedId, "personal");
            }}
          >
            <div className={styles.groupHeading}>
              <button className={styles.listHeading} type="button" onClick={() => focusComposer("personal")}>Personal</button>
              <small>{personalTasks.length}</small>
            </div>
            {renderList(personalTasks, "personal")}
          </section>}

          {personalLists.map(name => {
            const list = personalTodoList(name);
            const items = todoTasksInList(taskModel, list);
            if (items.length === 0 || (!showAllLists && selectedList !== list)) return null;
            return (
              <section className={styles.personalSection} key={list} aria-label={`${name} list`}
                onDragOver={event => { if (draggingId) event.preventDefault(); }}
                onDrop={event => {
                  event.preventDefault();
                  const id = draggingId ?? event.dataTransfer.getData("text/plain");
                  if (id) void moveTask(id, list);
                }}>
                <div className={styles.groupHeading}>
                  <button className={styles.listHeading} type="button" onClick={() => focusComposer(list)}>{name}</button><small>{items.length}</small>
                </div>
                {renderList(items, list)}
              </section>
            );
          })}

          {visibleCourses.length > 0 && <section className={styles.academicBlock}>
            <div className={styles.academicDocument}>
              {visibleCourses.map(course => {
                const list = `academic:${course.id}` as const;
                const courseTasks = taskModel.academic.get(course.id) ?? [];
                const remaining = courseTasks.length;
                const active = activeList === list;
                return (
                  <section
                    key={course.id}
                    className={styles.section}
                    data-active={active}
                    data-empty={remaining === 0}
                    onDragOver={event => { if (draggingId) event.preventDefault(); }}
                    onDrop={event => {
                      event.preventDefault();
                      const draggedId = draggingId ?? event.dataTransfer.getData("text/plain");
                      if (draggedId) void moveTask(draggedId, list);
                    }}
                  >
                    <div className={styles.courseHeadingRow}>
                      <button className={styles.courseHeading} type="button" data-active={active} title={course.title} onClick={() => focusComposer(list)}>
                        <span className={styles.courseLabel}>
                          <strong>{course.code}</strong>
                          {course.title !== course.code ? <small>{course.title}</small> : null}
                        </span>
                        {remaining > 0 ? <span className={styles.sectionCount} aria-label={`${remaining} open tasks`}>{remaining}</span> : null}
                      </button>
                    </div>
                    <div className={styles.nestedList}>
                      {renderList(courseTasks, list)}
                    </div>
                  </section>
                );
              })}
            </div>
          </section>}
        </main>
      </Activity>

      {tab === "completed" && (
        <main className={`${styles.document} ${styles.completedDocument}`} role="tabpanel">
          {completedTasks.length > 0
            ? <ul className={styles.list}>{completedTasks.map(task => renderTask(task))}</ul>
            : <p className={styles.completedEmpty}>Nothing completed yet.</p>}
        </main>
      )}

      {actionsTask && <TodoTaskActions key={actionsTask.id} task={actionsTask} list={todoTaskList(actionsTask) ?? "personal"} options={listOptions}
        onMove={list => moveTask(actionsTask.id, list, undefined, true)} onDelete={() => onDeleteTask(actionsTask.id, true)} onClose={() => setSelectedTask(null)} />}

      {tab === "daily" && <main className={`${styles.document} ${styles.daily}`} role="tabpanel"><div className={styles.dailyIntro}><Clock3 size={17} /><span><strong>Keep this lightweight.</strong> Track only signals that change what you do next.</span></div><TrackerDashboardV2 embedded compact showStudyPanel={false} /></main>}
    </div>
  );
}
