"use client";

import {
  Activity,
  Bell,
  BellOff,
  BrainCircuit,
  CheckCircle2,
  KeyRound,
  MoonStar,
  Network,
  Save,
  Send,
  ShieldCheck,
  Smartphone,
  SunMedium,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_BROWSER_MODEL_SETTINGS,
  loadBrowserModelApiKey,
  loadBrowserModelSettings,
  normalizeBrowserModelSettings,
  saveBrowserModelApiKey,
  saveBrowserModelSettings,
  validateBrowserModelSettings,
  type BrowserModelSettingsValidation,
} from "@/lib/coordinator/browser-ai-settings";
import { OpenAICompatibleBrowserAdapter } from "@/lib/coordinator/browser-model-adapters";
import type { BrowserModelSettings } from "@/lib/coordinator/types";
import {
  disablePushNotifications,
  enablePushNotifications,
  getNotificationCoordination,
  isCurrentNotificationInstallationConnected,
  sendTestNotification,
  updateNotificationPreferences,
} from "@/lib/notifications/notification-client";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationPreferences,
} from "@/lib/notifications/notification-coordinator";
import {
  EMPTY_PUBLIC_NOTIFICATION_COORDINATOR_STATE,
  type PublicNotificationCoordinatorState,
} from "@/lib/notifications/notification-coordination-response";
import styles from "./coordinator-settings.module.css";

export interface NotificationStatusView {
  label: string;
  description: string;
  tone: "active" | "off" | "warning";
}

export function notificationStatusView(
  configured: boolean,
  operational: boolean,
  state: PublicNotificationCoordinatorState,
  unavailable = false,
  browserPermission?: NotificationPermission | "unsupported",
  currentInstallationConnected = state.currentInstallationConnected,
): NotificationStatusView {
  if (unavailable) return {
    label: "Status unavailable",
    description: "LifeOS could not confirm background coordination. Reopen Settings when you are online.",
    tone: "warning",
  };
  if (!configured) return {
    label: "Delivery needs setup",
    description: "This LifeOS deployment is missing its notification delivery setup.",
    tone: "warning",
  };
  if (!state.preferences.enabled) return {
    label: "Background coordination is off",
    description: "LifeOS is not currently watching your plan while the app is closed.",
    tone: "off",
  };
  if (browserPermission === "denied") return {
    label: "Notifications are blocked on this device",
    description: "Allow notifications for LifeOS in this device's app or browser settings, then reconnect here.",
    tone: "warning",
  };
  if (browserPermission === "unsupported") return {
    label: "Notifications are not available here",
    description: "Use an installed LifeOS app on a device that supports web notifications.",
    tone: "warning",
  };
  if (state.subscriptionCount > 0 && !currentInstallationConnected) return {
    label: "This device is disconnected",
    description: "Other LifeOS installations can stay active. Enable this device when you want notifications here again.",
    tone: "off",
  };
  if (!operational || state.subscriptionCount === 0) return {
    label: "Background coordination needs attention",
    description: state.subscriptionCount === 0
      ? "Enable notifications on this device so LifeOS has somewhere to reach you."
      : "LifeOS could not confirm that background delivery is ready.",
    tone: "warning",
  };
  const pendingRetry = state.deliveries.some((delivery) =>
    delivery.status === "pending" && Boolean(delivery.nextAttemptAt) && Boolean(delivery.error));
  if (pendingRetry) return {
    label: "Retrying a notification",
    description: "A delivery attempt failed, and LifeOS has another automatic attempt scheduled.",
    tone: "warning",
  };
  const exhaustedRetry = state.health.consecutiveFailures > 0
    && state.deliveries.some((delivery) => delivery.status === "failed");
  if (exhaustedRetry) return {
    label: "Notification delivery needs a check",
    description: "LifeOS exhausted its automatic retries for a recent notification. Send a test notification, then reconnect this installation if it does not arrive.",
    tone: "warning",
  };
  if (state.health.consecutiveFailures > 0) return {
    label: "Background coordination needs attention",
    description: "LifeOS recently had trouble with background delivery. Check the latest problem below and send a test notification.",
    tone: "warning",
  };
  return {
    label: "Watching in the background",
    description: "LifeOS is checking the maintained plan and will notify you when it needs your attention.",
    tone: "active",
  };
}

