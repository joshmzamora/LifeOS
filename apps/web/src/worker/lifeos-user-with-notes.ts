import { LifeOSUser as BaseLifeOSUser } from "./lifeos-user";

interface NoteRow extends Record<string, SqlStorageValue> {
  payload: string;
}

const MAX_NOTE_PAYLOAD_BYTES = 1_500_000;
const MAX_AUDIO_BYTES = 24 * 1024 * 1024;

function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function noteIdFrom(pathname: string): string | null {
  const match = /^\/notes\/([^/]+)$/.exec(pathname);
  if (!match) return null;
  try {
    const id = decodeURIComponent(match[1]);
    return /^[a-zA-Z0-9-]{8,80}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function audioNoteIdFrom(pathname: string): string | null {
  const match = /^\/notes\/([^/]+)\/audio$/.exec(pathname);
  if (!match) return null;
  try {
    const id = decodeURIComponent(match[1]);
    return /^[a-zA-Z0-9-]{8,80}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

function audioKey(id: string): string {
  return `note-audio:${id}`;
}

function audioTypeKey(id: string): string {
  return `note-audio-type:${id}`;
}

export class LifeOSUserWithNotes extends BaseLifeOSUser {
  private readonly notesStorage: DurableObjectStorage;

  constructor(state: DurableObjectState, env: CloudflareEnv) {
    super(state, env);
    this.notesStorage = state.storage;
    state.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS notes_updated_at ON notes (updated_at DESC);
    `);
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/notes") {
      const rows = this.notesStorage.sql.exec<NoteRow>(
        "SELECT payload FROM notes ORDER BY updated_at DESC",
      );
      const notes: unknown[] = [];
      for (const row of rows) {
        try {
          notes.push(JSON.parse(row.payload));
        } catch {
          // Skip a corrupt note rather than breaking the entire notebook.
        }
      }
      return json(notes);
    }

    const noteId = noteIdFrom(url.pathname);
    if (noteId && request.method === "PUT") {
      const text = await request.text();
      if (new TextEncoder().encode(text).byteLength > MAX_NOTE_PAYLOAD_BYTES) {
        return json({ error: "Note is too large" }, 413);
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return json({ error: "Invalid note payload" }, 400);
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return json({ error: "Invalid note payload" }, 400);
      }
      const payload = parsed as Record<string, unknown>;
      if (payload.id !== noteId || typeof payload.updatedAt !== "string") {
        return json({ error: "Invalid note identity" }, 400);
      }
      this.notesStorage.sql.exec(
        `INSERT INTO notes (id, payload, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
           payload = excluded.payload,
           updated_at = excluded.updated_at`,
        noteId,
        text,
        payload.updatedAt,
      );
      return json({ ok: true });
    }

    if (noteId && request.method === "DELETE") {
      this.notesStorage.sql.exec("DELETE FROM notes WHERE id = ?", noteId);
      await Promise.all([
        this.notesStorage.delete(audioKey(noteId)),
        this.notesStorage.delete(audioTypeKey(noteId)),
      ]);
      return json({ ok: true });
    }

    const audioId = audioNoteIdFrom(url.pathname);
    if (audioId && request.method === "PUT") {
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength > MAX_AUDIO_BYTES) return json({ error: "Recording is too large" }, 413);
      const contentType = request.headers.get("content-type")?.slice(0, 120) || "audio/webm";
      await Promise.all([
        this.notesStorage.put(audioKey(audioId), bytes),
        this.notesStorage.put(audioTypeKey(audioId), contentType),
      ]);
      return json({ ok: true, byteLength: bytes.byteLength });
    }

    if (audioId && request.method === "GET") {
      const [bytes, contentType] = await Promise.all([
        this.notesStorage.get<ArrayBuffer>(audioKey(audioId)),
        this.notesStorage.get<string>(audioTypeKey(audioId)),
      ]);
      if (!bytes) return json({ error: "Recording not found" }, 404);
      return new Response(bytes, {
        headers: {
          "cache-control": "private, max-age=300",
          "content-type": contentType || "audio/webm",
          "content-length": String(bytes.byteLength),
        },
      });
    }

    if (audioId && request.method === "DELETE") {
      await Promise.all([
        this.notesStorage.delete(audioKey(audioId)),
        this.notesStorage.delete(audioTypeKey(audioId)),
      ]);
      return json({ ok: true });
    }

    return super.fetch(request);
  }
}
