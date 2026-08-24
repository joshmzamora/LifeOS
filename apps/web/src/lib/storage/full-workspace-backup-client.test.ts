import { describe, expect, it, vi } from "vitest";
import { EMPTY_SNAPSHOT } from "@lifeos/core";

vi.mock("@/lib/notes/notes-repository", () => ({
  listNotes: vi.fn(async () => ({ notes: [] })),
  getNoteAudio: vi.fn(async () => null),
}));

import { collectFullWorkspaceBackup } from "./full-workspace-backup-client";

describe("full workspace backup collection", () => {
  it("still exports core workspace data when browser storage reads are blocked", async () => {
    const storage = {
      getItem: vi.fn(() => {
        throw new Error("storage blocked");
      }),
    };

    await expect(collectFullWorkspaceBackup(EMPTY_SNAPSHOT, {
      workspaceId: "workspace_test",
      storage,
      includeAudio: false,
      exportedAt: "2026-08-24T00:00:00.000Z",
    })).resolves.toMatchObject({
      workspaceId: "workspace_test",
      snapshot: EMPTY_SNAPSHOT,
      personalState: {
        gym: null,
        academics: null,
        preferences: null,
      },
      notes: [],
      audio: [],
    });

    expect(storage.getItem).toHaveBeenCalledTimes(3);
  });
});
