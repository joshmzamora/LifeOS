"use client";

/**
 * The parts of Settings that change how LifeOS looks and what it shows. Every
 * profile has the same choices; each one saves its own, and linked devices share them.
 */
import { ArrowDown, ArrowUp, ChevronRight, Dumbbell, Palette, PanelBottom, Plus, X, type LucideIcon } from "lucide-react";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { AppearancePreference } from "@/components/appearance-preference";
import { DESTINATIONS, moveTab } from "@/components/navigation";
import { setOceanMotion, useOceanMotion } from "@/components/orca-scene";
import { onRadioKeys } from "@/components/radio-keys";
import { preferencesStyles as styles } from "@/components/lifeos-style-classes";
import { currentGymSplit, gymStateInUnit, gymAfter, loadGymState, saveGymState, selectGymSplit, type GymSplit, type GymState, type GymUnit } from "@/lib/gym/gym-model";
import { isTouchFeedbackEnabled, isTouchFeedbackSupported, playHaptic, serverTouchFeedbackEnabled, serverTouchFeedbackSupported, setTouchFeedbackEnabled, subscribeTouchFeedback, subscribeTouchFeedbackSupport } from "@/lib/haptics";
import { PERSONAL_STATE_APPLIED_EVENT } from "@/lib/preferences/personal-state-events";
import {
  ACCENTS, CORNERS, LETTERINGS, MAX_TABS, MOTIONS, TAB_KEYS, TEXT_SIZES,
  type Accent, type Corners, type Lettering, type LifeOSPreferences, type Motion, type TabKey, type TextSize,
} from "@/lib/preferences/preferences";
import { useDesktop } from "@/lib/hooks/use-desktop";
import { VIBES, vibeOf } from "@/lib/preferences/vibes";
import { PodMark } from "@/components/pod-mark";
import { enterScreen } from "@/lib/pwa/entrance";
import { prefersStill } from "@/lib/pwa/motion-tokens";
import { countUse } from "@/lib/stats/count";
import { onTideSoundChange, setTideSound, tideSoundOn } from "@/lib/suite/tide-voice";

interface SettingsCustomizeProps {
  preferences: LifeOSPreferences;
  onChange(patch: Partial<LifeOSPreferences>): void;
  children?: ReactNode;
}

const ACCENT_LABELS: Record<Accent, string> = { pod: "Pod", tab: "By tab", blue: "Blue", green: "Green", purple: "Purple", orange: "Orange", pink: "Pink", teal: "Teal", ink: "Ink" };
const LETTERING_LABELS: Record<Lettering, string> = { round: "Round", clean: "Clean", bookish: "Bookish", typed: "Typed", poster: "Poster" };
const CORNER_LABELS: Record<Corners, string> = { soft: "Soft", round: "Extra round", sharp: "Sharp" };
const MOTION_LABELS: Record<Motion, string> = { bouncy: "Bouncy", calm: "Calm", snappy: "Snappy", off: "Off" };
const TEXT_LABELS: Record<TextSize, string> = { small: "Small", standard: "Standard", large: "Large" };
const LOOK = ["accent", "lettering", "corners", "motion", "textSize"] as const;
const GYM_UPDATED_EVENT = "lifeos:gym-updated";

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<{ id: T; label: string }>; onChange(value: T): void }) {
  return (
    <label className={styles.preferenceRow}>
      <span>{label}</span>
      <select aria-label={label} value={value} onChange={(event) => onChange(event.currentTarget.value as T)}>
        {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
    </label>
  );
}

function Toggle({ label, checked, onChange }: { label: ReactNode; checked: boolean; onChange(checked: boolean): void }) {
  return (
    <label className={styles.preferenceRow}>
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.currentTarget.checked)} />
    </label>
  );
}

const LAYOUTS = [{ id: "simple" as const, label: "Simple" }, { id: "detailed" as const, label: "Detailed" }];

const screens = TAB_KEYS.map((id) => ({ id, label: DESTINATIONS[id].label }));

