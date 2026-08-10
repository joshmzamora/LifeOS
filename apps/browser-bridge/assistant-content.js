const PROVIDER_BY_HOST = {
  "chatgpt.com": "chatgpt",
  "gemini.google.com": "gemini",
  "claude.ai": "claude",
  "copilot.microsoft.com": "copilot",
  "www.perplexity.ai": "perplexity",
  "perplexity.ai": "perplexity",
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

function composerCandidates() {
  if (provider === "chatgpt") {
    return [
      "#prompt-textarea",
      "textarea[placeholder*='Message']",
      "div[contenteditable='true'][data-virtualkeyboard='true']",
      "div[contenteditable='true']",
    ];
  }
  if (provider === "gemini") {
    return [
      "rich-textarea .ql-editor[contenteditable='true']",
      "rich-textarea div[contenteditable='true']",
      "div[contenteditable='true'][aria-label*='prompt' i]",
      "div[contenteditable='true']",
    ];
  }
  return [
    "textarea",
    "div[contenteditable='true']",
  ];
}

function findComposer() {
  for (const selector of composerCandidates()) {
    const elements = Array.from(document.querySelectorAll(selector));
    const visible = elements.find((element) => {
      const rect = element.getBoundingClientRect();
      return rect.width > 80 && rect.height > 20;
    });
    if (visible) return visible;
  }
  return null;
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
  if (!composer) return false;
  composer.focus();

  if (composer instanceof HTMLTextAreaElement || composer instanceof HTMLInputElement) {
    setNativeValue(composer, prompt);
    composer.dispatchEvent(new Event("input", { bubbles: true }));
    composer.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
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
    return true;
  }

  return false;
}

async function copyPrompt(prompt) {
  await navigator.clipboard.writeText(prompt);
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

function showRequest(request, inserted) {
  removeOverlay();
  activeRequest = request;
  overlay = document.createElement("aside");
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-label", "LifeOS Browser Bridge");
  Object.assign(overlay.style, {
    position: "fixed",
    right: "18px",
    bottom: "18px",
    zIndex: "2147483647",
    width: "min(360px, calc(100vw - 36px))",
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
  title.textContent = "LifeOS request";
  title.style.display = "block";
  title.style.fontSize = "14px";

  const copy = document.createElement("p");
  copy.textContent = inserted
    ? "The LifeOS prompt is in the composer. Send it normally. When the assistant replies, copy the complete JSON response and return it to LifeOS."
    : "LifeOS could not find this site's composer. Copy the prompt, paste and send it normally, then copy the complete JSON response.";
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
      status.textContent = "Could not access the clipboard. Select and copy the prompt manually.";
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
      status.textContent = "Sending response back to LifeOS…";
      chrome.runtime.sendMessage({
        type: "lifeos:assistant-response",
        requestId: request.requestId,
        text,
      }, (response) => {
        const lastError = chrome.runtime.lastError;
        if (lastError || !response?.ok) {
          status.textContent = lastError?.message || response?.error || "Could not return to LifeOS.";
          return;
        }
        status.textContent = "Returned to LifeOS.";
        window.setTimeout(removeOverlay, 700);
      });
    } catch {
      status.textContent = "Clipboard access was blocked. Copy the JSON response, then click this button again.";
    }
  });

  const cancelButton = createButton("Cancel");
  cancelButton.addEventListener("click", () => {
    chrome.runtime.sendMessage({
      type: "lifeos:assistant-error",
      requestId: request.requestId,
      message: "Browser assistant handoff cancelled.",
    }, () => void chrome.runtime.lastError);
    removeOverlay();
  });

  actions.append(copyPromptButton, returnButton, cancelButton);
  overlay.append(title, copy, actions, status);
  document.documentElement.appendChild(overlay);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "lifeos:assistant-request" || message.provider !== provider) return undefined;
  const request = {
    requestId: message.requestId,
    prompt: message.prompt,
  };
  void copyPrompt(request.prompt).catch(() => undefined);
  const inserted = insertPrompt(request.prompt);
  showRequest(request, inserted);
  sendResponse({ ok: true, inserted });
  return false;
});

window.addEventListener("pageshow", () => {
  if (provider) chrome.runtime.sendMessage({ type: "lifeos:provider-ready", provider }, () => void chrome.runtime.lastError);
});
