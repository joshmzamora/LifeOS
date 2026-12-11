"use client";

/**
 * Everything about the suite orca in one sheet: name, growth, this week's
 * goals, who helped, quests, tricks, your badges and recent moments.
 * This is where gym and chores meet: both feed the same orca and ledger.
 */
import { Check, Fish, Flame, Pencil, Target, Zap } from "lucide-react";
import { useMemo, useState } from "react";
import { ModalSheet } from "@/components/modal-sheet";
import { OrcaScene } from "@/components/orca-scene";
import { useSuite } from "@/lib/hooks/use-shared-suite";
import { parsePetName } from "@/lib/storage/shared-suite";
import { evaluateBadges, leaderboard, levelForXp, questEventId, weeklyQuestProgress, xpTotals } from "@/lib/suite/gamification";
import { FISH_GOAL, HOOP_GOAL, type OrcaState } from "@/lib/suite/orca";
import { mondayKeyOf, personLabel, type SuitePersonId } from "@/lib/suite/suite-model";

function timeAgo(at: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

function Meter({ value, goal }: { value: number; goal: number }) {
  return <span className="suite-progress-track" role="presentation"><span style={{ width: `${Math.min(100, (value / goal) * 100)}%` }} /></span>;
}

export function OrcaSheet({ state, viewer, onClose }: { state: OrcaState; viewer: SuitePersonId | null; onClose(): void }) {
  const suite = useSuite();
  const { snapshot } = suite;
  const [range, setRange] = useState<"week" | "all">("week");
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(state.name);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- snapshot arrival refreshes "now".
  const now = useMemo(() => new Date(), [snapshot]);
  const board = useMemo(() => leaderboard(snapshot, range, now), [snapshot, range, now]);
  const quests = useMemo(() => viewer ? weeklyQuestProgress(snapshot, viewer, now) : [], [snapshot, viewer, now]);
  const badges = useMemo(() => viewer ? evaluateBadges(snapshot, viewer, now) : [], [snapshot, viewer, now]);
  const level = levelForXp(viewer ? xpTotals(snapshot.xpEvents)[viewer].total : 0);
  const validName = parsePetName(draft);

  function saveName() {
    if (!validName) return;
    if (validName !== state.name) suite.renamePet(validName);
    setRenaming(false);
  }

  function claim(questId: string, rewardXp: number) {
    if (!viewer) return;
    suite.postXp({ id: questEventId(mondayKeyOf(now), questId, viewer), actor: viewer, kind: "quest", refId: questId, xp: rewardXp });
  }

  return (
    <ModalSheet label={`${state.name}, the suite orca`} onClose={onClose} className="orca-sheet">
      <div className="orca-sheet_hero" data-mood={state.mood}>
        <OrcaScene act={null} scale={state.stage.scale} size="sheet" />
        {renaming ? (
          <form className="orca-sheet_rename" onSubmit={(event) => { event.preventDefault(); saveName(); }}>
            <input className="lifeos-field" aria-label="Orca name" value={draft} maxLength={24} autoFocus onChange={(event) => setDraft(event.target.value)} />
            <button type="submit" className="lifeos-action" data-primary disabled={!validName}>Save</button>
          </form>
        ) : (
          <div className="orca-sheet_title">
            <h2>{state.name}</h2>
            <button type="button" aria-label={`Rename ${state.name}`} onClick={() => { setDraft(state.name); setRenaming(true); }}><Pencil size={16} aria-hidden="true" /></button>
          </div>
        )}
        <p>{state.moodLine}</p>
        <button type="button" className="orca-sheet_close lifeos-action" onClick={onClose}>Done</button>
      </div>

      <section className="orca-sheet_section" aria-label="This week">
        <h3>This week</h3>
        <div className="orca-sheet_goals">
          <div><span><Fish size={16} aria-hidden="true" /> Fish</span><strong>{state.fish}<small>/{FISH_GOAL}</small></strong><Meter value={state.fish} goal={FISH_GOAL} /><small>Every chore feeds {state.name}</small></div>
          <div><span><Target size={16} aria-hidden="true" /> Hoops</span><strong>{state.hoops}<small>/{HOOP_GOAL}</small></strong><Meter value={state.hoops} goal={HOOP_GOAL} /><small>Every workout trains {state.name}</small></div>
        </div>
      </section>

      <section className="orca-sheet_section" aria-label="Growth">
        <h3>{state.stage.label}</h3>
        <div className="suite-progress">
          <div className="suite-progress-copy">
            <strong>{state.totalXp.toLocaleString()} suite XP</strong>
            <span>{state.nextStage ? `${(state.nextStage.minXp - state.totalXp).toLocaleString()} to ${state.nextStage.label.toLowerCase()}` : "Fully grown"}</span>
          </div>
          <Meter value={state.stageProgress} goal={1} />
        </div>
      </section>

      <section className="orca-sheet_section" aria-label="The pod">
        <div className="suite-section-title">
          <h3>The pod</h3>
          <div className="lifeos-segmented suite-range-switch" role="group" aria-label="Range">
            <button type="button" aria-pressed={range === "week"} onClick={() => setRange("week")}>This week</button>
            <button type="button" aria-pressed={range === "all"} onClick={() => setRange("all")}>All time</button>
          </div>
        </div>
        <ol className="suite-leaderboard-rows">
          {board.map((row, index) => {
            const helper = state.helpers.find((entry) => entry.actor === row.actor);
            return (
              <li key={row.actor} data-current={row.actor === viewer || undefined}>
                <span className="suite-rank">{index + 1}</span>
                <span className="suite-avatar" aria-hidden="true">{personLabel(row.actor).charAt(0)}</span>
                <span className="suite-row-copy">
                  <strong>{personLabel(row.actor)}{row.actor === viewer && <em className="suite-you-tag">You</em>}</strong>
                  <small>{range === "week" && helper ? `${helper.fish} fish · ${helper.hoops} ${helper.hoops === 1 ? "hoop" : "hoops"}` : `Chores ${row.chore} · Gym ${row.gym} XP`}</small>
                </span>
                <span className="suite-row-meta">
                  <span className="suite-level-chip">Lv {row.level}</span>
                  <strong>{row.total} XP</strong>
                  <small role="img" aria-label={`Streaks: gym ${row.gymStreak} weeks, chores ${row.choreStreak} weeks`}><Zap size={12} aria-hidden="true" />{row.gymStreak}w <Flame size={12} aria-hidden="true" />{row.choreStreak}w</small>
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      {quests.length > 0 && (
        <section className="orca-sheet_section suite-quests" aria-label="Weekly quests">
          <h3>Your quests</h3>
          <ul>
            {quests.map((quest) => (
              <li key={quest.id}>
                <span className="suite-row-copy"><strong>{quest.title}</strong><small>{quest.progress}/{quest.goal} · {quest.description}</small></span>
                {quest.claimed ? <span className="suite-quest-claimed"><Check size={15} aria-hidden="true" /> +{quest.rewardXp}</span>
                  : quest.complete ? <button type="button" className="suite-quest-claim" onClick={() => claim(quest.id, quest.rewardXp)}>Claim +{quest.rewardXp} XP</button>
                    : <span className="suite-quest-reward">+{quest.rewardXp} XP</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="orca-sheet_section" aria-label="Tricks">
        <h3>Tricks</h3>
        <ul className="suite-badges">
          {state.tricks.map((trick) => (
            <li key={trick.id} data-unlocked={trick.learned || undefined}>{trick.learned ? trick.label : `${trick.label} · ${trick.hoops} hoops`}</li>
          ))}
        </ul>
        <p className="orca-sheet_note">{state.lifetimeHoops} {state.lifetimeHoops === 1 ? "hoop" : "hoops"} so far. Each workout shows off a trick.</p>
      </section>

      {viewer && (
        <section className="orca-sheet_section" aria-label="Your badges">
          <h3>You · level {level.level}</h3>
          <ul className="suite-badges">
            {badges.map((badge) => <li key={badge.id} data-unlocked={badge.unlocked || undefined} title={badge.description}>{badge.label}</li>)}
          </ul>
        </section>
      )}

      {state.moments.length > 0 && (
        <section className="orca-sheet_section" aria-label="Recent">
          <h3>Recent</h3>
          <ul className="orca-sheet_moments">
            {state.moments.slice(0, 6).map((moment) => (
              <li key={moment.id}>
                <span>{moment.kind === "fed" ? <Fish size={15} aria-hidden="true" /> : <Target size={15} aria-hidden="true" />}</span>
                <span>{moment.actor === viewer ? "You" : personLabel(moment.actor)} {moment.kind === "fed" ? "fed" : moment.kind === "trained" ? "trained" : "cheered for"} {state.name}</span>
                <small>{timeAgo(moment.at, now.getTime())}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
    </ModalSheet>
  );
}
