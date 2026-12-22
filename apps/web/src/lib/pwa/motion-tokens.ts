/** Scripted motion uses the curve and speeds from lifeos.css, so the whole app moves as one. */
export function motionToken(speed: "--t-state" | "--t-sheet"): { duration: number; easing: string } {
  const style = getComputedStyle(document.documentElement);
  const time = style.getPropertyValue(speed).trim();
  return {
    // The build shortens 380ms to .38s.
    duration: (parseFloat(time) || 0) * (time.endsWith("ms") ? 1 : 1000),
    easing: style.getPropertyValue("--ease").trim() || "ease-out",
  };
}
export const prefersStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
