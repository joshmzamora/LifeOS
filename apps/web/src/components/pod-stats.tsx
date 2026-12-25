"use client";

/**
 * Pod stats, opened from Settings: which screens Josh, Joel and Arav each open, on which days, and what
 * nobody has opened. People stay in one fixed order and each one's bars are measured against their own
 * most used screen, so it compares screens and never people.
 */
import { useCallback, useEffect, useState } from "react";
import { ConfirmActionSheet } from "@/components/confirm-action-sheet";
import { preferencesStyles } from "@/components/lifeos-style-classes";
import { useLocalDay } from "@/lib/dates/use-local-day";
import { deleteCounts, loadStats, noteSeen, setCounting } from "@/lib/stats/count";
import { FAIR_DAYS, STAT_SCREENS, STAT_USES, addDays, foldDays, mondayOf, periodStart, unopened, type Period, type PodStats } from "@/lib/stats/pod-stats";
import { useCounting } from "@/lib/stats/use-counting";
import { SUITE_PEOPLE, SUITE_PERSON_LABELS, type SuitePersonId } from "@/lib/suite/suite-model";

const TOP = 5;
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const noon = (day: string) => new Date(`${day}T12:00:00`);
const shortDay = (day: string) => noon(day).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const longDay = (day: string) => noon(day).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
const list = new Intl.ListFormat("en-US");

/** A dot for each day of the period, by weekday. Screen readers get the days in words. */
function Days({ used, from, today, since }: { used: string[]; from: string; today: string; since: string }) {
  // Whole weeks from Monday, up to the end of this one, without those before counting began.
  const first = [from, mondayOf(used[0] < since ? used[0] : since)].sort()[1];
  const days = Array.from({ length: 28 }, (_, index) => addDays(first, index)).filter((day) => day < addDays(mondayOf(today), 7));
  return (
    <div className="stats-days">
      <p>Used on {used.length} {used.length === 1 ? "day" : "days"}<span className="lifeos-visually-hidden">: {list.format(used.map(longDay))}</span></p>
      <div aria-hidden="true">
        {WEEKDAYS.map((name) => <b key={name}>{name[0]}</b>)}
        {days.map((day) => <i key={day} data-used={used.includes(day) || undefined} data-out={day > today || (day < since && !used.includes(day)) || undefined} />)}
      </div>
    </div>
  );
}

function Person({ id, stats, from, today, me }: { id: SuitePersonId; stats: PodStats; from: string; today: string; me: boolean }) {
  const name = SUITE_PERSON_LABELS[id];
  const person = stats.people[id];
  const { screens, uses, used } = foldDays(person?.days ?? {}, from, today);
  const most = screens[0]?.count ?? 1;
  const rest = screens.slice(TOP);
  const note = !person ? `Not counted yet. That starts after ${me ? "you" : name} ${me ? "have" : "has"} seen the note about it in Pod.`
    : !person.counting ? "Counting is off."
    : person.since > from ? `Counted since ${shortDay(person.since)}.` : null;
  return (
    <section className="lifeos-panel stats-person" aria-label={name}>
      <h2>{name}</h2>
      {note && <p className="stats-note">{note}</p>}
      {used.length > 0 && <>
        {screens.length > 0 && <ol className="stats-bars" aria-label="Screens opened">
          {screens.slice(0, TOP).map((line) => (
            <li key={line.name}><span>{STAT_SCREENS[line.name]}</span><strong>{line.count}</strong><i aria-hidden="true"><b style={{ width: `${(line.count / most) * 100}%` }} /></i></li>
          ))}
        </ol>}
        {rest.length > 0 && <p className="stats-note">Also {list.format(rest.map((line) => `${STAT_SCREENS[line.name]} ${line.count}`))}</p>}
        <Days used={used} from={from} today={today} since={person?.since ?? today} />
        {uses.length > 0 && <ul className="stats-uses" aria-label="Features used">
          {uses.map((line) => <li key={line.name}><span>{STAT_USES[line.name]}</span><strong>{line.count}</strong></li>)}
        </ul>}
      </>}
      {person?.counting && !used.length && <p className="stats-note">Nothing here yet.</p>}
    </section>
  );
}

