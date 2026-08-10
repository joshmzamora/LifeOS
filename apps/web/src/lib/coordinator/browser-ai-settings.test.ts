import { describe, expect, it } from "vitest";
import {
  DEFAULT_BROWSER_MODEL_SETTINGS,
  loadBrowserModelApiKey,
  loadBrowserModelSettings,
  normalizeBrowserModelSettings,
  saveBrowserModelApiKey,
  saveBrowserModelSettings,
  validateBrowserModelSettings,
} from "./browser-ai-settings";
import type { BrowserModelSettings } from "./types";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    removeItem(key: string) {
      values.delete(key);
    },
  };
}

const connected: BrowserModelSettings = {
  mode: "openai_compatible",
  providerName: "  Personal model  ",
  endpoint: " https://models.example.test/v1/ ",
  model: "  general-model  ",
};

describe("browser coordinator settings", () => {
  it("defaults to the provider-free built-in interpreter", () => {
    expect(DEFAULT_BROWSER_MODEL_SETTINGS).toEqual({
      mode: "deterministic",
      providerName: "Connected model",
      endpoint: "",
      model: "",
    });
    expect(validateBrowserModelSettings(DEFAULT_BROWSER_MODEL_SETTINGS)).toEqual({ valid: true, issues: {} });
  });

  it("normalizes and persists replaceable endpoint settings without an API key", () => {
    const storage = memoryStorage();
    saveBrowserModelSettings(storage, connected);

    expect(loadBrowserModelSettings(storage)).toEqual({
      mode: "openai_compatible",
      providerName: "Personal model",
      endpoint: "https://models.example.test/v1",
      model: "general-model",
    });
    expect(storage.getItem("lifeos-browser-model-key-v1")).toBeNull();
  });

  it("requires a complete compatible connection before it can be selected", () => {
    expect(validateBrowserModelSettings({
      ...DEFAULT_BROWSER_MODEL_SETTINGS,
      mode: "openai_compatible",
    })).toMatchObject({
      valid: false,
      issues: { endpoint: expect.any(String), model: expect.any(String) },
    });

    expect(validateBrowserModelSettings({ ...connected, endpoint: "models.example.test" }).issues.endpoint)
      .toContain("including http:// or https://");
    expect(validateBrowserModelSettings({ ...connected, endpoint: "file:///model" }).issues.endpoint)
      .toContain("http:// or https://");
    expect(validateBrowserModelSettings(connected)).toEqual({ valid: true, issues: {} });
  });

  it("accepts supported signed-in assistant websites without an API model ID", () => {
    for (const endpoint of ["https://chatgpt.com", "https://gemini.google.com/app"]) {
      expect(validateBrowserModelSettings({
        mode: "openai_compatible",
        providerName: "Browser assistant",
        endpoint,
        model: "",
      })).toEqual({ valid: true, issues: {} });
    }
  });

  it("falls back safely when stored settings are damaged", () => {
    const storage = memoryStorage();
    storage.setItem("lifeos-browser-model-v1", "not-json");
    expect(loadBrowserModelSettings(storage)).toEqual(DEFAULT_BROWSER_MODEL_SETTINGS);

    storage.setItem("lifeos-browser-model-v1", JSON.stringify({ mode: "unknown", endpoint: "javascript:alert(1)" }));
    expect(loadBrowserModelSettings(storage).mode).toBe("deterministic");
  });

  it("keeps a model credential only in the supplied session store and removes it cleanly", () => {
    const session = memoryStorage();
    saveBrowserModelApiKey(session, "  secret  ");
    expect(loadBrowserModelApiKey(session)).toBe("secret");

    saveBrowserModelApiKey(session, "   ");
    expect(loadBrowserModelApiKey(session)).toBe("");
  });

  it("returns a fresh normalized object without changing canonical LifeOS state", () => {
    const normalized = normalizeBrowserModelSettings(connected);
    expect(normalized).not.toBe(connected);
    expect(connected.endpoint).toContain(" ");
    expect(normalized.endpoint).toBe("https://models.example.test/v1");
  });
});
