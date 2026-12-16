import { documentTaskSections, importDocumentTasks } from "./todo-document-import";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { documentMatchesRemote, emptyDocumentUpdate, mergeDocumentUpdate, sameUpdate } from "./todo-document";

function replica(update = emptyDocumentUpdate()) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  return doc;
}

describe("To Do document sync", () => {
  it("merges overlapping device edits and accepts a retried update once", () => {
    const one = replica();
    const two = replica();
    const text = (value: string) => { const node = new Y.XmlText(); node.insert(0, value); return node; };
    (one.getXmlFragment("body").get(0) as Y.XmlElement).insert(0, [text("one")]);
    (two.getXmlFragment("body").get(0) as Y.XmlElement).insert(0, [text("two")]);
    const a = Y.encodeStateAsUpdate(one);
    const b = Y.encodeStateAsUpdate(two);
    const merged = mergeDocumentUpdate(a, b);
    expect(sameUpdate(merged, mergeDocumentUpdate(b, a))).toBe(true);
    expect(sameUpdate(merged, mergeDocumentUpdate(merged, b))).toBe(true);
    const body = replica(merged).getXmlFragment("body");
    expect(body.length).toBe(1);
    expect(body.toString()).toContain("one");
    expect(body.toString()).toContain("two");
  });
  it("recognizes acknowledged edits after the server compacts local undo history", () => {
    const doc = replica();
    const text = doc.getText("sample");
    const undo = new Y.UndoManager(text);
    text.insert(0, "draft");
    text.delete(0, 5);
    const remote = mergeDocumentUpdate(emptyDocumentUpdate(), Y.encodeStateAsUpdate(doc));
    expect(documentMatchesRemote(doc, remote, Y.encodeStateVectorFromUpdate(remote))).toBe(true);
    undo.destroy();
  });

  it("replays offline deletions even when clocks are unchanged", () => {
    const doc = replica();
    const title = doc.getText("sample");
    title.insert(0, "physics notes");
    const baseline = Y.encodeStateAsUpdate(doc);
    title.delete(0, 8);
    const merged = mergeDocumentUpdate(baseline, Y.encodeStateAsUpdate(doc, Y.encodeStateVectorFromUpdate(baseline)));
    expect(replica(merged).getText("sample").toString()).toBe("notes");
    expect(() => mergeDocumentUpdate(merged, new Uint8Array([255]))).toThrow();
  });
});

it("imports lists once alongside existing writing and respects later deletions", () => {
  const original = replica();
  const first = original.getXmlFragment("body").get(0) as Y.XmlElement;
  first.insert(0, [new Y.XmlText("Keep this draft")]);
  const groups = [{ name: "Physics", tasks: [{ title: "Lab", notes: "First line\nSecond line", checked: true }] }];
  const migrated = importDocumentTasks(Y.encodeStateAsUpdate(original), groups);
  const loaded = replica(migrated);
  const body = loaded.getXmlFragment("body");
  expect(body.toString()).toContain("Keep this draft");
  expect(body.get(0).toString()).toBe("<paragraph>Keep this draft</paragraph>");
  expect(body.get(1).toString()).toContain("Physics");
  const list = body.get(2) as Y.XmlElement;
  const item = list.get(0) as Y.XmlElement<{ checked: boolean }>;
  expect(item.getAttribute("checked")).toBe(true);
  expect(item.toArray().map(p => p.toString())).toEqual([
    "<paragraph>Lab</paragraph>", "<paragraph>First line</paragraph>", "<paragraph>Second line</paragraph>",
  ]);
  body.delete(1, 2);
  const cleared = Y.encodeStateAsUpdate(loaded);
  expect(importDocumentTasks(cleared, groups)).toBe(cleared);
});

it("imports a due date as the local day the task lists show", () => {
  const originalTimeZone = process.env.TZ;
  process.env.TZ = "America/Chicago";
  try {
    const at = "2026-12-01T12:00:00.000Z";
    const sections = documentTaskSections([{
      id: "lab", title: "Lab report", completed: false, priority: "normal", schedulingType: "flexible",
      due: "2026-12-16T05:59:59.999Z", createdAt: at, updatedAt: at,
    }], []);
    const body = replica(importDocumentTasks(emptyDocumentUpdate(), sections)).getXmlFragment("body").toString();
    expect(body).toContain("Due Dec 15, 2026");
    expect(body).not.toContain("2026-12-16");
  } finally {
    if (originalTimeZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimeZone;
  }
});
