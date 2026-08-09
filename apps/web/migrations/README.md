# Auth database migrations

Production auth storage is provisioned in Cloudflare D1 as `lifeos-auth` with database ID `9c28c98a-ff65-49d8-a792-1a580aa91574`. The committed `0001_better_auth.sql` migration has been applied remotely and verified to contain the Better Auth `user`, `session`, `account`, and `verification` tables.

The production Worker origin is:

```text
https://lifeos.joshmzamora27.workers.dev
```

The Google OAuth callback URL to register is:

```text
https://lifeos.joshmzamora27.workers.dev/api/auth/callback/google
```

`BETTER_AUTH_URL` is committed as a non-secret Wrangler variable. The production Cloudflare environment is still missing the following required authentication configuration:

- secret: `BETTER_AUTH_SECRET`
- variable: `GOOGLE_CLIENT_ID`
- secret: `GOOGLE_CLIENT_SECRET`

Do not invent or commit secret values. Once the missing values are configured, redeploy the Worker and complete an interactive Google sign-in smoke test followed by an authenticated `/api/data` request.

To reapply pending D1 migrations after future schema changes:

```bash
npx wrangler d1 migrations apply lifeos-auth --remote
```
