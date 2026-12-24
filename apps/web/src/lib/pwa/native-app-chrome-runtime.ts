import { LIFEOS_CORE_VIEW_CHANGED_EVENT } from "@/components/navigation";
import {
  EDGE_BACK_START_PX,
  gestureIntent,
  resistedTaskSwipe,
  shouldCommitEdgeBack,
  taskSwipeAction,
} from "@/lib/pwa/native-touch-gestures";
import {
  clearTaskSwipeStyles,
  finishTaskSwipeGesture,
  interactiveTarget,
  latestPointerSample,
  type TaskSwipeGesture,
} from "@/lib/pwa/native-app-chrome-gestures";
import { prefersStill } from "@/lib/pwa/motion-tokens";
import { canSwipeBack, startSwipeBack, type SwipeBack } from "@/lib/pwa/screen-motion";

const COMPACT_ENTER_PX = 18;
const COMPACT_EXIT_PX = 8;
/** Just before the browser would take a moving touch for a scroll. */
const CLAIM_PX = 6;
const KEYBOARD_ENTER_PX = 96;
const KEYBOARD_EXIT_PX = 54;

interface EdgeBack {
  pointerId: number;
  startX: number;
  startY: number;
  lastX: number;
  previousX: number;
  lastAt: number;
  previousAt: number;
  width: number;
  /** Set once the finger is clearly moving sideways. */
  swipe: SwipeBack | null;
}

