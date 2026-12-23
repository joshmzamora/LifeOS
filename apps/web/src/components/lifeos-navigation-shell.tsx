"use client";

/** Desktop sidebar and phone dock, both rendering the same Navigation. */
import { CometLinks } from "@/components/comet-links";
import { PodMark } from "@/components/pod-mark";
import { Search } from "lucide-react";
import type { MouseEvent } from "react";
import { AppearanceQuickToggle } from "@/components/appearance-quick-toggle";
import { Navigation, OPEN_COMMANDS_EVENT, type AppView, type UtdSection } from "@/components/navigation";
import type { TabKey } from "@/lib/preferences/preferences";

/** The URL hash names the UTD section, so move focus without following the link. */
function skipToContent(event: MouseEvent<HTMLAnchorElement>) {
  const content = document.getElementById("lifeos-main-content");
  if (!content) return;
  event.preventDefault();
  content.focus();
}

interface LifeOSNavigationShellProps {
  activeView: AppView;
  onChange(view: AppView): void;
  onUtdShortcut(section: UtdSection): void;
  loading: boolean;
  connection: string;
  profileName: string;
  tabs: TabKey[];
  onTabsChange(tabs: TabKey[]): void;
}

export function LifeOSNavigationShell({ activeView, onChange, onUtdShortcut, loading, connection, profileName, tabs, onTabsChange }: LifeOSNavigationShellProps) {
  const navigation = (sidebar: boolean) => <Navigation sidebar={sidebar} activeView={activeView} onChange={onChange} onUtdShortcut={onUtdShortcut} profileName={profileName} tabs={tabs} onTabsChange={onTabsChange} />;
  return (
    <>
      <a className="lifeos-skip-link" href="#lifeos-main-content" onClick={skipToContent}>Skip to content</a>
      <aside className="sidebar">
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true"><PodMark /></span>
          <strong>Pod</strong>
        </div>
        <button type="button" className="sidebar-search" aria-label="Go to or add" onClick={() => window.dispatchEvent(new Event(OPEN_COMMANDS_EVENT))}>
          <Search size={15} aria-hidden="true" /><span>Search</span><kbd aria-hidden="true">Ctrl K</kbd>
        </button>
        <CometLinks />
        {navigation(true)}
        <AppearanceQuickToggle />
        {/* Only when something is up. */}
        {(loading || connection !== "online") && <p className="local-note" data-connection={connection} role="status">
          <span />
          {loading ? "Opening…" : connection === "cached" ? "Offline" : "Can’t connect"}
        </p>}
      </aside>
      <div className="mobile-nav-wrap">{navigation(false)}</div>
    </>
  );
}
