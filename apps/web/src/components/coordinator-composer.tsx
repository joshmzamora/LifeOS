"use client";

import type { ApplyLifeChangeProposalResponse, LifeChangeProposal, LifeOSCommand } from "@lifeos/commands";
import type { LifeOSSnapshot } from "@lifeos/core";
import { ArrowUp, BrainCircuit, Check, Headphones, Mic, Sparkles, Volume2, VolumeX, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  loadBrowserModelApiKey,
  loadBrowserModelSettings,
} from "@/lib/coordinator/browser-ai-settings";
import { interpretCoordinatorInput } from "@/lib/coordinator/browser-command-interpreter";
import { OpenAICompatibleBrowserAdapter } from "@/lib/coordinator/browser-model-adapters";
import type { CoordinatorPendingClarification, CoordinatorResult } from "@/lib/coordinator/types";
import type { LifeOSPreferences } from "@/lib/preferences/preferences";
import {
  LIFEOS_NEURAL_VOICES,
  LifeOSNeuralVoice,
  neuralVoiceSupported,
  type LifeOSNeuralVoiceId,
  type NeuralVoiceProgress,
} from "@/lib/voice/kokoro-browser";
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
type NeuralVoiceStatus = "idle" | "loading" | "ready" | "fallback";

const VOICE_REPLY_STORAGE_KEY = "lifeos.coordinator.voice-replies.v1";
const NEURAL_VOICE_STORAGE_KEY = "lifeos.coordinator.neural-voice.v1";
const VOICE_RATE_STORAGE_KEY = "lifeos.coordinator.voice-rate.v1";
const SPEECH_START_TIMEOUT_MS = 1800;
const DEFAULT_SPEECH_RATE = 1;
const NATURAL_SPEECH_PITCH = 1;
const DEFAULT_NEURAL_VOICE: LifeOSNeuralVoiceId = "af_heart";
const SPEECH_RATE_OPTIONS = [
  { label: "Relaxed", rate: 0.92 },
  { label: "Natural", rate: DEFAULT_SPEECH_RATE },
  { label: "Quick", rate: 1.08 },
] as const;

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

