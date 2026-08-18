export const LIFEOS_NEURAL_VOICES = [
  { id: "af_heart", label: "Heart", description: "Natural and balanced" },
  { id: "af_bella", label: "Bella", description: "Warm and expressive" },
  { id: "af_nicole", label: "Nicole", description: "Calm and clear" },
  { id: "am_michael", label: "Michael", description: "Warm lower voice" },
  { id: "am_fenrir", label: "Fenrir", description: "Deeper and energetic" },
] as const;

export type LifeOSNeuralVoiceId = (typeof LIFEOS_NEURAL_VOICES)[number]["id"];

export interface NeuralVoiceProgress {
  progress: number | null;
  label: string;
}

export interface NeuralVoiceSpeakOptions {
  voice: LifeOSNeuralVoiceId;
  speed: number;
  onProgress?(progress: NeuralVoiceProgress): void;
  onStart?(): void;
}

interface WorkerReply {
  type: "ready" | "progress" | "audio" | "error";
  requestId?: number;
  progress?: number;
  label?: string;
  buffer?: ArrayBuffer;
  message?: string;
}

interface PendingRequest {
  resolve(value?: ArrayBuffer): void;
  reject(error: Error): void;
}

type WebkitAudioWindow = typeof window & {
  webkitAudioContext?: typeof AudioContext;
};

type IdleWindow = typeof window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number;
};

const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
const KOKORO_MODULE = "https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm";
const REMOTE_NEURAL_ENDPOINT = "/api/neural-voice";
const AUTO_PREPARE_FALLBACK_MS = 350;
const AUTO_PREPARE_IDLE_TIMEOUT_MS = 900;
const APPLE_MOBILE_PREPARE_MS = 80;
const MODEL_LOAD_TIMEOUT_MS = 45_000;
const AUDIO_GENERATION_TIMEOUT_MS = 30_000;
const REMOTE_WARM_TIMEOUT_MS = 4_000;
const REMOTE_GENERATION_TIMEOUT_MS = 18_000;

const WORKER_SOURCE = `
import { KokoroTTS } from ${JSON.stringify(KOKORO_MODULE)};

const MODEL_ID = ${JSON.stringify(MODEL_ID)};
let tts = null;
let loading = null;

function percentFromProgress(event) {
  if (typeof event?.progress === "number" && Number.isFinite(event.progress)) {
    return Math.max(0, Math.min(100, event.progress));
  }
  if (typeof event?.loaded === "number" && typeof event?.total === "number" && event.total > 0) {
    return Math.max(0, Math.min(100, (event.loaded / event.total) * 100));
  }
  return null;
}

async function ensureModel(requestId) {
  if (tts) return tts;
  if (!loading) {
    loading = KokoroTTS.from_pretrained(MODEL_ID, {
      dtype: "q8",
      device: "wasm",
      progress_callback: (event) => {
        const progress = percentFromProgress(event);
        const label = event?.file || event?.status || "Preparing neural voice";
        self.postMessage({ type: "progress", requestId, progress, label });
      },
    }).then((model) => {
      tts = model;
      return model;
    }).catch((error) => {
      loading = null;
      throw error;
    });
  }
  return loading;
}

self.onmessage = async (event) => {
  const message = event.data;
  const requestId = message.requestId;
  try {
    if (message.type === "load") {
      await ensureModel(requestId);
      self.postMessage({ type: "ready", requestId });
      return;
    }
    if (message.type === "generate") {
      const model = await ensureModel(requestId);
      const audio = await model.generate(message.text, {
        voice: message.voice,
        speed: message.speed,
      });
      const blob = audio.toBlob();
      const buffer = await blob.arrayBuffer();
      self.postMessage({ type: "audio", requestId, buffer }, [buffer]);
    }
  } catch (error) {
    self.postMessage({
      type: "error",
      requestId,
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
`;

