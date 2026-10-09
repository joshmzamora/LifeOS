"use client";
import type { WorkSession } from "@lifeos/core";
import { Clock3, Ellipsis, Plus } from "lucide-react";
import { Activity, useEffect, useState } from "react";
import { TodoTaskComposer } from "@/components/todo-task-composer";
import { SimpleTodoTaskDocument } from "@/components/simple-todo-task-document";
import { SimpleTodoTaskList } from "@/components/simple-todo-task-list";
import { TrackerDashboardV2 } from "@/components/tracker-dashboard-v2";
import type { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import {
  todoListMarker,
  todoMatchesFocus,
  type TodoFocusFilter,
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
  const tasks = shared.tasks;
  const [focus, setFocus] = useState<TodoFocusFilter>("all");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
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
    plannedTaskIds,
    onToggleTask,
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
  const filterTasks = (items: typeof tasks) => items.filter(task => todoMatchesFocus(task, focus, now));
  const personalTasks = filterTasks(taskModel.personal);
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
  const personalGroups = personalLists.map((name) => {
    const list = personalTodoList(name);
    return { name, list, items: filterTasks(todoTasksInList(taskModel, list)) };
  });
  const courseGroups = visibleCourses.map((course) => {
    const list = `academic:${course.id}` as TodoList;
    return { course, list, items: filterTasks(taskModel.academic.get(course.id) ?? []) };
  }).filter(group => group.items.length > 0);
  const visibleCount = tasks.filter(task => todoMatchesFocus(task, focus, now)).length;
  const taskListProps = {
    plannedTaskIds,
    completingIds,
    draggingId,
    onToggleTask,
    onDraggingChange: setDraggingId,
    onMoveTask: moveTask,
    onSelectTask: (task: typeof tasks[number]) => onOpenTask(task.id),
  } as const;
  useEffect(() => {
    const openTrack = () => changeTab("daily");
    window.addEventListener("lifeos:open-track", openTrack);
    return () => window.removeEventListener("lifeos:open-track", openTrack);
  }, [changeTab]);
  const saved = shared.status.startsWith("All changes saved");


  return (
    <div className={`view ${styles.view}`} data-simple-todo-view="true" data-active-tab={tab} data-track-visible={sections.track || tab === "daily"}>
      <header className={styles.header}>
        <h1 className="lifeos-page-title">To Do</h1>
        <button className={styles.syncStatus} data-saved={saved} type="button" onClick={() => void shared.retry()} aria-label={`Retry task sync. ${shared.status}`} title={shared.status}><span className={styles.statusDot} aria-hidden="true" /><span role="status">{saved ? "All saved" : shared.status}</span></button>
      </header>

      <div className={`${styles.tabs} lifeos-segmented`} role="tablist" aria-label="To do sections">
        {(["tasks", "completed", "daily"] as const).filter(item => item !== "daily" || sections.track || tab === "daily").map(item => <button key={item} type="button" role="tab" aria-selected={tab === item} data-active={tab === item} onClick={() => changeTab(item)}>{item === "tasks" ? "Tasks" : item === "completed" ? "Completed" : "Track"}</button>)}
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

      {tab === "tasks" && <div className="todo-focus-filters" role="group" aria-label="Task deadlines">
        {(["all", "today", "upcoming", "overdue"] as const).map(value => <button key={value} className="lifeos-action" type="button" aria-pressed={focus === value} onClick={() => { setFocus(value); setShowAllLists(true); }}>{value === "all" ? "All tasks" : value[0].toUpperCase() + value.slice(1)}<span>{tasks.filter(task => todoMatchesFocus(task, value, now)).length}</span></button>)}
      </div>}

      {tab === "tasks" && visibleCount === 0 && <p className="todo-focus-empty" role="status">{focus === "all" ? "No open tasks. Add something to build your week." : focus === "today" ? "Nothing due today." : focus === "overdue" ? "No overdue tasks." : "No upcoming deadlines."}</p>}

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
        <SimpleTodoTaskDocument
          personalTasks={personalTasks}
          personalGroups={personalGroups}
          courseGroups={courseGroups}
          selectedList={selectedList}
          activeLabel={activeLabel}
          showAllLists={showAllLists}
          draggingId={draggingId}
          onFocusList={focusComposer}
          onMoveTask={moveTask}
          taskListProps={taskListProps}
        />
      </Activity>

      {tab === "completed" && (
        <main className={`${styles.document} ${styles.completedDocument}`} role="tabpanel">
          {completedTasks.length > 0
            ? <SimpleTodoTaskList items={completedTasks} {...taskListProps} />
            : <p className={styles.completedEmpty}>Nothing completed yet.</p>}
        </main>
      )}


      {tab === "daily" && <main className={`${styles.document} ${styles.daily}`} role="tabpanel"><div className={styles.dailyIntro}><Clock3 size={17} /><span><strong>Keep this lightweight.</strong> Track only signals that change what you do next.</span></div><TrackerDashboardV2 embedded compact showStudyPanel={false} /></main>}
    </div>
  );
}
