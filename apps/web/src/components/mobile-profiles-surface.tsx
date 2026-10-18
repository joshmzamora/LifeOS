"use client";

import { Check, UserRound, X } from "lucide-react";
import { useModalFocus } from "@/components/modal-sheet";
import { PROFILES, useMobileProfilesSurface } from "@/lib/hooks/use-mobile-profiles-surface";
import { mobileProfilesSurfaceStyles as styles } from "@/components/lifeos-style-classes";

export function MobileProfilesSurface() {
  const { open, activeProfile, switching, selectProfile } = useMobileProfilesSurface();
  const surfaceRef = useModalFocus<HTMLElement>(open, {
    onClose: () => window.dispatchEvent(new Event("lifeos:close-profiles")),
  });

  if (!open) return null;

  return (
    <section
      ref={surfaceRef}
      className={styles.surface}
      role="dialog"
      aria-modal="true"
      aria-labelledby="lifeos-profiles-title"
      tabIndex={-1}
    >
      <header className={styles.header}>
        <div><span>LifeOS</span><h1 id="lifeos-profiles-title" className="lifeos-page-title">Profiles</h1></div>
        <div className={styles.headerActions}>
          <UserRound aria-hidden="true" size={27} />
          <button type="button" aria-label="Close profiles" onClick={() => window.dispatchEvent(new Event("lifeos:close-profiles"))}><X size={18} /></button>
        </div>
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
    </section>
  );
}
