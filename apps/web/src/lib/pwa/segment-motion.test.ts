// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { installSegmentMotion } from "./segment-motion";

const media = { reduced: false };
let stop: () => void;
let slides: Array<{ on: string; from: string; to: string; pseudo?: string | null }>;
const settle = () => new Promise((resolve) => setTimeout(resolve));
const button = (name: string) => [...document.querySelectorAll<HTMLElement>("button")].find(({ textContent }) => textContent === name)!;
/** As React does it: both buttons change in one commit. */
function choose(name: string) {
  for (const option of document.querySelectorAll("button")) option.setAttribute("aria-pressed", String(option.textContent === name));
}

beforeEach(() => {
  media.reduced = false;
  slides = [];
  vi.stubGlobal("matchMedia", () => ({ matches: media.reduced }));
  document.body.innerHTML = '<div class="lifeos-segmented"><button aria-pressed="true">One</button><button aria-pressed="false">Two</button><button aria-pressed="false">Three</button></div><button aria-pressed="false">Chip</button>';
  document.querySelectorAll("button").forEach((option, index) => {
    Object.defineProperties(option, { offsetLeft: { value: 3 + index * 100 }, offsetWidth: { value: 100 } });
    option.animate = ((frames: Keyframe[], options: KeyframeAnimationOptions) => {
      slides.push({ on: option.textContent!, from: String(frames[0].transform), to: String(frames[1].transform), pseudo: options.pseudoElement });
      return { playState: "running", effect: { getComputedTiming: () => ({ progress: .5 }) } };
    }) as unknown as typeof option.animate;
  });
  stop = installSegmentMotion();
});
afterEach(() => { stop(); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

it("starts the new highlight where the old one was", async () => {
  choose("Three");
  await settle();
  expect(slides).toEqual([{ on: "Three", from: "translateX(-200px)", to: "translateX(0)", pseudo: "::before" }]);
});

it("carries on from halfway when chosen again mid-slide", async () => {
  choose("Three");
  await settle();
  choose("One");
  await settle();
  // Halfway from One (3) to Three (203) is 103, which is 100 to the right of One.
  expect(slides[1]).toMatchObject({ on: "One", from: "translateX(100px)" });
});

it("leaves other buttons and reduced motion alone", async () => {
  button("Chip").setAttribute("aria-pressed", "true");
  media.reduced = true;
  choose("Two");
  await settle();
  expect(slides).toEqual([]);
});
