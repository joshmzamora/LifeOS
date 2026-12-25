import { DurableObject } from "cloudflare:workers";
import { DEVICE_LINK_ALPHABET, normalizeDeviceLinkCode } from "../lib/storage/device-link-code";
import { WORKSPACE_HEADER, isDeviceWorkspaceId } from "../lib/storage/workspace-identity";
import { inviteWithLink, joinWithLink } from "./profile-lock-http";

const LIFETIME = 30 * 60 * 1000;
const respond = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { "cache-control": "no-store" },
});
interface Grant { profile: string; workspaceId: string; expires: number }

/** Each random code names one object. Redemption atomically consumes its grant. */
export class LifeOSDeviceLink extends DurableObject<CloudflareEnv> {
  async issue(profile: string, workspaceId: string): Promise<boolean> {
    return this.ctx.storage.transaction(async tx => {
      if (await tx.get("grant")) return false;
      const expires = Date.now() + LIFETIME;
      await tx.put("grant", { profile, workspaceId, expires });
      await tx.setAlarm(expires);
      return true;
    });
  }

  async redeem(profile: string): Promise<string | null> {
    return this.ctx.storage.transaction(async tx => {
      const grant = await tx.get<Grant>("grant");
      if (!grant || grant.expires <= Date.now() || grant.profile !== profile) return null;
      await tx.delete("grant");
      return grant.workspaceId;
    });
  }

  async alarm() { await this.ctx.storage.deleteAll(); }
}

export async function deviceLinkResponse(request: Request, env: CloudflareEnv) {
  if (request.method !== "POST") return respond({ error: "Use POST." }, 405);
  const origin = request.headers.get("origin");
  if ((origin && origin !== new URL(request.url).origin) || !request.headers.get("content-type")?.startsWith("application/json")) {
    return respond({ error: "Use Pod Settings to link devices." }, 403);
  }
  const input = await request.json().catch(() => null) as { action?: string; profile?: string; code?: string } | null;
  if (!input || !["josh", "joel", "arav", "none"].includes(input.profile ?? "")) return respond({ error: "Choose your Pod profile." }, 400);
  const profile = input.profile!;
  const links = env.LIFEOS_DEVICE_LINKS;
  if (input.action === "create") {
    const workspace = request.headers.get(WORKSPACE_HEADER);
    if (!isDeviceWorkspaceId(workspace)) return respond({ error: "Open your workspace first." }, 400);
    const code = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => DEVICE_LINK_ALPHABET[byte % DEVICE_LINK_ALPHABET.length]).join("");
    // From a device signed in to a locked list, the link signs the other device in too (docs/PROFILE_LOCK.md).
    const refusal = await inviteWithLink(request, env, profile, code);
    if (refusal) return refusal;
    const issued = await links.get(links.idFromName(code)).issue(profile, workspace);
    return issued ? respond({ code }) : respond({ error: "Generate another code." }, 409);
  }
  const code = normalizeDeviceLinkCode(input.code);
  if (input.action !== "redeem" || !code) {
    return respond({ error: "Enter the 16-character pairing code." }, 400);
  }
  const workspaceId = await links.get(links.idFromName(code)).redeem(profile);
  if (!workspaceId) return respond({ error: "Code expired, already used, or for a different profile." }, 404);
  const answer = respond({ workspaceId });
  const cookie = await joinWithLink(request, env, profile, code);
  if (cookie) answer.headers.append("set-cookie", cookie);
  return answer;
}
