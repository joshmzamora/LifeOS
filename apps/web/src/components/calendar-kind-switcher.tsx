"use client";

import type { AppView } from "./navigation";
import { calendarKindSwitcherStyles as styles } from "@/components/lifeos-style-classes";
import { preloadPersonalCalendarView } from "@/lib/navigation/view-preload";

interface CalendarKindSwitcherProps {
  activeView: "week" | "upcoming";
  onChangeView(view: AppView): void;
}

// A single switch mounted above both retained views, without a DOM portal.
export function CalendarKindSwitcher({ activeView, onChangeView }: CalendarKindSwitcherProps) {
  return (
    <div className="lifeos-calendar-navigation" aria-label="Calendar navigation">
      <span className="lifeos-calendar-navigation-title">Calendar</span>
      <nav className={styles.switcher} aria-label="Calendar sections">
        <button type="button" aria-current={activeView === "week" ? "page" : undefined} onPointerEnter={preloadPersonalCalendarView} onFocus={preloadPersonalCalendarView} onTouchStart={preloadPersonalCalendarView} onClick={() => onChangeView("week")}>My calendar</button>
        <button type="button" aria-current={activeView === "upcoming" ? "page" : undefined} onClick={() => onChangeView("upcoming")}>Upcoming</button>
      </nav>
    </div>
  );
}
