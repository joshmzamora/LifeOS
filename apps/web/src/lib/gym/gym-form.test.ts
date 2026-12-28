import { expect, it } from "vitest";
import { EXERCISE_LIBRARY } from "./gym-model";
import { formGuide } from "./gym-form";

it("pairs every built-in lift with two distinct illustrated positions and a demo", () => {
  for (const lift of EXERCISE_LIBRARY) {
    const guide = formGuide(lift.id);
    if (lift.muscle === "Cardio") {
      expect(guide).toBeNull();
      continue;
    }
    expect(guide, lift.id).toBeTruthy();
    expect(guide!.start).not.toEqual(guide!.finish);
    expect(guide!.setup).toBeTruthy();
    expect(guide!.action).toBeTruthy();
    expect(new URL(guide!.url).hostname).toBe(lift.id === "smith-row" ? "www.muscleandstrength.com" : "www.strengthlog.com");
  }
  expect(formGuide("custom-bench")).toBeNull();
  expect(formGuide("constructor")).toBeNull();
});

it("distinguishes opposite motions and equipment", () => {
  expect(formGuide("leg-extension")!.start).toEqual(formGuide("seated-leg-curl")!.finish);
  expect(formGuide("smith-bench")!.setup).toContain("safety stops");
  expect(formGuide("db-bench")!.setup).not.toContain("safety stops");
  expect(formGuide("machine-curl")!.setup).toContain("pad");
});
