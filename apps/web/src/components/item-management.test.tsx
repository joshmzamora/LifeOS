import type { Event, LifeOSSnapshot, Task } from "@lifeos/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AddItemSheet } from "./add-item-sheet";
import { InboxView } from "./inbox-view";
import { TodayView } from "./today-view";

const CREATED_AT = "2026-08-09T18:00:00.000Z";

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "task-1",
    title: "Write brief",
    due: "2026-08-10T12:00:00.000Z",
    estimatedMinutes: 75,
    priority: "high",
    schedulingType: "flexible",
    completed: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function event(overrides: Partial<Event> = {}): Event {
  return {
    id: "event-1",
    title: "Weekly class",
    start: "2026-08-10T09:00:00.000Z",
    end: "2026-08-10T10:30:00.000Z",
    category: "Class",
    schedulingType: "optional",
    recurrence: { frequency: "weekly", interval: 2, daysOfWeek: [1] },
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

const handlers = {
  onClose: () => undefined,
  onAddEvent: async () => undefined,
  onUpdateEvent: async () => undefined,
  onAddTask: async () => undefined,
  onUpdateTask: async () => undefined,
};

function checkedRadio(html: string, value: string): boolean {
  return new RegExp(`<input[^>]*(?:value="${value}"[^>]*checked|checked[^>]*value="${value}")`).test(html);
}

describe("task and event management UI", () => {
  it("renders every requested task edit field with current values", () => {
    const html = renderToStaticMarkup(createElement(AddItemSheet, { open: true, task: task(), ...handlers }));

    expect(html).toContain("Edit task");
    expect(html).toContain("value=\"Write brief\"");
    expect(html).toContain("name=\"due\"");
    expect(html).toContain("value=\"2026-08-10\"");
    expect(html).toContain("name=\"estimatedMinutes\"");
    expect(html).toContain("value=\"75\"");
    expect(html).toMatch(/<option value="high" selected="">High<\/option>/);
    expect(html).toMatch(/<option value="true" selected="">Completed<\/option>/);
    expect(checkedRadio(html, "flexible")).toBe(true);
  });

  it("renders recurring event edits with start/end, category, recurrence, and scheduling type", () => {
    const html = renderToStaticMarkup(createElement(AddItemSheet, { open: true, event: event(), ...handlers }));

    expect(html).toContain("Edit event");
    expect(html).toContain("value=\"Weekly class\"");
    expect(html).toContain("name=\"startDate\"");
    expect(html).toContain("name=\"startTime\"");
    expect(html).toContain("name=\"endDate\"");
    expect(html).toContain("name=\"endTime\"");
    expect(html).toMatch(/<option value="weekly" selected="">Every week<\/option>/);
    expect(html).toMatch(/<option selected="" value="Class">Class<\/option>|<option value="Class" selected="">Class<\/option>/);
    expect(checkedRadio(html, "optional")).toBe(true);
  });

  it("renders task and event edit/delete affordances in Inbox and Today", () => {
    const inboxHtml = renderToStaticMarkup(
      createElement(InboxView, {
        tasks: [task({ due: undefined, completed: false })],
        onAdd: () => undefined,
        onToggleTask: () => undefined,
        onEditTask: () => undefined,
        onDeleteTask: () => undefined,
      }),
    );
    expect(inboxHtml).toContain("Edit task: Write brief");
    expect(inboxHtml).toContain("Delete task: Write brief");

    const snapshot: LifeOSSnapshot = {
      events: [event({ recurrence: undefined })],
      tasks: [task({ completed: false })],
      routines: [],
      schemaVersion: 1,
    };
    const todayHtml = renderToStaticMarkup(
      createElement(TodayView, {
        data: snapshot,
        selectedDate: new Date("2026-08-10T12:00:00.000Z"),
        onSelectDate: () => undefined,
        onAdd: () => undefined,
        onToggleTask: () => undefined,
        onEditTask: () => undefined,
        onDeleteTask: () => undefined,
        onEditEvent: () => undefined,
        onDeleteEvent: () => undefined,
        onReload: async () => undefined,
      }),
    );
    expect(todayHtml).toContain("Edit event: Weekly class");
    expect(todayHtml).toContain("Delete event: Weekly class");
    expect(todayHtml).toContain("Edit task: Write brief");
    expect(todayHtml).toContain("Delete task: Write brief");
  });
});
