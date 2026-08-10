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
        <p className="eyebrow">Start with what is real</p>
        <h2 id="onboarding-title">Give LifeOS something to hold</h2>
        <p>
          Tell LifeOS about a deadline, commitment, or routine above. It will ask for any missing
          detail and show you a proposal before anything changes.
        </p>
      </div>

      <div>
        <p className="onboarding-form-label">Or add one directly</p>
        <div className="onboarding-options">
          <button className="import-option import-option-primary" type="button" onClick={onAddTask}>
            <CheckSquare2 aria-hidden="true" size={20} />
            <span>
              <strong>Add a task</strong>
              <small>Work that needs time</small>
            </span>
          </button>
          <button className="import-option" type="button" onClick={onAddEvent}>
            <CalendarPlus aria-hidden="true" size={20} />
            <span>
              <strong>Add an event</strong>
              <small>Something with a set time</small>
            </span>
          </button>
          <button className="import-option" type="button" onClick={onAddRoutine}>
            <Repeat2 aria-hidden="true" size={20} />
            <span>
              <strong>Add a routine</strong>
              <small>A repeating part of your week</small>
            </span>
          </button>
        </div>
        <div className="onboarding-steps" aria-label="How LifeOS gets started">
          <span><strong>1</strong><small>Capture what is true</small></span>
          <span><strong>2</strong><small>Review the change</small></span>
          <span><strong>3</strong><small>Let LifeOS place the work</small></span>
        </div>
      </div>
    </section>
  );
}
