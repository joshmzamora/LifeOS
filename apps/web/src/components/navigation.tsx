"use client";

import { CalendarDays, Inbox, ListTodo, Settings } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";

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

interface TabTransition {
  key: number;
  from: number;
  to: number;
}

type LensStyle = CSSProperties & {
  "--lens-from-x": string;
  "--lens-to-x": string;
  "--lens-stretch": string;
};

export function Navigation({ activeView, onChange }: NavigationProps) {
  const [transition, setTransition] = useState<TabTransition | null>(null);
  const clearTransitionTimer = useRef<number | null>(null);
  const transitionKey = useRef(0);

  useEffect(() => () => {
    if (clearTransitionTimer.current !== null) {
      window.clearTimeout(clearTransitionTimer.current);
    }
  }, []);

  function selectView(nextView: AppView) {
    if (nextView === activeView) return;

    const from = Math.max(0, items.findIndex((item) => item.id === activeView));
    const to = Math.max(0, items.findIndex((item) => item.id === nextView));

    if (clearTransitionTimer.current !== null) {
      window.clearTimeout(clearTransitionTimer.current);
    }

    transitionKey.current += 1;
    setTransition({ key: transitionKey.current, from, to });
    clearTransitionTimer.current = window.setTimeout(() => {
      setTransition(null);
      clearTransitionTimer.current = null;
    }, 540);

    onChange(nextView);
  }

  const lensStyle: LensStyle | undefined = transition
    ? {
        "--lens-from-x": `${transition.from * 100}%`,
        "--lens-to-x": `${transition.to * 100}%`,
        "--lens-stretch": String(1.08 + Math.abs(transition.to - transition.from) * 0.12),
      }
    : undefined;

  return (
    <nav
      className="primary-nav"
      data-active-view={activeView}
      data-transitioning={transition ? "true" : "false"}
      aria-label="Primary navigation"
    >
      {transition && (
        <span
          className="mobile-nav-transition-lens"
          key={transition.key}
          style={lensStyle}
          aria-hidden="true"
        />
      )}
      {items.map((item, index) => {
        const Icon = item.icon;
        const active = activeView === item.id;
        return (
          <button
            className="nav-item"
            data-active={active}
            data-index={index}
            key={item.id}
            onClick={() => selectView(item.id)}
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
