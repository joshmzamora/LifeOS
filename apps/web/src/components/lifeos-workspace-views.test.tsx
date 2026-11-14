// @vitest-environment jsdom
import { act, createElement, useEffect, useState, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppView } from "./navigation";
import { LifeOSWorkspaceViews } from "./lifeos-workspace-views";

const deferred = vi.hoisted(() => ({
  activateTodo: null as (() => void) | null,
  handledRequests: [] as number[],
}));

// Model a slow first-visit dynamic import: its screen has mounted a loading
// placeholder, but the To Do effect acknowledging Track is not yet available.
vi.mock("next/dynamic", () => ({
  default: () => function DeferredView({ trackOpenRequest, onTrackRequestHandled }: {
    trackOpenRequest?: number;
    onTrackRequestHandled?(request: number): void;
  }) {
    const [ready, setReady] = useState(false);
    useEffect(() => {
      if (trackOpenRequest === undefined) return;
      deferred.activateTodo = () => setReady(true);
      return () => { deferred.activateTodo = null; };
    }, [trackOpenRequest]);
    useEffect(() => {
      if (!ready || !trackOpenRequest) return;
      deferred.handledRequests.push(trackOpenRequest);
      onTrackRequestHandled?.(trackOpenRequest);
    }, [ready, trackOpenRequest, onTrackRequestHandled]);
    if (trackOpenRequest === undefined || !ready) return null;
    return createElement("div", { "data-todo-loaded": "true" }, "To Do loaded");
  },
}));
vi.mock("@/components/upcoming-view", () => ({ UpcomingView: () => createElement("div", null, "Upcoming loaded") }));
vi.mock("@/components/calendar-kind-switcher", () => ({ CalendarKindSwitcher: () => null }));
vi.mock("@/components/lifeos-more-view", () => ({
  LifeOSMoreView: ({ onTrack }: { onTrack(): void }) => createElement("button", { onClick: onTrack }, "Track from More"),
}));

type WorkspaceProps = ComponentProps<typeof LifeOSWorkspaceViews>;
const store = {
  data: { events: [], tasks: [], workSessions: [], routines: [] },
  deleteEvent: vi.fn(),
} as unknown as WorkspaceProps["store"];
const sharedTodos = {
  tasks: [], status: "All changes saved", mutate: vi.fn(), retry: vi.fn(), flush: vi.fn(),
} as unknown as WorkspaceProps["sharedTodos"];
const date = new Date("2026-11-14T12:00:00Z");
const noop = () => undefined;
const noopAsync = async () => undefined;

function Harness() {
  const [activeView, setActiveView] = useState<AppView>("more");
  const [visited, setVisited] = useState<Set<AppView>>(() => new Set(["more"]));
  const changeView = (view: AppView) => {
    setActiveView(view);
    setVisited(current => new Set([...current, view]));
  };
  return createElement("div", null,
    createElement("button", { onClick: () => changeView("upcoming") }, "Upcoming dock"),
    createElement("button", { onClick: () => changeView("todo") }, "To Do dock"),
    createElement("span", { "data-current-view": activeView }),
    createElement(LifeOSWorkspaceViews, {
      activeView, visited, navigationReady: true,
      store, sharedTodos, weekAnchor: date, selectedDate: date,
      preferences: { weekStartsOn: 0 } as WorkspaceProps["preferences"],
      onChangeWeekAnchor: noop, onSelectFromWeek: noop, onAddOnDate: noop,
      onAddTask: noop, onCreateClassTask: noopAsync, onAddUpcomingEvent: noopAsync,
      onChangeView: changeView, onOpenUtd: noop, onEditEvent: noop,
      onEditTask: noop, onApplyTrackedMutation: noopAsync,
      onRescheduleEvent: noopAsync, onChangePreferences: noop,
      onAddRoutine: noop, onEditRoutine: noop, onRunTrackedMutation: noop,
    }),
  );
}

let host: HTMLDivElement;
let root: Root;

async function click(label: string) {
  const button = [...host.querySelectorAll("button")].find(item => item.textContent === label);
  expect(button).toBeTruthy();
  await act(async () => button!.click());
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  deferred.activateTodo = null;
  deferred.handledRequests.length = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(Harness)));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("deferred To Do navigation", () => {
  it("consumes a genuine More to Track request when the lazy screen finishes loading", async () => {
    await click("Track from More");
    expect(host.querySelector('[data-current-view="todo"]')).toBeTruthy();
    expect(deferred.activateTodo).toBeTypeOf("function");
    await act(async () => deferred.activateTodo?.());
    expect(host.querySelector('[data-todo-loaded="true"]')).toBeTruthy();
    expect(deferred.handledRequests).toEqual([1]);
    await click("Upcoming dock");
    await click("To Do dock");
    expect(deferred.handledRequests).toEqual([1]);
  });

  it("discards a Track request when another screen wins before the lazy screen loads", async () => {
    await click("Track from More");
    expect(host.querySelector('[data-current-view="todo"]')).toBeTruthy();
    await click("Upcoming dock");
    expect(host.querySelector('[data-current-view="upcoming"]')).toBeTruthy();
    await click("To Do dock");
    await act(async () => deferred.activateTodo?.());
    expect(host.querySelector('[data-todo-loaded="true"]')).toBeTruthy();
    expect(deferred.handledRequests).toEqual([]);
  });
});
