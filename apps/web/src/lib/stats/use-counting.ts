import { useMemo, useSyncExternalStore } from "react";
import { countingState, onCountingChange, type CountingState } from "./count";

const NOBODY = JSON.stringify({ person: null, told: false, tell: false, counting: false });

/** Whether this person is counted, kept current across tabs. */
export function useCounting(): CountingState {
  const state = useSyncExternalStore(onCountingChange, () => JSON.stringify(countingState()), () => NOBODY);
  return useMemo(() => JSON.parse(state) as CountingState, [state]);
}
