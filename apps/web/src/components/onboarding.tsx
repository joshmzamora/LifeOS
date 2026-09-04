import { CalendarPlus, CheckSquare2, Repeat2 } from "lucide-react";

interface OnboardingProps {
  onAddEvent(): void;
  onAddTask(): void;
  onAddRoutine(): void;
}

export function Onboarding({ onAddEvent, onAddTask, onAddRoutine }: OnboardingProps) {
  return (
    <section className="onboarding" aria-labelledby="onboarding-title">
      <div className="onboarding-copy">
        <h2 id="onboarding-title">No plans yet</h2>
        <p>Add the first thing you need to remember or make time for.</p>
      </div>

      <div className="onboarding-actions">
        <div className="onboarding-options">
          <button className="import-option import-option-primary" type="button" onClick={onAddTask}>
            <CheckSquare2 aria-hidden="true" size={18} />
            <strong>Add task</strong>
          </button>
          <button className="import-option" type="button" onClick={onAddEvent}>
            <CalendarPlus aria-hidden="true" size={18} />
            <strong>Add event</strong>
          </button>
          <button className="import-option" type="button" onClick={onAddRoutine}>
            <Repeat2 aria-hidden="true" size={18} />
            <strong>Add routine</strong>
          </button>
        </div>
      </div>
    </section>
  );
}
