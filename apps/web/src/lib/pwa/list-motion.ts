/**
 * Rows glide to their new places when one is added, finished, removed or moved.
 *
 * React changes a list at once. This remembers where its rows were, then plays them from there, so
 * lists need no motion code and stay correct without it. The list's height moves with them, which
 * carries along whatever is below.
 */
import { motionToken, prefersStill } from "@/lib/pwa/motion-tokens";

const LISTS = ".simple-list, .simple-todo-view_list, .chore-board_list, .suite-instances, .home-rows";
/** More rows than this at once is a different list, not a change to this one. */
const MOST_CHANGED = 3;
/** To Do mounts and unmounts rows as it scrolls. */
const SCROLL_QUIET_MS = 150;

interface Layout { height: number; rows: Map<HTMLElement, number> }

/** Where a row belongs, whatever is animating. To Do places its rows with an inline transform. */
function rowTop(row: HTMLElement, list: HTMLElement): number {
  const placed = /translate(?:3d\([^,]+,|Y\()\s*(-?[\d.]+)px/.exec(row.style.transform)?.[1];
  return (row.offsetParent === list ? row.offsetTop : row.offsetTop - list.offsetTop) + Number(placed ?? 0);
}

function layoutOf(list: HTMLElement): Layout {
  const rows = new Map<HTMLElement, number>();
  for (const row of list.children) if (row instanceof HTMLElement) rows.set(row, rowTop(row, list));
  return { height: list.offsetHeight, rows };
}

export function installListMotion(): () => void {
  if (typeof ResizeObserver === "undefined") return () => undefined;
  const layouts = new WeakMap<HTMLElement, Layout>();
  const growing = new WeakMap<HTMLElement, Animation>();
  const gliding = new WeakMap<HTMLElement, Animation>();
  let scrolledAt = -Infinity;
  const scrolls = new WeakMap<Element, number>();
  /** To Do scrolls along when rows change above what is being read; those rows are already in place. */
  const scrolledAlong = (list: HTMLElement) => {
    const scroller = list.closest(".workspace, .utd-hub_content");
    return Boolean(scroller && scroller.scrollTop !== (scrolls.get(scroller) ?? 0));
  };

  // Virtual rows are replaced continuously during a fling. Their old
  // positions are useless until scrolling stops. Measure the final rows once.
  const pending = new Set<HTMLElement>();
  let settleTimer: number | undefined;
  function settle() {
    const remaining = SCROLL_QUIET_MS - (performance.now() - scrolledAt);
    if (remaining > 0) {
      settleTimer = window.setTimeout(settle, Math.ceil(remaining));
      return;
    }
    settleTimer = undefined;
    for (const list of pending) if (list.isConnected) layouts.set(list, layoutOf(list));
    pending.clear();
  }

  const glide = (list: HTMLElement, before: Layout) => {
    if (performance.now() - scrolledAt < SCROLL_QUIET_MS || pending.has(list)) {
      growing.get(list)?.cancel();
      growing.delete(list);
      pending.add(list);
      if (settleTimer === undefined) settleTimer = window.setTimeout(settle, SCROLL_QUIET_MS);
      return;
    }
    const box = list.getBoundingClientRect();
    const height = growing.has(list) ? box.height : before.height;
    // Rows still moving from an earlier change carry on from where they are.
    const under = new Map<HTMLElement, number>();
    for (const row of before.rows.keys()) {
      if (row.isConnected && gliding.has(row)) under.set(row, row.getBoundingClientRect().top - box.top - list.clientTop - rowTop(row, list));
    }
    growing.get(list)?.cancel();
    growing.delete(list);
    const after = layoutOf(list);
    layouts.set(list, after);

    const added = [...after.rows.keys()].filter((row) => !before.rows.has(row));
    const removed = [...before.rows.keys()].filter((row) => !after.rows.has(row));
    const quiet = !before.rows.size || !before.height || !after.height || added.length > MOST_CHANGED || removed.length > MOST_CHANGED
      || scrolledAlong(list) || prefersStill() || document.documentElement.dataset.lifeosMove;
    if (quiet) return;

    const moves = [...after.rows].flatMap(([row, top]) => {
      const start = before.rows.get(row);
      const from = start === undefined ? 0 : start - top + (under.get(row) ?? 0);
      return Math.abs(from) < 2 ? [] : [{ row, from }];
    });
    const resized = Math.abs(height - after.height) >= 2;
    if (!moves.length && !resized) return;

    const timing = motionToken("--t-spring", "--glide");
    for (const { row, from } of moves) {
      gliding.get(row)?.cancel();
      const animation = row.animate([{ transform: `translateY(${from}px)` }, { transform: "translateY(0)" }], { ...timing, composite: "add" });
      gliding.set(row, animation);
      animation.onfinish = () => { if (gliding.get(row) === animation) gliding.delete(row); };
    }
    for (const row of added) row.animate([{ opacity: 0 }, {}], timing);
    if (resized) {
      const animation = list.animate([{ height: `${height}px`, overflow: "clip" }, { height: `${after.height}px`, overflow: "clip" }], timing);
      growing.set(list, animation);
      animation.onfinish = () => { if (growing.get(list) === animation) { growing.delete(list); layouts.set(list, layoutOf(list)); } };
    }
  };

  // Runs after layout, so remembering a list never forces one.
  const sizes = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      if (target instanceof HTMLElement && target.isConnected && !growing.has(target) && !pending.has(target)) layouts.set(target, layoutOf(target));
    }
  });
  const watch = (root: ParentNode) => root.querySelectorAll<HTMLElement>(LISTS).forEach((list) => sizes.observe(list));
  watch(document);

  const observer = new MutationObserver((records) => {
    const changed = new Set<HTMLElement>();
    for (const { target, addedNodes, removedNodes } of records) {
      if (target instanceof HTMLElement) {
        if (target.matches(LISTS)) changed.add(target);
        // These two containers only replace virtual rows. A task still needs
        // the list-level glide above, but neither row contains another list.
        if (target.matches(".simple-todo-view_list, .gym-surface_historyList")) continue;
      }
      for (const node of addedNodes) if (node instanceof HTMLElement) { if (node.matches(LISTS)) sizes.observe(node); watch(node); }
      for (const node of removedNodes) {
        if (!(node instanceof HTMLElement) || node.isConnected) continue;
        if (node.matches(LISTS)) sizes.unobserve(node);
        node.querySelectorAll(LISTS).forEach((list) => sizes.unobserve(list));
      }
    }
    for (const list of changed) {
      const before = layouts.get(list);
      if (before && list.isConnected && "animate" in list) glide(list, before);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  const onScroll = (event: Event) => {
    scrolledAt = performance.now();
    if (event.target instanceof Element) scrolls.set(event.target, event.target.scrollTop);
  };
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => {
    observer.disconnect();
    sizes.disconnect();
    window.clearTimeout(settleTimer);
    pending.clear();
    document.removeEventListener("scroll", onScroll, { capture: true });
  };
}
