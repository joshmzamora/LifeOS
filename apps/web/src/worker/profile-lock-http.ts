/**
 * The Worker's side of "Lock with Face ID": checks where a request comes from, then asks the person's
 * list, which decides (`profile-lock.ts`). Read docs/PROFILE_LOCK.md.
 */
import { TODO_PROFILE_HEADER, sharedTodoWorkspaceForProfile } from "../lib/storage/profile-todos-routing";
import { WORKSPACE_HEADER, isDeviceWorkspaceId } from "../lib/storage/workspace-identity";
import { canLock, isForeignRequest, newSecret, sessionCookie, sessionHeaders, sha256 } from "../server/profile-lock-session";
import { LOCK_CONTEXT_HEADERS, SESSION_RESULT_HEADER } from "./profile-lock";

const MAX_BODY = 50_000;
const refuse = (error: string, status: number) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

/** The last reset value that names this profile (docs/PROFILE_LOCK.md, Owner reset): "josh 2027-01-05, joel 2".
 * Typed by hand in a hurry, so quotes, new lines and "josh:2" or "josh-2" count too. */
export function ownerResetFor(env: object, profile: string | null): string | null {
  const { POD_LOCK_RESET: value } = env as { POD_LOCK_RESET?: unknown };
  if (!profile || typeof value !== "string") return null;
  const entries = value.toLowerCase().replace(/["'“”‘’]/g, "").split(/[,;\r\n]+/);
  const words = entries.map((entry) => /^\s*([a-z]+)[\s:=-]+(\S.*?)\s*$/.exec(entry)).filter((match) => match?.[1] === profile);
  return words.at(-1)?.[2].replace(/\s+/g, " ") ?? null;
}

/** Anything a page on another address asked for. Nothing of Pod's lives on another address. */
export function refuseForeignPage(request: Request): Response | null {
  return new URL(request.url).pathname.startsWith("/api/") && isForeignRequest(request) ? refuse("Open Pod to do this.", 403) : null;
}

/** The kind of device, for the person's own list of devices. Nothing more exact is kept. */
export function deviceLabel(userAgent: string): string {
  const kinds: [RegExp, string][] = [[/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Android/, "Android"], [/CrOS/, "Chromebook"], [/Windows/, "Windows computer"], [/Macintosh/, "Mac"], [/Linux/, "Linux computer"]];
  return kinds.find(([pattern]) => pattern.test(userAgent))?.[1] ?? "Browser";
}

/** One home or phone, hashed. An IPv6 customer has a whole /64. */
async function addressHash(request: Request): Promise<string> {
  const address = request.headers.get("cf-connecting-ip") ?? "local";
  return sha256(address.includes(":") ? address.split(":").slice(0, 4).join(":") : address);
}

async function ask(request: Request, env: CloudflareEnv, profile: string, path: string, body: string | null): Promise<{ response: Response; cookie: string | null }> {
  const url = new URL(request.url);
  const token = newSecret();
  const workspace = request.headers.get(WORKSPACE_HEADER);
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...await sessionHeaders(request, profile),
    [LOCK_CONTEXT_HEADERS.origin]: url.origin,
    [LOCK_CONTEXT_HEADERS.device]: deviceLabel(request.headers.get("user-agent") ?? ""),
    [LOCK_CONTEXT_HEADERS.address]: await addressHash(request),
    [LOCK_CONTEXT_HEADERS.profile]: profile[0].toUpperCase() + profile.slice(1),
    [LOCK_CONTEXT_HEADERS.candidate]: await sha256(token),
    ...(isDeviceWorkspaceId(workspace) ? { [LOCK_CONTEXT_HEADERS.workspace]: workspace } : {}),
    ...(["localhost", "127.0.0.1"].includes(url.hostname) ? { [LOCK_CONTEXT_HEADERS.local]: "1" } : {}),
  };
  const id = env.LIFEOS_USERS.idFromName(sharedTodoWorkspaceForProfile(profile, ""));
  const response = await env.LIFEOS_USERS.get(id).fetch(`https://lifeos.internal${path}`, { method: body === null ? "GET" : "POST", headers, ...(body === null ? {} : { body }) });
  const result = response.headers.get(SESSION_RESULT_HEADER);
  return { response, cookie: result === "started" ? sessionCookie(profile, token) : result === "ended" ? sessionCookie(profile, null) : null };
}

export async function profileLockResponse(request: Request, env: CloudflareEnv): Promise<Response> {
  const profile = request.headers.get(TODO_PROFILE_HEADER);
  if (!canLock(profile)) return refuse("Choose your Pod profile.", 400);
  if (request.method !== "GET" && request.method !== "POST") return refuse("Use GET or POST.", 405);
  let body: string | null = null;
  if (request.method === "POST") {
    if (request.headers.get("origin") !== new URL(request.url).origin || !request.headers.get("content-type")?.startsWith("application/json")) {
      return refuse("Open Pod to do this.", 403);
    }
    body = await request.text();
    if (body.length > MAX_BODY) return refuse("Too large.", 413);
  }
  const { response, cookie } = await ask(request, env, profile, "/profile-lock", body);
  const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  if (cookie) headers.append("set-cookie", cookie);
  return new Response(response.body, { status: response.status, headers });
}

/** Lets a device link also sign the other device in. Null when the link can go ahead, with or without that. */
export async function inviteWithLink(request: Request, env: CloudflareEnv, profile: string, link: string): Promise<Response | null> {
  if (!canLock(profile) || !Object.keys(await sessionHeaders(request, profile)).length) return null;
  const { response } = await ask(request, env, profile, "/profile-lock/invite", JSON.stringify({ link }));
  return response.ok ? null : new Response(response.body, { status: response.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

/** The cookie for a device that just used a link made by a signed-in one. The link itself is used up
 * by now, so a failure here must not take the workspace from the device. */
export async function joinWithLink(request: Request, env: CloudflareEnv, profile: string, link: string): Promise<string | null> {
  if (!canLock(profile)) return null;
  return ask(request, env, profile, "/profile-lock/join", JSON.stringify({ link })).then(({ cookie }) => cookie, () => null);
}
