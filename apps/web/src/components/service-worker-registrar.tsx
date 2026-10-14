"use client";

/**
 * Registers offline worker and retires push subscriptions; never request notifications.
 * See root AGENTS.md and docs/CURRENT_PRODUCT_CONTRACT.md for the full contract.
 */

import { useEffect } from "react";

// One-time migration: disconnect legacy push endpoints and dismiss old notices.
export async function retireLifeOSNotifications(registration: ServiceWorkerRegistration): Promise<void> {
  const subscription = await registration.pushManager?.getSubscription().catch(() => null);
  if (subscription) await subscription.unsubscribe().catch(() => false);
  const notifications = await (registration.getNotifications?.().catch(() => []) ?? []);
  for (const notification of notifications) notification.close();
}

export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
    // Register once, not on each focus/pageshow. Avoid forced reloads during normal use.
    void navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" })
      .then(retireLifeOSNotifications)
      .catch(() => undefined);
  }, []);
  return null;
}
