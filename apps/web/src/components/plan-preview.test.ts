import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CommittedPlan, PlanPreview, type PlanPreviewState } from "./plan-preview";
import type {
  CommittedPlanBlock,
  PlanPreviewViewModel,
} from "../lib/planning/plan-preview-client";

function ready(preview: PlanPreviewViewModel): PlanPreviewState {
  return { status: "ready", preview };
}

function render(state: PlanPreviewState, onApply?: () => void): string {
  return renderToStaticMarkup(createElement(PlanPreview, { state, onApply }));
}

const taskPreviewBlock = {
  id: "block-1",
  entityId: "session-1",
  entityType: "workSession" as const,
  taskId: "task-1",
  title: "Write project brief",
  schedulingType: "flexible" as const,
  start: "2026-08-10T09:00:00.000Z",
  end: "2026-08-10T10:00:00.000Z",
  reason: "Priority order.",
};

const routinePreviewBlock = {
  id: "block-2",
  entityId: "routine-1",
  entityType: "routine" as const,
  title: "Evening reset",
  schedulingType: "fixed" as const,
  start: "2026-08-10T18:00:00.000Z",
  end: "2026-08-10T18:30:00.000Z",
  reason: "Preferred window.",
};

describe("PlanPreview", () => {
  it("renders successful proposed blocks chronologically with an explicit apply control", () => {
    const html = render(
      ready({
        isEmpty: false,
        warnings: [],
        blocks: [taskPreviewBlock, routinePreviewBlock],
      }),
      () => undefined,
    );

    expect(html).toContain("2 proposed · Not applied");
    expect(html.indexOf("Write project brief")).toBeLessThan(html.indexOf("Evening reset"));
    expect(html).toContain("Work session preview");
    expect(html).toContain("Routine preview");
    expect(html).toContain("preview only until you explicitly apply it");
    expect(html).toContain("Apply Plan");
  });

  it("renders an explicit empty-plan state without an apply control", () => {
    const html = render(ready({ blocks: [], warnings: [], isEmpty: true }), () => undefined);

    expect(html).toContain("0 proposed · Not applied");
    expect(html).toContain("Nothing needs planning for this day.");
    expect(html).not.toContain("Apply Plan");
  });

  it("renders clear unschedulable-item warnings", () => {
    const html = render(
      ready({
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
      }),
    );

    expect(html).toContain("Needs attention");
    expect(html).toContain("1 unscheduled");
    expect(html).toContain("Write project brief");
    expect(html).toContain("No conflict-free 60-minute block fits in eligible planning time.");
  });

  it("renders a request-failure state", () => {
    const html = render({
      status: "error",
      message: "We couldn’t build a plan preview. Check the Worker connection and try again.",
    });

    expect(html).toContain("role=\"alert\"");
    expect(html).toContain("We couldn’t build a plan preview");
    expect(html).toContain("Not applied");
  });

  it("renders successful and duplicate apply states clearly", () => {
    const applied = render({ status: "applied", count: 2, duplicate: false });
    const duplicate = render({ status: "applied", count: 2, duplicate: true });

    expect(applied).toContain("Plan applied");
    expect(applied).toContain("2 committed");
    expect(applied).toContain("Accepted blocks are now committed");
    expect(duplicate).toContain("already applied");
    expect(duplicate).toContain("No duplicate blocks were created");
  });

  it("renders reloaded applied blocks as committed rather than preview items", () => {
    const blocks: CommittedPlanBlock[] = [
      {
        ...taskPreviewBlock,
        appliedAt: "2026-08-09T18:40:00.000Z",
        planFingerprint: "1234567890abcdef",
      },
    ];
    const html = renderToStaticMarkup(createElement(CommittedPlan, { blocks }));

    expect(html).toContain("Committed plan");
    expect(html).toContain("1 applied");
    expect(html).toContain("Write project brief");
    expect(html).toContain("Committed");
    expect(html).not.toContain("Task preview");
  });

  it("offers start and complete actions for committed task execution", () => {
    const committed = {
      ...taskPreviewBlock,
      status: "planned" as const,
      appliedAt: "2026-08-09T18:40:00.000Z",
      planFingerprint: "1234567890abcdef",
    };
    const readyHtml = renderToStaticMarkup(createElement(CommittedPlan, {
      blocks: [committed],
      onStartSession: () => undefined,
      onCompleteSession: () => undefined,
      onSkipSession: () => undefined,
    }));
    const startedHtml = renderToStaticMarkup(createElement(CommittedPlan, {
      blocks: [{ ...committed, status: "in_progress" as const, startedAt: "2026-08-10T09:02:00.000Z" }],
      onStartSession: () => undefined,
      onCompleteSession: () => undefined,
    }));

    expect(readyHtml).toContain("Start");
    expect(readyHtml).not.toContain("Complete");
    expect(startedHtml).toContain("Complete");
    expect(startedHtml).toContain("In progress");
  });
});
