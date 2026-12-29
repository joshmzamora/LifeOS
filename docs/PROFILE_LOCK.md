# Lock with Face ID

An option in Settings. Off by default, and with it off nothing about Pod changes. Someone who turns it on makes a passkey; from then on the server gives out or changes that person's shared To Do list only for devices that signed in as them.

## What happens on this device?

| Action or message | Effect on the task list |
| --- | --- |
| **Switch** profiles | Pod reloads the selected profile. Switching leaves the previous profile’s session and saved data in place. |
| **Unlock to sync** | A saved copy may still open. Edits wait for an unlock. A device without a saved copy shows the locked state. |
| **Sign out here** | Pod tries to send waiting changes, signs out, clears this profile’s task snapshots on this device and reloads. Unsent edits remain queued until the next unlock. |
| Sign out a different device | The server ends that session. A copy already saved on the other device can remain visible. |
| **Turn off** the lock | The tasks remain. Anyone selecting that profile can access the list again. |

For local sign-out, follow `signOutHere` in `apps/web/src/components/profile-lock-settings.tsx` through `forgetTodoSnapshots` in `apps/web/src/lib/todos/todo-local-store.ts`. Clearing snapshots must preserve the pending queue. [Workspace linking](../README.md#what-follows-you-to-another-device) is a separate action.

## Threat model

**What is protected.** One thing: the list in `lifeos-shared-<josh|joel|arav>-todos-v1`, on the server: reading it, changing it, its live connection, recovery and import into or out of it, and every other route that could reach the same store.

**From whom.** Anyone who has Pod's address but not that person's passkey, recovery code or a signed-in device. That includes roommates.

**What proves who someone is.** Nothing does before the lock exists, because Pod has no accounts. So the first claim can't be proven, only made hard and visible:

| Rule | Why |
| --- | --- |
| Only a device that has held this list for 14 days, by the server's clock, and whose own workspace is at least as old, can start | A new visitor can't be first |
| Nothing is locked for 3 days. Every device using the profile says so and can cancel with one tap | The person finds out while it still costs nothing |
| Pod's owner can turn a lock off from Cloudflare | A wrong claim can always be undone, and nothing was deleted |

**What proves it afterwards.** A passkey (always with Face ID, a fingerprint or a PIN), the recovery code, or a one-time device link made by a signed-in device that used Face ID in the last 5 minutes. Changing the lock itself (passkeys, code, turning off) always needs that recent check.

**Decided to stay outside the lock.**
- The suite: chores and their stickers, plans, XP, Tide and Pod stats. It belongs to all three. Pod stats are daily numbers without anything a person wrote.
- A device's private workspace: Gym, events, the To Do document, preferences, followed events, the calendar link. It is personal, but it already needs its own long random key, which the Canvas bridge and calendar apps depend on. One person can also have several of these workspaces. Locking them is a possible later step.
- Copies already on a device. Pod opens from saved data at once, also offline or signed out. A lock can't recall what a device saved earlier; the phone's own passcode protects that.

**Known limits.**
- Anyone who opened the profile and came back two weeks later could start a lock: a roommate, or a patient visitor. Two weeks shows time, not who someone is. The notice, the 3 days and the owner reset are the answer to that, not a proof.
- Anyone can cancel during the 3 days. That only leaves the list as open as it was. Someone persistent could keep doing it. Every device then shows once that a lock was stopped, and a device that set one up says when the waiting lock is a different one.
- The notice appears in Pod. A person who doesn't open Pod for 3 days doesn't see it.
- Whoever controls the Cloudflare account or can deploy Pod controls the lock. Rolling back to a version without the lock opens every list again.
- A signed-in device stays signed in for up to 180 days without use. Whoever holds it unlocked can read the list. Sign it out from another device.
- Request limits are per address, counted for each action apart, and kept in memory. They slow floods; the 100-bit code and the passkey are what stop guessing. A signed-in device isn't limited, and the right recovery code always works. Thousands of unlock requests within seconds could still make someone's Face ID prompt expire; devices already signed in aren't affected.

## How it works

- **Where it is enforced:** inside the Durable Object that holds the list (`worker/profile-lock.ts`, called first in `LifeOSUserWithSharedTodos.fetch`). Every path to that object passes it, whichever route it came from, and only `/profile-lock` itself is exempt. Live connections remember their session and are checked again on every message and update.
- **How old a device's workspace is:** the first time the workspace was used, kept since this feature, or an older first change or saved setting. All are the server's own times. Using only To Do counts.
- **States:** off → `waiting` (3 days, list still open) → `on`. The change to `on` is a comparison with the clock, not a job that could fail.
- **Session:** a random 256-bit cookie per profile and device: `__Host-`, `HttpOnly`, `Secure`, `SameSite=Strict`, 180 days, renewed while used. The Worker passes on only its SHA-256 hash, and only the hash is stored. It holds nothing about the person.
- **Origin:** a request from a page that isn't Pod's is refused on every `/api` route and on both live connections, once, in `custom-worker.ts`. For the lock's own changes the origin must be present. A request without one can't come from a web page, so scripts such as the Canvas bridge keep working.
- **Passkeys:** checked with `@simplewebauthn/server` (exact version, loaded only when needed): challenge, origin, address, signature, user verification and counter. Challenges are random, stored in the object, valid for 5 minutes and deleted when first used. Each kind has its own room.
- **Recovery code:** 20 characters (100 random bits), shown once. The lock doesn't start until the person has typed its last four characters. It works until it is replaced; only a hash is stored.
- **When the server rejects a session:** the server answers 401 with `lock: "on"`. The app keeps the saved list and every queued change, says "Unlock to sync", and sends them after unlocking. Versions from before the lock treat it as being offline and also keep their queue.
- **Logs:** no code logs a token, code, credential or address. Request limits use a hash of the network address, in memory only.

## Another device

Any of these: Face ID with the same passkey (iCloud Keychain, Google and Windows sync them), scanning the QR code the browser offers, a link from Settings → Use Pod on another device (it stops signing in if the device that made it is signed out), or the recovery code. Then add a passkey of its own if it doesn't share one.

## Moving Pod to another web address

Passkeys and cookies belong to one web address, so neither works at a new one. The lock itself, the recovery code and device links are in the data and do. Each saved passkey records its address. To move: keep the old address up, make a device link there (or have the recovery code), open Pod at the new address, use it once, and choose Add a passkey. Before moving, check that everyone with a lock has their recovery code: Settings can make a new one.

## Owner reset

For someone locked out, or a lock that isn't theirs. It turns the lock off; the list and all its tasks stay.

1. Cloudflare dashboard → Workers → `lifeos` → Settings → Variables and Secrets.
2. Add a **Secret** called `POD_LOCK_RESET` with the profile and any new word, such as `josh 2027-01-05`. If the secret is already there, replace its value. For several profiles, separate them with commas or new lines.
3. Open that profile's To Do once. The lock is off.

A value without a word after the name does nothing. Each value works once for a profile, so it can stay there, and removing it does nothing. Use a new word next time. Nobody can do this from Pod itself.

## Testing

`POD_LOCK_WAIT_MS` and `POD_LOCK_HISTORY_MS` shorten the two periods. They count only when Pod runs on `localhost` or `127.0.0.1`. `e2e/profile-lock.e2e.ts` uses Chromium's virtual authenticator; `worker/profile-lock.test.ts` covers the rules and every route to the list. Face ID on a real iPhone still has to be checked by hand.
