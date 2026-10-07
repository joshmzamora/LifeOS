"use client";

import { Plus } from "lucide-react";
import { AppearanceQuickToggle } from "@/components/appearance-quick-toggle";
import { Navigation, type AppView } from "@/components/navigation";

interface LifeOSNavigationShellProps {
  activeView: AppView;
  onChange(view: AppView): void;
  onAdd(): void;
  loading: boolean;
  connection: string;
}

export function LifeOSNavigationShell({
  activeView,
  onChange,
  onAdd,
  loading,
  connection,
}: LifeOSNavigationShellProps) {
  return (
    <>
      <aside className="sidebar">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">L</span>
          <strong>LifeOS</strong>
        </div>
        <Navigation activeView={activeView} onChange={onChange} />
        <button className="sidebar-add" type="button" onClick={onAdd}>
          <Plus aria-hidden="true" size={18} /> New item
        </button>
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
        <Navigation activeView={activeView} onChange={onChange} />
      </div>
    </>
  );
}
