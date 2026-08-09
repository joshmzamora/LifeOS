"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchCurrentPlan, requestReplan } from "@/lib/plan/plan-client";
import type { PersistedPlanView } from "@/lib/plan/today-execution";

export interface LifeOSPlanState {
  plan: PersistedPlanView | null;
  loading: boolean;
  replanning: boolean;
  error: string | null;
  replan(): Promise<void>;
  refresh(): Promise<void>;
}

export function useLifeOSPlan(userId: string): LifeOSPlanState {
  const [plan, setPlan] = useState<PersistedPlanView | null>(null);
  const [loading, setLoading] = useState(true);
  const [replanning, setReplanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchCurrentPlan()
      .then((next) => {
        if (!cancelled) {
          setPlan(next);
          setError(null);
        }
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setError(caught instanceof Error ? caught.message : "Your current plan could not be loaded.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [userId]);

  const refresh = useCallback(async () => {
    try {
      setPlan(await fetchCurrentPlan());
      setError(null);
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : "Your current plan could not be refreshed.");
    }
  }, []);

  const replan = useCallback(async () => {
    setReplanning(true);
    setError(null);
    try {
      setPlan(await requestReplan());
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : "LifeOS could not regenerate your plan.");
    } finally {
      setReplanning(false);
    }
  }, []);

  return { plan, loading, replanning, error, replan, refresh };
}
