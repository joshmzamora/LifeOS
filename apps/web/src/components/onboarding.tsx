import { Bot, CalendarPlus, FileText, ImageUp, Link2 } from "lucide-react";

interface OnboardingProps {
  onManualEntry(): void;
}

const futureOptions = [
  { label: "Upload screenshot", icon: ImageUp },
  { label: "Upload PDF", icon: FileText },
  { label: "Import ICS", icon: Link2 },
  { label: "Tell an AI", icon: Bot },
];

export function Onboarding({ onManualEntry }: OnboardingProps) {
  return (
    <section className="onboarding" aria-labelledby="onboarding-title">
      <div className="onboarding-copy">
        <p className="eyebrow">Your schedule starts here</p>
        <h2 id="onboarding-title">Build your week</h2>
        <p>Add the things that already have a place in your life. Your schedule lives in your LifeOS Worker.</p>
      </div>

      <div className="onboarding-options">
        <button className="import-option import-option-primary" type="button" onClick={onManualEntry}>
          <CalendarPlus aria-hidden="true" size={20} />
          <span>
            <strong>Enter manually</strong>
            <small>Add a class, appointment, or task</small>
          </span>
        </button>
        {futureOptions.map(({ label, icon: Icon }) => (
          <button className="import-option" type="button" key={label} disabled>
            <Icon aria-hidden="true" size={19} />
            <span>
              <strong>{label}</strong>
              <small>Planned</small>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
