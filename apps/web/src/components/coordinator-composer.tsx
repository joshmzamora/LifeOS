"use client";

import type { ApplyLifeChangeProposalResponse, LifeChangeProposal, LifeOSCommand } from "@lifeos/commands";
import type { LifeOSSnapshot } from "@lifeos/core";
import { ArrowUp, BrainCircuit, Mic, Sparkles, X } from "lucide-react";
import { useRef, useState } from "react";
import {
  loadBrowserModelApiKey,
  loadBrowserModelSettings,
} from "@/lib/coordinator/browser-ai-settings";
import { interpretCoordinatorInput } from "@/lib/coordinator/browser-command-interpreter";
import { OpenAICompatibleBrowserAdapter } from "@/lib/coordinator/browser-model-adapters";
import type { CoordinatorResult } from "@/lib/coordinator/types";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import styles from "./coordinator-composer.module.css";

interface SpeechRecognitionEventLike { results: ArrayLike<{ 0: { transcript: string } }>; }
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function speechRecognitionConstructor(): SpeechRecognitionConstructor | undefined {
  const browserWindow = window as typeof window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return browserWindow.SpeechRecognition ?? browserWindow.webkitSpeechRecognition;
}

const EXAMPLES = [
  "What should I do now?",
  "I’m running behind. Replan my afternoon.",
  "Move physics to tomorrow.",
];

export function CoordinatorComposer({
  snapshot,
  preferences,
  onPropose,
  onApply,
  onApplied,
}: {
  snapshot: LifeOSSnapshot;
  preferences: LifeOSPreferences;
  onPropose(command: LifeOSCommand): Promise<LifeChangeProposal>;
  onApply(proposalId: string): Promise<ApplyLifeChangeProposalResponse>;
  onApplied(result: ApplyLifeChangeProposalResponse): void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [result, setResult] = useState<CoordinatorResult | null>(null);
  const [proposal, setProposal] = useState<LifeChangeProposal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const recognition = useRef<SpeechRecognitionLike | null>(null);

  async function submit(value = text) {
    const message = value.trim();
    if (!message || busy) return;
    setBusy(true);
    setError(null);
    setResult(null);
    setProposal(null);
    try {
      const settings = loadBrowserModelSettings(window.localStorage);
      const adapter = settings.mode === "openai_compatible"
        ? new OpenAICompatibleBrowserAdapter(settings, loadBrowserModelApiKey(window.sessionStorage))
        : undefined;
      const interpreted = await interpretCoordinatorInput({ text: message, snapshot, preferences, adapter });
      setResult(interpreted);
      if (interpreted.kind === "command") setProposal(await onPropose(interpreted.command));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "LifeOS could not understand that yet.");
    } finally {
      setBusy(false);
    }
  }

  function toggleVoice() {
    if (listening) {
      recognition.current?.stop();
      return;
    }
    const Recognition = speechRecognitionConstructor();
    if (!Recognition) {
      setError("Voice input is not available in this browser. You can type the same request.");
      return;
    }
    const instance = new Recognition();
    recognition.current = instance;
    instance.continuous = false;
    instance.interimResults = false;
    instance.lang = navigator.language || "en-US";
    instance.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? "";
      setText(transcript);
      void submit(transcript);
    };
    instance.onend = () => setListening(false);
    instance.onerror = () => {
      setListening(false);
      setError("LifeOS could not hear that. Try again or type the request.");
    };
    setListening(true);
    instance.start();
  }

  async function applyProposal() {
    if (!proposal) return;
    setBusy(true);
    setError(null);
    try {
      const applied = await onApply(proposal.id);
      onApplied(applied);
      setProposal(null);
      setResult({ kind: "answer", title: "Done", message: applied.summary, adapter: result?.adapter ?? "LifeOS" });
      setText("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "LifeOS could not apply that proposal.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.composer} aria-labelledby="coordinator-title">
      <div className={styles.heading}>
        <strong id="coordinator-title"><Sparkles aria-hidden="true" size={14} /> Tell LifeOS what changed</strong>
        <span>Understands here. LifeOS validates before changing anything.</span>
      </div>
      <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <div className={styles.inputRow}>
          <textarea
            aria-label="Tell LifeOS what you need"
            value={text}
            onChange={(event) => setText(event.currentTarget.value)}
            placeholder="I need to finish the safety report before Friday. It’ll take two hours."
            rows={2}
          />
          <button type="button" onClick={toggleVoice} aria-label={listening ? "Stop listening" : "Speak to LifeOS"}>
            <Mic aria-hidden="true" size={18} />
          </button>
          <button className={styles.send} type="submit" disabled={busy || !text.trim()} aria-label="Send to LifeOS">
            <ArrowUp aria-hidden="true" size={19} />
          </button>
        </div>
      </form>
      <div className={styles.examples} aria-label="Example requests">
        {EXAMPLES.map((example) => <button className={styles.example} type="button" key={example} onClick={() => { setText(example); void submit(example); }}>{example}</button>)}
      </div>

      {result?.kind === "answer" && (
        <div className={styles.result} role="status">
          <div className={styles.resultHeading}>
            <div><small>{result.adapter}</small><h3>{result.title}</h3><p>{result.message}</p></div>
            <button type="button" aria-label="Dismiss answer" onClick={() => setResult(null)}><X aria-hidden="true" size={16} /></button>
          </div>
        </div>
      )}
      {result?.kind === "clarification" && (
        <div className={styles.result} role="status">
          <small>One thing first</small>
          <h3>{result.questions[0]?.question ?? "Tell LifeOS a little more."}</h3>
          <p>Reply in the composer with the missing detail included.</p>
        </div>
      )}
      {proposal && (
        <div className={styles.proposal}>
          <div className={styles.proposalHeading}>
            <div>
              <small><BrainCircuit aria-hidden="true" size={13} /> Proposed change</small>
              <h3>{proposal.understoodIntent.summary}</h3>
              <p>{proposal.risk.confirmation === "required" ? "Review this schedule change before applying it." : "This is reversible with exact Undo."}</p>
            </div>
          </div>
          <ul className={styles.changeList}>
            {proposal.mutations.map((change) => <li key={`${change.entityType}:${change.entityId}`}>{change.reason}</li>)}
            {proposal.preview?.schedule.blocks.map((block) => (
              <li key={block.id}>{new Date(block.start).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}–{new Date(block.end).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</li>
            ))}
          </ul>
          <div className={styles.actions}>
            <button type="button" onClick={() => { setProposal(null); setResult(null); }}>Cancel</button>
            <button className={styles.apply} type="button" onClick={() => void applyProposal()} disabled={busy}>Apply proposal</button>
          </div>
        </div>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
    </section>
  );
}
