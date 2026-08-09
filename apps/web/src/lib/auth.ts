import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { getCloudflareContext } from "@opennextjs/cloudflare";

let authPromise: Promise<ReturnType<typeof betterAuth>> | null = null;

function requireValue(value: string | undefined, fallback: string | undefined, name: string): string {
  const resolved = value || fallback;
  if (!resolved) throw new Error(`${name} is required`);
  return resolved;
}

export function getAuth(): Promise<ReturnType<typeof betterAuth>> {
  if (!authPromise) {
    authPromise = (async () => {
      const { env } = await getCloudflareContext({ async: true });
      const baseURL = requireValue(env.BETTER_AUTH_URL, process.env.BETTER_AUTH_URL, "BETTER_AUTH_URL");

      const auth = betterAuth({
        appName: "LifeOS",
        database: env.AUTH_DB,
        baseURL,
        secret: requireValue(env.BETTER_AUTH_SECRET, process.env.BETTER_AUTH_SECRET, "BETTER_AUTH_SECRET"),
        trustedOrigins: [baseURL],
        socialProviders: {
          google: {
            clientId: requireValue(env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_ID, "GOOGLE_CLIENT_ID"),
            clientSecret: requireValue(
              env.GOOGLE_CLIENT_SECRET,
              process.env.GOOGLE_CLIENT_SECRET,
              "GOOGLE_CLIENT_SECRET",
            ),
          },
        },
        session: {
          expiresIn: 60 * 60 * 24 * 30,
          updateAge: 60 * 60 * 24,
        },
        advanced: {
          database: { generateId: "uuid" },
          ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
        },
      });

      const { runMigrations } = await getMigrations(auth.options);
      await runMigrations();
      return auth;
    })();
  }

  return authPromise;
}

export async function authenticatedUserId(requestHeaders: Headers): Promise<string | null> {
  const auth = await getAuth();
  const session = await auth.api.getSession({ headers: requestHeaders });
  return session?.user.id ?? null;
}
