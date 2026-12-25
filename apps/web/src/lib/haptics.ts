"use client";

/** Tiny browser-only vibration layer. Unsupported browsers simply skip physical feedback. iPhone has only a click: components/touch-click.tsx. */
export type HapticKind = "tap" | "selection" | "confirm" | "success" | "celebration";
const STORAGE_KEY = "lifeos.touch-feedback.v1";
const CHANGE_EVENT = "lifeos:touch-feedback-changed";
const PATTERNS: Record<HapticKind, number | number[]> = {
  tap: 8,
  selection: 12,
  confirm: 22,
  success: [15, 35, 22],
  celebration: [45, 45, 80],
};
const ACTIONS = [
  "button", "a[href]", "summary", "select",
  'input[type="checkbox"]', 'input[type="radio"]',
  '[role="button"]', '[role="tab"]', '[role="checkbox"]',
  '[role="switch"]', '[role="menuitem"]', '[role="option"]',
  'label:has(input[type="checkbox"])', 'label:has(input[type="radio"])',
].join(", ");

export function isTouchFeedbackEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try { return window.localStorage.getItem(STORAGE_KEY) !== "off"; }
  catch { return true; }
}
export function setTouchFeedbackEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off"); } catch {}
  window.dispatchEvent(new Event(CHANGE_EVENT));
}
export function subscribeTouchFeedback(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}
export function serverTouchFeedbackEnabled(): boolean { return true; }
/** iPhone clicks for its own switches (iOS 17.4 and later). iPads have switches but nothing to click with. */
export function isTouchClickSupported(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.vibrate !== "function"
    && navigator.userAgent.includes("iPhone") && "switch" in HTMLInputElement.prototype;
}
/** Without either, the setting is hidden instead of doing nothing. */
export function isTouchFeedbackSupported(): boolean {
  return typeof navigator !== "undefined" && (typeof navigator.vibrate === "function" || isTouchClickSupported());
}
export function subscribeTouchFeedbackSupport(): () => void { return () => {}; }
export function serverTouchFeedbackSupported(): boolean { return false; }

/** Invoke on user interaction only; permission, browser, and DND rules remain native. */
export function playHaptic(kind: HapticKind = "tap"): boolean {
  if (typeof navigator === "undefined" || typeof document === "undefined"
    || document.visibilityState === "hidden" || !isTouchFeedbackEnabled()
    || typeof navigator.vibrate !== "function") return false;
  try { return navigator.vibrate(PATTERNS[kind]); }
  catch { return false; }
}
export function touchActionTarget(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const control = target.closest<HTMLElement>(ACTIONS);
  if (!control || control.matches(":disabled")
    || control.closest('fieldset[disabled], [inert], [aria-disabled="true"]')) return null;
  return control;
}
export function hapticKindForControl(control: HTMLElement): HapticKind | null {
  const directive = control.closest<HTMLElement>("[data-lifeos-haptic]")?.dataset.lifeosHaptic;
  if (directive === "manual" || directive === "none") return null;
  if (directive === "tap" || directive === "selection" || directive === "confirm"
    || directive === "success" || directive === "celebration") return directive;
  if (control.matches('[role="tab"], [role="switch"], [role="option"], [aria-pressed], select, input[type="checkbox"], input[type="radio"], label:has(input[type="checkbox"]), label:has(input[type="radio"])')) return "selection";
  return "tap";
}
export type TouchPoint = { x: number; y: number; time: number };
export function isStationaryTap(start: TouchPoint, end: TouchPoint): boolean {
  const elapsed = end.time - start.time;
  return elapsed >= 0 && elapsed <= 650
    && Math.hypot(end.x - start.x, end.y - start.y) <= 12;
}
