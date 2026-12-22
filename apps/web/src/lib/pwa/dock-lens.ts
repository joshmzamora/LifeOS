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
  const place = (x: number) => { lens.style.transform = `translateX(${x}px)`; };
  /** Where it is right now, which may be halfway. */
  const now = () => lens.getBoundingClientRect().left + lens.getBoundingClientRect().width / 2
    - bar.getBoundingClientRect().left - lens.offsetWidth / 2;

  return {
    moveTo(tab, flow = true) {
      const from = lens.style.opacity === "1" ? now() : null;
      motion?.cancel();
      held = false;
      delete lens.dataset.held;
      if (!tab?.offsetWidth) { lens.style.opacity = "0"; return; }
      const to = tab.offsetLeft;
      lens.style.width = `${tab.offsetWidth}px`;
      lens.style.opacity = "1";
      place(to);
      if (!flow || from === null || Math.abs(from - to) < 1 || !lens.animate || prefersStill()) return;
      // Like a drop: it stretches along the way and is thinner while it is fast.
      const stretch = Math.min(.55, Math.abs(to - from) / (tab.offsetWidth * 4) + .18);
      motion = lens.animate([
        { transform: `translateX(${from}px) scale(1)`, easing: motionToken("--t-spring").easing },
        { transform: `translateX(${from + (to - from) * .62}px) scale(${1 + stretch}, ${1 - stretch * .42})`, offset: .26, easing: motionToken("--t-spring", "--spring").easing },
        { transform: `translateX(${to}px) scale(1)` },
      ], { duration: motionToken("--t-spring").duration });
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
        motion = lens.animate?.([{ transform: `translateX(${from}px)` }, {}], motionToken("--t-state")) ?? null;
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
