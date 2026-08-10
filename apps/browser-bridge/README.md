# LifeOS Browser Bridge

LifeOS Browser Bridge lets the existing **Connected model** coordinator setting hand interpretation requests to a signed-in assistant website without treating that website as an API endpoint or giving it direct write access to LifeOS.

Supported assistants:

- ChatGPT: `https://chatgpt.com`
- Gemini: `https://gemini.google.com`
- Claude: `https://claude.ai`
- Copilot: `https://copilot.microsoft.com`
- Perplexity: `https://www.perplexity.ai`

Supported Chromium browsers:

- Google Chrome
- Microsoft Edge
- Brave

## Automatic flow

The default flow is designed to be one click from LifeOS:

1. LifeOS creates the normal typed interpretation prompt.
2. The bridge opens a fresh temporary assistant tab using your existing signed-in browser session.
3. It finds the assistant composer and inserts the prompt.
4. It presses Send automatically when the site exposes a usable send control, with Enter as a fallback.
5. It watches only that temporary tab for a new assistant response.
6. Once a complete LifeOS JSON object is detected and generation has stopped, the bridge returns that JSON to LifeOS automatically.
7. LifeOS validates the JSON, resolves entities, creates a proposal, and runs the deterministic scheduler exactly as before.
8. The bridge focuses LifeOS again and closes the temporary assistant tab.

If a provider changes its page structure and automation cannot finish, the same overlay remains as a manual fallback. The prompt is copied automatically and you can use **Return copied response** after copying the assistant's JSON reply.

The assistant still cannot write LifeOS state directly. Browser automation only replaces the interpretation handoff; all mutation, scheduling, confirmation, Apply, and Undo behavior remains inside LifeOS.

## Install in Chrome

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Choose **Load unpacked**.
4. Select the `apps/browser-bridge` directory.
5. Reload LifeOS and any already-open assistant tabs.

## Install in Edge

1. Open `edge://extensions`.
2. Enable **Developer mode**.
3. Choose **Load unpacked**.
4. Select the `apps/browser-bridge` directory.
5. Reload LifeOS and any already-open assistant tabs.

## Install in Brave

1. Open `brave://extensions`.
2. Enable **Developer mode**.
3. Choose **Load unpacked**.
4. Select the `apps/browser-bridge` directory.
5. Reload LifeOS.

Brave uses Chromium's Manifest V3 extension APIs, so this bridge uses the same extension package as Chrome and Edge. If Brave Shields or per-extension site access prevents a provider page from being controlled, allow the LifeOS Browser Bridge on LifeOS and the selected assistant site from the extension's site-access settings.

## Configure LifeOS

In **Settings → Coordinator → Connected model**, enter the assistant website as the connection address. The bridge recognizes these as browser assistants instead of API endpoints.

For ChatGPT:

- Connection name: `ChatGPT`
- Connection address: `https://chatgpt.com`
- Model name: may be left blank
- API key: leave blank

For Gemini:

- Connection name: `Gemini`
- Connection address: `https://gemini.google.com`
- Model name: may be left blank
- API key: leave blank

The same pattern works for Claude, Copilot, and Perplexity using the URLs listed above.

## Automation design

Provider-specific selectors are isolated in `assistant-content.js`. Each provider defines composer, send-button, response, and generation-state candidates. The bridge also searches open shadow roots so Chromium assistants that encapsulate their controls can still work when possible.

Automation is deliberately best-effort. If a site changes selectors, uses a closed shadow root, adds a challenge, asks for login, or requires another user interaction, the bridge falls back instead of bypassing the LifeOS validation boundary.

Every request uses a fresh assistant tab to avoid old conversation context changing the result. Pending requests are kept in `chrome.storage.session` and expire automatically after 15 minutes.
