// @vitest-environment jsdom
import type { Task, WorkSession } from "@lifeos/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { calendarAvailability } from "@/lib/planning/calendar-availability";
import { sessionsToFree, useFreeFinishedTime } from "./use-free-finished-time";

const NOW = Date.parse("2026-12-25T18:00:00Z");
const task = (id: string, completed: boolean) => ({ id, title: id, completed } as Task);
const session = (id: string, taskId: string, hour: number, status: WorkSession["status"] = "planned") =>
  ({ id, taskId, status, plannedStart: new Date(NOW + hour * 3_600_000).toISOString(), plannedEnd: new Date(NOW + (hour + 1) * 3_600_000).toISOString() } as WorkSession);
const skip = vi.fn(async () => undefined);
let root: Root;
function Probe({ tasks, sessions }: { tasks: Task[]; sessions: WorkSession[] }) { useFreeFinishedTime(tasks, sessions, skip); return null; }
const show = (tasks: Task[], sessions: WorkSession[]) => act(async () => root.render(<Probe tasks={tasks} sessions={sessions} />));
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.useFakeTimers({ now: NOW }); skip.mockClear(); root = createRoot(document.createElement("div")); });
afterEach(async () => { await act(async () => root.unmount()); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("frees only planned time that is still ahead, for tasks known to be finished", () => {
  const sessions = [session("ahead", "essay", 2), session("past", "essay", -3), session("running", "essay", 0, "in_progress"), session("open", "lab", 2), session("unknown", "elsewhere", 2)];
  expect(sessionsToFree([task("essay", true), task("lab", false)], sessions, NOW)).toEqual(["ahead"]);
});

it("makes the time free for planning again", () => {
  const ahead = session("ahead", "essay", 2);
  const free = (workSessions: WorkSession[]) => calendarAvailability({ events: [], tasks: [], workSessions }, ahead.plannedStart, ahead.plannedEnd).free;
  expect(free([ahead])).toBe(false);
  expect(free([{ ...ahead, status: "skipped" }])).toBe(true);
});

it("waits for a mistaken check to be undone, and asks once", async () => {
  const sessions = [session("ahead", "essay", 2)];
  await show([task("essay", true)], sessions);
  await wait(5_000);
  await show([task("essay", false)], sessions);
  await wait(20_000);
  expect(skip).not.toHaveBeenCalled();
  await show([task("essay", true)], sessions);
  await wait(9_000);
  await show([task("essay", true), task("new", false)], [...sessions]);
  await wait(9_000);
  expect(skip).toHaveBeenCalledExactlyOnceWith("ahead", "Task completed.");
});
