"use client";

import { BarChart3, ClipboardList, Dumbbell, History } from "lucide-react";
import type {
  ExerciseRecord,
  GymExerciseDefinition,
  GymExerciseTarget,
  GymRoutine,
  GymState,
  GymSplit,
  GymUnit,
  GymWorkoutLog,
} from "@/lib/gym/gym-model";
import type { NativeGymPrefs } from "@/lib/gym/gym-native-preferences";
import { GymHistoryView } from "@/components/gym-history-view";
import { GymHomeView } from "@/components/gym-home-view";
import { GymProgressView } from "@/components/gym-progress-view";
import { GymRoutinesView, type GymRoutinePanel } from "@/components/gym-routines-view";

export type GymView = "workout" | "routines" | "history" | "progress";

export const GYM_TABS: Array<{ id: GymView; label: string; icon: typeof Dumbbell }> = [
  { id: "workout", label: "Workout", icon: Dumbbell },
  { id: "routines", label: "Routines", icon: ClipboardList },
  { id: "history", label: "History", icon: History },
  { id: "progress", label: "Progress", icon: BarChart3 },
];

interface GymDashboardViewsProps {
  view: GymView;
  state: GymState;
  onChooseSplit(split: GymSplit): void;
  prefs: NativeGymPrefs;
  library: GymExerciseDefinition[];
  records: ExerciseRecord[];
  recentSeven: GymWorkoutLog[];
  recentThirty: GymWorkoutLog[];
  editingRoutineId: string | null;
  routinePanel: GymRoutinePanel;
  onRoutinePanelChange(panel: GymRoutinePanel): void;
  onEditRoutine(id: string): void;
  onOpenJoelProgram(): void;
  onCopyWestProgram(routineId?: string): void;
  newRoutineName: string;
  importNotice: string | null;
  bodyweightInput: string;
  expandedHistoryId: string | null;
  locationStatus: string | null;
  locationSettingsEnabled: boolean;
  onStartQuickWorkout(): void;
  onStartRoutine(routine: GymRoutine): void;
  onResumeRecoveredWorkout(workoutId: string): void;
  saveFailed: boolean;
  onRepeatWorkout(workout: GymWorkoutLog): void;
  onEditingRoutineId(id: string | null): void;
  onNewRoutineName(value: string): void;
  onAddRoutine(): void;
  onUpdateRoutine(id: string, patch: Partial<GymRoutine>): void;
  onUpdateRoutineTarget(routineId: string, exerciseId: string, field: keyof GymExerciseTarget, value: number): void;
  onMoveRoutine(routineId: string, direction: -1 | 1): void;
  onMoveRoutineExercise(routineId: string, exerciseId: string, direction: -1 | 1): void;
  onCopyJoelProgram(routineId?: string): void;
  onRemoveRoutineExercise(routineId: string, exerciseId: string): void;
  onOpenRoutineExercisePicker(routineId: string): void;
  onDeleteRoutine(id: string): void;
  onExpandedHistoryId(id: string | null): void;
  onDeleteHistory(id: string): void;
  onUpdateHistory(workout: GymWorkoutLog): void;
  deletedWorkout: GymWorkoutLog | null;
  onRestoreDeleted(): void;
  onExportGymBackup(): void;
  onImportGymBackup(file: File): Promise<void>;
  finishedWorkoutId: string | null;
  onUndoFinish(): void;
  onSwitchUnit(unit: GymUnit): void;
  onBodyweightInput(value: string): void;
  onAddBodyweight(): void;
  onToggleKeepAwake(): void;
  onSetCurrentGymLocation(): void;
  onLocationRadius(radiusMeters: number): void;
}

export function GymDashboardViews(props: GymDashboardViewsProps) {
  if (props.view === "workout") {
    return (
      <GymHomeView
        state={props.state}
        onChooseSplit={props.onChooseSplit}
        recentSeven={props.recentSeven}
        onEditRoutine={props.onEditRoutine}
        onOpenJoelProgram={props.onOpenJoelProgram}
        onCopyWestProgram={props.onCopyWestProgram}
        onStartQuickWorkout={props.onStartQuickWorkout}
        onStartRoutine={props.onStartRoutine}
        onResumeRecoveredWorkout={props.onResumeRecoveredWorkout}
        onRepeatWorkout={props.onRepeatWorkout}
      />
    );
  }

  if (props.view === "routines") {
    return (
      <GymRoutinesView
        state={props.state}
        library={props.library}
        editingRoutineId={props.editingRoutineId}
        panel={props.routinePanel}
        onPanelChange={props.onRoutinePanelChange}
        newRoutineName={props.newRoutineName}
        importNotice={props.importNotice}
        saveFailed={props.saveFailed}
        onStartRoutine={props.onStartRoutine}
        onEditingRoutineId={props.onEditingRoutineId}
        onNewRoutineName={props.onNewRoutineName}
        onAddRoutine={props.onAddRoutine}
        onUpdateRoutine={props.onUpdateRoutine}
        onUpdateRoutineTarget={props.onUpdateRoutineTarget}
        onMoveRoutine={props.onMoveRoutine}
        onMoveRoutineExercise={props.onMoveRoutineExercise}
        onCopyJoelProgram={props.onCopyJoelProgram}
        onRemoveRoutineExercise={props.onRemoveRoutineExercise}
        onOpenRoutineExercisePicker={props.onOpenRoutineExercisePicker}
        onDeleteRoutine={props.onDeleteRoutine}
      />
    );
  }

  if (props.view === "history") {
    return (
      <GymHistoryView
        state={props.state}
        expandedHistoryId={props.expandedHistoryId}
        onExpandedHistoryId={props.onExpandedHistoryId}
        onRepeatWorkout={props.onRepeatWorkout}
        onDeleteHistory={props.onDeleteHistory}
        onUpdateHistory={props.onUpdateHistory}
        deletedWorkout={props.deletedWorkout}
        onRestoreDeleted={props.onRestoreDeleted}
        onExportGymBackup={props.onExportGymBackup}
        onImportGymBackup={props.onImportGymBackup}
        finishedWorkoutId={props.finishedWorkoutId}
        onUndoFinish={props.onUndoFinish}
      />
    );
  }

  return (
    <GymProgressView
      state={props.state}
      prefs={props.prefs}
      records={props.records}
      recentSeven={props.recentSeven}
      recentThirty={props.recentThirty}
      bodyweightInput={props.bodyweightInput}
      locationStatus={props.locationStatus}
      locationSettingsEnabled={props.locationSettingsEnabled}
      onSwitchUnit={props.onSwitchUnit}
      onBodyweightInput={props.onBodyweightInput}
      onAddBodyweight={props.onAddBodyweight}
      onToggleKeepAwake={props.onToggleKeepAwake}
      onSetCurrentGymLocation={props.onSetCurrentGymLocation}
      onLocationRadius={props.onLocationRadius}
    />
  );
}