let sharedWorker: Worker | null = null;
let sharedReady = false;
let sharedRequestId = 0;
let sharedLoadPromise: Promise<void> | null = null;
let sharedLoadRequestId: number | null = null;
let autoPrepareScheduled = false;
const sharedPending = new Map<number, PendingRequest>();
const sharedProgressListeners = new Map<number, (progress: NeuralVoiceProgress) => void>();
const sharedLoadProgressListeners = new Set<(progress: NeuralVoiceProgress) => void>();

export function isAppleMobileDeviceForNeuralVoice(
  userAgent: string,
  platform: string,
  maxTouchPoints: number,
): boolean {
  return /iPad|iPhone|iPod/i.test(userAgent)
    || (platform === "MacIntel" && maxTouchPoints > 1);
}

function appleMobileNow(): boolean {
  return typeof navigator !== "undefined" && isAppleMobileDeviceForNeuralVoice(
    navigator.userAgent,
    navigator.platform,
    navigator.maxTouchPoints,
  );
}

export function neuralVoiceSupported(): boolean {
  if (typeof window === "undefined") return false;
  const browserWindow = window as WebkitAudioWindow;
  const audioSupported = Boolean(window.AudioContext ?? browserWindow.webkitAudioContext);
  if (!audioSupported) return false;
  if (appleMobileNow()) return typeof fetch === "function";
  return typeof Worker !== "undefined" && typeof Blob !== "undefined";
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timeout);
  }
}

async function warmRemoteNeuralVoice(): Promise<void> {
  const response = await fetchWithTimeout(
    REMOTE_NEURAL_ENDPOINT,
    { method: "HEAD", cache: "no-store" },
    REMOTE_WARM_TIMEOUT_MS,
  );
  if (!response.ok) throw new Error("LifeOS neural voice service is not ready.");
}

async function generateRemoteNeuralAudio(
  text: string,
  voice: LifeOSNeuralVoiceId,
): Promise<ArrayBuffer> {
  const response = await fetchWithTimeout(
    REMOTE_NEURAL_ENDPOINT,
    {
      method: "POST",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, voice }),
    },
    REMOTE_GENERATION_TIMEOUT_MS,
  );
  if (!response.ok) {
    let message = `Neural voice failed with status ${response.status}.`;
    try {
      const payload = await response.json() as { error?: unknown };
      if (typeof payload.error === "string" && payload.error.trim()) message = payload.error;
    } catch {
      // Keep the status-based error when the response was not JSON.
    }
    throw new Error(message);
  }
  const buffer = await response.arrayBuffer();
  if (!buffer.byteLength) throw new Error("Neural voice returned no audio.");
  return buffer;
}

function resetSharedWorker(error: Error): void {
  for (const pending of sharedPending.values()) pending.reject(error);
  sharedPending.clear();
  sharedProgressListeners.clear();
  sharedLoadProgressListeners.clear();
  sharedWorker?.terminate();
  sharedWorker = null;
  sharedReady = false;
  sharedLoadPromise = null;
  sharedLoadRequestId = null;
}

function handleSharedWorkerReply(message: WorkerReply): void {
  const requestId = message.requestId;
  if (message.type === "progress" && requestId !== undefined) {
    const progress = {
      progress: typeof message.progress === "number" ? Math.round(message.progress) : null,
      label: message.label || "Preparing neural voice",
    } satisfies NeuralVoiceProgress;
    sharedProgressListeners.get(requestId)?.(progress);
    if (requestId === sharedLoadRequestId) {
      for (const listener of sharedLoadProgressListeners) listener(progress);
    }
    return;
  }
  if (requestId === undefined) return;
  const pending = sharedPending.get(requestId);
  if (!pending) return;

  if (message.type === "error") {
    sharedPending.delete(requestId);
    sharedProgressListeners.delete(requestId);
    pending.reject(new Error(message.message || "Neural voice failed."));
    return;
  }
  if (message.type === "ready") {
    sharedReady = true;
    sharedPending.delete(requestId);
    sharedProgressListeners.delete(requestId);
    pending.resolve();
    return;
  }
  if (message.type === "audio" && message.buffer) {
    sharedReady = true;
    sharedPending.delete(requestId);
    sharedProgressListeners.delete(requestId);
    pending.resolve(message.buffer);
  }
}

