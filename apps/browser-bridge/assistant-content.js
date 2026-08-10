const PROVIDER_BY_HOST = {
  "chatgpt.com": "chatgpt",
  "gemini.google.com": "gemini",
  "claude.ai": "claude",
  "copilot.microsoft.com": "copilot",
  "www.perplexity.ai": "perplexity",
  "perplexity.ai": "perplexity",
};

const PROVIDER_CONFIG = {
  chatgpt: {
    composer: [
      "#prompt-textarea",
      "textarea[placeholder*='Message']",
      "div[contenteditable='true'][data-virtualkeyboard='true']",
      "div[contenteditable='true']",
    ],
    send: [
      "button[data-testid='send-button']",
      "button[aria-label*='Send prompt' i]",
      "button[aria-label*='Send message' i]",
      "button[aria-label='Send']",
    ],
    response: [
      "[data-message-author-role='assistant']",
      "article[data-testid^='conversation-turn-'] [data-message-author-role='assistant']",
    ],
    busy: [
      "button[data-testid='stop-button']",
      "button[aria-label*='Stop generating' i]",
      "button[aria-label*='Stop response' i]",
    ],
  },
  gemini: {
    composer: [
      "rich-textarea .ql-editor[contenteditable='true']",
      "rich-textarea div[contenteditable='true']",
      "div[contenteditable='true'][aria-label*='prompt' i]",
      "div[contenteditable='true']",
    ],
    send: [
      "button.send-button",
      "button[aria-label*='Send message' i]",
      "button[aria-label='Send']",
      "button[mattooltip*='Send' i]",
    ],
    response: [
      "model-response",
      ".model-response-text",
      "message-content",
      ".response-content",
    ],
    busy: [
      "button[aria-label*='Stop response' i]",
      "button[aria-label*='Stop' i]",
    ],
  },
  claude: {
    composer: [
      "div[contenteditable='true'][data-testid*='composer']",
      "div[contenteditable='true'][aria-label*='message' i]",
      "div[contenteditable='true']",
      "textarea",
    ],
    send: [
      "button[data-testid*='send']",
      "button[aria-label*='Send message' i]",
      "button[aria-label*='Send' i]",
    ],
    response: [
      "[data-testid='assistant-message']",
      "[data-testid*='assistant-message']",
      ".font-claude-response",
    ],
    busy: [
      "button[aria-label*='Stop response' i]",
      "button[aria-label*='Stop' i]",
      "[data-is-streaming='true']",
    ],
  },
  copilot: {
    composer: [
      "textarea",
      "div[contenteditable='true'][aria-label*='message' i]",
      "div[contenteditable='true']",
    ],
    send: [
      "button[data-testid*='submit']",
      "button[aria-label*='Submit' i]",
      "button[aria-label*='Send' i]",
    ],
    response: [
      "cib-message-group[source='bot']",
      "[data-content='ai-message']",
      "[data-testid*='bot-message']",
    ],
    busy: [
      "button[aria-label*='Stop' i]",
      "[data-testid*='stop']",
    ],
  },
  perplexity: {
    composer: [
      "textarea[placeholder]",
      "div[contenteditable='true'][role='textbox']",
      "div[contenteditable='true']",
      "textarea",
    ],
    send: [
      "button[aria-label*='Submit' i]",
      "button[aria-label*='Send' i]",
      "button[data-testid*='submit']",
    ],
    response: [
      "[data-testid='answer']",
      "[data-testid*='answer']",
      ".prose",
    ],
    busy: [
      "button[aria-label*='Stop' i]",
      "[data-testid*='stop']",
    ],
  },
};

function providerForPage() {
  if (location.hostname.endsWith(".perplexity.ai")) return "perplexity";
  if (location.hostname.endsWith(".chatgpt.com")) return "chatgpt";
  if (location.hostname.endsWith(".claude.ai")) return "claude";
  return PROVIDER_BY_HOST[location.hostname];
}

const provider = providerForPage();
if (provider) chrome.runtime.sendMessage({ type: "lifeos:provider-ready", provider }, () => void chrome.runtime.lastError);

