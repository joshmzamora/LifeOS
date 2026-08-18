# Outlook Calendar integration

LifeOS treats Outlook as an opt-in external calendar source. The integration is deliberately read-only on the Microsoft side and keeps LifeOS as the scheduling authority.

## Behavior

- Microsoft sign-in uses the OAuth 2.0 authorization-code flow with PKCE.
- The client requests `Calendars.ReadBasic`, plus the standard OpenID/profile/offline scopes needed to keep a browser session connected.
- The sync reads the calendars returned by Microsoft Graph and pulls a rolling window from 30 days ago through one year ahead.
- Graph event IDs are requested with `Prefer: IdType="ImmutableId"` so moving an Outlook event between calendars does not normally create a duplicate LifeOS event.
- Imported events become fixed LifeOS events and are created or updated through the normal LifeOS command -> proposal -> apply pipeline.
- Repeated syncs match imported LifeOS events by the stored Outlook immutable event ID.
- Sync never writes to Outlook.
- Sync does not automatically delete a LifeOS event when an Outlook event disappears. This keeps a remote deletion from silently removing LifeOS data.
- Disconnecting Outlook clears the browser's Microsoft token cache but leaves already imported LifeOS events in place.

## Microsoft Entra setup

Create a Microsoft Entra app registration for LifeOS and add a **Single-page application (SPA)** redirect URI for the deployed LifeOS origin, including the trailing slash, for example `https://lifeos.example.com/`.

Add this build-time environment variable:

```bash
NEXT_PUBLIC_MICROSOFT_CLIENT_ID=<application-client-id>
```

No client secret is used or committed. The application/client ID is public by design. Microsoft tokens are stored only in that browser's local storage so another LifeOS device must connect its own Microsoft session.

For local development, add the local origin as another SPA redirect URI (normally `http://localhost:3000/`) and put the same client ID in `apps/web/.env.local`.

## Safety boundary

Outlook is a source of fixed commitments, not a scheduler. The integration does not call LifeOS persistence endpoints directly; each imported change uses the same proposal/apply boundary as other external integrations. The sync button is the explicit approval point for applying the current Outlook changes.
