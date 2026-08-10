"use client";

import type { ApplyLifeChangeProposalResponse, LifeChangeProposal, LifeOSCommand } from "@lifeos/commands";
import type { LifeOSSnapshot } from "@lifeos/core";
import { ArrowUp, BrainCircuit, Mic, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  loadBrowserModelApiKey,
  loadBrowserModelSettings,
} from "@/lib/coordinator/browser-ai-settings";
import { interpretCoordinatorInput } from "@/lib/coordinator/browser-command-interpreter";
import { OpenAICompatibleBrowserAdapter } from "@/lib/coordinator/browser-model-adapters";
import type { CoordinatorPendingClarification, CoordinatorResult } from "@/lib/coordinator/types";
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

interface ConversationTurn {
  id: string;
  role: "user" | "lifeos";
  title?: string;
  message: string;
  tone?: "normal" | "success" | "error";
}

interface CoordinatorSubmissionLock {
  current: boolean;
}

export function beginCoordinatorSubmission(lock: CoordinatorSubmissionLock): boolean {
  if (lock.current) return false;
  lock.current = true;
  return true;
}

export function endCoordinatorSubmission(lock: CoordinatorSubmissionLock): void {
  // Keep the lock through the rest of the browser event. A textarea Enter can
  // otherwise reach both its key handler and the surrounding form before React
  // has rendered the busy state.
  queueMicrotask(() => {
    lock.current = false;
  });
}

export function coordinatorExamples(snapshot: LifeOSSnapshot): string[] {
  const planned = snapshot.workSessions
    .filter((session) => session.status === "planned")
    .sort((left, right) => left.plannedStart.localeCompare(right.plannedStart))[0];
  const task = planned ? snapshot.tasks.find((item) => item.id === planned.taskId) : undefined;
  return [
    "What should I do now?",
    "I’m running behind. Replan my afternoon.",
    task ? `Move ${task.title} to tomorrow.` : "I need to finish the safety report before Friday. It’ll take two hours.",
  ];
}

function turn(role: ConversationTurn["role"], message: string, options: Pick<ConversationTurn, "title" | "tone"> = {}): ConversationTurn {
  return { id: crypto.randomUUID(), role, message, ...options };
}

