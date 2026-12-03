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
