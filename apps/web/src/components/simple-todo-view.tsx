"use client";

/**
 * Owns document-like To Do UI; phone menu is flat buttons, no dropdowns, one shared task composer.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */
import type { WorkSession } from "@lifeos/core";
import { Clock3, Ellipsis, Plus } from "lucide-react";
import { Activity, useCallback, useEffect, useRef, useState } from "react";
import { TodoTaskComposer } from "@/components/todo-task-composer";
import { SimpleTodoTaskDocument } from "@/components/simple-todo-task-document";
import { SimpleTodoTaskList } from "@/components/simple-todo-task-list";
import { TrackerDashboardV2 } from "@/components/tracker-dashboard-v2";
import type { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import {
  todoListMarker,
  todoTasksInList,
  personalTodoList,
  type TodoList,
} from "@/lib/todos/simple-todo-model";
import { useOptionalSections } from "@/lib/preferences/use-optional-sections";
import { useSimpleTodoTaskCreation } from "@/lib/todos/use-simple-todo-task-creation";
import { useSimpleTodoLists } from "@/lib/todos/use-simple-todo-lists";
import { useSimpleTodoTaskActions } from "@/lib/todos/use-simple-todo-task-actions";
import { simpleTodoViewStyles as styles } from "@/components/lifeos-style-classes";

interface SimpleTodoViewProps {
  shared: ReturnType<typeof useSharedTodos>;
  workSessions: WorkSession[];
  onAddDetailed(): void;
  onOpenTask(id: string): void;
}

export function SimpleTodoView({ shared, workSessions, onAddDetailed, onOpenTask }: SimpleTodoViewProps) {
  const { sections } = useOptionalSections();
  const [mobileCompleted, setMobileCompleted] = useState(false);
  const pendingQuickCreateFocus = useRef(false);
  const tasks = shared.tasks;
  const mutate = shared.mutate;
  const onCreateTask = useSimpleTodoTaskCreation(tasks, mutate);
  const taskActions = useSimpleTodoTaskActions(tasks, workSessions, mutate);
  const {

    message,
    setMessage,
    undoAvailable,
    clearUndo,
    completingIds,
    draggingId,
    setDraggingId,

    taskModel,
    onToggleTask,
    renameTask,
    undoLastDelete,
    moveTask,
  } = taskActions;
  const todoLists = useSimpleTodoLists(tasks, setMessage, clearUndo);
  const {
    tab,
    changeTab,
    courses,
    customCourses,
    personalLists,
    newListKind,
    setNewListKind,
    activeList,
    setActiveList,
    showAllLists,
    setShowAllLists,
    addingList,
    setAddingList,
    listDraft,
    setListDraft,
    draftInputRef,
    listNameInputRef,
    focusComposer,
    openListComposer,
    addList,
    removeList,
  } = todoLists;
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
  const personalGroups = personalLists.map((name) => {
    const list = personalTodoList(name);
    return { name, list, items: todoTasksInList(taskModel, list) };
  });
  const courseGroups = courses.map((course) => {
    const list = `academic:${course.id}` as TodoList;
    return { course, list, items: taskModel.academic.get(course.id) ?? [] };
  });
  const taskListProps = {
    completingIds,
    draggingId,
    onToggleTask,
    onRenameTask: renameTask,
    onDraggingChange: setDraggingId,
    onMoveTask: moveTask,
    onSelectTask: (task: typeof tasks[number]) => onOpenTask(task.id),
  } as const;
  const focusQuickCreate = useCallback(() => {
    // The header, sidebar, and keyboard shortcut share one list-aware add field.
    setAddingList(false);
    if (tab === "daily" || mobileCompleted) {
      pendingQuickCreateFocus.current = true;
      setMobileCompleted(false);
      if (tab === "daily") changeTab("tasks");
    } else {
      draftInputRef.current?.focus();
    }
  }, [changeTab, draftInputRef, mobileCompleted, setAddingList, tab]);

  useEffect(() => {
    window.addEventListener("lifeos:focus-todo-composer", focusQuickCreate);
    return () => window.removeEventListener("lifeos:focus-todo-composer", focusQuickCreate);
  }, [focusQuickCreate]);

  useEffect(() => {
    if (tab !== "tasks" || mobileCompleted || !pendingQuickCreateFocus.current) return;
    pendingQuickCreateFocus.current = false;
    draftInputRef.current?.focus();
  }, [draftInputRef, mobileCompleted, tab]);

  useEffect(() => {
    const openTrack = () => changeTab("daily");
    window.addEventListener("lifeos:open-track", openTrack);
    return () => window.removeEventListener("lifeos:open-track", openTrack);
  }, [changeTab]);
  const saved = shared.status.startsWith("All changes saved");
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const desktop = window.matchMedia("(min-width: 721px)");
    const showOverview = () => {
      if (!desktop.matches) return;
      setShowAllLists(true);
      setMobileCompleted(false);
    };
    desktop.addEventListener?.("change", showOverview);
    showOverview();
    return () => desktop.removeEventListener?.("change", showOverview);
  }, [setShowAllLists]);


  return (
    <div className={`view ${styles.view}`} data-simple-todo-view="true" data-active-tab={tab} data-mobile-completed={mobileCompleted || undefined} data-track-visible={sections.track || tab === "daily"}>
      <header className={styles.header}>
        <h1 className="lifeos-page-title">To Do</h1>
        <div className="todo-header-actions">
          <button type="button" className="todo-quick-add" onClick={focusQuickCreate}><Plus size={16} aria-hidden="true" /> Add task</button>
          <button className={styles.syncStatus} data-saved={saved} type="button" onClick={() => void shared.retry()} aria-label={`Retry task sync. ${shared.status}`} title={shared.status}><span className={styles.statusDot} aria-hidden="true" /><span role="status">{saved ? "All saved" : shared.status}</span></button>
        </div>
      </header>

      {tab === "daily" && <button className="lifeos-action" type="button" onClick={() => changeTab("tasks")}>Back to tasks</button>}

      {tab !== "daily" && (
        <nav className="todo-mobile-menu" aria-label="To do lists">
          <button type="button" aria-pressed={showAllLists && !mobileCompleted} data-active={showAllLists && !mobileCompleted} onClick={() => {
            setActiveList("personal");
            setShowAllLists(true);
            setMobileCompleted(false);
          }}>All</button>
          {listOptions.map((option) => {
            const count = todoTasksInList(taskModel, option.value).length;
            const active = !showAllLists && !mobileCompleted && selectedList === option.value;
            return <button type="button" key={option.value} aria-pressed={active} data-active={active} onClick={() => {
              setActiveList(option.value);
              setShowAllLists(false);
              setMobileCompleted(false);
            }}>{option.label}<span aria-hidden="true"> · {count}</span></button>;
          })}
          <button type="button" aria-pressed={mobileCompleted} data-active={mobileCompleted} onClick={() => setMobileCompleted(true)}>Completed<span aria-hidden="true"> · {completedTasks.length}</span></button>
          <button type="button" className="todo-mobile-new-list" onClick={openListComposer}><Plus size={14} aria-hidden="true" /> List</button>
        </nav>
      )}

      <Activity mode={tab !== "daily" ? "visible" : "hidden"}>
        <div className={styles.commandBar}
          data-drop-target={Boolean(draggingId)}
          onDragOver={event => { if (draggingId) event.preventDefault(); }}
          onDrop={event => {
            if (!draggingId) return;
            event.preventDefault();
            void moveTask(draggingId, selectedList);
          }}>
          <span className="todo-mobile-composer-target">Add to {activeLabel}</span>
          <TodoTaskComposer
            label={activeLabel}
            destination={{ value: selectedList }}
            inputRef={node => { draftInputRef.current = node; }}
            create={title => onCreateTask({ title, priority: "normal", schedulingType: "flexible", notes: todoListMarker(selectedList) })}
          />
          <div className={styles.docToolbar} role="toolbar" aria-label="To do actions">
            <div className={styles.listTools}><button type="button" data-active={showAllLists} aria-pressed={showAllLists} onClick={() => setShowAllLists(true)}>All lists</button><button type="button" onClick={openListComposer}><Plus size={14} /> New list</button></div>
            <details className={styles.moreActions}>
              <summary aria-label="Task options"><Ellipsis size={18} aria-hidden="true" /></summary>
              <div className={styles.actionMenu}>
                <button type="button" onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); onAddDetailed(); }}>Task details</button>
                {sections.track && <button type="button" onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); changeTab("daily"); }}>Track</button>}
                {activeListRemovable && <button type="button" onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); removeList(selectedList, activeLabel); }} aria-label={`Remove ${activeLabel}`}>Remove list</button>}
              </div>
            </details>
          </div>
        </div>
      </Activity>

      {tab !== "daily" && addingList && (
        <form className={styles.listComposer} onSubmit={event => { event.preventDefault(); addList(); }} aria-label="New to do list">
          <div className="todo-mobile-list-kind" role="group" aria-label="List type">
            <button type="button" aria-pressed={newListKind === "personal"} onClick={() => setNewListKind("personal")}>Personal</button>
            <button type="button" aria-pressed={newListKind === "academic"} onClick={() => setNewListKind("academic")}>Class</button>
          </div>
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

      <Activity mode={tab !== "daily" ? "visible" : "hidden"}>
        <SimpleTodoTaskDocument
          personalTasks={personalTasks}
          personalGroups={personalGroups}
          courseGroups={courseGroups}
          selectedList={selectedList}
          activeLabel={activeLabel}
          showAllLists={showAllLists}
          draggingId={draggingId}
          onFocusList={list => {
            if (window.matchMedia?.("(min-width: 721px)").matches) {
              setShowAllLists(true);
              return;
            }
            focusComposer(list);
          }}
          onMoveTask={moveTask}
          taskListProps={taskListProps}
        />
        {mobileCompleted && <section className="todo-mobile-completed" aria-label="Completed tasks">
          <h2>Completed</h2>
          {completedTasks.length > 0
            ? <SimpleTodoTaskList items={completedTasks} {...taskListProps} />
            : <p className={styles.completedEmpty}>No completed tasks</p>}
        </section>}
        <details className={`${styles.document} ${styles.completedDocument}`}>
          <summary>Completed{completedTasks.length > 0 ? ` (${completedTasks.length})` : ""}</summary>
          {completedTasks.length > 0
            ? <SimpleTodoTaskList items={completedTasks} {...taskListProps} />
            : <p className={styles.completedEmpty}>Nothing completed yet.</p>}
        </details>
      </Activity>


      {tab === "daily" && <section className={`${styles.document} ${styles.daily}`} role="tabpanel"><div className={styles.dailyIntro}><Clock3 size={17} /><span><strong>Keep this lightweight.</strong> Track only signals that change what you do next.</span></div><TrackerDashboardV2 embedded compact showStudyPanel={false} /></section>}
    </div>
  );
}
