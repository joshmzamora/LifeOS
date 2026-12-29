import * as Y from "yjs";

/**
 * Restyling or moving a block replaces it: the editor deletes the block and inserts a copy. Words another
 * device typed in the old block would go with it. An update names everything its device had seen and
 * deleted, so text that disappears without being named was never seen by whoever removed the block.
 * That text, and only that, goes back as an ordinary paragraph with its inline formatting preserved.
 */

type DeleteSet = ReturnType<typeof Y.createDeleteSet>;
type Range = { clock: number; len: number };
type Marks = Record<string, unknown>;
/** Unseen text with the identity it was typed under; a separator between two pieces has none. */
type Piece = { text: string; id?: { client: number; clock: number }; marks?: Marks };
type Line = Piece[];
/** One stretch of arriving items in reading order. Format items preserve inline marks; other non-text items only hold their place. */
type Run = Range & { client: number; text: string | null; format?: { key: string; value: unknown }; prev?: Run; next?: Run };

/** Where each returned text came from: [client, clock, length, copy's client, copy's clock, mark's clock]. */
type Returned = [number, number, number, number, number, number];
const RETURNED = "returned-text-v1";

/** The parts of start..end that the sorted ranges leave out. */
function outside(ranges: readonly Range[] = [], start: number, end: number): Range[] {
  let low = 0;
  let high = ranges.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (ranges[middle].clock + ranges[middle].len <= start) low = middle + 1;
    else high = middle;
  }
  const parts: Range[] = [];
  for (; start < end && low < ranges.length && ranges[low].clock < end; low++) {
    if (ranges[low].clock > start) parts.push({ clock: start, len: ranges[low].clock - start });
    start = ranges[low].clock + ranges[low].len;
  }
  if (start < end) parts.push({ clock: start, len: end - start });
  return parts;
}

/** Which sorted range holds this position, or -1. */
function indexAt(ranges: readonly Range[], clock: number) {
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (ranges[middle].clock > clock) high = middle - 1;
    else if (ranges[middle].clock + ranges[middle].len <= clock) low = middle + 1;
    else return middle;
  }
  return -1;
}

/** Applies an update inside one transaction and puts back text its sender never saw. */
export function applyKeepingUnseenText(doc: Y.Doc, update: Uint8Array) {
  const { pendingStructs, pendingDs } = doc.store;
  const waiting = [pendingStructs?.update, pendingDs].filter(part => part instanceof Uint8Array);
  const arriving = Y.decodeUpdate(waiting.length
    ? Y.mergeUpdates([...waiting.map(part => Y.convertUpdateFormatV2ToV1(part)), update]) : update);
  const seen = Y.mergeDeleteSets([arriving.ds]);
  const body = doc.getXmlFragment("body");

  const lines = doc.transact(transaction => {
    Y.applyUpdate(doc, update);
    // Both are read before anything below changes the document.
    const removed = removedUnseen(transaction, seen, body);
    const late = arrivedTooLate(transaction, arriving.structs, seen);
    dropDeletedCopies(transaction, seen, body);
    return positions(body, removed, late);
  });
  if (lines.length) doc.transact(() => putBack(doc, body, lines));
}

function applyFormat(marks: Marks, key: string, value: unknown): void {
  if (value === null || value === undefined) delete marks[key];
  else marks[key] = value;
}

function snapshotMarks(marks: Marks): Marks | undefined {
  const keys = Object.keys(marks);
  if (!keys.length) return undefined;
  const copy: Marks = {};
  for (const key of keys) copy[key] = marks[key];
  return copy;
}

function pieceWithMarks(text: string, id: { client: number; clock: number }, marks: Marks): Piece {
  const saved = snapshotMarks(marks);
  return saved ? { text, id, marks: saved } : { text, id };
}