export function speechFriendlyText(message: string): string {
  return message
    .replace(/[`*_#]/g, "")
    .replace(/[•·]/g, ", ")
    .replace(/[–—]/g, ", ")
    .replace(/\n+/g, ". ")
    .replace(/\s+/g, " ")
    .replace(/\.{2,}/g, ".")
    .trim();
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

export function speechPlaybackErrorMessage(code?: string): string {
  if (code === "canceled" || code === "interrupted") return "";
  if (code === "not-allowed") {
    return "Your browser blocked voice playback. Tap Voice replies off and back on once to enable audio.";
  }
  return "LifeOS could not play that reply aloud. Check your media volume, then try Preview in Voice sound.";
}

export function speechVoiceNameQuality(name: string): number {
  const normalized = name.toLowerCase();
  let score = 0;

  if (/\b(premium|enhanced|natural|neural|siri)\b/.test(normalized)) score += 90;
  if (/microsoft.*online.*natural/.test(normalized)) score += 45;
  if (/\b(samantha|ava|allison|serena|aria|jenny|andrew|guy|zoe|nathan|aaron|daniel|alex)\b/.test(normalized)) score += 36;
  if (/google.*english/.test(normalized)) score += 24;
  if (/\b(compact|espeak|festival|novelty|whisper|organ|bells|zarvox)\b/.test(normalized)) score -= 120;

  return score;
}

export function speechVoiceScore(
  voice: Pick<SpeechSynthesisVoice, "lang" | "localService" | "default"> & Partial<Pick<SpeechSynthesisVoice, "name">>,
  preferredLanguage: string,
): number {
  const preferred = preferredLanguage.toLowerCase();
  const candidate = voice.lang.toLowerCase();
  const preferredBase = preferred.split("-")[0];
  const candidateBase = candidate.split("-")[0];
  let score = 0;

  if (candidate === preferred) score += 140;
  else if (candidateBase && candidateBase === preferredBase) score += 80;
  else return 0;

  score += speechVoiceNameQuality(voice.name ?? "");
  if (voice.default) score += 12;
  if (voice.localService) score += 3;
  return score;
}

export function rankSpeechVoices(voices: SpeechSynthesisVoice[], language: string): SpeechSynthesisVoice[] {
  return [...voices]
    .filter((voice) => speechVoiceScore(voice, language) > 0)
    .sort((left, right) => {
      const scoreDifference = speechVoiceScore(right, language) - speechVoiceScore(left, language);
      if (scoreDifference !== 0) return scoreDifference;
      return left.name.localeCompare(right.name);
    });
}

function preferredSpeechVoice(
  voices: SpeechSynthesisVoice[],
  language: string,
): SpeechSynthesisVoice | undefined {
  return rankSpeechVoices(voices, language)[0];
}

function isNeuralVoiceId(value: string): value is LifeOSNeuralVoiceId {
  return LIFEOS_NEURAL_VOICES.some((voice) => voice.id === value);
}

interface ConversationTurn {
  id: string;
  role: "user" | "lifeos";
  title?: string;
  message: string;
  tone?: "normal" | "success" | "error";
}

type LifeOSTurnOptions = Pick<ConversationTurn, "title" | "tone"> & {
  speak?: boolean;
  resumeHandsFree?: boolean;
};

interface CoordinatorSubmissionLock {
  current: boolean;
}

export function beginCoordinatorSubmission(lock: CoordinatorSubmissionLock): boolean {
  if (lock.current) return false;
  lock.current = true;
  return true;
}

export function endCoordinatorSubmission(lock: CoordinatorSubmissionLock): void {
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
  const [speakReplies, setSpeakReplies] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voicePreparing, setVoicePreparing] = useState(false);
  const [voiceSettingsOpen, setVoiceSettingsOpen] = useState(false);
  const [selectedNeuralVoice, setSelectedNeuralVoice] = useState<LifeOSNeuralVoiceId>(DEFAULT_NEURAL_VOICE);
  const [speechRate, setSpeechRate] = useState(DEFAULT_SPEECH_RATE);
  const [neuralVoiceStatus, setNeuralVoiceStatus] = useState<NeuralVoiceStatus>("idle");
  const [neuralVoiceProgress, setNeuralVoiceProgress] = useState<number | null>(null);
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
  const speakRepliesEnabled = useRef(false);
  const handsFreeEnabled = useRef(false);
  const selectedNeuralVoiceRef = useRef<LifeOSNeuralVoiceId>(DEFAULT_NEURAL_VOICE);
  const speechRateRef = useRef(DEFAULT_SPEECH_RATE);
  const speechUnlocked = useRef(false);
  const speechToken = useRef(0);
  const activeUtterance = useRef<SpeechSynthesisUtterance | null>(null);
  const speechStartTimer = useRef<number | null>(null);
  const neuralVoice = useRef<LifeOSNeuralVoice | null>(null);
  const textarea = useRef<HTMLTextAreaElement | null>(null);
  const conversation = useRef<HTMLDivElement | null>(null);
  const submissionInFlight = useRef(false);

  const examples = coordinatorExamples(snapshot);
  const voiceActive = voiceState !== "idle";
  const currentVoice = LIFEOS_NEURAL_VOICES.find((voice) => voice.id === selectedNeuralVoice) ?? LIFEOS_NEURAL_VOICES[0];
  const currentVoiceLabel = currentVoice.label;
  const paceLabel = useMemo(
    () => SPEECH_RATE_OPTIONS.reduce((closest, option) =>
      Math.abs(option.rate - speechRate) < Math.abs(closest.rate - speechRate) ? option : closest,
    SPEECH_RATE_OPTIONS[1]).label,
    [speechRate],
  );

  useEffect(() => {
    const element = conversation.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [busy, proposal, turns]);

  useEffect(() => {
    handsFreeEnabled.current = handsFree;
  }, [handsFree]);

  useEffect(() => {
    let storedReplies = false;
    let storedVoice: LifeOSNeuralVoiceId = DEFAULT_NEURAL_VOICE;
    let storedRate = DEFAULT_SPEECH_RATE;
    try {
      storedReplies = window.localStorage.getItem(VOICE_REPLY_STORAGE_KEY) === "true";
      const candidateVoice = window.localStorage.getItem(NEURAL_VOICE_STORAGE_KEY) ?? "";
      if (isNeuralVoiceId(candidateVoice)) storedVoice = candidateVoice;
      const candidateRate = Number(window.localStorage.getItem(VOICE_RATE_STORAGE_KEY));
      if (Number.isFinite(candidateRate) && candidateRate >= 0.85 && candidateRate <= 1.15) storedRate = candidateRate;
    } catch {
      // Storage can be unavailable in private or restricted browser contexts.
    }
    speakRepliesEnabled.current = storedReplies;
    selectedNeuralVoiceRef.current = storedVoice;
    speechRateRef.current = storedRate;
    const timer = window.setTimeout(() => {
      setSpeakReplies(storedReplies);
      setSelectedNeuralVoice(storedVoice);
      setSpeechRate(storedRate);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => () => {
    voiceSubmitOnEnd.current = false;
    voiceCancelled.current = true;
    recognition.current?.abort();
    speechToken.current += 1;
    if (speechStartTimer.current !== null) window.clearTimeout(speechStartTimer.current);
    activeUtterance.current = null;
    window.speechSynthesis?.cancel();
    neuralVoice.current?.dispose();
    neuralVoice.current = null;
  }, []);

  function getNeuralVoice(): LifeOSNeuralVoice {
    if (!neuralVoice.current) neuralVoice.current = new LifeOSNeuralVoice();
    return neuralVoice.current;
  }

  function saveSpeakReplies(enabled: boolean) {
    speakRepliesEnabled.current = enabled;
    setSpeakReplies(enabled);
    try {
      window.localStorage.setItem(VOICE_REPLY_STORAGE_KEY, String(enabled));
    } catch {
      // Voice output still works for the current session when storage is blocked.
    }
  }

  function saveNeuralVoice(voice: LifeOSNeuralVoiceId) {
    selectedNeuralVoiceRef.current = voice;
    setSelectedNeuralVoice(voice);
    try {
      window.localStorage.setItem(NEURAL_VOICE_STORAGE_KEY, voice);
    } catch {
      // Keep the in-memory selection when storage is blocked.
    }
  }

  function saveSpeechRate(rate: number) {
    speechRateRef.current = rate;
    setSpeechRate(rate);
    try {
      window.localStorage.setItem(VOICE_RATE_STORAGE_KEY, String(rate));
    } catch {
      // Keep the in-memory pace when storage is blocked.
    }
  }

  function clearSpeechStartTimer() {
    if (speechStartTimer.current === null) return;
    window.clearTimeout(speechStartTimer.current);
    speechStartTimer.current = null;
  }

  function primeSpeechSynthesis() {
    if (speechUnlocked.current || !speakRepliesEnabled.current) return;
    if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") return;
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) return;

    const primer = new SpeechSynthesisUtterance("\u200B");
    primer.volume = 1;
    primer.rate = speechRateRef.current;
    primer.pitch = NATURAL_SPEECH_PITCH;
    primer.onstart = () => { speechUnlocked.current = true; };
    primer.onend = () => {
      if (activeUtterance.current === primer) activeUtterance.current = null;
    };
    primer.onerror = () => {
      if (activeUtterance.current === primer) activeUtterance.current = null;
    };
    activeUtterance.current = primer;
    window.speechSynthesis.resume();
    window.speechSynthesis.speak(primer);
  }

  function updateNeuralProgress(progress: NeuralVoiceProgress) {
    setNeuralVoiceStatus("loading");
    setNeuralVoiceProgress(progress.progress);
  }

  async function ensureNeuralVoice(): Promise<void> {
    if (!neuralVoiceSupported()) throw new Error("Neural voice is not supported by this browser.");
    if (neuralVoiceStatus === "ready") return;
    setNeuralVoiceStatus("loading");
    await getNeuralVoice().load(updateNeuralProgress);
    setNeuralVoiceProgress(100);
    setNeuralVoiceStatus("ready");
  }

  function resumeHandsFreeAfterSpeech(shouldResume: boolean) {
    if (!shouldResume || !handsFreeEnabled.current) return;
    window.setTimeout(() => {
      if (handsFreeEnabled.current && !recognition.current && !submissionInFlight.current) startVoice();
    }, 260);
  }

  function stopSpeaking(resumeListening = false) {
    speechToken.current += 1;
    clearSpeechStartTimer();
    neuralVoice.current?.stop();
    window.speechSynthesis?.cancel();
    window.speechSynthesis?.resume();
    activeUtterance.current = null;
    setVoicePreparing(false);
    setSpeaking(false);
    if (resumeListening && handsFreeEnabled.current) {
      window.setTimeout(() => {
        if (handsFreeEnabled.current && !recognition.current && !submissionInFlight.current) startVoice();
      }, 180);
    }
  }

  function speakWithSystemVoice(message: string, shouldResume: boolean, token: number) {
    if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
      setSpeaking(false);
      setVoicePreparing(false);
      setError("Voice playback is not available in this browser.");
      if (handsFreeEnabled.current) {
        handsFreeEnabled.current = false;
        setHandsFree(false);
      }
      return;
    }

    const synth = window.speechSynthesis;
    clearSpeechStartTimer();
    synth.cancel();
    synth.resume();

    const utterance = new SpeechSynthesisUtterance(speechFriendlyText(message));
    const language = navigator.language || "en-US";
    let started = false;
    utterance.lang = language;
    utterance.rate = speechRateRef.current;
    utterance.pitch = NATURAL_SPEECH_PITCH;
    utterance.volume = 1;
    const voice = preferredSpeechVoice(synth.getVoices(), language);
    if (voice) utterance.voice = voice;
    activeUtterance.current = utterance;

    utterance.onstart = () => {
      if (speechToken.current !== token) return;
      started = true;
      speechUnlocked.current = true;
      clearSpeechStartTimer();
      setError(null);
      setVoicePreparing(false);
      setSpeaking(true);
    };

    const finish = () => {
      if (speechToken.current !== token) return;
      clearSpeechStartTimer();
      activeUtterance.current = null;
      setVoicePreparing(false);
      setSpeaking(false);
      resumeHandsFreeAfterSpeech(shouldResume);
    };

    utterance.onend = finish;
    utterance.onerror = (event) => {
      if (speechToken.current !== token) return;
      const playbackError = speechPlaybackErrorMessage(event.error);
      if (playbackError) {
        setError(playbackError);
        if (handsFreeEnabled.current) {
          handsFreeEnabled.current = false;
          setHandsFree(false);
        }
      }
      finish();
    };

    synth.speak(utterance);
    synth.resume();
    speechStartTimer.current = window.setTimeout(() => {
      if (speechToken.current !== token || started) return;
      synth.resume();
      setError("LifeOS is waiting for audio permission. Tap Voice replies once, then try Preview in Voice sound.");
      if (handsFreeEnabled.current) {
        handsFreeEnabled.current = false;
        setHandsFree(false);
      }
    }, SPEECH_START_TIMEOUT_MS);
  }

  function speakLifeOS(message: string, resumeHandsFree = true, force = false) {
    const shouldResume = resumeHandsFree && handsFreeEnabled.current;
    if (!force && !speakRepliesEnabled.current && !handsFreeEnabled.current) {
      if (shouldResume) window.setTimeout(() => startVoice(), 180);
      return;
    }

    const token = speechToken.current + 1;
    speechToken.current = token;
    clearSpeechStartTimer();
    neuralVoice.current?.stop();
    window.speechSynthesis?.cancel();
    setError(null);
    setVoicePreparing(true);
    setSpeaking(false);

    void (async () => {
      try {
        await ensureNeuralVoice();
        if (speechToken.current !== token) return;
        await getNeuralVoice().speak(speechFriendlyText(message), {
          voice: selectedNeuralVoiceRef.current,
          speed: speechRateRef.current,
          onProgress: updateNeuralProgress,
          onStart: () => {
            if (speechToken.current !== token) return;
            setVoicePreparing(false);
            setSpeaking(true);
            setError(null);
          },
        });
        if (speechToken.current !== token) return;
        setVoicePreparing(false);
        setSpeaking(false);
        resumeHandsFreeAfterSpeech(shouldResume);
      } catch {
        if (speechToken.current !== token) return;
        setNeuralVoiceStatus("fallback");
        setNeuralVoiceProgress(null);
        setVoicePreparing(true);
        speakWithSystemVoice(message, shouldResume, token);
      }
    })();
  }

  function addLifeOSTurn(message: string, options: LifeOSTurnOptions = {}) {
    const { speak = true, resumeHandsFree = true, title, tone } = options;
    setTurns((current) => [...current, turn("lifeos", message, { title, tone })]);
    if (speak) speakLifeOS(message, resumeHandsFree);
  }

  function resetConversation() {
    handsFreeEnabled.current = false;
    setHandsFree(false);
    stopSpeaking(false);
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
    stopSpeaking(false);
    if (speakRepliesEnabled.current && neuralVoiceSupported()) void getNeuralVoice().unlock().catch(() => undefined);
    primeSpeechSynthesis();
    setBusy(true);
    setError(null);
    setResult(null);
    setProposal(null);
    setText("");
    setTurns((current) => [...current, turn("user", message)]);
    try {
      if (pending && /^(?:cancel|never mind|nevermind|start over)[.!]?$/i.test(message)) {
        addLifeOSTurn("Okay, nothing changed. What would you like to do instead?");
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
          { title: rest.length > 0 ? `I need ${interpreted.questions.length} details` : "One thing first" },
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
          addLifeOSTurn(
            "I worked out a valid change. Review the exact result below before I apply it.",
            { title: "Here’s the plan", resumeHandsFree: false },
          );
        }
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "LifeOS could not understand that yet.";
      setError(message);
      addLifeOSTurn(message, { title: "I couldn’t finish that", tone: "error", resumeHandsFree: false });
    } finally {
      endCoordinatorSubmission(submissionInFlight);
      setBusy(false);
    }
  }

  function startVoice() {
    if (busy || voiceActive || recognition.current || submissionInFlight.current) return;
    const Recognition = speechRecognitionConstructor();
    if (!Recognition) {
      setError("Voice input is not available in this browser. You can still use your device keyboard's dictation microphone.");
      if (handsFreeEnabled.current) {
        handsFreeEnabled.current = false;
        setHandsFree(false);
      }
      textarea.current?.focus();
      return;
    }

    if (speaking || voicePreparing || window.speechSynthesis?.speaking) stopSpeaking(false);
    if (speakRepliesEnabled.current && neuralVoiceSupported()) void getNeuralVoice().unlock().catch(() => undefined);
    primeSpeechSynthesis();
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
      if (handsFreeEnabled.current && (event.error === "not-allowed" || event.error === "service-not-allowed" || event.error === "audio-capture")) {
        handsFreeEnabled.current = false;
        setHandsFree(false);
      }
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
        if (handsFreeEnabled.current) {
          window.setTimeout(() => {
            if (handsFreeEnabled.current && !recognition.current && !submissionInFlight.current) startVoice();
          }, 700);
        }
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
      if (handsFreeEnabled.current) {
        handsFreeEnabled.current = false;
        setHandsFree(false);
      }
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

  function toggleSpeakReplies() {
    const next = !speakRepliesEnabled.current;
    if (!next && handsFreeEnabled.current) {
      handsFreeEnabled.current = false;
      setHandsFree(false);
      if (voiceActive) cancelVoice();
    }
    if (!next) {
      stopSpeaking(false);
      saveSpeakReplies(false);
      return;
    }

    saveSpeakReplies(true);
    setError(null);
    if (neuralVoiceSupported()) void getNeuralVoice().unlock().catch(() => undefined);
    speakLifeOS("Voice replies on.", false);
  }

  function toggleHandsFree() {
    if (handsFreeEnabled.current) {
      handsFreeEnabled.current = false;
      setHandsFree(false);
      stopSpeaking(false);
      if (voiceActive) cancelVoice();
      return;
    }
    if (!speechRecognitionConstructor()) {
      setError("Hands-free mode needs browser speech recognition. You can still use the microphone button or your keyboard's dictation microphone.");
      return;
    }
    if (!neuralVoiceSupported() && (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined")) {
      setError("Hands-free mode needs voice playback, which is not available here.");
      return;
    }

    saveSpeakReplies(true);
    handsFreeEnabled.current = true;
    setHandsFree(true);
    setError(null);
    if (neuralVoiceSupported()) void getNeuralVoice().unlock().catch(() => undefined);
    speakLifeOS("Hands-free ready.", true);
  }

  function previewVoice() {
    setError(null);
    if (neuralVoiceSupported()) void getNeuralVoice().unlock().catch(() => undefined);
    speakLifeOS("Sounds good. I’m ready when you are.", false, true);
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

  const neuralStatusCopy = neuralVoiceStatus === "ready"
    ? "Neural voice ready · generated locally in this browser"
    : neuralVoiceStatus === "loading"
      ? `Preparing neural voice${neuralVoiceProgress !== null ? ` · ${neuralVoiceProgress}%` : "…"}`
      : neuralVoiceStatus === "fallback"
        ? "Neural voice could not load here · using the best system fallback"
        : "First use downloads the neural voice model once, then your browser can reuse its cache.";

  return (
    <section className={styles.composer} aria-labelledby="coordinator-title">
      <div className={styles.heading}>
        <div className={styles.headingCopy}>
          <strong id="coordinator-title"><Sparkles aria-hidden="true" size={15} /> Tell LifeOS what changed</strong>
          <span>Type or speak naturally. I’ll ask only for what’s missing.</span>
        </div>
        {turns.length > 0 && <button type="button" className={styles.newConversation} onClick={resetConversation} disabled={busy}>New</button>}
      </div>

      <div className={styles.voiceModes} aria-label="Voice options">
        <button
          type="button"
          className={styles.voiceModeButton}
          data-active={speakReplies}
          aria-pressed={speakReplies}
          aria-label={speakReplies ? "Turn off LifeOS voice replies" : "Turn on LifeOS voice replies"}
          onClick={toggleSpeakReplies}
        >
          {speakReplies ? <Volume2 aria-hidden="true" size={15} /> : <VolumeX aria-hidden="true" size={15} />}
          <span>Voice</span>
          <small>{speakReplies ? neuralVoiceStatus === "loading" ? "Loading" : "Neural" : "Off"}</small>
        </button>
        <button
          type="button"
          className={styles.voiceModeButton}
          data-active={handsFree}
          aria-pressed={handsFree}
          aria-label={handsFree ? "Turn off hands-free voice mode" : "Turn on hands-free voice mode"}
          onClick={toggleHandsFree}
          disabled={busy && !handsFree}
        >
          <Headphones aria-hidden="true" size={15} />
          <span>Hands-free</span>
          <small>{handsFree ? "Live" : "Off"}</small>
        </button>
        <button
          type="button"
          className={styles.voiceTuneButton}
          data-active={voiceSettingsOpen}
          aria-expanded={voiceSettingsOpen}
          aria-controls="lifeos-voice-sound"
          onClick={() => setVoiceSettingsOpen((current) => !current)}
        >
          <Sparkles aria-hidden="true" size={13} /> Sound
        </button>
        {handsFree && !speaking && !voicePreparing && !voiceActive && !busy && proposal && <span className={styles.voiceModeHint}>Paused for review</span>}
      </div>

      {voiceSettingsOpen && (
        <div className={styles.voiceStudio} id="lifeos-voice-sound">
          <div className={styles.voiceStudioHeader}>
            <div>
              <strong>Neural voice</strong>
              <span>{currentVoiceLabel} · {paceLabel}</span>
            </div>
            <button type="button" onClick={previewVoice} disabled={speaking || voicePreparing}>{voicePreparing ? "Preparing…" : "Preview"}</button>
          </div>
          <label className={styles.voiceSelectRow}>
            <span>Voice</span>
            <select
              aria-label="LifeOS neural voice"
              value={selectedNeuralVoice}
              onChange={(event) => {
                const next = event.currentTarget.value;
                if (isNeuralVoiceId(next)) saveNeuralVoice(next);
              }}
            >
              {LIFEOS_NEURAL_VOICES.map((voice, index) => (
                <option key={voice.id} value={voice.id}>
                  {voice.label} · {voice.description}{index === 0 ? " · recommended" : ""}
                </option>
              ))}
            </select>
          </label>
          <div className={styles.paceRow}>
            <span>Pace</span>
            <div className={styles.paceOptions} role="group" aria-label="LifeOS voice pace">
              {SPEECH_RATE_OPTIONS.map((option) => (
                <button
                  type="button"
                  key={option.label}
                  data-active={Math.abs(speechRate - option.rate) < 0.001}
                  aria-pressed={Math.abs(speechRate - option.rate) < 0.001}
                  onClick={() => saveSpeechRate(option.rate)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <div className={styles.neuralStatus} data-status={neuralVoiceStatus}>
            <span aria-hidden="true" />
            <p>{neuralStatusCopy}</p>
          </div>
        </div>
      )}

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

      {(speaking || voicePreparing) && (
        <div className={styles.speakingPanel} role="status" aria-live="polite">
          <div className={styles.speakingPulse} aria-hidden="true"><span /><span /><span /><span /></div>
          <div>
            <strong>{voicePreparing ? "Preparing neural voice" : "Speaking"}</strong>
            <small>{voicePreparing && neuralVoiceProgress !== null ? `${neuralVoiceProgress}%` : handsFree ? "Listening again when finished" : `${currentVoiceLabel} · neural`}</small>
          </div>
          <button type="button" onClick={() => stopSpeaking(handsFree)}>{voicePreparing ? "Cancel" : "Stop"}</button>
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
            placeholder={pending ? "Reply with the missing detail…" : "Tell LifeOS what changed…"}
            rows={2}
          />
          <div className={styles.inputActions}>
            <button
              className={styles.voiceButton}
              data-active={voiceActive}
              type="button"
              onClick={toggleVoice}
              disabled={busy || speaking || voicePreparing}
              aria-pressed={voiceActive}
              aria-label={voiceActive ? "Finish voice request" : "Speak to LifeOS"}
              title={voiceActive ? "Finish voice request" : "Speak to LifeOS"}
            >
              <Mic aria-hidden="true" size={18} />
            </button>
            <button className={styles.send} type="submit" disabled={busy || speaking || voicePreparing || voiceActive || !text.trim()} aria-label="Send to LifeOS">
              <ArrowUp aria-hidden="true" size={19} />
            </button>
          </div>
        </div>
        {voiceActive && (
          <div className={styles.voicePanel} data-state={voiceState}>
            <div className={styles.voiceStatus} role="status" aria-live="polite">
              <span className={styles.voiceDot} aria-hidden="true" />
              <div>
                <strong>{voiceState === "finishing" ? "Finishing…" : handsFree ? "Listening hands-free" : "Listening"}</strong>
                <small>{voiceState === "finishing" ? "Sending now" : "Pause when you’re done"}</small>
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
