/** Scripted motion uses the curves and speeds from lifeos.css, so the whole app moves as one. */
type Speed = "--t-state" | "--t-sheet" | "--t-spring" | "--t-open";
type Curve = "--ease" | "--spring" | "--glide";

export function motionToken(speed: Speed, curve: Curve = "--ease"): { duration: number; easing: string } {
  const style = getComputedStyle(document.documentElement);
  const time = style.getPropertyValue(speed).trim();
  return {
    // The build shortens 380ms to .38s.
    duration: (parseFloat(time) || 0) * (time.endsWith("ms") ? 1 : 1000),
    easing: style.getPropertyValue(curve).trim() || "ease-out",
  };
}
/** The phone asks for less motion, or someone turned it off in Settings. */
export const prefersStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.lifeosMotion === "off";
