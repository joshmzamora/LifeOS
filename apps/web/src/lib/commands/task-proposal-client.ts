import type {
  ApplyTaskProposalResponse,
  CreateTaskProposalRequest,
  TaskLifeChangeProposal,
  UndoChangeSetResponse,
} from "@lifeos/commands";
import type { TaskInput } from "@/lib/items/item-operations";
import { planningWindowForDate } from "@/lib/planning/plan-preview-client";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import { getWorkspaceId, WORKSPACE_HEADER } from "@/lib/storage/workspace";

export class LifeChangeRequestError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "LifeChangeRequestError";
  }
}

interface RequestOptions {
  fetcher?: typeof fetch;
  workspaceId?: string;
  signal?: AbortSignal;
}

async function post<T>(path: string, body: unknown, options: RequestOptions = {}): Promise<T> {
  const response = await (options.fetcher ?? fetch)(path, {
    method: "POST",
    cache: "no-store",
    signal: options.signal ?? AbortSignal.timeout(4_000),
    headers: {
      "content-type": "application/json",
      [WORKSPACE_HEADER]: options.workspaceId ?? getWorkspaceId(),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    let detail = `LifeOS proposal request failed with ${response.status}`;
    let code: string | undefined;
    try {
      const responseBody = (await response.json()) as { code?: unknown; error?: unknown };
      if (typeof responseBody.code === "string") code = responseBody.code;
      if (typeof responseBody.error === "string" && responseBody.error.trim()) {
        detail = responseBody.error;
      }
    } catch {
      // Keep the stable status-based fallback when the response body is unavailable.
    }
    throw new LifeChangeRequestError(detail, code, response.status);
  }
  return (await response.json()) as T;
}

export function requestTaskProposal(
  input: TaskInput,
  requestedOutcome: "capture" | "capture_and_schedule",
  selectedDate: Date,
  preferences: LifeOSPreferences,
  options: RequestOptions = {},
): Promise<TaskLifeChangeProposal> {
  const commandId = crypto.randomUUID();
  const request: CreateTaskProposalRequest = {
    command: {
      schemaVersion: 1,
      id: commandId,
      receivedAt: new Date().toISOString(),
      input: { modality: "form" },
      source: {
        clientId: "lifeos-web-form",
        clientKind: "lifeos_ui",
        implementation: "lifeos-web",
      },
    },
    interpretation: {
      schemaVersion: 1,
      commandId,
      summary: requestedOutcome === "capture_and_schedule"
        ? `Add “${input.title}” and find time for it.`
        : `Add “${input.title}” to LifeOS.`,
      intent: {
        kind: "create_task",
        values: input,
        requestedOutcome,
      },
      extracted: Object.entries(input)
        .filter(([, value]) => value !== undefined && value !== "")
        .map(([key, value]) => ({ path: `task.${key}`, value })),
      missing: [],
      clarifications: [],
    },
    planning: requestedOutcome === "capture_and_schedule"
      ? {
          window: planningWindowForDate(selectedDate),
          rules: {
            dayStartsAt: preferences.planningDayStart,
            dayEndsAt: preferences.planningDayEnd,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
          },
        }
      : undefined,
  };
  return post<TaskLifeChangeProposal>("/api/commands/task-proposals", request, options);
}

export function requestApplyTaskProposal(
  proposalId: string,
  options: RequestOptions = {},
): Promise<ApplyTaskProposalResponse> {
  return post<ApplyTaskProposalResponse>(
    `/api/proposals/${encodeURIComponent(proposalId)}/apply`,
    {},
    options,
  );
}

export function requestUndoChangeSet(
  changeSetId: string,
  options: RequestOptions = {},
): Promise<UndoChangeSetResponse> {
  return post<UndoChangeSetResponse>(
    `/api/change-sets/${encodeURIComponent(changeSetId)}/undo`,
    {},
    options,
  );
}
