/**
 * Which way is down, for the water on Tide's own screen. Off until someone turns it on there, because iPhone
 * asks for permission, and it may ask only after a tap.
 *
 * The axes (W3C Device Orientation): x points out of the right side of the phone and y out of its top, however
 * the screen is turned. At rest the specification reports the push that holds the phone up, so held upright
 * y is +9.8. iPhones report the pull instead: WebKit passes on CoreMotion's userAcceleration + gravity as it is
 * (WebCoreMotionManager.mm), and Apple's gravity points down, so there y is -9.8. Everything here is that pull.
 */

/** On this device only, like Ocean motion. */
const KEY = "lifeos.tide-tilt.v1";
export function tideTiltOn(): boolean {
  try { return window.localStorage.getItem(KEY) === "on"; } catch { return false; }
}
export function setTideTilt(on: boolean): void {
  try { window.localStorage.setItem(KEY, on ? "on" : "off"); } catch { return; }
  window.dispatchEvent(new Event(KEY));
}
export function onTideTiltChange(listener: () => void): () => void {
  window.addEventListener("storage", listener);
  window.addEventListener(KEY, listener);
  return () => { window.removeEventListener("storage", listener); window.removeEventListener(KEY, listener); };
}

type AskingMotionEvent = typeof DeviceMotionEvent & { requestPermission?: () => Promise<PermissionState> };
const motionEvent = () => "DeviceMotionEvent" in window ? window.DeviceMotionEvent as AskingMotionEvent : null;
/** Computers have the event too, but nothing to tilt. The website's demo runs in a frame, which phones never let feel motion. */
export function canTilt(): boolean {
  return window.top === window && motionEvent() !== null && window.matchMedia("(pointer: coarse)").matches;
}
/** True when the phone lets Pod feel it move. Only a tap can bring up iPhone's question. */
export async function askForMotion(): Promise<boolean> {
  try { return (await motionEvent()?.requestPermission?.() ?? "granted") === "granted"; } catch { return false; }
}

interface Force { x: number | null; y: number | null; z: number | null }
export interface Motion { accelerationIncludingGravity: Force | null; acceleration: Force | null }

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const smooth = (low: number, high: number, value: number) => { const t = clamp((value - low) / (high - low), 0, 1); return t * t * (3 - 2 * t); };
/** The most the water leans on the screen, in radians. It gets there gently. */
const MOST = .95;

/**
 * How far the water turns on the screen to stay level, in radians, counterclockwise as you look at it: a phone
 * tipped to the right needs the water turned to the left. Null when nothing useful was reported.
 *
 * `screenAngle` is window.orientation or screen.orientation.angle: 90 when the phone was turned a quarter counterclockwise.
 */
export function levelFrom(motion: Motion, pullsDown: boolean, screenAngle: number): number | null {
  const all = motion.accelerationIncludingGravity;
  if (!all || all.x === null || all.y === null || all.z === null) return null;
  // A hand that moves the phone is not gravity. What it adds is reported apart, with the same sign.
  const hand = motion.acceleration;
  const sign = pullsDown ? 1 : -1;
  const [x, y, z] = [all.x - (hand?.x ?? 0), all.y - (hand?.y ?? 0), all.z - (hand?.z ?? 0)].map((value) => value * sign);
  const turn = screenAngle * Math.PI / 180;
  const right = x * Math.cos(turn) - y * Math.sin(turn), up = x * Math.sin(turn) + y * Math.cos(turn);
  const along = Math.hypot(right, up), whole = Math.hypot(along, z);
  if (!whole) return 0;
  const lean = Math.atan2(right, -up);
  // Lying flat there is no down on the screen, and upside down left and right would trade places.
  const sure = smooth(.2, .5, along / whole) * smooth(Math.PI, Math.PI * .66, Math.abs(lean));
  return MOST * Math.tanh(lean / MOST) * sure;
}

/** A shake is a hard push back and forth, not a phone set down on a table. */
export function createShakeDetector(): (motion: Motion, now: number) => boolean {
  let pushes: number[] = [], before: [number, number, number] | null = null, quietUntil = 0;
  return ({ acceleration: hand }, now) => {
    if (!hand || hand.x === null || hand.y === null || hand.z === null || now < quietUntil) return false;
    const push: [number, number, number] = [hand.x, hand.y, hand.z];
    if (Math.hypot(...push) < 12) return false;
    pushes = pushes.filter((at) => now - at < 900);
    if (!pushes.length) before = null;
    if (before && push[0] * before[0] + push[1] * before[1] + push[2] * before[2] > 0) return false;
    before = push;
    pushes.push(now);
    if (pushes.length < 3) return false;
    pushes = [];
    before = null;
    quietUntil = now + 2_000;
    return true;
  };
}

/** Listens until it is stopped, and never while Pod is in the background. */
export function followTilt(onLevel: (level: number | null) => void, onShake: () => void): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  const shaken = createShakeDetector();
  // Every browser on an iPhone is WebKit.
  const pullsDown = navigator.vendor.startsWith("Apple");
  const feel = (event: DeviceMotionEvent) => {
    const angle = (window as { orientation?: number }).orientation ?? window.screen.orientation?.angle ?? 0;
    const level = levelFrom(event, pullsDown, angle);
    if (level !== null) onLevel(level);
    if (shaken(event, event.timeStamp)) onShake();
  };
  let allowed = false;
  const listen = () => {
    window.removeEventListener("devicemotion", feel);
    if (allowed && !document.hidden && !signal.aborted) window.addEventListener("devicemotion", feel);
  };
  const ask = async () => {
    if (allowed || !await askForMotion()) return;
    allowed = true;
    window.removeEventListener("click", ask, true);
    listen();
  };
  // iPhone remembers a yes, but a new launch has to ask for it again, sometimes from a tap.
  window.addEventListener("click", ask, { capture: true, signal });
  void ask();
  document.addEventListener("visibilitychange", listen, { signal });
  signal.addEventListener("abort", () => { listen(); onLevel(null); });
  return () => controller.abort();
}
