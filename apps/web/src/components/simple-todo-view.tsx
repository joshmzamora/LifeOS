"use client";

/**
 * Owns document-like To Do UI; each class/list has a direct inline checklist entry, without a global quick-add.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */
import { listLoaders, listPress } from "@/lib/navigation/list-preload";
import { useTaskEditorPress } from "./task-editor-press";
import { countUse } from "@/lib/stats/count";
import type { WorkSession } from "@lifeos/core";
import { Clock3, Ellipsis, FileText, Plus } from "lucide-react";
import { Activity, useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { SimpleTodoTaskDocument } from "@/components/simple-todo-task-document";
import { SimpleTodoTaskList, createTaskSearchIndex } from "@/components/simple-todo-task-list";
import type { useSharedTodos } from "@/lib/hooks/use-shared-todos";
import {
  todoListMarker,
  todoOpenSummary,
  todoTasksInList,
  personalTodoList,
  type TodoList,
} from "@/lib/todos/simple-todo-model";
import { useLocalDay } from "@/lib/dates/use-local-day";
import { useOptionalSections } from "@/lib/preferences/use-optional-sections";
import { UnlockList } from "@/components/profile-lock-notice";
import { unlockDevice } from "@/lib/profile-lock/profile-lock-client";
import { useSimpleTodoTaskCreation } from "@/lib/todos/use-simple-todo-task-creation";
import { useSimpleTodoLists } from "@/lib/todos/use-simple-todo-lists";
import { useSimpleTodoTaskActions } from "@/lib/todos/use-simple-todo-task-actions";
import { simpleTodoViewStyles as styles } from "@/components/lifeos-style-classes";

interface SimpleTodoViewProps {
  shared: ReturnType<typeof useSharedTodos>;
  workSessions: WorkSession[];
  onAddDetailed(): void;
  onOpenTask(id: string): void;
  onOpenDocument?(): void;
  trackOpenRequest?: number;
  onTrackRequestHandled?(request: number): void;
}

const MOBILE_LIST_VIEWPORT = "(max-width: 720px), (max-width: 1024px) and (max-height: 500px) and (orientation: landscape)";
const TrackerDashboardV2 = dynamic(() => listLoaders.TrackerDashboardV2().then(module => module.TrackerDashboardV2), {
  loading: () => <p role="status">Loading tracking…</p>,
});

export function SimpleTodoView({ shared, workSessions, onAddDetailed, onOpenTask, onOpenDocument, trackOpenRequest = 0, onTrackRequestHandled }: SimpleTodoViewProps) {
  const { add: addPress } = useTaskEditorPress();
  const { sections } = useOptionalSections();
  const [mobileCompleted, setMobileCompleted] = useState(false);
  const [desktopCompletedOpen, setDesktopCompletedOpen] = useState(false);
  const [desktopCompletedVisited, setDesktopCompletedVisited] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [editingTaskIds, setEditingTaskIds] = useState<Set<string>>(() => new Set());
  const lastHandledTrackRequest = useRef(0);
  const pendingQuickCreateFocus = useRef(false);
  const mobileListMenuRef = useRef<HTMLElement | null>(null);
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
  const searchTerms = useMemo(() => searchQuery.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean), [searchQuery]);
  const searching = searchTerms.length > 0;
  const searchIndex = useMemo(() => searching ? createTaskSearchIndex() : null, [searching]);
  const searchItems = useMemo(() => searchIndex?.(searchTerms), [searchIndex, searchTerms]);
  const completedSearchCount = searchItems && (mobileCompleted || desktopCompletedOpen)
    ? searchItems(completedTasks).length : 0;
  const searchCount = !searchItems || mobileCompleted ? completedSearchCount
    : showAllLists
      ? [personalTasks, ...personalGroups.map(group => group.items), ...courseGroups.map(group => group.items)]
        .reduce((count, group) => count + searchItems(group).length, completedSearchCount)
      : searchItems(todoTasksInList(taskModel, selectedList)).length + completedSearchCount;
  const onEditingChange = useCallback((id: string, editing: boolean) => {
    setEditingTaskIds(current => {
      if (current.has(id) === editing) return current;
      const next = new Set(current);
      if (editing) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const selectTask = useCallback((task: typeof tasks[number]) => onOpenTask(task.id), [onOpenTask]);
  const taskListProps = {
    searchItems,
    completingIds,
    draggingId,
    onToggleTask,
    onRenameTask: renameTask,
    onDraggingChange: setDraggingId,
    onMoveTask: moveTask,
    onSelectTask: selectTask,
    onEditingChange,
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
    const openTrack = () => { countUse("track"); changeTab("daily"); };
    window.addEventListener("lifeos:open-track", openTrack);
    return () => window.removeEventListener("lifeos:open-track", openTrack);
  }, [changeTab]);
  useEffect(() => {
    if (!trackOpenRequest || lastHandledTrackRequest.current === trackOpenRequest) return;
    lastHandledTrackRequest.current = trackOpenRequest;
    countUse("track");
    changeTab("daily");
    onTrackRequestHandled?.(trackOpenRequest);
  }, [trackOpenRequest, changeTab, onTrackRequestHandled]);
  const saved = shared.status.startsWith("All changes saved");
  // Recomputed at local midnight so "due today" never shows yesterday's count.
  const localDay = useLocalDay();
  const dayNow = useMemo(() => new Date(`${localDay}T12:00:00`).getTime(), [localDay]);
  const summary = useMemo(() => todoOpenSummary(tasks, dayNow), [tasks, dayNow]);
  useEffect(() => {
    if (!window.matchMedia?.(MOBILE_LIST_VIEWPORT).matches) return;
    // A newly created or far-right class should be visible in the flat list picker.
    mobileListMenuRef.current?.querySelector<HTMLButtonElement>('button[data-active="true"]')
      ?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [selectedList, showAllLists, mobileCompleted, listOptions.length]);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mobile = window.matchMedia(MOBILE_LIST_VIEWPORT);
    const showOverview = () => {
      if (mobile.matches) return;
      setShowAllLists(true);
      setMobileCompleted(false);
    };
    mobile.addEventListener?.("change", showOverview);
    showOverview();
    return () => mobile.removeEventListener?.("change", showOverview);
  }, [setShowAllLists]);


  return (
    <div className={`view ${styles.view}`} data-simple-todo-view="true" data-active-tab={tab} data-mobile-completed={mobileCompleted || undefined} data-track-visible={sections.track || tab === "daily"}>
      <header className={styles.header}>
        <div className="todo-title-block">
          <h1 className="lifeos-page-title">To Do</h1>
          <p className="todo-summary">
            {summary.open === 0 && shared.locked && !tasks.length ? "Locked" : summary.open === 0 ? "All clear" : `${summary.open} open`}
            {summary.overdue > 0 && <span data-due-state="overdue"> · {summary.overdue} overdue</span>}
            {summary.today > 0 && <span data-due-state="today"> · {summary.today} due today</span>}
          </p>
        </div>
        <button className={styles.syncStatus} data-saved={saved} type="button" onClick={() => void (shared.locked ? unlockDevice().catch((error: Error) => setMessage(error.message)) : shared.retry())} aria-label={shared.locked ? shared.status : `Retry task sync. ${shared.status}`} title={shared.status}><span className={styles.statusDot} aria-hidden="true" /><span role="status">{saved ? "All saved" : shared.status}</span></button>
      </header>

      {shared.locked && !tasks.length && tab !== "daily" && <UnlockList />}

      {tab === "daily" && <button className="lifeos-action" type="button" onClick={() => changeTab("tasks")}>Back to tasks</button>}

      {tab !== "daily" && (
        <nav ref={mobileListMenuRef} className="todo-mobile-menu" aria-label="To do lists">
          <button type="button" aria-pressed={showAllLists && !mobileCompleted} data-active={showAllLists && !mobileCompleted} onClick={() => {
            setActiveList("personal");
            setShowAllLists(true);
            setMobileCompleted(false);
          }}>All</button>
          {listOptions.map((option) => {
            const active = !showAllLists && !mobileCompleted && selectedList === option.value;
            return <button type="button" key={option.value} aria-pressed={active} data-active={active} onClick={() => {
              setActiveList(option.value);
              setShowAllLists(false);
              setMobileCompleted(false);
            }}>{option.label}</button>;
          })}
          <button type="button" aria-pressed={mobileCompleted} data-active={mobileCompleted} onClick={() => setMobileCompleted(true)}>Completed<span aria-hidden="true"> · {completedTasks.length}</span></button>
          <button type="button" className="todo-mobile-new-list" onClick={() => { setMobileCompleted(false); openListComposer(); }}><Plus size={14} aria-hidden="true" /> List</button>
        </nav>
      )}

      {tab !== "daily" && (
        <div className={styles.docToolbar} role="toolbar" aria-label="To do actions">
            <div className={styles.listTools}><button type="button" data-active={showAllLists} aria-pressed={showAllLists} onClick={() => setShowAllLists(true)}>All lists</button><button type="button" onClick={openListComposer}><Plus size={14} /> New list</button></div>
            <details className={styles.moreActions}>
              <summary aria-label="Task options"><Ellipsis size={18} aria-hidden="true" /></summary>
              <div className={styles.actionMenu}>
                <button type="button" {...addPress} onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); onAddDetailed(); }}>Task details</button>
                {sections.track && <button type="button" {...listPress.track} onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); countUse("track"); changeTab("daily"); }}>Track</button>}
                {activeListRemovable && <button type="button" onClick={event => { event.currentTarget.closest("details")?.removeAttribute("open"); removeList(selectedList, activeLabel); }} aria-label={`Remove ${activeLabel}`}>Remove list</button>}
              </div>
            </details>
          </div>
      )}

      {tab !== "daily" && (
        <div role="search" className={styles.search}>
          <input className="lifeos-field" type="search" aria-label="Search tasks" placeholder="Search tasks"
            value={searchQuery} onChange={event => setSearchQuery(event.target.value)} />
          {searchQuery && <button type="button" className="lifeos-action" onClick={() => setSearchQuery("")}>Clear</button>}
          {onOpenDocument && !searchQuery && <button type="button" className="lifeos-action" aria-label="Open document" {...listPress.document} onClick={onOpenDocument}><FileText size={17} aria-hidden="true" /> Document</button>}
          {searchTerms.length > 0 && <span role="status" className={styles.searchCount}>{searchCount === 0 ? "No matches" : `${searchCount} found`}</span>}
        </div>
      )}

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
          dayNow={dayNow}
          selectedList={selectedList}
          searchQuery={mobileCompleted ? "" : searchQuery}
          editingTaskIds={editingTaskIds}
          activeLabel={activeLabel}
          showAllLists={showAllLists}
          tasksVisible={tab !== "daily" && !mobileCompleted}
          draggingId={draggingId}
          onFocusList={list => {
            focusComposer(list);
            if (window.matchMedia?.(MOBILE_LIST_VIEWPORT).matches === false) setShowAllLists(true);
          }}
          onMoveTask={moveTask}
          onCreateTask={(title, list) => onCreateTask({ title, priority: "normal", schedulingType: "flexible", notes: todoListMarker(list) })}
          onEditorRef={(list, node) => { if (list === selectedList) draftInputRef.current = node; }}
          taskListProps={taskListProps}
        />
        {mobileCompleted && <section className="todo-mobile-completed" aria-label="Completed tasks">
          <h2>Completed</h2>
          {completedTasks.length > 0
            ? <SimpleTodoTaskList items={completedTasks} searchQuery={searchQuery} {...taskListProps} />
            : <p className={styles.completedEmpty}>No completed tasks</p>}
        </section>}
        <details className={`${styles.document} ${styles.completedDocument}`} onToggle={event => {
          const open = event.currentTarget.open;
          setDesktopCompletedOpen(open);
          if (open) setDesktopCompletedVisited(true);
        }}>
          <summary>Completed{completedTasks.length > 0 ? ` (${completedTasks.length})` : ""}</summary>
          {desktopCompletedVisited && <Activity mode={desktopCompletedOpen && !mobileCompleted ? "visible" : "hidden"}>
            {completedTasks.length > 0
              ? <SimpleTodoTaskList items={completedTasks} searchQuery={searchQuery} {...taskListProps} />
              : <p className={styles.completedEmpty}>Nothing completed yet.</p>}
          </Activity>}
        </details>
      </Activity>


      {tab === "daily" && <section className={`${styles.document} ${styles.daily}`} aria-label="Daily tracking"><div className={styles.dailyIntro}><Clock3 size={17} /><span><strong>Keep this lightweight.</strong> Track only signals that change what you do next.</span></div><TrackerDashboardV2 embedded compact /></section>}
    </div>
  );
}
