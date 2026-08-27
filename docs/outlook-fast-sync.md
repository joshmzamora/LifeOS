# Outlook Fast Sync deployment setup

This is a one-time deployment task. The LifeOS user flow should only be **Connect Outlook -> Microsoft sign-in -> choose calendars**.

## Microsoft Entra app registration

Create one Microsoft identity-platform app registration for LifeOS with:

- Supported account types: organizational directories **and** personal Microsoft accounts.
- Platform: **Single-page application (SPA)**.
- Redirect URI: the deployed LifeOS origin with a trailing slash, for example `https://lifeos.example.com/`.
- Optional development redirect URI: `http://localhost:3000/`.
- Delegated Microsoft Graph permission: `Calendars.ReadBasic`.
- No client secret. LifeOS uses authorization-code flow with PKCE in the browser.

Copy the app's **Application (client) ID**.

## LifeOS deployment setting

Set the Worker/build environment variable:

```text
MICROSOFT_CLIENT_ID=<application-client-id>
```

`NEXT_PUBLIC_MICROSOFT_CLIENT_ID` remains supported as a backwards-compatible fallback, but new deployments should use `MICROSOFT_CLIENT_ID`.

The browser reads the public OAuth client identifier from `/api/integrations/outlook/config`; the normal LifeOS UI never asks the user to paste or configure it.

## Runtime behavior

LifeOS requests only these OAuth scopes for Study calendar sync:

- `openid`
- `profile`
- `offline_access`
- `https://graph.microsoft.com/Calendars.ReadBasic`

After sign-in, LifeOS lists the user's calendars and reads selected calendar events from Microsoft Graph. It does not request calendar write access, email access, or contacts access in this Study integration.
