import { browserAssistantProviderFromEndpoint } from "./browser-assistant-bridge";
import type { BrowserModelSettings } from "./types";

const SETTINGS_KEY = "lifeos-browser-model-v1";
const API_KEY = "lifeos-browser-model-key-v1";

export const DEFAULT_BROWSER_MODEL_SETTINGS: BrowserModelSettings = {
  mode: "deterministic",
  providerName: "Connected model",
  endpoint: "",
  model: "",
};

export type BrowserModelSettingsIssue = "endpoint" | "model";

export interface BrowserModelSettingsValidation {
  valid: boolean;
  issues: Partial<Record<BrowserModelSettingsIssue, string>>;
}

export function normalizeBrowserModelSettings(settings: BrowserModelSettings): BrowserModelSettings {
  return {
    mode: settings.mode === "openai_compatible" ? "openai_compatible" : "deterministic",
    providerName: settings.providerName.trim() || DEFAULT_BROWSER_MODEL_SETTINGS.providerName,
    endpoint: settings.endpoint.trim().replace(/\/$/, ""),
    model: settings.model.trim(),
  };
}

export function validateBrowserModelSettings(settings: BrowserModelSettings): BrowserModelSettingsValidation {
  if (settings.mode === "deterministic") return { valid: true, issues: {} };

  const normalized = normalizeBrowserModelSettings(settings);
  const issues: BrowserModelSettingsValidation["issues"] = {};
  const browserAssistant = browserAssistantProviderFromEndpoint(normalized.endpoint);
  if (!normalized.endpoint) {
    issues.endpoint = "Enter a model endpoint or a supported assistant website such as https://chatgpt.com or https://gemini.google.com.";
  } else {
    try {
      const endpoint = new URL(normalized.endpoint);
      if (endpoint.protocol !== "http:" && endpoint.protocol !== "https:") {
        issues.endpoint = "Use an http:// or https:// address.";
      }
    } catch {
      issues.endpoint = "Enter a complete address, including http:// or https://.";
    }
  }
  if (!browserAssistant && !normalized.model) {
    issues.model = "Enter the model name or ID supplied by your model service.";
  }

  return { valid: Object.keys(issues).length === 0, issues };
}

export function loadBrowserModelSettings(storage: Pick<Storage, "getItem">): BrowserModelSettings {
  try {
    const parsed = JSON.parse(storage.getItem(SETTINGS_KEY) ?? "null") as Partial<BrowserModelSettings> | null;
    if (!parsed) return DEFAULT_BROWSER_MODEL_SETTINGS;
    return normalizeBrowserModelSettings({
      mode: parsed.mode === "openai_compatible" ? "openai_compatible" : "deterministic",
      providerName: parsed.providerName?.trim() || DEFAULT_BROWSER_MODEL_SETTINGS.providerName,
      endpoint: parsed.endpoint?.trim() || DEFAULT_BROWSER_MODEL_SETTINGS.endpoint,
      model: parsed.model?.trim() || "",
    });
  } catch {
    return DEFAULT_BROWSER_MODEL_SETTINGS;
  }
}

export function saveBrowserModelSettings(
  storage: Pick<Storage, "setItem">,
  settings: BrowserModelSettings,
): void {
  storage.setItem(SETTINGS_KEY, JSON.stringify(normalizeBrowserModelSettings(settings)));
}

export function loadBrowserModelApiKey(storage: Pick<Storage, "getItem">): string {
  return storage.getItem(API_KEY) ?? "";
}

export function saveBrowserModelApiKey(storage: Pick<Storage, "setItem" | "removeItem">, value: string): void {
  if (value.trim()) storage.setItem(API_KEY, value.trim());
  else storage.removeItem(API_KEY);
}
