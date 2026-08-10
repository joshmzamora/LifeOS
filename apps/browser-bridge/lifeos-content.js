window.addEventListener("message", (event) => {
  if (event.source !== window || !event.data || event.data.source !== "lifeos-web") return;
  const message = event.data;

  if (message.type === "ping") {
    chrome.runtime.sendMessage({ type: "lifeos:ping" }, (response) => {
      const lastError = chrome.runtime.lastError;
      window.postMessage({
        source: "lifeos-browser-bridge",
        type: lastError || !response?.ok ? "error" : "pong",
        requestId: message.requestId,
        message: lastError?.message || response?.error,
        providers: response?.providers,
      }, window.location.origin);
    });
    return;
  }

  if (message.type === "interpret") {
    chrome.runtime.sendMessage({
      type: "lifeos:request",
      requestId: message.requestId,
      provider: message.provider,
      prompt: message.prompt,
      automation: message.automation !== false,
    }, (response) => {
      const lastError = chrome.runtime.lastError;
      if (lastError || !response?.ok) {
        window.postMessage({
          source: "lifeos-browser-bridge",
          type: "error",
          requestId: message.requestId,
          message: lastError?.message || response?.error || "LifeOS Browser Bridge could not start the handoff.",
        }, window.location.origin);
      }
    });
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "lifeos:assistant-response") {
    window.postMessage({
      source: "lifeos-browser-bridge",
      type: "response",
      requestId: message.requestId,
      text: message.text,
      automated: Boolean(message.automated),
    }, window.location.origin);
  }
  if (message?.type === "lifeos:assistant-error") {
    window.postMessage({
      source: "lifeos-browser-bridge",
      type: "error",
      requestId: message.requestId,
      message: message.message,
    }, window.location.origin);
  }
});
