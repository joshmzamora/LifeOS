"use client";

import type { ExecutionRecord, Task } from "@lifeos/core";
import { useCallback, useEffect, useState } from "react";
import {
  fetchExecutionRecords,
  mergeBlockExecutionRecords,
  requestExecutionAction,
} from "@/lib/execution/execution-client";
import type { ExecutionAction } from "@/worker/execution-orchestration";

export interface LifeOSExecutionState {
  records: ExecutionRecord[];
  loading: boolean;
  actingBlockId: string | null;
  error: string | null;
  execute(plannedBlockId: string, action: ExecutionAction, actualMinutes?: number): Promise<Task | undefined>;
  refresh(): Promise<void>;
}

export function useLifeOSExecution(userId: string): LifeOSExecutionState {
  const [records, setRecords] = useState<ExecutionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [actingBlockId, setActingBlockId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchExecutionRecords()
      .then((next) => {
        if (!cancelled) {
          setRecords(next);
          setError(null);
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : "Execution state could not be loaded.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [userId]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setRecords(await fetchExecutionRecords());
      setError(null);
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : "Execution state could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  const execute = useCallback(async (
    plannedBlockId: string,
    action: ExecutionAction,
    actualMinutes?: number,
  ) => {
    setActingBlockId(plannedBlockId);
    setError(null);
    try {
      const result = await requestExecutionAction(plannedBlockId, action, actualMinutes);
      setRecords((current) => mergeBlockExecutionRecords(current, plannedBlockId, result.records));
      return result.task;
    } catch (caught: unknown) {
      const message = caught instanceof Error ? caught.message : "Execution update failed.";
      setError(message);
      throw caught;
    } finally {
      setActingBlockId(null);
    }
  }, []);

  return { records, loading, actingBlockId, error, execute, refresh };
}
