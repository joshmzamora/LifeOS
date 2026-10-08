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
  const selectedItems = selectedList === "personal"
    ? personalTasks
    : personalGroups.find((group) => group.list === selectedList)?.items
      ?? courseGroups.find((group) => group.list === selectedList)?.items
      ?? [];

  const dropInto = (event: DragEvent<HTMLElement>, list: TodoList) => {
    event.preventDefault();
    const id = draggingId ?? event.dataTransfer.getData("text/plain");
    if (id) void onMoveTask(id, list);
  };

  return (
    <main className={`${styles.document} ${styles.tasksDocument}`} role="tabpanel">
      {selectedItems.length === 0 && !showAllLists && <p className={styles.completedEmpty}>No tasks in {activeLabel}.</p>}

      {personalTasks.length > 0 && (showAllLists || selectedList === "personal") && (
        <section
          className={styles.personalSection}
          onDragOver={(event) => { if (draggingId) event.preventDefault(); }}
          onDrop={(event) => dropInto(event, "personal")}
        >
          <div className={styles.groupHeading}>
            <button className={styles.listHeading} type="button" onClick={() => onFocusList("personal")}>Personal</button>
            <small>{personalTasks.length}</small>
          </div>
          <SimpleTodoTaskList items={personalTasks} list="personal" {...taskListProps} />
        </section>
      )}

      {personalGroups.map(({ name, list, items }) => {
        if (items.length === 0 || (!showAllLists && selectedList !== list)) return null;
        return (
          <section
            className={styles.personalSection}
            key={list}
            aria-label={`${name} list`}
            onDragOver={(event) => { if (draggingId) event.preventDefault(); }}
            onDrop={(event) => dropInto(event, list)}
          >
            <div className={styles.groupHeading}>
              <button className={styles.listHeading} type="button" onClick={() => onFocusList(list)}>{name}</button>
              <small>{items.length}</small>
            </div>
            <SimpleTodoTaskList items={items} list={list} {...taskListProps} />
          </section>
        );
      })}

      {courseGroups.length > 0 && (
        <section className={styles.academicBlock}>
          <div className={styles.academicDocument}>
            {courseGroups.map(({ course, list, items }) => {
              const active = selectedList === list;
              return (
                <section
                  key={course.id}
                  className={styles.section}
                  data-active={active}
                  data-empty={items.length === 0}
                  onDragOver={(event) => { if (draggingId) event.preventDefault(); }}
                  onDrop={(event) => dropInto(event, list)}
                >
                  <div className={styles.courseHeadingRow}>
                    <button className={styles.courseHeading} type="button" data-active={active} title={course.title} onClick={() => onFocusList(list)}>
                      <span className={styles.courseLabel}>
                        <strong>{course.code}</strong>
                        {course.title !== course.code ? <small>{course.title}</small> : null}
                      </span>
                      {items.length > 0 ? <span className={styles.sectionCount} aria-label={`${items.length} open tasks`}>{items.length}</span> : null}
                    </button>
                  </div>
                  <div className={styles.nestedList}>
                    <SimpleTodoTaskList items={items} list={list} {...taskListProps} />
                  </div>
                </section>
              );
            })}
          </div>
        </section>
      )}
    </main>
  );
}
