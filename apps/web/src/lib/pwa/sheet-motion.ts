/**
 * How every sheet moves: it follows a finger pulling it down, and slides away when it closes.
 *
 * React removes a closed sheet at once, whatever closed it (a button, Escape, a tap outside, a
 * finished save). So this watches for removed sheets and lets the very same element slide out in
 * an inert layer, before the browser paints a frame without it. Screens need no exit state.
 */
import { prefersStill } from "@/lib/pwa/motion-tokens";
import { isDesktop } from "@/lib/hooks/use-desktop";

const SHEETS = [
  ".lifeos-modal-sheet", ".simple-todo-view_taskActions", ".add-sheet", ".tracker-dialog", ".mobile-profiles-surface_surface",
  ".gym-surface_picker", ".gym-surface_actionSheet", ".gym-surface_plateSheet", ".roommates-view_editor", ".confirm-action-sheet_panel",
].join(", ");
const BACKDROPS = [
  ".sheet-backdrop", ".tracker-dialog-backdrop", ".gym-surface_pickerBackdrop", ".gym-surface_actionBackdrop",
  ".roommates-view_backdrop", ".confirm-action-sheet_backdrop",
].join(", ");
const EDITABLE = "input, textarea, select, [contenteditable='true']";
/** A question needs an answer, so it can't be waved away. */
const NOT_DRAGGABLE = `${EDITABLE}, .confirm-action-sheet_panel`;

const LOCK_PX = 6;
/** Late enough for a tap that drifts, early enough that iPhone hasn't started scrolling with a flick. */
const CLAIM_PX = 3;
/** A sheet that is still here this long after being asked to close refused to. */
const REFUSED_MS = 90;
const FLICK_PX_PER_MS = .5;
const EXIT_MAX_MS = 380;
const EXIT_MIN_MS = 180;
/** How fast --ease starts, relative to its average speed. Matches a flick to the slide after it. */
const EASE_START = 2.25;

type Sample = { y: number; at: number };
interface Drag {
  sheet: HTMLElement;
  pointerId: number;
  startX: number;
  startY: number;
  /** Where the finger was when the sheet started moving; null until then. */
  lockedAt: number | null;
  offset: number;
  /** Has typed text that closing would throw away. */
  edited: boolean;
  height: number;
  samples: Sample[];
}

/** Typed-in fields, by sheet. A field that has left its sheet, such as a finished rename, no longer counts. */
const typedIn = new WeakMap<HTMLElement, Set<Element>>();
/** Sheets that took over from one with typed text, such as the review step of a form. */
const carriesText = new WeakSet<HTMLElement>();

/** A form showing a restored draft marks itself with data-sheet-edited; it was typed before this page loaded. */
const hasTypedText = (sheet: HTMLElement) => carriesText.has(sheet) || sheet.matches("[data-sheet-edited]")
  || Boolean(sheet.querySelector("[data-sheet-edited]")) || [...typedIn.get(sheet) ?? []].some((field) => sheet.contains(field));

/** For a sheet that stays open after saving: nothing in it is unsaved any more. */
export function sheetSaved(sheet: HTMLElement): void {
  typedIn.delete(sheet);
  carriesText.delete(sheet);
}

function sheetIn(node: Node): HTMLElement | null {
  if (!(node instanceof HTMLElement)) return null;
  if (node.matches(SHEETS)) return node;
  return node.matches(BACKDROPS) && node.firstElementChild instanceof HTMLElement && node.firstElementChild.matches(SHEETS)
    ? node.firstElementChild : null;
}

/** The element whose scrim dims the page: the wrapper, or the dialog for its ::backdrop. */
const scrimOf = (sheet: HTMLElement) => sheet.closest<HTMLElement>(BACKDROPS) ?? sheet;

/** Nothing between the finger and the sheet can still scroll up. */
function atTop(target: Element, sheet: HTMLElement): boolean {
  for (let element: Element | null = target; element; element = element.parentElement) {
    if (element.scrollTop > 0) return false;
    if (element === sheet) return true;
  }
  return false;
}

