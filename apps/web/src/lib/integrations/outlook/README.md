# Microsoft Outlook integration

LifeOS treats Outlook as an opt-in external source for calendar commitments and recent Inbox context. The Microsoft side is deliberately read-only and LifeOS remains the scheduling authority.

## Behavior

### Calendar

- Microsoft sign-in uses the OAuth 2.0 authorization-code flow with PKCE.
- Calendar sync requests `Calendars.ReadBasic`.
- The sync reads the calendars returned by Microsoft Graph and pulls a rolling window from 30 days ago through one year ahead.
- Graph event IDs are requested with `Prefer: IdType="ImmutableId"` so moving an Outlook event between calendars does not normally create a duplicate LifeOS event.
- Imported events become fixed LifeOS events and are created or updated through the normal LifeOS command -> proposal -> apply pipeline.
- Repeated syncs match imported LifeOS events by the stored Outlook immutable event ID.
- Calendar sync never writes to Outlook.
- Calendar sync does not automatically delete a LifeOS event when an Outlook event disappears. This keeps a remote deletion from silently removing LifeOS data.

### Email

- Email sync requests the delegated `Mail.ReadBasic` permission, not `Mail.Read` or `Mail.ReadWrite`.
- LifeOS reads up to the 50 most recent messages in the signed-in user's Inbox.
- The local mail index contains only message ID, sender, subject, received time, read state, importance, attachment presence, and the Outlook web link.
- Message bodies, body previews, attachment contents, drafts, Sent Items, Deleted Items, and write actions are outside the integration boundary.
- Message IDs are requested with `Prefer: IdType="ImmutableId"` so a message moving between folders does not normally break its cached identity.
- Historical UI implementations displayed up to 12 recent synced messages in an Inbox view. The standalone LifeOS Inbox destination is **retired**; verify a current mounted integration surface before adding mail display.
- The mail index is browser-local. It is not written into the LifeOS Durable Object or command model.
- Disconnecting Outlook clears the browser's Microsoft token cache and the cached mail index. Already imported LifeOS calendar events remain in place.

## Microsoft Entra setup

Create a Microsoft Entra app registration for LifeOS and add a **Single-page application (SPA)** redirect URI for the deployed LifeOS origin, including the trailing slash, for example `https://lifeos.example.com/`.

The delegated Microsoft Graph permissions used by LifeOS are:

- `Calendars.ReadBasic`
- `Mail.ReadBasic`
- `openid`
- `profile`
- `offline_access`

Add this build-time environment variable:

```bash
NEXT_PUBLIC_MICROSOFT_CLIENT_ID=<application-client-id>
```

No client secret is used or committed. The application/client ID is public by design. Microsoft tokens are stored only in that browser's local storage so another LifeOS device must connect its own Microsoft session.

For local development, add the local origin as another SPA redirect URI (normally `http://localhost:3000/`) and put the same client ID in `apps/web/.env.local`.

### Existing calendar-only connections

A browser that connected Outlook before email sync was added may still hold a token that only has calendar consent. Use **Update access** in Settings once, approve the new basic mail permission in Microsoft, then run **Sync email**.

## Safety boundary

Outlook calendar is a source of fixed commitments, not a scheduler. The calendar integration does not call LifeOS persistence endpoints directly; each imported change uses the same proposal/apply boundary as other external integrations. The calendar sync button is the explicit approval point for applying Outlook event changes.

Outlook email is context only. It does not create tasks or schedule work automatically, it does not ingest message content, and it has no permission to send, edit, move, mark read, or delete mail. Any active email refresh must be explicitly user-triggered from a supported integration surface. Do not restore the retired LifeOS Inbox as a side effect of an Outlook change.