import { readSource } from "@/test/read-source";
import { describe, expect, it } from "vitest";

const read = (relativeUrl: string) => readSource(import.meta.url, relativeUrl);

describe("mobile Gym accessibility", () => {
  it("keeps the Progress unit switch at the mobile touch-target floor", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain(".gym-surface_unitSwitch button");
    expect(css).toContain("min-height: 44px;");
  });

  it("keeps set-type toggles and cardio logging at the 44px phone target floor", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain(".gym-surface_setNumber { width: 44px; height: 44px; }");
    expect(css).toContain("grid-template-columns: 44px minmax(62px, 1fr)");
    expect(css).toContain("grid-template-columns: 44px minmax(74px, 1fr)");
    expect(css).toContain(".gym-surface_exerciseHeader strong { white-space: normal; overflow-wrap: anywhere; }");
  });

  it("keeps active-workout and overlay controls at the 44px phone target floor", () => {
    const css = read("../app/lifeos.css");
    expect(css).toContain(".gym-surface_iconButton,\n  .gym-surface_picker > header button,\n  .gym-surface_actionTitle button");
    expect(css).toContain(".gym-surface_finishTop,\n  .gym-surface_sessionMeta button,");
    expect(css).toContain(".gym-surface_sessionTitle input,\n  .gym-surface_setRow input,\n  .gym-surface_previous");
    expect(css).toContain(".gym-surface_routineExercises button {\n    width: 44px;\n    height: 44px;");
    expect(css).toContain(".gym-cardio-field input,\n.gym-cardio-extra input {");
    expect(css).toContain("min-height: 44px;");
  });
});
