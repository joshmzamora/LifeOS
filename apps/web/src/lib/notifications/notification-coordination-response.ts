import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationCoordinatorState,
} from "./notification-coordinator";

export type PublicNotificationCoordinatorState = Omit<NotificationCoordinatorState, "subscriptions"> & {
  subscriptionCount: number;
  currentInstallationConnected: boolean;
};

export const EMPTY_PUBLIC_NOTIFICATION_COORDINATOR_STATE: PublicNotificationCoordinatorState = {
  preferences: DEFAULT_NOTIFICATION_PREFERENCES,
  deliveries: [],
  health: { consecutiveFailures: 0 },
  subscriptionCount: 0,
  currentInstallationConnected: false,
};

export function publicNotificationCoordinatorState(
  state: NotificationCoordinatorState,
  currentInstallationId?: string,
): PublicNotificationCoordinatorState {
  return {
    preferences: state.preferences,
    deliveries: state.deliveries,
    health: state.health,
    ...(state.reconciledAt ? { reconciledAt: state.reconciledAt } : {}),
    subscriptionCount: state.subscriptions.length,
    currentInstallationConnected: Boolean(
      currentInstallationId
      && state.subscriptions.some((subscription) => subscription.installationId === currentInstallationId),
    ),
  };
}
