/**
 * Draws Tide in the small portraits: the strip, Home, the workout's finish and Settings.
 * The body is orca-model.ts; the full screen is tide-ocean.ts.
 */
import { createOrca, orcaModel } from "@/components/orca-model";
import { onStillChange, prefersStill } from "@/lib/pwa/motion-tokens";

export async function mountOrca(canvas: HTMLCanvasElement, signal: AbortSignal) {
  const scene = canvas.parentElement!;
  const small = scene.dataset.size === "bar";
  // Keep the drawing buffer stable across rotation and sheet resizes.
  // Match the SVG viewBoxes and let object-fit scale the composited frame.
  canvas.width = small ? 260 : 900;
  canvas.height = small ? 156 : 550;
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "low-power" });
  if (!gl || signal.aborted) return;
  const asset = await orcaModel();
  if (signal.aborted || gl.isContextLost()) return;
  const orca = createOrca(gl, asset);
  if (!orca) return;
  let request = 0;
  /** The last frame stays on the canvas, which its sheet still shows while sliding away. */
  function release() {
    cancelAnimationFrame(request);
    orca!.release();
  }
  function dispose() {
    delete canvas.dataset.ready; // Back to the drawing.
    release();
  }
  signal.addEventListener("abort", release, { once: true });
  gl.enable(gl.DEPTH_TEST);
  if (gl.getError() !== gl.NO_ERROR) { dispose(); return; }
  let visible = true;
  let previous = 0, clock = 0;
  let started = performance.now();
  const draw = (now: number) => {
    request = 0;
    if (!visible || document.hidden || signal.aborted || gl.isContextLost()) return;
    const act = scene.dataset.act;
    const progress = prefersStill() ? 1 : Math.min(1, Math.max(0, (now - started) / 1600));
    const playing = act !== "idle" && progress < 1;
    const ambient = !prefersStill() && !scene.hasAttribute("data-still");
    if ((ambient || playing) && now-previous < (small && !playing ? 65 : 30)) {
      request = requestAnimationFrame(draw);
      return;
    }
    const dt = Math.min(.08, (now - previous) / 1000);
    if (ambient || playing) request = requestAnimationFrame(draw);
    previous = now;
    if (ambient) clock += dt;
    const beat = playing ? Math.sin(progress * Math.PI) : 0;
    const turn = Math.PI * (1 - Math.cos(progress * Math.PI));
    const wave = Math.sin(clock * 2.55);
    let yaw = .46 + .13 * Math.sin(clock*.76);
    let pitch = .095 + .047 * wave;
    let bank = .12 + .11 * Math.cos(clock*1.22);
    let size = 133 * Number(scene.dataset.scale);
    let travel = 0;
    let lift = -7 + 4 * Math.sin(clock*1.4);
    switch (act) {
      case "spin": yaw += turn; break;
      case "flip": pitch += turn; size *= 1 - .41*beat; lift += 15*beat; break;
      case "hoop":
        travel -= 34 * Math.sin(turn);
        lift += 28 * beat;
        pitch += .24 * Math.sin(turn);
        break;
      case "fish": pitch += .27 * beat; lift += 5*beat; break;
      case "ball": pitch += .28 * beat * Math.cos((progress - .39) * 18.5); break;
      case "splash": pitch -= .34 * Math.sin(turn); break;
      case "roll": bank += 2*turn; break;
      case "ring": pitch += .4*beat; break;
      case "leap": pitch += .9 * Math.sin(turn); lift += 44*beat; break;
      case "pet": bank += .6*beat; yaw += .45*beat; lift += 8*beat; break;
    }
    const w = canvas.width, h = canvas.height;
    const unit = 2 * (small ? Math.min(w/310, h/186) : Math.min(w/360, h/220));
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    orca.draw({
      time: clock, yaw, pitch, bank,
      scale: [size*unit/w, size*unit/h], center: [travel*unit/w, (lift+(small ? 8 : 0))*unit/h],
      blink: Math.max(0, 1 - Math.abs(clock % 4.3 - .12) / .1), jaw: act === "fish" ? beat : 0,
      flippers: .18 * Math.sin(clock*1.3), breath: Math.sin(clock*1.5),
    });
    if (!canvas.dataset.ready) canvas.dataset.ready = "true";
  };
  function wake() {
    if (!request) request = requestAnimationFrame(draw);
  }
  const controls = new MutationObserver(changes => {
    if (changes.some(c => c.attributeName === "data-replay" || c.attributeName === "data-act")) started = performance.now();
    wake();
  });
  const visibility = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; wake(); });
  visibility.observe(canvas);
  wake();
  controls.observe(scene, { attributes: true });
  document.addEventListener("visibilitychange", wake, { signal });
  signal.addEventListener("abort", onStillChange(wake), { once: true });
  canvas.addEventListener("webglcontextlost", dispose, { signal });
  signal.addEventListener("abort", () => {
    visibility.disconnect();
    controls.disconnect();
  }, { once: true });
}
