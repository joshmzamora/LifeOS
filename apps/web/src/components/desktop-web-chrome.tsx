"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { Command, Dumbbell, NotebookPen, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";

const DESKTOP_QUERY = "(min-width: 900px)";

function isDesktopWeb(): boolean {
  return window.matchMedia(DESKTOP_QUERY).matches
    && document.documentElement.dataset.lifeosStandalone !== "true";
}

function interactiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(
    "input, textarea, select, [contenteditable='true'], [role='dialog']",
  ));
}

function closeModes(): void {
  window.dispatchEvent(new Event("lifeos:close-profiles"));
  window.dispatchEvent(new Event("lifeos:close-notes"));
  window.dispatchEvent(new Event("lifeos:close-gym"));
}

function clickNavigation(index: number): void {
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-lifeos-unified-tab]"));
  tabs[index]?.click();
}

function openNewItem(): void {
  closeModes();
  if (document.documentElement.dataset.lifeosTodoView === "true") {
    document.querySelector<HTMLButtonElement>("[data-todo-add='true']")?.click();
    return;
  }
  document.querySelector<HTMLButtonElement>(".sidebar-add")?.click();
}

function openGym(): void {
  window.dispatchEvent(new Event("lifeos:close-profiles"));
  window.dispatchEvent(new Event("lifeos:close-notes"));
  window.dispatchEvent(new Event("lifeos:open-gym"));
}

function openNotes(): void {
  if (!resolvePersonalProfile(profileLocalStorage())) return;
  window.dispatchEvent(new Event("lifeos:close-profiles"));
  window.dispatchEvent(new Event("lifeos:close-gym"));
  window.dispatchEvent(new Event("lifeos:open-notes"));
}

function openCommand(): void {
  window.dispatchEvent(new Event("lifeos:open-command"));
}

export function DesktopWebChrome() {
  const [sidebar, setSidebar] = useState<HTMLElement | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [profileActive, setProfileActive] = useState(false);
  const commandShortcut = typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform)
    ? "⌘K"
    : "Ctrl K";

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia(DESKTOP_QUERY);

    const sync = () => {
      const next = isDesktopWeb();
      setEnabled(next);
      setProfileActive(Boolean(resolvePersonalProfile(profileLocalStorage())));
      if (next) root.dataset.lifeosDesktopWeb = "true";
      else delete root.dataset.lifeosDesktopWeb;
      setSidebar(next ? document.querySelector<HTMLElement>(".sidebar") : null);
    };

    const observer = new MutationObserver(sync);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-lifeos-standalone"],
    });
    media.addEventListener("change", sync);
    sync();

    return () => {
      observer.disconnect();
      media.removeEventListener("change", sync);
      delete root.dataset.lifeosDesktopWeb;
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (interactiveTarget(event.target)) return;

      const key = event.key.toLowerCase();
      if (key === "n") {
        event.preventDefault();
        openNewItem();
        return;
      }
      if (key === "g") {
        event.preventDefault();
        openGym();
        return;
      }
      if (key === "v" && profileActive) {
        event.preventDefault();
        openNotes();
        return;
      }
      if (key === "1" || key === "2" || key === "3" || key === "4" || key === "5") {
        event.preventDefault();
        clickNavigation(Number(key) - 1);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, profileActive]);

  if (!enabled || !sidebar) return null;

  return createPortal(
    <section className="desktop-web-tools" aria-label="Quick actions">
      <span className="desktop-web-tools-label">Quick actions</span>
      <button type="button" className="desktop-web-tool desktop-web-tool-primary" onClick={openNewItem}>
        <span className="desktop-web-tool-icon"><Plus aria-hidden="true" size={16} /></span>
        <span className="desktop-web-tool-copy"><strong>New item</strong><small>Event or task</small></span>
        <kbd>N</kbd>
      </button>
      <button type="button" className="desktop-web-tool" onClick={openCommand}>
        <span className="desktop-web-tool-icon"><Command aria-hidden="true" size={16} /></span>
        <span className="desktop-web-tool-copy"><strong>Command</strong><small>Tell it what changed</small></span>
        <kbd>{commandShortcut}</kbd>
      </button>
      {profileActive && (
        <button type="button" className="desktop-web-tool" onClick={openNotes}>
          <span className="desktop-web-tool-icon"><NotebookPen aria-hidden="true" size={16} /></span>
          <span className="desktop-web-tool-copy"><strong>Notes</strong><small>Record & transcribe</small></span>
          <kbd>V</kbd>
        </button>
      )}
      <button type="button" className="desktop-web-tool" onClick={openGym}>
        <span className="desktop-web-tool-icon"><Dumbbell aria-hidden="true" size={16} /></span>
        <span className="desktop-web-tool-copy"><strong>Gym</strong><small>Open training mode</small></span>
        <kbd>G</kbd>
      </button>
      <span className="desktop-web-shortcut-note"><kbd>1</kbd>–<kbd>5</kbd> switch tabs</span>
    </section>,
    sidebar,
  );
}
