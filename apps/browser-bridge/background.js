const PROVIDERS = {
  chatgpt: {
    url: "https://chatgpt.com/",
    patterns: ["https://chatgpt.com/*"],
  },
  gemini: {
    url: "https://gemini.google.com/app",
    patterns: ["https://gemini.google.com/*"],
  },
  claude: {
    url: "https://claude.ai/new",
    patterns: ["https://claude.ai/*"],
  },
  copilot: {
    url: "https://copilot.microsoft.com/",
    patterns: ["https://copilot.microsoft.com/*"],
  },
  perplexity: {
    url: "https://www.perplexity.ai/",
    patterns: ["https://*.perplexity.ai/*"],
  },
};

const REQUEST_PREFIX = "lifeos-request:";
const MAX_REQUEST_AGE_MS = 15 * 60_000;

function isProvider(value) {
  return typeof value === "string" && Object.hasOwn(PROVIDERS, value);
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

async function pendingRequests() {
  const values = await chrome.storage.session.get(null);
  const now = Date.now();
  const requests = [];
  const staleKeys = [];

  for (const [key, value] of Object.entries(values)) {
    if (!key.startsWith(REQUEST_PREFIX)) continue;
    if (!value || typeof value.createdAt !== "number" || now - value.createdAt > MAX_REQUEST_AGE_MS) {
      staleKeys.push(key);
      continue;
    }
    requests.push({ key, ...value });
  }

  if (staleKeys.length) await chrome.storage.session.remove(staleKeys);
  return requests;
}

async function requestById(requestId) {
  const key = `${REQUEST_PREFIX}${requestId}`;
  const stored = await chrome.storage.session.get(key);
  const request = stored[key];
  if (!request) return null;

  if (typeof request.createdAt !== "number" || Date.now() - request.createdAt > MAX_REQUEST_AGE_MS) {
    await chrome.storage.session.remove(key);
    return null;
  }

  return { key, ...request };
}

async function createProviderTab(provider) {
  if (!isProvider(provider)) throw new Error(`Unsupported browser assistant: ${provider}`);
  const definition = PROVIDERS[provider];
  return chrome.tabs.create({ url: definition.url, active: true });
}

async function deliverPending(provider, tabId) {
  const requests = await pendingRequests();
  const matches = requests.filter((request) =>
    request.provider === provider && request.assistantTabId === tabId);

  for (const request of matches) {
    try {
      await chrome.tabs.sendMessage(tabId, {
        type: "lifeos:assistant-request",
        requestId: request.requestId,
        provider,
        prompt: request.prompt,
        automation: request.automation !== false,
      });
    } catch {
      // The assistant page may still be hydrating. Its content script announces
      // readiness again and the persisted request remains available.
    }
  }
}

async function focusTab(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    await chrome.tabs.update(tabId, { active: true });
    if (typeof tab.windowId === "number") await chrome.windows.update(tab.windowId, { focused: true });
  } catch {
    // The originating LifeOS tab may have been closed.
  }
}

async function finishRequest(message, sender, sendResponse) {
  const request = await requestById(message.requestId);
  if (!request || typeof request.originTabId !== "number") {
    sendResponse({ ok: false, error: "The LifeOS request is no longer waiting." });
    return;
  }

  const senderTabId = sender.tab?.id;
  if (typeof request.assistantTabId === "number" && senderTabId !== request.assistantTabId) {
    sendResponse({ ok: false, error: "This assistant tab does not own the LifeOS request." });
    return;
  }

  try {
    await chrome.tabs.sendMessage(request.originTabId, {
      type: message.type,
      requestId: message.requestId,
      text: message.text,
      message: message.message,
      automated: Boolean(message.automated),
    });
    await chrome.storage.session.remove(request.key);

    if (typeof request.assistantTabId === "number" && request.openedByBridge) {
      await focusTab(request.originTabId);
      try {
        await chrome.tabs.remove(request.assistantTabId);
      } catch {
        // It may already have been closed by the user.
      }
    } else {
      await focusTab(request.originTabId);
    }

    sendResponse({ ok: true });
  } catch {
    sendResponse({ ok: false, error: "Return to the LifeOS tab and try the handoff again." });
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== "string") return undefined;

  if (message.type === "lifeos:ping") {
    sendResponse({ ok: true, providers: Object.keys(PROVIDERS) });
    return false;
  }

  if (message.type === "lifeos:request") {
    void (async () => {
      try {
        const originTabId = sender.tab?.id;
        if (typeof originTabId !== "number") throw new Error("LifeOS tab could not be identified.");
        if (!isNonEmptyString(message.requestId)) throw new Error("LifeOS request ID is missing.");
        if (!isProvider(message.provider)) throw new Error("That browser assistant is not supported by this bridge.");
        if (!isNonEmptyString(message.prompt)) throw new Error("LifeOS request prompt is missing.");

        const key = `${REQUEST_PREFIX}${message.requestId}`;
        await chrome.storage.session.set({
          [key]: {
            requestId: message.requestId,
            provider: message.provider,
            prompt: message.prompt,
            originTabId,
            createdAt: Date.now(),
            automation: message.automation !== false,
          },
        });

        // A fresh assistant tab keeps old conversation context from changing the
        // interpretation and can be closed automatically after the result returns.
        const tab = await createProviderTab(message.provider);
        if (typeof tab.id !== "number") throw new Error("The browser assistant tab could not be opened.");

        await chrome.storage.session.set({
          [key]: {
            requestId: message.requestId,
            provider: message.provider,
            prompt: message.prompt,
            originTabId,
            assistantTabId: tab.id,
            openedByBridge: true,
            createdAt: Date.now(),
            automation: message.automation !== false,
          },
        });

        // Try immediately in case the content script is already ready. If it is
        // still loading this is harmless; provider-ready will retry after hydration.
        await deliverPending(message.provider, tab.id);
        sendResponse({ ok: true });
      } catch (error) {
        sendResponse({ ok: false, error: error instanceof Error ? error.message : "Browser bridge request failed." });
      }
    })();
    return true;
  }

  if (message.type === "lifeos:provider-ready") {
    const tabId = sender.tab?.id;
    if (typeof tabId !== "number" || !isProvider(message.provider)) return false;
    void deliverPending(message.provider, tabId);
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === "lifeos:assistant-response" || message.type === "lifeos:assistant-error") {
    void finishRequest(message, sender, sendResponse);
    return true;
  }

  return undefined;
});
