import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { taskDueFromDateInput } from "@/lib/items/item-form-defaults";
import { AddItemSheet } from "./add-item-sheet";

function renderTaskSheet(): string {
  return renderToStaticMarkup(createElement(AddItemSheet, {
    open: true,
    initialKind: "task",
    onClose: () => undefined,
    onProposeEvent: async () => { throw new Error("not submitted"); },
    onProposeTask: async () => { throw new Error("not submitted"); },
    onProposeTaskUpdate: async () => { throw new Error("not submitted"); },
    onApplyProposal: async () => { throw new Error("not applied"); },
    onProposalApplied: () => undefined,
  }));
}

function renderEventSheet(start: Date, end: Date): string {
  return renderToStaticMarkup(createElement(AddItemSheet, {
    open: true,
    initialKind: "event",
    initialDate: start,
    initialEndDate: end,
    onClose: () => undefined,
    onProposeEvent: async () => { throw new Error("not submitted"); },
    onProposeTask: async () => { throw new Error("not submitted"); },
    onProposeTaskUpdate: async () => { throw new Error("not submitted"); },
    onApplyProposal: async () => { throw new Error("not applied"); },
    onProposalApplied: () => undefined,
  }));
}

describe("manual task fallback", () => {
  it("defaults new tasks to flexible so Find time can schedule them", () => {
    const html = renderTaskSheet();
    expect(html).toMatch(/name="schedulingType"[^>]*checked=""[^>]*value="flexible"/);
    expect(html).not.toMatch(/name="schedulingType"[^>]*checked=""[^>]*value="fixed"/);
  });

  it("treats a selected task due date as the end of that day in Dallas", () => {
    expect(taskDueFromDateInput("2026-08-14")).toBe("2026-08-15T04:59:59.999Z");
    expect(taskDueFromDateInput("")).toBeUndefined();
  });

  it("uses human product copy in the advanced fallback", () => {
    const html = renderTaskSheet();
    expect(html).toContain("How flexible is it?");
    expect(html).toContain("Pod will show where it fits before saving anything.");
    expect(html).not.toContain("deterministic schedule preview");
  });
});

describe("calendar range preset", () => {
  it("keeps the exact start and end selected by a calendar drag", () => {
    const start = new Date(2026, 8, 4, 10, 15);
    const end = new Date(2026, 8, 4, 12, 0);
    const html = renderEventSheet(start, end);

    expect(html).toMatch(/name="date" value="2026-09-04"/);
    expect(html).toMatch(/name="start" value="10:15"/);
    expect(html).toMatch(/name="end" value="12:00"/);
  });
});