/** Text that was in the document until this update, grouped under the top-level block that held it. */
function removedUnseen(transaction: Y.Transaction, seen: DeleteSet, body: Y.XmlFragment) {
  const unseen = Y.createDeleteSet();
  transaction.deleteSet.clients.forEach((ranges, client) => {
    const parts = ranges.flatMap(({ clock, len }) => outside(seen.clients.get(client), clock, clock + len));
    if (parts.length) unseen.clients.set(client, parts);
  });
  const lost = new Set<Y.Item>();
  Y.iterateDeletedStructs(transaction, unseen, item => {
    if (item instanceof Y.Item && item.content instanceof Y.ContentString && item.parent instanceof Y.XmlText) lost.add(item);
  });
  // transaction.deleteSet isn't guaranteed sorted, so collect formats deleted in this transaction directly.
  const deletedFormats = new Set<Y.Item>();
  Y.iterateDeletedStructs(transaction, transaction.deleteSet, item => {
    if (item instanceof Y.Item && item.content instanceof Y.ContentFormat && item.parent instanceof Y.XmlText) deletedFormats.add(item);
  });
  const blocks = new Map<Y.Item, Line[]>();
  for (const item of lost) {
    let top = item;
    while (top.parent instanceof Y.AbstractType && top.parent._item) top = top.parent._item;
    if (top.parent === body) blocks.set(top, []);
  }
  const collect = (type: Y.AbstractType<unknown>, lines: Line[]) => {
    const marks: Marks = {};
    let line: Line | undefined;
    let gap = false;
    for (let item = type._start; item; item = item.right) {
      if (item.content instanceof Y.ContentFormat) {
        if (!item.deleted || deletedFormats.has(item)) applyFormat(marks, item.content.key, item.content.value);
      } else if (lost.has(item)) {
        const { str: text } = item.content as Y.ContentString;
        if (!line) lines.push(line = []);
        else if (gap && !/\s$/.test(line[line.length - 1].text) && !/^\s/.test(text)) line.push({ text: " " });
        line.push(pieceWithMarks(text, item.id, marks));
        gap = false;
      } else if (item.content instanceof Y.ContentType) collect(item.content.type, lines);
      else if (item.content instanceof Y.ContentString) gap = true;
    }
  };
  blocks.forEach((lines, { content }) => { if (content instanceof Y.ContentType) collect(content.type, lines); });
  return blocks;
}

/**
 * New text for a block that is already gone. Yjs drops it and no longer knows which block that was, so
 * the words are read from the update. Its other items still give the order they were typed in.
 */
function arrivedTooLate(transaction: Y.Transaction, structs: readonly Y.AbstractStruct[], seen: DeleteSet) {
  const { store } = transaction.doc;
  const dropped = new Map<number, (Range & { item: Y.Item })[]>();
  for (const item of structs) {
    if (!(item instanceof Y.Item) || item.parentSub !== null) continue;
    const { client } = item.id;
    const clock = Math.max(item.id.clock, transaction.beforeState.get(client) ?? 0);
    const end = item.id.clock + item.length;
    if (clock >= end || Y.getState(store, client) < end) continue;
    const kept: Y.AbstractStruct = Y.getItem(store, Y.createID(client, clock));
    if (!(kept instanceof Y.GC)) continue;
    const items = dropped.get(client);
    if (items) items.push({ item, clock, len: end - clock });
    else dropped.set(client, [{ item, clock, len: end - clock }]);
  }

  const runs = new Map<number, Run[]>();
  const starts: Run[] = [];
  const placed = new Set<Y.Item>();
  /** The run that begins at this position, splitting the one around it. */
  const runAt = (client: number, clock: number) => {
    const list = runs.get(client)!;
    const index = indexAt(list, clock);
    const run = list[index];
    if (run.clock === clock) return run;
    const before = clock - run.clock;
    const rest: Run = { client, clock, len: run.len - before, text: run.text?.slice(before) ?? null, prev: run, next: run.next };
    if (run.next) run.next.prev = rest;
    run.next = rest;
    run.len = before;
    run.text = run.text?.slice(0, before) ?? null;
    list.splice(index + 1, 0, rest);
    return rest;
  };
  /** Whether this neighbor came in the same update. Another writing session's may need placing first. */
  const arrived = (id: Y.ID | null): id is Y.ID => {
    const items = id && dropped.get(id.client);
    const found = items && items[indexAt(items, id.clock)];
    if (!found) return false;
    place(found);
    return !!runs.get(id.client)?.length && indexAt(runs.get(id.client)!, id.clock) >= 0;
  };
  function place({ item, clock, len }: Range & { item: Y.Item }) {
    if (placed.has(item)) return;
    placed.add(item);
    const { client } = item.id;
    const run: Run = {
      client,
      clock,
      len,
      text: item.content instanceof Y.ContentString ? item.content.str.slice(clock - item.id.clock) : null,
      ...(item.content instanceof Y.ContentFormat ? { format: { key: item.content.key, value: item.content.value } } : {}),
    };
    const left = clock === item.id.clock && arrived(item.origin) ? item.origin : null;
    const right = arrived(item.rightOrigin) ? item.rightOrigin : null;
    if (left) {
      const list = runs.get(left.client)!;
      const holder = list[indexAt(list, left.clock)];
      if (left.clock + 1 < holder.clock + holder.len) runAt(left.client, left.clock + 1);
      run.prev = holder;
      run.next = holder.next;
    } else if (right) {
      run.next = runAt(right.client, right.clock);
      run.prev = run.next.prev;
    } else starts.push(run);
    if (run.prev) run.prev.next = run;
    if (run.next) run.next.prev = run;
    const list = runs.get(client) ?? [];
    runs.set(client, list);
    // Usually the newest; a neighbor placed early can put it before others.
    let index = list.length;
    while (index && list[index - 1].clock > clock) index--;
    list.splice(index, 0, run);
  }
  dropped.forEach(items => items.forEach(place));

  return starts.map(start => {
    while (start.prev) start = start.prev;
    const marks: Marks = {};
    const line: Line = [];
    for (let run: Run | undefined = start; run; run = run.next) {
      const { client, clock, text, format } = run;
      if (format) {
        if (outside(seen.clients.get(client), clock, clock + run.len).length) applyFormat(marks, format.key, format.value);
      } else if (text !== null) for (const part of outside(seen.clients.get(client), clock, clock + run.len)) {
        line.push(pieceWithMarks(text.slice(part.clock - clock, part.clock - clock + part.len), { client, clock: part.clock }, marks));
      }
    }
    return line;
  });
}

