import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, X } from "lucide-react";
import { currentGymSplit, gymRotation, selectGymSplit, type GymExerciseDefinition, type GymSplit, type GymState, type GymUnit } from "@/lib/gym/gym-model";
import { nextGymRoutineId } from "@/lib/gym/gym-intelligence";
import { MuscleMap } from "./gym-illustrations";

const plans = [
  ["ppl", "3 days", "Push, pull, legs", "Chest and arms, then back and biceps, then legs and abs."],
  ["upper-lower", "4 days", "Upper / lower", "Alternate upper and lower body with two workouts for each."],
  ["all", "Flexible", "My saved routines", "Rotate through all your saved workouts in order."],
] as const;

type Props = {
  state: GymState;
  library: GymExerciseDefinition[];
  save(split: GymSplit, unit: GymUnit): boolean;
  close(): void;
};

export function GymSetup({ state, library, save, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [split, setSplit] = useState(currentGymSplit(state));
  const [unit, setUnit] = useState(state.unit);
  const [review, setReview] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    dialog.current?.scrollTo(0, 0);
    title.current?.focus();
  }, [review]);

  const preview = selectGymSplit(state, split);
  const rotation = gymRotation(preview);
  const next = rotation.find(day => day.id === nextGymRoutineId(preview)) ?? rotation[0];
  const lifts = next?.exerciseIds.map(id => library.find(item => item.id === id)) ?? [];
  const muscles = [...new Set(lifts.flatMap(item => item?.muscle ?? []))];

  return <dialog className="gym-setup" ref={dialog} aria-labelledby="gym-setup-title" onCancel={close}>
    <header><small>{review ? "2 of 2 · Preview" : "1 of 2 · Your week"}</small>
      <button type="button" aria-label="Close setup" onClick={close}><X size={20} /></button>
    </header>
    <h2 id="gym-setup-title" ref={title} tabIndex={-1}>{review ? "Your next workout" : "How often will you train?"}</h2>
    {!review ? <>
      <p>Pick a weekly rhythm. Miss a day? Your next workout waits for you.</p>
      <div className="gym-choices" role="group" aria-label="Training plan">
        {plans.map(([id, days, label, detail]) => <button key={id} type="button" aria-pressed={split === id} onClick={() => setSplit(id)}>
          <strong>{days} · {label}</strong><small>{detail}</small>
          {split === id && <Check size={20} aria-hidden="true" />}
        </button>)}
      </div>
      <div className="gym-units">Weights
        <div className="lifeos-segmented" role="group" aria-label="Weight unit">
          {(["lb", "kg"] as const).map(value => <button type="button" key={value} aria-pressed={value === unit} onClick={() => setUnit(value)}>{value}</button>)}
        </div>
      </div>
      <button type="button" className="lifeos-action button-primary" onClick={() => setReview(true)}>Preview plan <ChevronRight size={18} /></button>
    </> : <>
      {next ? <>
        <div className="simple-card gym-preview"><div className="gym-overview">
          <div><small>{lifts.length} exercises · {unit}</small><h2>{next.name}</h2><p>{muscles.slice(0, 3).join(" · ")}</p></div>
          <MuscleMap muscles={muscles} />
        </div></div>
        <p>{rotation.map(day => day.name).join(" → ")}</p>
        <strong>How to log your first set</strong>
        <p>Enter your weight and reps, then tap ✓. Use the exercise menu to swap a busy station. Tap Finish to see your recap.</p>
      </> : <p>Open Routines to create your first workout after setup.</p>}
      <small>Saved routines and history stay with you.{unit !== state.unit && " Existing weights will be converted."}</small>
      {error && <p role="alert">Couldn’t save. Close setup and check your workout and device storage.</p>}
      <button type="button" className="lifeos-action button-primary" onClick={() => save(split, unit) ? close() : setError(true)}>Save plan</button>
      <button type="button" onClick={() => setReview(false)}>Back</button>
    </>}
  </dialog>;
}
