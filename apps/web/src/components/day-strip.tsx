import { addDays, isSameLocalDay } from "@/lib/dates/calendar";

interface DayStripProps {
  selectedDate: Date;
  onSelect(date: Date): void;
}

export function DayStrip({ selectedDate, onSelect }: DayStripProps) {
  const today = new Date();
  const days = Array.from({ length: 7 }, (_, index) => addDays(today, index - 2));

  return (
    <div className="day-strip" aria-label="Choose a day">
      {days.map((day) => {
        const selected = isSameLocalDay(day, selectedDate);
        const isToday = isSameLocalDay(day, today);
        return (
          <button
            type="button"
            key={day.toISOString()}
            className="day-chip"
            data-selected={selected}
            onClick={() => onSelect(day)}
            aria-pressed={selected}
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
