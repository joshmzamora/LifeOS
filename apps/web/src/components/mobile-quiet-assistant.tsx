"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { Sparkles } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  loadBrowserModelApiKey,
  loadBrowserModelSettings,
} from "@/lib/coordinator/browser-ai-settings";
import { OpenAICompatibleBrowserAdapter } from "@/lib/coordinator/browser-model-adapters";

type ItemKind = "event" | "task";

type Suggestion = {
  source: string;
  value: string;
};

function standaloneLifeOS(): boolean {
  return document.documentElement.dataset.lifeosStandalone === "true";
}

function standalonePhone(): boolean {
  return standaloneLifeOS() && window.matchMedia("(max-width: 720px)").matches;
}

function itemKind(sheet: HTMLElement): ItemKind {
  const heading = sheet.querySelector<HTMLElement>("#add-sheet-title")?.textContent?.toLowerCase() ?? "";
  return heading.includes("task") ? "task" : "event";
}

function isNewItemSheet(sheet: HTMLElement): boolean {
  const heading = sheet.querySelector<HTMLElement>("#add-sheet-title")?.textContent?.trim().toLowerCase() ?? "";
  return heading === "new event" || heading === "new task";
}

export function MobileQuietAssistant() {
  const [titleHost, setTitleHost] = useState<HTMLElement | null>(null);
  const [optionsHost, setOptionsHost] = useState<HTMLElement | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);
  const requestToken = useRef(0);

  const clearSheet = useCallback(() => {
    requestToken.current += 1;
    const current = sheetRef.current;
    if (current) {
      delete current.dataset.lifeosSimpleAdd;
      delete current.dataset.lifeosAdvancedOpen;
    }
    sheetRef.current = null;
    setTitleHost(null);
    setOptionsHost(null);
    setSuggestion(null);
    setAdvancedOpen(false);
  }, []);

  const sync = useCallback(() => {
    if (!standalonePhone()) {
      clearSheet();
      return;
    }

    const nextSheet = document.querySelector<HTMLElement>(".sheet-backdrop .add-sheet:has(#add-sheet-title)");
    if (!nextSheet || !isNewItemSheet(nextSheet)) {
      clearSheet();
      return;
    }

    if (sheetRef.current && sheetRef.current !== nextSheet) {
      requestToken.current += 1;
      delete sheetRef.current.dataset.lifeosSimpleAdd;
      delete sheetRef.current.dataset.lifeosAdvancedOpen;
      setSuggestion(null);
      setAdvancedOpen(false);
    }

    sheetRef.current = nextSheet;
    nextSheet.dataset.lifeosSimpleAdd = "true";

    const titleLabel = nextSheet.querySelector<HTMLElement>("label.field-title");
    setTitleHost(titleLabel);

    const form = nextSheet.querySelector<HTMLFormElement>("form.item-form");
    if (!form) {
      setOptionsHost(null);
      return;
    }

    let host = form.querySelector<HTMLElement>("[data-lifeos-more-options-host]");
    if (!host) {
      host = document.createElement("div");
      host.dataset.lifeosMoreOptionsHost = "true";
      const actions = form.querySelector<HTMLElement>(".form-actions");
      if (actions) form.insertBefore(host, actions);
      else form.appendChild(host);
    }
    setOptionsHost(host);
  }, [clearSheet]);

  useEffect(() => {
    if (!standaloneLifeOS()) return;
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    const media = window.matchMedia("(max-width: 720px)");
    media.addEventListener("change", sync);
    const frame = window.requestAnimationFrame(sync);
    return () => {
      requestToken.current += 1;
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      media.removeEventListener("change", sync);
      const current = sheetRef.current;
      if (current) {
        delete current.dataset.lifeosSimpleAdd;
        delete current.dataset.lifeosAdvancedOpen;
      }
      sheetRef.current = null;
    };
  }, [sync]);

  useEffect(() => {
    const current = sheetRef.current;
    if (!current) return;
    if (advancedOpen) current.dataset.lifeosAdvancedOpen = "true";
    else delete current.dataset.lifeosAdvancedOpen;
  }, [advancedOpen]);

  const requestSuggestion = useCallback(async (input: HTMLInputElement) => {
    const current = sheetRef.current;
    const source = input.value.trim();
    if (!current || source.length < 3) {
      setSuggestion(null);
      return;
    }

    const settings = loadBrowserModelSettings(profileLocalStorage());
    if (settings.mode !== "openai_compatible") {
      setSuggestion(null);
      return;
    }

    const token = ++requestToken.current;
    try {
      const adapter = new OpenAICompatibleBrowserAdapter(
        settings,
        loadBrowserModelApiKey(profileLocalStorage()),
      );
      const kind = itemKind(current);
      const result = await adapter.interpret(
        `Create a ${kind} called "${source}". Keep the title concise and polished. Do not add details the user did not provide.`,
        JSON.stringify({ suggestionOnly: true, requestedKind: kind }),
      );
      if (requestToken.current !== token || sheetRef.current !== current || !current.isConnected) return;
      const value = result.title?.trim();
      if (!value || value === source || input.value.trim() !== source) {
        setSuggestion(null);
        return;
      }
      setSuggestion({ source, value });
    } catch {
      if (requestToken.current === token && sheetRef.current === current && current.isConnected) setSuggestion(null);
    }
  }, []);

  useEffect(() => {
    const input = titleHost?.querySelector<HTMLInputElement>('input[name="title"]');
    if (!input) return;

    const onBlur = () => { void requestSuggestion(input); };
    const onInput = () => {
      if (suggestion && input.value.trim() !== suggestion.source) setSuggestion(null);
    };
    input.addEventListener("blur", onBlur);
    input.addEventListener("input", onInput);
    return () => {
      input.removeEventListener("blur", onBlur);
      input.removeEventListener("input", onInput);
    };
  }, [requestSuggestion, suggestion, titleHost]);

  const useSuggestion = () => {
    const current = sheetRef.current;
    if (!current || !suggestion) return;
    const input = current.querySelector<HTMLInputElement>('input[name="title"]');
    if (!input) return;
    input.value = suggestion.value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    setSuggestion(null);
    input.focus();
  };

  return (
    <>
      {titleHost && suggestion && createPortal(
        <button
          type="button"
          className="quiet-title-suggestion"
          onClick={useSuggestion}
          aria-label={`Use suggested name ${suggestion.value}`}
        >
          <Sparkles aria-hidden="true" size={14} />
          <span>Suggested name</span>
          <strong>{suggestion.value}</strong>
        </button>,
        titleHost,
      )}

      {optionsHost && createPortal(
        <button
          type="button"
          className="quiet-more-options"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((current) => !current)}
        >
          {advancedOpen ? "Fewer options" : "More options"}
        </button>,
        optionsHost,
      )}
    </>
  );
}
