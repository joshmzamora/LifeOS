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
  shouldStartLiquidGlassScrub,
  smoothLiquidGlassVelocity,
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
  scrubbing: boolean;
}

interface PendingGlassMove {
  clientX: number;
  timeStamp: number;
}

type LensStyle = CSSProperties & {
  "--lens-from-x": string;
  "--lens-to-x": string;
  "--lens-stretch": string;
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

export function Navigation({ activeView, onChange }: NavigationProps) {
  const [transition, setTransition] = useState<TabTransition | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const glassGesture = useRef<GlassGesture | null>(null);
  const previewIndexRef = useRef<number | null>(null);
  const neighborIndicesRef = useRef<number[]>([]);
  const pendingGlassMove = useRef<PendingGlassMove | null>(null);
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
    pendingGlassMove.current = null;
  }

  function markNeighbors(index: number | null) {
    for (const previous of neighborIndicesRef.current) {
      delete buttonRefs.current[previous]?.dataset.glassNeighbor;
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
    if (previous !== null) delete buttonRefs.current[previous]?.dataset.preview;
    if (index !== null) buttonRefs.current[index]?.setAttribute("data-preview", "true");
    previewIndexRef.current = index;
    markNeighbors(index);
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
    const pixelOffset = liquidGlassPixelOffset(depth.magnetizedPosition, gesture.rectWidth, items.length);

    nav.style.setProperty("--glass-x", `${pixelOffset}px`);
    nav.style.setProperty("--glass-stretch", String(motion.stretch));
    nav.style.setProperty("--glass-skew", `${motion.skewDegrees}deg`);
    nav.style.setProperty("--glass-squash-y", String(motion.squashY));
    nav.style.setProperty("--glass-highlight-x", `${motion.highlightShift}px`);
    nav.style.setProperty("--glass-bulge", String(motion.bulge));
    nav.style.setProperty("--glass-proximity", String(depth.proximity));
    nav.style.setProperty("--glass-icon-parallax-x", `${depth.iconParallaxX}px`);
    nav.style.setProperty("--glass-refraction-x", `${depth.refractionX}px`);
    nav.style.setProperty("--glass-neighbor-shift", `${depth.neighborShift}px`);
    nav.style.setProperty("--glass-neighbor-shift-inverse", `${-depth.neighborShift}px`);
    nav.style.setProperty("--glass-frost-opacity", String(depth.frostOpacity));
    nav.style.setProperty("--glass-shadow-x", `${depth.shadowBiasX}px`);
    nav.style.setProperty("--glass-aura-scale", String(depth.auraScale));
    nav.style.setProperty("--glass-aura-opacity", String(depth.auraOpacity));

    if (gesture.direction !== motion.direction) {
      gesture.direction = motion.direction;
      nav.dataset.glassDirection = directionName(motion.direction);
    }

    if (gesture.previewIndex !== position.previewIndex) {
      gesture.previewIndex = position.previewIndex;
      markPreview(position.previewIndex);
    }

    gesture.lastX = sample.clientX;
    gesture.lastAt = sample.timeStamp;
  }

  function flushGlassFrame() {
    if (glassFrame.current !== null) {
      window.cancelAnimationFrame(glassFrame.current);
      glassFrame.current = null;
    }
    const sample = pendingGlassMove.current;
    pendingGlassMove.current = null;
    if (sample) applyGlassSample(sample);
  }

  function scheduleGlassSample(sample: PendingGlassMove) {
    pendingGlassMove.current = sample;
    if (glassFrame.current !== null) return;
    glassFrame.current = window.requestAnimationFrame(() => {
      glassFrame.current = null;
      const latest = pendingGlassMove.current;
      pendingGlassMove.current = null;
      if (latest) applyGlassSample(latest);
    });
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
    nav.style.setProperty("--glass-x", `${targetX}px`);
    nav.style.setProperty("--glass-stretch", reduceMotion ? "1" : "0.972");
    nav.style.setProperty("--glass-skew", "0deg");
    nav.style.setProperty("--glass-squash-y", reduceMotion ? "1" : "1.018");
    nav.style.setProperty("--glass-highlight-x", "0px");
    nav.style.setProperty("--glass-bulge", "0");
    nav.style.setProperty("--glass-proximity", "1");
    nav.style.setProperty("--glass-icon-parallax-x", "0px");
    nav.style.setProperty("--glass-refraction-x", "0px");
    nav.style.setProperty("--glass-neighbor-shift", "0px");
    nav.style.setProperty("--glass-neighbor-shift-inverse", "0px");
    nav.style.setProperty("--glass-frost-opacity", "1");
    nav.style.setProperty("--glass-shadow-x", "0px");
    nav.style.setProperty("--glass-aura-scale", reduceMotion ? "1.1" : "1.18");
    nav.style.setProperty("--glass-aura-opacity", reduceMotion ? "0.34" : "0.48");
    nav.dataset.glassDirection = "idle";
    nav.dataset.glassSettling = "true";
    if (keepPreview) markPreview(index);
    else markPreview(null);

    if (!reduceMotion) {
      reboundTimer.current = window.setTimeout(() => {
        if (nav.dataset.glassSettling !== "true") return;
        nav.style.setProperty("--glass-stretch", "1");
        nav.style.setProperty("--glass-squash-y", "1");
        nav.style.setProperty("--glass-aura-scale", "1.11");
        reboundTimer.current = null;
      }, GLASS_REBOUND_MS);
    }

    settleTimer.current = window.setTimeout(() => {
      nav.dataset.glassActive = "false";
      nav.dataset.glassSettling = "false";
      nav.dataset.glassDirection = "idle";
      nav.style.removeProperty("--glass-x");
      nav.style.removeProperty("--glass-stretch");
      nav.style.removeProperty("--glass-skew");
      nav.style.removeProperty("--glass-squash-y");
      nav.style.removeProperty("--glass-highlight-x");
      nav.style.removeProperty("--glass-bulge");
      nav.style.removeProperty("--glass-proximity");
      nav.style.removeProperty("--glass-icon-parallax-x");
      nav.style.removeProperty("--glass-refraction-x");
      nav.style.removeProperty("--glass-neighbor-shift");
      nav.style.removeProperty("--glass-neighbor-shift-inverse");
      nav.style.removeProperty("--glass-frost-opacity");
      nav.style.removeProperty("--glass-shadow-x");
      nav.style.removeProperty("--glass-aura-scale");
      nav.style.removeProperty("--glass-aura-opacity");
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
      reduceMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      scrubbing: false,
    };

    nav.dataset.glassActive = "true";
    nav.dataset.glassSettling = "false";
    nav.dataset.glassDirection = "idle";
    nav.style.setProperty("--glass-x", `${liquidGlassPixelOffset(index, rect.width, items.length)}px`);
    nav.style.setProperty("--glass-stretch", "1.025");
    nav.style.setProperty("--glass-skew", "0deg");
    nav.style.setProperty("--glass-squash-y", "1");
    nav.style.setProperty("--glass-highlight-x", "0px");
    nav.style.setProperty("--glass-bulge", "0");
    nav.style.setProperty("--glass-proximity", "1");
    nav.style.setProperty("--glass-icon-parallax-x", "0px");
    nav.style.setProperty("--glass-refraction-x", "0px");
    nav.style.setProperty("--glass-neighbor-shift", "0px");
    nav.style.setProperty("--glass-neighbor-shift-inverse", "0px");
    nav.style.setProperty("--glass-frost-opacity", "1");
    nav.style.setProperty("--glass-shadow-x", "0px");
    nav.style.setProperty("--glass-aura-scale", "1.15");
    nav.style.setProperty("--glass-aura-opacity", "0.46");
    markPreview(index);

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

    const dx = event.clientX - gesture.startX;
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

    if (event.cancelable) event.preventDefault();
    scheduleGlassSample({ clientX: event.clientX, timeStamp: event.timeStamp });
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLElement>) {
    const gesture = glassGesture.current;
    const nav = navRef.current;
    if (!gesture || !nav || gesture.pointerId !== event.pointerId) return;

    clearHoldTimer();
    flushGlassFrame();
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
      aria-label="Primary navigation"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
    >
      <span className={styles.glassAura} aria-hidden="true" />
      <span className={styles.glassLens} aria-hidden="true">
        <span className={styles.glassFrost} />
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
