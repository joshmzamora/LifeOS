import { LIFEOS_CORE_NAVIGATE_EVENT, type AppView } from "@/components/navigation";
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
  resetEdgeBackGesture,
  type EdgeBackGesture,
  type TaskSwipeGesture,
} from "@/lib/pwa/native-app-chrome-gestures";

const COMPACT_ENTER_PX = 18;
const COMPACT_EXIT_PX = 8;
const KEYBOARD_ENTER_PX = 96;
const KEYBOARD_EXIT_PX = 54;
const VIEW_IDS: readonly AppView[] = ["upcoming", "roommates", "utd", "todo", "settings"];
const VIEW_HISTORY_LIMIT = 12;

type NativeView = AppView;
function nativeView(value: string | undefined): NativeView | null {
  return VIEW_IDS.includes(value as NativeView) ? value as NativeView : null;
}

/** React Activity retains hidden pages as direct .view siblings. Animate only
 * the visible one during an installed-app edge-back gesture. */
export function activeMobileWorkspaceView(workspace: HTMLElement | null): HTMLElement | null {
  if (!workspace) return null;
  return Array.from(workspace.children).find((node): node is HTMLElement => (
    node instanceof HTMLElement && node.classList.contains("view") && node.getClientRects().length > 0
  )) ?? null;
}

