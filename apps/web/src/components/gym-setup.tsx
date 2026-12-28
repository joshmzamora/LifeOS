import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, X } from "lucide-react";
import { currentGymSplit, gymRotation, selectGymSplit, type GymExerciseDefinition, type GymSplit, type GymState, type GymUnit } from "@/lib/gym/gym-model";
import { nextGymRoutineId } from "@/lib/gym/gym-intelligence";
import { buildPlan, savedPlan, starterPlan, type GymPlan } from "@/lib/gym/gym-plan";
import { MuscleMap } from "./gym-illustrations";

const plans = [
  ["ppl", "3 days", "Push, pull, legs", "Chest and arms, then back and biceps, then legs and abs."],
  ["upper-lower", "4 days", "Upper / lower", "Alternate upper and lower body with two workouts for each."],
  ["all", "Flexible", "My saved routines", "Rotate through all your saved workouts in order."],
] as const;

type Props = {
  state: GymState;
  library: GymExerciseDefinition[];
  save(split: GymSplit, unit: GymUnit, personal?: GymPlan): boolean;
  close(): void;
};

export function GymSetup({ state, library, save, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [split, setSplit] = useState(currentGymSplit(state));
  const [personal, setPersonal] = useState(savedPlan(state) ?? starterPlan);
  const custom = split === "personal";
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

  const preview = custom ? buildPlan(state, personal) : selectGymSplit(state, split);
  const rotation = gymRotation(preview);
  const nextId = nextGymRoutineId(preview);
  const next = rotation.find(day => day.id === nextId) ?? rotation[0];
  const lifts = next?.exerciseIds.map(id => library.find(item => item.id === id)) ?? [];
  const muscles = [...new Set(lifts.flatMap(item => item?.muscle ?? []))];

  function choices<K extends keyof GymPlan>(key: K, label: string, values: [GymPlan[K], string][]) {
    return <div className="plan-field"><strong>{label}</strong>
      <div role="group" aria-label={label} className="lifeos-segmented">
        {values.map(([value, text]) => <button type="button" key={value} aria-pressed={personal[key] === value}
          onClick={() => setPersonal({ ...personal, [key]: value })}>{text}</button>)}
      </div>
    </div>;
  }

  return <dialog className="gym-setup" ref={dialog} aria-labelledby="gym-setup-title" onCancel={close}>
    <header><small>{review ? "2 of 2 · Preview" : "1 of 2 · Your week"}</small>
      <button type="button" aria-label="Close setup" onClick={close}><X size={20} /></button>
    </header>
    <h2 id="gym-setup-title" ref={title} tabIndex={-1}>{review ? "Your next workout" : custom ? "Build your plan" : "Choose your plan"}</h2>
    {!review ? <>
      {custom ? <>
        {choices("days", "Days per week", [[2, "2 days"], [3, "3 days"], [4, "4 days"]])}
        {choices("goal", "Goal", [["strength", "Get stronger"], ["muscle", "Build muscle"]])}
        {choices("level", "Lifting experience", [["new", "New to lifting"], ["regular", "Lift regularly"]])}
        {choices("gear", "Equipment", [["gym", "Full gym"], ["dumbbells", "Dumbbells + bench"], ["machines", "Machines + cables"]])}
        <small>{personal.days === 4 ? "Upper / lower" : "Full body"} · {personal.level === "new" ? "4 exercises × 2 sets" : "5 exercises × 3 sets"} per workout</small>
      </> : <>
        <button type="button" className="gym-welcome" onClick={() => setSplit("personal")}>
          <span><strong>Build my plan</strong><small>Match workouts to your goal and equipment</small></span><ChevronRight size={18} />
        </button>
        <strong>Or pick a routine</strong>
      <div className="gym-choices" role="group" aria-label="Training plan">
        {plans.map(([id, days, label, detail]) => <button key={id} type="button" aria-pressed={split === id} onClick={() => setSplit(id)}>
          <strong>{days} · {label}</strong><small>{detail}</small>
          {split === id && <Check size={20} aria-hidden="true" />}
        </button>)}
      </div>
      </>}
      <div className="gym-units">Weights
        <div className="lifeos-segmented" role="group" aria-label="Weight unit">
          {(["lb", "kg"] as const).map(value => <button type="button" key={value} aria-pressed={value === unit} onClick={() => setUnit(value)}>{value}</button>)}
        </div>
      </div>
      <button type="button" className="lifeos-action button-primary" onClick={() => setReview(true)}>Preview plan <ChevronRight size={18} /></button>
      {custom && <button type="button" onClick={() => setSplit("all")}>Browse other plans</button>}
    </> : <>
      {next ? <>
        <div className="simple-card gym-preview"><div className="gym-overview">
          <div><small>{lifts.length} exercises · {unit}</small><h2>{next.name}</h2><p>{muscles.slice(0, 3).join(" · ")}</p></div>
          <MuscleMap muscles={muscles} />
        </div></div>
        {custom ? <div className="plan-days">
          {rotation.map(day => <details key={day.id} open={day.id === next.id}>
            <summary>{day.name} · {day.exerciseIds.length} exercises</summary>
            {day.exerciseIds.map(id => {
              const target = day.targets?.[id];
              return <p key={id}><span>{library.find(item => item.id === id)?.name ?? id}</span>
                {target && <b>{target.sets} × {target.minReps}–{target.maxReps}</b>}</p>;
            })}
          </details>)}
          <small>After you log a workout, tap a lift on the Gym screen to see your next target. Your previous sets guide the suggested reps and weight.</small>
        </div> : <p>{rotation.map(day => day.name).join(" → ")}</p>}
        <strong>How to log your first set</strong>
        <p>Enter your weight and reps, then tap ✓. Use the exercise menu to swap a busy station. Tap Finish to see your recap.</p>
      </> : <p>Open Routines to create your first workout after setup.</p>}
      <small>Saved routines and history stay with you.{unit !== state.unit && " Existing weights will be converted."}</small>
      {error && <p role="alert">Couldn’t save. Close setup and check your workout and device storage.</p>}
      <button type="button" className="lifeos-action button-primary" onClick={() => save(split, unit, custom ? personal : undefined) ? close() : setError(true)}>Save plan</button>
      <button type="button" onClick={() => setReview(false)}>Back</button>
    </>}
  </dialog>;
}
