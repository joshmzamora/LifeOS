import * as Y from "yjs";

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

/** Retained undo history can encode a deleted item differently from the Worker.
 * Compare clocks and deletion ranges to determine whether any edits are missing. */
export function documentMatchesRemote(doc: Y.Doc, update: Uint8Array, vector: Uint8Array) {
  const remote = Y.createSnapshot(Y.decodeUpdate(update).ds, Y.decodeStateVector(vector));
  return Y.equalSnapshots(Y.snapshot(doc), remote);
}

export function mergeDocumentUpdate(current: Uint8Array, incoming: Uint8Array) {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, current);
    Y.applyUpdate(doc, incoming);
    return Y.encodeStateAsUpdate(doc);
  } finally {
    doc.destroy();
  }
}
