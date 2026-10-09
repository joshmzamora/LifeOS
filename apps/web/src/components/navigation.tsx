"use client";

import { ListChecks, CalendarDays, LayoutGrid, School, UsersRound } from "lucide-react";
import { useOptionalSections } from "@/lib/preferences/use-optional-sections";
import { navigationSimpleStyles as styles } from "@/components/lifeos-style-classes";

export type AppView =
  | "week"
  | "upcoming"
  | "todo"
  | "roommates"
  | "utd"
  | "more"
  | "settings";

export const LIFEOS_CORE_NAVIGATE_EVENT = "lifeos:navigate-core";
export const LIFEOS_CORE_VIEW_CHANGED_EVENT = "lifeos:core-view-changed";

const ITEMS: Array<{ id: AppView; label: string; icon: typeof CalendarDays }> = [
  { id: "week", label: "Calendar", icon: CalendarDays },
  { id: "todo", label: "To Do", icon: ListChecks },
  { id: "roommates", label: "Roommates", icon: UsersRound },
  { id: "utd", label: "UTD", icon: School },
  { id: "more", label: "More", icon: LayoutGrid },
];

const SECONDARY_VIEWS: AppView[] = ["settings"];
interface NavigationProps { activeView: AppView; onChange(view: AppView): void; }
export function Navigation({ activeView, onChange }: NavigationProps) {
  const { sections } = useOptionalSections();
  const items = ITEMS.filter(item => item.id !== "roommates" || sections.roommates);
  return (
    <nav className={`${styles.nav} primary-nav`} aria-label="Primary navigation" data-active-view={activeView} data-destination-count={items.length}>
      {items.map((item, index) => {
        const Icon = item.icon;
        const active = item.id === activeView
          || (item.id === "week" && activeView === "upcoming")
          || (item.id === "more" && (SECONDARY_VIEWS.includes(activeView) || (activeView === "roommates" && !sections.roommates)));
        return (
          <button
            key={item.id}
            type="button"
            className={`${styles.item} nav-item`}
            data-index={index}
            data-view={item.id}
            data-active={active}
            aria-current={active ? "page" : undefined}
            onClick={() => onChange(item.id)}
          >
            <span className={styles.selection} aria-hidden="true" />
            <span className={styles.glyph} aria-hidden="true">
              <Icon size={19} strokeWidth={active ? 2.25 : 1.9} />
            </span>
            <span className={styles.label}>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