export function installNativeAppChrome(): (() => void) | undefined {
    const root = document.documentElement;
    const standalone = root.dataset.lifeosStandalone === "true";
    if (!standalone && !window.matchMedia("(max-width: 720px), (max-width: 1024px) and (max-height: 500px) and (orientation: landscape)").matches) return;

    let workspace: HTMLElement | null = null;
    let observer: MutationObserver | null = null;
    let scrollFrame = 0;
    let viewportFrame = 0;
    let keyboardOpen = false;
    let lastKeyboardInset = -1;
    let lastViewportHeight = -1;
    let lastViewportTop = -1;
    let edgeBack: EdgeBack | null = null;
    let taskSwipeGesture: TaskSwipeGesture | null = null;

    // The visible tab's scroller drives the compact Tide bar (html[data-lifeos-scrolled]).
    // UTD tabs (Gym, Dining) scroll .utd-hub_content; the rest scroll .workspace.
    const activeScroller = (): HTMLElement | null => {
      if (document.querySelector('.app-shell[data-active-view="utd"]')) {
        return Array.from(document.querySelectorAll<HTMLElement>(".utd-hub_content"))
          .find((node) => node.getClientRects().length > 0) ?? null;
      }
      return workspace;
    };

    const syncScroll = () => {
      scrollFrame = 0;
      const top = activeScroller()?.scrollTop ?? 0;
      const compact = root.dataset.lifeosScrolled === "true";
      const nextCompact = compact ? top > COMPACT_EXIT_PX : top >= COMPACT_ENTER_PX;
      if (nextCompact !== compact || !root.dataset.lifeosScrolled) root.dataset.lifeosScrolled = String(nextCompact);
    };

    const queueScrollSync = () => {
      if (scrollFrame !== 0) return;
      scrollFrame = window.requestAnimationFrame(syncScroll);
    };

    const handleScroll = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.matches(".workspace, .utd-hub_content")) queueScrollSync();
    };

    let revealTimer = 0;
    const revealField = () => {
      window.clearTimeout(revealTimer);
      const target = document.activeElement;
      if (!(target instanceof HTMLElement) || !target.matches("input, textarea, select, [contenteditable='true']")) return;
      revealTimer = window.setTimeout(() => {
        if (document.activeElement !== target || !keyboardOpen) return;
        const rect = target.getBoundingClientRect();
        const top = window.visualViewport?.offsetTop ?? 0;
        if (rect.top < top || rect.bottom > top + lastViewportHeight) {
          target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "auto" });
        }
      }, 120);
    };
    const syncViewport = () => {
      viewportFrame = 0;
      const viewport = window.visualViewport;
      const viewportHeight = Math.round(viewport?.height ?? window.innerHeight);
      const viewportTop = Math.max(0, Math.round(viewport?.offsetTop ?? 0));
      const rawInset = Math.max(0, Math.round(window.innerHeight - viewportHeight - viewportTop));
      // iOS also slides the page up to show the field, which uses up some of that inset.
      const covered = (viewport?.scale ?? 1) > 1.01 ? rawInset : window.innerHeight - viewportHeight;
      const nextKeyboardOpen = keyboardOpen
        ? covered > KEYBOARD_EXIT_PX
        : covered >= KEYBOARD_ENTER_PX;

      if (Math.abs(viewportHeight - lastViewportHeight) >= 1) {
        lastViewportHeight = viewportHeight;
        if (nextKeyboardOpen) revealField();
        root.style.setProperty("--lifeos-visual-viewport-height", `${viewportHeight}px`);
      }
      if (viewportTop !== lastViewportTop) {
        lastViewportTop = viewportTop;
        root.style.setProperty("--lifeos-visual-viewport-top", `${viewportTop}px`);
      }
      if (Math.abs(rawInset - lastKeyboardInset) >= 1) {
        lastKeyboardInset = rawInset;
        root.style.setProperty("--lifeos-keyboard-inset", `${rawInset}px`);
      }
      if (nextKeyboardOpen !== keyboardOpen || !root.dataset.lifeosKeyboard) {
        if (nextKeyboardOpen && !keyboardOpen) revealField();
        keyboardOpen = nextKeyboardOpen;
        root.dataset.lifeosKeyboard = String(keyboardOpen);
      }
    };

    // Newer iPhone software can start an installed app below the status bar, reports no safe area for
    // it (WebKit bugs 301994 and 313800) and blurs the top of the page. lifeos.css makes the room.
    const syncLetterbox = () => {
      // The keyboard may shrink the window too, and the page must not jump while someone types.
      if (keyboardOpen) return;
      const probe = document.body.appendChild(document.createElement("i"));
      probe.style.cssText = "position:fixed;visibility:hidden;height:env(safe-area-inset-top)";
      const inset = probe.offsetHeight;
      probe.remove();
      const below = window.screen.height - window.innerHeight;
      const boxed = standalone && (navigator as Navigator & { standalone?: boolean }).standalone === true && inset === 0 && window.innerHeight > window.innerWidth && below >= 40 && below <= 80;
      root.toggleAttribute("data-lifeos-letterbox", boxed);
    };

    const queueViewportSync = () => {
      if (viewportFrame !== 0) return;
      viewportFrame = window.requestAnimationFrame(syncViewport);
    };

    const bindWorkspace = () => {
      const nextWorkspace = document.querySelector<HTMLElement>(".workspace");
      if (!nextWorkspace || nextWorkspace === workspace) return Boolean(nextWorkspace);

      workspace = nextWorkspace;
      queueScrollSync();
      return true;
    };

    if (!bindWorkspace()) {
      observer = new MutationObserver(() => {
        if (!bindWorkspace()) return;
        observer?.disconnect();
        observer = null;
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }

    const handlePageShow = () => {
      if (!workspace || !document.contains(workspace)) bindWorkspace();
      queueScrollSync();
      queueViewportSync();
    };

    const handleHeaderTap = (event: MouseEvent) => {
      if (!workspace || workspace.scrollTop <= COMPACT_EXIT_PX) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!target.closest(".view-header")) return;
      if (target.closest("button, a, input, select, textarea, [role='button'], [contenteditable='true']")) return;
      workspace.scrollTo({ top: 0, behavior: prefersStill() ? "auto" : "smooth" });
    };

    // Without this the browser takes over the touch as a scroll and cancels the swipe. A listener
    // that can block scrolling slows every scroll, so it exists only while a finger is at the edge.
    const claimTouch = (event: TouchEvent) => {
      if (!edgeBack || !event.cancelable) return;
      const touch = event.touches[0];
      const across = touch.clientX - edgeBack.startX;
      // Sooner would cancel the tap of a finger that drifted a little.
      if (edgeBack.swipe || (across >= CLAIM_PX && across > Math.abs(touch.clientY - edgeBack.startY))) event.preventDefault();
    };
    const handleTouchStart = (event: TouchEvent) => {
      const target = event.target;
      if (!standalone || !target || event.touches.length > 1 || event.touches[0].clientX > EDGE_BACK_START_PX) return;
      target.addEventListener("touchmove", claimTouch as EventListener, { passive: false });
      const done = () => {
        target.removeEventListener("touchmove", claimTouch as EventListener);
        target.removeEventListener("touchend", done);
        target.removeEventListener("touchcancel", done);
      };
      target.addEventListener("touchend", done, { passive: true });
      target.addEventListener("touchcancel", done, { passive: true });
    };

    const handlePointerDown = (event: PointerEvent) => {
      // Safari owns its edge gestures; custom gestures only supplement the installed app.
      if (!standalone || document.querySelector("dialog[open], .sheet-backdrop, [aria-modal='true']")) return;
      if (!event.isPrimary || (event.pointerType !== "touch" && event.pointerType !== "pen")) return;
      if (root.dataset.lifeosKeyboard === "true") return;
      const target = event.target;
      if (!(target instanceof Element)) return;

      // A closed text field is fine to start on: only a swipe is claimed, so a tap still opens it.
      const edgeExcluded = target.closest(".mobile-nav-wrap, .gym-surface_shell, input[type='range']");
      if (event.clientX <= EDGE_BACK_START_PX && !edgeExcluded && !edgeBack && !taskSwipeGesture && canSwipeBack()) {
        edgeBack = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          lastX: event.clientX,
          previousX: event.clientX,
          lastAt: event.timeStamp,
          previousAt: event.timeStamp,
          width: Math.max(1, window.innerWidth),
          swipe: null,
        };
        return;
      }

      if (event.clientX <= EDGE_BACK_START_PX + 8) return;
      const row = target.closest<HTMLElement>('[data-lifeos-task-row="true"]');
      if (!row) return;
      if (target.closest('input, textarea, select, [contenteditable="true"], [data-lifeos-task-toggle="true"], [data-lifeos-task-delete="true"]')) return;
      if (interactiveTarget(target) && !target.closest('[data-lifeos-task-edit="true"]')) return;
      const content = Array.from(row.children).filter((element): element is HTMLElement => element instanceof HTMLElement);
      if (content.length === 0) return;
      taskSwipeGesture = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        previousX: event.clientX,
        lastAt: event.timeStamp,
        previousAt: event.timeStamp,
        row,
        content,
        locked: false,
      };
    };

    const handlePointerMove = (event: PointerEvent) => {
      const sample = latestPointerSample(event);

      if (edgeBack?.pointerId === event.pointerId) {
        const dx = sample.clientX - edgeBack.startX;
        if (!edgeBack.swipe) {
          const intent = gestureIntent(dx, sample.clientY - edgeBack.startY);
          if (intent === "vertical" || dx < -4) { edgeBack = null; return; }
          if (intent !== "horizontal") return;
          edgeBack.swipe = startSwipeBack();
          if (!edgeBack.swipe) { edgeBack = null; return; }
          // The screen starts under the finger, not where the finger first touched.
          edgeBack.startX = sample.clientX;
        }
        edgeBack.previousX = edgeBack.lastX;
        edgeBack.previousAt = edgeBack.lastAt;
        edgeBack.lastX = sample.clientX;
        edgeBack.lastAt = sample.timeStamp;
        edgeBack.swipe.move((sample.clientX - edgeBack.startX) / edgeBack.width);
        return;
      }

      if (taskSwipeGesture?.pointerId !== event.pointerId) return;
      const gesture = taskSwipeGesture;
      const dx = sample.clientX - gesture.startX;
      const dy = sample.clientY - gesture.startY;
      if (!gesture.locked) {
        const intent = gestureIntent(dx, dy);
        if (intent === "vertical") {
          taskSwipeGesture = null;
          clearTaskSwipeStyles(gesture);
          return;
        }
        if (intent !== "horizontal") return;
        gesture.locked = true;
        gesture.row.dataset.lifeosSwipeActive = "true";
        gesture.row.dataset.lifeosSwipeLeadingLabel = gesture.row.dataset.lifeosTaskCompleted === "true" ? "Reopen" : "Complete";
        gesture.row.dataset.lifeosSwipeTrailingLabel = "Edit";
        gesture.content.forEach((element) => {
          element.style.willChange = "transform";
          element.style.transition = "none";
        });
      }

      event.preventDefault();
      gesture.previousX = gesture.lastX;
      gesture.previousAt = gesture.lastAt;
      gesture.lastX = sample.clientX;
      gesture.lastAt = sample.timeStamp;
      const resisted = resistedTaskSwipe(dx);
      gesture.row.dataset.lifeosSwipeDirection = resisted >= 0 ? "leading" : "trailing";
      gesture.content.forEach((element) => {
        element.style.transform = `translate3d(${resisted}px,0,0)`;
      });
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (edgeBack?.pointerId === event.pointerId) {
        const { swipe, startX, lastX, previousX, lastAt, previousAt, width } = edgeBack;
        edgeBack = null;
        if (!swipe) return;
        // A finger that rested before lifting has no speed left.
        const speed = event.timeStamp - lastAt < 80 ? (lastX - previousX) / Math.max(1, lastAt - previousAt) : 0;
        swipe.end(shouldCommitEdgeBack(latestPointerSample(event).clientX - startX, speed, width), speed / width);
        return;
      }

      if (taskSwipeGesture?.pointerId !== event.pointerId) return;
      const gesture = taskSwipeGesture;
      taskSwipeGesture = null;
      if (!gesture.locked) {
        clearTaskSwipeStyles(gesture);
        return;
      }
      const sample = latestPointerSample(event);
      const dx = sample.clientX - gesture.startX;
      const elapsed = Math.max(1, gesture.lastAt - gesture.previousAt);
      const velocityX = (gesture.lastX - gesture.previousX) / elapsed;
      finishTaskSwipeGesture(gesture, taskSwipeAction(dx, velocityX), prefersStill());
    };

    const handlePointerCancel = (event: PointerEvent) => {
      if (edgeBack?.pointerId === event.pointerId) {
        edgeBack.swipe?.end(false);
        edgeBack = null;
      }
      if (taskSwipeGesture?.pointerId === event.pointerId) {
        const gesture = taskSwipeGesture;
        taskSwipeGesture = null;
        finishTaskSwipeGesture(gesture, null, prefersStill());
      }
    };

    window.addEventListener("pageshow", handlePageShow, { passive: true });
    window.addEventListener("resize", queueViewportSync, { passive: true });
    window.addEventListener("orientationchange", queueViewportSync, { passive: true });
    window.visualViewport?.addEventListener("resize", queueViewportSync, { passive: true });
    window.visualViewport?.addEventListener("scroll", queueViewportSync, { passive: true });
    document.addEventListener("click", handleHeaderTap);
    document.addEventListener("scroll", handleScroll, { passive: true, capture: true });
    document.addEventListener("focusin", revealField);
    window.addEventListener(LIFEOS_CORE_VIEW_CHANGED_EVENT, queueScrollSync);
    window.addEventListener("lifeos:utd-route", queueScrollSync);
    document.addEventListener("touchstart", handleTouchStart, { passive: true, capture: true });
    document.addEventListener("pointerdown", handlePointerDown, { passive: true, capture: true });
    document.addEventListener("pointermove", handlePointerMove, { passive: false, capture: true });
    document.addEventListener("pointerup", handlePointerUp, { passive: true, capture: true });
    document.addEventListener("pointercancel", handlePointerCancel, { passive: true, capture: true });

    syncViewport();
    syncLetterbox();
    window.addEventListener("pageshow", syncLetterbox, { passive: true });
    window.addEventListener("orientationchange", syncLetterbox, { passive: true });
    // Turning the phone can report the old size first.
    window.addEventListener("resize", syncLetterbox, { passive: true });

    return () => {
      if (scrollFrame !== 0) window.cancelAnimationFrame(scrollFrame);
      if (viewportFrame !== 0) window.cancelAnimationFrame(viewportFrame);
      observer?.disconnect();
      document.removeEventListener("scroll", handleScroll, true);
      delete root.dataset.lifeosScrolled;
      window.removeEventListener("pageshow", syncLetterbox);
      window.removeEventListener("orientationchange", syncLetterbox);
      window.removeEventListener("resize", syncLetterbox);
      root.removeAttribute("data-lifeos-letterbox");
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("resize", queueViewportSync);
      window.removeEventListener("orientationchange", queueViewportSync);
      window.visualViewport?.removeEventListener("resize", queueViewportSync);
      window.visualViewport?.removeEventListener("scroll", queueViewportSync);
      document.removeEventListener("click", handleHeaderTap);
      window.clearTimeout(revealTimer);
      document.removeEventListener("focusin", revealField);
      window.removeEventListener(LIFEOS_CORE_VIEW_CHANGED_EVENT, queueScrollSync);
      window.removeEventListener("lifeos:utd-route", queueScrollSync);
      document.removeEventListener("touchstart", handleTouchStart, true);
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("pointermove", handlePointerMove, true);
      document.removeEventListener("pointerup", handlePointerUp, true);
      document.removeEventListener("pointercancel", handlePointerCancel, true);
      root.style.removeProperty("--lifeos-visual-viewport-height");
      root.style.removeProperty("--lifeos-visual-viewport-top");
      root.style.removeProperty("--lifeos-keyboard-inset");
      delete root.dataset.lifeosKeyboard;
      edgeBack?.swipe?.end(false);
      if (taskSwipeGesture) clearTaskSwipeStyles(taskSwipeGesture);
    };

}