/** Every sheet already answers its own Escape or cancel, and stays open while it is saving. */
function askToClose(sheet: HTMLElement): void {
  sheet.dispatchEvent(sheet instanceof HTMLDialogElement
    ? new Event("cancel", { cancelable: true })
    : new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
}

export function installSheetMotion(): () => void {
  const scrolled = new WeakMap<Element, number>();
  const settling = new Map<HTMLElement, number>();
  const leaving = new Set<HTMLElement>();
  let drag: Drag | null = null;
  let keyboardDrag: { editor: HTMLElement; pointerId: number; x: number; y: number } | null = null;

  const clear = (sheet: HTMLElement) => {
    window.clearTimeout(settling.get(sheet));
    settling.delete(sheet);
    sheet.style.removeProperty("transform");
    sheet.style.removeProperty("transition");
    scrimOf(sheet).style.removeProperty("--sheet-drag");
    scrimOf(sheet).style.removeProperty("transition");
  };

  const place = (current: Drag, offset: number) => {
    current.offset = offset;
    current.sheet.style.transform = `translate3d(0, ${offset}px, 0)`;
    scrimOf(current.sheet).style.setProperty("--sheet-drag", `${Math.max(0, Math.min(100, offset / current.height * 100))}%`);
  };

  const settle = (sheet: HTMLElement) => {
    if (prefersStill()) { clear(sheet); return; }
    const scrim = scrimOf(sheet);
    sheet.style.transition = "transform var(--t-sheet) var(--ease), --sheet-drag var(--t-sheet) var(--ease)";
    if (scrim !== sheet) scrim.style.transition = "--sheet-drag var(--t-sheet) var(--ease)";
    sheet.style.transform = "translate3d(0, 0, 0)";
    scrim.style.setProperty("--sheet-drag", "0%");
    settling.set(sheet, window.setTimeout(() => clear(sheet), EXIT_MAX_MS + 20));
  };

  const leave = (sheet: HTMLElement) => {
    window.clearTimeout(settling.get(sheet));
    settling.delete(sheet);
    if (drag?.sheet === sheet) drag = null;
    // A screen sliding in covers the sheet it was opened from.
    if (prefersStill() || document.visibilityState === "hidden" || document.documentElement.dataset.lifeosMove === "push") return;
    const layer = document.createElement("div");
    layer.className = "sheet-exit";
    layer.inert = true;
    layer.setAttribute("aria-hidden", "true");
    for (const name of ["--sheet-drag", "--sheet-out"]) {
      const value = sheet.style.getPropertyValue(name) || sheet.dataset[name === "--sheet-drag" ? "sheetDrag" : "sheetOut"];
      if (value) layer.style.setProperty(name, value);
    }
    sheet.style.removeProperty("transition");
    sheet.removeAttribute("aria-modal"); // Shortcuts check for it to see whether something covers the page.
    layer.append(sheet);
    document.body.append(layer);
    // Leaving the page reset its scroll position and restarted the animations inside it.
    for (const element of [sheet, ...sheet.querySelectorAll("*")]) {
      const top = scrolled.get(element);
      if (top) element.scrollTop = top;
    }
    for (const animation of sheet.getAnimations?.({ subtree: true }) ?? []) {
      if ((animation.effect as KeyframeEffect | null)?.target === sheet) continue;
      if (animation.effect?.getComputedTiming().endTime === Infinity) animation.cancel();
      else animation.finish();
    }
    leaving.add(layer);
    const done = () => { layer.remove(); leaving.delete(layer); };
    sheet.addEventListener("animationend", (event) => { if (event.target === sheet) done(); });
    window.setTimeout(done, EXIT_MAX_MS + 120);
  };

  const onTouchMove = (event: TouchEvent) => {
    // Claim the touch before the browser starts scrolling or rubber-banding with it, but not at the
    // first pixel: on iPhone, claiming it also cancels the tap of a finger that drifted.
    if (!drag || !event.cancelable || event.touches.length > 1) return;
    const touch = event.touches[0];
    const down = touch.clientY - drag.startY;
    if (drag.lockedAt !== null || (down >= CLAIM_PX && down >= Math.abs(touch.clientX - drag.startX))) event.preventDefault();
  };

  const claimTouches = (sheet: HTMLElement) => sheet.addEventListener("touchmove", onTouchMove, { passive: false });
  document.querySelectorAll<HTMLElement>(SHEETS).forEach(claimTouches);

  const observer = new MutationObserver((records) => {
    const removed = new Set<HTMLElement>();
    const added = new Set<HTMLElement>();
    for (const record of records) {
      // Row replacement during a fling never mounts a sheet. Sheet portals
      // and editors inside a row still produce their own records.
      if (record.target instanceof HTMLElement && record.target.matches(".simple-todo-view_list, .gym-surface_historyList")) continue;
      for (const node of record.removedNodes) { const sheet = sheetIn(node); if (sheet) removed.add(sheet); }
      for (const node of record.addedNodes) { const sheet = sheetIn(node); if (sheet) added.add(sheet); }
    }
    if (!removed.size && !added.size) return;
    for (const sheet of added) {
      if (!sheet.isConnected || sheet.closest(".sheet-exit")) { added.delete(sheet); continue; }
      claimTouches(sheet);
    }
    for (const sheet of removed) if (sheet.isConnected) removed.delete(sheet);
    // One step of a flow replacing another is the same sheet to the person using it.
    if (removed.size && added.size) {
      const typed = [...removed].some(hasTypedText);
      for (const sheet of added) {
        if (typed) carriesText.add(sheet);
        sheet.dataset.sheetSwap = "";
        scrimOf(sheet).dataset.sheetSwap = "";
      }
      return;
    }
    for (const sheet of removed) leave(sheet);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  const onScroll = (event: Event) => {
    const element = event.target;
    if (element instanceof Element && element.closest(SHEETS)) scrolled.set(element, element.scrollTop);
  };

  const onInput = (event: Event) => {
    if (!(event.target instanceof Element) || event.target.matches('[type="search"]')) return;
    const sheet = event.target.closest<HTMLElement>(SHEETS);
    if (sheet) typedIn.set(sheet, (typedIn.get(sheet) ?? new Set()).add(event.target));
  };

  const onPointerDown = (event: PointerEvent) => {
    // Only the first finger owns the gesture.
    if (drag || keyboardDrag || event.pointerType === "mouse" || !(event.target instanceof Element)) return;
    const { target } = event;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.matches(EDITABLE) && !target.closest(EDITABLE)
      && document.documentElement.dataset.lifeosStandalone === "true" && target.closest(`.workspace, ${SHEETS}`)) {
      keyboardDrag = { editor: active, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    }
    const sheet = target.closest<HTMLElement>(SHEETS);
    // On a computer sheets are centered windows; pulling them down means nothing.
    if (!sheet || isDesktop() || sheet.closest(".sheet-exit") || target.closest(NOT_DRAGGABLE) || !atTop(target, sheet)) return;
    drag = {
      sheet, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY,
      lockedAt: null, offset: 0, edited: hasTypedText(sheet), height: 1, samples: [],
    };
  };

  const onPointerMove = (event: PointerEvent) => {
    if (keyboardDrag?.pointerId === event.pointerId) {
      const y = Math.abs(event.clientY - keyboardDrag.y);
      if (y > 12 && y > Math.abs(event.clientX - keyboardDrag.x) * 1.08) {
        keyboardDrag.editor.blur();
        keyboardDrag = null;
      }
    }
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.lockedAt === null) {
      const x = Math.abs(event.clientX - drag.startX);
      const y = event.clientY - drag.startY;
      if (x > Math.max(LOCK_PX, Math.abs(y)) || y < -LOCK_PX) { drag = null; return; }
      if (y < LOCK_PX) return;
      const { sheet } = drag;
      clear(sheet);
      // Its entrance would otherwise keep control of the position.
      for (const animation of sheet.getAnimations?.() ?? []) animation.finish();
      drag.lockedAt = event.clientY;
      drag.height = Math.max(1, sheet.getBoundingClientRect().height);
      sheet.setPointerCapture?.(event.pointerId);
    }
    const distance = event.clientY - drag.lockedAt;
    place(drag, distance < 0 ? Math.max(-14, distance * .12) : drag.edited ? Math.min(48, distance * .2) : distance);
    drag.samples = [...drag.samples.filter(({ at }) => event.timeStamp - at < 80), { y: event.clientY, at: event.timeStamp }];
  };

  const release = (event: PointerEvent, cancelled: boolean) => {
    if (keyboardDrag?.pointerId === event.pointerId) keyboardDrag = null;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const { sheet, lockedAt, offset, height, samples, edited: keep } = drag;
    drag = null;
    if (lockedAt === null) return;

    // The finger moved the sheet, so lifting it is not a tap on whatever is underneath.
    const swallow = (click: Event) => { click.preventDefault(); click.stopPropagation(); };
    window.addEventListener("click", swallow, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 60);

    const first = samples[0];
    // A finger that rested before lifting has no speed left.
    const last = samples.at(-1);
    const speed = first && last && last.at > first.at && event.timeStamp - last.at < 80 ? (last.y - first.y) / (last.at - first.at) : 0;
    const dismiss = !cancelled && !keep && offset > 0 && (speed > FLICK_PX_PER_MS || (offset > Math.min(180, height * .3) && speed > -.2));
    if (!dismiss) { settle(sheet); return; }

    const left = height + 24 - offset;
    const duration = speed > 0 ? Math.max(EXIT_MIN_MS, Math.min(EXIT_MAX_MS, EASE_START * left / speed)) : EXIT_MAX_MS;
    sheet.dataset.sheetOut = `${Math.round(duration)}ms`;
    sheet.dataset.sheetDrag = scrimOf(sheet).style.getPropertyValue("--sheet-drag");
    settling.set(sheet, window.setTimeout(() => {
      delete sheet.dataset.sheetOut;
      delete sheet.dataset.sheetDrag;
      settle(sheet);
    }, REFUSED_MS));
    askToClose(sheet);
  };
  const onPointerUp = (event: PointerEvent) => release(event, false);
  const onPointerCancel = (event: PointerEvent) => release(event, true);

  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  document.addEventListener("input", onInput, { capture: true, passive: true });
  document.addEventListener("pointerdown", onPointerDown, { passive: true });
  document.addEventListener("pointermove", onPointerMove, { passive: true });
  document.addEventListener("pointerup", onPointerUp, { passive: true });
  document.addEventListener("pointercancel", onPointerCancel, { passive: true });
  return () => {
    observer.disconnect();
    document.removeEventListener("scroll", onScroll, { capture: true });
    document.removeEventListener("input", onInput, { capture: true });
    document.removeEventListener("pointerdown", onPointerDown);
    document.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("pointerup", onPointerUp);
    document.removeEventListener("pointercancel", onPointerCancel);
    for (const sheet of [...settling.keys()]) clear(sheet);
    if (drag) clear(drag.sheet);
    drag = null;
    for (const layer of leaving) layer.remove();
  };
}
