"use client";

import type { Task } from "@lifeos/core";
import type { DragEvent } from "react";
import type { TodoCourseSection } from "@/lib/todos/simple-todo-persistence";
import { todoListPacing, todoListPacingLabel, type TodoList } from "@/lib/todos/simple-todo-model";
import { TodoTaskComposer } from "@/components/todo-task-composer";
import {
  SimpleTodoTaskList,
  taskMatchesFullSearch,
  type SimpleTodoTaskListProps,
} from "@/components/simple-todo-task-list";
import { simpleTodoViewStyles as styles } from "@/components/lifeos-style-classes";

type TaskListSharedProps = Omit<SimpleTodoTaskListProps, "items" | "list">;

interface PersonalGroup {
  name: string;
  list: TodoList;
  items: Task[];
}

interface CourseGroup {
  course: TodoCourseSection;
  list: TodoList;
  items: Task[];
}

interface SimpleTodoTaskDocumentProps {
  personalTasks: Task[];
  personalGroups: PersonalGroup[];
  courseGroups: CourseGroup[];
  /** Day-stable clock (noon of the local day) for due-date pacing. */
  dayNow: number;
  selectedList: TodoList;
  searchQuery: string;
  editingTaskIds: ReadonlySet<string>;
  activeLabel: string;
  showAllLists: boolean;
  tasksVisible: boolean;
  draggingId: string | null;
  onFocusList(list: TodoList): void;
  onMoveTask(draggedId: string, targetList: TodoList, beforeId?: string): Promise<void>;
  taskListProps: TaskListSharedProps;
  onCreateTask(title: string, list: TodoList): Promise<void>;
  onEditorRef(list: TodoList, node: HTMLTextAreaElement | null): void;
}

export function SimpleTodoTaskDocument({
  personalTasks,
  personalGroups,
  courseGroups,
  dayNow,
  selectedList,
  searchQuery,
  editingTaskIds,
  activeLabel,
  showAllLists,
  tasksVisible,
  draggingId,
  onFocusList,
  onMoveTask,
  taskListProps,
  onCreateTask,
  onEditorRef,
}: SimpleTodoTaskDocumentProps) {
  const dropInto = (event: DragEvent<HTMLElement>, list: TodoList) => {
    event.preventDefault();
    const id = draggingId ?? event.dataTransfer.getData("text/plain");
    if (id) void onMoveTask(id, list);
  };

  const searchTerms = searchQuery.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const groups = [
    { name: "Personal", list: "personal" as TodoList, items: personalTasks },
    ...personalGroups,
    ...courseGroups.map(({ course, list, items }) => ({ name: course.code, list, items })),
  ].map(group => ({
    ...group,
    matches: searchTerms.length > 0
      ? group.items.filter(task => taskMatchesFullSearch(task, searchTerms)).length
      : group.items.length,
    hasEditing: editingTaskIds.size > 0 && group.items.some(task => editingTaskIds.has(task.id)),
    // Class cards only: what's overdue and due in the coming week.
    pacing: group.list.startsWith("academic:") ? todoListPacing(group.items, dayNow) : null,
  }));

  return (
    <section className={`${styles.document} ${styles.tasksDocument}`} aria-label="Tasks">
      {groups.length === 0 && <p className={styles.completedEmpty}>{showAllLists ? "Nothing to do. Add a task above." : `No tasks in ${activeLabel}.`}</p>}
      {groups.map(({ name, list, items, matches, hasEditing, pacing }) => (
        <section
          className={styles.section}
          key={list}
          aria-label={`${name} list`}
          data-empty={items.length === 0 || undefined}
          data-list-kind={list.startsWith("academic:") ? "class" : "personal"}
          hidden={(!showAllLists && selectedList !== list) || (searchTerms.length > 0 && !draggingId
            && matches === 0 && !hasEditing
            && (showAllLists || selectedList !== list))}
          onDragOver={event => { if (draggingId) event.preventDefault(); }}
          onDrop={event => dropInto(event, list)}
        >
          <h2 className={styles.groupHeading}>
            <button className={styles.listHeading} type="button" onClick={() => onFocusList(list)}>{name}</button>
            {items.length > 0 && <span className={styles.sectionCount} aria-label={`${items.length} tasks`}>{matches}</span>}
          </h2>
          {pacing && <p className={styles.pacing} data-overdue={pacing.overdue > 0 || undefined}>{todoListPacingLabel(pacing, dayNow)}</p>}
          {(showAllLists || selectedList === list || hasEditing) && (
            <SimpleTodoTaskList items={items} list={list} searchQuery={searchQuery} {...taskListProps} />
          )}
          <TodoTaskComposer
            appearance="inline"
            label={name}
            destination={{ value: list }}
            active={tasksVisible && (showAllLists || selectedList === list)}
            inputRef={node => onEditorRef(list, node)}
            create={title => onCreateTask(title, list)}
          />
        </section>
      ))}
    </section>
  );
}
