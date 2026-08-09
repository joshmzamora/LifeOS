import { betterAuth } from "better-auth";
import { getCloudflareContext } from "@opennextjs/cloudflare";

function requireBinding(value: string | undefined, name: string): string {
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export function createAuth() {
  const { env } = getCloudflareContext();
  const baseURL = requireBinding(env.BETTER_AUTH_URL, "BETTER_AUTH_URL");

  return betterAuth({
    appName: "LifeOS",
    database: env.AUTH_DB,
    baseURL,
    secret: requireBinding(env.BETTER_AUTH_SECRET, "BETTER_AUTH_SECRET"),
    trustedOrigins: [baseURL],
    socialProviders: {
      google: {
        clientId: requireBinding(env.GOOGLE_CLIENT_ID, "GOOGLE_CLIENT_ID"),
        clientSecret: requireBinding(env.GOOGLE_CLIENT_SECRET, "GOOGLE_CLIENT_SECRET"),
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
}

export async function authenticatedUserId(requestHeaders: Headers): Promise<string | null> {
  const session = await createAuth().api.getSession({ headers: requestHeaders });
  return session?.user.id ?? null;
}