function formatCoordinationTime(value: string | undefined, timeZone: string): string {
  if (!value) return "None yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unavailable";
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function notificationTimeZoneView(
  subscriptionCount: number,
  storedTimeZone: string,
  localTimeZone: string,
): { intro: string; timeZone: string; outro: string } {
  return subscriptionCount === 0
    ? {
        intro: "When you enable this device, reminders will use ",
        timeZone: localTimeZone,
        outro: ". Open LifeOS after traveling to refresh the time zone.",
      }
    : {
        intro: "Times follow ",
        timeZone: storedTimeZone,
        outro: ", based on the connected LifeOS installation opened most recently. Open this installation after traveling to refresh the time zone.",
      };
}

export function CoordinatorSettings() {
  const [model, setModel] = useState<BrowserModelSettings>(DEFAULT_BROWSER_MODEL_SETTINGS);
  const [apiKey, setApiKey] = useState("");
  const [modelIssues, setModelIssues] = useState<BrowserModelSettingsValidation["issues"]>({});
  const [notifications, setNotifications] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
  const [notificationState, setNotificationState] = useState<PublicNotificationCoordinatorState>(EMPTY_PUBLIC_NOTIFICATION_COORDINATOR_STATE);
  const [notificationConfigured, setNotificationConfigured] = useState(false);
  const [notificationOperational, setNotificationOperational] = useState(false);
  const [currentInstallationConnected, setCurrentInstallationConnected] = useState(false);
  const [notificationUnavailable, setNotificationUnavailable] = useState(false);
  const [notificationLoading, setNotificationLoading] = useState(true);
  const [localTimeZone, setLocalTimeZone] = useState("UTC");
  const [browserPermission, setBrowserPermission] = useState<NotificationPermission | "unsupported">("default");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const notificationPreferenceRevision = useRef(0);
  const notificationPreferenceQueue = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setModel(loadBrowserModelSettings(window.localStorage));
      setApiKey(loadBrowserModelApiKey(window.sessionStorage));
      setLocalTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
      setBrowserPermission("Notification" in window ? Notification.permission : "unsupported");
      void getNotificationCoordination().then((result) => {
        setNotifications(result.state.preferences);
        setNotificationState(result.state);
        setNotificationConfigured(result.configured);
        setNotificationOperational(result.operational);
        setCurrentInstallationConnected(isCurrentNotificationInstallationConnected(result.state));
        setNotificationUnavailable(false);
      }).catch(() => {
        setNotificationUnavailable(true);
      }).finally(() => setNotificationLoading(false));
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  function chooseMode(mode: BrowserModelSettings["mode"]) {
    setModel((current) => ({ ...current, mode }));
    setModelIssues({});
    setMessage(null);
    setError(false);
  }

  function validateModel(): BrowserModelSettings | null {
    const normalized = normalizeBrowserModelSettings(model);
    const validation = validateBrowserModelSettings(normalized);
    setModelIssues(validation.issues);
    if (validation.valid) return normalized;
    setError(true);
    setMessage("Finish the highlighted connection details before continuing.");
    return null;
  }

  function saveModel() {
    const normalized = validateModel();
    if (!normalized) return;

    saveBrowserModelSettings(window.localStorage, normalized);
    if (normalized.mode === "openai_compatible") {
      saveBrowserModelApiKey(window.sessionStorage, apiKey);
    } else {
      saveBrowserModelApiKey(window.sessionStorage, "");
      setApiKey("");
    }
    setModel(normalized);
    setError(false);
    setMessage(normalized.mode === "deterministic"
      ? "Built-in understanding is active. No model connection is required."
      : `${normalized.providerName} is saved for this browser. LifeOS will fall back to built-in understanding if it cannot be reached.`);
  }

  async function checkConnection() {
    const normalized = validateModel();
    if (!normalized || normalized.mode !== "openai_compatible") return;

    setChecking(true);
    setError(false);
    setMessage("Checking the model connection...");
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 20_000);
    try {
      const adapter = new OpenAICompatibleBrowserAdapter(normalized, apiKey.trim());
      await adapter.interpret(
        "What should I do now?",
        JSON.stringify({
          connectionCheck: true,
          note: "No LifeOS workspace data is included in this connection check.",
        }),
        controller.signal,
      );
      setMessage("Connection works. Save the coordinator setup to start using it.");
    } catch (caught) {
      setError(true);
      setMessage(controller.signal.aborted
        ? "The model did not respond within 20 seconds. Check that it is running and reachable from this browser."
        : caught instanceof Error
          ? `LifeOS could not use this model: ${caught.message}`
          : "LifeOS could not use this model from this browser.");
    } finally {
      window.clearTimeout(timeout);
      setChecking(false);
    }
  }

  async function toggleNotifications() {
    setBusy(true);
    setMessage(null);
    setError(false);
    try {
      const result = currentInstallationConnected
        ? await disablePushNotifications()
        : await enablePushNotifications({ ...notifications, enabled: true });
      setBrowserPermission("Notification" in window ? Notification.permission : "unsupported");
      setNotifications(result.state.preferences);
      setNotificationState(result.state);
      setNotificationConfigured(result.configured);
      setNotificationOperational(result.operational);
      setCurrentInstallationConnected(isCurrentNotificationInstallationConnected(result.state));
      setNotificationUnavailable(false);
      setMessage(currentInstallationConnected
        ? result.state.subscriptionCount > 0
          ? "This installation is disconnected. Other connected LifeOS installations remain active."
          : "Background notifications are off."
        : "Notifications are active for this installed app.");
    } catch (caught) {
      setError(true);
      setMessage(caught instanceof Error ? caught.message : "LifeOS could not update notifications.");
    } finally {
      setBusy(false);
    }
  }

  async function saveNotificationTiming(next: NotificationPreferences) {
    setNotifications(next);
    const revision = ++notificationPreferenceRevision.current;
    const operation = notificationPreferenceQueue.current.then(() => updateNotificationPreferences(next));
    notificationPreferenceQueue.current = operation.catch(() => undefined);
    try {
      const result = await operation;
      if (revision !== notificationPreferenceRevision.current) return;
      setNotifications(result.state.preferences);
      setNotificationState(result.state);
      setNotificationConfigured(result.configured);
      setNotificationOperational(result.operational);
      setCurrentInstallationConnected(isCurrentNotificationInstallationConnected(result.state));
      setNotificationUnavailable(false);
      setError(false);
      setMessage("Background coordination preferences saved.");
    } catch (caught) {
      if (revision !== notificationPreferenceRevision.current) return;
      setError(true);
      setMessage(caught instanceof Error ? caught.message : "Reminder timing could not be saved.");
    }
  }

  async function testNotifications() {
    setBusy(true);
    setMessage(null);
    setError(false);
    try {
      const result = await sendTestNotification();
      setNotifications(result.state.preferences);
      setNotificationState(result.state);
      setNotificationConfigured(result.configured);
      setNotificationOperational(result.operational);
      setCurrentInstallationConnected(isCurrentNotificationInstallationConnected(result.state));
      setNotificationUnavailable(false);
      setMessage("Test notification queued. It should arrive shortly on connected devices; if it does not, check notification permission and delivery health.");
    } catch (caught) {
      setError(true);
      setMessage(caught instanceof Error ? caught.message : "LifeOS could not send a test notification.");
    } finally {
      setBusy(false);
    }
  }

  const notificationStatus = notificationStatusView(
    notificationConfigured,
    notificationOperational,
    notificationState,
    notificationUnavailable,
    browserPermission,
    currentInstallationConnected,
  );
  const timeZoneView = notificationTimeZoneView(
    notificationState.subscriptionCount,
    notifications.timeZone,
    localTimeZone,
  );

  return (
    <section className="settings-section" aria-labelledby="coordinator-settings">
      <h2 id="coordinator-settings">Coordinator</h2>
      <p className={styles.sectionIntro}>
        Choose how this browser understands everyday language. Your tasks and schedule always remain in LifeOS.
      </p>

      <div className={styles.panel}>
        <div className={styles.group}>
          <div className={styles.groupHeader}>
            <div>
              <strong><BrainCircuit aria-hidden="true" size={16} /> Understanding</strong>
              <p>Use LifeOS on its own, or connect a model that can translate more varied wording into the same safe commands.</p>
            </div>
          </div>

          <div className={styles.modeGrid} role="group" aria-label="Choose how LifeOS understands requests">
            <button
              className={styles.modeCard}
              data-active={model.mode === "deterministic"}
              type="button"
              aria-pressed={model.mode === "deterministic"}
              onClick={() => chooseMode("deterministic")}
            >
              <span className={styles.modeHeading}>
                <span className={styles.modeIcon}><ShieldCheck aria-hidden="true" size={17} /></span>
                <strong>Built-in understanding</strong>
                <span className={styles.recommended}>Recommended</span>
              </span>
              <small>Private, dependable, and ready now. Best for direct requests and common follow-ups.</small>
            </button>
            <button
              className={styles.modeCard}
              data-active={model.mode === "openai_compatible"}
              type="button"
              aria-pressed={model.mode === "openai_compatible"}
              onClick={() => chooseMode("openai_compatible")}
            >
              <span className={styles.modeHeading}>
                <span className={styles.modeIcon}><Network aria-hidden="true" size={17} /></span>
                <strong>Connected model</strong>
                <span className={styles.optional}>Optional</span>
              </span>
              <small>Use a local, network, or hosted model through a compatible chat endpoint.</small>
            </button>
          </div>

          {model.mode === "openai_compatible" && (
            <div className={styles.connectionPanel}>
              <div className={styles.connectionHeading}>
                <div>
                  <strong>Model connection</strong>
                  <p>Ask your model service for its connection address and model name. LifeOS connects from this browser.</p>
                </div>
                <span>Advanced</span>
              </div>
              <div className={styles.fields}>
                <label>
                  <span>Connection name <small>Only shown in LifeOS</small></span>
                  <input
                    value={model.providerName}
                    onChange={(event) => {
                      const providerName = event.currentTarget.value;
                      setModel((current) => ({ ...current, providerName }));
                    }}
                    placeholder="My model"
                    autoComplete="off"
                  />
                </label>
                <label>
                  <span>Model name or ID</span>
                  <input
                    value={model.model}
                    aria-invalid={Boolean(modelIssues.model)}
                    aria-describedby={modelIssues.model ? "coordinator-model-error" : undefined}
                    onChange={(event) => {
                      const modelName = event.currentTarget.value;
                      setModel((current) => ({ ...current, model: modelName }));
                      setModelIssues((current) => ({ ...current, model: undefined }));
                    }}
                    placeholder="model-name"
                    autoComplete="off"
                  />
                  {modelIssues.model && <small id="coordinator-model-error" className={styles.fieldError}>{modelIssues.model}</small>}
                </label>
                <label className={styles.fullField}>
                  <span>Connection address</span>
                  <input
                    value={model.endpoint}
                    aria-invalid={Boolean(modelIssues.endpoint)}
                    aria-describedby={modelIssues.endpoint ? "coordinator-endpoint-error" : undefined}
                    onChange={(event) => {
                      const endpoint = event.currentTarget.value;
                      setModel((current) => ({ ...current, endpoint }));
                      setModelIssues((current) => ({ ...current, endpoint: undefined }));
                    }}
                    placeholder="https://model.example.com/v1"
                    inputMode="url"
                    autoComplete="url"
                  />
                  {modelIssues.endpoint && <small id="coordinator-endpoint-error" className={styles.fieldError}>{modelIssues.endpoint}</small>}
                </label>
                <label className={styles.fullField}>
                  <span>API key <small>Optional for local models</small></span>
                  <span className={styles.secretField}>
                    <KeyRound aria-hidden="true" size={15} />
                    <input
                      type="password"
                      value={apiKey}
                      onChange={(event) => setApiKey(event.currentTarget.value)}
                      autoComplete="off"
                      placeholder="Kept only for this browser session"
                    />
                  </span>
                </label>
              </div>
              <p className={styles.connectionNote}>
                The connected model receives your message plus relevant task, event, and WorkSession names and timing.
                It never receives your workspace recovery key and cannot write to LifeOS directly.
              </p>
              <p className={styles.compatibilityNote}>
                Signed-in assistant tabs and browser-native models are not automatically connected. Browser security requires a dedicated handoff that uses this same typed-command boundary.
              </p>
            </div>
          )}

          <div className={styles.controlBoundary}>
            <CheckCircle2 aria-hidden="true" size={18} />
            <div>
              <strong>LifeOS stays in control</strong>
              <p>The interpreter can suggest what you meant. LifeOS resolves your items, validates the request, plans time deterministically, and shows consequential changes before applying them.</p>
              <small>Changing or removing an interpreter never changes your LifeOS data.</small>
            </div>
          </div>

          <div className={styles.actions}>
            {model.mode === "openai_compatible" && (
              <button type="button" onClick={() => void checkConnection()} disabled={checking}>
                <Network aria-hidden="true" size={14} /> {checking ? "Checking..." : "Check connection"}
              </button>
            )}
            <button className={styles.primary} type="button" onClick={saveModel} disabled={checking}>
              <Save aria-hidden="true" size={14} /> Save coordinator setup
            </button>
          </div>
        </div>

        <div className={styles.group}>
          <div className={styles.groupHeader}>
            <div>
              <strong><Bell aria-hidden="true" size={15} /> Schedule notifications</strong>
              <p>LifeOS reminds you before work and notices missed or over-running sessions without asking a model.</p>
            </div>
          </div>

          <div className={styles.watchPanel} data-tone={notificationLoading ? "off" : notificationStatus.tone}>
            <div className={styles.watchStatus}>
              <span className={styles.watchPulse} aria-hidden="true"><Activity size={16} /></span>
              <div>
                <small>{notificationLoading ? "Checking background coordination" : "Background status"}</small>
                <strong>{notificationLoading ? "Checking…" : notificationStatus.label}</strong>
                <p>{notificationLoading
                  ? "LifeOS is confirming this installation and its next check."
                  : notificationStatus.description}</p>
              </div>
            </div>
            <dl className={styles.healthGrid}>
              <div>
                <dt><Smartphone aria-hidden="true" size={13} /> Connected installations</dt>
                <dd>{notificationState.subscriptionCount}</dd>
              </div>
              <div>
                <dt>Next background check</dt>
                <dd>{notificationState.health.nextAlarmAt
                  ? formatCoordinationTime(notificationState.health.nextAlarmAt, notifications.timeZone)
                  : "Not scheduled"}</dd>
              </div>
              <div>
                <dt>Last successful delivery</dt>
                <dd>{formatCoordinationTime(notificationState.health.lastSuccessAt, notifications.timeZone)}</dd>
              </div>
              <div data-warning={Boolean(notificationState.health.lastFailureAt)}>
                <dt>Last delivery problem</dt>
                <dd>{notificationState.health.lastFailureAt
                  ? formatCoordinationTime(notificationState.health.lastFailureAt, notifications.timeZone)
                  : "None"}</dd>
              </div>
            </dl>
            {notificationState.health.lastError && (
              <p className={styles.healthError}>Most recent problem: {notificationState.health.lastError}</p>
            )}
          </div>

          <div className={styles.fields}>
            <label>Remind me before a session
              <select disabled={notificationLoading} value={notifications.upcomingLeadMinutes} onChange={(event) => void saveNotificationTiming({ ...notifications, upcomingLeadMinutes: Number(event.currentTarget.value) })}>
                <option value={0}>At start time</option><option value={5}>5 minutes</option><option value={10}>10 minutes</option><option value={15}>15 minutes</option><option value={30}>30 minutes</option>
              </select>
            </label>
            <label>Consider the plan behind after
              <select disabled={notificationLoading} value={notifications.driftGraceMinutes} onChange={(event) => void saveNotificationTiming({ ...notifications, driftGraceMinutes: Number(event.currentTarget.value) })}>
                <option value={5}>5 minutes</option><option value={10}>10 minutes</option><option value={15}>15 minutes</option><option value={30}>30 minutes</option><option value={60}>1 hour</option>
              </select>
            </label>
          </div>

          <div className={styles.briefingGrid}>
            <label className={styles.briefingCard} data-enabled={notifications.morningBriefingEnabled}>
              <span className={styles.briefingIcon}><SunMedium aria-hidden="true" size={17} /></span>
              <span className={styles.briefingCopy}>
                <strong>Morning outlook</strong>
                <small>Today’s work, fixed commitments, and deadlines that need attention.</small>
              </span>
              <input
                type="checkbox"
                disabled={notificationLoading}
                checked={notifications.morningBriefingEnabled}
                aria-label="Morning outlook"
                onChange={(event) => void saveNotificationTiming({ ...notifications, morningBriefingEnabled: event.currentTarget.checked })}
              />
              <input
                className={styles.timeInput}
                type="time"
                aria-label="Morning outlook time"
                value={notifications.morningBriefingTime}
                disabled={notificationLoading || !notifications.morningBriefingEnabled}
                onChange={(event) => void saveNotificationTiming({ ...notifications, morningBriefingTime: event.currentTarget.value })}
              />
            </label>
            <label className={styles.briefingCard} data-enabled={notifications.eveningBriefingEnabled}>
              <span className={styles.briefingIcon}><MoonStar aria-hidden="true" size={17} /></span>
              <span className={styles.briefingCopy}>
                <strong>Evening recap</strong>
                <small>Completed effort, unfinished work, and whether tomorrow needs a replan.</small>
              </span>
              <input
                type="checkbox"
                disabled={notificationLoading}
                checked={notifications.eveningBriefingEnabled}
                aria-label="Evening recap"
                onChange={(event) => void saveNotificationTiming({ ...notifications, eveningBriefingEnabled: event.currentTarget.checked })}
              />
              <input
                className={styles.timeInput}
                type="time"
                aria-label="Evening recap time"
                value={notifications.eveningBriefingTime}
                disabled={notificationLoading || !notifications.eveningBriefingEnabled}
                onChange={(event) => void saveNotificationTiming({ ...notifications, eveningBriefingTime: event.currentTarget.value })}
              />
            </label>
          </div>

          <p className={styles.timeZoneNote}>
            {timeZoneView.intro}<strong>{timeZoneView.timeZone.replaceAll("_", " ")}</strong>{timeZoneView.outro}
          </p>
          <div className={styles.actions}>
            <button className={currentInstallationConnected ? undefined : styles.primary} type="button" onClick={() => void toggleNotifications()} disabled={busy || notificationLoading}>
              {currentInstallationConnected ? <BellOff aria-hidden="true" size={14} /> : <Bell aria-hidden="true" size={14} />}
              {busy ? "Updating..." : currentInstallationConnected ? "Disconnect this device" : "Enable on this device"}
            </button>
            <button
              type="button"
              onClick={() => void testNotifications()}
              disabled={busy || !notificationConfigured || !notifications.enabled || !currentInstallationConnected}
            >
              <Send aria-hidden="true" size={14} /> Send test notification
            </button>
          </div>
          {!notificationLoading && !notificationConfigured && !notificationUnavailable && (
            <p className={styles.status}>Background delivery is not configured on this deployment. LifeOS can still notice schedule drift while the app is open.</p>
          )}
        </div>
      </div>
      {message && <p className={styles.status} data-error={error} role="status" aria-live="polite">{message}</p>}
    </section>
  );
}
