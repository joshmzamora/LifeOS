import { describe, expect, it } from "vitest";
import {
  SHARED_CHORE_LIMIT,
  SUITE_WORKSPACE,
  emptySuiteSnapshot,
  parsePetName,
  parseSuiteOperation,
  parseSuiteSnapshot,
  projectSuite,
  sameSuiteSnapshot,
  sharedChoreDone,
  suiteRoute,
  suiteWorkspaceForProfile,
  type SuiteState,
} from "./shared-suite";
import { generateInstances, type SuiteInstance } from "@/lib/suite/suite-model";

const NOW = "2026-12-10T12:00:00.000Z";

function stateWithWeek(): { state: SuiteState; trash: SuiteInstance; vacuum: SuiteInstance } {
  const instances = generateInstances(["2026-12-07"], ["2026-12"]);
  return {
    state: { instances, xpEvents: [] },
    trash: instances.find((instance) => instance.templateId === "trash-mon")!,
    vacuum: instances.find((instance) => instance.templateId === "vacuum")!,
  };
}

describe("shared-suite operations", () => {
  it("validates actors, XP amounts and instance ids at the boundary", () => {
    expect(parseSuiteOperation({ id: "op-1", kind: "complete-instance", instanceId: "weekly:2026-12-07:trash-mon", actor: "joel" }))
      .toMatchObject({ id: "op-1", kind: "complete-instance", instanceId: "weekly:2026-12-07:trash-mon", actor: "joel" });
    expect(parseSuiteOperation({ id: "op-1", kind: "complete-instance", instanceId: "weekly:x", actor: "none" })).toBeNull();
    expect(parseSuiteOperation({ id: "bad id!", kind: "complete-instance", instanceId: "weekly:x", actor: "josh" })).toBeNull();
    expect(parseSuiteOperation({ id: "op-1", kind: "post-xp", event: { id: "xp:gym:1", actor: "arav", kind: "gym", refId: "workout-1", xp: 40 } }))
      .toMatchObject({ kind: "post-xp", event: { id: "xp:gym:1", actor: "arav", kind: "gym", refId: "workout-1", xp: 40 } });
    expect(parseSuiteOperation({ id: "op-1", kind: "post-xp", event: { id: "xp:gym:1", actor: "arav", kind: "gym", refId: "workout-1", xp: 0 } })).toBeNull();
    expect(parseSuiteOperation({ id: "op-1", kind: "post-xp", event: { id: "xp:gym:1", actor: "arav", kind: "gym", refId: "workout-1", xp: 999 } })).toBeNull();
    expect(parseSuiteOperation({ id: "op-1", kind: "post-xp", event: { id: "xp:gym:1", actor: "nobody", kind: "gym", refId: "workout-1", xp: 40 } })).toBeNull();
    expect(parseSuiteOperation(null)).toBeNull();
    expect(parseSuiteOperation({ id: "op-1", kind: "explode" })).toBeNull();
  });

  it("awards completion XP to the completer exactly once", () => {
    const { state, trash } = stateWithWeek();
    const otherActor = trash.assignee === "arav" ? "joel" : "arav";
    const first = projectSuite(state, { id: "op-1", kind: "complete-instance", instanceId: trash.id, actor: otherActor }, NOW);
    const done = first.instances.find((instance) => instance.id === trash.id)!;
    expect(done.completedBy).toBe(otherActor);
    expect(first.xpEvents).toHaveLength(1);
    expect(first.xpEvents[0]).toMatchObject({ actor: otherActor, kind: "chore", xp: 10, refId: trash.id });
    const second = projectSuite(first, { id: "op-2", kind: "complete-instance", instanceId: trash.id, actor: trash.assignee }, NOW);
    expect(second.xpEvents).toHaveLength(1);
    expect(second.instances.find((instance) => instance.id === trash.id)!.completedBy).toBe(otherActor);
  });

  it("nets XP back to zero on uncomplete via a reversal event", () => {
    const { state, vacuum } = stateWithWeek();
    const completed = projectSuite(state, { id: "op-1", kind: "complete-instance", instanceId: vacuum.id, actor: "joel" }, NOW);
    const undone = projectSuite(completed, { id: "op-2", kind: "uncomplete-instance", instanceId: vacuum.id, actor: "joel" }, "2026-12-10T13:00:00.000Z");
    expect(undone.instances.find((instance) => instance.id === vacuum.id)!.completedBy).toBeNull();
    expect(undone.xpEvents.map((event) => event.xp)).toEqual([15, -15]);
    expect(undone.xpEvents.reduce((sum, event) => sum + event.xp, 0)).toBe(0);
    const redone = projectSuite(undone, { id: "op-3", kind: "complete-instance", instanceId: vacuum.id, actor: "arav" }, "2026-12-10T14:00:00.000Z");
    expect(redone.xpEvents.reduce((sum, event) => sum + event.xp, 0)).toBe(15);
    const again = projectSuite(redone, { id: "op-3", kind: "complete-instance", instanceId: vacuum.id, actor: "arav" }, "2026-12-10T14:00:00.000Z");
    expect(again.xpEvents).toHaveLength(redone.xpEvents.length);
  });

  it("undoes only the completion that was on screen", () => {
    const { state, vacuum } = stateWithWeek();
    const done = projectSuite(state, { id: "op-1", kind: "complete-instance", instanceId: vacuum.id, actor: "joel" }, NOW);
    const undo = (completedAt?: string) => projectSuite(done, parseSuiteOperation({
      id: "op-2", kind: "uncomplete-instance", instanceId: vacuum.id, actor: "josh", completedAt,
    })!, "2026-12-10T13:00:00.000Z");
    expect(undo("2026-12-10T11:00:00.000Z")).toEqual(done);
    expect(undo(NOW).xpEvents).toHaveLength(2);
    // Operations queued before this field existed still undo the chore.
    expect(undo().xpEvents).toHaveLength(2);
  });

  it("supports manual reassignment without touching completion", () => {
    const { state, trash } = stateWithWeek();
    const target = trash.assignee === "joel" ? "arav" : "joel";
    const moved = projectSuite(state, { id: "op-1", kind: "reassign-instance", instanceId: trash.id, assignee: target }, NOW);
    expect(moved.instances.find((instance) => instance.id === trash.id)!.assignee).toBe(target);
    expect(moved.xpEvents).toHaveLength(0);
  });

  it("dedupes posted XP events by id so retries cannot double-pay", () => {
    const { state } = stateWithWeek();
    const op = parseSuiteOperation({
      id: "op-gym-1", kind: "post-xp",
      event: { id: "xp:gym:workout-1", actor: "joel", kind: "gym", refId: "workout-1", xp: 55, rcw: true },
    })!;
    const once = projectSuite(state, op, NOW);
    const twice = projectSuite(once, { ...op, id: "op-gym-1-retry" }, NOW);
    expect(twice.xpEvents).toHaveLength(1);
    expect(twice.xpEvents[0]).toMatchObject({ xp: 55, rcw: true, at: NOW });
  });

  it("accepts the curly apostrophe an iPhone keyboard types in a name", () => {
    expect(parsePetName(" Josh\u2019s  orca ")).toBe("Josh's orca");
    expect(parsePetName("<b>")).toBeNull();
    expect(parsePetName("a".repeat(25))).toBeNull();
  });

  it("parses snapshots defensively", () => {
    expect(parseSuiteSnapshot({ revision: 3, instances: [], xpEvents: [] })).toMatchObject({ revision: 3, epochMonday: "2026-12-07" });
    expect(parseSuiteSnapshot({ revision: -1, instances: [], xpEvents: [] })).toBeNull();
    expect(parseSuiteSnapshot({ revision: 1 })).toBeNull();
    expect(parseSuiteSnapshot("nope")).toBeNull();
  });

  it("routes all three profiles to the one suite workspace and rejects none", () => {
    expect(suiteWorkspaceForProfile("josh")).toBe(SUITE_WORKSPACE);
    expect(suiteWorkspaceForProfile("joel")).toBe(SUITE_WORKSPACE);
    expect(suiteWorkspaceForProfile("arav")).toBe(SUITE_WORKSPACE);
    expect(suiteWorkspaceForProfile("none")).toBeNull();
    expect(suiteWorkspaceForProfile(null)).toBeNull();
    const request = (profile: string) => new Request("https://lifeos.example/api/shared-suite", {
      headers: { "x-lifeos-workspace": "123e4567-e89b-12d3-a456-426614174000", "x-lifeos-profile": profile },
    });
    expect(suiteRoute(request("joel"))).toEqual({ workspaceId: SUITE_WORKSPACE });
    expect(suiteRoute(request("none"))).toBeNull();
    const live = new Request("https://lifeos.example/api/shared-suite/live?workspace=123e4567-e89b-12d3-a456-426614174000&profile=arav");
    expect(suiteRoute(live, true)).toEqual({ workspaceId: SUITE_WORKSPACE });
  });

  describe("chores roommates add", () => {
    const at = (iso: string) => Date.parse(iso);
    const run = (state: SuiteState, ...ops: Array<Record<string, unknown>>) => ops.reduce<SuiteState>((current, draft, index) => {
      const op = parseSuiteOperation({ id: `op-${index}`, ...draft });
      if (!op) throw new Error(`Rejected ${JSON.stringify(draft)}`);
      return projectSuite(current, op, new Date(op.at ?? 0).toISOString());
    }, state);
    const empty: SuiteState = { instances: [], xpEvents: [] };
    const add = { kind: "save-chore", choreId: "c1", title: "Dishes", assignee: "joel", repeat: "weekly" };

    it("opens a repeating chore again each period without rescheduling, and pays no XP", () => {
      const done = run(empty, add, { kind: "complete-chore", choreId: "c1", actor: "josh", at: at("2026-12-16T18:00:00Z") });
      const chore = done.chores![0];
      expect(chore).toMatchObject({ assignee: "joel", completedBy: "josh" });
      expect(done.xpEvents).toEqual([]);
      expect(sharedChoreDone(chore, new Date("2026-12-20T12:00:00Z"))).toBe(true);
      expect(sharedChoreDone(chore, new Date("2026-12-21T12:00:00Z"))).toBe(false);
      expect(sharedChoreDone({ ...chore, repeat: "biweekly" }, new Date("2026-12-27T12:00:00Z"))).toBe(true);
      expect(sharedChoreDone({ ...chore, repeat: "biweekly" }, new Date("2026-12-28T12:00:00Z"))).toBe(false);
      expect(sharedChoreDone({ ...chore, repeat: "monthly" }, new Date("2027-01-02T12:00:00Z"))).toBe(false);
      // The evening of the 31st in Dallas is January in UTC, and still counts for December.
      const late = { ...chore, repeat: "monthly" as const, completedAt: "2027-01-01T01:00:00Z" };
      expect(sharedChoreDone(late, new Date("2027-01-01T03:00:00Z"))).toBe(true);
      expect(sharedChoreDone(late, new Date("2027-01-10T12:00:00Z"))).toBe(false);
      // 5 AM UTC is still the same evening in the apartment.
      expect(sharedChoreDone({ ...chore, repeat: "daily" }, new Date("2026-12-17T05:00:00Z"))).toBe(true);
      expect(sharedChoreDone({ ...chore, repeat: "daily" }, new Date("2026-12-17T07:00:00Z"))).toBe(false);
      expect(sharedChoreDone({ ...chore, repeat: "once" }, new Date("2027-12-17T07:00:00Z"))).toBe(true);
    });

    it("credits the first roommate, and a late undo leaves a newer completion alone", () => {
      const first = run(empty, add,
        { kind: "complete-chore", choreId: "c1", actor: "josh", at: at("2026-12-15T18:00:00Z") },
        { kind: "complete-chore", choreId: "c1", actor: "arav", at: at("2026-12-16T18:00:00Z") });
      expect(first.chores![0].completedBy).toBe("josh");
      const nextWeek = run(first, { kind: "complete-chore", choreId: "c1", actor: "arav", at: at("2026-12-22T18:00:00Z") },
        { kind: "uncomplete-chore", choreId: "c1", completedAt: "2026-12-15T18:00:00.000Z" });
      expect(nextWeek.chores![0].completedBy).toBe("arav");
    });

    it("edits in place, removes for everyone and survives a snapshot round trip", () => {
      const edited = run(empty, add, { kind: "complete-chore", choreId: "c1", actor: "josh", at: at("2026-12-15T18:00:00Z") }, { ...add, title: " All  dishes ", assignee: null });
      expect(edited.chores).toMatchObject([{ title: "All dishes", assignee: null, completedBy: "josh" }]);
      const snapshot = { ...emptySuiteSnapshot(), ...edited };
      expect(parseSuiteSnapshot(JSON.parse(JSON.stringify(snapshot)))?.chores).toEqual(edited.chores);
      expect(sameSuiteSnapshot(snapshot, { ...snapshot, chores: [] })).toBe(false);
      expect(run(edited, { kind: "delete-chore", choreId: "c1" }).chores).toEqual([]);
    });

    it("rejects bad input and drops finished one-offs before the list fills up", () => {
      for (const bad of [{ title: " " }, { title: "x".repeat(121) }, { repeat: "hourly" }, { assignee: "mallory" }, { choreId: "a b" }]) {
        expect(parseSuiteOperation({ id: "op", ...add, ...bad })).toBeNull();
      }
      const full: SuiteState = { ...empty, chores: Array.from({ length: SHARED_CHORE_LIMIT }, (_, index) => ({
        id: `old-${index}`, title: "Old", assignee: null, repeat: "once" as const, completedBy: "josh" as const, completedAt: "2026-11-01T00:00:00.000Z",
      })) };
      expect(run(full, { ...add, at: at("2026-12-16T18:00:00Z") }).chores).toMatchObject([{ id: "c1" }]);
    });
  });

  describe("plans", () => {
    const plan = { id: "visit-plano:51:9", title: "Trivia  Night", start: "2026-12-23T01:00:00Z", end: "2026-12-23T03:00:00Z", url: "https://events.visitplano.com/event/trivia", venue: "Legacy Hall" };
    const join = (actor: "josh" | "joel", extra = {}) => ({ kind: "join-plan" as const, actor, plan: { ...plan, ...extra } });
    const apply = (state: SuiteState, ...ops: object[]) => ops.reduce<SuiteState>((current, op, index) => projectSuite(current, parseSuiteOperation({ id: `p${index}`, at: Date.parse("2026-12-22T18:00:00Z"), ...op })!, "2026-12-22T18:00:00Z"), state);
    const none: SuiteState = { instances: [], xpEvents: [] };

    it("gathers who is in, once each, and forgets a plan nobody is in for", () => {
      const both = apply(none, join("josh"), join("joel"), join("joel"));
      expect(both.plans).toEqual([{ ...plan, title: "Trivia Night", going: ["josh", "joel"] }]);
      expect(apply(none, join("josh", { allDay: true, source: "visit-plano" })).plans).toMatchObject([{ allDay: true, source: "visit-plano" }]);
      const leave = (actor: string) => ({ kind: "leave-plan", planId: plan.id, actor });
      expect(apply(both, leave("josh")).plans).toMatchObject([{ going: ["joel"] }]);
      expect(apply(both, leave("josh"), leave("joel"), leave("joel")).plans).toEqual([]);
      expect(apply(none, leave("josh"))).toBe(none);
    });

    it("makes room by dropping what is over, and survives a snapshot round trip", () => {
      const old = apply(none, join("josh", { id: "old", end: "2026-12-20T03:00:00Z", start: "2026-12-20T01:00:00Z" }), join("josh"));
      expect(old.plans!.map(({ id }) => id)).toEqual([plan.id]);
      const snapshot = { ...emptySuiteSnapshot(), ...old };
      expect(parseSuiteSnapshot(JSON.parse(JSON.stringify(snapshot)))?.plans).toEqual(old.plans);
      expect(sameSuiteSnapshot(snapshot, { ...snapshot, plans: [] })).toBe(false);
      expect(parseSuiteSnapshot({ ...snapshot, plans: [{ ...plan, going: ["mallory"] }, { ...plan, url: "javascript:alert(1)", going: ["josh"] }, null] })?.plans).toBeUndefined();
    });

    it("rejects links that aren't web pages and people who don't live here", () => {
      for (const bad of [{ url: "javascript:alert(1)" }, { url: "http://x.y" }, { title: " " }, { start: "soon" }, { id: "a b" }]) expect(parseSuiteOperation({ id: "op", ...join("josh", bad) })).toBeNull();
      expect(parseSuiteOperation({ id: "op", kind: "join-plan", actor: "mallory", plan })).toBeNull();
      expect((parseSuiteOperation({ id: "op", ...join("josh", { image: "data:text/html,x" }) }) as { plan: object }).plan).not.toHaveProperty("image");
    });
  });
});
