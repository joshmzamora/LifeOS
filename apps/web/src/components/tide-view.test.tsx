// @vitest-environment jsdom
import { act, Activity } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { emptySuiteSnapshot, type SuiteSnapshot, type XpEvent } from "@/lib/storage/shared-suite";
import { orcaState } from "@/lib/suite/orca";
import { readVisit, rememberVisit } from "@/lib/suite/orca-memory";

const suite = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const water = vi.hoisted(() => ({ play: vi.fn(), props: {} as Record<string, unknown> }));
vi.mock("@/lib/hooks/use-shared-suite", () => ({ useSuite: () => suite.value }));
vi.mock("./tide-water", async () => {
  const { useImperativeHandle } = await import("react");
  return { TideWater: ({ ref, ...props }: { ref: React.Ref<unknown> }) => {
    useImperativeHandle(ref, () => ({ play: water.play, follow: vi.fn(), paint: vi.fn() }), []);
    return <div className="water" data-props={JSON.stringify(props)} />;
  }, useStillOcean: () => false };
});
import { TideView } from "./tide-view";

const NOW = new Date("2026-12-10T18:00:00Z");
const event = (id: string, actor: XpEvent["actor"], kind: XpEvent["kind"], at: string): XpEvent => ({ id, actor, kind, xp: 10, at, refId: id });
const postXp = vi.fn();
const renamePet = vi.fn();
let host: HTMLDivElement;
let root: Root;

const visitedAt = (at: string, xpEvents: XpEvent[] = []) => rememberVisit(orcaState({ xpEvents }, new Date(at)), new Date(at));
const show = async (xpEvents: XpEvent[], more: Partial<SuiteSnapshot> = {}) => {
  suite.value = { snapshot: { ...emptySuiteSnapshot(), xpEvents, ...more }, ready: true, now: NOW, postXp, renamePet };
  await act(async () => root.render(<TideView />));
};
const wait = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });
const line = () => host.querySelector(".tide-line")!.textContent;
const button = (name: string | RegExp) => [...host.querySelectorAll("button")].find((node) => {
  const label = node.getAttribute("aria-label") ?? node.textContent ?? "";
  return typeof name === "string" ? label === name : name.test(label);
})!;
const tap = (name: string | RegExp) => act(async () => button(name).click());

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.useFakeTimers({ now: NOW });
  localStorage.clear();
  localStorage.setItem("lifeos.personal-profile.v1", "josh");
  for (const mock of [water.play, postXp, renamePet]) mock.mockClear();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("greets again after the tab was hidden and keeps a quick tap's reaction", async () => {
  suite.value = { snapshot: emptySuiteSnapshot(), ready: true, now: NOW, postXp, renamePet };
  const tab = (mode: "visible" | "hidden") => act(async () => root.render(<Activity mode={mode}><TideView /></Activity>));
  await tab("visible");
  await tap("Pet");
  await wait(1400);
  expect(line()).not.toContain("spotted you");
  await tab("hidden");
  await tab("visible");
  await wait(1400);
  expect(line()).toContain("spotted you, Josh");
});

it("greets you with what roommates did since your last visit, once", async () => {
  visitedAt("2026-12-09T00:00:00Z");
  await show([event("c1", "joel", "chore", "2026-12-09T10:00:00Z")]);
  await wait(1_400);
  expect(line()).toBe("Joel fed Tide.");
  expect(water.play).toHaveBeenCalledExactlyOnceWith("fish");
  await act(async () => root.unmount());
  root = createRoot(host);
  await show([event("c1", "joel", "chore", "2026-12-09T10:00:00Z")]);
  await wait(1_400);
  expect(water.play).toHaveBeenCalledOnce();
});

it("reacts when a roommate does something while you watch", async () => {
  await show([]);
  await wait(1_400);
  expect(water.play).not.toHaveBeenCalled();
  await show([event("g1", "arav", "gym", NOW.toISOString())]);
  await wait(1);
  expect(water.play).toHaveBeenCalledExactlyOnceWith("hoop");
  expect(line()).toContain("Arav trained Tide");
});

it("puts what the server adds while it opens into one greeting, and greets again on every visit", async () => {
  visitedAt("2026-12-09T00:00:00Z");
  const joel = event("c1", "joel", "chore", "2026-12-09T10:00:00Z");
  const arav = event("g1", "arav", "gym", "2026-12-09T20:00:00Z");
  await show([joel]);
  await wait(600);
  await show([joel, arav]);
  await wait(800);
  expect(line()).toBe("Joel fed Tide. Arav worked out.");
  // Left before it said anything: nothing counts as told.
  await act(async () => root.unmount());
  root = createRoot(host);
  const later = event("c2", "arav", "chore", "2026-12-10T17:00:00Z");
  await show([joel, arav, later]);
  await wait(500);
  await act(async () => root.unmount());
  root = createRoot(host);
  await show([joel, arav, later]);
  await wait(1_400);
  expect(line()).toBe("Arav fed Tide.");
});

it("takes back what was undone, and stops chatting after a while", async () => {
  await show([]);
  await wait(1_400);
  await show([event("c1", "josh", "chore", NOW.toISOString())]);
  await wait(1);
  expect(line()).toBe("You fed Tide · 1 of 6 fish");
  await show([]);
  expect(line()).toBe("Swim with Tide: drag anywhere.");
  await tap("Ball");
  expect(line()).toBe("Good catch.");
  await wait(9_000);
  expect(line()).toBe("Swim with Tide: drag anywhere.");
});

it("shows off something new the suite earned", async () => {
  visitedAt("2026-12-09T00:00:00Z");
  await show(Array.from({ length: 6 }, (_, i) => event(`c${i}`, "joel", "chore", `2026-12-09T1${i}:00:00Z`)));
  await wait(1_400);
  expect(line()).toBe("New: kelp forest. A place to play hide and seek.");
  expect(readVisit()?.goals).toBe(1);
  await tap("More");
  await tap("World");
  expect(host.querySelector(".tide-panel h2")!.textContent).toContain("1 of 10 found");
  expect(host.querySelectorAll(".tide-panel [aria-label='Still a surprise']")).toHaveLength(9);
});

it("plays, opens one panel at a time and changes the shared name", async () => {
  await show([]);
  await tap("Pet");
  expect(water.play).toHaveBeenLastCalledWith("pet");
  expect(host.querySelector(".tide-tabs")).toBeNull();
  await tap("More");
  expect(document.activeElement).toBe(button("Close Week"));
  await tap("Tricks");
  expect(button("Play Hoop jump").disabled).toBe(false);
  expect(button(/^Spin unlocks after 10 more/).disabled).toBe(true);
  await tap("Crew");
  expect(host.querySelectorAll(".tide-panel")).toHaveLength(1);
  expect(host.querySelectorAll(".tide-crew > li")).toHaveLength(3);
  await tap("Crew");
  expect(host.querySelector(".tide-panel")).toBeNull();
  expect(document.activeElement).toBe(button("More"));
  await tap("Rename Tide");
  const input = host.querySelector<HTMLInputElement>("input")!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Willow"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  await tap("Save");
  expect(renamePet).toHaveBeenCalledExactlyOnceWith("Willow");
});

it("greets the viewer on a quiet visit and plays after a second pet without awarding XP", async () => {
  await show([]);
  await wait(1_400);
  expect(line()).toContain("Josh");
  await tap("Pet");
  await tap("Pet");
  expect(water.play).toHaveBeenLastCalledWith("ball");
  expect(postXp).not.toHaveBeenCalled();
});
