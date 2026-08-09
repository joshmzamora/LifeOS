import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlanPreview, type PlanPreviewState } from "./plan-preview";
import type { PlanPreviewViewModel } from "@/lib/planning/plan-preview-client";

function ready(preview: PlanPreviewViewModel): PlanPreviewState {
  return { status: "ready", preview };
}

describe("PlanPreview", () => {
  it("renders successful proposed blocks chronologically", () => {
    const html = renderToStaticMarkup(
      <PlanPreview
        state={ready({
          isEmpty: false,
          warnings: [],
          blocks: [
            {
              id: "block-1",
              entityId: "task-1",
              entityType: "task",
              title: "Write project brief",
              schedulingType: "flexible",
              start: "2026-08-10T09:00:00.000Z",
              end: "2026-08-10T10:00:00.000Z",
              reason: "Priority order.",
            },
            {
              id: "block-2",
              entityId: "routine-1",
              entityType: "routine",
              title: "Evening reset",
              schedulingType: "fixed",
              start: "2026-08-10T18:00:00.000Z",
              end: "2026-08-10T18:30:00.000Z",
              reason: "Preferred window.",
            },
          ],
        })}
      />,
    );

    expect(html).toContain("2 proposed · Not applied");
    expect(html.indexOf("Write project brief")).toBeLessThan(html.indexOf("Evening reset"));
    expect(html).toContain("Task preview");
    expect(html).toContain("Routine preview");
    expect(html).toContain("Nothing has been added to your schedule or changed.");
  });

  it("renders an explicit empty-plan state", () => {
    const html = renderToStaticMarkup(
      <PlanPreview state={ready({ blocks: [], warnings: [], isEmpty: true })} />,
    );

    expect(html).toContain("0 proposed · Not applied");
    expect(html).toContain("Nothing needs planning for this day.");
  });

  it("renders clear unschedulable-item warnings", () => {
    const html = renderToStaticMarkup(
      <PlanPreview
        state={ready({
          blocks: [],
          isEmpty: false,
          warnings: [
            {
              key: "task:task-1:insufficient_capacity",
              entityId: "task-1",
              entityType: "task",
              title: "Write project brief",
              reason: "insufficient_capacity",
              detail: "No conflict-free 60-minute block fits in eligible planning time.",
            },
          ],
        })}
      />,
    );

    expect(html).toContain("Needs attention");
    expect(html).toContain("1 unscheduled");
    expect(html).toContain("Write project brief");
    expect(html).toContain("No conflict-free 60-minute block fits in eligible planning time.");
  });

  it("renders a request-failure state", () => {
    const html = renderToStaticMarkup(
      <PlanPreview
        state={{
          status: "error",
          message: "We couldn’t build a plan preview. Check the Worker connection and try again.",
        }}
      />,
    );

    expect(html).toContain("role=\"alert\"");
    expect(html).toContain("We couldn’t build a plan preview");
    expect(html).toContain("Not applied");
  });
});