export function installNativeAppChrome(): (() => void) | undefined {
    const root = document.documentElement;
    const standalone = root.dataset.lifeosStandalone === "true";
    if (!standalone && !window.matchMedia("(max-width: 720px), (max-width: 1024px) and (max-height: 500px) and (orientation: landscape)").matches) return;

    let workspace: HTMLElement | null = null;
    let nav: HTMLElement | null = null;
    let observer: MutationObserver | null = null;
    let navObserver: MutationObserver | null = null;
    let scrollFrame = 0;
    let viewportFrame = 0;
    let keyboardOpen = false;
    let lastKeyboardInset = -1;
    let lastViewportHeight = -1;
    let currentView: NativeView | null = null;
    let backTarget: NativeView | null = null;
    let edgeBackGesture: EdgeBackGesture | null = null;
    let taskSwipeGesture: TaskSwipeGesture | null = null;
    const viewHistory: NativeView[] = [];

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const indicator = document.querySelector<HTMLElement>(".lifeos-edge-back-indicator");

    const syncCanGoBack = () => {
      root.dataset.lifeosCanGoBack = String(viewHistory.length > 0);
    };

    const syncActiveView = () => {
      if (!nav) return;
      const nextView = nativeView(nav.dataset.activeView);
      if (!nextView || nextView === currentView) return;

      if (backTarget === nextView) {
        currentView = nextView;
        backTarget = null;
      } else {
        if (currentView && viewHistory[viewHistory.length - 1] !== currentView) {
          viewHistory.push(currentView);
          if (viewHistory.length > VIEW_HISTORY_LIMIT) viewHistory.shift();
        }
        currentView = nextView;
      }
      syncCanGoBack();
      queueScrollSync();
    };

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

    const syncViewport = () => {
      viewportFrame = 0;
      const viewport = window.visualViewport;
      const viewportHeight = Math.round(viewport?.height ?? window.innerHeight);
      const viewportTop = Math.max(0, Math.round(viewport?.offsetTop ?? 0));
      const rawInset = Math.max(0, Math.round(window.innerHeight - viewportHeight - viewportTop));
      const nextKeyboardOpen = keyboardOpen
        ? rawInset > KEYBOARD_EXIT_PX
        : rawInset >= KEYBOARD_ENTER_PX;

      if (Math.abs(viewportHeight - lastViewportHeight) >= 1) {
        lastViewportHeight = viewportHeight;
        root.style.setProperty("--lifeos-visual-viewport-height", `${viewportHeight}px`);
      }
      if (Math.abs(rawInset - lastKeyboardInset) >= 1) {
        lastKeyboardInset = rawInset;
        root.style.setProperty("--lifeos-keyboard-inset", `${rawInset}px`);
      }
      if (nextKeyboardOpen !== keyboardOpen || !root.dataset.lifeosKeyboard) {
        keyboardOpen = nextKeyboardOpen;
        root.dataset.lifeosKeyboard = String(keyboardOpen);
      }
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

    const bindNav = () => {
      const nextNav = document.querySelector<HTMLElement>(".mobile-nav-wrap .primary-nav[data-active-view]");
      if (!nextNav || nextNav === nav) return Boolean(nextNav);

      navObserver?.disconnect();
      nav = nextNav;
      currentView = nativeView(nav.dataset.activeView);
      syncCanGoBack();
      navObserver = new MutationObserver(syncActiveView);
      navObserver.observe(nav, { attributes: true, attributeFilter: ["data-active-view"] });
      return true;
    };

    const bindNativeSurfaces = () => {
      const workspaceReady = bindWorkspace();
      const navReady = bindNav();
      if (!workspaceReady || !navReady) return false;
      observer?.disconnect();
      observer = null;
      return true;
    };

    if (!bindNativeSurfaces()) {
      observer = new MutationObserver(bindNativeSurfaces);
      observer.observe(document.body, { childList: true, subtree: true });
    }

    const handlePageShow = () => {
      if (!workspace || !document.contains(workspace) || !nav || !document.contains(nav)) bindNativeSurfaces();
      queueScrollSync();
      queueViewportSync();
    };

    const handleHeaderTap = (event: MouseEvent) => {
      if (!workspace || workspace.scrollTop <= COMPACT_EXIT_PX) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (!target.closest(".view-header")) return;
      if (target.closest("button, a, input, select, textarea, [role='button'], [contenteditable='true']")) return;
      workspace.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
    };

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches("input, textarea, select, [contenteditable='true']")) return;

      window.setTimeout(() => {
        if (document.activeElement !== target || root.dataset.lifeosKeyboard !== "true") return;
        target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "auto" });
      }, 120);
    };

    const performBack = () => {
      const target = viewHistory.pop();
      if (!target) {
        syncCanGoBack();
        return;
      }
      backTarget = target;
      syncCanGoBack();
      window.dispatchEvent(new CustomEvent<AppView>(LIFEOS_CORE_NAVIGATE_EVENT, { detail: target }));
    };

    const handlePointerDown = (event: PointerEvent) => {
      // Safari owns its edge gestures; custom gestures only supplement the installed app.
      if (!standalone || document.querySelector("dialog[open], .sheet-backdrop")) return;
      if (!event.isPrimary || (event.pointerType !== "touch" && event.pointerType !== "pen")) return;
      if (root.dataset.lifeosKeyboard === "true") return;
      const target = event.target;
      if (!(target instanceof Element)) return;

      const edgeExcluded = target.closest(".mobile-nav-wrap, .add-sheet, .week-controls, input, textarea, select, [contenteditable='true']");
      if (
        event.clientX <= EDGE_BACK_START_PX
        && viewHistory.length > 0
        && !edgeExcluded
        && !edgeBackGesture
        && !taskSwipeGesture
      ) {
        const view = activeMobileWorkspaceView(workspace);
        if (!view) return;
        edgeBackGesture = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          lastX: event.clientX,
          previousX: event.clientX,
          lastAt: event.timeStamp,
          previousAt: event.timeStamp,
          viewportWidth: Math.max(1, window.visualViewport?.width ?? window.innerWidth),
          view,
          locked: false,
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

      if (edgeBackGesture?.pointerId === event.pointerId) {
        const gesture = edgeBackGesture;
        const dx = sample.clientX - gesture.startX;
        const dy = sample.clientY - gesture.startY;
        if (!gesture.locked) {
          const intent = gestureIntent(dx, dy);
          if (intent === "vertical" || dx < -4) {
            edgeBackGesture = null;
            resetEdgeBackGesture(gesture, root, indicator, reducedMotion, false);
            return;
          }
          if (intent !== "horizontal") return;
          gesture.locked = true;
          root.dataset.lifeosEdgeBack = "true";
          gesture.view.style.willChange = "transform, opacity";
          if (!reducedMotion) gesture.view.style.transition = "none";
        }

        event.preventDefault();
        gesture.previousX = gesture.lastX;
        gesture.previousAt = gesture.lastAt;
        gesture.lastX = sample.clientX;
        gesture.lastAt = sample.timeStamp;
        const distance = Math.max(0, dx);
        const progress = Math.min(1, distance / Math.max(120, gesture.viewportWidth * .32));
        if (!reducedMotion) {
          gesture.view.style.transform = `translate3d(${Math.min(distance * .88, gesture.viewportWidth * .42)}px,0,0)`;
          gesture.view.style.opacity = String(1 - progress * .08);
          gesture.view.style.boxShadow = `-18px 0 34px rgba(25,32,30,${0.04 + progress * .08})`;
        }
        if (indicator) {
          indicator.style.transition = "none";
          indicator.style.opacity = String(Math.min(.96, .16 + progress * .84));
          indicator.style.transform = `translate3d(${Math.min(10, -18 + progress * 28)}px,-50%,0) scale(${.84 + progress * .16})`;
        }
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
      if (edgeBackGesture?.pointerId === event.pointerId) {
        const gesture = edgeBackGesture;
        edgeBackGesture = null;
        if (!gesture.locked) {
          resetEdgeBackGesture(gesture, root, indicator, reducedMotion, false);
          return;
        }
        const sample = latestPointerSample(event);
        const dx = Math.max(0, sample.clientX - gesture.startX);
        const elapsed = Math.max(1, gesture.lastAt - gesture.previousAt);
        const velocityX = (gesture.lastX - gesture.previousX) / elapsed;
        if (!shouldCommitEdgeBack(dx, velocityX, gesture.viewportWidth)) {
          resetEdgeBackGesture(gesture, root, indicator, reducedMotion);
          return;
        }

        const duration = reducedMotion ? 0 : 145;
        gesture.view.style.transition = duration > 0
          ? "transform 145ms var(--ease), opacity 145ms var(--ease)"
          : "none";
        gesture.view.style.transform = `translate3d(${Math.max(220, gesture.viewportWidth * .62)}px,0,0)`;
        gesture.view.style.opacity = ".72";
        if (indicator) {
          indicator.style.transition = duration > 0 ? "opacity 145ms var(--ease), transform 145ms var(--ease)" : "none";
          indicator.style.opacity = "0";
          indicator.style.transform = "translate3d(16px,-50%,0) scale(1.04)";
        }
        window.setTimeout(() => {
          performBack();
          resetEdgeBackGesture(gesture, root, indicator, reducedMotion, false);
        }, duration);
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
      finishTaskSwipeGesture(gesture, taskSwipeAction(dx, velocityX), reducedMotion);
    };

    const handlePointerCancel = (event: PointerEvent) => {
      if (edgeBackGesture?.pointerId === event.pointerId) {
        const gesture = edgeBackGesture;
        edgeBackGesture = null;
        resetEdgeBackGesture(gesture, root, indicator, reducedMotion);
      }
      if (taskSwipeGesture?.pointerId === event.pointerId) {
        const gesture = taskSwipeGesture;
        taskSwipeGesture = null;
        finishTaskSwipeGesture(gesture, null, reducedMotion);
      }
    };

    window.addEventListener("pageshow", handlePageShow, { passive: true });
    window.addEventListener("resize", queueViewportSync, { passive: true });
    window.addEventListener("orientationchange", queueViewportSync, { passive: true });
    window.visualViewport?.addEventListener("resize", queueViewportSync, { passive: true });
    window.visualViewport?.addEventListener("scroll", queueViewportSync, { passive: true });
    document.addEventListener("click", handleHeaderTap);
    document.addEventListener("scroll", handleScroll, { passive: true, capture: true });
    document.addEventListener("focusin", handleFocusIn);
    document.addEventListener("pointerdown", handlePointerDown, { passive: true, capture: true });
    document.addEventListener("pointermove", handlePointerMove, { passive: false, capture: true });
    document.addEventListener("pointerup", handlePointerUp, { passive: true, capture: true });
    document.addEventListener("pointercancel", handlePointerCancel, { passive: true, capture: true });

    syncViewport();

    return () => {
      if (scrollFrame !== 0) window.cancelAnimationFrame(scrollFrame);
      if (viewportFrame !== 0) window.cancelAnimationFrame(viewportFrame);
      observer?.disconnect();
      navObserver?.disconnect();
      document.removeEventListener("scroll", handleScroll, true);
      delete root.dataset.lifeosScrolled;
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("resize", queueViewportSync);
      window.removeEventListener("orientationchange", queueViewportSync);
      window.visualViewport?.removeEventListener("resize", queueViewportSync);
      window.visualViewport?.removeEventListener("scroll", queueViewportSync);
      document.removeEventListener("click", handleHeaderTap);
      document.removeEventListener("focusin", handleFocusIn);
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("pointermove", handlePointerMove, true);
      document.removeEventListener("pointerup", handlePointerUp, true);
      document.removeEventListener("pointercancel", handlePointerCancel, true);
      root.style.removeProperty("--lifeos-visual-viewport-height");
      root.style.removeProperty("--lifeos-keyboard-inset");
      delete root.dataset.lifeosKeyboard;
      delete root.dataset.lifeosCanGoBack;
      delete root.dataset.lifeosEdgeBack;
      if (edgeBackGesture) resetEdgeBackGesture(edgeBackGesture, root, indicator, reducedMotion, false);
      if (taskSwipeGesture) clearTaskSwipeStyles(taskSwipeGesture);
    };

}
