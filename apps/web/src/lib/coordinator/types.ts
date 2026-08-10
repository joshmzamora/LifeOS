import type { AtomicLifeOSIntent, ClarificationQuestion, LifeOSCommand } from "@lifeos/commands";

export type CoordinatorIntentKind =
  | "create_task"
  | "create_event"
  | "replan_schedule"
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
  dateHint?: "today" | "tomorrow" | "tonight" | "afternoon";
  notBefore?: string;
  confidence: number;
}

export interface BrowserModelSettings {
  mode: "deterministic" | "openai_compatible";
  providerName: string;
  endpoint: string;
  model: string;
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
    }
  | {
      kind: "clarification";
      summary: string;
      questions: ClarificationQuestion[];
      adapter: string;
    };

export interface BrowserCommandAdapter {
  readonly id: string;
  interpret(text: string, context: string, signal?: AbortSignal): Promise<CoordinatorUnderstanding>;
}
