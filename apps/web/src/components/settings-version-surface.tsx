"use client";

import { useEffect } from "react";
import webPackage from "../../package.json";
import preferenceStyles from "./preferences.module.css";

const VERSION_SURFACE_ATTRIBUTE = "data-lifeos-version-surface";

function buildVersionSection(): HTMLElement {
  const section = document.createElement("section");
  section.className = "settings-section";
  section.setAttribute(VERSION_SURFACE_ATTRIBUTE, "true");
  section.setAttribute("aria-labelledby", "about-settings");

  const heading = document.createElement("h2");
  heading.id = "about-settings";
  heading.textContent = "About";

  const list = document.createElement("div");
  list.className = preferenceStyles.preferenceList;

  const row = document.createElement("div");
  row.className = preferenceStyles.preferenceRow;

  const label = document.createElement("span");
  label.textContent = "Version";

  const value = document.createElement("strong");
  value.textContent = `v${webPackage.version}`;
  value.setAttribute("aria-label", `LifeOS version ${webPackage.version}`);

  row.append(label, value);
  list.append(row);
  section.append(heading, list);
  return section;
}

export function SettingsVersionSurface() {
  useEffect(() => {
    const sync = () => {
      const settings = document.querySelector<HTMLElement>(".settings-view");
      const existing = document.querySelector<HTMLElement>(`[${VERSION_SURFACE_ATTRIBUTE}]`);

      if (!settings) {
        existing?.remove();
        return;
      }

      if (existing?.parentElement === settings) return;
      existing?.remove();

      const section = buildVersionSection();
      const coordinator = settings.querySelector<HTMLElement>("[data-coordinator-settings], .coordinator-settings");
      if (coordinator) settings.insertBefore(section, coordinator);
      else settings.append(section);
    };

    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      document.querySelector<HTMLElement>(`[${VERSION_SURFACE_ATTRIBUTE}]`)?.remove();
    };
  }, []);

  return null;
}
