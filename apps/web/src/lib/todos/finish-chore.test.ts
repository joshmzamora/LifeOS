import type { Task } from "@lifeos/core";
import { describe, expect, it } from "vitest";
import { buildChoreNotes, nextChoreDue, type ChoreFrequency } from "./chore-model";
import { applyChoreDone, choreDoneIntent, nextRoundId, sharedCopyOf } from "./finish-chore";

const now = new Date(2026, 11, 23, 15);
const at = now.toISOString();
const on = (days: number) => new Date(2026, 11, 23 + days, 20).toISOString();
const chore = (id: string, days: number, more: Partial<Task> = {}, frequency: ChoreFrequency = "weekly"): Task => ({
  id, title: "Wash dishes", completed: false, priority: "normal", schedulingType: "flexible", due: on(days),
  createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z",
  notes: buildChoreNotes({ scope: "personal", frequency, assignee: "josh" }), ...more,
});
const finish = (task: Task, tasks: Task[]) => applyChoreDone(task, tasks, choreDoneIntent(task, true, now), at);

describe("finishing a private chore", () => {
  it("numbers the rounds, so every device picks the same ID", () => {
    expect(nextRoundId("task-1")).toBe("task-1:round:2");
    expect(nextRoundId("task-1:round:9")).toBe("task-1:round:10");
  });

  it("adds a round a repeat after the day it was due, or after today when that is later", () => {
    const early = chore("a", 3);
    expect(finish(early, [early]).added).toMatchObject({ id: "a:round:2", title: early.title, notes: early.notes, due: on(10), completed: false });
    const late = chore("a", -3);
    expect(finish(late, [late]).added?.due).toBe(nextChoreDue("weekly", now));
  });

  it("does not schedule the next one twice", () => {
    const restored = chore("restored", 3);
    // Left by an earlier version, which gave it an unrelated ID.
    expect(finish(restored, [restored, chore("next", 10)]).added).toBeUndefined();
    // Moved to another day since it was added.
    expect(finish(restored, [restored, chore("restored:round:2", 12)]).added).toBeUndefined();
  });

  it("still schedules the next one beside a similar chore on another day", () => {
    const monday = chore("monday", 3);
    expect(finish(monday, [monday, chore("thursday", 6), chore("other", 10, { title: "Sweep" })]).added?.due).toBe(on(10));
  });

  it("taking it back removes the round it added, but not one that was changed or already done", () => {
    const done = chore("a", 0, { completed: true, completedAt: at });
    const undo = (next: Task) => applyChoreDone(done, [done, next], choreDoneIntent(done, false), at);
    expect(undo(chore("a:round:2", 7)).removed?.id).toBe("a:round:2");
    expect(undo(chore("from-an-earlier-version", 7)).removed?.id).toBe("from-an-earlier-version");
    expect(undo(chore("a:round:2", 9, { updatedAt: at })).removed).toBeUndefined();
    expect(undo(chore("a:round:2", 7, { completed: true, completedAt: at })).removed).toBeUndefined();
    expect(undo(chore("a:round:2", 9, { updatedAt: at })).task.completed).toBe(false);
  });
});

describe("the suite's copy of a private chore", () => {
  const copy = (id: string, repeat: "once" | "weekly" = "weekly", title = "Wash dishes") => ({ id, title, assignee: "arav" as const, repeat, completedBy: null, completedAt: null });
  it("is known by ID and name, for the chore itself and its later rounds", () => {
    expect(sharedCopyOf(chore("a", 0), [copy("task:b"), copy("task:a", "once")])?.id).toBe("task:a");
    expect(sharedCopyOf(chore("a:round:3", 0), [copy("task:a"), copy("task:a:round:3")])?.id).toBe("task:a:round:3");
    expect(sharedCopyOf(chore("a:round:2", 0), [copy("task:a")])?.id).toBe("task:a");
  });
  it("is never another chore that only looks the same", () => {
    expect(sharedCopyOf(chore("a", 0), [copy("task:b"), copy("chore:a"), copy("task:a:round:2"), copy("task:a", "weekly", "Dishes")])).toBeUndefined();
    // Changed to happen once, it no longer stands for the rounds after it.
    expect(sharedCopyOf(chore("a:round:2", 0), [copy("task:a", "once")])).toBeUndefined();
  });
});
