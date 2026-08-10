"use client";

import type { ApplyLifeChangeProposalResponse, LifeChangeProposal, LifeOSCommand } from "@lifeos/commands";
import type { LifeOSSnapshot } from "@lifeos/core";
import { ArrowUp, BrainCircuit, Check, Mic, Sparkles, X } from "lucide-react";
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

interface SpeechRecognitionResultLike {
  0?: { transcript?: string };
  isFinal?: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
  message?: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives?: number;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

type VoiceState = "idle" | "listening" | "finishing";

function speechRecognitionConstructor(): SpeechRecognitionConstructor | undefined {
  const browserWindow = window as typeof window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return browserWindow.SpeechRecognition ?? browserWindow.webkitSpeechRecognition;
}

export function speechTranscriptFromEvent(event: SpeechRecognitionEventLike): {
  finalTranscript: string;
  interimTranscript: string;
  transcript: string;
} {
  const finalParts: string[] = [];
  const interimParts: string[] = [];

  for (let index = 0; index < event.results.length; index += 1) {
    const result = event.results[index];
    const transcript = result?.[0]?.transcript?.trim();
    if (!transcript) continue;
    if (result.isFinal === false) interimParts.push(transcript);
    else finalParts.push(transcript);
  }

  const finalTranscript = finalParts.join(" ").trim();
  const interimTranscript = interimParts.join(" ").trim();
  return {
    finalTranscript,
    interimTranscript,
    transcript: [finalTranscript, interimTranscript].filter(Boolean).join(" ").trim(),
  };
}

export function mergeVoiceText(prefix: string, transcript: string): string {
  return [prefix.trim(), transcript.trim()].filter(Boolean).join(" ");
}

export function voiceRecognitionErrorMessage(code?: string): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access is blocked. Allow microphone access for LifeOS, then try again.";
    case "audio-capture":
      return "LifeOS cannot find an available microphone. Check your microphone and try again.";
    case "no-speech":
      return "LifeOS did not catch any speech. Tap the microphone and try again.";
    case "network":
      return "Voice recognition lost its connection. Try again, or use your device keyboard's dictation microphone.";
    default:
      return "LifeOS could not hear that clearly. Try again, or use your device keyboard's dictation microphone.";
  }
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
  const [voiceState, setVoiceState] = useState<VoiceState>("idle");
  const [voiceFinal, setVoiceFinal] = useState("");
  const [voiceInterim, setVoiceInterim] = useState("");
  const [result, setResult] = useState<CoordinatorResult | null>(null);
  const [proposal, setProposal] = useState<LifeChangeProposal | null>(null);
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [pending, setPending] = useState<CoordinatorPendingClarification | null>(null);
  const [conversationId, setConversationId] = useState(() => crypto.randomUUID());
  const [referencedWorkSessionId, setReferencedWorkSessionId] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const voicePrefix = useRef("");
  const voiceCaptured = useRef("");
  const voiceSubmitOnEnd = useRef(false);
  const voiceCancelled = useRef(false);
  const textarea = useRef<HTMLTextAreaElement | null>(null);
  const conversation = useRef<HTMLDivElement | null>(null);
  const submissionInFlight = useRef(false);

  const examples = coordinatorExamples(snapshot);
  const voiceActive = voiceState !== "idle";

  useEffect(() => {
    const element = conversation.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [busy, proposal, turns]);

  useEffect(() => () => {
    voiceSubmitOnEnd.current = false;
    voiceCancelled.current = true;
    recognition.current?.abort();
  }, []);

  function addLifeOSTurn(message: string, options: Pick<ConversationTurn, "title" | "tone"> = {}) {
    setTurns((current) => [...current, turn("lifeos", message, options)]);
  }

  function resetConversation() {
    voiceSubmitOnEnd.current = false;
    voiceCancelled.current = true;
    recognition.current?.abort();
    recognition.current = null;
    setVoiceState("idle");
    setVoiceFinal("");
    setVoiceInterim("");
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
        setTurns((current) => [...current, turn("lifeos", "Okay, nothing changed. What would you like to do instead?")]);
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

  function startVoice() {
    if (busy || voiceActive) return;
    const Recognition = speechRecognitionConstructor();
    if (!Recognition) {
      setError("Voice input is not available in this browser. You can still use your device keyboard's dictation microphone.");
      textarea.current?.focus();
      return;
    }

    setError(null);
    setVoiceFinal("");
    setVoiceInterim("");
    voicePrefix.current = text;
    voiceCaptured.current = "";
    voiceSubmitOnEnd.current = true;
    voiceCancelled.current = false;

    const instance = new Recognition();
    recognition.current = instance;
    instance.continuous = false;
    instance.interimResults = true;
    instance.lang = navigator.language || "en-US";
    instance.maxAlternatives = 1;
    instance.onstart = () => setVoiceState("listening");
    instance.onresult = (event) => {
      const transcript = speechTranscriptFromEvent(event);
      voiceCaptured.current = transcript.transcript;
      setVoiceFinal(transcript.finalTranscript);
      setVoiceInterim(transcript.interimTranscript);
      setText(mergeVoiceText(voicePrefix.current, transcript.transcript));
    };
    instance.onerror = (event) => {
      if (voiceCancelled.current && event.error === "aborted") return;
      voiceSubmitOnEnd.current = false;
      voiceCancelled.current = true;
      setVoiceState("idle");
      setError(voiceRecognitionErrorMessage(event.error));
    };
    instance.onend = () => {
      recognition.current = null;
      const captured = voiceCaptured.current.trim();
      const shouldSubmit = voiceSubmitOnEnd.current && !voiceCancelled.current && Boolean(captured);
      const message = mergeVoiceText(voicePrefix.current, captured);
      const shouldReportNoSpeech = voiceSubmitOnEnd.current && !voiceCancelled.current && !captured;
      voiceSubmitOnEnd.current = false;
      setVoiceState("idle");
      setVoiceFinal("");
      setVoiceInterim("");

      if (shouldSubmit) {
        void submit(message);
      } else if (shouldReportNoSpeech) {
        setText(voicePrefix.current);
        setError(voiceRecognitionErrorMessage("no-speech"));
      }
    };

    setVoiceState("listening");
    try {
      instance.start();
    } catch {
      recognition.current = null;
      voiceSubmitOnEnd.current = false;
      voiceCancelled.current = true;
      setVoiceState("idle");
      setError("LifeOS could not start the microphone. Check microphone permission and try again.");
    }
  }

  function finishVoice() {
    if (!voiceActive) return;
    setVoiceState("finishing");
    try {
      recognition.current?.stop();
    } catch {
      setVoiceState("idle");
    }
  }

  function cancelVoice() {
    if (!voiceActive) return;
    voiceSubmitOnEnd.current = false;
    voiceCancelled.current = true;
    setText(voicePrefix.current);
    setVoiceFinal("");
    setVoiceInterim("");
    setVoiceState("idle");
    try {
      recognition.current?.abort();
    } finally {
      recognition.current = null;
      window.setTimeout(() => textarea.current?.focus(), 0);
    }
  }

  function toggleVoice() {
    if (voiceActive) finishVoice();
    else startVoice();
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
        <div><span>Type or speak naturally. I’ll ask only for what’s missing.</span>{turns.length > 0 && <button type="button" onClick={resetConversation} disabled={busy}>New conversation</button>}</div>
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
        <div className={styles.inputRow} data-listening={voiceActive}>
          <textarea
            ref={textarea}
            aria-label="Tell LifeOS what you need"
            value={text}
            readOnly={voiceActive}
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
          <div className={styles.inputActions}>
            <button
              className={styles.voiceButton}
              data-active={voiceActive}
              type="button"
              onClick={toggleVoice}
              disabled={busy}
              aria-pressed={voiceActive}
              aria-label={voiceActive ? "Finish voice request" : "Speak to LifeOS"}
              title={voiceActive ? "Finish voice request" : "Speak to LifeOS"}
            >
              <Mic aria-hidden="true" size={18} />
            </button>
            <button className={styles.send} type="submit" disabled={busy || voiceActive || !text.trim()} aria-label="Send to LifeOS">
              <ArrowUp aria-hidden="true" size={19} />
            </button>
          </div>
        </div>
        {voiceActive && (
          <div className={styles.voicePanel} data-state={voiceState}>
            <div className={styles.voiceStatus} role="status" aria-live="polite">
              <span className={styles.voiceDot} aria-hidden="true" />
              <div>
                <strong>{voiceState === "finishing" ? "Finishing…" : "Listening"}</strong>
                <small>{voiceState === "finishing" ? "Sending your voice request to LifeOS" : "Pause when you’re done and LifeOS will send it automatically"}</small>
              </div>
            </div>
            <p className={styles.voiceTranscript} aria-label="Live voice transcript">
              {voiceFinal && <span>{voiceFinal}</span>}
              {voiceInterim && <em>{voiceInterim}</em>}
              {!voiceFinal && !voiceInterim && <em>Start speaking…</em>}
            </p>
            <div className={styles.voiceControls}>
              <div className={styles.voiceWave} aria-hidden="true"><span /><span /><span /><span /><span /></div>
              <button type="button" className={styles.voiceCancel} onClick={cancelVoice} disabled={voiceState === "finishing"}>
                <X aria-hidden="true" size={15} /> Cancel
              </button>
              <button type="button" className={styles.voiceDone} onClick={finishVoice} disabled={voiceState === "finishing"}>
                <Check aria-hidden="true" size={15} /> Done
              </button>
            </div>
          </div>
        )}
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
            <button type="button" onClick={() => { setProposal(null); setResult(null); addLifeOSTurn("Okay, nothing changed."); }}>Cancel</button>
            <button className={styles.apply} type="button" onClick={() => void applyProposal()} disabled={busy}>Apply proposal</button>
          </div>
        </div>
      )}
      {error && <p className={styles.errorBanner} role="alert">{error}</p>}
    </section>
  );
}