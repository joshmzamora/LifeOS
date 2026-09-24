"use client";

import { useEffect } from "react";
import { reconcileBrowserPushSubscription } from "@/lib/notifications/notification-client";

interface ServiceWorkerReconciliationTargets {
  serviceWorker: Pick<ServiceWorkerContainer, "addEventListener" | "removeEventListener" | "register">;
  documentTarget: Pick<Document, "addEventListener" | "removeEventListener" | "visibilityState">;
  windowTarget: Pick<Window, "addEventListener" | "removeEventListener">;
  reconcile(): Promise<unknown>;
}

export function installServiceWorkerReconciliation({
  serviceWorker,
  documentTarget,
  windowTarget,
  reconcile,
}: ServiceWorkerReconciliationTargets): () => void {
  let stopped = false;
  let reconciling = false;
  let rerunRequested = false;

  const requestReconciliation = () => {
    if (stopped) return;
    if (reconciling) {
      rerunRequested = true;
      return;
    }
    reconciling = true;
    void serviceWorker.register("/sw.js", { updateViaCache: "none" })
      .then(async (registration) => {
        try {
          await registration.update?.();
        } catch {
          // The current worker remains usable when an update check is offline.
        }
        return reconcile();
      })
      .catch(() => {
        // Settings exposes the authoritative delivery health and reconnect action.
      })
      .finally(() => {
        reconciling = false;
        if (rerunRequested) {
          rerunRequested = false;
          requestReconciliation();
        }
      });
  };
  const repairSubscription = (event: MessageEvent) => {
    if (event.data?.type === "lifeos-push-subscription-changed") requestReconciliation();
  };
  const reconcileWhenVisible = () => {
    if (documentTarget.visibilityState === "visible") requestReconciliation();
  };
  const reconcileOnPageShow = () => requestReconciliation();

  serviceWorker.addEventListener("message", repairSubscription);
  documentTarget.addEventListener("visibilitychange", reconcileWhenVisible);
  windowTarget.addEventListener("pageshow", reconcileOnPageShow);
  requestReconciliation();

  return () => {
    stopped = true;
    serviceWorker.removeEventListener("message", repairSubscription);
    documentTarget.removeEventListener("visibilitychange", reconcileWhenVisible);
    windowTarget.removeEventListener("pageshow", reconcileOnPageShow);
  };
}

export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;

    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloadingForUpdate = false;
    const reloadOnWorkerUpdate = () => {
      if (!hadController || reloadingForUpdate) return;
      reloadingForUpdate = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener("controllerchange", reloadOnWorkerUpdate);
    const cleanup = installServiceWorkerReconciliation({
      serviceWorker: navigator.serviceWorker,
      documentTarget: document,
      windowTarget: window,
      reconcile: reconcileBrowserPushSubscription,
    });

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", reloadOnWorkerUpdate);
      cleanup();
    };
  }, []);

  return null;
}
