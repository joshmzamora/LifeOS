// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MobileCalendarGestures } from "./mobile-calendar-gestures";

function touchEvent(type: string, clientX: number): Event {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY: 120 });
  Object.defineProperties(event, {
    isPrimary: { value: true },
    pointerId: { value: 1 },
    pointerType: { value: "touch" },
  });
  return event;
}

describe("mobile Calendar week-boundary swipes", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it.each([
    { direction: "next", startX: 180, endX: 0, initialIndex: 6, targetIndex: 0 },
    { direction: "previous", startX: 0, endX: 180, initialIndex: 0, targetIndex: 6 },
  ])("selects the $direction week's edge day only after the new week renders", async ({ direction, startX, endX, initialIndex, targetIndex }) => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));

    const host = document.createElement("div");
    document.body.append(host);
    const reactRoot = createRoot(host);
    const calendar = document.createElement("div");
    calendar.dataset.weekCalendar = "true";
    calendar.innerHTML = `<header><h1>October 2026</h1><button aria-label="Previous week">Previous</button><button aria-label="Next week">Next</button></header><section aria-label="Week calendar"></section><div class="timelineScroll"><div class="dayColumn" data-selected="true"></div></div>`;
    document.body.append(calendar);
    calendar.querySelector<HTMLElement>(".timelineScroll")!.scrollTo = vi.fn();
    const strip = calendar.querySelector<HTMLElement>('section[aria-label="Week calendar"]')!;
    const selected: string[] = [];

    function renderWeek(prefix: string, selectedIndex: number) {
      strip.replaceChildren(...Array.from({ length: 7 }, (_, index) => {
        const button = document.createElement("button");
        button.className = "dayTab";
        button.dataset.calendarDate = `${prefix}-${index}`;
        button.dataset.selected = String(index === selectedIndex);
        button.textContent = String(index);
        button.addEventListener("click", () => selected.push(button.dataset.calendarDate!));
        return button;
      }));
    }

    renderWeek("old", initialIndex);
    const navigation = calendar.querySelector<HTMLButtonElement>(`button[aria-label="${direction === "next" ? "Next week" : "Previous week"}"]`)!;
    navigation.addEventListener("click", () => {
      window.setTimeout(() => renderWeek("new", targetIndex), 140);
    });

    try {
      await act(async () => { reactRoot.render(createElement(MobileCalendarGestures)); });
      const column = calendar.querySelector<HTMLElement>(".dayColumn")!;
      column.dispatchEvent(touchEvent("pointerdown", startX));
      column.dispatchEvent(touchEvent("pointerup", endX));

      expect(selected).toEqual([]);
      await new Promise((resolve) => window.setTimeout(resolve, 90));
      expect(selected).toEqual([]);
      await new Promise((resolve) => window.setTimeout(resolve, 100));
      expect(selected).toEqual([`new-${targetIndex}`]);
    } finally {
      await act(async () => { reactRoot.unmount(); });
      calendar.remove();
      host.remove();
    }
  });
});
