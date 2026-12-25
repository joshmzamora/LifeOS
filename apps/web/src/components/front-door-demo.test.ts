import { expect, it } from "vitest";
import { TAB_KEYS } from "@/lib/preferences/preferences";
import type { Deed } from "@/lib/demo/demo-messages";
import { GUIDE, SCREENS, TRY, nextHint } from "./front-door-demo";

it("names every screen once and gives each something to try", () => {
  expect([...SCREENS].sort()).toEqual([...TAB_KEYS].sort());
  for (const key of SCREENS) expect(GUIDE[key].ask, key).not.toBe("");
  // The demo reports these, so each needs an answer.
  for (const key of TRY) expect(GUIDE[key].deed && GUIDE[key].done, key).toBeTruthy();
});

it("answers what was done, then moves on to what wasn't", () => {
  const did = new Set<Deed>();
  expect(nextHint("chores", did, null)).toEqual({ text: "Check off a chore" });
  did.add("chore");
  expect(nextHint("chores", did, "chore")).toEqual({ text: "Tide got a fish.", to: "tide" });
  expect(nextHint("tide", did, "chore").to).toBeUndefined();
  expect(nextHint("chores", did, null)).toEqual({ text: "Gym: start a workout, check off a set", to: "gym" });
  for (const key of TRY) did.add(GUIDE[key].deed!);
  expect(nextHint("chores", did, null)).toEqual({ text: "That’s Pod." });
});
