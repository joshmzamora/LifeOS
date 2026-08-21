"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AppearancePreference } from "./appearance-preference";
import preferenceStyles from "./preferences.module.css";

export function AppearanceSettingsSurface() {
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    let current: HTMLElement | null = null;

    const sync = () => {
      const settings = document.querySelector<HTMLElement>(".settings-view");
      const calendar = settings?.querySelector<HTMLElement>('section[aria-labelledby="calendar-settings"]');
      if (!settings || !calendar) {
        if (current?.isConnected) current.remove();
        current = null;
        setHost(null);
        return;
      }

      if (current?.isConnected) return;
      current = document.createElement("div");
      current.dataset.lifeosAppearanceSettings = "true";
      calendar.insertAdjacentElement("beforebegin", current);
      setHost(current);
    };

    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });
    sync();

    return () => {
      observer.disconnect();
      current?.remove();
    };
  }, []);

  if (!host) return null;

  return createPortal(
    <section className="settings-section" aria-labelledby="appearance-settings">
      <h2 id="appearance-settings">Appearance</h2>
      <AppearancePreference />
      <p className={preferenceStyles.preferenceNote}>
        System follows your device automatically. Your selection stays on this device.
      </p>
    </section>,
    host,
  );
}
