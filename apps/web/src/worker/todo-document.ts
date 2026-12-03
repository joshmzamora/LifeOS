import { importDocumentTasks } from "../lib/todos/todo-document-import";
import { DOCUMENT_LIMIT_BYTES, emptyDocumentUpdate, mergeDocumentUpdate, sameUpdate } from "../lib/todos/todo-document";

/** The freeform document belongs to the private workspace, alongside Calendar. */
export async function serveTodoDocument(request: Request, storage: DurableObjectStorage) {
  const headers = { "cache-control": "no-store", "content-type": "application/octet-stream" };
  const sql = storage.sql;
  sql.exec("CREATE TABLE IF NOT EXISTS todo_document (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, content BLOB NOT NULL)");
  const read = () => [...sql.exec<{ revision: number; content: ArrayBuffer }>(
    "SELECT revision, content FROM todo_document WHERE id = 1",
  )][0];
  const respond = (content: Uint8Array, revision: number) => new Response(new Uint8Array(content), {
    headers: { ...headers, "x-document-revision": String(revision) },
  });
  if (request.method === "GET") {
    const row = read();
    const revision = row?.revision ?? 0;
    if (new URL(request.url).searchParams.get("revision") === String(revision)) {
      return new Response(null, { status: 304, headers });
    }
    return respond(row ? new Uint8Array(row.content) : emptyDocumentUpdate(), revision);
  }
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const update = new Uint8Array(await request.arrayBuffer());
  if (update.length > DOCUMENT_LIMIT_BYTES) return new Response(null, { status: 413 });
  return storage.transactionSync(() => {
    const row = read();
    const current = row ? new Uint8Array(row.content) : emptyDocumentUpdate();
    let merged;
    try {
      merged = new URL(request.url).searchParams.get("import") === "task-lists"
        ? importDocumentTasks(current, JSON.parse(new TextDecoder().decode(update)))
        : mergeDocumentUpdate(current, update);
    }
    catch { return new Response(null, { status: 400 }); }
    if (merged.length > DOCUMENT_LIMIT_BYTES) return new Response(null, { status: 413 });
    let revision = row?.revision ?? 0;
    if (!sameUpdate(current, merged)) {
      revision++;
      sql.exec("INSERT OR REPLACE INTO todo_document (id, revision, content) VALUES (1, ?, ?)", revision, new Uint8Array(merged).buffer);
    }
    return respond(merged, revision);
  });
}
