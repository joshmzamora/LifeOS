/**
 * "Lock with Face ID" for one person's list. It lives in the same Durable Object as the list, so every
 * route that reaches the list passes `refusal` first and there is no second copy of who may enter.
 * Read docs/PROFILE_LOCK.md before changing a rule here.
 */
import type { RegistrationResponseJSON, AuthenticationResponseJSON } from "@simplewebauthn/server";
import { RENEW_COOKIE_HEADER, SESSION_HASH_HEADER, SESSION_LIFETIME_MS, newSecret, sha256 } from "../server/profile-lock-session";
import { LOCK_ENDED_HEADER, LOCK_NOTICE_HEADER, newRecoveryCode, normalizeRecoveryCode, writeLockEnded, writeLockNotice, type LockEnded, type LockStatus } from "../lib/profile-lock/protocol";

/** What `custom-worker.ts` adds to a lock request. The object is reachable only through it. */
export const LOCK_CONTEXT_HEADERS = {
  origin: "x-pod-origin", device: "x-pod-device", address: "x-pod-address-hash", workspace: "x-pod-workspace",
  profile: "x-pod-profile", candidate: "x-pod-candidate-hash", local: "x-pod-local",
} as const;
/** On the answer: the Worker now sets the cookie it proposed, or clears it. */
export const SESSION_RESULT_HEADER = "x-pod-session";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const WAIT_MS = 3 * DAY;
const HISTORY_MS = 14 * DAY;
const CHALLENGE_MS = 5 * MINUTE;
const DRAFT_MS = 30 * MINUTE;
const FRESH_MS = 5 * MINUTE;
const RENEW_MS = 7 * DAY;
const MAX_PASSKEYS = 10;
const MAX_SESSIONS = 30;
const ENDED_MS = 90 * DAY;
/** Room for what each kind keeps until it expires. Only `unlock` can be filled without signing in, so it has
 * the most, and makes room by dropping its oldest. Nobody can use up another kind's room. */
const MAX_ONCE: Record<OnceKind, number> = { unlock: 5000, start: 200, add: 200, draft: 200, invite: 200 };
/** Requests from one address in five minutes, counted for each action apart. */
const MOST_REQUESTS: Record<string, number> = { read: 240, unlock: 600, "unlock-options": 600 };
const LIMITED = new Set(["start-options", "start", "start-confirm", "cancel", "unlock-options", "unlock"]);
/** ES256, EdDSA and RS256: what phones, computers and security keys make. */
const ALGORITHMS = [-7, -8, -257];

interface Config { startsAt: number; askedOn: string; codeHash: string; nextCodeHash?: string }
interface PasskeyRow extends Record<string, SqlStorageValue> { id: string; public_key: string; counter: number; transports: string; host: string; label: string; added_at: number }
interface SessionRow extends Record<string, SqlStorageValue> { hash: string; id: string; label: string; passkey: string; last_used: number; renewed_at: number; verified_at: number }
interface NewPasskey { id: string; public_key: string; counter: number; transports: string; host: string }
type Purpose = "start" | "add" | "unlock";
interface Challenge { host: string; session?: string }
/** By the maker's line in the list of devices, which stays the same when it uses Face ID again. */
interface Invite { device: string }
interface Draft { passkey: NewPasskey; codeHash: string }
type OnceKind = Purpose | "draft" | "invite";

interface Host {
  storage: Pick<DurableObjectStorage, "sql" | "transactionSync">;
  /** Every open live connection of this object. */
  sockets(): WebSocket[];
  /** The owner's reset values that name this list. */
  ownerResets(): string[];
  /** When the server first saved something in that device's own workspace. */
  workspaceSince(workspaceId: string): Promise<number | null>;
  /** True when that device has opened this list, recorded by the list itself. */
  hasOpened(workspaceId: string): boolean;
  periods(): { waitMs?: number; historyMs?: number };
}

class Refused extends Error {
  constructor(message: string, readonly status: number, readonly extra: Record<string, unknown> = {}) { super(message); }
}
const reply = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { "cache-control": "no-store", ...headers } });
const bytesOf = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (letter) => letter.charCodeAt(0));
const textOf = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");

