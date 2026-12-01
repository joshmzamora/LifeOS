"use client";

import { useEffect, useState } from "react";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import { deviceLinkFromHash, normalizeDeviceLinkCode } from "@/lib/storage/device-link-code";
import { deviceLinkKey, mountedDeviceLink, profileLocalStorage } from "@/lib/storage/profile-storage";
import { getWorkspaceId, WORKSPACE_HEADER, WORKSPACE_ID_PATTERN } from "@/lib/storage/workspace";
import { calendarFeedSettingsStyles as styles } from "./lifeos-style-classes";

const activeProfile = () => resolvePersonalProfile(profileLocalStorage())?.id ?? "none";

export function DeviceLinkSettings() {
  const [code, setCode] = useState("");
  const [issued, setIssued] = useState("");
  const [link, setLink] = useState("");
  const [linked, setLinked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const readInvitation = () => {
      const incoming = deviceLinkFromHash(location.hash);
      if (!incoming) return;
      setCode(incoming);
      setMessage("");
      history.replaceState(history.state, "", location.pathname + location.search);
      document.getElementById("device-link")?.scrollIntoView({ block: "center" });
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

  async function pair(action: "create" | "redeem") {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const profile = activeProfile();
      const current = getWorkspaceId();
      const response = await fetch("/api/device-link", {
        method: "POST", cache: "no-store",
        headers: { "content-type": "application/json", [WORKSPACE_HEADER]: current },
        body: JSON.stringify({ action, profile, code: action === "redeem" ? code : undefined }),
      });
      const result = await response.json().catch(() => null) as {
        code?: unknown; workspaceId?: unknown; error?: unknown;
      } | null;
      if (!response.ok) throw new Error(typeof result?.error === "string" ? result.error : "Pairing failed. Try a new code.");
      if (action === "create") {
        const issuedCode = normalizeDeviceLinkCode(result?.code);
        if (!issuedCode) throw new Error("Could not create a code. Try again.");
        setIssued(issuedCode);
        setLink(new URL("/?view=settings#pair=" + issuedCode, location.origin).href);
      } else if (result?.workspaceId === current) {
        setMessage("This device already uses that workspace.");
      } else {
        const target = result?.workspaceId;
        if (typeof target !== "string" || !WORKSPACE_ID_PATTERN.test(target)) throw new Error("Invalid workspace.");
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

  return <section id="device-link" className={`lifeos-panel ${styles.card}`} aria-label="Link devices">
    <strong>Link devices</strong>
    <p className={styles.help}>{linked ? "This device uses a linked workspace." : "Create a code on the device that has your calendar."}</p>
    <div className={styles.actions}>
      <button type="button" disabled={busy} onClick={() => void pair("create")}>Create pairing code</button>
    </div>
    {issued && <>
      <p className={styles.help} role="status">Private code <strong>{issued.match(/.{4}/g)?.join("-")}</strong> works once and expires in 30 minutes.</p>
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
    <p className={styles.help}>On your other device, open the link or enter the code below using the same profile. Joining switches to its calendar and synced data. You can return to this device’s original workspace later.</p>
    <input className="lifeos-field" aria-label="Pairing code" autoComplete="off" autoCapitalize="characters" spellCheck={false}
      value={code} onChange={event => setCode(event.target.value)} maxLength={24} />
    <div className={styles.actions}>
      <button type="button" disabled={busy || !normalizeDeviceLinkCode(code)} onClick={() => void pair("redeem")}>Use this workspace</button>
      {linked && <button type="button" disabled={busy} onClick={() => {
        window.localStorage.removeItem(deviceLinkKey(activeProfile()));
        window.location.replace("/?view=week");
      }}>Return to original workspace</button>}
    </div>
    {message && <p role="status">{message}</p>}
  </section>;
}