let activeRequest = null;
let overlay = null;
let automationToken = 0;

function deepRoots() {
  const roots = [document];
  for (let index = 0; index < roots.length; index += 1) {
    const root = roots[index];
    for (const element of root.querySelectorAll("*")) {
      if (element.shadowRoot) roots.push(element.shadowRoot);
    }
  }
  return roots;
}

function queryAllDeep(selector) {
  const found = [];
  for (const root of deepRoots()) {
    try {
      found.push(...root.querySelectorAll(selector));
    } catch {
      // Ignore selectors unsupported by a provider's current DOM.
    }
  }
  return found;
}

function visible(element) {
  if (!(element instanceof Element)) return false;
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  return rect.width > 30 && rect.height > 12 && style.visibility !== "hidden" && style.display !== "none";
}

function firstVisible(selectors) {
  for (const selector of selectors) {
    const match = queryAllDeep(selector).find(visible);
    if (match) return match;
  }
  return null;
}

function composerCandidates() {
  return PROVIDER_CONFIG[provider]?.composer ?? ["textarea", "div[contenteditable='true']"];
}

function findComposer() {
  const match = firstVisible(composerCandidates());
  if (!match) return null;
  if (match.closest?.("[data-lifeos-bridge-overlay='true']")) return null;
  return match;
}

function setNativeValue(element, value) {
  const prototype = element instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  if (setter) setter.call(element, value);
  else element.value = value;
}

function insertPrompt(prompt) {
  const composer = findComposer();
  if (!composer) return null;
  composer.focus();

  if (composer instanceof HTMLTextAreaElement || composer instanceof HTMLInputElement) {
    setNativeValue(composer, prompt);
    composer.dispatchEvent(new Event("input", { bubbles: true }));
    composer.dispatchEvent(new Event("change", { bubbles: true }));
    return composer;
  }

  if (composer instanceof HTMLElement && composer.isContentEditable) {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(composer);
    selection?.removeAllRanges();
    selection?.addRange(range);
    const inserted = document.execCommand("insertText", false, prompt);
    if (!inserted) {
      composer.textContent = prompt;
      composer.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: prompt }));
    }
    return composer;
  }

  return null;
}

async function copyPrompt(prompt) {
  await navigator.clipboard.writeText(prompt);
}

function normalizedText(element) {
  return (element?.innerText || element?.textContent || "").replace(/\u00a0/g, " ").trim();
}

function responseCandidates() {
  const selectors = PROVIDER_CONFIG[provider]?.response ?? [];
  const candidates = [];
  const seen = new Set();

  for (const selector of selectors) {
    for (const element of queryAllDeep(selector)) {
      if (!visible(element)) continue;
      const text = normalizedText(element);
      if (text.length < 2 || seen.has(text)) continue;
      seen.add(text);
      candidates.push({ element, text });
    }
  }

  return candidates;
}

function responseFingerprint() {
  return new Set(responseCandidates().map((candidate) => candidate.text));
}

function parseJsonCandidate(text) {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim();
  const candidate = fenced ?? trimmed;
  const attempts = [candidate];
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start >= 0 && end > start) attempts.push(candidate.slice(start, end + 1));

  for (const attempt of attempts) {
    try {
      const parsed = JSON.parse(attempt);
      const result = parsed && typeof parsed === "object" && parsed.result && typeof parsed.result === "object"
        ? parsed.result
        : parsed;
      if (!result || typeof result !== "object") continue;
      if (typeof result.kind !== "string" || typeof result.summary !== "string") continue;
      if (typeof result.confidence !== "number") continue;
      return JSON.stringify(parsed);
    } catch {
      // The assistant may still be streaming the JSON object.
    }
  }
  return null;
}

function generationBusy() {
  const selectors = PROVIDER_CONFIG[provider]?.busy ?? [];
  return Boolean(firstVisible(selectors));
}

