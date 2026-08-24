import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { noteCacheRecordId } from "./notes-repository";

function source(): string {
  return readFileSync(fileURLToPath(new URL("./notes-repository.ts", import.meta.url)), "utf8");
}

describe("notes cache workspace scope", () => {
  it("gives the same note id a different IndexedDB key in each workspace", () => {
    expect(noteCacheRecordId("workspace-a", "note-1")).toBe("workspace-a:note-1");
    expect(noteCacheRecordId("workspace-b", "note-1")).not.toBe(noteCacheRecordId("workspace-a", "note-1"));
  });

  it("scopes cached reads and pending syncs to the active workspace", () => {
    const repository = source();
    expect(repository).toContain("belongsToWorkspace(record, workspaceId)");
    expect(repository).toContain("id: noteCacheRecordId(workspaceId, note.id)");
    expect(repository).toContain("const cacheId = noteCacheRecordId(workspaceId, id)");
    expect(repository).toContain("encodeURIComponent(record.noteId)");
  });
});
