"use client";

import { CalendarDays, Inbox, ListTodo, Settings } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  HOLD_TO_SCRUB_MS,
  liquidGlassDepth,
  liquidGlassMotion,
  liquidGlassPixelOffset,
  liquidGlassPosition,
  shouldCancelLiquidGlassGesture,
  shouldSimplifyLiquidGlass,
  shouldStartLiquidGlassScrub,
  smoothLiquidGlassVelocity,
  type LiquidGlassDepth,
  type LiquidGlassMotion,
  type LiquidGlassPosition,
} from "@/lib/pwa/liquid-glass-tabs";
import styles from "./navigation-liquid-glass.module.css";

export type AppView = "today" | "week" | "inbox" | "settings";

const items: Array<{ id: AppView; label: string; icon: typeof ListTodo }> = [
  { id: "today", label: "Today", icon: ListTodo },
  { id: "week", label: "Week", icon: CalendarDays },
  { id: "inbox", label: "Inbox", icon: Inbox },
  { id: "settings", label: "Settings", icon: Settings },
];

const TAB_SCROLL_STORAGE_PREFIX = "lifeos.tab-scroll.v1:";
const ACTIVE_VIEW_STORAGE_KEY = "lifeos.active-view.v1";
const GLASS_SETTLE_MS = 220;
const GLASS_REBOUND_MS = 82;
const GLASS_FAST_RELEASE_SPEED = 0.4;

interface NavigationProps {
  activeView: AppView;
  onChange(view: AppView): void;
}

interface TabTransition {
  key: number;
  from: number;
  to: number;
}

interface GlassGesture {
  pointerId: number;
  startIndex: number;
  previewIndex: number;
  startX: number;
  startY: number;
  lastX: number;
  lastAt: number;
  velocityX: number;
  direction: -1 | 0 | 1;
  rectLeft: number;
  rectWidth: number;
  reduceMotion: boolean;
  fastVisuals: boolean;
  scrubbing: boolean;
}

interface PendingGlassMove {
  clientX: number;
  timeStamp: number;
}

interface SecondaryGlassVisual {
  position: LiquidGlassPosition;
  motion: LiquidGlassMotion;
  depth: LiquidGlassDepth;
  fast: boolean;
}

type LensStyle = CSSProperties & {
  "--lens-from-x": string;
  "--lens-to-x": string;
  "--lens-stretch": string;
};

type CoalescedPointerEvent = PointerEvent & {
  getCoalescedEvents?: () => PointerEvent[];
};

function standaloneApp(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true";
}

function workspaceElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".workspace");
}

function saveScrollPosition(view: AppView, top: number): void {
  try {
    window.sessionStorage.setItem(`${TAB_SCROLL_STORAGE_PREFIX}${view}`, String(Math.max(0, Math.round(top))));
  } catch {
    // Scroll memory is a convenience; tab navigation should still work without storage.
  }
}

function loadScrollPosition(view: AppView): number {
  try {
    const stored = Number(window.sessionStorage.getItem(`${TAB_SCROLL_STORAGE_PREFIX}${view}`));
    return Number.isFinite(stored) && stored > 0 ? stored : 0;
  } catch {
    return 0;
  }
}

function saveActiveView(view: AppView): void {
  try {
    window.sessionStorage.setItem(ACTIVE_VIEW_STORAGE_KEY, view);
  } catch {
    // View restoration is a convenience; navigation should still work without storage.
  }
}

function loadActiveView(): AppView | null {
  try {
    const stored = window.sessionStorage.getItem(ACTIVE_VIEW_STORAGE_KEY);
    return items.some((item) => item.id === stored) ? stored as AppView : null;
  } catch {
    return null;
  }
}

function restoreViewScroll(view: AppView): void {
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      const nextWorkspace = workspaceElement();
      if (!nextWorkspace) return;
      nextWorkspace.scrollTo({ top: loadScrollPosition(view), behavior: "auto" });
    });
  });
}

function dismissSoftwareKeyboard(): void {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return;
  if (active.matches("input, textarea, select, [contenteditable='true']")) active.blur();
}

function scrollCurrentTabToTop(): void {
  const workspace = workspaceElement();
  if (!workspace) return;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  workspace.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
}

