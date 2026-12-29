// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import Collaboration from "@tiptap/extension-collaboration";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import StarterKit from "@tiptap/starter-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { compactUpdate, DOCUMENT_LIMIT_BYTES, emptyDocumentUpdate, mergeDocumentUpdate, sameUpdate } from "./todo-document";

/** Yjs picks device numbers at random and orders ties by them, so they are seeded too. */
const ids = vi.hoisted(() => {
  const state = { next: 1 };
  const { webcrypto } = process.getBuiltinModule("node:crypto");
  Object.defineProperty(webcrypto, "getRandomValues", { value: (array: Uint32Array) => {
    for (let index = 0; index < array.length; index++) array[index] = state.next = Math.imul(state.next, 1664525) + 1013904223 >>> 0;
    return array;
  } });
  return state;
});

/** What the Worker did before it put unseen text back. */
function plainMerge(current: Uint8Array, incoming: Uint8Array) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, current);
  Y.applyUpdate(doc, incoming);
  return Y.encodeStateAsUpdate(doc);
}

class Pod {
  content = emptyDocumentUpdate();
  constructor(private merge = mergeDocumentUpdate) {}
  receive(update: Uint8Array) { return this.content = this.merge(this.content, update); }
  get lines() { return linesOf(this.content); }
}

function linesOf(update: Uint8Array) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  const lines: string[] = [];
  const walk = (type: Y.XmlElement | Y.XmlFragment) => type.toArray().forEach(child => {
    if (child instanceof Y.XmlText) lines.push(child.toDelta().map((part: { insert: string }) => part.insert).join(""));
    else if (child instanceof Y.XmlElement) walk(child);
  });
  walk(doc.getXmlFragment("body"));
  return lines;
}

const opened: Editor[] = [];
afterEach(() => { opened.splice(0).forEach(editor => editor.destroy()); });

class Device {
  readonly doc = new Y.Doc();
  readonly editor: Editor;
  private known: Uint8Array;
  constructor(private pod: Pod) {
    Y.applyUpdate(this.doc, pod.content);
    this.known = Y.encodeStateVectorFromUpdate(pod.content);
    this.editor = new Editor({
      extensions: [
        StarterKit.configure({ undoRedo: false }), TaskList, TaskItem.configure({ nested: true }),
        Collaboration.configure({ document: this.doc, field: "body" }),
      ],
    });
    opened.push(this.editor);
  }
  outgoing() { return Y.encodeStateAsUpdate(this.doc, this.known); }
  accept(update: Uint8Array) {
    this.known = Y.encodeStateVectorFromUpdate(update);
    Y.applyUpdate(this.doc, update, "remote");
  }
  sync() { this.accept(this.pod.receive(this.outgoing())); }
  find(text: string) {
    let at = -1;
    this.editor.state.doc.descendants((node, pos) => {
      if (at < 0 && node.isText && node.text!.includes(text)) at = pos + node.text!.indexOf(text);
    });
    if (at < 0) throw new Error(`"${text}" is not on this device`);
    return at;
  }
  type(text: string, after: string) { this.editor.commands.insertContentAt(this.find(after) + after.length, { type: "text", text }); }
  erase(text: string) { const from = this.find(text); this.editor.commands.deleteRange({ from, to: from + text.length }); }
  restyle(text: string, style: Style) {
    const chain = this.editor.chain().setTextSelection(this.find(text));
    if (style === "heading") chain.toggleHeading({ level: 2 }).run();
    else chain.toggleTaskList().run();
  }
  get lines() { return linesOf(Y.encodeStateAsUpdate(this.doc)); }
}
type Style = "heading" | "checklist";

function devices(pod: Pod, count: number, lines = ["Intro", "Plan", "Outro"]) {
  const first = new Device(pod);
  first.editor.commands.setContent(lines.map(text => ({ type: "paragraph", content: [{ type: "text", text }] })));
  first.sync();
  return [first, ...Array.from({ length: count - 1 }, () => new Device(pod))];
}
const settle = (all: Device[]) => { for (let round = 0; round < 2; round++) all.forEach(device => device.sync()); };
const count = (lines: string[], text: string) => lines.join("\n").split(text).length - 1;

