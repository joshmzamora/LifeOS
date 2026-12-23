"use client";

/**
 * The profile button's sheet: the screens that are not tabs, and UTD's sites. Who you are is one small
 * line, because switching is rare: Switch turns it into the three of you. A new install, where nobody
 * was chosen yet, only asks who it is for. Opening a screen dispatches lifeos:open-screen, which the
 * app shell routes (components/lifeos-app.tsx).
 */
import { BookOpen, ChevronRight, CreditCard, GraduationCap, LayoutGrid, Library, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DESTINATIONS, openDestination } from "@/components/navigation";
import { PROFILES, useMobileProfilesSurface } from "@/lib/hooks/use-mobile-profiles-surface";
import { mobileProfilesSurfaceStyles as styles } from "@/components/lifeos-style-classes";
import { preloadLifeOSView } from "@/lib/navigation/view-preload";
import type { TabKey } from "@/lib/preferences/preferences";
import { usePreferences } from "@/lib/preferences/use-lifeos-preferences";

/** Phones reach these from here, unless they are tabs. A computer's sidebar lists them all. */
const SCREENS: TabKey[] = ["todo", "hours", "tide", "settings"];
const LABELS: Partial<Record<TabKey, string>> = { hours: "Campus hours" };

/** Official UT Dallas sites. Orion opens through Galaxy, as UTD asks. */
const UTD_LINKS: Array<{ label: string; href: string; icon: typeof BookOpen }> = [
  { label: "eLearning", href: "https://elearning.utdallas.edu/", icon: GraduationCap },
  { label: "Galaxy", href: "https://www.utdallas.edu/galaxy/", icon: LayoutGrid },
  { label: "CourseBook", href: "https://coursebook.utdallas.edu/", icon: BookOpen },
  { label: "Comet Card", href: "https://get.cbord.com/utdallas/", icon: CreditCard },
  { label: "Library", href: "https://library.utdallas.edu/", icon: Library },
];

const PROFILE_FOCUSABLE = 'button:not([disabled]),a[href],input:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function MobileProfilesSurface() {
  const { lookAround, open, asking, activeProfile, switching, selectProfile } = useMobileProfilesSurface();
  const { tabs } = usePreferences();
  const [choosing, setChoosing] = useState(false);
  const surfaceRef = useRef<HTMLElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  // A new install has to be answered: closed by a stray tap, it would quietly be Josh's.
  const close = () => { if (!asking) window.dispatchEvent(new Event("lifeos:close-profiles")); };
  const me = PROFILES.find(({ id }) => id === activeProfile);
  const screens = SCREENS.filter((tab) => !tabs.includes(tab));

  // The screens listed here slide in, so have them ready before one is tapped.
  useEffect(() => { if (open) for (const tab of SCREENS) preloadLifeOSView(DESTINATIONS[tab].view, DESTINATIONS[tab].section); }, [open]);

  useEffect(() => {
    if (!open) return;
    const surface = surfaceRef.current;
    if (!surface) return;
    const dialogSurface: HTMLElement = surface;
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogSurface.focus({ preventScroll: true });

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        if (!asking) window.dispatchEvent(new Event("lifeos:close-profiles"));
        return;
      }
      if (event.key !== "Tab") return;
      const items = Array.from(dialogSurface.querySelectorAll<HTMLElement>(PROFILE_FOCUSABLE));
      if (!items.length) { event.preventDefault(); return; }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const outside = active === dialogSurface || !dialogSurface.contains(active);
      if (event.shiftKey && (active === first || outside)) { event.preventDefault(); last.focus({ preventScroll: true }); }
      else if (!event.shiftKey && (active === last || outside)) { event.preventDefault(); first.focus({ preventScroll: true }); }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const restore = restoreFocusRef.current;
      restoreFocusRef.current = null;
      if (restore?.isConnected) restore.focus({ preventScroll: true });
      // However it closed, it opens on the one line again.
      setChoosing(false);
    };
  }, [open, asking]);

  if (!open) return null;

  const people = (
    <div className="profile-people" role="group" aria-label="Choose a profile">
      {PROFILES.map(({ id, label, initial }) => (
        <button key={id} type="button" data-active={(!asking && activeProfile === id) || undefined} aria-pressed={!asking && activeProfile === id} disabled={Boolean(switching)} onClick={() => { if (activeProfile === id && !asking) setChoosing(false); else void selectProfile(id); }}>
          <span className={styles.avatar} aria-hidden="true">{initial}</span>{switching === id ? "Switching…" : label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="sheet-backdrop" role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <section ref={surfaceRef} className={styles.surface} role="dialog" aria-modal="true" aria-label={asking || choosing ? "Who are you?" : "Profiles"} tabIndex={-1}>
        {asking ? <>
          <header className={styles.header}><h2>Who are you?</h2></header>
          {people}
          <button type="button" className="event-more" onClick={lookAround}>Just looking around</button>
        </> : <>
          <header className={styles.header}>
            {/* Someone looking around isn't one of them, and isn't shown who lives here until they say so. */}
            {choosing ? <h2>Who are you?</h2> : <>
              <span className={styles.avatar} aria-hidden="true">{me?.initial ?? "Y"}</span>
              <h2>{me?.label ?? "Just looking"}</h2>
              <button type="button" className="profile-switch" onClick={() => { setChoosing(true); surfaceRef.current?.focus({ preventScroll: true }); }}>{me ? "Switch" : "I live here"}</button>
            </>}
            <button type="button" aria-label="Close profiles" onClick={close}><X size={18} aria-hidden="true" /></button>
          </header>
          {choosing && people}
          {screens.length > 0 && (
            <nav className="lifeos-profile-links" aria-label="More screens">
              {screens.map((tab) => {
                const { icon: Icon, label } = DESTINATIONS[tab];
                return (
                  <button key={tab} type="button" onClick={() => openDestination(tab)}>
                    <Icon size={20} aria-hidden="true" /><strong>{LABELS[tab] ?? label}</strong><ChevronRight size={17} aria-hidden="true" />
                  </button>
                );
              })}
            </nav>
          )}
          <nav className="lifeos-profile-sites" aria-label="UT Dallas sites">
            {UTD_LINKS.map(({ label, href, icon: Icon }) => (
              <a key={label} href={href} target="_blank" rel="noreferrer"><span aria-hidden="true"><Icon size={21} /></span>{label}</a>
            ))}
          </nav>
        </>}
      </section>
    </div>
  );
}
