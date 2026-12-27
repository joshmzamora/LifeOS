import type { GymUnit, GymWorkoutLog } from "@/lib/gym/gym-model";

// Original paired front and back views. Mirror each side so the muscle
// labels in a routine are the only source of the highlighted regions.
export function MuscleMap({ muscles }: { muscles: string[] }) {
  const names = new Set(muscles.map(name => name.toLowerCase()));
  const lit = (name: string) => names.has(name.toLowerCase()) ? "" : undefined;
  if (!muscles.length || muscles.every(name => name === "Cardio")) {
    return <svg className="gym-map" viewBox="0 0 144 160" aria-hidden="true">
      <circle cx="72" cy="80" r="55" stroke="currentColor" strokeWidth="2" opacity=".2" fill="none" />
      <path d="M6 81H41L53 60L70 111L88 45L100 81H138" stroke="var(--pop)" fill="none" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>;
  }
  return <svg className="gym-map" viewBox="0 0 146 166" role="img" aria-label={`Target muscles: ${muscles.join(", ")}`}>
    {[false, true].map(back => <g key={String(back)} transform={`translate(${back ? 110 : 36} 1)`}>
      <path d="M-8 10Q-9 1 0 1T8 10L7 16L5 20V24L13 28L0 39L-13 28L-5 24V20L-7 16Z" />
      {[-1, 1].map(side => <g key={side} transform={`scale(${side} 1)`}>
        <path d="M0 26L14 27Q22 27 23 41L26 54Q30 60 31 70L33 77L35 85L33 90L29 85L28 80L27 84L26 80L27 76L19 57L15 48L12 66L15 83L13 106L12 115Q16 125 12 137L10 151L14 160Q13 164 6 162L5 151L3 134L4 114L1 95L0 87Z" />
        <path data-hit={lit("Shoulders")} d="M12 27Q23 25 23 43Q18 41 14 37Z" />
        <path data-hit={lit(back ? "Triceps" : "Biceps")} d="M16 40Q23 42 24 48L25 56Q17 55 16 40Z" />
        <path d="M20 56L26 57Q30 63 31 75L28 76Z" />
        {back ? <>
          <path data-hit={lit("Traps")} d="M0 22L14 28L1 44Z" />
          <path data-hit={lit("Back")} d="M2 44L14 30L16 46Q14 58 4 65L1 58Z" />
          <path data-hit={lit("Glutes")} d="M1 73Q8 68 13 72L15 84Q7 91 1 85Z" />
          <path data-hit={lit("Hamstrings")} d="M2 88Q10 91 15 86L12 110L9 114L5 110Z" />
          <path data-hit={lit("Calves")} d="M5 118L11 117Q17 132 8 142Q2 131 5 118Z" />
        </> : <>
          <path data-hit={lit("Chest")} d="M1 31Q14 26 16 41Q11 48 1 44Z" />
          <path data-hit={lit("Core")} d="M1 47L8 47L7 68L1 76ZM9 48L14 46L12 66L8 70Z" />
          <path data-hit={lit("Quads")} d="M2 80L13 71Q18 91 11 110L8 104L5 110Z" />
          <path data-hit={lit("Calves")} d="M5 118L11 118L9 143Z" />
        </>}
      </g>)}
    </g>)}
  </svg>;
}

