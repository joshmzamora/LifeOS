// The OpenNext worker is generated at build time.
// @ts-expect-error Generated module is not present before the Cloudflare build.
import handler from "./.open-next/worker.js";

export { LifeOSUserWithPersonalState as LifeOSUser } from "./src/worker/lifeos-user-with-personal-state";

export default {
  fetch: handler.fetch,
} satisfies ExportedHandler<CloudflareEnv>;
