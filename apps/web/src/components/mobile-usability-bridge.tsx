"use client";

import { useEffect } from "react";

const TODAY_VIEW = ".today-view";
const TODAY_DAY_STRIP = ".today-view .day-strip";
const MOBILE_QUERY = "(max-width: 720px)";

function standaloneLifeOS(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true";
}

function standaloneMobile(): boolean {
  return standaloneLifeOS() && window.matchMedia(MOBILE_QUERY).matches;
}

function mutationTouchesSelectionSurface(mutation: MutationRecord): boolean {
  const target = mutation.target;
  if (!(target instanceof Element)) return false;

  if (mutation.type === "attributes") {
    if (mutation.attributeName === "data-selected") {
      return target.matches(`${TODAY_DAY_STRIP} .day-chip`);
    }
    if (mutation.attributeName === "data-active-view") {
      return target.matches('.primary-nav[data-active-view]');
    }
    return false;
  }

  if (mutation.type !== "childList") return false;
  if (target.matches(TODAY_DAY_STRIP) || Boolean(target.closest(TODAY_DAY_STRIP))) return true;

  return [...mutation.addedNodes, ...mutation.removedNodes].some((node) => {
    if (!(node instanceof Element)) return false;
    return node.matches(TODAY_VIEW)
      || node.matches(TODAY_DAY_STRIP)
      || Boolean(node.querySelector(TODAY_VIEW))
      || Boolean(node.querySelector(TODAY_DAY_STRIP));
  });
}

function scrollSelectedTodayCard(): void {
  if (!standaloneMobile()) return;
  const selected = document.querySelector<HTMLElement>(`${TODAY_DAY_STRIP} .day-chip[data-selected="true"]`);
  selected?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
}

export function MobileUsabilityBridge() {
  useEffect(() => {
    if (!standaloneLifeOS()) return;

    let frame = 0;
    const media = window.matchMedia(MOBILE_QUERY);

    const scheduleSelectedScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        scrollSelectedTodayCard();
      });
    };

    const observer = new MutationObserver((mutations) => {
      if (!media.matches || !mutations.some(mutationTouchesSelectionSurface)) return;
      scheduleSelectedScroll();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-selected", "data-active-view"],
    });
    media.addEventListener("change", scheduleSelectedScroll);
    scheduleSelectedScroll();

    return () => {
      observer.disconnect();
      media.removeEventListener("change", scheduleSelectedScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}
