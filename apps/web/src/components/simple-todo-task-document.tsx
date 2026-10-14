"use client";

import type { Task } from "@lifeos/core";
import type { DragEvent } from "react";
import type { TodoCourseSection } from "@/lib/todos/simple-todo-persistence";
import type { TodoList } from "@/lib/todos/simple-todo-model";
import {
  SimpleTodoTaskList,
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
  selectedList: TodoList;
  activeLabel: string;
  showAllLists: boolean;
  draggingId: string | null;
  onFocusList(list: TodoList): void;
  onMoveTask(draggedId: string, targetList: TodoList, beforeId?: string): Promise<void>;
  taskListProps: TaskListSharedProps;
}

export function SimpleTodoTaskDocument({
  personalTasks,
  personalGroups,
  courseGroups,
  selectedList,
  activeLabel,
  showAllLists,
  draggingId,
  onFocusList,
  onMoveTask,
  taskListProps,
}: SimpleTodoTaskDocumentProps) {
  const dropInto = (event: DragEvent<HTMLElement>, list: TodoList) => {
    event.preventDefault();
    const id = draggingId ?? event.dataTransfer.getData("text/plain");
    if (id) void onMoveTask(id, list);
  };

  const groups = [
    { name: "Personal", list: "personal" as TodoList, items: personalTasks },
    ...personalGroups,
    ...courseGroups.map(({ course, list, items }) => ({ name: course.code, list, items })),
  ].filter(group => group.items.length > 0 && (showAllLists || selectedList === group.list));

  return (
    <main className={`${styles.document} ${styles.tasksDocument}`} aria-label="Tasks">
      {groups.length === 0 && <p className={styles.completedEmpty}>{showAllLists ? "Nothing to do. Add a task above." : `No tasks in ${activeLabel}.`}</p>}
      {groups.map(({ name, list, items }) => (
        <section
          className={styles.section}
          key={list}
          aria-label={`${name} list`}
          onDragOver={event => { if (draggingId) event.preventDefault(); }}
          onDrop={event => dropInto(event, list)}
        >
          <h2 className={styles.groupHeading}>
            <button className={styles.listHeading} type="button" onClick={() => onFocusList(list)}>{name}</button>
          </h2>
          <SimpleTodoTaskList items={items} list={list} {...taskListProps} />
        </section>
      ))}
    </main>
  );
}
