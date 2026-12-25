/**
 * When Tide may be heard: only with the setting on, only while Tide's own screen is in front. It mixes with
 * other music and follows silent mode. The sounds themselves are in tide-sounds.ts.
 */
import { createTideSounds, type TideSound, type TideSounds } from "@/lib/suite/tide-sounds";

/** On this device only, like Ocean motion. Off until someone turns it on. */
const KEY = "lifeos.tide-sound.v1";
export function tideSoundOn(): boolean {
  try { return window.localStorage.getItem(KEY) === "on"; } catch { return false; }
}
export function setTideSound(on: boolean): void {
  try { window.localStorage.setItem(KEY, on ? "on" : "off"); } catch { return; }
  window.dispatchEvent(new Event(KEY));
}
export function onTideSoundChange(listener: () => void): () => void {
  window.addEventListener("storage", listener);
  window.addEventListener(KEY, listener);
  return () => { window.removeEventListener("storage", listener); window.removeEventListener(KEY, listener); };
}

const FADE = .5;
let context: AudioContext | null = null;
let sounds: TideSounds | null = null;
/** Tide's screen is in front. */
let here = false;
/** iPhone can bring sound back silent after Pod was away, and the page can't tell. A new start is certain. */
let doubtful = false;
let resting = 0;

const wanted = () => here && !document.hidden && tideSoundOn();

function start(touched: boolean) {
  if (!wanted()) return;
  window.clearTimeout(resting);
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = "ambient";
    if (context && touched && (doubtful || !["running", "suspended"].includes(context.state))) { void context.close().catch(() => undefined); context = null; }
    if (!context) {
      doubtful = false;
      context = new AudioContext({ latencyHint: "interactive" });
      sounds = createTideSounds(context);
      sounds.volume.gain.value = 0;
    }
    if (context.state !== "running") void context.resume().catch(() => undefined);
    fade(1);
  } catch { context = sounds = null; }
}
function fade(to: number) {
  const gain = sounds?.volume.gain;
  if (!gain || !context) return;
  gain.cancelScheduledValues(context.currentTime);
  gain.setValueAtTime(gain.value, context.currentTime);
  gain.linearRampToValueAtTime(to, context.currentTime + FADE);
}
/** Quiet at once in the background, where nothing may be left running. Softly everywhere else. */
function rest() {
  window.clearTimeout(resting);
  const stop = () => { if (context?.state !== "closed") void context?.suspend().catch(() => undefined); };
  if (document.hidden) { sounds?.volume.gain.cancelScheduledValues(0); if (sounds) sounds.volume.gain.value = 0; stop(); return; }
  fade(0);
  resting = window.setTimeout(stop, FADE * 1000 + 60);
}

/** Call while Tide's screen is in front. Sound needs a touch to start, so any touch there does it. */
export function openTideVoice(): () => void {
  here = true;
  const touch = () => { if (context?.state !== "running" || doubtful) start(true); };
  const change = () => { if (wanted()) start(false); else rest(); };
  const away = () => { if (document.hidden) doubtful = context !== null; change(); };
  const gestures = ["touchend", "click", "keydown"] as const;
  for (const gesture of gestures) window.addEventListener(gesture, touch, { capture: true, passive: true });
  document.addEventListener("visibilitychange", away);
  const stopListening = onTideSoundChange(change);
  start(false);
  return () => {
    here = false;
    for (const gesture of gestures) window.removeEventListener(gesture, touch, { capture: true });
    document.removeEventListener("visibilitychange", away);
    stopListening();
    rest();
  };
}

/** A sound that can't be heard now is left out, never saved up for later. */
export function playTide(sound: TideSound): void {
  if (!wanted() || !sounds || !context || context.state !== "running" && !navigator.userActivation?.isActive) return;
  sounds.play(sound);
}
