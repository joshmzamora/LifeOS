import { describe, expect, it } from "vitest";
import {
  draftHas,
  draftString,
  draftStrings,
  formDraftFromData,
  itemDraftStorageKey,
  routineDraftStorageKey,
} from "./editor-recovery";

describe("standalone editor recovery helpers", () => {
  it("serializes single and repeated form values deterministically", () => {
    const data = new FormData();
    data.append("title", "Morning reset");
    data.append("daysOfWeek", "1");
    data.append("daysOfWeek", "3");
    data.append("daysOfWeek", "5");
    data.append("active", "on");

    expect(formDraftFromData(data)).toEqual({
      title: "Morning reset",
      daysOfWeek: ["1", "3", "5"],
      active: "on",
    });
  });

  it("distinguishes an unchecked restored checkbox from a missing draft", () => {
    expect(draftHas(null, "planNow", true)).toBe(true);
    expect(draftHas({ title: "Draft" }, "planNow", true)).toBe(false);
    expect(draftHas({ planNow: "on" }, "planNow", false)).toBe(true);
  });

  it("reads scalar and repeated draft values with safe fallbacks", () => {
    const draft = {
      title: "Recovered task",
      daysOfWeek: ["2", "4"],
    };
    expect(draftString(draft, "title", "Fallback")).toBe("Recovered task");
    expect(draftString(draft, "missing", "Fallback")).toBe("Fallback");
    expect(draftStrings(draft, "daysOfWeek", [])).toEqual(["2", "4"]);
    expect(draftStrings(draft, "title", [])).toEqual(["Recovered task"]);
  });

  it("scopes draft keys by editor kind and entity", () => {
    expect(itemDraftStorageKey("event")).toBe("lifeos.item-draft.v1:event:new");
    expect(itemDraftStorageKey("task", "task-42")).toBe("lifeos.item-draft.v1:task:task-42");
    expect(routineDraftStorageKey()).toBe("lifeos.routine-draft.v1:new");
    expect(routineDraftStorageKey("routine-7")).toBe("lifeos.routine-draft.v1:routine-7");
  });
});
