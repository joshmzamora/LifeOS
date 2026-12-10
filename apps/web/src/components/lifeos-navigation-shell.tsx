"use client";

/**
 * Owns desktop sidebar/mobile dock; floating + is Calendar/Upcoming-only after navigation restore.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */

import { Plus } from "lucide-react";
import { useEffect } from "react";
import { AppearanceQuickToggle } from "@/components/appearance-quick-toggle";
import { Navigation, type AppView, type UtdSection } from "@/components/navigation";

interface LifeOSNavigationShellProps {
  activeView: AppView;
  navigationReady: boolean;
  onChange(view: AppView): void;
  onUtdShortcut?(section: UtdSection): void;
  onAdd(): void;
  onCalendarAdd(): void;
  loading: boolean;
  connection: string;
  basic?: boolean;
  profileInitial?: string | null;
}

export function LifeOSNavigationShell({
  activeView,
  navigationReady,
  onChange,
  onUtdShortcut,
  onAdd,
  onCalendarAdd,
  loading,
  connection,
  basic = false,
  profileInitial = null,
}: LifeOSNavigationShellProps) {
  const openContextualAdd = onAdd;

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (basic) return;
      if (event.key.toLowerCase() !== "n" || event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (!window.matchMedia("(min-width: 721px)").matches) return;
      const target = event.target;
      if (document.querySelector('dialog[open], [aria-modal="true"], .sheet-backdrop')) return;
      if (target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable], [role='textbox']")) return;
      event.preventDefault();
      openContextualAdd();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [basic, openContextualAdd]);

  return (
    <>
      <a className="lifeos-skip-link" href="#lifeos-main-content">Skip to content</a>
      <aside className="sidebar">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">L</span>
          <strong>LifeOS</strong>
        </div>
        <Navigation activeView={activeView} onChange={onChange} onUtdShortcut={onUtdShortcut} basic={basic} profileInitial={profileInitial} onOpenProfiles={() => window.dispatchEvent(new Event("lifeos:open-profiles"))} />
        {!basic && (
          <button className="sidebar-add" type="button" onClick={openContextualAdd}>
            <Plus aria-hidden="true" size={18} /> <span>{activeView === "todo" ? "Write in To Do" : "New item"}</span><kbd className="sidebar-shortcut" aria-hidden="true">N</kbd>
          </button>
        )}
        <AppearanceQuickToggle />
        <p className="local-note" data-connection={connection}>
          <span />
          {loading
            ? "Opening saved workspace…"
            : connection === "online"
              ? "Your workspace is up to date"
              : connection === "cached"
                ? "Offline · showing your saved plan"
                : "Workspace unavailable"}
        </p>
      </aside>

      <div className="mobile-nav-wrap">
        <Navigation activeView={activeView} onChange={onChange} onUtdShortcut={onUtdShortcut} basic={basic} profileInitial={profileInitial} onOpenProfiles={() => window.dispatchEvent(new Event("lifeos:open-profiles"))} />
      </div>
      {navigationReady && !basic && (activeView === "week" || activeView === "upcoming") && (
        <button className="mobile-quick-add" type="button" aria-label="Add calendar event" onClick={onCalendarAdd}>
          <Plus aria-hidden="true" size={20} />
        </button>
      )}
    </>
  );
}
