"use client";

/**
 * Everything about the suite orca in one sheet: name, growth, this week's
 * goals, who helped, quests, tricks, your badges and recent moments.
 * This is where gym and chores meet: both feed the same orca and ledger.
 */
import { TideArrival } from "@/components/tide-arrival";
import { Check, CircleDot, Fish, Flame, Heart, LockKeyhole, Pencil, Play, Sparkles, Target, Trophy, Zap } from "lucide-react";
import { useMemo, useRef, useState, type PointerEvent } from "react";
import { ModalSheet } from "@/components/modal-sheet";
import { OrcaScene, type OrcaAct } from "@/components/orca-scene";
import { useSuite } from "@/lib/hooks/use-shared-suite";
import { parsePetName } from "@/lib/storage/shared-suite";
import { leaderboard, questEventId, type BadgeProgress, type LevelProgress, type WeeklyQuest } from "@/lib/suite/gamification";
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

function Goal({ kind, value, goal, yours }: { kind: "Chores" | "Workouts"; value: number; goal: number; yours: number }) {
  const Icon = kind === "Chores" ? Fish : Target;
  return (
    <div data-complete={value >= goal || undefined}>
      <span><Icon size={16} aria-hidden="true" />{kind}</span>
      <strong>{value}<small> / {goal}</small>{value >= goal && <Check size={18} aria-label="Goal met" />}</strong>
      <div className="orca-steps" aria-hidden="true">
        {Array.from({ length: goal }, (_, i) => <i key={i} data-filled={i < value || undefined} />)}
      </div>
      <small>{yours} by you</small>
    </div>
  );
}

interface OrcaSheetProps {
  state: OrcaState;
  viewer: SuitePersonId | null;
  level: LevelProgress;
  badges: BadgeProgress[];
  quests: WeeklyQuest[];
  now: Date;
  onClose(): void;
}

