// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dropScreenMotion, moveScreen, setBackSource, settleScreenMotion, startSwipeBack } from "./screen-motion";

/** A transition the test finishes by hand, as the browser would once nothing animates. */
interface Fake { ready: Promise<void>; finished: Promise<void>; skipTransition: () => void; skipped: boolean }
let transitions: Fake[];
let animations: Array<{ frames: Keyframe[]; currentTime: number; cancelled: boolean }>;
const media = { reduced: false };
/** Slides that last until something else ends them. */
let holdSlides = false;
const move = () => document.documentElement.dataset.lifeosMove;
const settle = async () => { for (let turn = 0; turn < 12; turn += 1) await Promise.resolve(); };

beforeEach(() => {
  transitions = [];
  animations = [];
  media.reduced = false;
  holdSlides = false;
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("motion") && media.reduced }));
  Object.assign(document, { startViewTransition: (update: () => void) => {
    let finish!: () => void;
    const finished = new Promise<void>((resolve) => { finish = resolve; });
    const fake: Fake = { ready: Promise.resolve().then(update), finished, skipped: false, skipTransition: () => { fake.skipped = true; finish(); } };
    transitions.push(fake);
    return fake;
  } });
  document.documentElement.animate = ((frames: Keyframe[]) => {
    const animation = { frames, currentTime: 0, cancelled: false, pause: () => undefined, cancel() { this.cancelled = true; }, finished: holdSlides ? new Promise(() => undefined) : Promise.resolve() };
    animations.push(animation);
    return animation;
  }) as unknown as typeof document.documentElement.animate;
});
afterEach(async () => {
  dropScreenMotion();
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

it("finishes a swipe first when another starts before its slide is over", async () => {
  for (const goes of [false, true]) {
    holdSlides = true;
    const first = step();
    setBackSource(() => first);
    startSwipeBack()!.move(.3);
    await settle();
    startSwipeBack(); // Its finger is still down, so this one never happened.
    expect(first.undo).toHaveBeenCalledOnce();
    await settle();
    dropScreenMotion();

    const released = step();
    setBackSource(() => released);
    const swipe = startSwipeBack()!;
    await settle();
    swipe.end(goes);
    await settle();
    expect(released.commit).not.toHaveBeenCalled();
    let undone = 0;
    setBackSource(() => { undone = released.undo.mock.calls.length; return step(); });
    startSwipeBack();
    // Decided before the next one asks where Back leads.
    expect(undone).toBe(goes ? 0 : 1);
    expect(released.commit).toHaveBeenCalledTimes(goes ? 1 : 0);
    await settle();
    expect(released.undo).toHaveBeenCalledTimes(goes ? 0 : 1);
    dropScreenMotion();
  }
});

it("still does what the finger decides after the browser ends the slide, as when the phone turns", async () => {
  for (const goes of [false, true]) {
    const back = step();
    setBackSource(() => back);
    const swipe = startSwipeBack()!;
    await settle();
    transitions.at(-1)!.skipTransition();
    await settle();
    swipe.move(.5);
    swipe.end(goes);
    await settle();
    expect(back.commit).toHaveBeenCalledTimes(goes ? 1 : 0);
    expect(back.undo).toHaveBeenCalledTimes(goes ? 0 : 1);
  }
});

it("leaves the screen to the browser's own Back", async () => {
  const back = step();
  setBackSource(() => back);
  const swipe = startSwipeBack()!;
  await settle();
  dropScreenMotion();
  swipe.end(false);
  await settle();
  expect(back.undo).not.toHaveBeenCalled();
  expect(back.commit).not.toHaveBeenCalled();
});

it("shows screens in the order they were opened, even before the first could slide", async () => {
  const order: string[] = [];
  moveScreen("push", () => order.push("Settings"));
  settleScreenMotion();
  order.push("Chores");
  await settle();
  expect(order).toEqual(["Settings", "Chores"]);
});

it("ends a slide when the screen is tapped, and passes the tap on", async () => {
  const button = document.body.appendChild(document.createElement("button"));
  const pressed = vi.fn();
  button.addEventListener("click", pressed);
  document.elementFromPoint = () => button;
  moveScreen("pop", () => undefined);
  await settle();
  window.dispatchEvent(new Event("pointerdown"));
  expect(transitions[0].skipped).toBe(true);
  document.documentElement.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(pressed).toHaveBeenCalledOnce();
  button.click();
  expect(pressed).toHaveBeenCalledTimes(2);
  button.remove();
});

it("ends a released swipe at once when the screen is tapped", async () => {
  holdSlides = true;
  const back = step();
  setBackSource(() => back);
  const swipe = startSwipeBack()!;
  await settle();
  window.dispatchEvent(new Event("pointerdown"));
  expect(transitions[0].skipped).toBe(false); // A second finger while the first still swipes.
  swipe.end(true);
  await settle();
  expect(back.commit).not.toHaveBeenCalled();
  window.dispatchEvent(new Event("pointerdown"));
  expect(transitions[0].skipped).toBe(true);
  await settle();
  expect(back.commit).toHaveBeenCalledOnce();
});

it("has nothing to swipe back to on a first tab", () => {
  setBackSource(() => null);
  expect(startSwipeBack()).toBeNull();
});

it("waits for a screen opened for the first time, so the slide never brings a copy of the old one", async () => {
  let started = false;
  let shown = false;
  moveScreen("push", vi.fn(), () => shown);
  void transitions[0].ready.then(() => { started = true; });
  await settle();
  expect(started).toBe(false);
  shown = true;
  document.body.append(document.createElement("h1"));
  await vi.waitFor(() => expect(started).toBe(true));

  // One that never shows up doesn't hold the page for long.
  vi.useFakeTimers();
  started = false;
  moveScreen("push", vi.fn(), () => false);
  void transitions[1].ready.then(() => { started = true; });
  await settle();
  expect(started).toBe(false);
  vi.advanceTimersByTime(400);
  await settle();
  expect(started).toBe(true);
});
