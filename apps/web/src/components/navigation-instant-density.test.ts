// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { readSource } from "@/test/read-source";
import { settleViewPreload, schedulePrimaryViewPreloads } from "@/lib/navigation/view-preload";

describe("instant navigation and compact shared layout", () => {
  it("treats successful and failed background view preloads as best-effort", async () => {
    await expect(settleViewPreload(Promise.resolve({ default: "loaded" }))).resolves.toBeUndefined();
    await expect(settleViewPreload(Promise.reject(new Error("offline chunk unavailable")))).resolves.toBeUndefined();
    const preload = readSource(import.meta.url, "../lib/navigation/view-preload.ts");
    expect(preload.match(/void settleViewPreload\(import\(/g)).toHaveLength(8);
    expect(preload).toContain('import("@/components/embedded-gym-surface")');
    expect(preload).toContain('import("@/components/utd-hours-panel")');
    const switcher = readSource(import.meta.url, "./calendar-kind-switcher.tsx");
    expect(switcher).toContain("onPointerEnter={preloadPersonalCalendarView}");
    expect(preload).not.toContain('import("@/components/upcoming-view")');
  });
  it("defers optional chunks until a real idle window and cancels startup work on interaction", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    const preload = vi.fn();
    try {
      const cancel = schedulePrimaryViewPreloads(preload);
      vi.advanceTimersByTime(3_000);
      expect(preload).not.toHaveBeenCalled();

      // Touching a tab near the end of startup must leave the main thread clear.
      window.dispatchEvent(new Event("pointerdown"));
      vi.advanceTimersByTime(4_999);
      expect(preload).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(preload).toHaveBeenCalledTimes(1);
      expect(preload).toHaveBeenCalledWith("todo");
      vi.advanceTimersByTime(1_499);
      expect(preload).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      expect(preload).toHaveBeenCalledTimes(2);
      expect(preload).toHaveBeenLastCalledWith("utd");
      cancel();

      const neverPreload = vi.fn();
      const stop = schedulePrimaryViewPreloads(neverPreload);
      stop();
      vi.runAllTimers();
      expect(neverPreload).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("cancels a queued idle preload when the user switches tabs", () => {
    vi.useFakeTimers();
    const idle = vi.fn(() => 42);
    const cancelIdle = vi.fn();
    vi.stubGlobal("requestIdleCallback", idle);
    vi.stubGlobal("cancelIdleCallback", cancelIdle);
    const preload = vi.fn();
    try {
      const cancel = schedulePrimaryViewPreloads(preload);
      vi.advanceTimersByTime(5_000);
      expect(idle).toHaveBeenCalledTimes(1);
      window.dispatchEvent(new Event("lifeos:core-view-changed"));
      expect(cancelIdle).toHaveBeenCalledWith(42);
      expect(preload).not.toHaveBeenCalled();
      cancel();
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it("restores view scroll positions without smooth animated transitions", () => {
    const hook = readSource(import.meta.url, "../lib/hooks/use-app-navigation.ts");
    const mobile = readSource(import.meta.url, "../app/styles/mobile.css");
    expect(hook).toContain('behavior: "instant" as ScrollBehavior');
    expect(mobile).toContain("scroll-behavior: auto;");
    expect(mobile).not.toContain("html {\n    scroll-behavior: smooth;");
  });
  it("switches in one state update, retaining visited screens without idle mounting", () => {
    const app = readSource(import.meta.url, "./lifeos-app.tsx");
    const shell = readSource(import.meta.url, "./lifeos-navigation-shell.tsx");
    expect(app).toContain("setVisited((previous) => previous.has(previousView) && previous.has(view)");
    expect(app).toContain("navigate(view, utdSection)");
    expect(app).toContain("visited={visited}");
    expect(app).not.toContain("visited.current");
    expect(shell).not.toContain('preloadLifeOSView');
    const navigation = readSource(import.meta.url, "./navigation.tsx");
    expect(navigation).toContain('onPointerEnter={() => preloadLifeOSView(item.id)}');
    expect(navigation).toContain('onFocus={() => preloadLifeOSView(item.id)}');
    expect(navigation).toContain('onTouchStart={() => preloadLifeOSView(item.id)}');
  });

  it("keeps heavy retained screens stable when only the active tab changes", () => {
    const app = readSource(import.meta.url, "./lifeos-app.tsx");
    const views = readSource(import.meta.url, "./lifeos-workspace-views.tsx");
    const upcoming = readSource(import.meta.url, "./upcoming-calendar-view.tsx");
    const week = readSource(import.meta.url, "./week-view.tsx");

    expect(app).toContain("const activeViewRef = useRef(activeView)");
    expect(app).toContain("const previousView = activeViewRef.current;");
    expect(app).toContain("}, [navigate, profileId]);");
    expect(views).toContain("const WeekView = memo(dynamic(");
    expect(views).toContain("const UpcomingView = memo(UpcomingViewComponent)");
    expect(views).toContain("const TodoWorkspace = memo(");
    expect(views).toContain("previous.shared.tasks === next.shared.tasks");
    expect(views).toContain("const weekData = useMemo(");
    expect(views).toContain("onOpenTasks={onOpenTasks}");
    expect(upcoming).toContain("} = useMemo(() => buildUpcomingWeekModel({");
    expect(week).toContain("} = useMemo(() => deriveWeekViewData({");
  });

  it("does not refetch Upcoming every time a retained screen is revealed", () => {
    const dataHook = readSource(import.meta.url, "../lib/planning/use-upcoming-calendar-data.ts");
    expect(dataHook).toContain("const RETAINED_VIEW_REFRESH_MS = 5 * 60_000");
    expect(dataHook).toContain("Date.now() - lastAutomaticLoadAt.current < RETAINED_VIEW_REFRESH_MS");
    expect(dataHook).toContain("resolved?.key === requestKey");
    expect(dataHook).toContain("resolved.calendarEvents === calendarEvents");
    expect(dataHook).toContain("resolved.workSessions === workSessions");
    expect(dataHook).toContain("resolved.tasks === tasks");
    expect(dataHook).toContain("resolvedWeekAvailability.current = { key: requestKey, calendarEvents, workSessions, tasks, at: Date.now(), results: next }");
    expect(dataHook).toContain("setAvailabilityById(resolved.results)");
    expect(dataHook).toContain("if (force) setRefreshing(true)");
  });

  it("shows the selected mobile tab without animated lens or glyph delays", () => {
    const components = readSource(import.meta.url, "../app/lifeos.css");
    const nav = components.slice(components.indexOf("/* ===== navigation-simple component"), components.indexOf("/* ===== preferences component"));
    expect(nav).toContain("grid-template-columns: repeat(4, minmax(0, 1fr)) !important;");
    expect(nav.match(/transition: none;/g)?.length).toBeGreaterThanOrEqual(4);
    expect(nav).not.toContain("transform 260ms");
  });
});