function referencedSessionFromProposal(proposal: LifeChangeProposal): string | undefined {
  return proposal.mutations.find((change) =>
    change.entityType === "workSession" && change.after && "status" in change.after &&
    (change.after.status === "planned" || change.after.status === "in_progress"))?.entityId;
}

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
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [pending, setPending] = useState<CoordinatorPendingClarification | null>(null);
  const [conversationId, setConversationId] = useState(() => crypto.randomUUID());
  const [referencedWorkSessionId, setReferencedWorkSessionId] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const conversation = useRef<HTMLDivElement | null>(null);
  const submissionInFlight = useRef(false);

  const examples = coordinatorExamples(snapshot);

  useEffect(() => {
    const element = conversation.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [busy, proposal, turns]);

  function addLifeOSTurn(message: string, options: Pick<ConversationTurn, "title" | "tone"> = {}) {
    setTurns((current) => [...current, turn("lifeos", message, options)]);
  }

  function resetConversation() {
    setText("");
    setResult(null);
    setProposal(null);
    setPending(null);
    setTurns([]);
    setError(null);
    setReferencedWorkSessionId(undefined);
    setConversationId(crypto.randomUUID());
  }

  async function submit(value = text) {
    const message = value.trim();
    if (!message || !beginCoordinatorSubmission(submissionInFlight)) return;
    setBusy(true);
    setError(null);
    setResult(null);
    setProposal(null);
    setText("");
    setTurns((current) => [...current, turn("user", message)]);
    try {
      if (pending && /^(?:cancel|never mind|nevermind|start over)[.!]?$/i.test(message)) {
        setTurns((current) => [...current, turn("lifeos", "Okay—nothing changed. What would you like to do instead?")]);
        setPending(null);
        return;
      }
      const settings = loadBrowserModelSettings(window.localStorage);
      const adapter = settings.mode === "openai_compatible"
        ? new OpenAICompatibleBrowserAdapter(settings, loadBrowserModelApiKey(window.sessionStorage))
        : undefined;
      const interpreted = await interpretCoordinatorInput({
        text: message,
        snapshot,
        preferences,
        adapter,
        pending: pending ?? undefined,
        conversationId,
        referencedWorkSessionId,
      });
      setResult(interpreted);
      if (interpreted.kind === "answer") {
        setPending(null);
        if (interpreted.referencedWorkSessionId) setReferencedWorkSessionId(interpreted.referencedWorkSessionId);
        addLifeOSTurn(interpreted.message, { title: interpreted.title });
      } else if (interpreted.kind === "clarification") {
        setPending(interpreted.pending);
        const [first, ...rest] = interpreted.questions;
        addLifeOSTurn(
          first?.question ?? "What else should I know?",
          {
            title: rest.length > 0 ? `I need ${interpreted.questions.length} details` : "One thing first",
          },
        );
      } else {
        setPending(null);
        if ("workSessionId" in interpreted.intent) setReferencedWorkSessionId(interpreted.intent.workSessionId);
        const proposed = await onPropose(interpreted.command);
        if (proposed.mutations.length === 0) {
          addLifeOSTurn(
            proposed.preview?.schedule.unscheduled[0]?.detail ?? "Your current schedule already satisfies that request, so I didn’t change anything.",
            { title: "No change needed" },
          );
        } else if (proposed.risk.confirmation === "not_required") {
          const applied = await onApply(proposed.id);
          onApplied(applied);
          setReferencedWorkSessionId(referencedSessionFromProposal(proposed));
          addLifeOSTurn(applied.summary, { title: "Done", tone: "success" });
        } else {
          setProposal(proposed);
          addLifeOSTurn("I worked out a valid change. Review the exact result below before I apply it.", { title: "Here’s the plan" });
        }
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "LifeOS could not understand that yet.";
      setError(message);
      addLifeOSTurn(message, { title: "I couldn’t finish that", tone: "error" });
    } finally {
      endCoordinatorSubmission(submissionInFlight);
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
      setReferencedWorkSessionId(referencedSessionFromProposal(proposal));
      setProposal(null);
      setResult({ kind: "answer", title: "Done", message: applied.summary, adapter: result?.adapter ?? "LifeOS" });
      addLifeOSTurn(applied.summary, { title: "Done", tone: "success" });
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
        <div><span>Talk naturally. I’ll ask only for what’s missing.</span>{turns.length > 0 && <button type="button" onClick={resetConversation} disabled={busy}>New conversation</button>}</div>
      </div>
      {turns.length > 0 && (
        <div className={styles.conversation} aria-live="polite" aria-label="LifeOS conversation" ref={conversation}>
          {turns.map((item) => (
            <div className={styles.turn} data-role={item.role} data-tone={item.tone ?? "normal"} key={item.id}>
              <small>{item.role === "user" ? "You" : item.title ?? "LifeOS"}</small>
              <p>{item.message}</p>
            </div>
          ))}
          {busy && <div className={styles.thinking} role="status"><span /><span /><span /><em>LifeOS is checking your schedule</em></div>}
        </div>
      )}
      <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <div className={styles.inputRow}>
          <textarea
            aria-label="Tell LifeOS what you need"
            value={text}
            onChange={(event) => setText(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void submit();
              }
            }}
            placeholder={pending ? "Reply with the missing detail…" : "I need to finish the safety report before Friday. It’ll take two hours."}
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
      {!pending && turns.length === 0 && <div className={styles.examples} aria-label="Example requests">
        {examples.map((example) => <button className={styles.example} type="button" key={example} onClick={() => { setText(example); void submit(example); }}>{example}</button>)}
      </div>}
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
              <li key={block.id}>
                {block.taskId ? `${snapshot.tasks.find((task) => task.id === block.taskId)?.title ?? "Task"}: ` : ""}
                {new Date(block.start).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}–{new Date(block.end).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
              </li>
            ))}
            {proposal.preview?.schedule.unscheduled.map((item) => <li key={`${item.entityType}:${item.entityId}:unscheduled`}>{item.detail}</li>)}
          </ul>
          <div className={styles.actions}>
            <button type="button" onClick={() => { setProposal(null); setResult(null); addLifeOSTurn("Okay—nothing changed."); }}>Cancel</button>
            <button className={styles.apply} type="button" onClick={() => void applyProposal()} disabled={busy}>Apply proposal</button>
          </div>
        </div>
      )}
      {error && <p className={styles.visuallyHidden} role="alert">{error}</p>}
    </section>
  );
}