function navItemIndex(target: EventTarget | null): number | null {
  if (!(target instanceof Element)) return null;
  const button = target.closest<HTMLButtonElement>("button[data-index]");
  if (!button) return null;
  const index = Number(button.dataset.index);
  return Number.isInteger(index) && index >= 0 && index < items.length ? index : null;
}

function directionName(direction: -1 | 0 | 1): "left" | "idle" | "right" {
  if (direction < 0) return "left";
  if (direction > 0) return "right";
  return "idle";
}

function latestPointerSample(event: ReactPointerEvent<HTMLElement>): PendingGlassMove {
  const nativeEvent = event.nativeEvent as CoalescedPointerEvent;
  let latest: PointerEvent = nativeEvent;

  try {
    const coalesced = nativeEvent.getCoalescedEvents?.() ?? [];
    if (coalesced.length > 0) latest = coalesced[coalesced.length - 1];
  } catch {
    // Some WebKit builds expose the method without allowing it in every pointer phase.
  }

  return {
    clientX: latest.clientX,
    timeStamp: latest.timeStamp || event.timeStamp,
  };
}

function setTransform(element: HTMLElement | SVGElement | null, transform: string): void {
  if (element && element.style.transform !== transform) element.style.transform = transform;
}

function setOpacity(element: HTMLElement | SVGElement | null, opacity: string): void {
  if (element && element.style.opacity !== opacity) element.style.opacity = opacity;
}

