// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { activeMobileWorkspaceView } from "./native-app-chrome-runtime";

describe("installed iPhone edge-back visual", () => {
  it("selects the current visible Activity page instead of retained hidden Upcoming", () => {
    const workspace = document.createElement("main");
    workspace.className = "workspace";
    const upcoming = document.createElement("div");
    upcoming.className = "view upcoming-calendar-view_shell";
    upcoming.style.setProperty("display", "none", "important");
    const todo = document.createElement("div");
    todo.className = "view simple-todo-view_view";
    const dining = document.createElement("div");
    dining.className = "view unified-campus-view";
    dining.style.setProperty("display", "none", "important");
    workspace.append(upcoming, todo, dining);

    vi.spyOn(upcoming, "getClientRects").mockReturnValue([] as unknown as DOMRectList);
    vi.spyOn(todo, "getClientRects").mockReturnValue([{width: 375}] as unknown as DOMRectList);
    vi.spyOn(dining, "getClientRects").mockReturnValue([] as unknown as DOMRectList);
    expect(activeMobileWorkspaceView(workspace)).toBe(todo);

    vi.mocked(todo.getClientRects).mockReturnValue([] as unknown as DOMRectList);
    vi.mocked(dining.getClientRects).mockReturnValue([{width: 375}] as unknown as DOMRectList);
    expect(activeMobileWorkspaceView(workspace)).toBe(dining);
  });

  it("does not animate a hidden page when no destination is visible", () => {
    const workspace = document.createElement("main");
    workspace.className = "workspace";
    const hidden = document.createElement("div");
    hidden.className = "view";
    workspace.append(hidden);
    vi.spyOn(hidden, "getClientRects").mockReturnValue([] as unknown as DOMRectList);
    expect(activeMobileWorkspaceView(workspace)).toBeNull();
    expect(activeMobileWorkspaceView(null)).toBeNull();
  });
});