/** A device that deleted or moved the original without knowing about its copy meant these words too. */
function dropDeletedCopies(transaction: Y.Transaction, seen: DeleteSet, body: Y.XmlFragment) {
  const copies = Y.createDeleteSet();
  for (const [client, clock, len, copyClient, copyClock, mark] of transaction.doc.getArray<Returned>(RETURNED).toArray()) {
    if (Y.isDeleted(seen, Y.createID(copyClient, mark))) continue;
    const alive = outside(seen.clients.get(client), clock, clock + len);
    const deleted = outside(alive, clock, clock + len).map(part => ({ clock: part.clock - clock + copyClock, len: part.len }));
    if (deleted.length) copies.clients.set(copyClient, [...(copies.clients.get(copyClient) ?? []), ...deleted]);
  }
  const texts = new Set<Y.XmlText>();
  Y.iterateDeletedStructs(transaction, copies, item => {
    if (!(item instanceof Y.Item) || item.deleted) return;
    item.delete(transaction);
    if (item.parent instanceof Y.XmlText) texts.add(item.parent);
  });
  for (const text of texts) {
    const block = text.parent;
    if (text.length || !(block instanceof Y.XmlElement) || block.length !== 1 || block.parent !== body || body.length === 1) continue;
    body.delete(body.toArray().indexOf(block), 1);
  }
}

type Placed = { index: number; line: Line };

/** Beside the block that held the words, or at the end when that is unknown. Spaces alone are dropped. */
function positions(body: Y.XmlFragment, removed: Map<Y.Item, Line[]>, late: Line[]) {
  const written = (line: Line) => line.some(({ text }) => /\S/.test(text));
  const lines: Placed[] = [];
  let index = 0;
  for (let item = body._start; item; item = item.right) {
    // First, so words from a list that is still there go after it.
    if (!item.deleted && item.countable) index += item.length;
    for (const line of removed.get(item)?.filter(written) ?? []) lines.push({ index, line });
  }
  for (const line of late.filter(written)) lines.push({ index, line });
  return lines;
}

function recordReturned(text: Y.XmlText, line: Line, docClient: number, mark: number, records: Returned[]) {
  let pieceIndex = 0;
  let pieceOffset = 0;
  for (let item = text._start; item && pieceIndex < line.length; item = item.right) {
    if (item.deleted || !(item.content instanceof Y.ContentString)) continue;
    let itemOffset = 0;
    while (itemOffset < item.length && pieceIndex < line.length) {
      const piece = line[pieceIndex];
      const remaining = piece.text.length - pieceOffset;
      if (!remaining) { pieceIndex++; pieceOffset = 0; continue; }
      const take = Math.min(item.length - itemOffset, remaining);
      if (piece.id) records.push([piece.id.client, piece.id.clock + pieceOffset, take, docClient, item.id.clock + itemOffset, mark]);
      itemOffset += take;
      pieceOffset += take;
      if (pieceOffset >= piece.text.length) { pieceIndex++; pieceOffset = 0; }
    }
  }
}

function putBack(doc: Y.Doc, body: Y.XmlFragment, lines: Placed[]) {
  // Every device that receives the copies also receives this deletion, so its later updates
  // show whether it knew about them. Older apps do the same without knowing why.
  const returned = doc.getArray<Returned | 0>(RETURNED);
  const mark = Y.getState(doc.store, doc.clientID);
  returned.insert(0, [0]);
  returned.delete(0, 1);
  const records: Returned[] = [];
  for (let from = 0, to: number; from < lines.length; from = to) {
    const { index } = lines[from];
    for (to = from; to < lines.length && lines[to].index === index;) to++;
    const texts = lines.slice(from, to).map(() => new Y.XmlText());
    body.insert(index + from, texts.map(text => {
      const paragraph = new Y.XmlElement("paragraph");
      paragraph.insert(0, [text]);
      return paragraph;
    }));
    texts.forEach((text, at) => {
      const { line } = lines[from + at];
      text.applyDelta(line.map(piece => piece.marks ? { insert: piece.text, attributes: piece.marks } : { insert: piece.text }));
      recordReturned(text, line, doc.clientID, mark, records);
    });
  }
  returned.push(records);
}