function clickSendButton() {
  const button = firstVisible(PROVIDER_CONFIG[provider]?.send ?? []);
  if (!(button instanceof HTMLElement)) return false;
  if (button.matches(":disabled") || button.getAttribute("aria-disabled") === "true") return false;
  button.click();
  return true;
}

function pressEnter(composer) {
  if (!(composer instanceof HTMLElement)) return false;
  composer.focus();
  const options = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
  composer.dispatchEvent(new KeyboardEvent("keydown", options));
  composer.dispatchEvent(new KeyboardEvent("keypress", options));
  composer.dispatchEvent(new KeyboardEvent("keyup", options));
  return true;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForComposer(timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const composer = findComposer();
    if (composer) return composer;
    await sleep(250);
  }
  return null;
}

async function sendAutomatically(composer) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    if (clickSendButton()) return true;
    await sleep(150);
  }
  return pressEnter(composer);
}

function sendResponseToLifeOS(request, text, automated) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({
      type: "lifeos:assistant-response",
      requestId: request.requestId,
      text,
      automated,
    }, (response) => {
      const lastError = chrome.runtime.lastError;
      resolve({ ok: !lastError && Boolean(response?.ok), error: lastError?.message || response?.error });
    });
  });
}

async function waitForAutomatedResponse(request, baseline, token) {
  const deadline = Date.now() + 5 * 60_000;
  let lastJson = null;
  let stableSince = 0;

  while (Date.now() < deadline && token === automationToken && activeRequest?.requestId === request.requestId) {
    const candidates = responseCandidates().filter((candidate) => !baseline.has(candidate.text));
    for (let index = candidates.length - 1; index >= 0; index -= 1) {
      const json = parseJsonCandidate(candidates[index].text);
      if (!json) continue;

      if (json !== lastJson) {
        lastJson = json;
        stableSince = Date.now();
      } else if (Date.now() - stableSince >= 900 && !generationBusy()) {
        return json;
      }
      break;
    }
    await sleep(350);
  }

  return null;
}

function removeOverlay() {
  overlay?.remove();
  overlay = null;
}

function createButton(label, primary = false) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  Object.assign(button.style, {
    appearance: "none",
    border: primary ? "1px solid #245c4b" : "1px solid #c7c7c7",
    borderRadius: "8px",
    background: primary ? "#245c4b" : "#ffffff",
    color: primary ? "#ffffff" : "#242424",
    cursor: "pointer",
    font: "600 12px/1.2 system-ui, sans-serif",
    padding: "9px 11px",
  });
  return button;
}

function createOverlay(request) {
  removeOverlay();
  activeRequest = request;
  overlay = document.createElement("aside");
  overlay.dataset.lifeosBridgeOverlay = "true";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-label", "LifeOS Browser Bridge");
  Object.assign(overlay.style, {
    position: "fixed",
    right: "18px",
    bottom: "18px",
    zIndex: "2147483647",
    width: "min(370px, calc(100vw - 36px))",
    boxSizing: "border-box",
    border: "1px solid rgba(0,0,0,.16)",
    borderRadius: "14px",
    background: "#fbfaf5",
    color: "#20211f",
    boxShadow: "0 14px 44px rgba(0,0,0,.22)",
    padding: "14px",
    fontFamily: "system-ui, sans-serif",
  });

  const title = document.createElement("strong");
  title.textContent = "LifeOS Browser Bridge";
  title.style.display = "block";
  title.style.fontSize = "14px";

  const copy = document.createElement("p");
  copy.textContent = "Preparing the request…";
  Object.assign(copy.style, { margin: "7px 0 12px", fontSize: "12px", lineHeight: "1.45", color: "#5d625e" });

  const status = document.createElement("div");
  Object.assign(status.style, { minHeight: "18px", marginTop: "9px", fontSize: "11px", color: "#666" });

  const actions = document.createElement("div");
  Object.assign(actions.style, { display: "flex", flexWrap: "wrap", gap: "7px" });

  const copyPromptButton = createButton("Copy prompt");
  copyPromptButton.addEventListener("click", async () => {
    try {
      await copyPrompt(request.prompt);
      status.textContent = "Prompt copied.";
    } catch {
      status.textContent = "Clipboard access was blocked.";
    }
  });

  const returnButton = createButton("Return copied response", true);
  returnButton.addEventListener("click", async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        status.textContent = "Copy the assistant's JSON response first.";
        return;
      }
      status.textContent = "Returning response to LifeOS…";
      const response = await sendResponseToLifeOS(request, text, false);
      status.textContent = response.ok ? "Returned to LifeOS." : response.error || "Could not return to LifeOS.";
    } catch {
      status.textContent = "Clipboard access was blocked. Copy the JSON response and try again.";
    }
  });

  const retryButton = createButton("Retry automation");
  retryButton.addEventListener("click", () => {
    void automateRequest(request, copy, status);
  });

  const cancelButton = createButton("Cancel");
  cancelButton.addEventListener("click", () => {
    automationToken += 1;
    chrome.runtime.sendMessage({
      type: "lifeos:assistant-error",
      requestId: request.requestId,
      message: "Browser assistant handoff cancelled.",
    }, () => void chrome.runtime.lastError);
    removeOverlay();
  });

  actions.append(copyPromptButton, returnButton, retryButton, cancelButton);
  overlay.append(title, copy, actions, status);
  document.documentElement.appendChild(overlay);
  return { copy, status };
}

