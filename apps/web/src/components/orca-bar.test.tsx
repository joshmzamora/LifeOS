// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { XpEvent } from "@/lib/storage/shared-suite";
import { OrcaBar } from "./orca-bar";

const { suite } = vi.hoisted(() => ({ suite: { current: {} as Record<string, unknown> } }));
vi.mock("@/lib/hooks/use-shared-suite", () => ({ useSuite: () => suite.current }));
vi.mock("./orca-scene", () => ({ OrcaScene: () => null }));
vi.mock("@/lib/haptics", () => ({ playHaptic: () => undefined }));

let root: Root;
let host: HTMLDivElement;
const event = (id: string, actor: XpEvent["actor"], kind: XpEvent["kind"], at: string): XpEvent =>
  ({ id, actor, kind, refId: id, xp: 10, at: `2026-12-10T${at}:00.000Z` });

async function show(...xpEvents: XpEvent[]) {
  suite.current = { ready: true, now: new Date("2026-12-10T20:00:00Z"), snapshot: { revision: 1, instances: [], xpEvents } };
  await act(async () => root.render(createElement(OrcaBar)));
}
async function reopen(...xpEvents: XpEvent[]) {
  await act(async () => root.unmount());
  root = createRoot(host);
  await show(...xpEvents);
}
const toast = () => host.querySelector(".lifeos-toast")?.textContent ?? null;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  localStorage.setItem("lifeos.personal-profile.v1", "josh");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const old = event("old", "josh", "chore", "09:00");
const tap = event("tap", "josh", "chore", "15:00");
const run = event("run", "joel", "gym", "12:00");
const dishes = event("dishes", "arav", "chore", "13:00");

describe("Tide celebrations", () => {
  it("plays a new moment once, not on first load or after reopening", async () => {
    await show(old);
    expect(toast()).toBeNull();
    await show(old, tap);
    expect(toast()).toBe("+10 XPYou fed Tide · 2 of 6 fish");
    await reopen(old, tap);
    expect(toast()).toBeNull();
  });

  it("celebrates a roommate's workout that synced after a newer moment was shown", async () => {
    await show(old);
    await show(old, tap);
    await show(old, tap, run);
    expect(toast()).toBe("Joel trained Tide · 1 of 6 hoops");
    await reopen(old, tap, run);
    expect(toast()).toBeNull();
  });

  it("counts everything missed even when you tap before the first sync lands", async () => {
    await show(old);
    await reopen(old, tap);
    await show(old, run, dishes, tap);
    expect(toast()).toBe("Arav fed Tide · 1 more while you were away");
  });

  it("does not replay history for a device that remembers only its newest moment", async () => {
    await show(old, run);
    for (const key of Object.keys(localStorage)) if (key.includes("orca.shown")) localStorage.removeItem(key);
    await reopen(old, run);
    expect(toast()).toBeNull();
    await show(old, run, tap);
    expect(toast()).toContain("You fed Tide");
  });

  it("hides the celebration when its moment is undone and stays quiet", async () => {
    await show(old);
    await show(old, tap);
    await show(old, tap, { ...tap, id: "undo", kind: "chore-reversal", xp: -10, at: "2026-12-10T15:01:00.000Z" });
    expect(toast()).toBeNull();
  });
});
