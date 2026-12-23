"use client";

/**
 * The parts of Settings that change how LifeOS looks and what it shows. Every
 * profile has the same choices; each one saves its own, and linked devices share them.
 */
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { AppearancePreference } from "@/components/appearance-preference";
import { DESTINATIONS, EDIT_TABS_EVENT, moveTab, openDestination } from "@/components/navigation";
import { OrcaScene, setOceanMotion, useOceanMotion } from "@/components/orca-scene";
import { preferencesStyles as styles } from "@/components/lifeos-style-classes";
import { currentGymSplit, gymStateInUnit, loadGymState, saveGymState, selectGymSplit, type GymSplit, type GymState, type GymUnit } from "@/lib/gym/gym-model";
import { isTouchFeedbackEnabled, isTouchFeedbackSupported, playHaptic, serverTouchFeedbackEnabled, serverTouchFeedbackSupported, setTouchFeedbackEnabled, subscribeTouchFeedback, subscribeTouchFeedbackSupport } from "@/lib/haptics";
import { PERSONAL_STATE_APPLIED_EVENT } from "@/lib/preferences/personal-state-events";
import {
  ACCENTS, CORNERS, LETTERINGS, MAX_TABS, MOTIONS, TAB_KEYS, TEXT_SIZES,
  type Accent, type Corners, type Lettering, type LifeOSPreferences, type Motion, type TabKey, type TextSize,
} from "@/lib/preferences/preferences";
import { VIBES, vibeOf } from "@/lib/preferences/vibes";
import { PodMark } from "@/components/pod-mark";
import { enterScreen } from "@/lib/pwa/entrance";

interface SettingsCustomizeProps {
  preferences: LifeOSPreferences;
  onChange(patch: Partial<LifeOSPreferences>): void;
}

const ACCENT_LABELS: Record<Accent, string> = { pod: "Pod", tab: "By tab", blue: "Blue", green: "Green", purple: "Purple", orange: "Orange", pink: "Pink", teal: "Teal", ink: "Ink" };
const LETTERING_LABELS: Record<Lettering, string> = { round: "Round", clean: "Clean", bookish: "Bookish", typed: "Typed", poster: "Poster" };
const CORNER_LABELS: Record<Corners, string> = { soft: "Soft", round: "Extra round", sharp: "Sharp" };
const MOTION_LABELS: Record<Motion, string> = { bouncy: "Bouncy", calm: "Calm", snappy: "Snappy", off: "Off" };
const TEXT_LABELS: Record<TextSize, string> = { small: "Small", standard: "Standard", large: "Large" };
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
    const read = () => setGym(loadGymState());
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

export function SettingsCustomize({ preferences, onChange }: SettingsCustomizeProps) {
  const { tabs } = preferences;
  const vibe = vibeOf(preferences)?.id;
  const motion = useOceanMotion();
  const { gym, update } = useGymSettings();
  const touchFeedback = useSyncExternalStore(subscribeTouchFeedback, isTouchFeedbackEnabled, serverTouchFeedbackEnabled);
  const touchFeedbackSupported = useSyncExternalStore(subscribeTouchFeedbackSupport, isTouchFeedbackSupported, serverTouchFeedbackSupported);
  const setTabs = (next: TabKey[]) => onChange({ tabs: next });

  return (
    <>
      <section className="settings-section settings-look" aria-labelledby="appearance-settings">
        <h2 id="appearance-settings">Look</h2>
        <p className={styles.preferenceNote}>Pick a vibe, then change any part of it below. It’s only for you. For a Home Screen icon to match, open Pod’s website in Safari and add it from there.</p>
        <div className="settings-vibes" role="radiogroup" aria-label="Vibe">
          {VIBES.map(({ id, label, look }) => (
            <button type="button" role="radio" key={id} aria-checked={vibe === id} data-icon={id} data-lettering={look.lettering} data-corners={look.corners}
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
        <div className="settings-colors" role="radiogroup" aria-label="Color">
          {ACCENTS.map((accent) => (
            <button type="button" role="radio" key={accent} aria-checked={preferences.accent === accent} data-color={accent} onClick={() => onChange({ accent })}>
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
        </div>
      </section>

      <section className="settings-section" aria-labelledby="tab-settings">
        <h2 id="tab-settings">Tabs</h2>
        <p className={styles.preferenceNote}>Press and hold any tab to move, remove or add one. You can do the same here.</p>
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
        {tabs.length >= MAX_TABS && <p className={styles.preferenceNote}>The bar holds {MAX_TABS} tabs. Remove one to add another.</p>}
        <div className={styles.preferenceList}>
          <Choice label="On a phone, open" value={preferences.startTab} options={screens} onChange={(startTab) => onChange({ startTab })} />
          <Choice label="On a computer, open" value={preferences.desktopStartTab} options={screens} onChange={(desktopStartTab) => onChange({ desktopStartTab })} />
        </div>
        <button type="button" className="lifeos-action" onClick={() => window.dispatchEvent(new Event(EDIT_TABS_EVENT))}>Edit on the tab bar</button>
      </section>

      <section className="settings-section" aria-labelledby="screen-settings">
        <h2 id="screen-settings">Gym and Chores</h2>
        <p className={styles.preferenceNote}>Simple shows what to do next. Detailed adds XP, weekly quests, programs and filters.</p>
        <div className={styles.preferenceList}>
          <Choice label="Gym layout" value={preferences.gymLayout} options={LAYOUTS} onChange={(gymLayout) => onChange({ gymLayout })} />
          <Choice label="Chores layout" value={preferences.choresLayout} options={LAYOUTS} onChange={(choresLayout) => onChange({ choresLayout })} />
          {gym && <>
            <Choice<GymSplit> label="Workout split" value={currentGymSplit(gym)} onChange={(split) => update((state) => selectGymSplit(state, split))}
              options={[{ id: "upper-lower", label: "Upper / Lower" }, { id: "ppl", label: "Push / Pull / Legs" }, { id: "all", label: "All my workouts" }]} />
            <Choice<GymUnit> label="Weights in" value={gym.unit} onChange={(unit) => update((state) => gymStateInUnit(state, unit))}
              options={[{ id: "lb", label: "Pounds" }, { id: "kg", label: "Kilograms" }]} />
          </>}
        </div>
      </section>

      <section className="settings-section" aria-labelledby="tide-settings">
        <h2 id="tide-settings">Tide</h2>
        <div className={styles.preferenceList}>
          {!preferences.tabs.includes("tide") && <Toggle label="Show Tide above Events and Dining" checked={preferences.tideBar} onChange={(tideBar) => onChange({ tideBar })} />}
          <Toggle label={<span className="settings-motion"><OrcaScene act={null} />Ocean motion</span>} checked={motion} onChange={setOceanMotion} />
        </div>
        <p className={styles.preferenceNote}>Tide has its own tab. Take it out of your tabs above and it can sit over Events and Dining instead. Ocean motion is saved on this device only.</p>
        <button type="button" className="lifeos-action" onClick={() => openDestination("tide")}>Open Tide</button>
      </section>
    </>
  );
}
