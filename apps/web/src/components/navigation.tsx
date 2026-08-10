import { CalendarDays, Inbox, ListTodo, Settings } from "lucide-react";

export type AppView = "today" | "week" | "inbox" | "settings";

const items: Array<{ id: AppView; label: string; icon: typeof ListTodo }> = [
  { id: "today", label: "Today", icon: ListTodo },
  { id: "week", label: "Week", icon: CalendarDays },
  { id: "inbox", label: "Inbox", icon: Inbox },
  { id: "settings", label: "Settings", icon: Settings },
];

interface NavigationProps {
  activeView: AppView;
  onChange(view: AppView): void;
}

export function Navigation({ activeView, onChange }: NavigationProps) {
  return (
    <nav className="primary-nav" data-active-view={activeView} aria-label="Primary navigation">
      <span className="mobile-nav-indicator" aria-hidden="true" />
      {items.map((item) => {
        const Icon = item.icon;
        const active = activeView === item.id;
        return (
          <button
            className="nav-item"
            data-active={active}
            key={item.id}
            onClick={() => onChange(item.id)}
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
