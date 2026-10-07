"use client";

import type { Task } from "@lifeos/core";
import { useEffect, useMemo, useState } from "react";
import { ensureNotificationPermission, readNotificationPermission } from "@/lib/permissions/browser-permissions";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import {
  assigneeLabel,
  choreMeta,
  dueText,
  frequencyLabel,
  isChoreDueNow,
  normalizeChoreView,
  type ChoreAssignee,
  type ChoreView,
} from "@/lib/todos/chore-model";

const CHORE_ALERTS_STORAGE_KEY = "lifeos.chores.alerts.v1";
const CHORE_VIEW_STORAGE_KEY = "lifeos.chores.view.v1";
const CHORE_ALERT_SENT_PREFIX = "lifeos.chores.alert-sent.v1";

type SetMessage = (message: string | null) => void;

export function useChoreAlerts(chores: Task[], setMessage: SetMessage) {
  const [activeProfileId, setActiveProfileId] = useState<ChoreAssignee>("josh");
  const [view, setView] = useState<ChoreView>("mine");
  const [alertsEnabled, setAlertsEnabled] = useState(false);
  const [permission, setPermission] = useState(() => readNotificationPermission());

  const dueChores = useMemo(() => chores.filter((task) => {
    const meta = choreMeta(task);
    return isChoreDueNow(task) && (meta.assignee === "unassigned" || meta.assignee === activeProfileId);
  }), [activeProfileId, chores]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        setActiveProfileId((resolvePersonalProfile(profileLocalStorage())?.id as ChoreAssignee | undefined) ?? "josh");
        setAlertsEnabled(profileLocalStorage().getItem(CHORE_ALERTS_STORAGE_KEY) !== "0");
        setView(normalizeChoreView(profileLocalStorage().getItem(CHORE_VIEW_STORAGE_KEY)) ?? "mine");
        setPermission(readNotificationPermission());
      } catch {
        setActiveProfileId("josh");
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!alertsEnabled || permission !== "granted" || dueChores.length === 0) return;
    const notify = async () => {
      for (const task of dueChores) {
        const dateKey = new Date().toISOString().slice(0, 10);
        const storageKey = `${CHORE_ALERT_SENT_PREFIX}.${task.id}.${dateKey}`;
        try {
          if (profileLocalStorage().getItem(storageKey) === "1") continue;
        } catch {
          // A duplicate alert is preferable to silently missing an overdue chore.
        }

        const meta = choreMeta(task);
        const body = `${assigneeLabel(meta.assignee)} · ${frequencyLabel(meta.frequency)} · ${dueText(task)}`;
        try {
          if ("serviceWorker" in navigator) {
            const registration = await navigator.serviceWorker.ready;
            await registration.showNotification(`Chore: ${task.title}`, {
              body,
              tag: `lifeos-chore-${task.id}`,
              data: { url: "/?view=roommates" },
            });
          } else if (typeof Notification !== "undefined") {
            new Notification(`Chore: ${task.title}`, { body, tag: `lifeos-chore-${task.id}` });
          }
          try { profileLocalStorage().setItem(storageKey, "1"); } catch { /* no-op */ }
        } catch {
          // In-app due state remains visible even if the OS rejects a notification.
        }
      }
    };

    void notify();
    const timer = window.setInterval(() => void notify(), 30 * 60_000);
    const onFocus = () => void notify();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [alertsEnabled, dueChores, permission]);

  function changeView(nextView: ChoreView) {
    setView(nextView);
    try { profileLocalStorage().setItem(CHORE_VIEW_STORAGE_KEY, nextView); } catch { /* no-op */ }
  }

  async function enableAlerts() {
    const result = await ensureNotificationPermission();
    setPermission(result);
    if (result === "granted") {
      setAlertsEnabled(true);
      try { profileLocalStorage().setItem(CHORE_ALERTS_STORAGE_KEY, "1"); } catch { /* no-op */ }
      setMessage("Chore alerts are on for the active profile.");
    } else if (result === "denied") {
      setMessage("Notifications are blocked in your browser or system settings.");
    } else {
      setMessage("This browser could not enable chore notifications.");
    }
  }

  function muteAlerts() {
    setAlertsEnabled(false);
    try { profileLocalStorage().setItem(CHORE_ALERTS_STORAGE_KEY, "0"); } catch { /* no-op */ }
    setMessage("Chore alerts are muted on this device.");
  }

  return {
    activeProfileId,
    view,
    changeView,
    dueChores,
    alertOn: alertsEnabled && permission === "granted",
    enableAlerts,
    muteAlerts,
  };
}