describe.each<Style>(["heading", "checklist"])("restyling a line as a %s while another device writes in it", style => {
  it("keeps the words next to the line when they arrived first", () => {
    const pod = new Pod();
    const [phone, laptop] = devices(pod, 2);
    phone.type(" for Friday", "Plan");
    laptop.restyle("Plan", style);
    phone.sync();
    laptop.sync();
    settle([phone, laptop]);
    for (const lines of [pod.lines, phone.lines, laptop.lines]) expect(lines).toEqual(["Intro", "Plan", " for Friday", "Outro"]);
  });

  it("keeps the words at the end when the line was already gone", () => {
    const pod = new Pod();
    const [phone, laptop] = devices(pod, 2);
    phone.type(" for Friday", "Plan");
    laptop.restyle("Plan", style);
    laptop.sync();
    phone.sync();
    settle([phone, laptop]);
    for (const lines of [pod.lines, phone.lines, laptop.lines]) expect(lines.filter(Boolean)).toEqual(["Intro", "Plan", "Outro", " for Friday"]);
  });

  it.each([["words first", true], ["restyle first", false]])("adds nothing for repeated or late deliveries, %s", (_, wordsFirst) => {
    const pod = new Pod();
    const [phone, laptop] = devices(pod, 2);
    phone.type(" for Friday", "Plan");
    laptop.restyle("Plan", style);
    const words = phone.outgoing();
    const change = laptop.outgoing();
    for (const update of wordsFirst ? [words, change] : [change, words]) pod.receive(update);
    const once = pod.content;
    for (const update of [change, words, words, change, once]) expect(sameUpdate(pod.receive(update), once)).toBe(true);
    phone.type("!", "Friday");
    const later = phone.outgoing();
    pod.receive(later);
    const twice = pod.content;
    for (const update of [words, later, change]) expect(sameUpdate(pod.receive(update), twice)).toBe(true);
    expect(count(pod.lines, " for Friday")).toBe(1);
    expect(count(pod.lines, "!")).toBe(1);
  });

  it.each([["words first", true], ["restyle first", false]])("undo and redo don't repeat text, %s", (_, wordsFirst) => {
    const pod = new Pod();
    const [phone, laptop] = devices(pod, 2);
    phone.type(" for Friday", "Plan");
    laptop.restyle("Plan", style);
    (wordsFirst ? [phone, laptop] : [laptop, phone]).forEach(device => device.sync());
    settle([phone, laptop]);
    for (const step of ["undo", "redo", "undo"] as const) {
      laptop.editor.commands[step]();
      settle([laptop, phone]);
      expect(count(pod.lines, "Plan")).toBe(1);
      expect(count(pod.lines, " for Friday")).toBe(1);
      expect(phone.lines).toEqual(laptop.lines);
    }
  });

  it("an older app only receives an ordinary paragraph, and an older Worker keeps it", () => {
    const pod = new Pod();
    const [phone, laptop] = devices(pod, 2);
    phone.type(" for Friday", "Plan");
    laptop.restyle("Plan", style);
    phone.sync();
    laptop.sync();
    const older = new Pod(plainMerge);
    older.content = pod.content;
    const old = new Device(older);
    expect(old.editor.getText()).toContain(" for Friday");
    old.type(" or Monday", "Friday");
    old.sync();
    expect(older.lines).toEqual(["Intro", "Plan", " for Friday or Monday", "Outro"]);
    pod.receive(older.content);
    expect(pod.lines).toEqual(older.lines);
  });
});

it("returns only the unseen characters, in reading order, across writing sessions", () => {
  const pod = new Pod();
  const [phone, laptop] = devices(pod, 2);
  phone.type(" helo", "Plan");
  // Reopening the app writes as a new session on top of the unsent one.
  const reopened = new Device(pod);
  Y.applyUpdate(reopened.doc, phone.outgoing());
  reopened.type("l", " hel");
  reopened.type(" world", "hello");
  reopened.type("wide ", "hello ");
  reopened.erase("world");
  laptop.restyle("Plan", "heading");
  laptop.sync();
  reopened.sync();
  expect(pod.lines.at(-1)).toBe(" hello wide ");
});

