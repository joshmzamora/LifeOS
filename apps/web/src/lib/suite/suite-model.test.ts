import { describe, expect, it } from "vitest";
import {
  MONTHLY_TEMPLATES,
  SUITE_EPOCH_MONDAY,
  WEEKLY_TEMPLATES,
  addMonthKey,
  addWeekKey,
  assigneeFor,
  generateInstances,
  mondayKeyOf,
  monthIndexForKey,
  suitePeriodWindow,
  weekIndexForMonday,
} from "./suite-model";

describe("suite rotation model", () => {
  it("stays on the epoch Monday and advances by whole weeks in America/Chicago", () => {
    expect(new Date(`${SUITE_EPOCH_MONDAY}T00:00:00Z`).getUTCDay()).toBe(1);
    expect(mondayKeyOf(new Date("2026-12-10T12:00:00Z"))).toBe("2026-12-07");
    // Winter (CST, UTC-6): Sunday 6:00 PM and 11:59 PM stay in the outgoing week.
    expect(mondayKeyOf(new Date("2026-12-14T00:00:00Z"))).toBe("2026-12-07");
    expect(mondayKeyOf(new Date("2026-12-14T05:59:59Z"))).toBe("2026-12-07");
    expect(mondayKeyOf(new Date("2026-12-14T06:00:00Z"))).toBe("2026-12-14");
    // Summer (CDT, UTC-5): Sunday 7:00 PM and 11:59 PM stay in the outgoing week.
    expect(mondayKeyOf(new Date("2026-07-13T00:00:00Z"))).toBe("2026-07-06");
    expect(mondayKeyOf(new Date("2026-07-13T04:59:59Z"))).toBe("2026-07-06");
    expect(mondayKeyOf(new Date("2026-07-13T05:00:00Z"))).toBe("2026-07-13");
    // Spring-forward weekend (Mar 8, 2026): Sunday 11:59 PM CDT -> Monday 12:00 AM CDT.
    expect(mondayKeyOf(new Date("2026-03-09T04:59:59Z"))).toBe("2026-03-02");
    expect(mondayKeyOf(new Date("2026-03-09T05:00:00Z"))).toBe("2026-03-09");
    // Fall-back weekend (Nov 1, 2026): Sunday 11:59 PM CST -> Monday 12:00 AM CST.
    expect(mondayKeyOf(new Date("2026-11-02T05:59:59Z"))).toBe("2026-10-26");
    expect(mondayKeyOf(new Date("2026-11-02T06:00:00Z"))).toBe("2026-11-02");
    expect(addWeekKey("2026-12-07", 3)).toBe("2026-12-28");
    expect(weekIndexForMonday("2026-12-07")).toBe(0);
    expect(weekIndexForMonday("2026-11-30")).toBe(-1);
  });

  it("assigns two weekly and two monthly instances to each person", () => {
    const weekly = generateInstances(["2026-12-07"], []);
    expect(weekly).toHaveLength(6);
    expect(WEEKLY_TEMPLATES).toHaveLength(6);
    for (const person of ["josh", "joel", "arav"]) {
      expect(weekly.filter((instance) => instance.assignee === person)).toHaveLength(2);
    }
    const monthly = generateInstances([], ["2026-12"]);
    expect(monthly).toHaveLength(6);
    expect(MONTHLY_TEMPLATES).toHaveLength(6);
    for (const person of ["josh", "joel", "arav"]) {
      expect(monthly.filter((instance) => instance.assignee === person)).toHaveLength(2);
    }
    expect(monthIndexForKey("2026-12")).toBe(0);
    expect(addMonthKey("2026-12", 1)).toBe("2027-01");
  });

  it("rotates so everyone does every weekly chore once over three weeks", () => {
    const weeks = ["2026-12-07", "2026-12-14", "2026-12-21"];
    const instances = generateInstances(weeks, []);
    for (const template of WEEKLY_TEMPLATES) {
      const assignees = instances.filter((instance) => instance.templateId === template.id).map((instance) => instance.assignee);
      expect(new Set(assignees)).toEqual(new Set(["josh", "joel", "arav"]));
    }
    expect(assigneeFor(0, -1)).toBe("arav");
    expect(assigneeFor(8, 0)).toBe("arav");
  });

  it("schedules trash once per week", () => {
    const trash = WEEKLY_TEMPLATES.filter((template) => template.id.startsWith("trash"));
    expect(trash).toHaveLength(1);
    expect(trash.every((template) => template.xp === 10)).toBe(true);
  });

  it("weights monthly deep cleans above weekly chores", () => {
    expect(MONTHLY_TEMPLATES.find((template) => template.id === "kitchen-deep")?.xp).toBe(35);
    expect(MONTHLY_TEMPLATES.find((template) => template.id === "dust")?.xp).toBe(20);
    expect(WEEKLY_TEMPLATES.find((template) => template.id === "mop")?.xp).toBe(20);
    expect(WEEKLY_TEMPLATES.find((template) => template.id === "reset")?.xp).toBe(10);
  });

  it("materializes a window around now with deterministic ids", () => {
    const { weekMondays, monthKeys } = suitePeriodWindow(new Date("2026-12-10T12:00:00Z"));
    expect(weekMondays).toContain("2026-11-30");
    expect(weekMondays).toContain("2026-12-07");
    expect(weekMondays).toContain("2026-12-14");
    expect(monthKeys).toContain("2026-11");
    expect(monthKeys).toContain("2026-12");
    expect(monthKeys).toContain("2027-01");
    const instances = generateInstances(weekMondays, monthKeys);
    const currentWeek = instances.filter((instance) => instance.periodKey === "2026-12-07");
    expect(currentWeek).toHaveLength(6);
    expect(currentWeek[0].id).toBe("weekly:2026-12-07:trash-mon");
    expect(generateInstances(weekMondays, monthKeys)).toEqual(instances);
  });
});
