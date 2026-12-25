import { describe, expect, it, vi } from "vitest";
import { submitTodoDraft, todoDraftTitles } from "./todo-draft";

describe("multi-task drafts", () => {
  it("accepts plain, numbered, and bulleted lines without dropping repeated tasks", () => {
    expect(todoDraftTitles("  Buy milk\r\n\n- Study\n2. Study\n• Call home")).toEqual(["Buy milk", "Study", "Study", "Call home"]);
  });

  it("takes the boxes off a pasted checklist, and leaves other brackets alone", () => {
    expect(todoDraftTitles("- [ ] Milk\n- [x] Eggs\n* [X]  Bread\n- [ ]\n- [draft] Essay\n[x] marks the spot")).toEqual(["Milk", "Eggs", "Bread", "[draft] Essay", "[x] marks the spot"]);
  });

  it("validates the whole draft before queueing any tasks", async () => {
    const create = vi.fn();
    await expect(submitTodoDraft(`Valid\n${"a".repeat(501)}`, create)).rejects.toThrow("500");
    await expect(submitTodoDraft(Array(101).fill("Task").join("\n"), create)).rejects.toThrow("100");
    expect(create).not.toHaveBeenCalled();
  });

  it("retains only the unsaved suffix after a failure, so retry cannot repeat saved tasks", async () => {
    const saved: string[] = [];
    const first = await submitTodoDraft("First\nSecond\nThird", async title => {
      if (title === "Second") throw new Error("Storage full");
      saved.push(title);
    });
    expect(first).toEqual({ added: 1, remaining: "Second\nThird", error: "Storage full" });
    expect(await submitTodoDraft(first.remaining, async title => { saved.push(title); })).toEqual({ added: 2, remaining: "", error: null });
    expect(saved).toEqual(["First", "Second", "Third"]);
  });
});
