/** A little spray for good news: a finished chore, task or gym set, or being in for an event. */
import { motionToken, prefersStill } from "@/lib/pwa/motion-tokens";

const CHECKS = ".simple-check, .suite-instance-check, .simple-todo-view_check, .home-check, .gym-surface_completeSet, .event-join";
const DROPS = 10;

const finished = (check: Element) => check.getAttribute("aria-pressed") === "true" || check.getAttribute("data-complete") === "true"
  || !check.isConnected || Boolean(check.closest("[data-completing='true'], [data-done='true']"));

export function installBurst(): () => void {
  const onClick = (event: MouseEvent) => {
    const check = event.target instanceof Element ? event.target.closest(CHECKS) : null;
    if (!check || finished(check) || prefersStill() || !check.animate) return;
    const circle = (check.matches(".simple-check") ? check.firstElementChild : check) ?? check;
    const box = circle.getBoundingClientRect();
    // The app decides whether it is finished: a set without reps, for one, is not.
    let tries = 0;
    const spray = () => {
      if (!finished(check)) { if (tries++ < 8) requestAnimationFrame(spray); return; }
      const layer = document.createElement("div");
      layer.className = "burst";
      layer.setAttribute("aria-hidden", "true");
      layer.style.left = `${box.left + box.width / 2}px`;
      layer.style.top = `${box.top + box.height / 2}px`;
      document.body.append(layer);
      const { duration, easing } = motionToken("--t-spring");
      const ring = layer.appendChild(document.createElement("b"));
      ring.animate([{ transform: "scale(.6)", opacity: .7 }, { transform: "scale(2.5)", opacity: 0 }], { duration, easing, fill: "both" });
      for (let index = 0; index < DROPS; index += 1) {
        const angle = (index / DROPS) * Math.PI * 2 + (index % 2) * .3;
        const reach = index % 2 ? 34 : 24;
        const x = Math.cos(angle) * reach;
        const y = Math.sin(angle) * reach;
        layer.appendChild(document.createElement("i")).animate([
          { transform: "translate(0, 0) scale(.4)", opacity: 1 },
          { transform: `translate(${x}px, ${y}px) scale(1)`, opacity: 1, offset: .45 },
          { transform: `translate(${x * 1.12}px, ${y * 1.12 + 12}px) scale(.2)`, opacity: 0 },
        ], { duration, easing, delay: 60, fill: "both" });
      }
      window.setTimeout(() => layer.remove(), duration + 100);
    };
    requestAnimationFrame(spray);
  };
  // Before React hears the click, or the check would already look finished.
  document.addEventListener("click", onClick, { capture: true });
  return () => document.removeEventListener("click", onClick, { capture: true });
}
