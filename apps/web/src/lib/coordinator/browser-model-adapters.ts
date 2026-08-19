import { z } from "zod";
import {
  BROWSER_ASSISTANT_NAMES,
  browserAssistantProviderFromEndpoint,
  interpretWithBrowserAssistant,
  pingBrowserAssistantBridge,
} from "./browser-assistant-bridge";
import type { BrowserCommandAdapter, BrowserModelSettings, CoordinatorUnderstanding } from "./types";

const understandingSchema = z.object({
  kind: z.enum([
    "create_task",
    "create_event",
    "replan_schedule",
    "clear_schedule_window",
    "defer_work_session",
    "skip_work_session",
    "start_work_session",
    "complete_work_session",
    "what_now",
    "unknown",
  ]),
  summary: z.string(),
  title: z.string().optional(),
  target: z.string().optional(),
  due: z.string().optional(),
  estimatedMinutes: z.number().int().positive().optional(),
  start: z.string().optional(),
  end: z.string().optional(),
  notes: z.string().optional(),
  optionalDetailsResolved: z.boolean().optional(),
  dateHint: z.enum(["today", "tomorrow", "tonight", "morning", "afternoon", "evening"]).optional(),
  notBefore: z.string().optional(),
  confidence: z.number().min(0).max(1),
});

export class OpenAICompatibleBrowserAdapter implements BrowserCommandAdapter {
  readonly id: string;

  constructor(
    private readonly settings: BrowserModelSettings,
    private readonly apiKey: string,
  ) {
    const browserAssistant = browserAssistantProviderFromEndpoint(settings.endpoint);
    this.id = browserAssistant
      ? `browser-assistant:${browserAssistant}`
      : `browser:${settings.providerName || "openai-compatible"}`;
  }

  async interpret(text: string, context: string, signal?: AbortSignal): Promise<CoordinatorUnderstanding> {
    const browserAssistant = browserAssistantProviderFromEndpoint(this.settings.endpoint);
    if (browserAssistant) {
      if (context.includes('"connectionCheck":true')) {
        const bridge = await pingBrowserAssistantBridge(signal);
        if (!bridge.available) {
          throw new Error("LifeOS Browser Bridge is not installed or enabled in this browser.");
        }
        return {
          kind: "unknown",
          summary: `${BROWSER_ASSISTANT_NAMES[browserAssistant]} is ready through LifeOS Browser Bridge.`,
          confidence: 1,
        };
      }
      return interpretWithBrowserAssistant(browserAssistant, text, context, signal);
    }

    if (!this.settings.endpoint.trim() || !this.settings.model.trim()) {
      throw new Error("A compatible endpoint and model are required.");
    }
    const [{ createOpenAICompatible }, { generateText, Output }] = await Promise.all([
      import("@ai-sdk/openai-compatible"),
      import("ai"),
    ]);
    const provider = createOpenAICompatible({
      name: this.settings.providerName || "lifeos-browser-model",
      baseURL: this.settings.endpoint.replace(/\/$/, ""),
      ...(this.apiKey ? { apiKey: this.apiKey } : {}),
    });
    const result = await generateText({
      model: provider.chatModel(this.settings.model),
      output: Output.object({ schema: understandingSchema }),
      abortSignal: signal,
      system: [
        "You interpret one user message for LifeOS. Return only the requested typed structure.",
        "Never invent entity IDs, times, dates, durations, notes, or completion state.",
        "Use target for fuzzy entity names. Use ISO timestamps only when the user stated enough information.",
        "Use clear_schedule_window when the user wants scheduled work removed from a named period, such as make Friday night free or move the rest of tonight.",
        "When pendingUnderstanding is present, treat the user message as its follow-up answer and preserve already understood fields.",
        "Choose unknown when essential intent is missing. LifeOS, not you, validates and schedules changes.",
      ].join(" "),
      prompt: `Current LifeOS context:\n${context}\n\nUser message:\n${text}`,
    });
    return result.output;
  }
}
