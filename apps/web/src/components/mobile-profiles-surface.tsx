"use client";

import { Check, X } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { PROFILES, useMobileProfilesSurface } from "@/lib/hooks/use-mobile-profiles-surface";
import { mobileProfilesSurfaceStyles as styles } from "@/components/lifeos-style-classes";
import { APPEARANCE_CHANGE_EVENT, loadAppearance, saveAppearance, type LifeOSAppearance } from "@/lib/preferences/appearance";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { isBasicProfile } from "@/lib/personalization/profile-access";

function subscribeAppearance(onStoreChange: () => void): () => void {
  window.addEventListener(APPEARANCE_CHANGE_EVENT, onStoreChange);
  window.addEventListener("storage", onStoreChange);
  return () => {
    window.removeEventListener(APPEARANCE_CHANGE_EVENT, onStoreChange);
    window.removeEventListener("storage", onStoreChange);
  };
}

function clientAppearance(): LifeOSAppearance {
  try { return loadAppearance(profileLocalStorage()); } catch { return "system"; }
}

const BASIC_APPEARANCE_OPTIONS: Array<{ id: LifeOSAppearance; label: string }> = [
  { id: "sunset", label: "Sunset" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
];

const PROFILE_FOCUSABLE = [
  "button:not([disabled])",
  "a[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

export function MobileProfilesSurface() {
  const { open, activeProfile, switching, selectProfile } = useMobileProfilesSurface();
  const appearance = useSyncExternalStore(subscribeAppearance, clientAppearance, () => "system" as LifeOSAppearance);
  const surfaceRef = useRef<HTMLElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const surface = surfaceRef.current;
    if (!surface) return;
    const dialogSurface: HTMLElement = surface;

    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusable = Array.from(dialogSurface.querySelectorAll<HTMLElement>(PROFILE_FOCUSABLE));
    const preferred = dialogSurface.querySelector<HTMLElement>('[data-active="true"]') ?? focusable[0] ?? dialogSurface;
    preferred.focus({ preventScroll: true });

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        window.dispatchEvent(new Event("lifeos:close-profiles"));
        return;
      }
      if (event.key !== "Tab") return;

      const items = Array.from(dialogSurface.querySelectorAll<HTMLElement>(PROFILE_FOCUSABLE));
      if (items.length === 0) {
        event.preventDefault();
        dialogSurface.focus({ preventScroll: true });
        return;
      }

      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const restore = restoreFocusRef.current;
      restoreFocusRef.current = null;
      if (restore?.isConnected) restore.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="sheet-backdrop" role="presentation" onPointerDown={(event) => {
      if (event.target === event.currentTarget) window.dispatchEvent(new Event("lifeos:close-profiles"));
    }}>
    <section
      ref={surfaceRef}
      className={styles.surface}
      role="dialog"
      aria-modal="true"
      aria-labelledby="lifeos-profiles-title"
      tabIndex={-1}
    >
      <header className={styles.header}>
        <h2 id="lifeos-profiles-title">Profiles</h2>
        <button type="button" aria-label="Close profiles" onClick={() => window.dispatchEvent(new Event("lifeos:close-profiles"))}><X size={18} aria-hidden="true" /></button>
      </header>
      <section className={styles.list} aria-label="Choose a profile">
        {PROFILES.map((profile) => {
          const active = activeProfile === profile.id;
          const pending = switching === profile.id;
          return (
            <button key={profile.id} type="button" className={styles.profile} data-active={active} disabled={Boolean(switching)} onClick={() => void selectProfile(profile.id)}>
              <span className={styles.avatar} aria-hidden="true">{profile.initial}</span>
              <span className={styles.copy}>
                <strong>{profile.label}</strong>
                <small>{pending ? "Switching…" : active ? "Current profile" : "Switch profile"}</small>
              </span>
              {active && <Check className={styles.check} aria-hidden="true" size={22} />}
            </button>
          );
        })}
      </section>
      {isBasicProfile(activeProfile) && (
        <section className="lifeos-profile-appearance" aria-label="Appearance">
          <strong>Appearance</strong>
          <div className="lifeos-segmented lifeos-profile-appearance-options" role="group" aria-label="Appearance mode">
            {BASIC_APPEARANCE_OPTIONS.map((option) => (
              <button key={option.id} type="button" data-active={appearance === option.id} aria-pressed={appearance === option.id}
                onClick={() => saveAppearance(option.id)}>
                {option.label}
              </button>
            ))}
          </div>
        </section>
      )}
    </section>
    </div>
  );
}
