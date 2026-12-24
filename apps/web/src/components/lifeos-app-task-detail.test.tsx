// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import type { Task } from "@lifeos/core";
import { expect, it, vi } from "vitest";
import { LifeOSApp } from "./lifeos-app";

const { task, mutations } = vi.hoisted(() => ({
  task: { id: "original", title: "Keep my task", priority: "normal", completed: false, schedulingType: "flexible", createdAt: "2026-10-01T12:00:00Z", updatedAt: "2026-10-01T12:00:00Z" } as Task,
  mutations: vi.fn(),
}));
// The task editor has no suite dependency. Keep its jsdom render off the live socket.
vi.mock("@/lib/storage/shared-suite-live", () => ({ connectSharedSuite: () => () => undefined }));
vi.mock("@/lib/hooks/use-app-navigation", () => ({ useAppNavigation: () => ({ activeView: "todo", ready: true, navigate: vi.fn() }) }));
vi.mock("@/lib/hooks/use-lifeos-calendar-session", () => ({ useLifeOSCalendarSession: () => ({ selectedDate: new Date(), weekAnchor: new Date() }) }));
vi.mock("@/lib/preferences/use-lifeos-preferences", async (original) => {
  const { DEFAULT_PREFERENCES } = await import("@/lib/preferences/preferences");
  return { ...await original<typeof import("@/lib/preferences/use-lifeos-preferences")>(), useLifeOSPreferences: () => ({ preferences: DEFAULT_PREFERENCES, preferencesReady: true }) };
});
vi.mock("@/lib/hooks/use-lifeos-store", () => ({ useLifeOSStore: () => ({ data: { tasks: [task], events: [], routines: [], workSessions: [] } }) }));
vi.mock("@/lib/hooks/use-lifeos-editors", () => ({ useLifeOSEditors: () => ({ sheetOpen: false, routineSheetOpen: false }) }));
vi.mock("@/lib/notifications/use-notification-action-handoff", () => ({ useNotificationActionHandoff: () => ({}) }));
vi.mock("@/lib/integrations/utd/client-view-cache", () => ({ warmLifeOSView: vi.fn() }));
vi.mock("@/lib/todos/use-simple-todo-lists", () => ({ useSimpleTodoLists: () => ({ courses: [], personalLists: [] }) }));
vi.mock("@/components/ios-install-prompt", () => ({ MobileInstallGate: () => null }));
vi.mock("@/components/mobile-profiles-surface", () => ({ MobileProfilesSurface: () => null }));
vi.mock("@/components/lifeos-navigation-shell", () => ({ LifeOSNavigationShell: () => null }));
vi.mock("@/components/lifeos-workspace-views", () => ({
  LifeOSWorkspaceViews: ({ onEditTask }: { onEditTask(id: string): void }) => createElement("button", { onClick: () => onEditTask(task.id) }, "Open task"),
}));
let deleteElsewhere = () => {};
vi.mock("@/lib/hooks/use-shared-todos", () => ({
  useSharedTodos: function useTestTodos() {
    const [tasks, setTasks] = useState([task]);
    deleteElsewhere = () => setTasks([]);
    return { tasks, flush: async () => undefined, mutate: async (kind: string, id: string, patch: Partial<Task>) => {
      mutations(kind, id, patch);
      // The real offline queue redraws before its async acknowledgement resolves.
      flushSync(() => setTasks(kind === "delete" ? [] : [{ ...task, ...patch }]));
      await Promise.resolve();
    } };
  },
}));

it("finds time using the saved task details, because Josh's shared list is not in the calendar workspace", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const fetcher = vi.fn<typeof fetch>(async () => Response.json({ id: "review", status: "ready_for_review", clarifications: [], preview: { schedule: { blocks: [], unscheduled: [] } } }));
  vi.stubGlobal("fetch", fetcher);
  HTMLDialogElement.prototype.showModal = vi.fn(function(this: HTMLDialogElement) { this.open = true; });
  HTMLDialogElement.prototype.close = vi.fn(function(this: HTMLDialogElement) { this.open = false; });
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host);
  const click = async (text: string) => act(async () => [...host.querySelectorAll("button")].find(item => item.textContent?.trim() === text)!.click());
  const proposals = () => fetcher.mock.calls.filter(([url]) => url === "/api/commands/proposals");
  try {
    await act(async () => root.render(createElement(LifeOSApp)));
    await click("Open task");
    await vi.waitFor(async () => {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
      expect(host.querySelector("dialog")).not.toBeNull();
    });
    const minutes = host.querySelector<HTMLInputElement>('[aria-label="Estimated minutes"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(minutes, "45");
      minutes.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click("Find available time");
    await vi.waitFor(() => expect(proposals()).toHaveLength(1));
    expect(JSON.parse(String(proposals()[0][1]?.body)).command.intent).toMatchObject({
      kind: "schedule_task", taskId: task.id, task: { title: task.title, estimatedMinutes: 45, priority: "normal" },
    });
  } finally {
    await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals();
  }
});

it("keeps the app detail sheet mounted through an immediate queued deletion and restores its original identity", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  HTMLDialogElement.prototype.showModal = vi.fn(function(this: HTMLDialogElement) { this.open = true; });
  HTMLDialogElement.prototype.close = vi.fn(function(this: HTMLDialogElement) { this.open = false; });
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host);
  const click = async (text: string) => {
    const button = [...host.querySelectorAll("button")].find(item => item.textContent?.trim() === text);
    expect(button).toBeDefined();
    await act(async () => button!.click());
  };
  try {
    await act(async () => root.render(createElement(LifeOSApp)));
    await click("Open task");
    // The editor chunk loads only after opening; wait for the real dialog.
    await vi.waitFor(async () => {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
      expect(host.querySelector("dialog")).not.toBeNull();
    });
    const originalSheet = host.querySelector("dialog");
    await click("Delete task");
    expect(host.querySelector("dialog")).toBe(originalSheet);
    expect(host.textContent).toContain("Task deleted");
    await click("Undo delete");
    expect(mutations).toHaveBeenLastCalledWith("restore", task.id, task);
    expect(host.textContent).toContain("Task restored.");
    mutations.mockClear();
    await act(async () => deleteElsewhere());
    expect(host.querySelector("dialog")).toBe(originalSheet);
    expect(host.textContent).toContain("deleted on another device");
    expect(mutations).not.toHaveBeenCalled();
    await click("Restore task");
    expect(mutations).toHaveBeenLastCalledWith("restore", task.id, task);
  } finally {
    await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals();
  }
});