/** The challenge a passkey answered. Only used to find the stored one; the library compares it again. */
function challengeOf(credential: unknown): string {
  try {
    const { clientDataJSON } = (credential as RegistrationResponseJSON).response;
    const { challenge } = JSON.parse(new TextDecoder().decode(bytesOf(clientDataJSON))) as { challenge: unknown };
    if (typeof challenge === "string" && challenge.length < 200) return challenge;
  } catch { /* Not a passkey answer. */ }
  throw new Refused("Face ID didn’t finish. Try again.", 400);
}

export class ProfileLock {
  private readonly sql: SqlStorage;
  private noted = false;
  private readonly requests = new Map<string, { count: number; until: number }>();

  constructor(private readonly host: Host) {
    this.sql = host.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS profile_lock (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS profile_lock_passkeys (id TEXT PRIMARY KEY, public_key TEXT NOT NULL, counter INTEGER NOT NULL, transports TEXT NOT NULL, host TEXT NOT NULL, label TEXT NOT NULL, added_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS profile_lock_sessions (hash TEXT PRIMARY KEY, id TEXT NOT NULL, label TEXT NOT NULL, passkey TEXT NOT NULL, last_used INTEGER NOT NULL, renewed_at INTEGER NOT NULL, verified_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS profile_lock_once (kind TEXT NOT NULL, hash TEXT NOT NULL, payload TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY (kind, hash));
      CREATE TABLE IF NOT EXISTS profile_lock_devices (workspace TEXT PRIMARY KEY, first_seen INTEGER NOT NULL);`);
  }

  // Saved values -----------------------------------------------------------------------------

  private read<T>(key: string): T | null {
    const row = [...this.sql.exec<{ value: string }>("SELECT value FROM profile_lock WHERE key = ?", key)][0];
    return row ? JSON.parse(row.value) as T : null;
  }
  private write(key: string, value: unknown): void {
    this.sql.exec("INSERT OR REPLACE INTO profile_lock (key, value) VALUES (?, ?)", key, JSON.stringify(value));
  }

  /** The lock, after applying an owner reset. Each reset value counts once, also when nothing is locked. */
  private config(): Config | null {
    const resets = this.host.ownerResets();
    const used = resets.length ? this.read<string[]>("resets") ?? [] : [];
    // Every listed value is remembered together, so removing one later leaves nothing that looks new.
    const fresh = resets.filter((value) => !used.includes(value));
    if (fresh.length) {
      this.host.storage.transactionSync(() => {
        const had = this.read<Config>("lock") !== null;
        this.clear();
        this.write("resets", [...used, ...fresh]);
        if (had) this.write("ended", { how: "reset", at: Date.now() } satisfies LockEnded);
      });
    }
    return this.read<Config>("lock");
  }

  /** A random name for this list's passkeys. It stays the same after a lock ends, so a phone replaces
   * the passkey of an unfinished or earlier lock and doesn't offer one that no longer works. */
  private userId(): string {
    const saved = this.read<string>("user");
    if (saved) return saved;
    const created = newSecret();
    this.write("user", created);
    return created;
  }

  /** Off again. The list isn't touched. */
  private clear(): void {
    this.sql.exec("DELETE FROM profile_lock WHERE key IN ('lock', 'ended')");
    for (const table of ["profile_lock_passkeys", "profile_lock_sessions", "profile_lock_once"]) this.sql.exec(`DELETE FROM ${table}`);
  }

  private putOnce(kind: OnceKind, hash: string, payload: unknown, lifetime: number): void {
    const now = Date.now();
    this.sql.exec("DELETE FROM profile_lock_once WHERE expires <= ?", now);
    const [{ count }] = [...this.sql.exec<{ count: number }>("SELECT COUNT(*) AS count FROM profile_lock_once WHERE kind = ?", kind)];
    if (count >= MAX_ONCE[kind]) this.sql.exec("DELETE FROM profile_lock_once WHERE rowid IN (SELECT rowid FROM profile_lock_once WHERE kind = ? ORDER BY expires LIMIT ?)", kind, count - MAX_ONCE[kind] + 1);
    this.sql.exec("INSERT OR REPLACE INTO profile_lock_once (kind, hash, payload, expires) VALUES (?, ?, ?, ?)", kind, hash, JSON.stringify(payload), now + lifetime);
  }
  /** Reads and deletes in one step, so nothing can be used twice, whether or not it is then accepted. */
  private takeOnce<T>(kind: OnceKind, hash: string): T | null {
    const row = [...this.sql.exec<{ payload: string; expires: number }>("DELETE FROM profile_lock_once WHERE kind = ? AND hash = ? RETURNING payload, expires", kind, hash)][0];
    return row && row.expires > Date.now() ? JSON.parse(row.payload) as T : null;
  }

  private passkeys(): PasskeyRow[] {
    return [...this.sql.exec<PasskeyRow>("SELECT * FROM profile_lock_passkeys ORDER BY added_at")];
  }

  /** Remembers when a device first opened this list. Devices from before this was kept have no row. */
  noteDevice(workspaceId: string): void {
    this.sql.exec("INSERT OR IGNORE INTO profile_lock_devices (workspace, first_seen) VALUES (?, ?)", workspaceId, Date.now());
  }

  /** When this object was first used at all, for a workspace whose list asks how old it is. */
  noteWorkspace(): void {
    if (this.noted) return;
    this.noted = true;
    try {
      this.sql.exec("INSERT OR IGNORE INTO profile_lock (key, value) VALUES ('since', ?)", JSON.stringify(Date.now()));
    } catch (error) {
      // Only a note for later: it must not cost the person the answer they asked for.
      console.warn("Could not note when this workspace was first used.", error);
    }
  }
  workspaceSince(): number | null { return this.read<number>("since"); }

  // Who may enter ----------------------------------------------------------------------------

  private sessionByHash(hash: string | null): SessionRow | null {
    if (!hash) return null;
    const row = [...this.sql.exec<SessionRow>("SELECT * FROM profile_lock_sessions WHERE hash = ?", hash)][0];
    return row && row.last_used > Date.now() - SESSION_LIFETIME_MS ? row : null;
  }

  private sessionById(id: string): SessionRow | null {
    const row = [...this.sql.exec<{ hash: string }>("SELECT hash FROM profile_lock_sessions WHERE id = ?", id)][0];
    return this.sessionByHash(row?.hash ?? null);
  }

  /** Null when the request may go on to the list; otherwise the answer to give. */
  refusal(request: Request): Response | null {
    const config = this.config();
    if (!config || config.startsAt > Date.now() || this.sessionByHash(request.headers.get(SESSION_HASH_HEADER))) return null;
    // Not 403 or 400: nothing is wrong with the change, and the device keeps it until it signs in.
    return reply({ error: "Unlock to sync.", lock: "on" }, 401);
  }

  /** What an answer with the list also says about the lock. Nothing while there is none. */
  answerHeaders(request: Request): Record<string, string> {
    const config = this.config();
    if (!config) {
      // Everyone hears that a lock ended without its owner turning it off, or they would go on trusting it.
      const ended = this.ended();
      return ended ? { [LOCK_ENDED_HEADER]: writeLockEnded(ended) } : {};
    }
    const session = this.sessionByHash(request.headers.get(SESSION_HASH_HEADER));
    if (!session) return config.startsAt > Date.now() ? { [LOCK_NOTICE_HEADER]: writeLockNotice(config) } : {};
    const now = Date.now();
    if (now - session.last_used > DAY / 24) this.sql.exec("UPDATE profile_lock_sessions SET last_used = ? WHERE hash = ?", now, session.hash);
    if (now - session.renewed_at <= RENEW_MS) return {};
    this.sql.exec("UPDATE profile_lock_sessions SET renewed_at = ? WHERE hash = ?", now, session.hash);
    return { [RENEW_COOKIE_HEADER]: "1" };
  }

  /** Ties a live connection to the session it was opened with, so it ends with it. */
  bindSocket(socket: WebSocket, request: Request): void {
    socket.serializeAttachment?.({ session: request.headers.get(SESSION_HASH_HEADER) });
  }
  socketAllowed(socket: WebSocket): boolean {
    const config = this.config();
    if (!config || config.startsAt > Date.now()) return true;
    const attached = socket.deserializeAttachment?.() as { session?: string | null } | null | undefined;
    return this.sessionByHash(attached?.session ?? null) !== null;
  }
  private closeSignedOut(): void {
    for (const socket of this.host.sockets()) {
      if (!this.socketAllowed(socket)) try { socket.close(4401, "Unlock to sync"); } catch { /* Already gone. */ }
    }
  }

  // The lock's own requests ------------------------------------------------------------------

  /** Slows floods. In memory: a restart forgets it, and the secrets are long enough without it. A signed-in
   * device isn't counted, and actions are counted apart, so one person's tries rarely stop another's. */
  private limit(request: Request, name: string, most = MOST_REQUESTS[name] ?? 60, period = 5 * MINUTE): void {
    const now = Date.now();
    if (this.requests.size > 2000) for (const [key, { until }] of this.requests) if (until <= now) this.requests.delete(key);
    if (this.requests.size > 20_000) this.requests.clear();
    const key = `${name}:${request.headers.get(LOCK_CONTEXT_HEADERS.address) ?? ""}`;
    const seen = this.requests.get(key);
    const entry = seen && seen.until > now ? seen : { count: 0, until: now + period };
    entry.count += 1;
    this.requests.set(key, entry);
    if (entry.count > most) throw new Refused("Too many tries. Wait a few minutes.", 429);
  }

  private context(request: Request) {
    const value = (name: keyof typeof LOCK_CONTEXT_HEADERS) => request.headers.get(LOCK_CONTEXT_HEADERS[name]) ?? "";
    const origin = value("origin");
    return { origin, host: new URL(origin).hostname, device: value("device") || "Browser", workspace: value("workspace"), candidate: value("candidate"), name: value("profile"), local: value("local") === "1" };
  }

  private signedIn(request: Request): SessionRow {
    const session = this.config() && this.sessionByHash(request.headers.get(SESSION_HASH_HEADER));
    if (!session) throw new Refused("Unlock this device first.", 401, { unlock: true });
    return session;
  }
  /** Signed in, and Face ID was used in the last five minutes. */
  private fresh(request: Request): SessionRow {
    const session = this.signedIn(request);
    if (Date.now() - session.verified_at > FRESH_MS) throw new Refused("Use Face ID again to change this.", 401, { unlock: true });
    return session;
  }

  private startSession(request: Request, passkey: string): Record<string, string> {
    const { candidate, device } = this.context(request);
    if (!/^[a-f0-9]{64}$/.test(candidate)) throw new Refused("Try again.", 400);
    const now = Date.now();
    const before = this.sessionByHash(request.headers.get(SESSION_HASH_HEADER));
    // Signing in again gives a new secret, and the device stays one line in the list.
    if (before) {
      this.sql.exec("DELETE FROM profile_lock_sessions WHERE hash = ?", before.hash);
      for (const socket of this.host.sockets()) {
        const attached = socket.deserializeAttachment?.() as { session?: string } | null | undefined;
        if (attached?.session === before.hash) socket.serializeAttachment({ session: candidate });
      }
    }
    this.sql.exec("INSERT INTO profile_lock_sessions (hash, id, label, passkey, last_used, renewed_at, verified_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      candidate, before?.id ?? newSecret().slice(0, 16), device, passkey, now, now, now);
    this.sql.exec("DELETE FROM profile_lock_sessions WHERE last_used <= ? OR hash NOT IN (SELECT hash FROM profile_lock_sessions ORDER BY last_used DESC, rowid DESC LIMIT ?)", now - SESSION_LIFETIME_MS, MAX_SESSIONS);
    return { [SESSION_RESULT_HEADER]: "started" };
  }

  private ended(): LockEnded | null {
    const ended = this.read<LockEnded>("ended");
    return ended && Date.now() - ended.at < ENDED_MS ? ended : null;
  }

  private status(request: Request): LockStatus {
    const config = this.config();
    if (!config) {
      const ended = this.ended();
      return { state: "off", signedIn: false, ...(ended ? { ended } : {}) };
    }
    const session = this.sessionByHash(request.headers.get(SESSION_HASH_HEADER));
    const waiting = config.startsAt > Date.now();
    const { host } = this.context(request);
    return {
      state: waiting ? "waiting" : "on",
      signedIn: session !== null,
      ...(waiting ? { startsAt: config.startsAt, askedOn: config.askedOn } : {}),
      ...(session ? {
        devices: [...this.sql.exec<SessionRow>("SELECT * FROM profile_lock_sessions WHERE last_used > ? ORDER BY last_used DESC", Date.now() - SESSION_LIFETIME_MS)]
          .map((row) => ({ id: row.id, label: row.label, lastUsed: row.last_used, current: row.hash === session.hash })),
        passkeys: this.passkeys().map((row) => ({ id: row.id, label: row.label, addedAt: row.added_at, here: row.host === host })),
      } : {}),
    };
  }

  /** The best proof there is before a lock exists: this device has held this list, and its own
   * workspace has existed, for two weeks by the server's clock. */
  private async checkHistory(request: Request): Promise<void> {
    const { workspace, local } = this.context(request);
    if (!workspace || !this.host.hasOpened(workspace)) throw new Refused("This device hasn’t synced this list yet. Open To Do, then try again.", 403);
    const cutoff = Date.now() - (local ? this.host.periods().historyMs ?? HISTORY_MS : HISTORY_MS);
    const listed = [...this.sql.exec<{ first_seen: number }>("SELECT first_seen FROM profile_lock_devices WHERE workspace = ?", workspace)][0];
    const since = await this.host.workspaceSince(workspace);
    if ((listed && listed.first_seen > cutoff) || since === null || since > cutoff) {
      throw new Refused("Use a device that has had this profile for two weeks. It shows this list is yours.", 403);
    }
  }

  private async registrationOptions(request: Request, purpose: "start" | "add", session?: string) {
    const { host, name } = this.context(request);
    const { generateRegistrationOptions } = await import("@simplewebauthn/server");
    const options = await generateRegistrationOptions({
      rpName: "Pod", rpID: host, userName: name ? `Pod: ${name}` : "Pod", userDisplayName: name || "Pod", userID: bytesOf(this.userId()),
      timeout: CHALLENGE_MS, attestationType: "none", supportedAlgorithmIDs: ALGORITHMS,
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      excludeCredentials: purpose === "add" ? this.passkeys().filter((row) => row.host === host).map((row) => ({ id: row.id })) : [],
    });
    this.putOnce(purpose, await sha256(options.challenge), { host, session } satisfies Challenge, CHALLENGE_MS);
    return options;
  }

  private async takeChallenge(credential: unknown, purpose: Purpose, request: Request, session?: string): Promise<string> {
    const challenge = challengeOf(credential);
    const saved = this.takeOnce<Challenge>(purpose, await sha256(challenge));
    if (!saved || saved.host !== this.context(request).host || saved.session !== session) {
      throw new Refused("That took too long. Try again.", 400);
    }
    return challenge;
  }

  private async verifyNewPasskey(request: Request, credential: unknown, challenge: string): Promise<NewPasskey> {
    const { origin, host } = this.context(request);
    const { verifyRegistrationResponse } = await import("@simplewebauthn/server");
    const result = await verifyRegistrationResponse({
      response: credential as RegistrationResponseJSON, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: host,
      requireUserVerification: true, supportedAlgorithmIDs: ALGORITHMS,
    }).catch(() => null);
    if (!result?.verified || !result.registrationInfo.userVerified) throw new Refused("Face ID couldn’t be checked. Try again.", 400);
    const { id, publicKey, counter, transports } = result.registrationInfo.credential;
    return { id, public_key: textOf(publicKey), counter, transports: JSON.stringify(transports ?? []), host };
  }

  private savePasskey(passkey: NewPasskey, label: string): void {
    this.sql.exec("INSERT INTO profile_lock_passkeys (id, public_key, counter, transports, host, label, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      passkey.id, passkey.public_key, passkey.counter, passkey.transports, passkey.host, label, Date.now());
  }

  private async act(request: Request, body: Record<string, unknown>): Promise<Response> {
    const { action } = body;
    const { device, host, origin, local } = this.context(request);
    const ok = (data: object = {}, headers: Record<string, string> = {}) => reply(data, 200, headers);
    const mustBeOff = () => { if (this.config()) throw new Refused("This list already has a lock.", 409); };
    const mustExist = (): Config => {
      const config = this.config();
      if (!config) throw new Refused("This list isn’t locked.", 409);
      return config;
    };

    switch (action) {
      // Turning it on: make a passkey, save the code, type it back. Nothing counts before the last step.
      case "start-options": {
        mustBeOff();
        await this.checkHistory(request);
        return ok(await this.registrationOptions(request, "start"));
      }
      case "start": {
        mustBeOff();
        await this.checkHistory(request);
        const challenge = await this.takeChallenge(body.credential, "start", request);
        const passkey = await this.verifyNewPasskey(request, body.credential, challenge);
        const [code, draft] = [newRecoveryCode(), newSecret()];
        this.putOnce("draft", await sha256(draft), { passkey, codeHash: await sha256(code) } satisfies Draft, DRAFT_MS);
        return ok({ code, draft });
      }
      case "start-confirm": {
        const codeHash = await sha256(normalizeRecoveryCode(body.code) ?? "");
        const draftHash = await sha256(String(body.draft));
        return this.host.storage.transactionSync(() => {
          mustBeOff();
          const draft = this.takeOnce<Draft>("draft", draftHash);
          if (!draft || draft.codeHash !== codeHash) throw new Refused("That took too long. Start again.", 400);
          this.clear();
          const startsAt = Date.now() + (local ? this.host.periods().waitMs ?? WAIT_MS : WAIT_MS);
          this.write("lock", { startsAt, askedOn: device, codeHash } satisfies Config);
          this.savePasskey(draft.passkey, device);
          return ok({ startsAt }, this.startSession(request, draft.passkey.id));
        });
      }
      // Any device using the profile may say no. That only leaves the list as open as it was.
      case "cancel": {
        if (mustExist().startsAt <= Date.now()) throw new Refused("The lock has started. Unlock this device to change it.", 409);
        const ended: LockEnded = { how: "cancelled", on: device, at: Date.now() };
        this.host.storage.transactionSync(() => {
          this.clear();
          this.write("ended", ended);
        });
        return ok({ endedAt: ended.at }, { [SESSION_RESULT_HEADER]: "ended" });
      }

      // Signing a device in, and showing again that it is still the same person.
      case "unlock-options": {
        mustExist();
        const { generateAuthenticationOptions } = await import("@simplewebauthn/server");
        // No list of passkeys: that would tell a stranger which ones exist.
        const options = await generateAuthenticationOptions({ rpID: host, userVerification: "required", timeout: CHALLENGE_MS });
        this.putOnce("unlock", await sha256(options.challenge), { host } satisfies Challenge, CHALLENGE_MS);
        return ok(options);
      }
      case "unlock": {
        mustExist();
        const challenge = await this.takeChallenge(body.credential, "unlock", request);
        const response = body.credential as AuthenticationResponseJSON;
        const known = this.passkeys().find((row) => row.id === response.id && row.host === host);
        if (!known) throw new Refused("That passkey isn’t for this list.", 401);
        const { verifyAuthenticationResponse } = await import("@simplewebauthn/server");
        const result = await verifyAuthenticationResponse({
          response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: host, requireUserVerification: true,
          credential: { id: known.id, publicKey: bytesOf(known.public_key), counter: known.counter, transports: JSON.parse(known.transports) },
        }).catch(() => null);
        if (!result?.verified || !result.authenticationInfo.userVerified) throw new Refused("Face ID couldn’t be checked. Try again.", 401);
        // The check took time: the lock or this passkey may be gone by now.
        mustExist();
        const updated = [...this.sql.exec("UPDATE profile_lock_passkeys SET counter = ? WHERE id = ? AND counter = ? RETURNING id", result.authenticationInfo.newCounter, known.id, known.counter)];
        if (!updated.length) throw new Refused("Try again.", 409);
        return ok({}, this.startSession(request, known.id));
      }
      case "recover": {
        const given = await sha256(normalizeRecoveryCode(body.code) ?? "");
        // The right code always works: someone else's wrong ones at the same address must not lock the person out.
        if (mustExist().codeHash !== given) this.limit(request, "wrong-code", 10, 60 * MINUTE);
        if (mustExist().codeHash !== given) throw new Refused("That code isn’t right. Check each letter.", 401);
        return ok({}, this.startSession(request, "code"));
      }

      // Managing it.
      case "add-options": {
        const session = this.fresh(request);
        return ok(await this.registrationOptions(request, "add", session.hash));
      }
      case "add": {
        const session = this.fresh(request);
        const challenge = await this.takeChallenge(body.credential, "add", request, session.hash);
        const passkey = await this.verifyNewPasskey(request, body.credential, challenge);
        this.fresh(request);
        const saved = this.passkeys();
        if (saved.some((row) => row.id === passkey.id)) throw new Refused("This device already has one.", 409);
        if (saved.length >= MAX_PASSKEYS) throw new Refused("Remove a passkey first.", 409);
        this.savePasskey(passkey, device);
        return ok();
      }
      case "remove-passkey": {
        const session = this.fresh(request);
        const saved = this.passkeys();
        const passkey = saved.find((row) => row.id === body.id);
        if (!passkey) throw new Refused("That passkey is already gone.", 404);
        if (saved.length === 1) throw new Refused("This is the only one. Add another first, or turn the lock off.", 409);
        this.sql.exec("DELETE FROM profile_lock_passkeys WHERE id = ?", passkey.id);
        this.sql.exec("DELETE FROM profile_lock_sessions WHERE passkey = ? AND hash != ?", passkey.id, session.hash);
        this.closeSignedOut();
        return ok();
      }
      case "code": {
        this.fresh(request);
        const code = newRecoveryCode();
        const nextCodeHash = await sha256(code);
        this.write("lock", { ...mustExist(), nextCodeHash } satisfies Config);
        return ok({ code });
      }
      case "code-confirm": {
        const given = await sha256(normalizeRecoveryCode(body.code) ?? "");
        this.fresh(request);
        const { nextCodeHash, ...config } = mustExist();
        if (nextCodeHash !== given) throw new Refused("Another code was made since. Make a new one.", 409);
        this.write("lock", { ...config, codeHash: given } satisfies Config);
        return ok();
      }
      case "sign-out": {
        const session = this.signedIn(request);
        const own = body.id === undefined || body.id === session.id;
        this.sql.exec("DELETE FROM profile_lock_sessions WHERE id = ?", own ? session.id : String(body.id));
        this.closeSignedOut();
        return ok({}, own ? { [SESSION_RESULT_HEADER]: "ended" } : {});
      }
      case "turn-off": {
        this.fresh(request);
        this.host.storage.transactionSync(() => this.clear());
        return ok({}, { [SESSION_RESULT_HEADER]: "ended" });
      }
      default: throw new Refused("Unknown request.", 400);
    }
  }

  /** `/profile-lock` answers the app. The other two are for device links, and only the Worker asks them. */
  async serve(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    try {
      const reading = request.method === "GET";
      const known = this.config() !== null && this.sessionByHash(request.headers.get(SESSION_HASH_HEADER)) !== null;
      if (reading && !known) this.limit(request, "read");
      if (path === "/profile-lock" && reading) return reply(this.status(request));
      if (request.method !== "POST") return new Response(null, { status: 405 });
      const body = await request.json().catch(() => null) as Record<string, unknown> | null;
      if (!body || typeof body !== "object") throw new Refused("Unknown request.", 400);
      if (path === "/profile-lock") {
        if (!known && body.action !== "recover") this.limit(request, LIMITED.has(String(body.action)) ? String(body.action) : "other");
        return await this.act(request, body);
      }
      const link = await sha256(`link:${String(body.link)}`);
      if (path === "/profile-lock/invite") {
        // Without a lock, or from a device that isn't signed in, a link shares a workspace as it always did.
        if (!this.config() || !this.sessionByHash(request.headers.get(SESSION_HASH_HEADER))) return reply({ invited: false });
        this.putOnce("invite", link, { device: this.fresh(request).id } satisfies Invite, DRAFT_MS);
        return reply({ invited: true });
      }
      if (path === "/profile-lock/join") {
        // Signing out the device that made a link also ends the link.
        const invite = this.config() && this.takeOnce<Invite>("invite", link);
        if (!invite || !this.sessionById(invite.device)) return reply({ joined: false });
        return reply({ joined: true }, 200, this.startSession(request, "link"));
      }
      return new Response(null, { status: 404 });
    } catch (error) {
      if (error instanceof Refused) return reply({ error: error.message, ...error.extra }, error.status);
      throw error;
    }
  }
}