function useGymSettings() {
  const [gym, setGym] = useState<GymState | null>(null);
  useEffect(() => {
    const read = (event?: Event | number) => setGym(gymAfter(event));
    const frame = requestAnimationFrame(read);
    window.addEventListener(GYM_UPDATED_EVENT, read);
    window.addEventListener(PERSONAL_STATE_APPLIED_EVENT, read);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener(GYM_UPDATED_EVENT, read);
      window.removeEventListener(PERSONAL_STATE_APPLIED_EVENT, read);
    };
  }, []);
  // Read again before writing: a workout may have been logged since this screen opened.
  const update = (change: (state: GymState) => GymState) => {
    const next = change(loadGymState());
    if (!saveGymState(next)) return;
    setGym(next);
    window.dispatchEvent(new Event(GYM_UPDATED_EVENT));
  };
  return { gym, update };
}

/** One row that opens in place. Only one is open at a time. */
export function SettingsGroup({ label, icon: Icon, children }: { label: string; icon: LucideIcon; children: ReactNode }) {
  return (
    // One near the bottom opens under the tab bar, so it comes up to where it can be read.
    <details className="settings-group" name="settings" onToggle={({ currentTarget }) => { if (currentTarget.open) currentTarget.scrollIntoView?.({ block: "start", behavior: prefersStill() ? "auto" : "smooth" }); }}>
      <summary><Icon size={19} aria-hidden="true" /><strong>{label}</strong><ChevronRight size={17} aria-hidden="true" /></summary>
      <div>{children}</div>
    </details>
  );
}