function Unopened({ stats, today }: { stats: PodStats; today: string }) {
  const { since, ready, screens, uses } = unopened(stats, today);
  if (!since) return null;
  const left = SUITE_PEOPLE.filter((id) => !stats.people[id]?.counting).map((id) => SUITE_PERSON_LABELS[id]);
  return (
    <section className="lifeos-panel stats-unopened" aria-label="Nobody has opened these">
      <h2>Nobody has opened these</h2>
      {!ready ? <p className="stats-note">Counting began {shortDay(since)}. From {shortDay(addDays(since, FAIR_DAYS))} this lists what nobody opens, once there’s been a fair chance to.</p> : <>
        <p className="stats-note">Since {shortDay(since)}{left.length > 0 && `, not counting ${list.format(left)}`}</p>
        {screens.length + uses.length === 0 ? <p>Everything has been opened at least once.</p> : <dl>
          {screens.length > 0 && <div><dt>Screens</dt><dd>{screens.map((name) => <span key={name}>{STAT_SCREENS[name]}</span>)}</dd></div>}
          {uses.length > 0 && <div><dt>Features</dt><dd>{uses.map((name) => <span key={name}>{STAT_USES[name]}</span>)}</dd></div>}
        </dl>}
      </>}
    </section>
  );
}

const PERIODS: Array<{ id: Period; label: string }> = [{ id: "week", label: "This week" }, { id: "month", label: "Last 4 weeks" }];

export function PodStatsView() {
  const { person: me, counting } = useCounting();
  const [period, setPeriod] = useState<Period>("week");
  const [stats, setStats] = useState<PodStats | null>(null);
  const [failed, setFailed] = useState(false);
  const [deleting, setDeleting] = useState<"ask" | "busy" | null>(null);
  const [message, setMessage] = useState("");
  const today = useLocalDay();

  const load = useCallback(() => loadStats().then((next) => { setStats(next); setFailed(false); }, () => setFailed(true)), []);
  useEffect(() => {
    if (!me) return;
    // This page says it all, so opening it is as good as the note.
    noteSeen();
    void load();
  }, [load, me]);

  if (!me) return <div className="view stats-view"><h1 className="lifeos-page-title">Pod stats</h1><p>These are for Josh, Joel and Arav.</p></div>;

  async function toggle(on: boolean) {
    setMessage("");
    if (!setCounting(on)) { setMessage("This device couldn’t save that. Try again."); return; }
    await load();
  }
  async function remove() {
    setDeleting("busy");
    setMessage("");
    try {
      await deleteCounts();
      await load();
      setMessage("Your counts are deleted.");
    } catch { setMessage("Nothing was deleted. Try again when you’re online."); }
    setDeleting(null);
  }

  return (
    <div className="view stats-view">
      <header className="lifeos-page-header"><div>
        <h1 className="lifeos-page-title">Pod stats</h1>
        <p>How often each of us opens a screen. Never what anyone writes.</p>
      </div></header>
      <div className="lifeos-segmented" role="group" aria-label="Period" data-switches-content>
        {PERIODS.map(({ id, label }) => <button type="button" key={id} aria-pressed={period === id} onClick={() => setPeriod(id)}>{label}</button>)}
      </div>
      {!stats && !failed && <p className="lifeos-load-state" role="status">Loading…</p>}
      {failed && <div className="connection-banner" role="status">
        <span>{stats ? "These may be out of date. Pod couldn’t reach the latest counts." : "The counts couldn’t load. Check your connection."}</span>
        <button type="button" onClick={() => void load()}>Try again</button>
      </div>}
      {stats && <>
        <div className="stats-people">
          {SUITE_PEOPLE.map((id) => <Person key={id} id={id} me={id === me} stats={stats} from={periodStart(period, today)} today={today} />)}
        </div>
        <Unopened stats={stats} today={today} />
      </>}
      <section className="stats-about" aria-label="What is counted">
        <h2>What is counted</h2>
        <p>A screen you open, or one of a few features you use, adds one to that day. That is all Pod saves: never what you write, log or search, what time it was, how long you stayed or where you were. It stays in Pod, and the three of us see the same page.</p>
        <p>A count goes to whoever is chosen in Profiles. Lock with Face ID doesn’t cover it. Days older than six months are deleted.</p>
        <div className={preferencesStyles.preferenceList}>
          <label className={preferencesStyles.preferenceRow}>
            <span>Count my screens</span>
            <input type="checkbox" role="switch" checked={counting} onChange={(event) => void toggle(event.currentTarget.checked)} />
          </label>
          <button type="button" className={`${preferencesStyles.preferenceRow} stats-delete`} onClick={() => setDeleting("ask")}>Delete my counts</button>
        </div>
        <p role="status">{message}</p>
      </section>
      <ConfirmActionSheet
        open={deleting !== null}
        pending={deleting === "busy"}
        title="Delete your counts?"
        message={`Every count for ${SUITE_PERSON_LABELS[me]} is deleted, for everyone and for good.${counting ? " New ones start from today." : ""}`}
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleting(null)}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
