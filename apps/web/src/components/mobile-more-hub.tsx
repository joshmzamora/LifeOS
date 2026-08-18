"use client";

import { Inbox, School, Settings } from "lucide-react";
import { useEffect, useState } from "react";
import styles from "./mobile-more-hub.module.css";

interface MobileMoreHubProps {
  onOpenInbox(): void;
}

export function MobileMoreHub({ onOpenInbox }: MobileMoreHubProps) {
  const [utdEnabled, setUtdEnabled] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setUtdEnabled(root.dataset.lifeosUtdEnabled === "true");
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["data-lifeos-utd-enabled"] });
    sync();
    return () => observer.disconnect();
  }, []);

  const openUtd = () => {
    document.querySelector<HTMLButtonElement>('[data-lifeos-utd-nav="true"]')?.click();
  };

  const openSettings = () => {
    document.querySelector<HTMLElement>(".settings-view")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <section className={styles.root} aria-labelledby="mobile-more-title">
      <header>
        <p>LifeOS</p>
        <h1 id="mobile-more-title">More</h1>
      </header>
      <div className={styles.destinations}>
        <button type="button" onClick={onOpenInbox}>
          <span className={styles.icon}><Inbox aria-hidden="true" size={22} /></span>
          <span><strong>Inbox</strong><small>Tasks waiting for you</small></span>
        </button>
        {utdEnabled && (
          <button type="button" onClick={openUtd}>
            <span className={styles.icon}><School aria-hidden="true" size={22} /></span>
            <span><strong>UTD</strong><small>Campus, classes, dining, and more</small></span>
          </button>
        )}
        <button type="button" onClick={openSettings}>
          <span className={styles.icon}><Settings aria-hidden="true" size={22} /></span>
          <span><strong>Settings</strong><small>Routines, coordinator, backups</small></span>
        </button>
      </div>
    </section>
  );
}
