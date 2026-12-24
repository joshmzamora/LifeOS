import { afterEach, describe, expect, it, vi } from "vitest";
import { onLeavingWorkspace, sendWaitingChanges } from "./unsent-changes";

const added: Array<() => void> = [];
const add = (send: () => Promise<boolean>) => { added.push(onLeavingWorkspace(send)); };
afterEach(() => { for (const remove of added.splice(0)) remove(); vi.useRealTimers(); });

describe("sending what is waiting before leaving a workspace", () => {
  it("is done only when every queue is empty", async () => {
    expect(await sendWaitingChanges()).toBe(true);
    add(async () => true);
    expect(await sendWaitingChanges()).toBe(true);
    add(async () => false);
    expect(await sendWaitingChanges()).toBe(false);
  });

  it("counts a queue that can't be read as not sent, and still sends the others", async () => {
    const other = vi.fn(async () => true);
    add(async () => { throw new Error("Storage unavailable"); });
    add(other);
    expect(await sendWaitingChanges()).toBe(false);
    expect(other).toHaveBeenCalledOnce();
  });

  it("answers after eight seconds when one never finishes", async () => {
    vi.useFakeTimers();
    add(() => new Promise(() => undefined));
    const sent = sendWaitingChanges();
    await vi.advanceTimersByTimeAsync(8_000);
    expect(await sent).toBe(false);
  });
});
