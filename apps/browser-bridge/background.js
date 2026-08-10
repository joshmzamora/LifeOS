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

async function pendingRequests() {
  const values = await chrome.storage.session.get(null);
  return Object.entries(values)
    .filter(([key]) => key.startsWith(REQUEST_PREFIX))
    .map(([key, value]) => ({ key, ...value }));
}

async function providerTabs(provider) {
  const definition = PROVIDERS[provider];
  if (!definition) return [];
  return chrome.tabs.query({ url: definition.patterns });
}

async function ensureProviderTab(provider) {
  const definition = PROVIDERS[provider];
  if (!definition) throw new Error(`Unsupported browser assistant: ${provider}`);
  const tabs = await providerTabs(provider);
  const existing = tabs
    .filter((tab) => typeof tab.id === "number")
    .sort((left, right) => (right.lastAccessed || 0) - (left.lastAccessed || 0))[0];
  if (existing) {
    await chrome.tabs.update(existing.id, { active: true });
    if (typeof existing.windowId === "number") await chrome.windows.update(existing.windowId, { focused: true });
    return existing;
  }
  return chrome.tabs.create({ url: definition.url, active: true });
}

async function deliverPending(provider, tabId) {
  const requests = await pendingRequests();
  const matches = requests.filter((request) => request.provider === provider);
  for (const request of matches) {
    try {
      await chrome.tabs.sendMessage(tabId, {
        type: "lifeos:assistant-request",
        requestId: request.requestId,
        provider,
        prompt: request.prompt,
      });
    } catch {
      // The assistant tab may still be loading. Its content script will announce
      // readiness again and the persisted request remains available.
    }
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== "string") return undefined;

  if (message.type === "lifeos:ping") {
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === "lifeos:request") {
    void (async () => {
      try {
        const originTabId = sender.tab?.id;
        if (typeof originTabId !== "number") throw new Error("LifeOS tab could not be identified.");
        if (!PROVIDERS[message.provider]) throw new Error("That browser assistant is not supported by this bridge.");

        const key = `${REQUEST_PREFIX}${message.requestId}`;
        await chrome.storage.session.set({
          [key]: {
            requestId: message.requestId,
            provider: message.provider,
            prompt: message.prompt,
            originTabId,
            createdAt: Date.now(),
          },
        });
        const tab = await ensureProviderTab(message.provider);
        if (typeof tab.id === "number" && tab.status === "complete") {
          await deliverPending(message.provider, tab.id);
        }
        sendResponse({ ok: true });
      } catch (error) {
        sendResponse({ ok: false, error: error instanceof Error ? error.message : "Browser bridge request failed." });
      }
    })();
    return true;
  }

  if (message.type === "lifeos:provider-ready") {
    const tabId = sender.tab?.id;
    if (typeof tabId !== "number" || !PROVIDERS[message.provider]) return false;
    void deliverPending(message.provider, tabId);
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === "lifeos:assistant-response" || message.type === "lifeos:assistant-error") {
    void (async () => {
      const key = `${REQUEST_PREFIX}${message.requestId}`;
      const stored = await chrome.storage.session.get(key);
      const request = stored[key];
      if (!request || typeof request.originTabId !== "number") {
        sendResponse({ ok: false, error: "The LifeOS request is no longer waiting." });
        return;
      }
      try {
        await chrome.tabs.sendMessage(request.originTabId, {
          type: message.type,
          requestId: message.requestId,
          text: message.text,
          message: message.message,
        });
        await chrome.storage.session.remove(key);
        sendResponse({ ok: true });
      } catch {
        sendResponse({ ok: false, error: "Return to the LifeOS tab and try the handoff again." });
      }
    })();
    return true;
  }

  return undefined;
});