export function Navigation({ activeView, onChange }: NavigationProps) {
  const [transition, setTransition] = useState<TabTransition | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const glassLensRef = useRef<HTMLSpanElement | null>(null);
  const glassAuraRef = useRef<HTMLSpanElement | null>(null);
  const glassFrostRef = useRef<HTMLSpanElement | null>(null);
  const glassHighlightRef = useRef<HTMLSpanElement | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const previewIconRef = useRef<SVGSVGElement | null>(null);
  const previewLabelRef = useRef<HTMLSpanElement | null>(null);
  const glassGesture = useRef<GlassGesture | null>(null);
  const previewIndexRef = useRef<number | null>(null);
  const neighborIndicesRef = useRef<number[]>([]);
  const pendingSecondaryVisual = useRef<SecondaryGlassVisual | null>(null);
  const glassFrame = useRef<number | null>(null);
  const holdTimer = useRef<number | null>(null);
  const settleTimer = useRef<number | null>(null);
  const reboundTimer = useRef<number | null>(null);
  const suppressClick = useRef(false);
  const clearTransitionTimer = useRef<number | null>(null);
  const transitionKey = useRef(0);
  const restoredInitialView = useRef(false);

  useEffect(() => {
    if (restoredInitialView.current || !standaloneApp()) return;
    restoredInitialView.current = true;
    const storedView = loadActiveView();
    if (!storedView || storedView === activeView) return;
    onChange(storedView);
    restoreViewScroll(storedView);
  }, [activeView, onChange]);

  useEffect(() => () => {
    if (clearTransitionTimer.current !== null) window.clearTimeout(clearTransitionTimer.current);
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current);
    if (settleTimer.current !== null) window.clearTimeout(settleTimer.current);
    if (reboundTimer.current !== null) window.clearTimeout(reboundTimer.current);
    if (glassFrame.current !== null) window.cancelAnimationFrame(glassFrame.current);
  }, []);

  function selectView(nextView: AppView) {
    const nativeTabs = standaloneApp();

    if (nextView === activeView) {
      if (nativeTabs) {
        saveActiveView(nextView);
        dismissSoftwareKeyboard();
        scrollCurrentTabToTop();
      }
      return;
    }

    const currentWorkspace = workspaceElement();
    if (nativeTabs && currentWorkspace) saveScrollPosition(activeView, currentWorkspace.scrollTop);
    if (nativeTabs) {
      saveActiveView(nextView);
      dismissSoftwareKeyboard();
    }

    const from = Math.max(0, items.findIndex((item) => item.id === activeView));
    const to = Math.max(0, items.findIndex((item) => item.id === nextView));

    if (clearTransitionTimer.current !== null) window.clearTimeout(clearTransitionTimer.current);

    transitionKey.current += 1;
    setTransition({ key: transitionKey.current, from, to });
    clearTransitionTimer.current = window.setTimeout(() => {
      setTransition(null);
      clearTransitionTimer.current = null;
    }, 540);

    onChange(nextView);

    if (nativeTabs) restoreViewScroll(nextView);
  }

  function clearHoldTimer() {
    if (holdTimer.current === null) return;
    window.clearTimeout(holdTimer.current);
    holdTimer.current = null;
  }

  function clearGlassFrame() {
    if (glassFrame.current !== null) {
      window.cancelAnimationFrame(glassFrame.current);
      glassFrame.current = null;
    }
    pendingSecondaryVisual.current = null;
  }

  function markNeighbors(index: number | null) {
    for (const previous of neighborIndicesRef.current) {
      const button = buttonRefs.current[previous];
      if (!button) continue;
      delete button.dataset.glassNeighbor;
      button.style.removeProperty("transform");
    }
    neighborIndicesRef.current = [];
    if (index === null) return;

    const before = index - 1;
    const after = index + 1;
    if (before >= 0) {
      buttonRefs.current[before]?.setAttribute("data-glass-neighbor", "before");
      neighborIndicesRef.current.push(before);
    }
    if (after < items.length) {
      buttonRefs.current[after]?.setAttribute("data-glass-neighbor", "after");
      neighborIndicesRef.current.push(after);
    }
  }

  function markPreview(index: number | null) {
    const previous = previewIndexRef.current;
    if (previous === index) return;

    if (previous !== null) {
      const previousButton = buttonRefs.current[previous];
      delete previousButton?.dataset.preview;
      previousButton?.style.removeProperty("--preview-proximity");
      previewIconRef.current?.style.removeProperty("transform");
      previewLabelRef.current?.style.removeProperty("transform");
    }

    previewIconRef.current = null;
    previewLabelRef.current = null;

    if (index !== null) {
      const button = buttonRefs.current[index];
      button?.setAttribute("data-preview", "true");
      previewIconRef.current = button?.querySelector<SVGSVGElement>("svg") ?? null;
      previewLabelRef.current = button?.querySelector<HTMLSpanElement>("span") ?? null;
    }

    previewIndexRef.current = index;
    markNeighbors(index);
  }

  function applySecondaryVisual(visual: SecondaryGlassVisual) {
    const gesture = glassGesture.current;
    if (!gesture) return;

    const { position, motion, depth, fast } = visual;
    const auraOffset = liquidGlassPixelOffset(depth.magnetizedPosition, gesture.rectWidth, items.length);
    setTransform(
      glassAuraRef.current,
      `translate3d(${auraOffset}px, 0, 0) scaleX(${depth.auraScale})`,
    );
    setOpacity(glassAuraRef.current, String(depth.auraOpacity));

    setTransform(
      glassFrostRef.current,
      `translate3d(${fast ? 0 : depth.refractionX}px, 0, 0) scale(1.015)`,
    );
    setOpacity(glassFrostRef.current, String(fast ? Math.min(depth.frostOpacity, 0.62) : depth.frostOpacity));

    setTransform(
      glassHighlightRef.current,
      `translate3d(${fast ? 0 : motion.highlightShift}px, 0, 0) scaleX(${fast ? 1 : 1 + motion.bulge})`,
    );
    setOpacity(glassHighlightRef.current, fast ? "0.38" : "0.82");

    const previewButton = buttonRefs.current[position.previewIndex];
    const proximity = fast ? Math.min(depth.proximity, 0.28) : depth.proximity;
    if (previewButton) {
      const nextProximity = String(proximity);
      if (previewButton.style.getPropertyValue("--preview-proximity") !== nextProximity) {
        previewButton.style.setProperty("--preview-proximity", nextProximity);
      }
    }

    setTransform(
      previewIconRef.current,
      `translate3d(${fast ? 0 : depth.iconParallaxX}px, -2px, 0) scale(1.052)`,
    );
    setTransform(
      previewLabelRef.current,
      `translate3d(${fast ? 0 : depth.refractionX}px, 0.4px, 0)`,
    );

    const neighborShift = fast ? 0 : depth.neighborShift * (motion.direction < 0 ? -1 : motion.direction > 0 ? 1 : 0);
    const neighborTransform = `translate3d(${neighborShift}px, 0, 0)`;
    for (const neighbor of neighborIndicesRef.current) {
      setTransform(buttonRefs.current[neighbor], neighborTransform);
    }
  }

  function scheduleSecondaryVisual(visual: SecondaryGlassVisual) {
    pendingSecondaryVisual.current = visual;
    if (glassFrame.current !== null) return;

    glassFrame.current = window.requestAnimationFrame(() => {
      glassFrame.current = null;
      const latest = pendingSecondaryVisual.current;
      pendingSecondaryVisual.current = null;
      if (latest) applySecondaryVisual(latest);
    });
  }

  function applyGlassSample(sample: PendingGlassMove) {
    const gesture = glassGesture.current;
    const nav = navRef.current;
    if (!gesture || !nav) return;

    const elapsed = Math.max(8, sample.timeStamp - gesture.lastAt);
    const instantVelocity = (sample.clientX - gesture.lastX) / elapsed;
    gesture.velocityX = smoothLiquidGlassVelocity(gesture.velocityX, instantVelocity);

    const position = liquidGlassPosition(
      sample.clientX,
      gesture.rectLeft,
      gesture.rectWidth,
      items.length,
    );
    const motion = liquidGlassMotion(gesture.velocityX, gesture.reduceMotion);
    const depth = liquidGlassDepth(
      position.position,
      position.previewIndex,
      gesture.rectWidth,
      items.length,
      gesture.velocityX,
      gesture.reduceMotion,
    );

    // The primary lens deliberately ignores visual magnetism. It stays attached 1:1 to the
    // freshest pointer coordinate; magnetism only affects the softer aura behind it.
    const pixelOffset = liquidGlassPixelOffset(position.position, gesture.rectWidth, items.length);
    setTransform(
      glassLensRef.current,
      `translate3d(${pixelOffset}px, 0, 0) scaleX(${motion.stretch}) scaleY(${motion.squashY}) skewX(${motion.skewDegrees}deg)`,
    );

    if (gesture.direction !== motion.direction) {
      gesture.direction = motion.direction;
      nav.dataset.glassDirection = directionName(motion.direction);
    }

    const fast = gesture.fastVisuals
      ? !gesture.reduceMotion && Math.abs(gesture.velocityX) >= GLASS_FAST_RELEASE_SPEED
      : shouldSimplifyLiquidGlass(gesture.velocityX, gesture.reduceMotion);
    if (fast !== gesture.fastVisuals) {
      gesture.fastVisuals = fast;
      nav.dataset.glassFast = fast ? "true" : "false";
    }

    if (gesture.previewIndex !== position.previewIndex) {
      gesture.previewIndex = position.previewIndex;
      markPreview(position.previewIndex);
    }

    scheduleSecondaryVisual({ position, motion, depth, fast });

    gesture.lastX = sample.clientX;
    gesture.lastAt = sample.timeStamp;
  }

  function settleGlass(nav: HTMLElement, index: number, keepPreview = true) {
    clearHoldTimer();
    clearGlassFrame();
    if (settleTimer.current !== null) window.clearTimeout(settleTimer.current);
    if (reboundTimer.current !== null) window.clearTimeout(reboundTimer.current);

    const reduceMotion = glassGesture.current?.reduceMotion ?? false;
    const width = glassGesture.current?.rectWidth ?? nav.getBoundingClientRect().width;
    const targetX = liquidGlassPixelOffset(index, width, items.length);
    nav.style.setProperty("--glass-left", `${index * (100 / items.length)}%`);
    nav.dataset.glassDirection = "idle";
    nav.dataset.glassFast = "false";
    nav.dataset.glassSettling = "true";
    if (keepPreview) markPreview(index);
    else markPreview(null);

    setTransform(
      glassLensRef.current,
      `translate3d(${targetX}px, 0, 0) scaleX(${reduceMotion ? 1 : 0.972}) scaleY(${reduceMotion ? 1 : 1.018}) skewX(0deg)`,
    );
    setTransform(
      glassAuraRef.current,
      `translate3d(${targetX}px, 0, 0) scaleX(${reduceMotion ? 1.1 : 1.18})`,
    );
    setOpacity(glassAuraRef.current, reduceMotion ? "0.34" : "0.48");
    setTransform(glassFrostRef.current, "translate3d(0px, 0, 0) scale(1.015)");
    setOpacity(glassFrostRef.current, "1");
    setTransform(glassHighlightRef.current, "translate3d(0px, 0, 0) scaleX(1)");
    setOpacity(glassHighlightRef.current, "0.9");

    const previewButton = buttonRefs.current[index];
    previewButton?.style.setProperty("--preview-proximity", "1");
    setTransform(previewIconRef.current, "translate3d(0px, -2px, 0) scale(1.052)");
    setTransform(previewLabelRef.current, "translate3d(0px, 0.4px, 0)");
    for (const neighbor of neighborIndicesRef.current) {
      setTransform(buttonRefs.current[neighbor], "translate3d(0px, 0, 0)");
    }

    if (!reduceMotion) {
      reboundTimer.current = window.setTimeout(() => {
        if (nav.dataset.glassSettling !== "true") return;
        setTransform(glassLensRef.current, `translate3d(${targetX}px, 0, 0) scaleX(1) scaleY(1) skewX(0deg)`);
        setTransform(glassAuraRef.current, `translate3d(${targetX}px, 0, 0) scaleX(1.11)`);
        reboundTimer.current = null;
      }, GLASS_REBOUND_MS);
    }

    settleTimer.current = window.setTimeout(() => {
      nav.dataset.glassActive = "false";
      nav.dataset.glassSettling = "false";
      nav.dataset.glassDirection = "idle";
      nav.dataset.glassFast = "false";
      nav.style.removeProperty("--glass-left");

      glassLensRef.current?.style.removeProperty("transform");
      glassAuraRef.current?.style.removeProperty("transform");
      glassAuraRef.current?.style.removeProperty("opacity");
      glassFrostRef.current?.style.removeProperty("transform");
      glassFrostRef.current?.style.removeProperty("opacity");
      glassHighlightRef.current?.style.removeProperty("transform");
      glassHighlightRef.current?.style.removeProperty("opacity");
      markPreview(null);
      settleTimer.current = null;
    }, GLASS_SETTLE_MS);
  }

  function cancelGlass(nav: HTMLElement) {
    const activeIndex = Math.max(0, items.findIndex((item) => item.id === activeView));
    settleGlass(nav, activeIndex, false);
    glassGesture.current = null;
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLElement>) {
    if (!standaloneApp() || !event.isPrimary || (event.pointerType !== "touch" && event.pointerType !== "pen")) return;
    const index = navItemIndex(event.target);
    if (index === null) return;
    const nav = navRef.current;
    if (!nav) return;

    if (settleTimer.current !== null) {
      window.clearTimeout(settleTimer.current);
      settleTimer.current = null;
    }
    if (reboundTimer.current !== null) {
      window.clearTimeout(reboundTimer.current);
      reboundTimer.current = null;
    }
    clearGlassFrame();

    const rect = nav.getBoundingClientRect();
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    glassGesture.current = {
      pointerId: event.pointerId,
      startIndex: index,
      previewIndex: index,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastAt: event.timeStamp,
      velocityX: 0,
      direction: 0,
      rectLeft: rect.left,
      rectWidth: rect.width,
      reduceMotion,
      fastVisuals: false,
      scrubbing: false,
    };

    const targetX = liquidGlassPixelOffset(index, rect.width, items.length);
    nav.dataset.glassActive = "true";
    nav.dataset.glassSettling = "false";
    nav.dataset.glassDirection = "idle";
    nav.dataset.glassFast = "false";
    setTransform(glassLensRef.current, `translate3d(${targetX}px, 0, 0) scaleX(1.025) scaleY(1) skewX(0deg)`);
    markPreview(index);

    const initialPosition = liquidGlassPosition(event.clientX, rect.left, rect.width, items.length);
    const initialMotion = liquidGlassMotion(0, reduceMotion);
    const initialDepth = liquidGlassDepth(index, index, rect.width, items.length, 0, reduceMotion);
    applySecondaryVisual({
      position: { ...initialPosition, position: index, previewIndex: index, leftPercent: index * 25 },
      motion: initialMotion,
      depth: initialDepth,
      fast: false,
    });

    try {
      nav.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is a polish detail; the gesture can still complete without it.
    }

    clearHoldTimer();
    holdTimer.current = window.setTimeout(() => {
      const current = glassGesture.current;
      if (!current || current.pointerId !== event.pointerId) return;
      current.scrubbing = true;
      nav.dataset.glassActive = "true";
      holdTimer.current = null;
    }, HOLD_TO_SCRUB_MS);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLElement>) {
    const gesture = glassGesture.current;
    const nav = navRef.current;
    if (!gesture || !nav || gesture.pointerId !== event.pointerId) return;

    const sample = latestPointerSample(event);
    const dx = sample.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    if (!gesture.scrubbing && shouldCancelLiquidGlassGesture(dx, dy)) {
      cancelGlass(nav);
      return;
    }

    if (!gesture.scrubbing && shouldStartLiquidGlassScrub(dx)) {
      gesture.scrubbing = true;
      clearHoldTimer();
    }
    if (!gesture.scrubbing) return;

    // touch-action: pan-y already reserves horizontal motion for the control, so there is no
    // need to synchronously preventDefault() for every sample.
    applyGlassSample(sample);
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLElement>) {
    const gesture = glassGesture.current;
    const nav = navRef.current;
    if (!gesture || !nav || gesture.pointerId !== event.pointerId) return;

    clearHoldTimer();
    if (gesture.scrubbing) applyGlassSample(latestPointerSample(event));
    const selectedIndex = gesture.scrubbing ? gesture.previewIndex : gesture.startIndex;
    settleGlass(nav, selectedIndex);
    glassGesture.current = null;
    suppressClick.current = true;
    window.setTimeout(() => {
      suppressClick.current = false;
    }, 0);

    selectView(items[selectedIndex].id);

    try {
      nav.releasePointerCapture(event.pointerId);
    } catch {
      // The browser may have already released capture during pointerup.
    }
  }

  function handlePointerCancel(event: ReactPointerEvent<HTMLElement>) {
    const gesture = glassGesture.current;
    const nav = navRef.current;
    if (!gesture || !nav || gesture.pointerId !== event.pointerId) return;
    cancelGlass(nav);
  }

  const lensStyle: LensStyle | undefined = transition
    ? {
        "--lens-from-x": `${transition.from * 100}%`,
        "--lens-to-x": `${transition.to * 100}%`,
        "--lens-stretch": String(1.08 + Math.abs(transition.to - transition.from) * 0.12),
      }
    : undefined;

  return (
    <nav
      ref={navRef}
      className={`primary-nav ${styles.liquidNav}`}
      data-active-view={activeView}
      data-transitioning={transition ? "true" : "false"}
      data-glass-active="false"
      data-glass-settling="false"
      data-glass-direction="idle"
      data-glass-fast="false"
      aria-label="Primary navigation"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
    >
      <span ref={glassAuraRef} className={styles.glassAura} aria-hidden="true" />
      <span ref={glassLensRef} className={styles.glassLens} aria-hidden="true">
        <span ref={glassFrostRef} className={styles.glassFrost} />
        <span ref={glassHighlightRef} className={styles.glassHighlight} />
        <span className={styles.glassRim} />
        <span className={styles.glassSweep} />
      </span>
      {transition && (
        <span
          className="mobile-nav-transition-lens"
          key={transition.key}
          style={lensStyle}
          aria-hidden="true"
        />
      )}
      {items.map((item, index) => {
        const Icon = item.icon;
        const active = activeView === item.id;
        return (
          <button
            ref={(element) => {
              buttonRefs.current[index] = element;
            }}
            className={`nav-item ${styles.liquidNavItem}`}
            data-active={active}
            data-index={index}
            key={item.id}
            onClick={(event) => {
              if (suppressClick.current) {
                event.preventDefault();
                return;
              }
              selectView(item.id);
            }}
            type="button"
            aria-current={active ? "page" : undefined}
          >
            <Icon aria-hidden="true" size={19} strokeWidth={1.8} />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
