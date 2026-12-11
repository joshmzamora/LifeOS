"use client";

/** Desktop sidebar and phone dock, both rendering the same Navigation. */
import { AppearanceQuickToggle } from "@/components/appearance-quick-toggle";
import { Navigation, type AppView, type UtdSection } from "@/components/navigation";

interface LifeOSNavigationShellProps {
  activeView: AppView;
  onChange(view: AppView): void;
  onUtdShortcut(section: UtdSection): void;
  loading: boolean;
  connection: string;
  profileName: string;
}

export function LifeOSNavigationShell({ activeView, onChange, onUtdShortcut, loading, connection, profileName }: LifeOSNavigationShellProps) {
  const navigation = <Navigation activeView={activeView} onChange={onChange} onUtdShortcut={onUtdShortcut} profileName={profileName} />;
  return (
    <>
      <a className="lifeos-skip-link" href="#lifeos-main-content">Skip to content</a>
      <aside className="sidebar">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">L</span>
          <strong>LifeOS</strong>
        </div>
        {navigation}
        <AppearanceQuickToggle />
        <p className="local-note" data-connection={connection}>
          <span />
          {loading ? "Opening saved workspace…"
            : connection === "online" ? "Your workspace is up to date"
              : connection === "cached" ? "Offline · showing your saved plan"
                : "Workspace unavailable"}
        </p>
      </aside>
      <div className="mobile-nav-wrap">{navigation}</div>
    </>
  );
}
