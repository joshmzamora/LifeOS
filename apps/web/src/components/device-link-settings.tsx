"use client";

import { useEffect, useRef, useState } from "react";
import { ConfirmActionSheet } from "@/components/confirm-action-sheet";
import { PROFILES, switchProfile } from "@/lib/hooks/use-mobile-profiles-surface";
import { LOCK_CHANGED_EVENT, unlockDevice } from "@/lib/profile-lock/profile-lock-client";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { deviceLinkFromHash, deviceLinkProfileFromHash, normalizeDeviceLinkCode } from "@/lib/storage/device-link-code";
import { deviceLinkKey, mountedDeviceLink, profileLocalStorage } from "@/lib/storage/profile-storage";
import { onLeavingWorkspace, sendWaitingChanges } from "@/lib/storage/unsent-changes";
import { sendSavedDocument } from "@/lib/todos/todo-document-unsent";
import { getWorkspaceId, WORKSPACE_HEADER, WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace";
import { calendarFeedSettingsStyles as styles } from "./lifeos-style-classes";

const activeProfile = () => resolvePersonalProfile(profileLocalStorage())?.id ?? "none";

export function DeviceLinkSettings() {
  const [code, setCode] = useState("");
  /** The profile a pairing link names, when this device is using another one. */
  const [owner, setOwner] = useState<string | null>(null);
  const [issued, setIssued] = useState("");
  const [link, setLink] = useState("");
  const [linked, setLinked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  /** Asks before changes this workspace doesn't have yet are left behind. */
  const [leaving, setLeaving] = useState<"unlink" | "redeem" | null>(null);
  const answer = useRef<(leave: boolean) => void>(() => undefined);

  useEffect(() => onLeavingWorkspace(() => sendSavedDocument(getWorkspaceId())), []);

  useEffect(() => {
    const readInvitation = () => {
      const incoming = deviceLinkFromHash(location.hash);
      if (!incoming) return;
      setCode(incoming);
      const named = deviceLinkProfileFromHash(location.hash);
      setOwner(named === activeProfile() ? null : named);
      setMessage("");
      // The code stays in the address until it is used, so choosing a profile, which reloads, keeps it.
      const section = document.getElementById("device-link");
      const group = section?.closest("details");
      if (group) group.open = true;
      section?.scrollIntoView({ block: "center" });
    };
    const frame = requestAnimationFrame(() => {
      setLinked(Boolean(mountedDeviceLink()));
      readInvitation();
    });
    window.addEventListener("hashchange", readInvitation);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", readInvitation);
    };
  }, []);

  /** Resolves to false when the person would rather stay in this workspace for now. */
  async function readyToLeave(action: "unlink" | "redeem"): Promise<boolean> {
    setMessage("Sending your last changes…");
    const sent = await sendWaitingChanges();
    setMessage("");
    if (sent) return true;
    setLeaving(action);
    const leave = await new Promise<boolean>((resolve) => { answer.current = resolve; });
    setLeaving(null);
    return leave;
  }

  async function unlink() {
    if (busy) return;
    setBusy(true);
    if (await readyToLeave("unlink")) {
      window.localStorage.removeItem(deviceLinkKey(activeProfile()));
      window.location.replace("/?view=week");
    }
    setBusy(false);
  }

  async function pair(action: "create" | "redeem") {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const profile = action === "redeem" && owner ? owner : activeProfile();
      const current = getWorkspaceId();
      // Before the code is used, because it works once. Another profile's data isn't affected, and offline the code can't be used.
      if (action === "redeem" && profile === activeProfile() && navigator.onLine !== false && !await readyToLeave(action)) return;
      const ask = async () => {
        const response = await fetch("/api/device-link", {
          method: "POST", cache: "no-store",
          headers: { "content-type": "application/json", [WORKSPACE_HEADER]: current },
          body: JSON.stringify({ action, profile, code: action === "redeem" ? code : undefined }),
        });
        const result = await response.json().catch(() => null) as {
          code?: unknown; workspaceId?: unknown; error?: unknown; unlock?: unknown;
        } | null;
        return { response, result };
      };
      let { response, result } = await ask();
      // A link from a device that unlocked this list also unlocks the other one, so it takes Face ID.
      if (result?.unlock === true) {
        await unlockDevice();
        ({ response, result } = await ask());
      }
      if (!response.ok) throw new Error(typeof result?.error === "string" ? result.error : "Pairing failed. Try a new code.");
      if (action === "create") {
        const issuedCode = normalizeDeviceLinkCode(result?.code);
        if (!issuedCode) throw new Error("Could not create a code. Try again.");
        setIssued(issuedCode);
        setLink(new URL(`/?view=settings#pair=${issuedCode}&profile=${profile}`, location.origin).href);
      } else if (result?.workspaceId === current) {
        history.replaceState(history.state, "", location.pathname + location.search);
        window.dispatchEvent(new Event(LOCK_CHANGED_EVENT));
        setMessage("This device already uses that workspace.");
      } else {
        const target = result?.workspaceId;
        if (typeof target !== "string" || !WORKSPACE_ID_PATTERN.test(target)) throw new Error("Invalid workspace.");
        // A locked list couldn't take this device's changes before. The link may just have unlocked it, and
        // after linking they would be out of sight. A sync that began before the link says no once more.
        if (profile === activeProfile() && !await sendWaitingChanges()) await sendWaitingChanges();
        if (profile !== activeProfile()) await switchProfile(PROFILES.find(({ id }) => id === profile)?.id ?? null);
        if (target === window.localStorage.getItem(`lifeos.profile-workspace.${profile}.v1`)) {
          window.localStorage.removeItem(deviceLinkKey(profile));
        } else {
          window.localStorage.setItem(deviceLinkKey(profile), target);
        }
        window.location.replace("/?view=week");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not link this device.");
    } finally {
      setBusy(false);
    }
  }

  const ownerName = PROFILES.find(({ id }) => id === owner)?.label;
  return <section id="device-link" className={`lifeos-panel ${styles.card}`} aria-label="Link devices">
    <p className={styles.help}>{linked ? "This device is linked." : "Create a code here, then enter it on the other device."}</p>
    <div className={styles.actions}>
      <button type="button" disabled={busy} onClick={() => void pair("create")}>Create a code</button>
    </div>
    {issued && <>
      <p className={styles.help} role="status">Your code <strong>{issued.match(/.{4}/g)?.join("-")}</strong> works once and expires in 30 minutes.</p>
      <div className={styles.linkRow}>
        <input className="lifeos-field" aria-label="Private pairing link" readOnly value={link} onFocus={event => event.currentTarget.select()} />
        <button type="button" onClick={async () => {
          try {
            await navigator.clipboard.writeText(link);
            setMessage("Pairing link copied.");
          } catch { setMessage("Select the pairing link to copy it manually."); }
        }}>Copy pairing link</button>
      </div>
    </>}
    <p className={styles.help}>Or enter the code from the other device, with the same profile chosen on both. This one then shows that one’s workouts and settings, and you can go back.</p>
    <input className="lifeos-field" aria-label="Pairing code" autoComplete="off" autoCapitalize="characters" spellCheck={false}
      value={code} onChange={event => { setCode(event.target.value); setOwner(null); }} maxLength={24} />
    {owner && <p className={styles.help} role="status">{ownerName ? `This link is for ${ownerName}. Linking opens Pod as ${ownerName} on this device.` : "This link is from a visitor. Linking opens Pod as a visitor on this device."}</p>}
    <div className={styles.actions}>
      <button type="button" disabled={busy || !normalizeDeviceLinkCode(code)} onClick={() => void pair("redeem")}>Link</button>
      {linked && <button type="button" disabled={busy} onClick={() => void unlink()}>Unlink</button>}
    </div>
    {message && <p role="status">{message}</p>}
    <ConfirmActionSheet
      open={leaving !== null}
      title="Some changes may not be sent yet"
      message={leaving === "unlink"
        ? "Anything left stays on this device and is sent if you link it again."
        : "Anything left stays on this device and is sent once you unlink it."}
      confirmLabel={leaving === "unlink" ? "Unlink anyway" : "Link anyway"}
      cancelLabel={leaving === "unlink" ? "Stay linked" : "Not now"}
      onCancel={() => answer.current(false)}
      onConfirm={() => answer.current(true)}
    />
  </section>;
}
