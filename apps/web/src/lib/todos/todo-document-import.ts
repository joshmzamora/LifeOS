import type { Task } from "@lifeos/core";
import * as Y from "yjs";
import { z } from "zod";
import { displayDate } from "../dates/display-date";
import { buildTodoTaskModel, personalTodoListName, todoCourseName, todoDueTime, todoHumanNotes } from "./simple-todo-model";

const sectionsSchema = z.array(z.object({
  name: z.string().min(1),
  tasks: z.array(z.object({ title: z.string(), notes: z.string(), checked: z.boolean(), due: z.string().optional() })).min(1),
})).min(1);
export type DocumentTaskSections = z.infer<typeof sectionsSchema>;
export const TASK_LIST_IMPORT = "imported-task-lists-v1";

export function documentTaskSections(tasks: Task[], courses: { id: string; code: string }[]): DocumentTaskSections {
  const model = buildTodoTaskModel(tasks);
  const groups: [string, Task[]][] = [["Personal", model.personal]];
  for (const [name, items] of model.personalLists) groups.push([personalTodoListName(`personal:${name}`), items]);
  const academic = new Map(courses.map(course => [course.id, course.code]));
  for (const id of model.academic.keys()) if (!academic.has(id)) academic.set(id, todoCourseName(id));
  for (const [id, name] of academic) groups.push([name, model.academic.get(id) ?? []]);
  groups.push(["Completed", model.completed]);
  return groups.filter(([, items]) => items.length).map(([name, items]) => ({
    name,
    tasks: items.map(task => ({
      title: task.title, notes: todoHumanNotes(task), checked: task.completed,
      // Formatted here because only the browser knows the local day; the Worker runs in UTC.
      ...(todoDueTime(task) !== null ? { due: displayDate(new Date(todoDueTime(task)!), new Date(0)) } : {}),
    })),
  }));
}

// Yjs types child insertion with the default XML generic, while the editor schema
// stores real numbers and booleans for heading levels and task completion.
function xmlElement(name: string, attributes: Record<string, string | number | boolean> = {}) {
  const element = new Y.XmlElement(name);
  const typed: Y.XmlElement<typeof attributes> = element;
  for (const [key, value] of Object.entries(attributes)) typed.setAttribute(key, value);
  return element;
}

function textBlock(type: "paragraph" | "heading", text: string) {
  const element = xmlElement(type, type === "heading" ? { level: 2 } : {});
  if (text) element.insert(0, [new Y.XmlText(text)]);
  return element;
}

/** Executed inside the document's write transaction so linked devices import once. */
export function importDocumentTasks(current: Uint8Array, input: unknown) {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, current);
    const meta = doc.getMap("meta");
    if (meta.has(TASK_LIST_IMPORT)) return current;
    const sections = sectionsSchema.parse(input);
    const body = doc.getXmlFragment("body");
    const outline = sections.flatMap(section => {
      const list = new Y.XmlElement("taskList");
      list.insert(0, section.tasks.map(task => {
        const item = xmlElement("taskItem", { checked: task.checked });
        const lines = [task.title, ...(task.notes ? [task.notes] : []), ...(task.due ? [`Due ${task.due}`] : [])];
        item.insert(0, lines.flatMap(line => line.split(/\r?\n/).map(text => textBlock("paragraph", text))));
        return item;
      }));
      return [textBlock("heading", section.name), list];
    });
    // Leave even an empty paragraph intact: an offline client may already be typing in it.
    const first = body.get(0);
    const empty = body.length === 1 && first instanceof Y.XmlElement && first.nodeName === "paragraph" && !first.length;
    doc.transact(() => {
      body.insert(empty ? 0 : body.length, outline);
      meta.set(TASK_LIST_IMPORT, true);
    });
    return Y.encodeStateAsUpdate(doc);
  } finally { doc.destroy(); }
}
