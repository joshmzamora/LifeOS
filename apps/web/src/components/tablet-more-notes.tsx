"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { MoreHorizontal, NotebookPen } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { resolvePersonalProfile } from "@/lib/personalization/personal-profile";
import styles from "./tablet-more-notes.module.css";

function isWideStandaloneIpad(): boolean {
  const root = document.documentElement;
  if (root.dataset.lifeosStandalone !== "true") return false;
  const width = Math.round(window.visualViewport?.width ?? window.innerWidth);
  return width >= 1025 && width <= 1366 && navigator.maxTouchPoints > 0;
}

export function TabletMoreNotes() {
  const [sidebar, setSidebar] = useState<HTMLElement | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [profileActive, setProfileActive] = useState(false);
  const [active, setActive] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => {
      const next = isWideStandaloneIpad();
      setEnabled(next);
      setProfileActive(Boolean(resolvePersonalProfile(profileLocalStorage())));
      setSidebar(next ? document.querySelector<HTMLElement>(".sidebar") : null);
      setActive(root.dataset.lifeosNotesView === "true");
    };
    const observer = new MutationObserver(sync);
    observer.observe(root, {
      attributes: true,
      attributeFilter: ["data-lifeos-standalone", "data-lifeos-notes-view", "data-lifeos-tablet"],
    });
    window.addEventListener("resize", sync, { passive: true });
    window.visualViewport?.addEventListener("resize", sync, { passive: true });
    sync();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sync);
      window.visualViewport?.removeEventListener("resize", sync);
    };
  }, []);

  if (!enabled || !profileActive || !sidebar) return null;

  return createPortal(
    <section className={styles.more} aria-label="More">
      <div className={styles.label}><MoreHorizontal aria-hidden="true" size={14} /><span>More</span></div>
      <button
        type="button"
        data-active={active}
        onClick={() => {
          window.dispatchEvent(new Event("lifeos:close-gym"));
          window.dispatchEvent(new Event("lifeos:open-notes"));
        }}
      >
        <NotebookPen aria-hidden="true" size={19} />
        <span><strong>Notes</strong><small>Apple Pencil notebook</small></span>
      </button>
    </section>,
    sidebar,
  );
}
