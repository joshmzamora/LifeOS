// @vitest-environment jsdom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Task } from "@lifeos/core";
import { parseTodoOperation, projectTodo } from "@/lib/storage/shared-todos";

const live = vi.hoisted(() => ({ open: 0 }));
vi.mock("@/lib/storage/shared-todos-live", () => ({ connectSharedTodos: () => { live.open++; return () => { live.open--; }; } }));

let todos: ReturnType<typeof import("./use-shared-todos").useSharedTodos>;
let root: Root;
let online: boolean;
let locked: boolean;
let notice: string | null;
let endedNotice: string | null;
let sent: string[];
let server: { revision: number; tasks: Task[] };
const NONE: Task[] = [];

/** A fresh page load: the module's memory of the last time it queued something is gone. */
async function launch() {
  vi.resetModules();
  const { useSharedTodos } = await import("./use-shared-todos");
  function Probe() {
    const value = useSharedTodos(NONE);
    useEffect(() => { todos = value; });
    return null;
  }
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(Probe)));
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-10T18:00:00Z"), toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame"] });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("BroadcastChannel", undefined);
  localStorage.clear();
  localStorage.setItem("lifeos.personal-profile.v1", "josh");
  sent = [];
  server = { revision: 1, tasks: [] };
  online = false;
  locked = false;
  notice = null;
  endedNotice = null;
  vi.stubGlobal("fetch", vi.fn(async (_: string, init: RequestInit) => {
    if (!online) throw new TypeError("offline");
    if (locked) return Response.json({ error: "Unlock to sync.", lock: "on" }, { status: 401 });
    if (init.method === "POST") {
      const op = parseTodoOperation(JSON.parse(init.body as string))!;
      sent.push(op.kind);
      server = { revision: server.revision + 1, tasks: projectTodo(server.tasks, op, new Date().toISOString()) };
    }
    return Response.json(server, { headers: { ...(notice ? { "x-pod-lock": notice } : {}), ...(endedNotice ? { "x-pod-lock-ended": endedNotice } : {}) } });
  }));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("sends changes in the order they were made, though the clock was set back in between", async () => {
  await launch();
  await act(async () => todos.mutate("create", "a", { title: "Pack" }));
  await act(async () => root.unmount());
  vi.setSystemTime(new Date("2026-12-10T17:00:00Z"));
  await launch();
  await act(async () => todos.mutate("update", "a", { completed: true }));
  expect(todos.tasks).toMatchObject([{ id: "a", completed: true }]);
  online = true;
  await act(async () => { await todos.retry(); });
  expect(sent).toEqual(["create", "update"]);
  expect(server.tasks).toMatchObject([{ id: "a", title: "Pack", completed: true }]);
});

it("keeps the saved list and every change while the list is locked, and sends them after unlocking", async () => {
  online = true;
  server = { revision: 4, tasks: projectTodo([], parseTodoOperation({ id: "s", taskId: "a", kind: "create", patch: { title: "Pack" } })!, "2026-12-01T00:00:00Z") };
  await launch();
  expect(todos).toMatchObject({ locked: false, status: "All changes saved" });
  await act(async () => root.unmount());

  locked = true;
  await launch();
  expect(todos).toMatchObject({ locked: true, status: "Unlock to sync", tasks: [{ id: "a", title: "Pack" }] });
  expect(live.open).toBe(0);
  await act(async () => todos.mutate("update", "a", { completed: true }));
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });
  expect(todos).toMatchObject({ status: "Saved on this device · Unlock to sync", tasks: [{ completed: true }] });
  // It waits for the person instead of asking every two seconds.
  const asked = vi.mocked(fetch).mock.calls.length;
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  expect(vi.mocked(fetch).mock.calls.length).toBe(asked);
  // Closing Pod in between loses nothing.
  await act(async () => root.unmount());
  await launch();
  expect(todos.tasks).toMatchObject([{ id: "a", completed: true }]);

  locked = false;
  await act(async () => { window.dispatchEvent(new Event("pod:lock-changed")); await vi.advanceTimersByTimeAsync(50); });
  expect(todos).toMatchObject({ locked: false, status: "All changes saved" });
  expect(server.tasks).toMatchObject([{ id: "a", completed: true }]);
  expect(live.open).toBe(1);
});

it("passes on that a lock is about to start, until it has", async () => {
  online = true;
  notice = "1798567200000 Windows computer";
  await launch();
  expect(todos.lockNotice).toEqual({ startsAt: 1798567200000, askedOn: "Windows computer" });
  locked = true;
  await act(async () => { await todos.retry(); });
  expect(todos).toMatchObject({ locked: true, lockNotice: null });
});

it("passes on that a lock was stopped", async () => {
  online = true;
  endedNotice = "1798567200000 cancelled Windows computer";
  await launch();
  expect(todos.lockEnded).toEqual({ at: 1798567200000, how: "cancelled", on: "Windows computer" });
});