it("puts words from a removed list item after the list", () => {
  const pod = new Pod();
  const [phone] = devices(pod, 1);
  const item = (text: string) => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
  phone.editor.commands.insertContentAt(0, { type: "bulletList", content: ["Milk", "Eggs", "Rice"].map(item) });
  phone.sync();
  const laptop = new Device(pod);
  phone.type(" and bread", "Eggs");
  phone.sync();
  const start = laptop.find("Eggs") - 2;
  laptop.editor.commands.deleteRange({ from: start, to: start + "Eggs".length + 4 });
  laptop.sync();
  settle([phone, laptop]);
  for (const lines of [pod.lines, phone.lines, laptop.lines]) expect(lines).toEqual(["Milk", "Rice", " and bread", "Intro", "Plan", "Outro"]);
});

it("doesn't bring back text that was deleted on purpose", () => {
  const pod = new Pod();
  const [phone, laptop, tablet] = devices(pod, 3);
  phone.type(" for Friday", "Plan");
  phone.sync();
  tablet.sync();
  tablet.erase(" for");
  laptop.restyle("Plan", "heading");
  laptop.sync();
  expect(count(pod.lines, " for Friday")).toBe(1);
  tablet.sync();
  settle([phone, laptop, tablet]);
  for (const device of [phone, laptop, tablet]) expect(device.lines).toEqual(["Intro", "Plan", " Friday", "Outro"]);
  phone.erase(" Friday");
  settle([phone, laptop, tablet]);
  expect(pod.lines.join("")).toBe("IntroPlanOutro");
});

it("deletes a whole line without a trace when its device had seen everything in it", () => {
  const pod = new Pod();
  const [phone, laptop] = devices(pod, 2);
  phone.type(" for Friday", "Plan");
  phone.sync();
  laptop.sync();
  laptop.erase("Plan for Friday");
  laptop.sync();
  settle([phone, laptop]);
  expect(pod.lines.join("")).toBe("IntroOutro");
});

it("keeps one copy when a third device restyles the line after reading the words", () => {
  for (const order of [[0, 1], [1, 0]]) {
    const pod = new Pod();
    const [phone, laptop, tablet] = devices(pod, 3);
    phone.type(" for Friday", "Plan");
    phone.sync();
    tablet.sync();
    tablet.restyle("Plan", "checklist");
    laptop.restyle("Plan", "heading");
    for (const index of order) [laptop, tablet][index].sync();
    settle([phone, laptop, tablet]);
    expect(count(pod.lines, " for Friday")).toBe(1);
    expect(laptop.lines).toEqual(tablet.lines);
  }
});

it("matches a plain merge exactly when no text is at stake", () => {
  const pod = new Pod();
  const [phone, laptop] = devices(pod, 2);
  phone.type(" one", "Intro");
  laptop.type(" two", "Outro");
  laptop.erase("Plan");
  for (const device of [phone, laptop]) {
    const update = device.outgoing();
    expect(sameUpdate(mergeDocumentUpdate(pod.content, update), plainMerge(pod.content, update))).toBe(true);
    device.sync();
  }
  // A document saved before this existed passes through unchanged.
  expect(sameUpdate(mergeDocumentUpdate(pod.content, emptyDocumentUpdate()), pod.content)).toBe(true);
});

it("a document trimmed back under the limit fits again and keeps undo", async () => {
  const pod = new Pod();
  const [phone] = devices(pod, 1);
  const undoStep = () => new Promise(resolve => setTimeout(resolve, 550));
  await undoStep();
  phone.type("x".repeat(2_000_000), "Plan");
  await undoStep();
  phone.erase("x".repeat(2_000_000));
  const known = Y.encodeStateVectorFromUpdate(pod.content);
  expect(phone.outgoing().length).toBeGreaterThan(DOCUMENT_LIMIT_BYTES);
  const compact = compactUpdate(phone.doc, known);
  expect(compact.length).toBeLessThan(10_000);
  expect(sameUpdate(plainMerge(pod.content, compact), plainMerge(pod.content, phone.outgoing()))).toBe(true);
  phone.editor.commands.undo();
  expect(phone.lines[1]).toHaveLength("Plan".length + 2_000_000);
});

