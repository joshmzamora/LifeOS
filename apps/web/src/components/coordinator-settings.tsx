"use client";

import { Bell, BellOff, BrainCircuit, Save } from "lucide-react";
import { useEffect, useState } from "react";
import {
  DEFAULT_BROWSER_MODEL_SETTINGS,
  loadBrowserModelApiKey,
  loadBrowserModelSettings,
  saveBrowserModelApiKey,
  saveBrowserModelSettings,
} from "@/lib/coordinator/browser-ai-settings";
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
  const [notifications, setNotifications] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
  const [notificationConfigured, setNotificationConfigured] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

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

  function saveModel() {
    saveBrowserModelSettings(window.localStorage, model);
    saveBrowserModelApiKey(window.sessionStorage, apiKey);
    setError(false);
    setMessage(model.mode === "deterministic"
      ? "LifeOS will use its private built-in interpreter."
      : "This browser will use the compatible model behind the LifeOS composer.");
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
      <div className={styles.panel}>
        <div className={styles.group}>
          <div className={styles.groupHeader}>
            <div><strong><BrainCircuit aria-hidden="true" size={15} /> Understanding</strong><p>The browser interprets your words, then sends only a typed command to LifeOS for validation.</p></div>
          </div>
          <div className={styles.fields}>
            <label>Interpreter
              <select value={model.mode} onChange={(event) => {
                const mode = event.currentTarget.value as BrowserModelSettings["mode"];
                setModel((current) => ({ ...current, mode }));
              }}>
                <option value="deterministic">LifeOS built-in</option>
                <option value="openai_compatible">Compatible local or cloud model</option>
              </select>
            </label>
            {model.mode === "openai_compatible" && <>
              <label>Name<input value={model.providerName} onChange={(event) => {
                const providerName = event.currentTarget.value;
                setModel((current) => ({ ...current, providerName }));
              }} placeholder="Ollama, Hermes, or provider" /></label>
              <label>Endpoint<input value={model.endpoint} onChange={(event) => {
                const endpoint = event.currentTarget.value;
                setModel((current) => ({ ...current, endpoint }));
              }} placeholder="http://localhost:11434/v1" inputMode="url" /></label>
              <label>Model<input value={model.model} onChange={(event) => {
                const modelName = event.currentTarget.value;
                setModel((current) => ({ ...current, model: modelName }));
              }} placeholder="Your model ID" /></label>
              <label>API key for this session<input type="password" value={apiKey} onChange={(event) => setApiKey(event.currentTarget.value)} autoComplete="off" placeholder="Optional for local models" /></label>
            </>}
          </div>
          <div className={styles.actions}><button className={styles.primary} type="button" onClick={saveModel}><Save aria-hidden="true" size={14} /> Save browser interpreter</button></div>
        </div>

        <div className={styles.group}>
          <div className={styles.groupHeader}>
            <div><strong><Bell aria-hidden="true" size={15} /> Schedule notifications</strong><p>LifeOS reminds you before work and detects missed or over-running sessions without asking a model.</p></div>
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
              {busy ? "Updating…" : notifications.enabled ? "Turn off notifications" : "Enable notifications"}
            </button>
          </div>
          {!notificationConfigured && <p className={styles.status}>Background delivery requires VAPID keys on the Worker. The UI and drift detection still work without them.</p>}
        </div>
      </div>
      {message && <p className={styles.status} data-error={error} role="status">{message}</p>}
    </section>
  );
}
