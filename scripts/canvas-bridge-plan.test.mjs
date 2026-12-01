import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { planCanvasChanges } from "./canvas-bridge-plan.mjs";

const assignment = { type: "assignment", course_id: 5, id: 12, course: "PHYS", title: "Project", due: "2026-12-03T05:59:59Z", submitted: false, url: "https://utdallas.instructure.com/courses/5/assignments/12" };
const current = { id: "lifeos-event", title: "Due: PHYS — Project", start: "2026-12-03T05:59:59.000Z", end: "2026-12-03T06:00:59.000Z", category: "free", schedulingType: "optional", notes: "LifeOS Canvas assignment: 5:assignment:12\nhttps://utdallas.instructure.com/courses/5/assignments/12" };

describe("Canvas bridge reconciliation", () => {
  it("adds only dated and explicitly unsubmitted assignments", () => {
    const changes = planCanvasChanges([assignment, { ...assignment, id: 13, type: "calendar_event" }, { ...assignment, id: 14, submitted: undefined }], []);
    assert.equal(changes.length, 1);
    assert.equal(changes[0].event.start, "2026-12-03T05:59:59.000Z");
  });
  it("does not duplicate unchanged work, and updates a changed deadline", () => {
    assert.deepEqual(planCanvasChanges([assignment, assignment], [current]), []);
    assert.equal(planCanvasChanges([{ ...assignment, due: "2026-12-04T05:59:59Z" }], [current])[0].kind, "update_event");
  });
  it("removes bridge events only when Canvas explicitly says submitted or graded", () => {
    assert.equal(planCanvasChanges([{ ...assignment, submitted: true }], [current])[0].kind, "delete_entity");
    assert.deepEqual(planCanvasChanges([], [current]), []);
    assert.deepEqual(planCanvasChanges([{ ...assignment, submitted: undefined }], [current]), []);
    assert.deepEqual(planCanvasChanges([{ ...assignment, submitted: true }], [{ ...current, notes: "personal event" }]), []);
  });
});
