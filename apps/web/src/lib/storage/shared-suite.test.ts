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
import { evaluateBadges, leaderboard, weeklyQuestProgress } from "@/lib/suite/gamification";
import { orcaState } from "@/lib/suite/orca";
import { SUITE_PEOPLE, generateInstances, mondayKeyOf, type SuiteInstance } from "@/lib/suite/suite-model";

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

  describe("times", () => {
    const ODD_TIMES = ["+275760-09-13T00:00:00.000Z", "-271821-04-20T00:00:00.000Z", "9999-12-31T23:59:59.999Z", "0001-01-01T00:00:00.000Z", "1 Jan 2026 UTC", "", "soon"];
    const ODD_NUMBERS = [8.64e15, 8.64e15 + 1, Number.MAX_VALUE, Number.MAX_SAFE_INTEGER, 1, -1, 0.5, 253402300800000];
    const chore = { kind: "save-chore", choreId: "c1", title: "Dishes", assignee: null };
    const plan = { id: "e1", title: "Trivia", start: NOW, end: NOW, url: "https://example.com/e1" };
    const run = (state: SuiteState, now: string, ...drafts: object[]) => drafts.reduce<SuiteState>((current, draft, index) => {
      const op = parseSuiteOperation({ id: `op-${index}`, ...draft });
      return op ? projectSuite(current, op, now) : current;
    }, state);
    /** Everything the screens work out from a snapshot. */
    const openScreens = (state: SuiteState) => {
      for (const now of [new Date(NOW), new Date("2027-01-04T06:00:00Z")]) {
        orcaState(state, now);
        for (const range of ["week", "all"] as const) leaderboard(state, range, now);
        for (const actor of SUITE_PEOPLE) { evaluateBadges(state, actor, now); weeklyQuestProgress(state, actor, now); }
        for (const item of state.chores ?? []) { sharedChoreDone(item, now); if (item.completedAt) mondayKeyOf(item.completedAt); }
        for (const { start, end } of state.plans ?? []) for (const time of [start, end]) {
          expect(new Date(time).toISOString() >= "1970" && mondayKeyOf(time) < "2100").toBe(true);
        }
      }
    };

    it("saves a usable time with every change", () => {
      const { state, trash } = stateWithWeek();
      for (const at of [...ODD_NUMBERS, undefined, "soon", null]) for (const time of ODD_TIMES) {
        for (const repeat of ["once", "daily", "weekly", "biweekly", "monthly"]) {
          const next = run(state, NOW,
            { kind: "complete-instance", instanceId: trash.id, actor: "josh", at },
            { kind: "uncomplete-instance", instanceId: trash.id, actor: "josh", completedAt: `not ${time}`, at },
            { kind: "post-xp", event: { id: "e", actor: "josh", kind: "gym", refId: "w", xp: 5, at: time }, at },
            { ...chore, repeat, at }, { kind: "complete-chore", choreId: "c1", actor: "joel", at },
            { kind: "uncomplete-chore", choreId: "c1", completedAt: `not ${time}`, at },
            { kind: "join-plan", actor: "josh", plan, at }, { kind: "join-plan", actor: "josh", plan: { ...plan, id: "e2", start: time, end: time }, at });
          openScreens(next);
          expect(next.instances.find(({ id }) => id === trash.id)).toMatchObject({ completedBy: "josh", completedAt: NOW });
          expect(next.chores).toMatchObject([{ completedBy: "joel", completedAt: NOW }]);
          expect(next.plans!.map(({ id }) => id)).toContain("e1");
          for (const { at: saved } of next.xpEvents) expect([NOW, "2026-01-01T00:00:00.000Z"]).toContain(saved);
        }
      }
    });

    it("repairs a saved snapshot entry by entry", () => {
      const { state, trash, vacuum } = stateWithWeek();
      const good = run(state, NOW, { kind: "complete-instance", instanceId: vacuum.id, actor: "joel" }, { ...chore, repeat: "weekly" },
        { kind: "join-plan", actor: "arav", plan }, { kind: "rename-pet", name: "Splash" },
        { kind: "post-xp", event: { id: "g1", actor: "arav", kind: "gym", refId: "w1", xp: 40 } });
      const xp = good.xpEvents.at(-1)!;
      const [other, broken] = good.instances.filter(({ id }) => id !== trash.id && id !== vacuum.id);
      for (const time of [...ODD_TIMES.filter((value) => value !== "1 Jan 2026 UTC"), 5, null, {}]) {
        const snapshot = parseSuiteSnapshot({
          ...emptySuiteSnapshot(), ...good, revision: 7, epochMonday: time,
          instances: [...good.instances.filter(({ id }) => id !== trash.id && id !== broken.id && id !== other.id),
            { ...trash, completedBy: "josh", completedAt: time }, { ...broken, periodKey: time }, { ...other, title: { a: 1 } }, null, 3],
          xpEvents: [...good.xpEvents, { ...xp, id: "x1", refId: "w2", at: time }, { ...xp, id: "x2", refId: "w2", kind: "gym-reversal", xp: -40 },
            { ...xp, id: "x3", actor: "mallory" }, { ...xp, id: "x4", xp: "40" }, null],
          chores: [...good.chores!, { ...good.chores![0], id: "c2", completedBy: "josh", completedAt: time }, { ...good.chores![0], id: "c3", title: [] }, { ...good.chores![0], id: "c4", repeat: "hourly" }, null],
          plans: [...good.plans!, { ...good.plans![0], id: "e2", start: time }],
        })!;
        expect(snapshot).toMatchObject({ revision: 7, epochMonday: "2026-12-07", pet: { name: "Splash" }, xpEvents: good.xpEvents, plans: good.plans });
        expect(snapshot.instances).toHaveLength(good.instances.length - 2);
        expect(snapshot.instances.find(({ id }) => id === trash.id)).toEqual(trash);
        expect(snapshot.instances.find(({ id }) => id === vacuum.id)!.completedBy).toBe("joel");
        expect(snapshot.chores).toEqual([good.chores![0], { ...good.chores![0], id: "c2" }]);
        openScreens(snapshot);
      }
      // Undamaged data comes back exactly as it was saved.
      const saved = JSON.parse(JSON.stringify({ ...emptySuiteSnapshot(), ...good }));
      expect(parseSuiteSnapshot(saved)).toEqual(saved);
      expect(parseSuiteSnapshot({ revision: 2, instances: "x", xpEvents: good.xpEvents })?.xpEvents).toEqual(good.xpEvents);
    });

    it("keeps taken-back XP taken back when only the reversal's date is damaged", () => {
      const award = { id: "g1", actor: "josh", kind: "gym", refId: "w1", xp: 40, at: NOW };
      const events = parseSuiteSnapshot({ revision: 1, instances: [], xpEvents: [award, { ...award, id: "g2", kind: "gym-reversal", xp: -40, at: "soon" }] })!.xpEvents;
      expect(events.map(({ xp, at }) => [xp, at])).toEqual([[40, NOW], [-40, NOW]]);
    });

    it("uses the server's time for a phone whose clock is ahead, and keeps late changes at their own", () => {
      const { state, trash } = stateWithWeek();
      const ahead = Date.parse(NOW) + 30 * 86_400_000;
      const add = { ...chore, repeat: "daily" };
      const plans = [{ ...plan, id: "soon", end: "2026-12-15T03:00:00Z" }, { ...plan, id: "later", end: "2026-12-22T03:00:00Z" }];
      const before = run(state, NOW, add, { ...add, choreId: "once", repeat: "once" }, { kind: "complete-chore", choreId: "once", actor: "joel" },
        ...plans.map((value) => ({ kind: "join-plan", actor: "joel", plan: value })));
      const after = run(before, NOW, { kind: "complete-chore", choreId: "c1", actor: "josh", at: ahead },
        { kind: "join-plan", actor: "josh", plan: { ...plan, id: "new", end: "2027-02-01T00:00:00Z" }, at: ahead }, { ...add, choreId: "c2", at: ahead });
      expect(after.plans!.map(({ id }) => id)).toEqual(["soon", "later", "new"]);
      expect(after.chores!.map(({ id }) => id)).toEqual(["c1", "once", "c2"]);
      expect(after.chores![0].completedAt).toBe(NOW);
      const nextDay = run(after, "2026-12-11T20:00:00.000Z", { kind: "complete-chore", choreId: "c1", actor: "joel", at: Date.parse("2026-12-11T19:00:00Z") });
      expect(nextDay.chores![0]).toEqual({ ...before.chores![0], completedBy: "joel", completedAt: "2026-12-11T19:00:00.000Z" });
      const late = run(state, "2027-01-20T12:00:00.000Z", { kind: "complete-instance", instanceId: trash.id, actor: "josh", at: Date.parse(NOW) });
      expect(late.xpEvents[0].at).toBe(NOW);
    });

    it("lets a real check-off replace one already saved for a time still to come", () => {
      for (const repeat of ["daily", "weekly", "biweekly"] as const) {
        const saved: SuiteState = { instances: [], xpEvents: [], chores: [{ id: "c1", title: "Dishes", assignee: null, repeat, completedBy: "josh", completedAt: "2027-01-22T22:28:47.497Z" }] };
        expect(run(saved, NOW, { kind: "complete-chore", choreId: "c1", actor: "joel", at: Date.parse(NOW) - 1000 }).chores![0].completedBy).toBe("joel");
      }
    });

    it("undoes a completion by the phone's time or the server's, and leaves a roommate's alone", () => {
      const { state, trash } = stateWithWeek();
      for (const at of [Date.parse(NOW) + 86_400_000, 1000]) {
        const claimed = new Date(at).toISOString();
        const server = run(state, NOW, { ...chore, repeat: "daily" }, { kind: "complete-instance", instanceId: trash.id, actor: "josh", at }, { kind: "complete-chore", choreId: "c1", actor: "josh", at });
        const phone = run(state, claimed, { kind: "complete-instance", instanceId: trash.id, actor: "josh", at });
        // The same event on both, so it is celebrated once.
        expect(server.xpEvents[0].id).toBe(phone.xpEvents[0].id);
        const cached = parseSuiteSnapshot(JSON.parse(JSON.stringify({ ...emptySuiteSnapshot(), ...server })))!;
        const undo = (from: SuiteState, completedAt: string) => run(from, NOW,
          { kind: "uncomplete-instance", instanceId: trash.id, actor: "josh", completedAt, at }, { kind: "uncomplete-chore", choreId: "c1", completedAt, at });
        for (const completedAt of [claimed, NOW]) {
          const undone = undo(cached, completedAt);
          expect(undone.instances.find(({ id }) => id === trash.id)).toEqual(trash);
          expect(undone.chores![0].completedAt).toBeNull();
          expect(undone.xpEvents.reduce((sum, { xp }) => sum + xp, 0)).toBe(0);
        }
        const joels = run(state, "2026-12-10T11:00:00.000Z", { kind: "complete-instance", instanceId: trash.id, actor: "joel" });
        expect(undo(run(joels, NOW, { kind: "complete-instance", instanceId: trash.id, actor: "josh", at }), claimed)).toEqual(joels);
      }
    });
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

    it.each([
      ["daily", "2026-12-15T18:00:00Z", ["weekly", "biweekly", "monthly", "once"]],
      ["weekly", "2026-12-08T18:00:00Z", ["biweekly", "monthly", "once"]],
      ["biweekly", "2026-12-01T18:00:00Z", ["monthly", "once"]],
      ["monthly", "2026-11-19T18:00:00Z", ["once"]],
    ])("keeps an open %s chore open when it repeats less often", (repeat, finished, longer) => {
      const NOW = "2026-12-16T18:00:00Z";
      const old = run(empty, { ...add, repeat }, { kind: "complete-chore", choreId: "c1", actor: "josh", at: at(finished) });
      expect(sharedChoreDone(old.chores![0], new Date(NOW))).toBe(false);
      for (const next of longer) {
        const [edited] = run(old, { ...add, repeat: next, at: at(NOW) }).chores!;
        expect([next, edited.repeat, edited.completedBy, edited.completedAt]).toEqual([next, next, null, null]);
      }
    });

    it("keeps a completion that still counts, or was made after an edit that arrives late", () => {
      const once = { ...add, repeat: "once" };
      const today = run(empty, { ...add, repeat: "daily" }, { kind: "complete-chore", choreId: "c1", actor: "josh", at: at("2026-12-16T15:00:00Z") });
      expect(run(today, { ...once, at: at("2026-12-16T18:00:00Z") }).chores![0].completedBy).toBe("josh");
      const late = parseSuiteOperation({ id: "late", ...once, at: at("2026-12-10T18:00:00Z") })!;
      expect(projectSuite(today, late, "2026-12-16T18:00:00.000Z").chores).toMatchObject([{ repeat: "once", completedBy: "josh" }]);
    });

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

    it("an edit changes only what was edited, and leaves a removed chore removed", () => {
      const given = run(empty, add, { ...add, assignee: "arav", changed: ["assignee"] });
      const renamed = run(given, { ...add, title: "Pans", changed: ["title"] });
      expect(renamed.chores).toMatchObject([{ title: "Pans", assignee: "arav", repeat: "weekly" }]);
      expect(run(renamed, { ...add, assignee: null, changed: ["assignee"] }).chores).toMatchObject([{ title: "Pans", assignee: null }]);
      const removed = run(given, { kind: "delete-chore", choreId: "c1" });
      expect(run(removed, { ...add, assignee: "josh", changed: ["assignee"] }).chores).toEqual([]);
      // Added, shared, or sent by an earlier version.
      expect(run(removed, add).chores).toHaveLength(1);
      expect(run(given, { ...add, title: "Pans" }).chores).toMatchObject([{ title: "Pans", assignee: "joel" }]);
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

it("only accepts short manual windows and does not persist arbitrary calendar data", () => {
  const start = Date.parse("2027-01-01T05:45:00Z");
  const base = { kind: "meet", id: "a", activity: "free", actor: "josh", start, end: start + 1800000 };
  const op = parseSuiteOperation({ ...base, title: "private", location: "private", replies: { joel: "in" } });
  expect(op).toEqual({ ...base, at: undefined });
  for (const change of [{ end: start }, { end: Infinity }, { end: start + 7_200_001 }, { activity: "constructor" }, { actor: "none" }]) {
    expect(parseSuiteOperation({ ...base, ...change })).toBeNull();
  }
  const before = emptySuiteSnapshot();
  const after = { ...before, ...projectSuite(before, op!, new Date(start).toISOString()) };
  expect(sameSuiteSnapshot(before, after)).toBe(false);
  expect(parseSuiteSnapshot(JSON.parse(JSON.stringify(after)))?.meetups).toEqual(after.meetups);
});
