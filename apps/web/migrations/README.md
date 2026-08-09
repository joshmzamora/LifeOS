# Auth database migrations

Create the production D1 database, replace the placeholder `database_id` in `wrangler.jsonc`, then apply migrations before enabling sign-in:

```bash
npx wrangler d1 create lifeos-auth
npx wrangler d1 migrations apply lifeos-auth --remote
```

Set `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, and `GOOGLE_CLIENT_SECRET` in the Cloudflare runtime environment. Workers Builds also needs any values required during the Next.js build.

The placeholder D1 ID is intentionally non-deployable; replace it only after the real production database has been created.
