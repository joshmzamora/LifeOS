import type { ExecutionRecord, Task } from "@lifeos/core";
import type { ExecutionAction } from "@/worker/execution-orchestration";

export interface ExecutionResponse {
  record: ExecutionRecord;
  records: ExecutionRecord[];
  task?: Task;
  idempotent: boolean;
}

export function mergeBlockExecutionRecords(
  current: ExecutionRecord[],
  plannedBlockId: string,
  replacement: ExecutionRecord[],
): ExecutionRecord[] {
  return [
    ...current.filter((record) => record.plannedBlockId !== plannedBlockId),
    ...replacement,
  ].sort((left, right) => Date.parse(left.recordedAt) - Date.parse(right.recordedAt) || left.id.localeCompare(right.id));
}

async function errorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const payload = (await response.json()) as { error?: unknown };
    return typeof payload.error === "string" ? payload.error : fallback;
  } catch {
    return fallback;
  }
}

export async function fetchExecutionRecords(fetchImpl: typeof fetch = fetch): Promise<ExecutionRecord[]> {
  const response = await fetchImpl("/api/execution", { cache: "no-store" });
  if (!response.ok) throw new Error(await errorMessage(response, "Execution state could not be loaded."));
  const payload = (await response.json()) as { records?: unknown };
  if (!Array.isArray(payload.records)) throw new Error("Invalid execution response");
  return payload.records as ExecutionRecord[];
}

export async function requestExecutionAction(
  plannedBlockId: string,
  action: ExecutionAction,
  actualMinutes?: number,
  fetchImpl: typeof fetch = fetch,
): Promise<ExecutionResponse> {
  const response = await fetchImpl("/api/execution", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ plannedBlockId, action, actualMinutes }),
  });
  if (!response.ok) throw new Error(await errorMessage(response, "Execution update failed."));
  const payload = (await response.json()) as Partial<ExecutionResponse>;
  if (!payload.record || !Array.isArray(payload.records)) throw new Error("Invalid execution response");
  return payload as ExecutionResponse;
}