/** Two characters found nowhere else, so a word can't be confused with letters shared with its neighbors. */
const word = (number: number) => String.fromCharCode(0x4e00 + number, 0x6e00 + number);

/** Everywhere each word is. A new place means the editor copied it. */
function wordPlaces(doc: Y.Doc) {
  const places = new Map<string, string[]>();
  const walk = (type: Y.XmlFragment | Y.AbstractType<unknown>) => {
    let text = "";
    const at: string[] = [];
    for (let item = type._start; item; item = item.right) {
      if (item.deleted) continue;
      if (item.content instanceof Y.ContentType) walk(item.content.type);
      if (!(item.content instanceof Y.ContentString)) continue;
      const { str } = item.content;
      for (let index = 0; index < str.length; index++) at.push(`${item.id.client}:${item.id.clock + index}`);
      text += str;
    }
    for (const match of text.matchAll(/[\u4e00-\u6dff][\u6e00-\u8dff]/g)) places.set(match[0], [...(places.get(match[0]) ?? []), at[match.index]]);
  };
  walk(doc.getXmlFragment("body"));
  return places;
}

/** Small seeded generator (mulberry32), so a failing case can be run again. */
function random(seed: number) {
  return (below: number) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return Math.floor((((value ^ (value >>> 14)) >>> 0) / 2 ** 32) * below);
  };
}

function randomRun(seed: number, merge = mergeDocumentUpdate) {
  const pick = random(seed);
  ids.next = seed;
  const pod = new Pod(merge);
  let next = 4;
  const all = devices(pod, 4, [0, 1, 2, 3].map(word));
  const typed = new Set([0, 1, 2, 3].map(word));
  const erased = new Set<string>();
  const copies = new Map<string, number>();
  const delivered: Uint8Array[] = [];
  for (let step = 0; step < 60; step++) {
    const device = all[pick(all.length)];
    const before = wordPlaces(device.doc);
    const words = [...before.keys()];
    const known = typed.size;
    const target = words[pick(words.length)];
    const action = pick(20);
    if (action < 7 && target) {
      const text = word(next++);
      if (pick(2)) device.type(text, target);
      else device.editor.commands.insertContentAt(device.find(target), { type: "text", text });
      typed.add(text);
    } else if (action < 8) {
      const text = word(next++);
      device.editor.commands.insertContentAt(device.editor.state.doc.content.size, { type: "paragraph", content: [{ type: "text", text }] });
      typed.add(text);
    } else if (action < 9 && target) device.erase(target);
    else if (action < 12 && target) device.restyle(target, pick(2) ? "heading" : "checklist");
    else if (action < 13 && target) device.editor.chain().setTextSelection(device.find(target)).splitBlock().run();
    else if (action < 14) device.editor.commands[pick(2) ? "undo" : "redo"]();
    else {
      const update = device.outgoing();
      delivered.push(update);
      const reply = pod.receive(update);
      // Sometimes the reply never arrives, or an earlier request turns up again.
      if (pick(4)) device.accept(reply);
      if (!pick(3)) pod.receive(delivered[pick(delivered.length)]);
      continue;
    }
    const after = wordPlaces(device.doc);
    for (const text of before.keys()) if (!after.has(text)) erased.add(text);
    for (const [text, places] of after) {
      const made = places.filter(place => !before.get(text)?.includes(place)).length - (typed.size > known && !before.has(text) ? 1 : 0);
      copies.set(text, (copies.get(text) ?? 0) + made);
    }
  }
  settle(all);
  const settled = pod.content;
  for (const update of delivered) pod.receive(update);
  const problems: string[] = [];
  if (!sameUpdate(settled, pod.content)) problems.push("late deliveries changed the document");
  for (const device of all) {
    if (device.lines.join("\n") !== pod.lines.join("\n")) problems.push("devices differ");
    device.editor.state.doc.check();
  }
  for (const text of typed) {
    const found = count(pod.lines, text);
    const copied = copies.get(text) ?? 0;
    if (!found && !erased.has(text)) problems.push(`${text} lost`);
    // Two devices restyling one line each make a copy, in Yjs itself. Nothing else may repeat a word.
    if (found > (erased.has(text) ? copied : Math.max(1, copied))) problems.push(`${text} appears ${found} times, copied ${copied}`);
  }
  opened.splice(0).forEach(editor => editor.destroy());
  return problems;
}

