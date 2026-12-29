/**
 * How a screen's content arrives: block after block, from the side you moved toward.
 *
 * Works on whatever a screen renders, so screens need no motion code and look right without it. The
 * new screen is already in place and takes taps at once; only its paint is behind.
 */
import { motionToken, prefersStill } from "@/lib/pwa/motion-tokens";

export type From = "left" | "right" | "below";

const START: Record<From, string> = {
  left: "translateX(-18px)",
  right: "translateX(18px)",
  below: "translateY(22px)",
};
/** What the first frame shows. A new tab is never blank, not even for a moment. */
const FIRST_SEEN: Record<From, number> = { left: .82, right: .82, below: 0 };
const STEP_MS: Record<From, number> = { left: 4, right: 4, below: 30 };
const MOST_BLOCKS = 12;
/** Content that loads this soon after a screen opens arrives too, instead of popping in. */
const LATE_MS = 5_000;
/** These move by themselves, or hold their own scrolling. */
// Virtualizers own each row's transform. An entrance on the same element
// would briefly paint the row at the top of the list during a fast jump.
const LEAVE_ALONE = ".gym-surface_historyList > [data-index], .simple-todo-view_list > [data-index], dialog, [role='dialog'], .sheet-backdrop, .tide-water, .tide-stage, .lifeos-visually-hidden, .lifeos-toast";
const SCREENS = ".workspace, .utd-hub_content";

let playing: Animation[] = [];
let late: { stop(): void } | null = null;

/** The pieces of a screen that should move as one: cards, headings, controls. */
export function blocksIn(root: Element, most = MOST_BLOCKS): HTMLElement[] {
  const blocks: HTMLElement[] = [];
  const tall = window.innerHeight * .4;
  const visit = (element: Element, depth: number) => {
    for (const child of element.children) {
      if (blocks.length >= most) return;
      if (!(child instanceof HTMLElement) || child.matches(LEAVE_ALONE)) continue;
      const box = child.getBoundingClientRect();
      if (!box.height || !box.width) {
        if (getComputedStyle(child).display === "contents") visit(child, depth + 1);
        continue;
      }
      if (box.top > window.innerHeight || box.bottom < 0) continue;
      const opens = child.matches(SCREENS) || (box.height > tall && child.children.length > 0 && depth < 8
        && !/auto|scroll/.test(getComputedStyle(child).overflowY));
      if (opens) visit(child, depth + 1);
      else blocks.push(child);
    }
  };
  visit(root, 0);
  return blocks;
}

function play(blocks: HTMLElement[], from: From, wait = 0): void {
  const timing = from !== "below" ? motionToken("--t-state") : motionToken("--t-spring", "--spring");
  blocks.forEach((block, index) => {
    // A short campus panel can still be showing loading rows when the tab
    // opens. Sliding that container would move the title when it arrives.
    if (from !== "below" && (block.matches("h1, .lifeos-content-panel") || block.querySelector("h1"))) return;
    playing.push(block.animate([{ opacity: FIRST_SEEN[from], transform: START[from] }, { opacity: 1, transform: "none" }],
      { ...timing, delay: wait + index * STEP_MS[from], fill: "backwards" }));
  });
}

const still = () => prefersStill() || document.visibilityState === "hidden" || !("animate" in HTMLElement.prototype);

function watchLate(root: Element, from: From): void {
  late?.stop();
  const observer = new MutationObserver((records) => {
    const added = records.flatMap(({ addedNodes }) => [...addedNodes])
      .filter((node): node is HTMLElement => node instanceof HTMLElement && node.isConnected && !node.matches(LEAVE_ALONE)
        // Rows glide on their own (list-motion.ts), and something already arriving brings its children.
        && !(node.parentElement instanceof HTMLUListElement) && !node.closest(LEAVE_ALONE)
        && !playing.some(({ effect, playState }) => playState !== "finished" && (effect as KeyframeEffect).target?.contains(node)));
    const outer = added.filter((node) => !added.some((other) => other !== node && other.contains(node)));
    const blocks = outer.flatMap((node) => {
      const { height } = node.getBoundingClientRect();
      if (height < 36 || node.getAnimations().length) return [];
      const inside = height > window.innerHeight * .4 ? blocksIn(node) : [];
      return inside.length ? inside : [node];
    });
    if (blocks.length) play(blocks.slice(0, MOST_BLOCKS), from);
  });
  observer.observe(root, { childList: true, subtree: true });
  // What a person opens from here on has its own motion.
  const stop = () => {
    observer.disconnect();
    window.clearTimeout(timer);
    window.removeEventListener("pointerdown", stop, { capture: true });
  };
  const timer = window.setTimeout(stop, from === "below" ? LATE_MS : 600);
  window.addEventListener("pointerdown", stop, { capture: true });
  late = { stop };
}

/**
 * Call right after asking for the new screen. One opened for the first time may still be on its way:
 * React then keeps the old one up, so this waits until `isShown` before it moves anything.
 */
export function enterScreen(from: From, isShown: () => boolean = () => true): void {
  for (const animation of playing) animation.cancel();
  playing = [];
  late?.stop();
  const root = document.querySelector(".workspace");
  if (!root || still()) return;
  const enter = () => {
    play(blocksIn(root), from);
    watchLate(root, from);
  };
  if (isShown()) { enter(); return; }
  // Observers run before the next paint, so the new screen is never seen standing still first.
  const observer = new MutationObserver(() => { if (isShown()) { late?.stop(); enter(); } });
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-active-view", "data-utd-active-section"] });
  const stop = () => { observer.disconnect(); window.clearTimeout(timer); };
  const timer = window.setTimeout(stop, LATE_MS);
  late = { stop };
}

/** The screen under the opening stands still. Only what loads after it is seen arrives. */
export function welcomeLate(): void {
  const root = document.querySelector(".workspace");
  if (root && !still()) watchLate(root, "below");
}

/** Moves only what a control switches: everything after it on the screen. */
export function enterAfter(control: Element, from: From): void {
  if (still()) return;
  const after: HTMLElement[] = [];
  for (let next = control.nextElementSibling; next; next = next.nextElementSibling) if (next instanceof HTMLElement) after.push(next);
  const tall = window.innerHeight * .4;
  play(after.flatMap((element) => {
    if (element.matches(LEAVE_ALONE)) return [];
    const box = element.getBoundingClientRect();
    if (!box.height || box.top > window.innerHeight) return [];
    const inside = box.height > tall && !/auto|scroll/.test(getComputedStyle(element).overflowY) ? blocksIn(element) : [];
    return inside.length ? inside : [element];
  }).slice(0, MOST_BLOCKS), from);
  const root = control.closest(SCREENS);
  if (root) watchLate(root, from);
}

/** The arrows beside Today bring the next days from their side. */
export function installEntrances(): () => void {
  const onClick = (event: MouseEvent) => {
    const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>(".lifeos-stepper > button") : null;
    const header = button?.closest("header");
    if (!button || !header || button.disabled) return;
    const from = button === button.parentElement!.firstElementChild ? "left" : button === button.parentElement!.lastElementChild ? "right" : "below";
    // React has queued its update by now; this runs right after it, still before the next paint.
    queueMicrotask(() => { if (header.isConnected) enterAfter(header, from); });
  };
  document.addEventListener("click", onClick);
  return () => { document.removeEventListener("click", onClick); late?.stop(); };
}
