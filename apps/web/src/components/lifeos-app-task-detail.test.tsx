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
vi.mock("@/lib/preferences/use-lifeos-preferences", () => ({ useLifeOSPreferences: () => ({ preferences: { timeFormat: "12-hour" }, preferencesReady: true }) }));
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
vi.mock("@/lib/hooks/use-shared-todos", () => ({
  useSharedTodos: function useTestTodos() {
    const [tasks, setTasks] = useState([task]);
    return { tasks, mutate: async (kind: string, id: string, patch: Partial<Task>) => {
      mutations(kind, id, patch);
      // The real offline queue redraws before its async acknowledgement resolves.
      flushSync(() => setTasks(kind === "delete" ? [] : [{ ...task, ...patch }]));
      await Promise.resolve();
    } };
  },
}));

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
  } finally {
    await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals();
  }
});
