// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { WORKSPACE_HEADER } from "@/lib/storage/workspace";
import { DOCUMENT_LIMIT_BYTES, emptyDocumentUpdate, mergeDocumentUpdate } from "./todo-document";
import { DocumentSession } from "./todo-document-session";

/** The device's saved log, kept when a session is closed and opened again. */
const saved = vi.hoisted(() => new Map<string, Uint8Array[]>());
vi.mock("idb", () => ({
  openDB: async (name: string) => {
    const read = () => saved.get(name) ?? [];
    const add = async (update: Uint8Array) => { saved.set(name, [...read(), update]); };
    return { add: (_store: string, update: Uint8Array) => add(update), transaction: () => ({ store: { getAll: async () => read(), clear: async () => { saved.delete(name); }, add }, done: Promise.resolve() }) };
  },
}));

let online = true;
let content: Uint8Array;
let revision: number;
let requests: { method: string; size: number }[];
/** Sessions from earlier tests may still have a save scheduled. Only this one gets answers. */
let workspace: string;
function open(name: string) {
  workspace = name;
  return new DocumentSession(name);
}
let merge: typeof mergeDocumentUpdate;
/** Runs after the Worker has answered and before the device reads the answer. */
let beforeReply: (() => void) | undefined;

function deliver(update: Uint8Array) {
  content = merge(content, update);
  revision++;
}

beforeEach(() => {
  online = true;
  content = emptyDocumentUpdate();
  revision = 0;
  requests = [];
  merge = mergeDocumentUpdate;
  beforeReply = undefined;
  saved.clear();
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const body = init.body as Uint8Array | undefined;
    if (new Headers(init.headers).get(WORKSPACE_HEADER) !== workspace) throw new Error("closed");
    requests.push({ method: init.method!, size: body?.length ?? 0 });
    let status = 200;
    if (body) {
      if (body.length > DOCUMENT_LIMIT_BYTES || merge(content, body).length > DOCUMENT_LIMIT_BYTES) status = 413;
      else deliver(body);
    } else if (url.endsWith(`?revision=${revision}`)) status = 304;
    const answer = new Response(status === 200 ? new Uint8Array(content) : null, { status, headers: { "x-document-revision": String(revision) } });
    beforeReply?.();
    beforeReply = undefined;
    return answer;
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const bodyOf = (doc: Y.Doc) => doc.getXmlFragment("body");
function read(update: Uint8Array) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  return bodyOf(doc).toString();
}
const count = (text: string, part: string) => text.split(part).length - 1;
const write = (doc: Y.Doc, text: string) => (bodyOf(doc).get(0) as Y.XmlElement).insert(0, [new Y.XmlText(text)]);
/** Another device turns the first line into a heading, the way the editor does. */
function restyleElsewhere(update = content) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, update);
  doc.transact(() => { bodyOf(doc).delete(0, 1); bodyOf(doc).insert(0, [new Y.XmlElement("heading")]); });
  return Y.encodeStateAsUpdate(doc);
}

it("sends words written before a reopen before applying another device's change", async () => {
  online = false;
  const closed = open("reopen");
  await closed.ready;
  write(closed.doc, "Unsent words");
  await vi.waitFor(() => expect(saved.get("lifeos.todo-document.v1.reopen")?.length).toBeGreaterThan(0));
  clearTimeout(closed["timer"]);
  deliver(restyleElsewhere());

  online = true;
  const reopened = open("reopen");
  expect(await reopened.send()).toBe(true);
  expect(count(read(content), "Unsent words")).toBe(1);
  expect(bodyOf(reopened.doc).toString()).toBe(read(content));
  expect(requests.map(({ method }) => method)).toEqual(["GET", "POST"]);
});

it("keeps words typed while a save is under way", async () => {
  const session = open("in-flight");
  await session.send();
  const restyle = restyleElsewhere();
  write(session.doc, "First ");
  beforeReply = () => {
    write(session.doc, "second ");
  };
  const post = session.send();
  deliver(restyle);
  expect(await post).toBe(true);
  for (const text of [read(content), bodyOf(session.doc).toString()]) {
    expect(count(text, "First ")).toBe(1);
    expect(count(text, "second ")).toBe(1);
  }
});

it("still saves and settles against an older Worker", async () => {
  merge = (current, incoming) => Y.mergeUpdates([current, incoming]);
  const session = open("older-worker");
  await session.send();
  write(session.doc, "Draft");
  expect(await session.send()).toBe(true);
  deliver(restyleElsewhere());
  session.refresh();
  await vi.waitFor(() => expect(bodyOf(session.doc).toString()).toBe(read(content)));
  expect(session.getStatus()).toBe("Saved");
});

it("syncs a document trimmed back under the limit and keeps undo", async () => {
  const session = open("trimmed");
  await session.send();
  const undo = new Y.UndoManager(bodyOf(session.doc), { captureTimeout: 0 });
  write(session.doc, "x".repeat(2_000_000));
  (bodyOf(session.doc).get(0) as Y.XmlElement).delete(0, 1);
  write(session.doc, "Short");
  requests = [];
  expect(await session.send()).toBe(true);
  expect(requests).toHaveLength(2);
  expect(requests[1].size).toBeLessThan(10_000);
  expect(session.getStatus()).toBe("Saved");
  expect(read(content)).toContain("Short");
  undo.undo();
  undo.undo();
  expect(bodyOf(session.doc).toString().length).toBeGreaterThan(2_000_000);
  undo.destroy();
});

it("says a document is too large without sending it over and over", async () => {
  const session = open("too-large");
  await session.send();
  write(session.doc, "x".repeat(2_000_000));
  requests = [];
  session.refresh();
  await vi.waitFor(() => expect(session.getStatus()).toContain("Document is too large to sync"));
  expect(requests).toHaveLength(1);
  // The change's own scheduled save is the only other request.
  await new Promise(resolve => setTimeout(resolve, 1000));
  expect(requests).toHaveLength(2);
});
