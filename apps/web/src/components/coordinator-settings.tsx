"use client";

import {
  Bell,
  BellOff,
  BrainCircuit,
  CheckCircle2,
  KeyRound,
  Network,
  Save,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useState } from "react";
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
  updateNotificationPreferences,
} from "@/lib/notifications/notification-client";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationPreferences,
} from "@/lib/notifications/notification-coordinator";
import styles from "./coordinator-settings.module.css";

export function CoordinatorSettings() {
  const [model, setModel] = useState<BrowserModelSettings>(DEFAULT_BROWSER_MODEL_SETTINGS);
  const [apiKey, setApiKey] = useState("");
  const [modelIssues, setModelIssues] = useState<BrowserModelSettingsValidation["issues"]>({});
  const [notifications, setNotifications] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
  const [notificationConfigured, setNotificationConfigured] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setModel(loadBrowserModelSettings(window.localStorage));
      setApiKey(loadBrowserModelApiKey(window.sessionStorage));
      void getNotificationCoordination().then((result) => {
        setNotifications(result.state.preferences);
        setNotificationConfigured(result.configured);
      }).catch(() => undefined);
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
      const result = notifications.enabled
        ? await disablePushNotifications()
        : await enablePushNotifications({ ...notifications, enabled: true });
      setNotifications(result.state.preferences);
      setNotificationConfigured(result.configured);
      setMessage(result.state.preferences.enabled
        ? "Notifications are active for this installed app."
        : "Notifications are off.");
    } catch (caught) {
      setError(true);
      setMessage(caught instanceof Error ? caught.message : "LifeOS could not update notifications.");
    } finally {
      setBusy(false);
    }
  }

  async function saveNotificationTiming(next: NotificationPreferences) {
    setNotifications(next);
    try {
      const result = await updateNotificationPreferences(next);
      setNotifications(result.state.preferences);
      setError(false);
      setMessage("Reminder timing saved.");
    } catch (caught) {
      setError(true);
      setMessage(caught instanceof Error ? caught.message : "Reminder timing could not be saved.");
    }
  }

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
          <div className={styles.fields}>
            <label>Remind me before a session
              <select value={notifications.upcomingLeadMinutes} onChange={(event) => void saveNotificationTiming({ ...notifications, upcomingLeadMinutes: Number(event.currentTarget.value) })}>
                <option value={0}>At start time</option><option value={5}>5 minutes</option><option value={10}>10 minutes</option><option value={15}>15 minutes</option><option value={30}>30 minutes</option>
              </select>
            </label>
            <label>Consider the plan behind after
              <select value={notifications.driftGraceMinutes} onChange={(event) => void saveNotificationTiming({ ...notifications, driftGraceMinutes: Number(event.currentTarget.value) })}>
                <option value={5}>5 minutes</option><option value={10}>10 minutes</option><option value={15}>15 minutes</option><option value={30}>30 minutes</option><option value={60}>1 hour</option>
              </select>
            </label>
          </div>
          <div className={styles.actions}>
            <button className={notifications.enabled ? undefined : styles.primary} type="button" onClick={() => void toggleNotifications()} disabled={busy}>
              {notifications.enabled ? <BellOff aria-hidden="true" size={14} /> : <Bell aria-hidden="true" size={14} />}
              {busy ? "Updating..." : notifications.enabled ? "Turn off notifications" : "Enable notifications"}
            </button>
          </div>
          {!notificationConfigured && <p className={styles.status}>Background notifications are not available on this deployment yet. LifeOS can still notice schedule drift while the app is open.</p>}
        </div>
      </div>
      {message && <p className={styles.status} data-error={error} role="status" aria-live="polite">{message}</p>}
    </section>
  );
}
