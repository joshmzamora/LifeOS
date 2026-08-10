import type { BrowserModelSettings } from "./types";

const SETTINGS_KEY = "lifeos-browser-model-v1";
const API_KEY = "lifeos-browser-model-key-v1";

export const DEFAULT_BROWSER_MODEL_SETTINGS: BrowserModelSettings = {
  mode: "deterministic",
  providerName: "Local rules",
  endpoint: "http://localhost:11434/v1",
  model: "",
};

export function loadBrowserModelSettings(storage: Pick<Storage, "getItem">): BrowserModelSettings {
  try {
    const parsed = JSON.parse(storage.getItem(SETTINGS_KEY) ?? "null") as Partial<BrowserModelSettings> | null;
    if (!parsed) return DEFAULT_BROWSER_MODEL_SETTINGS;
    return {
      mode: parsed.mode === "openai_compatible" ? "openai_compatible" : "deterministic",
      providerName: parsed.providerName?.trim() || DEFAULT_BROWSER_MODEL_SETTINGS.providerName,
      endpoint: parsed.endpoint?.trim() || DEFAULT_BROWSER_MODEL_SETTINGS.endpoint,
      model: parsed.model?.trim() || "",
    };
  } catch {
    return DEFAULT_BROWSER_MODEL_SETTINGS;
  }
}

export function saveBrowserModelSettings(
  storage: Pick<Storage, "setItem">,
  settings: BrowserModelSettings,
): void {
  storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function loadBrowserModelApiKey(storage: Pick<Storage, "getItem">): string {
  return storage.getItem(API_KEY) ?? "";
}

export function saveBrowserModelApiKey(storage: Pick<Storage, "setItem" | "removeItem">, value: string): void {
  if (value.trim()) storage.setItem(API_KEY, value.trim());
  else storage.removeItem(API_KEY);
}
