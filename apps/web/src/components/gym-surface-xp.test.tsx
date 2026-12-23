// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultGymStateForProfile, loadGymState, saveGymState, type GymState, type GymWorkoutLog } from "@/lib/gym/gym-model";
import { requestGymOpen } from "@/lib/gym/gym-open-request";
import { emptySuiteSnapshot, parseSuiteOperation, projectSuite, type SuiteSnapshot, type XpEvent } from "@/lib/storage/shared-suite";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { activeAwards } from "@/lib/suite/gamification";
import { flushSuiteQueue, postGymXp } from "@/lib/suite/post-xp";

vi.mock("@/lib/storage/personal-state-client", () => ({
  gymPendingSync: async () => false, resolveGymSyncConflict: vi.fn(), queuePersonalStateSync: vi.fn(),
}));

vi.mock("@/lib/hooks/use-shared-suite", () => ({ useSuite: () => ({ snapshot: { xpEvents: [], instances: [], revision: 0, epochMonday: "" }, now: new Date() }) }));

import { DEFAULT_PREFERENCES } from "@/lib/preferences/preferences";
import { PreferencesProvider } from "@/lib/preferences/use-lifeos-preferences";
import { GymSurface } from "./gym-surface";

const exercises = (weight: number, completed = true): GymWorkoutLog["exercises"] => [{
  id: "bench", exerciseId: "bench-press", name: "Bench Press", notes: "",
  sets: [{ id: "s1", weight, reps: 5, rpe: null, completed, type: "working" }],
}];
const log = (id: string, day: number, weight: number): GymWorkoutLog => ({
  id, name: `Session ${id}`, startedAt: `2026-11-0${day}T15:00:00.000Z`, endedAt: `2026-11-0${day}T16:00:00.000Z`,
  notes: "", restSeconds: 90, exercises: exercises(weight),
});
const award = (refId: string, xp: number): XpEvent =>
  ({ id: `xp:gym:${refId}`, actor: "josh", kind: "gym", refId, xp, at: "2026-11-01T16:00:00.000Z" });

let host: HTMLDivElement;
let root: Root;
let server: SuiteSnapshot;
let applied: Set<string>;
let firstRevision = 0;

const total = () => server.xpEvents.reduce((sum, event) => sum + event.xp, 0);
const click = (name: string) => act(async () => {
  // The finish screen ignores taps that come right after it opens.
  if (name === "Undo finish") await new Promise((resolve) => setTimeout(resolve, 650));
  const found = [...document.querySelectorAll<HTMLButtonElement>("button")]
    .find((node) => (node.getAttribute("aria-label") ?? node.textContent ?? "").trim() === name);
  if (!found) throw new Error(`Missing button ${name}`);
  found.click();
  await new Promise((resolve) => setTimeout(resolve, 5));
});
const start = async (patch: Partial<GymState>, events: XpEvent[] = []) => {
  // Revisions only grow, so nothing remembered from an earlier test wins.
  server = { ...emptySuiteSnapshot(), revision: firstRevision += 100, xpEvents: events };
  profileLocalStorage().setItem("lifeos.shared-suite.snapshot.v1", JSON.stringify(server));
  saveGymState({ ...defaultGymStateForProfile("josh"), ...patch });
  await act(async () => { root.render(<PreferencesProvider value={{ ...DEFAULT_PREFERENCES, gymLayout: "detailed" }}><GymSurface locationAutoOpenEnabled={false} /></PreferencesProvider>); });
  await act(async () => { requestGymOpen(); });
};
const deleteWorkout = async (name: string) => {
  const summary = [...host.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")].find((node) => node.textContent?.includes(name))!;
  if (summary.getAttribute("aria-expanded") === "false") await act(async () => summary.click());
  await click("Delete");
  await click("Delete workout");
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
  localStorage.clear();
  localStorage.setItem("lifeos.personal-profile.v1", "josh");
  applied = new Set();
  // History is windowed, so its scroller needs a size in jsdom.
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(640);
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(420);
  // The Worker's rules: one application per operation ID and per event ID.
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const op = parseSuiteOperation(JSON.parse(String(init.body)))!;
    if (!applied.has(op.id)) {
      applied.add(op.id);
      server = { ...server, ...projectSuite(server, op, new Date().toISOString()), revision: server.revision + 1 };
    }
    return Response.json(server);
  }));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe("Gym suite XP", () => {
  it("pays again when an undone workout is finished again", async () => {
    await start({ activeWorkout: { id: "w1", name: "Push", startedAt: "2026-11-05T15:00:00.000Z", notes: "", restSeconds: 90, exercises: exercises(135) } });
    for (let round = 0; round < 3; round++) {
      await click("Finish workout");
      expect(total()).toBe(45);
      expect(activeAwards(server.xpEvents, "gym").map((event) => event.refId)).toEqual(["w1"]);
      await click("Undo finish");
      expect(total()).toBe(0);
      expect(activeAwards(server.xpEvents, "gym")).toEqual([]);
    }
  });

  it("takes the XP back on undo even when the device cannot store the ledger", async () => {
    await start({ activeWorkout: { id: "w1", name: "Push", startedAt: "2026-11-05T15:00:00.000Z", notes: "", restSeconds: 90, exercises: exercises(135) } });
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    await click("Finish workout");
    expect(total()).toBe(45);
    await click("Undo finish");
    expect(total()).toBe(0);
    full.mockRestore();
  });

  it("changes the score once per cycle when a post is repeated or retried offline", async () => {
    await start({ history: [log("a", 1, 135)] }, [award("a", 45)]);
    const online = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockRejectedValue(new TypeError("offline"));
    const entry = loadGymState().history[0];
    for (const mode of ["reversal", "reversal", "restore", "restore", "reversal", "reversal"] as const) postGymXp(entry, [entry], mode);
    vi.mocked(fetch).mockImplementation(online);
    expect(total()).toBe(45);
    await flushSuiteQueue(profileLocalStorage(), "workspace", "josh");
    expect(server.xpEvents.map((event) => event.xp)).toEqual([45, -45, 45, -45]);
    expect(new Set(server.xpEvents.map((event) => event.id)).size).toBe(4);
    expect(server.xpEvents[1].id).toBe("xp:gym-reversal:a");
  });

  it("takes the XP back every time a restored workout is deleted", async () => {
    await start({ history: [log("a", 1, 135)] }, [award("a", 45)]);
    await click("History");
    for (let round = 0; round < 3; round++) {
      await deleteWorkout("Session a");
      expect(total()).toBe(0);
      await click("Undo delete");
      expect(total()).toBe(45);
    }
    expect(loadGymState().history).toHaveLength(1);
  });

  it("reverses the PR bonus that was paid even after a heavier session", async () => {
    await start(
      { history: [log("c", 3, 225), log("b", 2, 185), log("a", 1, 135)] },
      [award("a", 45), { ...award("b", 60), pr: true }, { ...award("c", 60), pr: true }],
    );
    await click("History");
    await deleteWorkout("Session b");
    expect(total()).toBe(105);
    await click("Undo delete");
    expect(total()).toBe(165);
    expect(activeAwards(server.xpEvents, "gym").find((event) => event.refId === "b")?.pr).toBe(true);
  });

  it("leaves the score alone when a workout that never earned XP is deleted", async () => {
    await start({ history: [log("a", 2, 135), log("imported", 1, 135)] }, [award("a", 45)]);
    await click("History");
    await deleteWorkout("Session imported");
    expect(total()).toBe(45);
    await click("Undo delete");
    expect(total()).toBe(45);
  });
});