// Small exercise sketches in the list, with the equipment in a lighter stroke.
export function LiftIcon({ id, muscle }: { id: string; muscle?: string }) {
  let pose = "M15 10L15 20L10 29M15 20L21 29M15 12L21 18L25 12";
  let gear = "M22 9L28 15M20 11L24 7M26 17L30 13";
  let head = [15, 6];
  if (id === "push-up" || id === "plank") {
    head = [26, 13]; pose = "M22 15L4 23L3 26" + (id === "push-up" ? "M21 16L23 26H27" : "M21 16V26H29"); gear = "M2 28H30";
  } else if (id === "incline-db-press") {
    head = [7, 12]; pose = "M10 15L17 22L24 20L27 28M11 16L16 7"; gear = "M3 13L15 25H21M8 20V29M12 6H21M12 4V8M21 4V8";
  } else if (id === "machine-chest-press") {
    head = [9, 6]; pose = "M9 10V19H21L24 28M9 12H23"; gear = "M5 6V23H19M11 23V30M24 7V17M27 3V29";
  } else if (id === "cable-fly" || id === "db-reverse-fly") {
    head = [16, 6]; pose = "M16 10V21L11 29M16 21L21 29M5 14L16 11L27 14"; gear = id === "cable-fly" ? "M2 27V6L5 14M30 27V6L27 14" : "M5 11V17M27 11V17";
  } else if (id === "glute-bridge") {
    head = [5, 24]; pose = "M9 24L22 13L27 25H30M9 24H17"; gear = "M2 28H30";
  } else if (id === "leg-press") {
    head = [5, 16]; pose = "M8 19L14 24L18 13L25 10M9 20L15 18"; gear = "M2 18L13 29H20M22 4L30 14M16 28L30 17";
  } else if (id === "reverse-lunge" || id === "walking-lunge" || id === "bulgarian-split-squat") {
    head = [17, 5]; pose = "M17 10L16 18L25 19L26 29M16 18L11 26L3 23M17 11L15 20"; gear = id === "reverse-lunge" ? "M2 30H30" : "M11 21H19M11 19V23M19 19V23";
  } else if (id === "barbell-hip-thrust" || id === "hip-thrust") {
    head = [5, 15]; pose = "M9 17H23L27 28M10 18L16 20"; gear = "M2 20H10V29M5 21V29M13 13H22M15 10V16M20 10V16";
  } else if (id === "hip-abduction") {
    head = [16, 5]; pose = "M16 10V18L7 20L5 28M16 18L25 20L27 28M10 15L16 11L22 15"; gear = "M10 22H22M16 22V30M3 17V22M29 17V22";
  } else if (id === "leg-extension" || id === "seated-leg-curl" || id === "leg-curl") {
    head = [8, 6]; pose = "M8 11L9 19H19" + (id === "leg-extension" ? "L29 15" : "L17 29") + "M9 12L14 17"; gear = "M4 10V22H16M9 22V30";
  } else if (id === "lying-leg-curl") {
    head = [5, 17]; pose = "M10 18H22L26 9M10 18L6 25"; gear = "M8 22H28M12 22V29M24 22V29M23 7H30";
  } else if (id === "seated-cable-row") {
    head = [6, 7]; pose = "M7 12L9 22L18 19L24 25M7 13L13 17L19 15"; gear = "M3 25H13M7 25V29M20 15H29V5M28 21L24 28";
  } else if (id === "stationary-bike") {
    head = [19, 5]; pose = "M16 9L9 16L18 19L15 26M16 10L24 15"; gear = "M4 17H11M8 17L14 26L23 17M27 12L21 24M5 29H28";
  } else if (id.includes("overhead")) {
    head = [17, 10]; pose = "M16 14V22L10 29M16 22L22 29M15 15L11 4L6 11"; gear = "M3 10L9 13M2 12L4 8M8 15L10 11";
  } else if (id.includes("pullup") || id === "pull-ups" || id.startsWith("hanging-")) {
    head = [16, 9]; pose = "M16 13V21M16 13L7 4M16 13L25 4" + (id.startsWith("hanging-") ? "M16 21L25 19L29 22" : "M16 21L13 29M16 21L19 29"); gear = "M3 3H29";
  } else if (muscle === "Chest" && !id.includes("pec")) {
    head = [6, 18]; pose = "M10 18H21L26 21L27 28M12 18L16 8"; gear = "M3 22H21M6 22V28M19 22V28M8 7H24M10 4V10M22 4V10";
  } else if (muscle === "Quads" || muscle === "Glutes") {
    head = [19, 7]; pose = "M17 11L10 20L22 19L24 28H28M16 12L21 15L23 10"; gear = id === "bodyweight-squat" ? "M3 30H29" : "M6 10H28M9 7V13M26 7V13";
  } else if (muscle === "Hamstrings" || id.includes("row")) {
    head = [24, 10]; pose = "M20 12L9 16L13 22L9 29M18 13L21 23"; gear = "M14 24H29M16 21V27M27 21V27";
  } else if (id.includes("lateral") || id.includes("pec-deck")) {
    head = [16, 7]; pose = "M16 11V20L11 29M16 20L21 29M4 11L16 13L28 11"; gear = "M4 8V14M28 8V14";
  } else if (muscle === "Calves") {
    head = [16, 5]; pose = "M16 10V20L18 26L21 28M16 12L23 16L26 12"; gear = "M8 29H25M26 6V27";
  } else if (muscle === "Cardio") {
    head = [21, 5]; pose = "M18 9L13 18L21 21L25 29M13 18L9 24L3 22M9 14L13 10L20 15L27 12"; gear = "M3 29H13";
  } else if (muscle === "Shoulders" || muscle === "Traps" || muscle === "Chest") {
    head = [16, 8]; pose = "M16 12V21L11 29M16 21L21 29M16 13L6 14V6M16 13L26 14V6"; gear = "M2 5H10M22 5H30";
  } else if (muscle === "Back" || id.includes("hanging")) {
    head = [16, 10]; pose = "M16 14V22L23 23L25 29M16 14L8 12L6 5M16 14L24 12L26 5"; gear = "M3 4H29M10 25H18M13 25V30";
  } else if (muscle === "Core") {
    head = [8, 12]; pose = "M10 16L15 24L23 15L28 24M11 17L19 14"; gear = "M4 27H29";
  } else if (muscle === "Triceps") {
    pose = "M15 10V20L11 29M15 20L21 29M15 11L20 15L24 21"; gear = "M26 3L24 21M21 22H28M21 3H29";
  }
  return <svg viewBox="0 0 32 32" className="lift-icon" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path d={gear} strokeWidth="2" opacity=".6" /><circle cx={head[0]} cy={head[1]} r="3" fill="currentColor" stroke="none" /><path d={pose} strokeWidth="3.2" />
  </svg>;
}

// Only mounted while the preview or history sheet is open.
export function LiftTrend({ history, id, unit }: { history: GymWorkoutLog[]; id: string; unit: GymUnit }) {
  const recent: number[] = [];
  for (const log of history) {
    let best = 0;
    for (const exercise of log.exercises) {
      if (exercise.exerciseId !== id) continue;
      for (const set of exercise.sets) {
        if (set.completed && set.type !== "warmup" && set.weight) best = Math.max(best, set.weight);
      }
    }
    if (best) recent.unshift(best);
    if (recent.length === 6) break;
  }
  if (recent.length < 2) return null;
  const high = Math.max(...recent);
  return <div className="lift-trend">
    <small>Top weight · last {recent.length} sessions ({unit})</small>
    <div>{recent.map((value, i) => <span key={i}><b style={{ height: Math.max(3, 32 * value / high) }} />{value}</span>)}</div>
  </div>;
}
