import type { GymSplit } from "@/lib/gym/gym-model";

const plans = [
  ["upper-lower", "Upper / Lower", "Upper / Lower · 4 workouts"],
  ["ppl", "PPL", "Push, Pull, Legs/Abs · 3 workouts"],
  ["all", "All", "All saved routines"],
] as const;

export function GymSplitPicker({ value, onChange }: { value: GymSplit; onChange(split: GymSplit): void }) {
  return (
    <div className="gym-split">
      <div className="lifeos-segmented" role="group" aria-label="Workout split">
        {plans.map(([id, label, description]) => (
          <button key={id} type="button" title={description} aria-pressed={value === id} onClick={() => onChange(id)}>
            {label}
          </button>
        ))}
      </div>
      <small aria-live="polite">{plans.find(([id]) => id === value)?.[2]}</small>
    </div>
  );
}
