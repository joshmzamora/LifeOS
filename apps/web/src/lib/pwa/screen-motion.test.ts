// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { moveScreen, setBackSource, startSwipeBack, stopScreenMotion } from "./screen-motion";

/** A transition the test finishes by hand, as the browser would once nothing animates. */
interface Fake { ready: Promise<void>; finished: Promise<void>; skipTransition: () => void; skipped: boolean }
let transitions: Fake[];
let animations: Array<{ frames: Keyframe[]; currentTime: number; cancelled: boolean }>;
const media = { reduced: false };
const move = () => document.documentElement.dataset.lifeosMove;
const settle = async () => { for (let turn = 0; turn < 12; turn += 1) await Promise.resolve(); };

beforeEach(() => {
  transitions = [];
  animations = [];
  media.reduced = false;
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("motion") && media.reduced }));
  Object.assign(document, { startViewTransition: (update: () => void) => {
    let finish!: () => void;
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    const fake: Fake = { ready: Promise.resolve().then(update), finished, skipped: false, skipTransition: () => { fake.skipped = true; finish(); } };
    transitions.push(fake);
    return fake;
  } });
  document.documentElement.animate = ((frames: Keyframe[]) => {
    const animation = { frames, currentTime: 0, cancelled: false, pause: () => undefined, cancel() { this.cancelled = true; }, finished: Promise.resolve() };
    animations.push(animation);
    return animation;
  }) as unknown as typeof document.documentElement.animate;
});
afterEach(async () => {
  stopScreenMotion();
  await settle();
  setBackSource(null);
  Reflect.deleteProperty(document, "startViewTransition");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const step = () => ({ reveal: vi.fn(), undo: vi.fn(), commit: vi.fn() });

it("slides a screen in, and never keeps the page waiting for a slide that won't end", async () => {
  vi.useFakeTimers();
  const update = vi.fn();
  moveScreen("push", update);
  await settle();
  expect(update).toHaveBeenCalledOnce();
  expect(move()).toBe("push");
  vi.advanceTimersByTime(1_500);
  await settle();
  expect(transitions[0].skipped).toBe(true);
  expect(move()).toBeUndefined();
});

it("still changes screen without view transitions or with reduced motion", () => {
  media.reduced = true;
  const update = vi.fn();
  moveScreen("push", update);
  Reflect.deleteProperty(document, "startViewTransition");
  media.reduced = false;
  moveScreen("pop", update);
  expect(update).toHaveBeenCalledTimes(2);
  expect(transitions).toEqual([]);
});

it("follows the finger, then keeps the screen behind when the swipe goes through", async () => {
  const back = step();
  setBackSource(() => back);
  const swipe = startSwipeBack()!;
  swipe.move(.2);
  await settle();
  expect(back.reveal).toHaveBeenCalledOnce();
  expect(animations.slice(1).map(({ currentTime }) => currentTime)).toEqual([200, 200]);
  swipe.move(.6);
  expect(animations.slice(1).map(({ currentTime }) => currentTime)).toEqual([600, 600]);
  swipe.end(true, .001);
  await settle();
  expect(back.commit).toHaveBeenCalledOnce();
  expect(back.undo).not.toHaveBeenCalled();
  expect(transitions[0].skipped).toBe(true);
  // Left alone, a paused one would hold the next slide open and the page would stop taking taps.
  expect(animations.every(({ cancelled }) => cancelled)).toBe(true);
});

it("puts the screen back when the swipe is abandoned, even before it could start", async () => {
  const back = step();
  setBackSource(() => back);
  startSwipeBack()!.end(false);
  await settle();
  expect(back.reveal).toHaveBeenCalledOnce();
  expect(back.undo).toHaveBeenCalledOnce();
  expect(back.commit).not.toHaveBeenCalled();
});

it("leaves a newer tap in charge of the screen", async () => {
  const back = step();
  setBackSource(() => back);
  const swipe = startSwipeBack()!;
  await settle();
  stopScreenMotion();
  await settle();
  swipe.end(false);
  await settle();
  expect(back.undo).not.toHaveBeenCalled();
});

it("has nothing to swipe back to on a first tab", () => {
  setBackSource(() => null);
  expect(startSwipeBack()).toBeNull();
});