async function automateRequest(request, copy, status) {
  const token = ++automationToken;
  copy.textContent = "LifeOS is automating this assistant tab. You can leave it alone unless a fallback appears.";
  status.textContent = "Waiting for the assistant composer…";

  const baseline = responseFingerprint();
  const composer = await waitForComposer();
  if (token !== automationToken) return;
  if (!composer) {
    await copyPrompt(request.prompt).catch(() => undefined);
    status.textContent = "Could not find the composer. The prompt is copied; paste and send it, then use Return copied response.";
    return;
  }

  const insertedComposer = insertPrompt(request.prompt) || composer;
  await copyPrompt(request.prompt).catch(() => undefined);
  status.textContent = "Sending request automatically…";
  await sleep(350);

  const sent = await sendAutomatically(insertedComposer);
  if (token !== automationToken) return;
  if (!sent) {
    status.textContent = "Could not press Send automatically. The prompt is already inserted; send it, then the bridge will still try to capture the reply.";
  } else {
    status.textContent = "Waiting for the assistant's JSON reply…";
  }

  const json = await waitForAutomatedResponse(request, baseline, token);
  if (token !== automationToken) return;
  if (!json) {
    status.textContent = "Automatic capture timed out. Copy the complete JSON reply and choose Return copied response.";
    return;
  }

  status.textContent = "Returning the reply to LifeOS…";
  const returned = await sendResponseToLifeOS(request, json, true);
  if (!returned.ok) {
    status.textContent = returned.error || "The reply was captured, but LifeOS could not be reached. Use Return copied response.";
    try {
      await navigator.clipboard.writeText(json);
    } catch {
      // Keep the visible fallback even if clipboard access is denied.
    }
    return;
  }

  status.textContent = "Done. Returning to LifeOS…";
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "lifeos:assistant-request" || message.provider !== provider) return undefined;
  const request = {
    requestId: message.requestId,
    prompt: message.prompt,
    automation: message.automation !== false,
  };
  const ui = createOverlay(request);
  void copyPrompt(request.prompt).catch(() => undefined);

  if (request.automation) {
    void automateRequest(request, ui.copy, ui.status);
  } else {
    const inserted = Boolean(insertPrompt(request.prompt));
    ui.copy.textContent = inserted
      ? "The LifeOS prompt is in the composer. Send it, then copy the complete JSON response and return it to LifeOS."
      : "The prompt is copied. Paste and send it, then copy the complete JSON response and return it to LifeOS.";
  }

  sendResponse({ ok: true, automation: request.automation });
  return false;
});

window.addEventListener("pageshow", () => {
  if (provider) chrome.runtime.sendMessage({ type: "lifeos:provider-ready", provider }, () => void chrome.runtime.lastError);
});
