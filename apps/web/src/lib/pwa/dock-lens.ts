/**
 * The highlight of the tab bar: one piece of glass that flows from tab to tab, and follows a finger
 * sliding along the bar. Navigation (navigation.tsx) decides what is chosen; this only moves.
 */
import { motionToken, prefersStill } from "@/lib/pwa/motion-tokens";

export interface DockLens {
  /** Rests on a tab. It flows there, unless the bar has only just been laid out. */
  moveTo(tab: HTMLElement | null, flow?: boolean): void;
  /** Follows a finger, and returns the tab under it. */
  follow(x: number, tabs: HTMLElement[]): HTMLElement | null;
}

export function createDockLens(bar: HTMLElement, lens: HTMLElement): DockLens {
  let motion: Animation | null = null;
  let held = false;
  let destination: { left: number; width: number } | null = null;
  const place = (x: number) => { lens.style.transform = `translateX(${x}px)`; };
  /** Where it is right now, which may be halfway. */
  const now = () => {
    if (!held && destination && (!motion || motion.playState === "finished")) return destination.left;
    const box = lens.getBoundingClientRect();
    return box.left + box.width / 2 - bar.getBoundingClientRect().left - lens.offsetWidth / 2;
  };

  return {
    moveTo(tab, flow = true) {
      const width = tab?.offsetWidth ?? 0;
      const to = tab?.offsetLeft ?? 0;
      // Route commits and the first ResizeObserver report can confirm a tap
      // mid-flight. Only retarget if layout changed or a drag took over.
      if (!held && destination?.left === to && destination.width === width) return;
      const from = flow && width && destination ? now() : null;
      motion?.cancel();
      motion = null;
      held = false;
      delete lens.dataset.held;
      if (!width) { destination = null; lens.style.opacity = "0"; return; }
      destination = { left: to, width };
      lens.style.width = `${width}px`;
      lens.style.opacity = "1";
      place(to);
      if (from === null || Math.abs(from - to) < 1 || !lens.animate || prefersStill()) return;
      // Like a drop: it stretches along the way and is thinner while it is fast.
      const stretch = Math.min(.55, Math.abs(to - from) / (width * 4) + .18);
      const timing = motionToken("--t-spring", "--spring");
      motion = lens.animate([
        { transform: `translateX(${from}px) scale(1)`, easing: "linear" },
        { transform: `translateX(${from + (to - from) * .72}px) scale(${1 + stretch}, ${1 - stretch * .42})`, offset: .62, easing: timing.easing },
        { transform: `translateX(${to}px) scale(1)` },
      ], { duration: timing.duration });
    },
    follow(x, tabs) {
      const edge = bar.getBoundingClientRect().left;
      const width = lens.offsetWidth;
      const at = Math.max(0, Math.min(bar.clientWidth - width, x - edge - width / 2));
      if (!held) {
        const from = now();
        motion?.cancel();
        held = true;
        lens.dataset.held = "";
        // It catches up with a finger that lands elsewhere, instead of jumping to it.
        motion = !lens.animate || prefersStill() ? null : lens.animate([{ transform: `translateX(${from}px)` }, {}], motionToken("--t-state"));
      }
      place(at);
      const center = at + width / 2;
      return tabs.reduce<HTMLElement | null>((best, tab) => {
        const distance = (item: HTMLElement) => Math.abs(item.offsetLeft + item.offsetWidth / 2 - center);
        return !best || distance(tab) < distance(best) ? tab : best;
      }, null);
    },
  };
}
