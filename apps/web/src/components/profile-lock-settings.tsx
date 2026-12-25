"use client";

/** Settings → Lock with Face ID. The rules are the server's; read docs/PROFILE_LOCK.md. */
import { useCallback, useEffect, useState } from "react";
import { ConfirmActionSheet } from "@/components/confirm-action-sheet";
import { calendarFeedSettingsStyles as styles, preferencesStyles as rows } from "@/components/lifeos-style-classes";
import { lockDay } from "@/components/profile-lock-notice";
import { LOCK_CHANGED_EVENT, addPasskey, changeLock, newCode, readLockStatus, startLock, unlockDevice } from "@/lib/profile-lock/profile-lock-client";
import { displayRecoveryCode, normalizeRecoveryCode, type LockStatus } from "@/lib/profile-lock/protocol";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { sendWaitingChanges } from "@/lib/storage/unsent-changes";
import { forgetTodoSnapshot } from "@/lib/todos/todo-local-store";

const day = (time: number) => new Date(time).toLocaleDateString("en-US", { month: "short", day: "numeric" });
/** Two phones look the same here, so today's say when. */
const lastUsed = (time: number) => day(time) === day(Date.now()) ? `today, ${new Date(time).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : day(time);

type Question = { title: string; message: string; label: string; run(): Promise<void> };

/** Shown once. Typing the end of it back is what makes it count. */
function RecoveryCode({ code, busy, onSaved }: { code: string; busy: boolean; onSaved(): void }) {
  const [typed, setTyped] = useState("");
  const [copied, setCopied] = useState(false);
  const matches = typed.trim().toUpperCase() === code.slice(-4);
  return (
    <>
      <p className={styles.help}>Save this recovery code. It opens your list if you lose your devices, and Pod shows it only now.</p>
      <p className="lock-code" data-testid="recovery-code">{displayRecoveryCode(code)}</p>
      <div className={styles.actions}>
        <button type="button" onClick={() => void navigator.clipboard.writeText(displayRecoveryCode(code)).then(() => setCopied(true), () => undefined)}>{copied ? "Copied" : "Copy"}</button>
      </div>
      <form className={styles.linkRow} onSubmit={(event) => { event.preventDefault(); if (matches) onSaved(); }}>
        <input className="lifeos-field" aria-label="Last four characters of the code" placeholder="Its last four characters" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={8}
          value={typed} onChange={(event) => setTyped(event.target.value)} />
        <button type="submit" disabled={busy || !matches}>I saved it</button>
      </form>
    </>
  );
}

export function ProfileLockSettings() {
  const [status, setStatus] = useState<LockStatus | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  /** A code just made: with a draft it finishes turning the lock on, without one it replaces the old code. */
  const [made, setMade] = useState<{ code: string; draft?: string } | null>(null);
  const [recovering, setRecovering] = useState(false);
  const [typedCode, setTypedCode] = useState("");
  const [question, setQuestion] = useState<Question | null>(null);

  const read = useCallback(async () => {
    try {
      setStatus(await readLockStatus());
    } catch (error) {
      setMessage((error as Error).message);
    }
  }, []);
  useEffect(() => {
    const again = () => void read();
    const frame = requestAnimationFrame(again);
    window.addEventListener(LOCK_CHANGED_EVENT, again);
    return () => { cancelAnimationFrame(frame); window.removeEventListener(LOCK_CHANGED_EVENT, again); };
  }, [read]);

  async function run(work: () => Promise<unknown>, done = "") {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await work();
      setMessage(done);
      await read();
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const signOutHere = async () => {
    await sendWaitingChanges();
    await changeLock("sign-out");
    forgetTodoSnapshot(profileLocalStorage());
    window.location.reload();
  };
  const ended = status?.ended && (status.ended.how === "cancelled" ? `A lock was stopped on ${day(status.ended.at)} from: ${status.ended.on}.` : `Pod’s owner turned the lock off on ${day(status.ended.at)}.`);

  return (
    <section className={`lifeos-panel ${styles.card}`} aria-label="Lock with Face ID">
      {!status && <div className={styles.actions}>{message ? <button type="button" onClick={() => { setMessage(""); void read(); }}>Try again</button> : <p className={styles.help}>Loading…</p>}</div>}

      {status && made && <RecoveryCode code={made.code} busy={busy} onSaved={() => void run(async () => {
        await changeLock(made.draft ? "start-confirm" : "code-confirm", made);
        setMade(null);
      }, made.draft ? "" : "Your new code works now. The old one doesn’t.")} />}

      {status?.state === "off" && !made && <>
        <p className={styles.help}>Anyone with Pod’s link can open your To Do. With a lock, only devices you unlock with Face ID can. Chores and Tide stay shared.</p>
        {ended && <p className={styles.help}>{ended}</p>}
        <div className={styles.actions}><button type="button" disabled={busy} onClick={() => void run(async () => setMade(await startLock()))}>Set up</button></div>
      </>}

      {status?.state === "waiting" && <p className={styles.help}>Your To Do locks on <strong>{lockDay(status.startsAt!)}</strong>. {status.signedIn
        ? "Until then your other devices show this and can stop it, so nobody can lock a list that isn’t theirs."
        : `Asked for on: ${status.askedOn}. If that wasn’t you, stop it.`}</p>}
      {status?.state === "on" && <p className={styles.help}>{status.signedIn ? "Your To Do is locked. This device is unlocked." : "This To Do is locked. What’s saved here stays, and new changes wait until you unlock."}</p>}

      {status && status.state !== "off" && !status.signedIn && <>
        <div className={styles.actions}>
          <button type="button" disabled={busy} onClick={() => void run(unlockDevice)}>Unlock with Face ID</button>
          <button type="button" disabled={busy} aria-expanded={recovering} onClick={() => setRecovering(!recovering)}>Use recovery code</button>
        </div>
        {recovering && <form className={styles.linkRow} onSubmit={(event) => { event.preventDefault(); void run(async () => { await changeLock("recover", { code: typedCode }); setTypedCode(""); setRecovering(false); }, "Unlocked. Add a passkey if this device doesn’t have one."); }}>
          <input className="lifeos-field" aria-label="Recovery code" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={40} value={typedCode} onChange={(event) => setTypedCode(event.target.value)} />
          <button type="submit" disabled={busy || !normalizeRecoveryCode(typedCode)}>Unlock</button>
        </form>}
      </>}

      {status?.signedIn && !made && <>
        <ul className={rows.preferenceList} aria-label="Signed-in devices">
          {status.devices?.map((device) => <li key={device.id} className={rows.preferenceRow}>
            <span>{device.label}<small>{device.current ? "This device" : `Used ${lastUsed(device.lastUsed)}`}</small></span>
            {!device.current && <button type="button" className="lifeos-action" disabled={busy} aria-label={`Sign out ${device.label}, used ${lastUsed(device.lastUsed)}`} onClick={() => void run(() => changeLock("sign-out", { id: device.id }), "Signed out.")}>Sign out</button>}
          </li>)}
        </ul>
        <ul className={rows.preferenceList} aria-label="Passkeys">
          {status.passkeys?.map((passkey) => <li key={passkey.id} className={rows.preferenceRow}>
            <span>Passkey from {passkey.label}<small>Added {day(passkey.addedAt)}{passkey.here ? "" : ", for Pod’s other address"}</small></span>
            {status.passkeys!.length > 1 && <button type="button" className="lifeos-action" disabled={busy} aria-label={`Remove passkey from ${passkey.label}, added ${day(passkey.addedAt)}`} onClick={() => setQuestion({
              title: "Remove this passkey?", message: "Devices that signed in with it are signed out.", label: "Remove", run: () => changeLock("remove-passkey", { id: passkey.id }),
            })}>Remove</button>}
          </li>)}
        </ul>
        <div className={styles.actions}>
          <button type="button" disabled={busy} onClick={() => void run(addPasskey, "Passkey added.")}>Add a passkey</button>
          <button type="button" disabled={busy} onClick={() => void run(async () => setMade(await newCode()))}>New recovery code</button>
          {status.state === "on" && <button type="button" disabled={busy} onClick={() => setQuestion({
            title: "Sign out here?", message: "Your To Do leaves this device. Changes that aren’t sent yet stay until you unlock again.", label: "Sign out", run: signOutHere,
          })}>Sign out here</button>}
          {status.state === "on" && <button type="button" className={styles.danger} disabled={busy} onClick={() => setQuestion({
            title: "Turn off the lock?", message: "Anyone with Pod’s link can open and change your To Do again. Your tasks stay.", label: "Turn off", run: () => changeLock("turn-off"),
          })}>Turn off</button>}
        </div>
      </>}
      {status?.state === "waiting" && !made && <div className={styles.actions}><button type="button" className={styles.danger} disabled={busy} onClick={() => void run(() => changeLock("cancel"))}>Stop it</button></div>}

      {message && <p className={styles.help} role="status">{message}</p>}
      <ConfirmActionSheet open={question !== null} title={question?.title ?? ""} message={question?.message ?? ""} confirmLabel={question?.label ?? ""} destructive
        onCancel={() => setQuestion(null)}
        onConfirm={() => { const asked = question; setQuestion(null); if (asked) void run(asked.run); }} />
    </section>
  );
}
