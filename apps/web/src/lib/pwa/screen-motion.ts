/**
 * How a full screen opens over a tab on a phone, and how it is swiped back.
 *
 * The browser's view transitions show the old and new screens side by side; lifeos.css part 4
 * styles the two. Switching tabs never comes through here: it is instant, as in iPhone apps.
 * Without view transitions every move still happens, just without the slide.
 */
import { flushSync } from "react-dom";
import { prefersStill } from "@/lib/pwa/motion-tokens";
import { isDesktop } from "@/lib/hooks/use-desktop";

type Move = "push" | "pop" | "swipe";

/** What swiping back would do from the screen that is open now. */
export interface BackStep {
  /** Shows the screen behind this one. */
  reveal(): void;
  /** Returns to this one when the swipe is abandoned. */
  undo(): void;
  /** The swipe went through; this screen is gone. */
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
const TAP_MS = 350;
/** How long a slide waits for a screen that has never been open before. */
const FIRST_OPEN_MS = 400;
/** How fast --ease starts, relative to its average speed. */
const EASE_START = 2.25;
/** The screen behind moves a third as far, which is what makes it look further away. */
const FRONT = (progress: number) => ({ transform: `translateX(${progress * 100}%)` });
const BEHIND = (progress: number) => ({ transform: `translateX(${(progress - 1) * 30}%)`, opacity: .8 + progress * .2 });

let running: ViewTransition | null = null;
let backStep: (() => BackStep | null) | null = null;
/**
 * A move that is still under way: `now` finishes its screen change at once, `drop` forgets it.
 * The browser runs a transition's update a moment later, and a swipe is only decided once its slide
 * is over, so whatever comes next has to finish it first or it would start from the wrong screen.
 */
let unfinished: { now(): void; drop(): void } | null = null;

/** The app shell owns where Back goes. */
export function setBackSource(source: (() => BackStep | null) | null): void {
  backStep = source;
}
export function canSwipeBack(): boolean {
  // A swipe still sliding back is settled first, and only then is there something to go back from.
  return Boolean(unfinished || backStep?.());
}

function canMove(): boolean {
  return typeof document.startViewTransition === "function" && document.visibilityState !== "hidden"
    && !isDesktop() && !prefersStill();
}

function skip(): void {
  const transition = running;
  running = null;
  delete document.documentElement.dataset.lifeosMove;
  transition?.skipTransition();
}

/** Ends a slide on the screen it was heading for. Call it before deciding where to go next. */
export function settleScreenMotion(): void {
  const move = unfinished;
  unfinished = null;
  skip();
  move?.now();
}

/** Ends a slide and leaves the screen alone, for when the browser itself went back. */
export function dropScreenMotion(): void {
  unfinished?.drop();
  unfinished = null;
  skip();
}

/** A screen opened for the first time is drawn a moment after its change, once its code has started. The slide
 * needs it on the page, or it would carry in a copy of the old screen. Frames stand still meanwhile, so no rAF. */
function arrived(shown: () => boolean): Promise<void> | void {
  if (shown()) return;
  return new Promise((resolve) => {
    const done = () => { observer.disconnect(); window.clearTimeout(limit); resolve(); };
    const observer = new MutationObserver(() => { if (shown()) done(); });
    const limit = window.setTimeout(done, FIRST_OPEN_MS);
    observer.observe(document.body, { attributes: true, childList: true, subtree: true });
  });
}

function begin(move: Move, update: () => void, shown: () => boolean = () => true): ViewTransition {
  const root = document.documentElement;
  root.dataset.lifeosMove = move;
  const transition = document.startViewTransition(() => { flushSync(update); return arrived(shown); });
  running = transition;
  const end = () => { if (running === transition) skip(); };
  transition.finished.then(end, end);
  // Skipped before it started, for example by another tap. The update still runs.
  transition.ready.catch(() => undefined);
  return transition;
}

let passing: AbortController | null = null;
/** During a slide the browser gives every touch to the page as a whole, so hand it to what is there. */
function passTaps(transition: ViewTransition): void {
  passing?.abort(); // One listener, or quick slides would tap twice.
  const mine = passing = new AbortController();
  window.addEventListener("pointerdown", () => transition.skipTransition(), { capture: true, once: true, signal: mine.signal });
  window.addEventListener("click", (event) => {
    if (event.target !== document.documentElement) return;
    document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("button, a, summary, label, input")?.click();
  }, { capture: true, signal: mine.signal });
  // The click of the tap that ended the slide comes after it.
  const stop = () => { window.setTimeout(() => mine.abort(), TAP_MS); };
  transition.finished.then(stop, stop);
}

/** Slides a screen in over this one, or this one away. `shown` tells when the new one is on the page. */
export function moveScreen(move: "push" | "pop", update: () => void, shown?: () => boolean): void {
  settleScreenMotion();
  if (!canMove()) { update(); return; }
  let done = false;
  const now = () => { if (done) return; done = true; update(); };
  const change = { now, drop: () => { done = true; } };
  unfinished = change;
  const transition = begin(move, () => { if (unfinished === change) unfinished = null; now(); }, shown);
  const stuck = window.setTimeout(() => transition.skipTransition(), STUCK_MS);
  const end = () => window.clearTimeout(stuck);
  transition.finished.then(end, end);
  passTaps(transition);
}

export function startSwipeBack(): SwipeBack | null {
  settleScreenMotion();
  const step = backStep?.();
  if (!step) return null;
  if (!canMove()) {
    return { move: () => undefined, end: (commit) => { if (commit) { step.reveal(); step.commit(); } } };
  }

  const root = document.documentElement;
  let revealed = false;
  let going = false;
  const reveal = () => { if (unfinished === swipe && !revealed) { revealed = true; step.reveal(); } };
  const swipe = {
    now() {
      if (going) { if (!revealed) flushSync(step.reveal); step.commit(); }
      else if (revealed) flushSync(step.undo);
    },
    drop: () => undefined,
  };
  unfinished = swipe;
  const transition = begin("swipe", reveal);
  /** False once something else moved on, or the browser ended the slide, as it does when the phone turns. */
  const sliding = () => running === transition && unfinished === swipe;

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

  const started = transition.ready.then(() => {
    if (!sliding()) return;
    // The transition lasts as long as something animates, so hold it open until the finger lifts.
    play("group", [{ opacity: 1 }, { opacity: 1 }], { duration: 1 }).pause();
    layers = [play("old", [FRONT(0), FRONT(1)], { duration: 1000 }), play("new", [BEHIND(0), BEHIND(1)], { duration: 1000 })];
    for (const layer of layers) { layer.pause(); layer.currentTime = progress * 1000; }
  }, () => undefined);

  return {
    move(next) {
      progress = Math.max(0, Math.min(1, next));
      if (sliding()) for (const layer of layers) layer.currentTime = progress * 1000;
    },
    async end(commit, speed = 0) {
      if (unfinished !== swipe) return;
      going = commit;
      passTaps(transition); // The finger is up, so the next touch is a new one.
      await started;
      if (sliding() && layers.length) {
        const target = commit ? 1 : 0;
        const toward = commit ? speed : -speed;
        const duration = toward > 0
          ? Math.max(EXIT_MIN_MS, Math.min(EXIT_MAX_MS, EASE_START * Math.abs(target - progress) / toward)) : EXIT_MAX_MS;
        const easing = getComputedStyle(root).getPropertyValue("--ease").trim() || "ease-out";
        const slides = [
          play("old", [FRONT(progress), FRONT(target)], { duration, easing }),
          play("new", [BEHIND(progress), BEHIND(target)], { duration, easing }),
        ];
        await Promise.race([transition.finished, Promise.all(slides.map((slide) => slide.finished))]).catch(() => undefined);
      }
      if (unfinished !== swipe) return;
      // The old screen still covers everything here, so putting it back can't be seen.
      unfinished = null;
      swipe.now();
      if (running === transition) skip();
    },
  };
}
