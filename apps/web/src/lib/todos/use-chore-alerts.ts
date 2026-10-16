"use client";

import { useEffect, useState } from "react";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { normalizeChoreView, type ChoreAssignee, type ChoreView } from "@/lib/todos/chore-model";

const CHORE_VIEW_STORAGE_KEY = "lifeos.chores.view.v1";

// Filtering stays local and immediate. LifeOS no longer requests notification permission.
export function useChoreView() {
  const [activeProfileId, setActiveProfileId] = useState<ChoreAssignee>("josh");
  const [view, setView] = useState<ChoreView>("mine");

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        setActiveProfileId((resolvePersonalProfile(profileLocalStorage())?.id as ChoreAssignee | undefined) ?? "josh");
        setView(normalizeChoreView(profileLocalStorage().getItem(CHORE_VIEW_STORAGE_KEY)) ?? "mine");
      } catch {
        setActiveProfileId("josh");
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  function changeView(nextView: ChoreView) {
    setView(nextView);
    try { profileLocalStorage().setItem(CHORE_VIEW_STORAGE_KEY, nextView); } catch { /* Optional preference. */ }
  }

  return { activeProfileId, view, changeView };
}
