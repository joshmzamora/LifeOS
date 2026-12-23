/**
 * Slides the highlight of a segmented control to the option just chosen.
 *
 * lifeos.css draws the highlight as the chosen button's own ::before, so the control is right
 * without this. Here the new highlight only starts where the old one was.
 */
import { enterAfter } from "@/lib/pwa/entrance";
import { motionToken, prefersStill } from "@/lib/pwa/motion-tokens";

const chosen = (button: Element) => button.matches('[data-active="true"], [aria-pressed="true"]');

export function installSegmentMotion(): () => void {
  const sliding = new WeakMap<Element, { animation: Animation; from: number }>();

  /** Where the highlight is right now, which may be halfway through an earlier slide. */
  const visualLeft = (button: HTMLElement) => {
    const current = sliding.get(button);
    const progress = current?.animation.playState === "running" ? current.animation.effect?.getComputedTiming().progress : null;
    return button.offsetLeft + (current && typeof progress === "number" ? current.from * (1 - progress) : 0);
  };

  const observer = new MutationObserver((records) => {
    const controls = new Map<Element, { before?: HTMLElement; after?: HTMLElement }>();
    for (const { target, oldValue } of records) {
      const control = target.parentElement;
      if (!(target instanceof HTMLElement) || !control?.classList.contains("lifeos-segmented")) continue;
      const change = controls.get(control) ?? {};
      if (chosen(target)) change.after = target; else if (oldValue === "true") change.before = target;
      controls.set(control, change);
    }
    for (const { before, after } of controls.values()) {
      if (!before || !after || !after.animate || prefersStill()) continue;
      const from = visualLeft(before) - after.offsetLeft;
      if (!from) continue;
      if (after.parentElement!.matches("[data-switches-content]")) enterAfter(after.parentElement!, from < 0 ? "right" : "left");
      const widths = Math.abs(before.offsetWidth - after.offsetWidth) > 1
        ? [{ width: `${before.offsetWidth}px` }, { width: `${after.offsetWidth}px` }] : [{}, {}];
      const animation = after.animate(
        [{ transform: `translateX(${from}px)`, ...widths[0] }, { transform: "translateX(0)", ...widths[1] }],
        { ...motionToken("--t-spring", "--spring"), pseudoElement: "::before" },
      );
      sliding.set(after, { animation, from });
    }
  });
  observer.observe(document.body, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ["aria-pressed", "data-active"] });
  return () => observer.disconnect();
}
