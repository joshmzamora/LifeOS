"use client";

/**
 * The profile button's sheet: switch profile, open the More screens (
 * Campus hours, Settings), jump to UTD sites, and pick an appearance.
 * Same for every profile. Opening a screen dispatches lifeos:open-screen,
 * which the app shell routes (components/lifeos-app.tsx).
 */
import { BookOpen, Check, ChevronRight, Clock3, CreditCard, ExternalLink, Fish, GraduationCap, LayoutGrid, Library, NotebookPen, Settings, X } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { openDestination, type AppView, type UtdSection } from "@/components/navigation";
import { PROFILES, useMobileProfilesSurface } from "@/lib/hooks/use-mobile-profiles-surface";
import { mobileProfilesSurfaceStyles as styles } from "@/components/lifeos-style-classes";
import { APPEARANCE_CHANGE_EVENT, loadAppearance, saveAppearance, type LifeOSAppearance } from "@/lib/preferences/appearance";
import { profileLocalStorage } from "@/lib/storage/profile-storage";
import { preloadLifeOSView } from "@/lib/navigation/view-preload";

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

const APPEARANCE_OPTIONS: Array<{ id: LifeOSAppearance; label: string }> = [
  { id: "sunset", label: "Sunset" },
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
];

const MORE_SCREENS: Array<{ label: string; detail: string; icon: typeof Clock3; view?: AppView; section?: UtdSection }> = [
  { label: "Tide", detail: "The suite's orca, XP and standings", icon: Fish },
  { label: "To Do", detail: "The same list on every device", icon: NotebookPen, view: "todo" },
  { label: "Campus hours", detail: "What's open at UT Dallas", icon: Clock3, view: "utd", section: "hours" },
  { label: "Settings", detail: "Tabs, layouts, colors, calendar, devices", icon: Settings, view: "settings" },
];

/** Official UT Dallas sites. Orion opens through Galaxy, as UTD asks. */
const UTD_LINKS: Array<{ label: string; href: string; icon: typeof Clock3 }> = [
  { label: "Galaxy", href: "https://www.utdallas.edu/galaxy/", icon: LayoutGrid },
  { label: "eLearning", href: "https://elearning.utdallas.edu/", icon: GraduationCap },
  { label: "CourseBook", href: "https://coursebook.utdallas.edu/", icon: BookOpen },
  { label: "Comet Card", href: "https://get.cbord.com/utdallas/", icon: CreditCard },
  { label: "Library", href: "https://library.utdallas.edu/", icon: Library },
];

const PROFILE_FOCUSABLE = 'button:not([disabled]),a[href],input:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function MobileProfilesSurface() {
  const { open, activeProfile, switching, selectProfile } = useMobileProfilesSurface();
  const appearance = useSyncExternalStore(subscribeAppearance, clientAppearance, () => "system" as LifeOSAppearance);
  const surfaceRef = useRef<HTMLElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const close = () => window.dispatchEvent(new Event("lifeos:close-profiles"));

  // The screens listed here slide in, so have them ready before one is tapped.
  useEffect(() => { if (open) for (const { view, section } of MORE_SCREENS) if (view) preloadLifeOSView(view, section); }, [open]);

  useEffect(() => {
    if (!open) return;
    const surface = surfaceRef.current;
    if (!surface) return;
    const dialogSurface: HTMLElement = surface;
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const preferred = dialogSurface.querySelector<HTMLElement>('[data-active="true"]') ?? dialogSurface;
    preferred.focus({ preventScroll: true });

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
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
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="sheet-backdrop" role="presentation" onPointerDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <section ref={surfaceRef} className={styles.surface} role="dialog" aria-modal="true" aria-labelledby="lifeos-profiles-title" tabIndex={-1}>
        <header className={styles.header}>
          <h2 id="lifeos-profiles-title">Profiles</h2>
          <button type="button" aria-label="Close profiles" onClick={close}><X size={18} aria-hidden="true" /></button>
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

        <section className="lifeos-profile-group" aria-labelledby="lifeos-profile-more">
          <h3 id="lifeos-profile-more">More</h3>
          <nav className="lifeos-profile-links" aria-label="More screens">
            {MORE_SCREENS.map(({ label, detail, icon: Icon, view, section }) => (
              <button key={label} type="button" onClick={() => {
                if (view) window.dispatchEvent(new CustomEvent("lifeos:open-screen", { detail: { view, section } }));
                else { close(); openDestination("tide"); }
              }}>
                <span className="lifeos-profile-link-icon" aria-hidden="true"><Icon size={18} /></span>
                <span className="lifeos-profile-link-copy"><strong>{label}</strong><small>{detail}</small></span>
                <ChevronRight size={17} aria-hidden="true" />
              </button>
            ))}
          </nav>
        </section>

        <section className="lifeos-profile-group" aria-labelledby="lifeos-profile-utd">
          <h3 id="lifeos-profile-utd">UT Dallas</h3>
          <nav className="lifeos-profile-sites" aria-label="UT Dallas sites">
            {UTD_LINKS.map(({ label, href, icon: Icon }) => (
              <a key={label} href={href} target="_blank" rel="noreferrer">
                <Icon size={18} aria-hidden="true" /><span>{label}</span><ExternalLink size={13} aria-hidden="true" />
              </a>
            ))}
          </nav>
        </section>

        <section className="lifeos-profile-group lifeos-profile-appearance" aria-labelledby="lifeos-profile-appearance">
          <h3 id="lifeos-profile-appearance">Appearance</h3>
          <div className="lifeos-segmented lifeos-profile-appearance-options" role="group" aria-label="Appearance mode">
            {APPEARANCE_OPTIONS.map((option) => (
              <button key={option.id} type="button" data-active={appearance === option.id} aria-pressed={appearance === option.id}
                onClick={() => saveAppearance(option.id)}>
                {option.label}
              </button>
            ))}
          </div>
        </section>
      </section>
    </div>
  );
}
