import * as legacy from "./notification-coordinator-legacy";

export * from "./notification-coordinator-legacy";

function withoutCheckIns(
  state: legacy.NotificationCoordinatorState,
): legacy.NotificationCoordinatorState {
  return {
    ...state,
    preferences: {
      ...state.preferences,
      morningBriefingEnabled: false,
      eveningBriefingEnabled: false,
    },
  };
}

export function reconcileNotificationState(
  ...args: Parameters<typeof legacy.reconcileNotificationState>
): ReturnType<typeof legacy.reconcileNotificationState> {
  const [snapshot, state, now] = args;
  return legacy.reconcileNotificationState(snapshot, withoutCheckIns(state), now);
}

export async function processNotificationAlarm(
  options: Parameters<typeof legacy.processNotificationAlarm>[0],
): Promise<Awaited<ReturnType<typeof legacy.processNotificationAlarm>>> {
  return legacy.processNotificationAlarm({
    ...options,
    state: withoutCheckIns(options.state),
  });
}