function getSharedWorker(): Worker {
  if (sharedWorker) return sharedWorker;
  if (!neuralVoiceSupported() || appleMobileNow()) {
    throw new Error("Local neural voice playback is not supported in this browser.");
  }
  const workerUrl = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: "text/javascript" }));
  try {
    sharedWorker = new Worker(workerUrl, { type: "module", name: "lifeos-neural-voice" });
  } finally {
    URL.revokeObjectURL(workerUrl);
  }
  sharedWorker.onmessage = (event: MessageEvent<WorkerReply>) => handleSharedWorkerReply(event.data);
  sharedWorker.onerror = (event) => {
    resetSharedWorker(new Error(event.message || "Neural voice worker failed to start."));
  };
  return sharedWorker;
}

function loadSharedModel(onProgress?: (progress: NeuralVoiceProgress) => void): Promise<void> {
  if (sharedReady) return Promise.resolve();
  if (onProgress) sharedLoadProgressListeners.add(onProgress);
  if (sharedLoadPromise) return sharedLoadPromise;

  const requestId = ++sharedRequestId;
  sharedLoadRequestId = requestId;
  const load = new Promise<void>((resolve, reject) => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      const error = new Error("Neural voice model took too long to prepare.");
      resetSharedWorker(error);
      reject(error);
    }, MODEL_LOAD_TIMEOUT_MS);
    sharedPending.set(requestId, {
      resolve: () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        resolve();
      },
      reject: (error) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        reject(error);
      },
    });
    getSharedWorker().postMessage({ type: "load", requestId });
  });
  sharedLoadPromise = load.finally(() => {
    if (sharedLoadRequestId === requestId) {
      sharedLoadRequestId = null;
      sharedLoadPromise = null;
      sharedLoadProgressListeners.clear();
    }
  });
  return sharedLoadPromise;
}

function generateSharedAudio(
  text: string,
  voice: LifeOSNeuralVoiceId,
  speed: number,
  onProgress?: (progress: NeuralVoiceProgress) => void,
): Promise<ArrayBuffer> {
  const requestId = ++sharedRequestId;
  return new Promise<ArrayBuffer>((resolve, reject) => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      const error = new Error("Neural voice generation took too long.");
      resetSharedWorker(error);
      reject(error);
    }, AUDIO_GENERATION_TIMEOUT_MS);
    sharedPending.set(requestId, {
      resolve: (value) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        if (value) resolve(value);
        else reject(new Error("Neural voice returned no audio."));
      },
      reject: (error) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        reject(error);
      },
    });
    if (onProgress) sharedProgressListeners.set(requestId, onProgress);
    getSharedWorker().postMessage({
      type: "generate",
      requestId,
      text,
      voice,
      speed,
    });
  });
}

async function loadSharedModelWithRetry(onProgress?: (progress: NeuralVoiceProgress) => void): Promise<void> {
  try {
    await loadSharedModel(onProgress);
  } catch (firstError) {
    resetSharedWorker(firstError instanceof Error ? firstError : new Error("Neural voice failed to prepare."));
    await loadSharedModel(onProgress);
  }
}

async function generateSharedAudioWithRetry(
  text: string,
  voice: LifeOSNeuralVoiceId,
  speed: number,
  onProgress?: (progress: NeuralVoiceProgress) => void,
): Promise<ArrayBuffer> {
  try {
    await loadSharedModelWithRetry(onProgress);
    return await generateSharedAudio(text, voice, speed, onProgress);
  } catch (firstError) {
    resetSharedWorker(firstError instanceof Error ? firstError : new Error("Neural voice failed to generate audio."));
    await loadSharedModelWithRetry(onProgress);
    return generateSharedAudio(text, voice, speed, onProgress);
  }
}