it("converges without losing or repeating words in random editing", () => {
  let lostBefore = 0;
  for (let seed = 1; seed <= 30; seed++) {
    expect(randomRun(seed), `seed ${seed}`).toEqual([]);
    if (randomRun(seed, plainMerge).some(problem => problem.endsWith("lost"))) lostBefore++;
  }
  // The same runs do lose words without the recovery, so they exercise it.
  expect(lostBefore).toBeGreaterThan(10);
}, 60_000);

function deltasOf(update: Uint8Array) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  const deltas: Array<Array<{ insert: string; attributes?: Record<string, unknown> }>> = [];
  const walk = (type: Y.XmlElement | Y.XmlFragment) => type.toArray().forEach(child => {
    if (child instanceof Y.XmlText) deltas.push(child.toDelta());
    else if (child instanceof Y.XmlElement) walk(child);
  });
  walk(doc.getXmlFragment("body"));
  return deltas;
}

describe.each([["words first", true], ["restyle first", false]])("preserves inline formatting when recovering unseen text (%s)", (_, wordsFirst) => {
  it("keeps bold, italic, and links on recovered paragraphs", () => {
    const pod = new Pod();
    const [phone, laptop] = devices(pod, 2);
    phone.editor.commands.insertContentAt(phone.find("Plan") + "Plan".length, [
      { type: "text", text: " " },
      { type: "text", text: "urgent", marks: [{ type: "bold" }] },
      { type: "text", text: " " },
      { type: "text", text: "note", marks: [{ type: "italic" }] },
      { type: "text", text: " " },
      { type: "text", text: "docs", marks: [{ type: "link", attrs: { href: "https://example.com" } }] },
    ]);
    laptop.restyle("Plan", "heading");
    (wordsFirst ? [phone, laptop] : [laptop, phone]).forEach(device => device.sync());
    settle([phone, laptop]);

    const recovered = deltasOf(pod.content).find(parts => parts.map(part => part.insert).join("").includes("urgent"));
    expect(recovered, JSON.stringify(deltasOf(pod.content))).toBeDefined();
    expect(recovered?.find(part => part.insert === "urgent")?.attributes, JSON.stringify(recovered)).toMatchObject({ bold: {} });
    expect(recovered?.find(part => part.insert === "note")?.attributes, JSON.stringify(recovered)).toMatchObject({ italic: {} });
    expect(recovered?.find(part => part.insert === "docs")?.attributes?.link, JSON.stringify(recovered)).toMatchObject({ href: "https://example.com" });
  });

  it("drops the formatted copy when a third device deletes the original words after reading them", () => {
    const pod = new Pod();
    const [phone, laptop, tablet] = devices(pod, 3);
    phone.editor.commands.insertContentAt(phone.find("Plan") + "Plan".length, [
      { type: "text", text: " " },
      { type: "text", text: "urgent", marks: [{ type: "bold" }] },
    ]);
    laptop.restyle("Plan", "heading");
    if (wordsFirst) {
      phone.sync();
      tablet.sync();
      tablet.erase("urgent");
      laptop.sync();
      tablet.sync();
    } else {
      laptop.sync();
      phone.sync();
      tablet.sync();
      // In restyle-first, the recovered copy is the only alive instance of "urgent".
      const recovered = deltasOf(pod.content).find(parts => parts.map(part => part.insert).join("").includes("urgent"));
      expect(recovered?.find(part => part.insert === "urgent")?.attributes).toMatchObject({ bold: {} });
      tablet.erase("urgent");
      tablet.sync();
    }
    settle([phone, laptop, tablet]);
    expect(count(pod.lines, "urgent")).toBe(0);
  });
});

