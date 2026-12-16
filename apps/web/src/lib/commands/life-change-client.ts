import type {
  ApplyLifeChangeProposalResponse,
  AtomicLifeOSIntent,
  CreateLifeChangeProposalRequest,
  ExtractedValue,
  LifeChangeProposal,
  LifeOSCommand,
  UndoChangeSetResponse,
} from "@lifeos/commands";
import { currentOrLaterDay } from "@/lib/items/item-form-defaults";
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

export interface RequestOptions {
  fetcher?: typeof fetch;
  workspaceId?: string;
  signal?: AbortSignal;
}

function isConnectionFailure(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  if (error instanceof DOMException) {
    return error.name === "AbortError" || error.name === "TimeoutError" || error.name === "NetworkError";
  }
  if (error instanceof Error) {
    return error.name === "AbortError" || error.name === "TimeoutError" || error.name === "NetworkError";
  }
  return false;
}

async function post<T>(path: string, body: unknown, options: RequestOptions = {}): Promise<T> {
  let response: Response;
  try {
    response = await (options.fetcher ?? fetch)(path, {
      method: "POST",
      cache: "no-store",
      signal: options.signal ?? AbortSignal.timeout(4_000),
      headers: {
        "content-type": "application/json",
        [WORKSPACE_HEADER]: options.workspaceId ?? getWorkspaceId(),
      },
      body: JSON.stringify(body),
    });
  } catch (error) {
    if (isConnectionFailure(error)) {
      throw new LifeChangeRequestError(
        "LifeOS can’t reach your workspace. Keep this review open and try again when you reconnect.",
        "connection_unavailable",
      );
    }
    throw error;
  }
  if (!response.ok) {
    let detail = `LifeOS proposal request failed with ${response.status}`;
    let code: string | undefined;
    try {
      const responseBody = (await response.json()) as { code?: unknown; error?: unknown };
      if (typeof responseBody.code === "string") code = responseBody.code;
      if (typeof responseBody.error === "string" && responseBody.error.trim()) detail = responseBody.error;
    } catch {
      // Keep the stable status fallback when the response body is unavailable.
    }
    throw new LifeChangeRequestError(detail, code, response.status);
  }
  return (await response.json()) as T;
}

function extractedValues(intent: AtomicLifeOSIntent): ExtractedValue[] {
  const root = intent.kind.replace(/^create_|^update_/, "").replace("_schedule", "");
  return Object.entries(intent)
    .filter(([key, value]) => key !== "kind" && value !== undefined && value !== "")
    .map(([key, value]) => ({ path: `${root}.${key}`, value }));
}

export function reviewSummaryForIntent(intent: AtomicLifeOSIntent, fallback: string): string {
  if (
    intent.kind !== "create_event" ||
    !intent.event.title ||
    !intent.event.start ||
    !intent.event.end
  ) return fallback;

  const start = new Date(intent.event.start);
  const end = new Date(intent.event.end);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return fallback;

  const startLabel = start.toLocaleString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const endLabel = end.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return `Add ${intent.event.title} · ${startLabel}–${endLabel}.`;
}

/** Forms leave an emptied field undefined, which JSON drops. Send null so it is cleared. */
function withClearedFields(intent: AtomicLifeOSIntent): AtomicLifeOSIntent {
  if (intent.kind !== "update_task" && intent.kind !== "update_event" && intent.kind !== "update_routine") return intent;
  const patch = Object.fromEntries(Object.entries(intent.patch).map(([field, value]) => [field, value ?? null]));
  return { ...intent, patch } as AtomicLifeOSIntent;
}

export function createManualCommand(
  intent: AtomicLifeOSIntent,
  summary: string,
  options: { id?: string; receivedAt?: string } = {},
): LifeOSCommand {
  return {
    schemaVersion: 1,
    id: options.id ?? crypto.randomUUID(),
    receivedAt: options.receivedAt ?? new Date().toISOString(),
    input: { modality: "form" },
    source: {
      clientId: "lifeos-web-form",
      clientKind: "lifeos_ui",
      implementation: "lifeos-web",
    },
    intent: withClearedFields(intent),
    interpretation: {
      summary: reviewSummaryForIntent(intent, summary),
      extracted: extractedValues(intent),
      missing: [],
      clarifications: [],
    },
  };
}

export function requestLifeChangeProposal(
  command: LifeOSCommand,
  options: RequestOptions = {},
): Promise<LifeChangeProposal> {
  const request: CreateLifeChangeProposalRequest = { command };
  return post<LifeChangeProposal>("/api/commands/proposals", request, options);
}

export function requestManualProposal(
  intent: AtomicLifeOSIntent,
  summary: string,
  options: RequestOptions = {},
): Promise<LifeChangeProposal> {
  return requestLifeChangeProposal(createManualCommand(intent, summary), options);
}

export function requestTaskProposal(
  input: TaskInput,
  requestedOutcome: "capture" | "capture_and_schedule",
  selectedDate: Date,
  preferences: LifeOSPreferences,
  options: RequestOptions = {},
): Promise<LifeChangeProposal> {
  const intent: AtomicLifeOSIntent = {
    kind: "create_task",
    task: input,
    ...(requestedOutcome === "capture_and_schedule"
      ? {
          schedule: {
            window: planningWindowForDate(currentOrLaterDay(selectedDate)),
            rules: {
              dayStartsAt: preferences.planningDayStart,
              dayEndsAt: preferences.planningDayEnd,
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
            },
          },
        }
      : {}),
  };
  return requestManualProposal(
    intent,
    requestedOutcome === "capture_and_schedule"
      ? `Add “${input.title}” and find time for it.`
      : `Add “${input.title}” to LifeOS.`,
    options,
  );
}

export function requestApplyLifeChangeProposal(
  proposalId: string,
  options: RequestOptions = {},
): Promise<ApplyLifeChangeProposalResponse> {
  return post<ApplyLifeChangeProposalResponse>(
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
