"use client";
import { profileLocalStorage } from "@/lib/storage/profile-storage";

import { Command, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CoordinatorComposer } from "@/components/coordinator-composer";
import { useLifeOSStore } from "@/lib/hooks/use-lifeos-store";
import { DEFAULT_PREFERENCES, loadPreferences, type LifeOSPreferences } from "@/lib/preferences/preferences";
import styles from "./universal-command.module.css";

export function UniversalCommand() {
  const [open, setOpen] = useState(false);
  const [hideMobileLauncher, setHideMobileLauncher] = useState(false);
  const sheetRef = useRef<HTMLElement>(null);
  const [preferences] = useState<LifeOSPreferences>(() =>
    typeof window === "undefined" ? DEFAULT_PREFERENCES : loadPreferences(profileLocalStorage()));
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
    if (!open) return;
    const sheet = sheetRef.current;
    if (!sheet) return;

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusableSelector = [
      "button:not([disabled])",
      "a[href]",
      "input:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      "[tabindex]:not([tabindex='-1'])",
    ].join(",");
    const focusable = Array.from(sheet.querySelectorAll<HTMLElement>(focusableSelector));
    (focusable[0] ?? sheet).focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;

      const items = Array.from(sheet.querySelectorAll<HTMLElement>(focusableSelector));
      if (items.length === 0) {
        event.preventDefault();
        sheet.focus();
        return;
      }

      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (!sheet.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus();
    };
  }, [open]);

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
          <section
            ref={sheetRef}
            className={styles.sheet}
            role="dialog"
            aria-modal="true"
            aria-label="LifeOS command center"
            tabIndex={-1}
          >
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
