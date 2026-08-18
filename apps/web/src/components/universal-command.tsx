"use client";

import { Command, X } from "lucide-react";
import { useEffect, useState } from "react";
import { CoordinatorComposer } from "@/components/coordinator-composer";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import { DEFAULT_PREFERENCES, loadPreferences, type LifeOSPreferences } from "@/lib/preferences/preferences";
import styles from "./universal-command.module.css";

export function UniversalCommand() {
  const [open, setOpen] = useState(false);
  const [hideMobileLauncher, setHideMobileLauncher] = useState(false);
  const [preferences] = useState<LifeOSPreferences>(() =>
    typeof window === "undefined" ? DEFAULT_PREFERENCES : loadPreferences(window.localStorage));
  const store = useLifeOSStore();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((current) => !current);
      }
      if (event.key === "Escape") setOpen(false);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("lifeos:open-command", onOpen);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("lifeos:open-command", onOpen);
    };
  }, []);

  useEffect(() => {
    const sync = () => {
      const standalone = document.documentElement.dataset.lifeosStandalone === "true";
      const phone = window.matchMedia("(max-width: 720px)").matches;
      const activeView = document.querySelector<HTMLElement>(".mobile-nav-wrap .primary-nav")?.dataset.activeView;
      setHideMobileLauncher(standalone && phone && activeView === "week");
    };

    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-active-view", "data-active"],
    });
    window.addEventListener("resize", sync);
    sync();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, []);

  return (
    <>
      <button
        type="button"
        className={styles.launcher}
        aria-label="Tell LifeOS what changed"
        aria-expanded={open}
        hidden={hideMobileLauncher}
        onClick={() => setOpen(true)}
      >
        <Command aria-hidden="true" size={17} />
        <span>Ask LifeOS</span>
      </button>

      {open && (
        <div className={styles.backdrop} role="presentation" onMouseDown={(event) => {
          if (event.currentTarget === event.target) setOpen(false);
        }}>
          <section className={styles.sheet} role="dialog" aria-modal="true" aria-label="LifeOS command center">
            <header className={styles.header}>
              <div>
                <span>Command center</span>
                <strong>Tell LifeOS what changed</strong>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close command center">
                <X aria-hidden="true" size={20} />
              </button>
            </header>
            <div className={styles.body}>
              <CoordinatorComposer
                snapshot={store.data}
                preferences={preferences}
                onPropose={store.proposeCommand}
                onApply={store.applyLifeChangeProposal}
                onApplied={() => {
                  void store.refresh();
                }}
              />
            </div>
          </section>
        </div>
      )}
    </>
  );
}
