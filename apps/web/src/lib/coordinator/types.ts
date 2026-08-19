import type { AtomicLifeOSIntent, ClarificationQuestion, LifeOSCommand } from "@lifeos/commands";

export type CoordinatorIntentKind =
  | "create_task"
  | "create_event"
  | "replan_schedule"
  | "clear_schedule_window"
  | "defer_work_session"
  | "skip_work_session"
  | "start_work_session"
  | "complete_work_session"
  | "what_now"
  | "unknown";

export interface CoordinatorUnderstanding {
  kind: CoordinatorIntentKind;
  summary: string;
  title?: string;
  target?: string;
  due?: string;
  estimatedMinutes?: number;
  start?: string;
  end?: string;
  notes?: string;
  optionalDetailsResolved?: boolean;
  dateHint?: "today" | "tomorrow" | "tonight" | "morning" | "afternoon" | "evening";
  notBefore?: string;
  confidence: number;
}

export interface BrowserModelSettings {
  mode: "deterministic" | "openai_compatible";
  providerName: string;
  endpoint: string;
  model: string;
}

export interface CoordinatorPendingClarification {
  conversationId: string;
  originalText: string;
  understanding: CoordinatorUnderstanding;
}

export type CoordinatorResult =
  | {
      kind: "command";
      command: LifeOSCommand;
      intent: AtomicLifeOSIntent;
      adapter: string;
    }
  | {
      kind: "answer";
      title: string;
      message: string;
      adapter: string;
      referencedWorkSessionId?: string;
    }
  | {
      kind: "clarification";
      summary: string;
      questions: ClarificationQuestion[];
      adapter: string;
      pending: CoordinatorPendingClarification;
    };

export interface BrowserCommandAdapter {
  readonly id: string;
  interpret(text: string, context: string, signal?: AbortSignal): Promise<CoordinatorUnderstanding>;
}
