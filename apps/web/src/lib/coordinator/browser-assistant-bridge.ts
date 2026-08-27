import { z } from "zod";
import type { CoordinatorUnderstanding } from "./types";

export type BrowserAssistantProvider = "chatgpt" | "gemini" | "claude" | "copilot" | "perplexity";

export const BROWSER_ASSISTANT_NAMES: Record<BrowserAssistantProvider, string> = {
  chatgpt: "ChatGPT",
  gemini: "Gemini",
  claude: "Claude",
  copilot: "Copilot",
  perplexity: "Perplexity",
};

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
  dateHint: z.enum(["today", "tomorrow", "tonight", "morning", "afternoon", "evening"]).optional(),
  notBefore: z.string().optional(),
  confidence: z.number().min(0).max(1),
});

interface BrowserBridgeStatus {
  available: boolean;
  providers?: BrowserAssistantProvider[];
}

interface BrowserBridgeResponseMessage {
  source: "lifeos-browser-bridge";
  type: "response" | "error" | "pong";
  requestId: string;
  text?: string;
  message?: string;
  providers?: BrowserAssistantProvider[];
  automated?: boolean;
}

function hostnameFromEndpoint(endpoint: string): string | undefined {
  try {
    return new URL(endpoint).hostname.toLowerCase();
  } catch {
    return undefined;
  }
}

export function browserAssistantProviderFromEndpoint(endpoint: string): BrowserAssistantProvider | undefined {
  const hostname = hostnameFromEndpoint(endpoint.trim());
  if (!hostname) return undefined;
  if (hostname === "chatgpt.com" || hostname.endsWith(".chatgpt.com")) return "chatgpt";
  if (hostname === "gemini.google.com") return "gemini";
  if (hostname === "claude.ai" || hostname.endsWith(".claude.ai")) return "claude";
  if (hostname === "copilot.microsoft.com") return "copilot";
  if (hostname === "perplexity.ai" || hostname.endsWith(".perplexity.ai")) return "perplexity";
  return undefined;
}

export function parseBrowserAssistantResponse(text: string): CoordinatorUnderstanding {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim();
  const candidate = fenced ?? trimmed;

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start < 0 || end <= start) {
      throw new Error("The browser assistant did not return a JSON LifeOS interpretation.");
    }
    try {
      parsed = JSON.parse(candidate.slice(start, end + 1));
    } catch {
      throw new Error("The browser assistant response was not valid JSON. Ask it to return only the LifeOS JSON object, then copy the response again.");
    }
  }

  if (parsed && typeof parsed === "object" && "result" in parsed) {
    parsed = (parsed as { result: unknown }).result;
  }
  const validated = understandingSchema.safeParse(parsed);
  if (!validated.success) {
    throw new Error("The browser assistant response did not match LifeOS's safe command format. Copy the complete JSON response and try again.");
  }
  return validated.data;
}

function buildBrowserAssistantPrompt(text: string, context: string): string {
  return [
    "You are the natural-language interpreter for LifeOS. You do not change LifeOS data and you do not decide the schedule.",
    "Interpret the user's message using the supplied LifeOS context and return ONLY one JSON object. No markdown, explanation, or code fence.",
    "Allowed kind values: create_task, create_event, replan_schedule, clear_schedule_window, defer_work_session, skip_work_session, start_work_session, complete_work_session, what_now, unknown.",
    "JSON fields: kind, summary, title?, target?, due?, estimatedMinutes?, start?, end?, dateHint?, notBefore?, confidence.",
    "dateHint may only be today, tomorrow, tonight, morning, afternoon, or evening. confidence must be between 0 and 1.",
    "Never invent entity IDs, dates, times, durations, or completion state. Use target for a fuzzy item name. Choose unknown when essential intent is missing.",
    "LifeOS will resolve entities, ask follow-up questions, validate the command, plan deterministically, and require confirmation when needed.",
    "",
    "Current LifeOS context:",
    context,
    "",
    "User message:",
    text,
  ].join("\n");
}

function bridgeRequest<T>(
  type: "ping" | "interpret",
  payload: Record<string, unknown>,
  signal?: AbortSignal,
  timeoutMs = 10 * 60_000,
): Promise<T> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("The browser assistant bridge is only available in the LifeOS browser app."));
  }

  const requestId = crypto.randomUUID();
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timeout);
      signal?.removeEventListener("abort", onAbort);
      callback();
    };
    const onAbort = () => finish(() => reject(new DOMException("Browser assistant request cancelled.", "AbortError")));
    const onMessage = (event: MessageEvent<BrowserBridgeResponseMessage>) => {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || data.source !== "lifeos-browser-bridge" || data.requestId !== requestId) return;
      if (data.type === "error") {
        finish(() => reject(new Error(data.message || "The browser assistant bridge could not complete the request.")));
        return;
      }
      if (data.type === "pong") {
        finish(() => resolve({ available: true, providers: data.providers ?? [] } as T));
        return;
      }
      if (data.type === "response") finish(() => resolve(data.text as T));
    };
    const timeout = window.setTimeout(() => {
      finish(() => reject(new Error("The automated browser-assistant handoff timed out. Check the temporary assistant tab and use the bridge's copy/return fallback if the site changed.")));
    }, timeoutMs);

    window.addEventListener("message", onMessage);
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) {
      onAbort();
      return;
    }
    window.postMessage({
      source: "lifeos-web",
      type,
      requestId,
      ...payload,
    }, window.location.origin);
  });
}

export async function pingBrowserAssistantBridge(signal?: AbortSignal): Promise<BrowserBridgeStatus> {
  try {
    return await bridgeRequest<BrowserBridgeStatus>("ping", {}, signal, 2_500);
  } catch {
    return { available: false };
  }
}

export async function interpretWithBrowserAssistant(
  provider: BrowserAssistantProvider,
  text: string,
  context: string,
  signal?: AbortSignal,
): Promise<CoordinatorUnderstanding> {
  const prompt = buildBrowserAssistantPrompt(text, context);
  const response = await bridgeRequest<string>("interpret", { provider, prompt, automation: true }, signal);
  return parseBrowserAssistantResponse(response);
}

export async function askBrowserAssistant(
  provider: BrowserAssistantProvider,
  prompt: string,
  signal?: AbortSignal,
): Promise<string> {
  const wrappedPrompt = [
    "You are helping the user with a LifeOS note.",
    "Answer the request normally and accurately using the note context supplied below.",
    "For the browser handoff only, return exactly one JSON object with this shape:",
    '{"kind":"unknown","summary":"YOUR FULL ANSWER","confidence":1}',
    "Put your complete user-facing answer in summary. Escape newlines and quotes so the object is valid JSON. Do not add markdown outside the JSON object.",
    "",
    prompt,
  ].join("\n");
  const response = await bridgeRequest<string>("interpret", { provider, prompt: wrappedPrompt, automation: true }, signal);
  return parseBrowserAssistantResponse(response).summary;
}