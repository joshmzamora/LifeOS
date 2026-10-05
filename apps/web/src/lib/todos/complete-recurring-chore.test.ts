import { describe, expect, it, vi } from "vitest";
import { completeRecurringChore } from "./complete-recurring-chore";

describe("recurring chore completion", () => {
  it("waits for the original completion before saving the next occurrence", async () => {
    const order: string[] = [];
    const restore = vi.fn();
    await completeRecurringChore({
      complete: async () => { order.push("completed"); },
      createNext: async () => { order.push("created"); },
      restore,
    });
    expect(order).toEqual(["completed", "created"]);
    expect(restore).not.toHaveBeenCalled();
  });
  it("never creates a duplicate when completion fails", async () => {
    const createNext = vi.fn();
    const restore = vi.fn();
    await expect(completeRecurringChore({
      complete: async () => { throw new Error("Offline"); }, createNext, restore,
    })).rejects.toThrow("Offline");
    expect(createNext).not.toHaveBeenCalled();
    expect(restore).not.toHaveBeenCalled();
  });
  it("restores the original when the next occurrence cannot be saved", async () => {
    const restore = vi.fn();
    await expect(completeRecurringChore({
      complete: async () => undefined,
      createNext: async () => { throw new Error("Could not save"); }, restore,
    })).rejects.toThrow("Could not save");
    expect(restore).toHaveBeenCalledOnce();
  });
  it("explains partial completion when recovery also fails", async () => {
    await expect(completeRecurringChore({
      complete: async () => undefined,
      createNext: async () => { throw new Error("Could not save"); },
      restore: async () => { throw new Error("Offline"); },
    })).rejects.toThrow("Refresh and check the chore");
  });
});
