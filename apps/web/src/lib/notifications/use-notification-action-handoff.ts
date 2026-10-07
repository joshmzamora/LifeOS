"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LifeChangeProposal } from "@lifeos/commands";
import type { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import { handleNotificationAction } from "@/lib/notifications/notification-action-handler";
import {
  clearNotificationActionHandoff,
  notificationActionSignature,
  parseNotificationActionHandoff,
  type NotificationActionHandoff,
} from "@/lib/notifications/notification-actions";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";

interface UseNotificationActionHandoffInput {
  ready: boolean;
  preferences: LifeOSPreferences;
  refreshStore: ReturnType<typeof useLifeOSStore>["refresh"];
  proposeStoreCommand: ReturnType<typeof useLifeOSStore>["proposeCommand"];
  applyStoreProposal: ReturnType<typeof useLifeOSStore>["applyLifeChangeProposal"];
  onSessionDate(date: Date): void;
  onOpenWeek(): void;
  onError(message: string | null): void;
}

export function useNotificationActionHandoff({
  ready,
  preferences,
  refreshStore,
  proposeStoreCommand,
  applyStoreProposal,
  onSessionDate,
  onOpenWeek,
  onError,
}: UseNotificationActionHandoffInput) {
  const [notificationProposal, setNotificationProposal] = useState<LifeChangeProposal | null>(null);
  const [notificationProposalBusy, setNotificationProposalBusy] = useState(false);
  const handledActions = useRef(new Set<string>());

  const consumeNotificationAction = useCallback(async (handoff: NotificationActionHandoff) => {
    const signature = notificationActionSignature(handoff);
    if (handledActions.current.has(signature)) return;
    handledActions.current.add(signature);
    onError(null);

    try {
      const snapshot = await refreshStore();
      if (!snapshot) throw new Error("LifeOS could not refresh the current schedule for this notification.");
      const outcome = await handleNotificationAction(handoff, {
        snapshot,
        preferences,
        propose: proposeStoreCommand,
        apply: applyStoreProposal,
      });
      if (outcome.session) onSessionDate(new Date(outcome.session.plannedStart));
      onOpenWeek();
      if (outcome.kind === "review") setNotificationProposal(outcome.proposal);
    } catch (error) {
      handledActions.current.delete(signature);
      await refreshStore();
      onError(error instanceof Error ? error.message : "LifeOS could not handle that notification action.");
      onOpenWeek();
    }
  }, [
    applyStoreProposal,
    onError,
    onOpenWeek,
    onSessionDate,
    preferences,
    proposeStoreCommand,
    refreshStore,
  ]);

  useEffect(() => {
    if (!ready) return;
    let initialFrame: number | undefined;
    const initial = parseNotificationActionHandoff(new URL(window.location.href));
    if (initial) {
      const url = clearNotificationActionHandoff(new URL(window.location.href));
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      initialFrame = window.requestAnimationFrame(() => void consumeNotificationAction(initial));
    }

    const receive = (event: MessageEvent<unknown>) => {
      const handoff = parseNotificationActionHandoff(event.data);
      if (handoff) void consumeNotificationAction(handoff);
    };
    navigator.serviceWorker?.addEventListener("message", receive);
    return () => {
      if (initialFrame !== undefined) window.cancelAnimationFrame(initialFrame);
      navigator.serviceWorker?.removeEventListener("message", receive);
    };
  }, [consumeNotificationAction, ready]);

  const cancelNotificationProposal = useCallback(() => {
    setNotificationProposal(null);
  }, []);

  const applyNotificationProposal = useCallback(async () => {
    if (!notificationProposal) return;
    setNotificationProposalBusy(true);
    onError(null);
    try {
      await applyStoreProposal(notificationProposal.id);
      setNotificationProposal(null);
    } catch (error) {
      await refreshStore();
      setNotificationProposal(null);
      onError(error instanceof Error ? error.message : "LifeOS could not apply that notification proposal.");
    } finally {
      setNotificationProposalBusy(false);
    }
  }, [applyStoreProposal, notificationProposal, onError, refreshStore]);

  return {
    notificationProposal,
    notificationProposalBusy,
    cancelNotificationProposal,
    applyNotificationProposal,
  };
}
