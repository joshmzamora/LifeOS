"use client";

/** Josh's Google Docs To Do entry; previously saved LifeOS tasks remain read-only and recoverable. */
import type { Task } from "@lifeos/core";
import { ExternalLink } from "lucide-react";
import { JOSH_FALL_2026_COURSES } from "@/lib/personalization/josh-courses";
import { personalTodoListName, todoSavedList } from "@/lib/todos/simple-todo-model";

export const JOSH_TODO_GOOGLE_DOC_URL = "https://docs.google.com/document/d/1Ev-05688srq9PeooGp5OkBfBHrNJ99p3TTm8-aLpZjY/edit?usp=drivesdk";

function savedTaskGroup(task: Task): string {
  const list = todoSavedList(task);
  if (list === "personal") return "Personal";
  if (list.startsWith("personal:")) return personalTodoListName(list as `personal:${string}`);
  if (list.startsWith("academic:")) {
    const id = list.slice("academic:".length);
    return JOSH_FALL_2026_COURSES.find(course => course.id === id)?.code ?? id;
  }
  // Keep unknown markers recognizable instead of reassigning them to Personal.
  return list;
}

export function GoogleDocsTodoView({ tasks }: { tasks: Task[] }) {
  const groups = new Map<string, Task[]>();
  for (const task of tasks) {
    const group = savedTaskGroup(task);
    groups.set(group, [...(groups.get(group) ?? []), task]);
  }
  return (
    <div className="view todo-google-doc-view" data-google-doc-todo="true">
      <h1 className="lifeos-page-title">To Do</h1>
      <a className="lifeos-action todo-google-doc-open" href={JOSH_TODO_GOOGLE_DOC_URL} target="_blank" rel="noopener noreferrer">
        Open To Do in Google Docs <ExternalLink size={16} aria-hidden="true" />
      </a>
      <p className="todo-google-doc-hint">Write and check off tasks directly in Google Docs. Edits there do not automatically sync back into LifeOS.</p>
      <details className="todo-google-doc-archive">
        <summary>Previously saved LifeOS tasks ({tasks.length})</summary>
        {groups.size === 0 ? <p>No earlier LifeOS tasks found.</p> : [...groups.entries()].map(([group, items]) => (
          <section key={group} aria-label={`${group} saved tasks`}>
            <h2>{group}</h2>
            <ul>{items.map(task => <li key={task.id} data-completed={task.completed ? "true" : undefined}>{task.title}{task.completed ? " ✓" : ""}</li>)}</ul>
          </section>
        ))}
      </details>
    </div>
  );
}
