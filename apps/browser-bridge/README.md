# LifeOS Browser Bridge

LifeOS Browser Bridge lets the existing **Connected model** coordinator setting hand an interpretation request to a signed-in assistant website without treating that website as an API endpoint or giving it direct write access to LifeOS.

Supported assistant pages in this first version:

- ChatGPT: `https://chatgpt.com`
- Gemini: `https://gemini.google.com`
- Claude: `https://claude.ai`
- Copilot: `https://copilot.microsoft.com`
- Perplexity: `https://www.perplexity.ai`

The bridge never clicks Send and never silently scrapes an assistant response. It inserts/copies the LifeOS prompt, then waits for the user to copy the assistant's JSON response and click **Return copied response**. LifeOS still validates the returned structure, resolves entities, creates a proposal, plans deterministically, and applies changes only through its normal command boundary.

## Install locally in Chrome or Edge

1. Open the browser's Extensions page and enable Developer mode.
2. Choose **Load unpacked**.
3. Select this `apps/browser-bridge` directory.
4. Reload LifeOS and any already-open ChatGPT/Gemini/etc. tabs.

## Configure LifeOS

In **Settings → Coordinator → Connected model**:

### ChatGPT

- Connection name: `ChatGPT`
- Model name or ID: may be left blank
- Connection address: `https://chatgpt.com`
- API key: blank

### Gemini

- Connection name: `Gemini`
- Model name or ID: may be left blank
- Connection address: `https://gemini.google.com`
- API key: blank

Click **Check connection**. A successful check only confirms that the browser bridge is installed; it sends no workspace data.

When LifeOS actually needs the assistant, the bridge focuses an existing matching assistant tab or opens one, inserts and copies a strict typed-command prompt, and shows the handoff panel. Send the prompt normally, copy the complete JSON response, then click **Return copied response**.

## Security boundary

- Assistant websites receive only the current message and the relevant coordinator context LifeOS already prepares for interpretation.
- The workspace recovery key is never included.
- Browser assistants cannot call LifeOS mutation APIs through this extension.
- Returned data must pass the LifeOS Zod interpretation schema before it reaches command resolution.
- Consequential mutations still go through LifeOS proposals, deterministic scheduling, authoritative Durable Object state, and Undo.

## Development hosts

The manifest currently injects the LifeOS side on:

- `http://localhost/*`
- `http://127.0.0.1/*`
- `https://lifeos.joshmzamora27.workers.dev/*`

Add any future custom LifeOS domain to both `host_permissions` and the LifeOS `content_scripts.matches` list before packaging the extension.
