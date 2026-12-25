import { expect, it } from "vitest";
import { parseSuiteSnapshot, projectSuite, type SuiteState } from "@/lib/storage/shared-suite";
import { FISH_GOAL, keepTideUp, orcaState, tideHour } from "@/lib/suite/orca";
import { SUITE_PEOPLE, mondayKeyOf, personLabel } from "@/lib/suite/suite-model";
import type { UtdEventCandidate } from "@/lib/integrations/utd/localist";
import { sampleDining, sampleEvents, sampleMenu } from "./demo-campus";
import { VISITOR, castSuite, demoSuite, nextFromRoommate, roommatePlan } from "./demo-suite";
import { isCacheableDiningMenu } from "@/lib/integrations/utd/client-view-cache";

// Monday just after the week turned, midweek, and Sunday night; a new year too.
const DAYS = ["2026-12-21T00:20:00Z", "2026-12-24T18:00:00Z", "2026-12-28T03:00:00Z", "2027-01-01T12:00:00Z", "2027-05-12T23:00:00Z"].map((at) => new Date(at));

it.each(DAYS)("starts any day three fish in, and the visitor's two chores meet the goal (%s)", (now) => {
  const suite = demoSuite(now);
  // The app would drop or repair anything its own server couldn't have sent.
  expect(parseSuiteSnapshot(suite)).toEqual(suite);
  const before = orcaState(suite, now);
  expect(before.fish).toBe(3);
  expect(before.stage.id).toBe("adult");
  expect(before.tricks.find(({ id }) => id === "flip")?.learned).toBe(true);
  expect(suite.xpEvents.every(({ at }) => Date.parse(at) <= now.getTime())).toBe(true);

  const yours = suite.instances.filter((item) => item.cadence === "weekly" && item.periodKey === mondayKeyOf(now) && item.assignee === VISITOR);
  expect(yours.map(({ completedBy }) => completedBy)).toEqual([null, null]);
  const last = [...yours, nextFromRoommate(suite, now)!].reduce<SuiteState>((state, { id, assignee }, index) =>
    projectSuite(state, { id: `op-${index}`, kind: "complete-instance", instanceId: id, actor: assignee }, now.toISOString()), suite);
  const after = orcaState(last, now);
  expect(after.fish).toBe(FISH_GOAL);
  // Meeting it brings Tide something new while they look.
  expect(after.world.length).toBe(before.world.length + 1);
});

it("gives the roommates invented names", () => {
  castSuite();
  for (const id of SUITE_PEOPLE) expect(personLabel(id).toLowerCase()).not.toBe(id);
});

it("sends an invented roommate to an event for everyone", () => {
  const now = DAYS[1];
  const plan = roommatePlan(sampleEvents(now), now);
  expect(plan?.plan.title).toBeTruthy();
  const pubs = sampleEvents(now).map((event): UtdEventCandidate => ({ ...event, title: "Happy hour" }));
  expect(roommatePlan(pubs, now)).toBeNull();
});

it("has a menu and dining places the app accepts", () => {
  expect(isCacheableDiningMenu(sampleMenu("2026-12-24"), "2026-12-24")).toBe(true);
  expect(sampleDining(DAYS[1]).locations.length).toBeGreaterThan(3);
});

it("keeps Tide up for a visitor at any hour", () => {
  expect(tideHour(new Date(2026, 11, 24, 2)).asleep).toBe(true);
  keepTideUp();
  expect(tideHour(new Date(2026, 11, 24, 2))).toEqual({ daytime: "dusk", asleep: false });
  expect(tideHour(new Date(2026, 11, 24, 13))).toEqual({ daytime: "day", asleep: false });
});