export function autoPrepareNeuralVoice(): void {
  if (autoPrepareScheduled || !neuralVoiceSupported()) return;
  autoPrepareScheduled = true;

  if (appleMobileNow()) {
    window.setTimeout(() => {
      void warmRemoteNeuralVoice().catch(() => {
        autoPrepareScheduled = false;
      });
    }, APPLE_MOBILE_PREPARE_MS);
    return;
  }

  const prepare = () => {
    void loadSharedModelWithRetry().catch(() => {
      // Keep neural-only playback retryable after a failed background warm-up.
      autoPrepareScheduled = false;
    });
  };
  const browserWindow = window as IdleWindow;
  if (browserWindow.requestIdleCallback) {
    browserWindow.requestIdleCallback(prepare, { timeout: AUTO_PREPARE_IDLE_TIMEOUT_MS });
  } else {
    window.setTimeout(prepare, AUTO_PREPARE_FALLBACK_MS);
  }
}

export class LifeOSNeuralVoice {
  private audioContext: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private activeGeneration = 0;

  async unlock(): Promise<void> {
    if (!neuralVoiceSupported()) throw new Error("Neural voice playback is not supported in this browser.");
    if (!this.audioContext) {
      const browserWindow = window as WebkitAudioWindow;
      const AudioContextConstructor = window.AudioContext ?? browserWindow.webkitAudioContext;
      if (!AudioContextConstructor) throw new Error("Audio playback is not available in this browser.");
      this.audioContext = new AudioContextConstructor();
    }
    if (this.audioContext.state === "suspended") await this.audioContext.resume();
  }

  async load(onProgress?: (progress: NeuralVoiceProgress) => void): Promise<void> {
    if (appleMobileNow()) {
      onProgress?.({ progress: null, label: "Connecting neural voice" });
      await warmRemoteNeuralVoice();
      onProgress?.({ progress: 100, label: "Neural voice ready" });
      return;
    }
    await loadSharedModelWithRetry(onProgress);
  }

  async speak(text: string, options: NeuralVoiceSpeakOptions): Promise<void> {
    const clean = text.trim();
    if (!clean) return;
    await this.unlock();
    const generation = ++this.activeGeneration;
    this.stopSource();

    const remote = appleMobileNow();
    let audioBytes: ArrayBuffer;
    if (remote) {
      options.onProgress?.({ progress: null, label: "Generating neural voice" });
      audioBytes = await generateRemoteNeuralAudio(clean, options.voice);
    } else {
      audioBytes = await generateSharedAudioWithRetry(clean, options.voice, options.speed, options.onProgress);
    }

    if (generation !== this.activeGeneration) return;
    await this.unlock();
    if (!this.audioContext) throw new Error("Audio playback is not available in this browser.");
    const decoded = await this.audioContext.decodeAudioData(audioBytes.slice(0));
    if (generation !== this.activeGeneration) return;

    await new Promise<void>((resolve) => {
      if (!this.audioContext) return resolve();
      const source = this.audioContext.createBufferSource();
      this.source = source;
      source.buffer = decoded;
      if (remote) source.playbackRate.value = options.speed;
      source.connect(this.audioContext.destination);
      source.onended = () => {
        if (this.source === source) this.source = null;
        resolve();
      };
      options.onStart?.();
      source.start();
    });
  }

  stop(): void {
    this.activeGeneration += 1;
    this.stopSource();
  }

  dispose(): void {
    this.stop();
    void this.audioContext?.close();
    this.audioContext = null;
  }

  private stopSource(): void {
    if (!this.source) return;
    try {
      this.source.stop();
    } catch {
      // The source may already have naturally ended.
    }
    this.source.disconnect();
    this.source = null;
  }
}

if (typeof window !== "undefined") autoPrepareNeuralVoice();
