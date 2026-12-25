import * as Y from "yjs";
import { applyKeepingUnseenText } from "./todo-document-recovery";

// Every offline device starts with the same paragraph identity. The editor can
// open immediately and concurrent first edits converge into a single document.
let initialUpdate: Uint8Array | undefined;

export function emptyDocumentUpdate() {
  if (initialUpdate) return initialUpdate;
  const seed = new Y.Doc();
  seed.clientID = 1;
  seed.getXmlFragment("body").insert(0, [new Y.XmlElement("paragraph")]);
  const update = Y.encodeStateAsUpdate(seed);
  seed.destroy();
  initialUpdate = update;
  return update;
}

export const DOCUMENT_LIMIT_BYTES = 1_800_000;

export function sameUpdate(a: Uint8Array, b: Uint8Array) {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/** Whether this device holds writing or deletions the Worker's copy lacks. Retained undo history can encode
 * a deleted item differently from the Worker, so this compares clocks and deletion ranges. */
export function hasUnsentChanges(doc: Y.Doc, update: Uint8Array, vector: Uint8Array) {
  const sent = Y.decodeStateVector(vector);
  const local = Y.snapshot(doc);
  if ([...local.sv].some(([client, clock]) => clock > (sent.get(client) ?? 0))) return true;
  const deleted = Y.decodeUpdate(update).ds;
  return !Y.equalDeleteSets(Y.mergeDeleteSets([deleted]), Y.mergeDeleteSets([deleted, local.ds]));
}

/** The same changes without the deleted text that undo keeps on this device. */
export function compactUpdate(doc: Y.Doc, vector: Uint8Array) {
  const copy = new Y.Doc();
  try {
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
    return Y.encodeStateAsUpdate(copy, vector);
  } finally {
    copy.destroy();
  }
}

export function mergeDocumentUpdate(current: Uint8Array, incoming: Uint8Array) {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, current);
    applyKeepingUnseenText(doc, incoming);
    return Y.encodeStateAsUpdate(doc);
  } finally {
    doc.destroy();
  }
}
