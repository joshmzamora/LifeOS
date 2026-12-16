// @vitest-environment jsdom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toDateInputValue } from "@/lib/dates/calendar";
import { useLifeOSCalendarSession } from "./use-lifeos-calendar-session";

let root: Root;
let session: ReturnType<typeof useLifeOSCalendarSession>;

function Harness() {
  const value = useLifeOSCalendarSession();
  useEffect(() => { session = value; }, [value]);
  return null;
}

async function launch() {
  root = createRoot(document.createElement("div"));
  await act(async () => { root.render(createElement(Harness)); });
  // The saved week is restored on the first animation frame.
  await act(async () => { await vi.advanceTimersByTimeAsync(20); });
}

const anchor = () => toDateInputValue(session.weekAnchor);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => window.setTimeout(() => callback(0), 16));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => window.clearTimeout(id));
  sessionStorage.clear();
  // Sunday night, the last day of a Monday-first week.
  vi.setSystemTime(new Date(2026, 10, 15, 23, 59));
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("calendar week anchor", () => {
  it("moves to the new week at midnight and after a night in the background", async () => {
    await launch();
    expect(anchor()).toBe("2026-11-15");
    await act(async () => { await vi.advanceTimersByTimeAsync(2 * 60_000); });
    expect(anchor()).toBe("2026-11-16");

    vi.setSystemTime(new Date(2026, 10, 23, 8));
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(anchor()).toBe("2026-11-23");
    expect(toDateInputValue(session.selectedDate)).toBe("2026-11-23");
  });

  it("stays on a week the user opened, also after a reload", async () => {
    await launch();
    act(() => session.selectFromWeek(new Date(2026, 10, 29, 12)));
    await act(async () => { await vi.advanceTimersByTimeAsync(2 * 60_000); });
    expect(anchor()).toBe("2026-11-29");
    act(() => root.unmount());
    await launch();
    expect(anchor()).toBe("2026-11-29");
  });

  it("opens on today when Today was the last choice before a later reload", async () => {
    await launch();
    act(() => session.selectFromWeek(new Date(2026, 10, 29, 12)));
    act(() => session.selectFromWeek(new Date()));
    act(() => root.unmount());
    vi.setSystemTime(new Date(2026, 10, 24, 9));
    await launch();
    expect(anchor()).toBe("2026-11-24");
  });
});
