/** Scripted motion uses the curves and speeds from lifeos.css, so the whole app moves as one. */
type Speed = "--t-press" | "--t-state" | "--t-sheet" | "--t-spring" | "--t-launch";
type Curve = "--ease" | "--spring" | "--glide";

/** Safari before 17.2 has no linear(), and animate() throws on a curve it can't read. */
const usable = (easing: string) => easing && (typeof CSS === "undefined" || !CSS.supports || CSS.supports("transition-timing-function", easing)) ? easing : null;

export function motionToken(speed: Speed, curve: Curve = "--ease"): { duration: number; easing: string } {
  const style = getComputedStyle(document.documentElement);
  const time = style.getPropertyValue(speed).trim();
  return {
    // The build shortens 380ms to .38s.
    duration: (parseFloat(time) || 0) * (time.endsWith("ms") ? 1 : 1000),
    easing: usable(style.getPropertyValue(curve).trim()) ?? usable(style.getPropertyValue("--ease").trim()) ?? "ease-out",
  };
}
/** The phone asks for less motion, or someone turned it off in Settings. */
export const prefersStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.lifeosMotion === "off";

/** Calls back when either of the two changes. */
export function onStillChange(listener: () => void): () => void {
  const policy = window.matchMedia("(prefers-reduced-motion: reduce)");
  const setting = new MutationObserver(listener);
  policy.addEventListener("change", listener);
  setting.observe(document.documentElement, { attributes: true, attributeFilter: ["data-lifeos-motion"] });
  return () => { policy.removeEventListener("change", listener); setting.disconnect(); };
}
