"use client";

import { useEffect } from "react";

const MOBILE_SELECTION_SURFACE = '.today-view, [data-week-calendar="true"]';

function standaloneMobile(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true"
    && window.matchMedia("(max-width: 720px)").matches;
}

function selectedDayStripButton(root: HTMLElement): HTMLButtonElement | null {
  return root.querySelector<HTMLButtonElement>('[class*="dayStrip"] button[aria-pressed="true"]');
}

function mutationTouchesSelectionSurface(mutation: MutationRecord): boolean {
  const target = mutation.target;
  if (!(target instanceof Element)) return false;

  if (mutation.type === "attributes") {
    if (mutation.attributeName === "data-selected") {
      return target.matches('.today-view .day-strip .day-chip');
    }
    if (mutation.attributeName === "aria-pressed") {
      return Boolean(target.closest('[data-week-calendar="true"] [class*="dayStrip"]'));
    }
    if (mutation.attributeName === "data-active-view") {
      return target.matches('.primary-nav[data-active-view]');
    }
    return false;
  }

  if (mutation.type !== "childList") return false;
  if (target.closest(MOBILE_SELECTION_SURFACE)) return true;
  return [...mutation.addedNodes, ...mutation.removedNodes].some((node) => {
    if (!(node instanceof Element)) return false;
    return node.matches(MOBILE_SELECTION_SURFACE)
      || Boolean(node.querySelector(MOBILE_SELECTION_SURFACE));
  });
}

function scrollSelectedCards(): void {
  if (!standaloneMobile()) return;

  const todaySelected = document.querySelector<HTMLElement>('.today-view .day-strip .day-chip[data-selected="true"]');
  todaySelected?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });

  const weekRoot = document.querySelector<HTMLElement>('[data-week-calendar="true"]');
  const weekSelected = weekRoot ? selectedDayStripButton(weekRoot) : null;
  weekSelected?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  weekRoot?.querySelector<HTMLElement>("header h1")?.setAttribute("aria-label", "Week");
}

export function MobileUsabilityBridge() {
  useEffect(() => {
    if (!standaloneMobile()) return;

    let frame = 0;

    const scheduleSelectedScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        scrollSelectedCards();
      });
    };

    const observer = new MutationObserver((mutations) => {
      if (mutations.some(mutationTouchesSelectionSurface)) scheduleSelectedScroll();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-selected", "aria-pressed", "data-active-view"],
    });
    scheduleSelectedScroll();

    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}
