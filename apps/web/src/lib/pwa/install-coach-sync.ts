export type AppleInstallStep = "menu" | "share" | "home" | "confirm" | "launch";

export interface InstallHandoffEvidence {
  startedAt: number;
  endedAt: number;
  sawBlur: boolean;
  sawHidden: boolean;
  sawPageHide: boolean;
  suspensionGaps: number;
}

export const APPLE_INSTALL_STEP_ORDER: AppleInstallStep[] = [
  "menu",
  "share",
  "home",
  "confirm",
  "launch",
];

export function installStepIndex(step: AppleInstallStep): number {
  return Math.max(0, APPLE_INSTALL_STEP_ORDER.indexOf(step));
}

export function advanceInstallStep(step: AppleInstallStep, count = 1): AppleInstallStep {
  const index = installStepIndex(step);
  return APPLE_INSTALL_STEP_ORDER[Math.min(APPLE_INSTALL_STEP_ORDER.length - 1, index + Math.max(0, count))] ?? "launch";
}

export function immediateInstallStepForSignal(
  step: AppleInstallStep,
  signal: "blur" | "hidden" | "pagehide" | "suspension",
): AppleInstallStep {
  if (step === "launch") return step;

  if (signal === "blur") {
    return step === "menu" ? "share" : step;
  }

  if (signal === "hidden") {
    if (step === "menu" || step === "share") return "home";
    if (step === "home") return "confirm";
    return step;
  }

  if (signal === "pagehide") {
    if (step === "menu" || step === "share") return "home";
    if (step === "home") return "confirm";
    if (step === "confirm") return "launch";
    return step;
  }

  if (signal === "suspension") {
    if (step === "menu") return "share";
    if (step === "share") return "home";
  }

  return step;
}

export function inferInstallStepAfterHandoff(
  startedOn: AppleInstallStep,
  evidence: InstallHandoffEvidence,
): AppleInstallStep {
  if (startedOn === "launch") return "launch";

  const durationMs = Math.max(0, evidence.endedAt - evidence.startedAt);
  const hadNativeSignal = evidence.sawBlur
    || evidence.sawHidden
    || evidence.sawPageHide
    || evidence.suspensionGaps > 0;
  if (!hadNativeSignal || durationMs < 250) return startedOn;

  let advanceBy = 1;

  if (startedOn === "menu") {
    if (evidence.sawHidden || evidence.suspensionGaps > 0 || durationMs >= 1_500) advanceBy = 2;
    if (evidence.sawPageHide || durationMs >= 5_000) advanceBy = 3;
  } else if (startedOn === "share") {
    if (evidence.sawHidden || evidence.sawPageHide || durationMs >= 2_500) advanceBy = 2;
  } else if (startedOn === "home") {
    if (evidence.sawPageHide && durationMs >= 1_500) advanceBy = 2;
  } else if (startedOn === "confirm") {
    advanceBy = 1;
  }

  return advanceInstallStep(startedOn, advanceBy);
}
