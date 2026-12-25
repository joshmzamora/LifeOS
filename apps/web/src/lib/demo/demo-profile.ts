/** What the visitor's own Pod already holds: past workouts, a few tasks and two classes. */
import type { Task } from "@lifeos/core";
import type { AcademicWorkspace } from "@/lib/academics/academic-workspace";
import { createGymSet, defaultGymStateForProfile, EXERCISE_LIBRARY, type GymState, type GymWorkoutLog } from "@/lib/gym/gym-model";
import { personalTodoList, todoPlacedNotes, type TodoList } from "@/lib/todos/simple-todo-model";

const DAY = 86_400_000;

/** Weight and reps of the last time, so the first set already has a number in it. */
const LIFTS: Record<string, [weight: number, reps: number]> = {
  "smith-bench": [95, 12], "lat-pulldown": [100, 12], "seated-cable-row": [90, 10], "machine-shoulder-press": [60, 9], "lateral-raise": [15, 12], "triceps-pressdown": [40, 12], "db-curl": [20, 10],
  "smith-squat": [135, 10], "db-rdl": [50, 10], "leg-press": [230, 12], "seated-leg-curl": [80, 11], "calf-raise": [110, 12], "cable-crunch": [60, 12],
  "incline-db-press": [40, 10], "assisted-pullup": [50, 8], "chest-supported-row": [70, 12], "pec-deck": [85, 12], "hammer-curl": [25, 10], "overhead-triceps": [35, 12],
  "smith-rdl": [115, 10], "bulgarian-split-squat": [25, 10], "leg-extension": [90, 12], "lying-leg-curl": [70, 10], "hip-abduction": [100, 12], "hanging-knee-raise": [0, 12],
};

export function demoGym(now: Date): GymState {
  const state = defaultGymStateForProfile(null);
  const history: GymWorkoutLog[] = [];
  // Newest first, two days apart. Upper A was longest ago, so it is up next.
  for (let index = 0; index < 8; index++) {
    const routine = state.routines[3 - index % 4];
    const start = new Date(now.getTime() - (index * 2 + 1) * DAY);
    start.setHours(17, 10 + index * 3, 0, 0);
    const lighter = Math.floor(index / 4) * 5;
    history.push({
      id: `demo-log-${index}`, routineId: routine.id, name: routine.name, notes: "", restSeconds: 90,
      startedAt: start.toISOString(), endedAt: new Date(start.getTime() + (48 + index % 3 * 6) * 60_000).toISOString(),
      exercises: routine.exerciseIds.map((exerciseId, at) => {
        const [weight, reps] = LIFTS[exerciseId] ?? [30, 10];
        return {
          id: `demo-log-${index}-${at}`, exerciseId, name: EXERCISE_LIBRARY.find(({ id }) => id === exerciseId)!.name, notes: "",
          sets: Array.from({ length: 3 }, () => ({ ...createGymSet(), weight: weight ? Math.max(5, weight - lighter) : null, reps, completed: true })),
        };
      }),
    });
  }
  return { ...state, history };
}

const COURSES = [["demo-writing", "RHET 1302", "Rhetoric"], ["demo-calculus", "MATH 2414", "Integral Calculus"]] as const;

export function demoClasses(): AcademicWorkspace {
  return {
    version: 2, sections: [], work: [], syllabus: [], grades: [],
    courses: COURSES.map(([id, code, title], index) => ({
      id, code, title, institution: "UT Dallas", term: "This term",
      meetings: [{ id: `${id}-meeting`, daysOfWeek: index ? [1, 3] : [2, 4], startTime: index ? "10:00" : "13:00", endTime: index ? "11:15" : "14:15" }],
    })),
  };
}

export function demoTasks(now: Date): Task[] {
  const at = now.toISOString();
  const due = (days: number) => { const date = new Date(now.getTime() + days * DAY); date.setHours(23, 59, 0, 0); return date.toISOString(); };
  const list: Array<[title: string, list: TodoList, days?: number, completed?: boolean]> = [
    ["Return library book", "personal", 1], ["Call home", "personal"], ["Renew parking permit", "personal", 6, true],
    ["Paper towels", personalTodoList("Groceries")], ["Oat milk", personalTodoList("Groceries")],
    ["Essay draft", "academic:demo-writing", 3], ["Problem set 6", "academic:demo-calculus", 2],
  ];
  return list.map(([title, where, days, completed = false], index) => {
    const task: Task = { id: `demo-task-${index}`, createdAt: at, updatedAt: at, title, priority: "normal", schedulingType: "flexible", completed, ...(days ? { due: due(days) } : {}), ...(completed ? { completedAt: at } : {}) } as Task;
    return { ...task, notes: todoPlacedNotes(task, where, index) };
  });
}