export function OrcaSheet({ state, viewer, level, badges, quests, now, onClose }: OrcaSheetProps) {
  const suite = useSuite();
  const { snapshot } = suite;
  const [range, setRange] = useState<"week" | "all">("week");
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(state.name);
  const [page, setPage] = useState<"Week" | "Rewards" | "Crew">("Week");
  const [preview, setPreview] = useState<{ id: OrcaAct; key: number; message: string }>({ id: null, key: 0, message: "" });
  const lagoon = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ start: number; moved: boolean } | null>(null);
  const nextTrick = useRef(0);
  const learned = state.tricks.filter((trick) => trick.learned);

  function play(id: OrcaAct, message: string) {
    const scene = lagoon.current;
    if (id !== "swim") {
      scene?.style.removeProperty("--tide-x");
      scene?.style.removeProperty("--tide-face");
    }
    // Bring the stage back into view when a trick is chosen below the fold.
    if (scene && id !== "swim") scene.closest("dialog")?.scrollTo({ top: 0 });
    setPreview((previous) => ({ id, key: previous.key + 1, message }));
  }

  function follow(event: PointerEvent<HTMLButtonElement>) {
    const start = drag.current;
    if (!start) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - .5;
    if (!start.moved) {
      if (Math.abs(event.clientX - start.start) < 6) return;
      start.moved = true;
      play("swim", `${state.name} is following you`);
    }
    event.currentTarget.style.setProperty("--tide-x", `${Math.max(-34, Math.min(34, x * 150))}px`);
    if (Math.abs(x) > .04) event.currentTarget.style.setProperty("--tide-face", x < 0 ? "-1" : "1");
  }

  function pet() {
    play("pet", `${state.name} loves the attention`);
  }
  function showTrick() {
    const trick = learned[nextTrick.current++ % learned.length];
    play(trick.id, trick.label);
  }
  const board = useMemo(() => leaderboard(snapshot, range, now), [snapshot, range, now]);
  const helper = state.helpers.find((entry) => entry.actor === viewer);
  const ordered = [...quests].sort((a, b) => Number(a.claimed) - Number(b.claimed) || Number(b.complete) - Number(a.complete));
  const earned = badges.filter((badge) => badge.unlocked).length;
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
      <TideArrival />
      <div className="orca-sheet_hero" data-mood={state.mood}>
        <button type="button" ref={lagoon} className="tide-lagoon"
          aria-label={`Pet ${state.name}. Drag sideways to swim.`}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { start: event.clientX, moved: false };
          }}
          onPointerMove={(event) => { if (event.isPrimary && event.buttons) follow(event); }}
          onPointerCancel={() => { drag.current = null; }}
          onClick={(event) => {
            if (event.detail === 0 || !drag.current?.moved) pet();
            drag.current = null;
          }}>
          <OrcaScene act={preview.id} replay={preview.key} scale={state.stage.scale} size="sheet" />
        </button>
        <div className="tide-identity">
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
          <p>{state.stage.label} · {state.totalXp.toLocaleString()} suite XP</p>
        </div>
        <button type="button" className="orca-sheet_close lifeos-action" onClick={onClose}>Done</button>
      </div>
      <div className="tide-toys" role="group" aria-label="Play with your orca">
        <button type="button" onClick={pet}><Heart size={17} aria-hidden />Pet</button>
        <button type="button" onClick={() => play("ball", `${state.name} bounced the ball`)}><CircleDot size={17} aria-hidden />Toss ball</button>
        <button type="button" onClick={showTrick}><Sparkles size={17} aria-hidden />Trick</button>
      </div>
      <div className="tide-hint" role="status">
        {preview.message && <span key={preview.key}>{preview.message}</span>}
        Drag to swim · Tap to pet
      </div>

      <div className="lifeos-segmented" data-switches-content="" role="group" aria-label="Orca details">
        {(["Week", "Rewards", "Crew"] as const).map((tab) => (
          <button type="button" key={tab} aria-pressed={page === tab}
            onClick={() => setPage(tab)}>{tab}</button>
        ))}
      </div>

      {page === "Week" && <>
        <section className="orca-sheet_section" aria-label="This week">
          <h3>Suite goals this week</h3>
          <div className="orca-sheet_goals">
            <Goal kind="Chores" value={state.fish} goal={FISH_GOAL} yours={helper?.fish ?? 0} />
            <Goal kind="Workouts" value={state.hoops} goal={HOOP_GOAL} yours={helper?.hoops ?? 0} />
          </div>
          <p className="orca-sheet_note">{state.fish >= FISH_GOAL && state.hoops >= HOOP_GOAL
            ? "Both goals met! Extra chores and workouts still earn XP."
            : `Each suite chore feeds ${state.name} a fish. Each workout earns a hoop.`}</p>
        </section>
        {viewer && (
          <section className="orca-sheet_section suite-quests" aria-label="Weekly quests">
            <div className="suite-section-title"><h3>Your quests</h3><span>Level {level.level}</span></div>
            <ul>
              {ordered.map((quest) => (
                <li key={quest.id}>
                  <span className="suite-row-copy">
                    <strong>{quest.title}</strong>
                    <small>{quest.claimed ? "Claimed" : `${quest.progress}/${quest.goal} · ${quest.description}`}</small>
                  </span>
                  {quest.claimed ? <span className="suite-quest-claimed"><Check size={15} aria-hidden="true" /> +{quest.rewardXp} XP</span>
                    : quest.complete ? <button type="button" className="suite-quest-claim" onClick={() => claim(quest.id, quest.rewardXp)}>Claim +{quest.rewardXp} XP</button>
                      : <span className="suite-quest-reward">+{quest.rewardXp} XP</span>}
                </li>
              ))}
            </ul>
            <Meter value={level.progress} goal={1} />
            <p className="orca-sheet_note" role="status">{level.xpToNext} XP to level {level.level + 1}</p>
          </section>
        )}
      </>}

      {page === "Rewards" && <>
        <section className="orca-sheet_section" aria-label="Tricks">
          <div className="suite-section-title"><h3>Tricks</h3><span>{state.lifetimeHoops} lifetime hoops</span></div>
          <div className="orca-tricks">
            {state.tricks.map((trick) => (
              <button className="lifeos-action" type="button" key={trick.id} disabled={!trick.learned}
                aria-label={trick.learned ? `Play ${trick.label}` : `${trick.label} unlocks at ${trick.hoops} hoops`}
                onClick={() => play(trick.id, trick.label)}>
                {trick.learned ? <Play size={15} aria-hidden="true" /> : <LockKeyhole size={15} aria-hidden="true" />}
                <span>{trick.label}{!trick.learned && <small>{trick.hoops - state.lifetimeHoops} more hoops</small>}</span>
              </button>
            ))}
          </div>
        </section>
        <section className="orca-sheet_section" aria-label="Growth">
          <h3>{state.name}’s growth</h3>
          <div className="suite-progress">
            <div className="suite-progress-copy">
              <strong>{state.stage.label}</strong>
              <span>{state.nextStage ? `${(state.nextStage.minXp - state.totalXp).toLocaleString()} XP to ${state.nextStage.label}` : "Fully grown"}</span>
            </div>
            <Meter value={state.stageProgress} goal={1} />
          </div>
        </section>
        {viewer && (
          <section className="orca-sheet_section" aria-label="Your badges">
            <h3>Your badges · {earned}/{badges.length}</h3>
            <ul className="orca-badges">
              {[...badges].sort((a, b) => Number(b.unlocked) - Number(a.unlocked)).map((badge) => (
                <li key={badge.id} data-unlocked={badge.unlocked || undefined}>
                  {badge.unlocked ? <Trophy size={16} aria-label="Earned" /> : <LockKeyhole size={16} aria-label="Locked" />}
                  <span><strong>{badge.label}</strong><small>{badge.description}</small></span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </>}

      {page === "Crew" && <>
        <section className="orca-sheet_section" aria-label="The crew">
          <div className="suite-section-title orca-range">
            <h3>The crew</h3>
            <div className="lifeos-segmented suite-range-switch" role="group" aria-label="Range">
              <button type="button" aria-pressed={range === "week"} onClick={() => setRange("week")}>This week</button>
              <button type="button" aria-pressed={range === "all"} onClick={() => setRange("all")}>All time</button>
            </div>
          </div>
          <ol className="suite-leaderboard-rows">
            {board.map((row) => {
              const helper = state.helpers.find((entry) => entry.actor === row.actor);
              return (
                <li key={row.actor} data-current={row.actor === viewer || undefined}>
                  <span className="suite-rank">{board.findIndex((entry) => entry.total === row.total) + 1}</span>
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

        {state.moments.length > 0 && (
          <section className="orca-sheet_section" aria-label="Recent">
            <h3>Recent</h3>
            <ul className="orca-sheet_moments">
              {state.moments.slice(0, 6).map((moment) => (
                <li key={moment.id}>
                  <span>{moment.kind === "fed" ? <Fish size={15} aria-hidden="true" /> : moment.kind === "quest" ? <Trophy size={15} aria-hidden="true" /> : <Target size={15} aria-hidden="true" />}</span>
                  <span>{moment.actor === viewer ? "You" : personLabel(moment.actor)} {moment.kind === "quest" ? "claimed a reward" : `${moment.kind === "fed" ? "fed" : "trained"} ${state.name}`}</span>
                  <small>{timeAgo(moment.at, now.getTime())}</small>
                </li>
              ))}
            </ul>
          </section>
        )}
      </>}
    </ModalSheet>
  );
}
