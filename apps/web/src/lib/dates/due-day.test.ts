import type { Task } from "@lifeos/core";
import { afterEach, describe, expect, it } from "vitest";
import { taskMatchesFullSearch } from "@/components/simple-todo-task-list";
import { documentTaskSections } from "@/lib/todos/todo-document-import";
import { todoDueState, todoDueTime, todoListPacing } from "@/lib/todos/simple-todo-model";
import { toDateInputValue } from "./calendar";
import { dueDay, endOfDueDay } from "./due-day";

const zone = process.env.TZ;
const use = (timeZone: string) => { process.env.TZ = timeZone; };
afterEach(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });

const ZONES = ["America/Chicago", "America/New_York", "America/Denver", "America/Los_Angeles", "Pacific/Honolulu", "Europe/London", "Asia/Kolkata", "Pacific/Auckland"];
const DAYS = ["2026-03-07", "2026-03-08", "2026-03-09", "2026-07-04", "2026-10-31", "2026-11-01", "2026-11-02", "2026-12-31"];
const task = (due: string): Task => ({ id: "t", title: "Lab", due, completed: false, priority: "normal", schedulingType: "flexible", createdAt: due, updatedAt: due });
/** What the app saved before days belonged to Dallas. */
const savedBefore = (day: string) => new Date(`${day}T23:59:59.999`).toISOString();

describe("due days", () => {
  it("saves the last instant of the day in Dallas from any time zone, as it always has there", () => {
    use("America/Chicago");
    const dallas = DAYS.map(savedBefore);
    for (const name of ZONES) { use(name); expect(DAYS.map(endOfDueDay), name).toEqual(dallas); }
  });

  it("shows the picked day everywhere, for new dates and for ones saved earlier in any zone", () => {
    for (const day of DAYS) for (const savedIn of ZONES) {
      use(savedIn);
      const saved = savedBefore(day);
      for (const due of [saved, endOfDueDay(day)]) for (const shownIn of ZONES) {
        use(shownIn);
        const at = new Date(todoDueTime(task(due))!);
        expect(toDateInputValue(at), `${day} saved in ${savedIn}, shown in ${shownIn}`).toBe(day);
      }
    }
  });

  it("never moves a date in Dallas unless it was saved in a zone further west", () => {
    use("America/Chicago");
    for (const due of ["2026-12-29T05:59:59.999Z", "2026-12-28T06:00:00.000Z", "2026-12-28T18:30:00.000Z", "2026-12-29T05:59:00.000Z", "2026-12-29T07:15:00.000Z"]) {
      expect(todoDueTime(task(due))).toBe(Date.parse(due));
    }
    expect(dueDay(Date.parse("2026-12-29T07:59:59.999Z"))).toBe("2026-12-28");
    expect(todoDueTime(task("not a date"))).toBeNull();
  });

  it.each(["America/New_York", "America/Los_Angeles", "Asia/Kolkata"])("compares it with the device's own day in %s", (name) => {
    use(name);
    const due = task(endOfDueDay("2026-12-28"));
    const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).getTime();
    expect([27, 28, 29].map(day => todoDueState(due, at(day)))).toEqual(["upcoming", "today", "overdue"]);
    expect([todoDueState(due, at(28, 0)), todoDueState(due, at(28, 23)), todoDueState(due, at(29, 0))]).toEqual(["today", "today", "overdue"]);
    expect(todoListPacing([due], at(22))?.dueThisWeek).toBe(1);
    expect(todoListPacing([due], at(21))).toBeNull();
    expect(taskMatchesFullSearch(due, ["2026-12-28"])).toBe(true);
    expect(documentTaskSections([due], [])[0].tasks[0].due).toBe("Dec 28, 2026");
  });
});
