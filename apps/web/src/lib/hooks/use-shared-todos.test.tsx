// @vitest-environment jsdom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Task } from "@lifeos/core";
import { parseTodoOperation, projectTodo } from "@/lib/storage/shared-todos";

vi.mock("@/lib/storage/shared-todos-live", () => ({ connectSharedTodos: () => () => undefined }));

let todos: ReturnType<typeof import("./use-shared-todos").useSharedTodos>;
let root: Root;
let online: boolean;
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
  vi.stubGlobal("fetch", vi.fn(async (_: string, init: RequestInit) => {
    if (!online) throw new TypeError("offline");
    if (init.method === "POST") {
      const op = parseTodoOperation(JSON.parse(init.body as string))!;
      sent.push(op.kind);
      server = { revision: server.revision + 1, tasks: projectTodo(server.tasks, op, new Date().toISOString()) };
    }
    return Response.json(server);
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
