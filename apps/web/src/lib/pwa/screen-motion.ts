/**
 * How a full screen opens over a tab on a phone, and how it is swiped back.
 *
 * The browser's view transitions show the old and new screens side by side; lifeos.css part 4
 * styles the two. Switching tabs never comes through here: it is instant, as in iPhone apps.
 * Without view transitions every move still happens, just without the slide.
 */
import { flushSync } from "react-dom";
import { isDesktop } from "@/lib/hooks/use-desktop";

type Move = "push" | "pop" | "swipe";

/** What swiping back would do from the screen that is open now. */
export interface BackStep {
  /** Shows the screen behind this one. */
  reveal(): void;
  /** Returns to this one when the swipe is abandoned. */
  undo(): void;
  /** The swipe went through. */
  commit(): void;
}
export interface SwipeBack {
  /** 0 is untouched, 1 is all the way across. */
  move(progress: number): void;
  end(commit: boolean, widthsPerMs?: number): void;
}

const EXIT_MAX_MS = 380;
const EXIT_MIN_MS = 160;
/** The page takes no taps while a transition runs, so none may outlast this by itself. */
const STUCK_MS = 1_500;
/** How fast --ease starts, relative to its average speed. */
const EASE_START = 2.25;
/** The screen behind moves a third as far, which is what makes it look further away. */
const FRONT = (progress: number) => ({ transform: `translateX(${progress * 100}%)` });
const BEHIND = (progress: number) => ({ transform: `translateX(${(progress - 1) * 30}%)`, opacity: .8 + progress * .2 });

let running: ViewTransition | null = null;
let backStep: (() => BackStep | null) | null = null;

/** The app shell owns where Back goes. */
export function setBackSource(source: (() => BackStep | null) | null): void {
  backStep = source;
}
export function canSwipeBack(): boolean {
  return Boolean(backStep?.());
}

function canMove(): boolean {
  return typeof document.startViewTransition === "function" && document.visibilityState !== "hidden"
    && !isDesktop() && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function begin(move: Move, update: () => void): ViewTransition {
  const root = document.documentElement;
  running?.skipTransition();
  root.dataset.lifeosMove = move;
  const transition = document.startViewTransition(() => { flushSync(update); });
  running = transition;
  // A held swipe lasts as long as the finger; its own end() is always called.
  const stuck = move === "swipe" ? undefined : window.setTimeout(() => transition.skipTransition(), STUCK_MS);
  const end = () => {
    window.clearTimeout(stuck);
    if (running !== transition) return;
    running = null;
    delete root.dataset.lifeosMove;
  };
  transition.finished.then(end, end);
  // Skipped before it started, for example by another tap. The update still ran.
  transition.ready.catch(() => undefined);
  return transition;
}

/** Slides a screen in over this one, or this one away. */
export function moveScreen(move: "push" | "pop", update: () => void): void {
  if (canMove()) begin(move, update);
  else update();
}

/** A tab switch must not finish an older slide with its own content. */
export function stopScreenMotion(): void {
  running?.skipTransition();
}

export function startSwipeBack(): SwipeBack | null {
  const step = backStep?.();
  if (!step) return null;
  if (!canMove()) {
    return { move: () => undefined, end: (commit) => { if (commit) { step.reveal(); step.commit(); } } };
  }

  const root = document.documentElement;
  const transition = begin("swipe", step.reveal);
  const played: Animation[] = [];
  const play = (part: string, frames: Keyframe[], options: KeyframeAnimationOptions) => {
    const animation = root.animate(frames, { ...options, fill: "both", pseudoElement: `::view-transition-${part}(root)` });
    played.push(animation);
    return animation;
  };
  // They belong to the page, not this transition: left alone, they would hold the next one open.
  const clear = () => { for (const animation of played) animation.cancel(); };
  transition.finished.then(clear, clear);
  let layers: Animation[] = [];
  let progress = 0;
  let finish: (() => void) | null = null;
  let started = false;

  transition.ready.then(() => {
    // The transition lasts as long as something animates, so hold it open until the finger lifts.
    play("group", [{ opacity: 1 }, { opacity: 1 }], { duration: 1 }).pause();
    layers = [play("old", [FRONT(0), FRONT(1)], { duration: 1000 }), play("new", [BEHIND(0), BEHIND(1)], { duration: 1000 })];
    for (const layer of layers) { layer.pause(); layer.currentTime = progress * 1000; }
  }, () => undefined).then(() => { started = true; finish?.(); });

  return {
    move(next) {
      progress = Math.max(0, Math.min(1, next));
      for (const layer of layers) layer.currentTime = progress * 1000;
    },
    end(commit, speed = 0) {
      finish = async () => {
        finish = null;
        // Something else moved on in the meantime; its screen wins.
        if (running !== transition) { step.commit(); return; }
        if (layers.length) {
          const target = commit ? 1 : 0;
          const toward = commit ? speed : -speed;
          const duration = toward > 0
            ? Math.max(EXIT_MIN_MS, Math.min(EXIT_MAX_MS, EASE_START * Math.abs(target - progress) / toward)) : EXIT_MAX_MS;
          const easing = getComputedStyle(root).getPropertyValue("--ease").trim() || "ease-out";
          const slides = [
            play("old", [FRONT(progress), FRONT(target)], { duration, easing }),
            play("new", [BEHIND(progress), BEHIND(target)], { duration, easing }),
          ];
          await Promise.all(slides.map((slide) => slide.finished)).catch(() => undefined);
          if (running !== transition) { step.commit(); return; }
        }
        // The old screen still covers everything here, so putting it back can't be seen.
        if (commit) step.commit(); else flushSync(step.undo);
        transition.skipTransition();
      };
      if (started) finish();
    },
  };
}