/** `children` are the rows that aren't about look or layout. */
export function SettingsCustomize({ preferences, onChange: save, children }: SettingsCustomizeProps) {
  const onChange = (patch: Partial<LifeOSPreferences>) => {
    if (LOOK.some((part) => part in patch)) countUse("look");
    save(patch);
  };
  const { tabs } = preferences;
  const vibe = vibeOf(preferences)?.id;
  const motion = useOceanMotion();
  const desktop = useDesktop();
  const { gym, update } = useGymSettings();
  const tideSound = useSyncExternalStore(onTideSoundChange, tideSoundOn, () => false);
  const touchFeedback = useSyncExternalStore(subscribeTouchFeedback, isTouchFeedbackEnabled, serverTouchFeedbackEnabled);
  const touchFeedbackSupported = useSyncExternalStore(subscribeTouchFeedbackSupport, isTouchFeedbackSupported, serverTouchFeedbackSupported);
  const setTabs = (next: TabKey[]) => onChange({ tabs: next });

  return (
    <>
      <section className="settings-look" aria-label="Look">
        <div className="settings-vibes" role="radiogroup" aria-label="Vibe" onKeyDown={onRadioKeys}>
          {VIBES.map(({ id, label, look }, index) => (
            <button type="button" role="radio" key={id} aria-checked={vibe === id} tabIndex={vibe === id || (!vibe && index === 0) ? 0 : -1} data-icon={id} data-lettering={look.lettering} data-corners={look.corners}
              onClick={() => {
                onChange(look);
                // The screen arrives again, so a vibe is felt and not only seen.
                requestAnimationFrame(() => requestAnimationFrame(() => enterScreen("below")));
              }}>
              <i aria-hidden="true"><PodMark /></i>{label}
            </button>
          ))}
        </div>
        <AppearancePreference />
      </section>

      <div className="settings-groups">
      <SettingsGroup label="Customize the look" icon={Palette}>
        <div className="settings-colors" role="radiogroup" aria-label="Color" onKeyDown={onRadioKeys}>
          {ACCENTS.map((accent) => (
            <button type="button" role="radio" key={accent} aria-checked={preferences.accent === accent} tabIndex={preferences.accent === accent ? 0 : -1} data-color={accent} onClick={() => onChange({ accent })}>
              <i aria-hidden="true" />{ACCENT_LABELS[accent]}
            </button>
          ))}
        </div>
        <div className={styles.preferenceList}>
          <Choice label="Lettering" value={preferences.lettering} options={LETTERINGS.map((id) => ({ id, label: LETTERING_LABELS[id] }))} onChange={(lettering) => onChange({ lettering })} />
          <Choice label="Corners" value={preferences.corners} options={CORNERS.map((id) => ({ id, label: CORNER_LABELS[id] }))} onChange={(corners) => onChange({ corners })} />
          <Choice label="Motion" value={preferences.motion} options={MOTIONS.map((id) => ({ id, label: MOTION_LABELS[id] }))} onChange={(motion) => onChange({ motion })} />
          <Choice label="Text size" value={preferences.textSize} options={TEXT_SIZES.map((id) => ({ id, label: TEXT_LABELS[id] }))} onChange={(textSize) => onChange({ textSize })} />
          {touchFeedbackSupported && <Toggle label="Touch feedback" checked={touchFeedback} onChange={(enabled) => {
            setTouchFeedbackEnabled(enabled);
            if (enabled) playHaptic("selection");
          }} />}
          <Toggle label="Ocean motion, on this device" checked={motion} onChange={setOceanMotion} />
          <Toggle label="Tide’s sounds, on this device" checked={tideSound} onChange={setTideSound} />
        </div>
      </SettingsGroup>

      <SettingsGroup label="Tabs" icon={PanelBottom}>
        <ol className={`${styles.preferenceList} settings-tabs`} aria-label="Tabs in order">
          {tabs.map((tab, index) => {
            const { label, icon: Icon } = DESTINATIONS[tab];
            return (
              <li key={tab} className={styles.preferenceRow}>
                <span><Icon size={18} aria-hidden="true" /> {label}</span>
                <div>
                  <button type="button" aria-label={`Move ${label} earlier`} disabled={index === 0} onClick={() => setTabs(moveTab(tabs, tab, index - 1))}><ArrowUp size={17} aria-hidden="true" /></button>
                  <button type="button" aria-label={`Move ${label} later`} disabled={index === tabs.length - 1} onClick={() => setTabs(moveTab(tabs, tab, index + 1))}><ArrowDown size={17} aria-hidden="true" /></button>
                  <button type="button" aria-label={`Remove ${label} tab`} disabled={tabs.length === 1} onClick={() => setTabs(tabs.filter((item) => item !== tab))}><X size={17} aria-hidden="true" /></button>
                </div>
              </li>
            );
          })}
        </ol>
        <div className="simple-choices" role="group" aria-label="Add a tab">
          {TAB_KEYS.filter((tab) => !tabs.includes(tab)).map((tab) => (
            <button type="button" key={tab} aria-label={`Add ${DESTINATIONS[tab].label} tab`} disabled={tabs.length >= MAX_TABS} onClick={() => setTabs([...tabs, tab])}>
              <Plus size={15} aria-hidden="true" /> {DESTINATIONS[tab].label}
            </button>
          ))}
        </div>
        {tabs.length >= MAX_TABS && <p className={styles.preferenceNote}>Five fit. Remove one to add another.</p>}
        <div className={styles.preferenceList}>
          {desktop
            ? <Choice label="Pod opens on" value={preferences.desktopStartTab} options={screens} onChange={(desktopStartTab) => onChange({ desktopStartTab })} />
            : <Choice label="Pod opens on" value={preferences.startTab} options={screens} onChange={(startTab) => onChange({ startTab })} />}
          {!tabs.includes("tide") && <Toggle label="Tide above Events and Dining" checked={preferences.tideBar} onChange={(tideBar) => onChange({ tideBar })} />}
        </div>
      </SettingsGroup>

      <SettingsGroup label="Gym and Chores" icon={Dumbbell}>
        <div className={styles.preferenceList}>
          <Choice label="Gym layout" value={preferences.gymLayout} options={LAYOUTS} onChange={(gymLayout) => onChange({ gymLayout })} />
          <Choice label="Chores layout" value={preferences.choresLayout} options={LAYOUTS} onChange={(choresLayout) => onChange({ choresLayout })} />
          {gym && <>
            <Choice<GymSplit> label="Workout split" value={currentGymSplit(gym)} onChange={(split) => update((state) => selectGymSplit(state, split))}
              options={[...(gym.personalPlan ? [{ id: "personal" as const, label: "Personal plan" }] : []), { id: "upper-lower", label: "Upper/Lower" }, { id: "ppl", label: "Push/Pull/Legs" }, { id: "all", label: "All my workouts" }]} />
            <Choice<GymUnit> label="Weights in" value={gym.unit} onChange={(unit) => update((state) => gymStateInUnit(state, unit))}
              options={[{ id: "lb", label: "Pounds" }, { id: "kg", label: "Kilograms" }]} />
          </>}
        </div>
        <p className={styles.preferenceNote}>Detailed adds XP and quests.</p>
      </SettingsGroup>
      {children}
      </div>
    </>
  );
}
