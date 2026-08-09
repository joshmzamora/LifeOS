import { getCloudflareContext } from "@opennextjs/cloudflare";
import { betterAuth } from "better-auth";

function required(
  env: CloudflareEnv,
  name: "BETTER_AUTH_SECRET" | "GOOGLE_CLIENT_ID" | "GOOGLE_CLIENT_SECRET",
): string {
  const value = env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export function getAuth() {
  const { env } = getCloudflareContext();
  const baseURL = env.BETTER_AUTH_URL;

  return betterAuth({
    database: env.AUTH_DB,
    secret: required(env, "BETTER_AUTH_SECRET"),
    baseURL,
    trustedOrigins: baseURL ? [baseURL] : undefined,
    socialProviders: {
      google: {
        clientId: required(env, "GOOGLE_CLIENT_ID"),
        clientSecret: required(env, "GOOGLE_CLIENT_SECRET"),
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
  });
}
