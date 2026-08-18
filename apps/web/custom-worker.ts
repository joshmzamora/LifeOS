// The OpenNext worker is generated at build time.
// @ts-expect-error Generated module is not present before the Cloudflare build.
import handler from "./.open-next/worker.js";

export { LifeOSUserWithNotes as LifeOSUser } from "./src/worker/lifeos-user-with-notes";

export default {
  fetch: handler.fetch,
} satisfies ExportedHandler<CloudflareEnv>;
