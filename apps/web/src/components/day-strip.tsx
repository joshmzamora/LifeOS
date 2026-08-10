"use client";

import { useEffect, useRef, useState } from "react";
import { addDays, isSameLocalDay, startOfLocalDay } from "@/lib/dates/calendar";
import styles from "./day-strip.module.css";

interface DayStripProps {
  selectedDate: Date;
  onSelect(date: Date): void;
}

interface SwipeState {
  pointerId: number;
  startX: number;
  startY: number;
}

function dayDistance(a: Date, b: Date): number {
  return Math.round((startOfLocalDay(a).getTime() - startOfLocalDay(b).getTime()) / 86_400_000);
}

export function DayStrip({ selectedDate, onSelect }: DayStripProps) {
  const today = new Date();
  const [anchorDate, setAnchorDate] = useState(() => today);
  const swipe = useRef<SwipeState | null>(null);
  const suppressClick = useRef(false);
  const days = Array.from({ length: 7 }, (_, index) => addDays(anchorDate, index - 2));

  useEffect(() => {
    const distance = dayDistance(selectedDate, anchorDate);
    if (distance < -2 || distance > 4) setAnchorDate(selectedDate);
  }, [selectedDate, anchorDate]);

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (document.documentElement.dataset.lifeosStandalone !== "true") return;
    if (event.pointerType === "mouse") return;
    swipe.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
    };
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDivElement>) {
    const current = swipe.current;
    swipe.current = null;
    if (!current || current.pointerId !== event.pointerId) return;

    const deltaX = event.clientX - current.startX;
    const deltaY = event.clientY - current.startY;
    if (Math.abs(deltaX) < 44 || Math.abs(deltaX) < Math.abs(deltaY) * 1.2) return;

    suppressClick.current = true;
    window.setTimeout(() => { suppressClick.current = false; }, 0);
    onSelect(addDays(selectedDate, deltaX < 0 ? 1 : -1));
  }

  function selectDay(day: Date) {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    onSelect(day);
  }

  return (
    <div
      className={`day-strip ${styles.strip}`}
      aria-label="Choose a day"
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => { swipe.current = null; }}
    >
      {days.map((day) => {
        const selected = isSameLocalDay(day, selectedDate);
        const isToday = isSameLocalDay(day, today);
        return (
          <button
            type="button"
            key={day.toISOString()}
            className={`day-chip ${styles.chip}`}
            data-selected={selected}
            onClick={() => selectDay(day)}
            aria-pressed={selected}
            aria-current={isToday ? "date" : undefined}
            aria-label={day.toLocaleDateString("en", {
              weekday: "long",
              month: "long",
              day: "numeric",
            })}
          >
            <span>{day.toLocaleDateString("en", { weekday: "short" }).slice(0, 2)}</span>
            <strong>{day.getDate()}</strong>
            {isToday && <i aria-label="Today" />}
          </button>
        );
      })}
    </div>
  );
}
