import { describe, expect, it } from "vitest";
import { suiteXpOperation } from "./post-xp";
import {
  SUITE_QUEUE_STORAGE_KEY,
  readSuiteQueue,
  writeSuiteQueue,
} from "@/lib/storage/shared-suite";

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
  removeItem(key: string): void {
    this.values.delete(key);
  }
}

describe("suiteXpOperation", () => {
  it("builds a parseable post-xp op whose id dedupes by XP event", () => {
    const op = suiteXpOperation({
      id: "xp:gym:workout-1",
      actor: "joel",
      kind: "gym",
      refId: "workout-1",
      xp: 55,
      rcw: true,
      pr: true,
    });
    expect(op).not.toBeNull();
    expect(op).toMatchObject({
      id: "post-xp:xp:gym:workout-1",
      kind: "post-xp",
      event: {
        id: "xp:gym:workout-1",
        actor: "joel",
        kind: "gym",
        refId: "workout-1",
        xp: 55,
        rcw: true,
        pr: true,
      },
    });
    expect(typeof op!.at).toBe("number");
  });

  it("rejects events that cannot pay out (zero XP, unknown actor)", () => {
    expect(suiteXpOperation({ id: "xp:gym:x", actor: "josh", kind: "gym", refId: "x", xp: 0 })).toBeNull();
    expect(suiteXpOperation({
      id: "xp:gym:x",
      actor: "nobody" as never,
      kind: "gym",
      refId: "x",
      xp: 40,
    })).toBeNull();
  });

  it("reversal ops carry negative XP under the reversal event id", () => {
    const op = suiteXpOperation({
      id: "xp:gym-reversal:workout-1",
      actor: "arav",
      kind: "gym-reversal",
      refId: "workout-1",
      xp: -55,
    });
    expect(op).toMatchObject({ id: "post-xp:xp:gym-reversal:workout-1", kind: "post-xp" });
    if (op?.kind === "post-xp") expect(op.event.xp).toBe(-55);
  });
});

describe("suite queue storage", () => {
  it("round-trips queued ops through the shared queue key", () => {
    const storage = new MemoryStorage();
    const op = suiteXpOperation({ id: "xp:gym:w1", actor: "josh", kind: "gym", refId: "w1", xp: 40 })!;
    writeSuiteQueue(storage as unknown as Storage, [op]);
    const queued = readSuiteQueue(storage as unknown as Storage);
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ id: "post-xp:xp:gym:w1", kind: "post-xp" });
    writeSuiteQueue(storage as unknown as Storage, []);
    expect(readSuiteQueue(storage as unknown as Storage)).toEqual([]);
    expect(storage.getItem(SUITE_QUEUE_STORAGE_KEY)).toBeNull();
  });

  it("drops corrupt queue payloads instead of replaying them forever", () => {
    const storage = new MemoryStorage();
    storage.setItem(SUITE_QUEUE_STORAGE_KEY, "{not json");
    expect(readSuiteQueue(storage as unknown as Storage)).toEqual([]);
    storage.setItem(SUITE_QUEUE_STORAGE_KEY, JSON.stringify([{ id: "bad id!", kind: "post-xp" }]));
    expect(readSuiteQueue(storage as unknown as Storage)).toEqual([]);
  });
});
