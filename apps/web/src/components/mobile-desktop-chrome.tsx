"use client";

import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { LIFEOS_CORE_VIEW_CHANGED_EVENT } from "@/components/navigation";

const MOBILE_QUERY = "(max-width: 899px)";

const VIEW_LABELS: Record<string, string> = {
  today: "Today",
  todo: "To Do",
  week: "Calendar",
  inbox: "Inbox",
  settings: "Settings",
};

function isMobileStandalone(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true"
    && window.matchMedia(MOBILE_QUERY).matches;
}

function currentLabel(): string {
  const root = document.documentElement;
  if (root.dataset.lifeosProfilesView === "true") return "Profiles";
  if (root.dataset.lifeosNotesView === "true") return "Notes";
  if (root.dataset.lifeosGymView === "true") return "Gym";
  if (root.dataset.lifeosUtdView === "true") return "UTD";
  const active = root.dataset.lifeosActiveView;
  return active ? VIEW_LABELS[active] ?? "LifeOS" : "LifeOS";
}

function openNewItem(): void {
  window.dispatchEvent(new Event("lifeos:close-mobile-drawer"));
  window.dispatchEvent(new Event("lifeos:close-profiles"));
  window.dispatchEvent(new Event("lifeos:close-notes"));
  window.dispatchEvent(new Event("lifeos:close-gym"));
  const root = document.documentElement;
  if (root.dataset.lifeosTodoView === "true" || root.dataset.lifeosActiveView === "todo") {
    document.querySelector<HTMLButtonElement>("[data-todo-add='true']")?.click();
    return;
  }
  if (root.dataset.lifeosActiveView === "week") {
    document.querySelector<HTMLButtonElement>('[data-week-calendar="true"] button[aria-label^="Add on "]')?.click();
    return;
  }
  document.querySelector<HTMLButtonElement>(".sidebar-add")?.click();
}

export function MobileDesktopChrome() {
  const [enabled, setEnabled] = useState(false);
  const [label, setLabel] = useState("LifeOS");

  useEffect(() => {
    const media = window.matchMedia(MOBILE_QUERY);
    const root = document.documentElement;
    let frame = 0;

    const sync = () => {
      frame = 0;
      const next = isMobileStandalone();
      setEnabled(next);
      if (next) {
        root.dataset.lifeosMobileDesktopUi = "true";
        setLabel(currentLabel());
      } else {
        delete root.dataset.lifeosMobileDesktopUi;
      }
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(sync);
    };

    const rootObserver = new MutationObserver(schedule);
    rootObserver.observe(root, {
      attributes: true,
      attributeFilter: [
        "data-lifeos-standalone",
        "data-lifeos-active-view",
        "data-lifeos-profiles-view",
        "data-lifeos-notes-view",
        "data-lifeos-gym-view",
        "data-lifeos-utd-view",
      ],
    });

    media.addEventListener("change", schedule);
    window.addEventListener("pageshow", schedule);
    window.addEventListener(LIFEOS_CORE_VIEW_CHANGED_EVENT, schedule);
    schedule();

    return () => {
      rootObserver.disconnect();
      media.removeEventListener("change", schedule);
      window.removeEventListener("pageshow", schedule);
      window.removeEventListener(LIFEOS_CORE_VIEW_CHANGED_EVENT, schedule);
      if (frame) window.cancelAnimationFrame(frame);
      delete root.dataset.lifeosMobileDesktopUi;
    };
  }, []);

  if (!enabled) return null;

  return (
    <header className="lifeos-mobile-desktop-topbar" aria-label="LifeOS toolbar">
      <div className="lifeos-mobile-desktop-brand">
        <div>
          <strong>{label}</strong>
          <small>LifeOS</small>
        </div>
      </div>
      <button
        type="button"
        className="lifeos-mobile-desktop-add"
        aria-label="New item"
        onClick={openNewItem}
      >
        <Plus aria-hidden="true" size={20} />
      </button>
    </header>
  );
}
