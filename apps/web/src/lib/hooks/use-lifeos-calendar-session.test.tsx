// @vitest-environment jsdom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toDateInputValue } from "@/lib/dates/calendar";
import { useLifeOSCalendarSession } from "./use-lifeos-calendar-session";

let root: Root;
let day: string;

function Harness() {
  const { selectedDate } = useLifeOSCalendarSession();
  useEffect(() => { day = toDateInputValue(selectedDate); }, [selectedDate]);
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.setSystemTime(new Date(2026, 10, 15, 23, 59));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); vi.useRealTimers(); });

it("moves to the new day at midnight and after a night in the background", async () => {
  root = createRoot(document.createElement("div"));
  await act(async () => { root.render(createElement(Harness)); });
  expect(day).toBe("2026-11-15");
  await act(async () => { await vi.advanceTimersByTimeAsync(2 * 60_000); });
  expect(day).toBe("2026-11-16");
  vi.setSystemTime(new Date(2026, 10, 23, 8));
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(day).toBe("2026-11-23");
});
