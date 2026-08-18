import type { LifeOSSnapshot, WorkSession } from "@lifeos/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createDailyBriefing } from "@/lib/notifications/notification-coordinator";
import { DailyBriefingCard } from "./daily-briefing-card";

const NOW = "2026-08-10T07:00:00.000Z";

function session(id: string, status: WorkSession["status"], start: string, end: string): WorkSession {
  return {
    id,
    taskId: "report",
    plannedStart: start,
    plannedEnd: end,
    status,
    ...(status === "completed" ? { actual: { actualMinutes: 30, completedAt: end } } : {}),
    planFingerprint: "plan",
    planningWindow: { start: "2026-08-10T00:00:00.000Z", end: "2026-08-11T00:00:00.000Z" },
    timeZone: "UTC",
    chunk: { index: status === "completed" ? 0 : 1, count: 2, plannedMinutes: status === "completed" ? 30 : 60 },
    schedulerReason: "test",
    provenance: { kind: "scheduler" },
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe("daily briefing card", () => {
  it("renders deterministic effort, commitment, and deadline facts with a safe replan action", () => {
    const snapshot: LifeOSSnapshot = {
      schemaVersion: 2,
      tasks: [{
        id: "report",
        title: "Safety report",
        due: "2026-08-10T23:00:00.000Z",
        estimatedMinutes: 180,
        priority: "high",
        schedulingType: "flexible",
        completed: false,
        createdAt: NOW,
        updatedAt: NOW,
      }],
      workSessions: [
        session("done", "completed", "2026-08-10T06:00:00.000Z", "2026-08-10T06:30:00.000Z"),
        session("planned", "planned", "2026-08-10T09:00:00.000Z", "2026-08-10T10:00:00.000Z"),
      ],
      events: [{
        id: "commitment",
        title: "Team check-in",
        start: "2026-08-10T15:00:00.000Z",
        end: "2026-08-10T15:30:00.000Z",
        category: "work",
        schedulingType: "fixed",
        createdAt: NOW,
        updatedAt: NOW,
      }],
      routines: [],
    };
    const briefing = createDailyBriefing(snapshot, NOW, "UTC", "morning");
    const html = renderToStaticMarkup(createElement(DailyBriefingCard, {
      briefing,
      isToday: true,
      onReviewReplan: () => undefined,
    }));

    expect(html).toContain("Day summary");
    expect(html).toContain("Needs a quick review");
    expect(html).toContain("2 work sessions");
    expect(html).toContain("1 hr 30 min planned");
    expect(html).toContain("30 min done");
    expect(html).toContain("1 fixed commitment");
    expect(html).toContain("Safety report · 1 hr 30 min at risk");
    expect(html).toContain("Team check-in");
    expect(html).toContain("3:00 PM");
    expect(html).toContain("Preview replan");
  });

  it("shows a quiet steady state without inventing advice", () => {
    const briefing = createDailyBriefing({ schemaVersion: 2, tasks: [], events: [], routines: [], workSessions: [] }, NOW, "UTC", "evening");
    const html = renderToStaticMarkup(createElement(DailyBriefingCard, { briefing, isToday: true }));

    expect(html).toContain("Today’s progress");
    expect(html).toContain("Steady");
    expect(html).toContain("No scheduled blocks yet");
    expect(html).toContain("No scheduling alerts.");
    expect(html).not.toContain("Needs a quick review");
    expect(html).not.toContain("Preview replan");
  });

  it("explains a schedule conflict without showing contradictory steady-state copy", () => {
    const snapshot: LifeOSSnapshot = {
      schemaVersion: 2,
      tasks: [{
        id: "report",
        title: "Safety report",
        estimatedMinutes: 120,
        priority: "high",
        schedulingType: "flexible",
        completed: false,
        createdAt: NOW,
        updatedAt: NOW,
      }],
      workSessions: [
        session("first", "planned", "2026-08-10T09:00:00.000Z", "2026-08-10T10:00:00.000Z"),
        session("second", "planned", "2026-08-10T09:30:00.000Z", "2026-08-10T10:30:00.000Z"),
      ],
      events: [],
      routines: [],
    };
    const briefing = createDailyBriefing(snapshot, NOW, "UTC", "morning");
    const html = renderToStaticMarkup(createElement(DailyBriefingCard, { briefing, isToday: true }));

    expect(html).toContain("Needs a quick review");
    expect(html).toContain("1 schedule conflict");
    expect(html).not.toContain("No scheduling alerts.");
  });

  it("asks for a missing estimate instead of presenting zero minutes", () => {
    const snapshot: LifeOSSnapshot = {
      schemaVersion: 2,
      tasks: [{
        id: "report",
        title: "Safety report",
        due: "2026-08-10T23:00:00.000Z",
        priority: "high",
        schedulingType: "flexible",
        completed: false,
        createdAt: NOW,
        updatedAt: NOW,
      }],
      workSessions: [],
      events: [],
      routines: [],
    };
    const briefing = createDailyBriefing(snapshot, NOW, "UTC", "morning");
    const html = renderToStaticMarkup(createElement(DailyBriefingCard, { briefing, isToday: true }));

    expect(html).toContain("Safety report needs an estimate");
    expect(html).not.toContain("Safety report (0 min");
  });
});
