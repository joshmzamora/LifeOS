/**
 * A lazy screen may still be shorter than its saved position. Retry when
 * its content grows, without polling or taking over after the first gesture.
 */
export function restoreScroll(container: Element, top: number, page?: number) {
  function apply() {
    if (page === undefined) { container.scrollTop = top; return; }
    window.scrollTo({ top: page, behavior: "instant" });
    container.scrollTo({ top, behavior: "instant" });
  }
  apply();
  if (!top && !page) return;

  const inputs = ["pointerdown", "touchstart", "wheel", "keydown"];
  let observer: ResizeObserver | undefined;
  let timeout: number | undefined;
  let stopped = false;
  const reached = () => Math.abs(container.scrollTop - top) < 1 &&
    (page === undefined || Math.abs(window.scrollY - page) < 1);
  // Switching between nested campus sections can clamp the scroller
  // during the first layout. Check again after that frame has painted.
  let frame = requestAnimationFrame(() => {
    if (stopped) return;
    if (page === undefined) {
      if (!reached()) apply();
      frame = requestAnimationFrame(settle);
    } else settle();
  });
  function settle() {
    if (stopped) return;
    if (!reached()) apply();
    if (reached() || typeof ResizeObserver === "undefined") return stop();
    // The scroller itself has a fixed height. Its screen wrappers grow
    // when a list, menu or workout arrives.
    observer = new ResizeObserver(() => {
      if (stopped) return;
      if (!reached()) apply();
      if (reached()) stop();
    });
    for (const child of container.children) observer.observe(child);
    timeout = window.setTimeout(stop, 4_000);
  }
  function stop() {
    stopped = true;
    cancelAnimationFrame(frame);
    observer?.disconnect();
    window.clearTimeout(timeout);
    for (const input of inputs) window.removeEventListener(input, stop, true);
  }
  for (const input of inputs) window.addEventListener(input, stop, { capture: true, passive: true });
  return stop;
}
