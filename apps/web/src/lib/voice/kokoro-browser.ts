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

const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
const KOKORO_MODULE = "https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm";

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

export function neuralVoiceSupported(): boolean {
  if (typeof window === "undefined") return false;
  const browserWindow = window as WebkitAudioWindow;
  return typeof Worker !== "undefined" && typeof Blob !== "undefined" && Boolean(window.AudioContext ?? browserWindow.webkitAudioContext);
}

export class LifeOSNeuralVoice {
  private worker: Worker | null = null;
  private audioContext: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private requestId = 0;
  private activeGeneration = 0;
  private pending = new Map<number, PendingRequest>();
  private progressListeners = new Map<number, (progress: NeuralVoiceProgress) => void>();
  private ready = false;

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
    if (this.ready) return;
    const requestId = ++this.requestId;
    await new Promise<void>((resolve, reject) => {
      this.pending.set(requestId, { resolve: () => resolve(), reject });
      if (onProgress) this.progressListeners.set(requestId, onProgress);
      this.getWorker().postMessage({ type: "load", requestId });
    });
  }

  async speak(text: string, options: NeuralVoiceSpeakOptions): Promise<void> {
    const clean = text.trim();
    if (!clean) return;
    await this.unlock();
    const generation = ++this.activeGeneration;
    this.stopSource();

    const requestId = ++this.requestId;
    const wav = await new Promise<ArrayBuffer>((resolve, reject) => {
      this.pending.set(requestId, { resolve: (value) => value ? resolve(value) : reject(new Error("Neural voice returned no audio.")), reject });
      if (options.onProgress) this.progressListeners.set(requestId, options.onProgress);
      this.getWorker().postMessage({
        type: "generate",
        requestId,
        text: clean,
        voice: options.voice,
        speed: options.speed,
      });
    });

    if (generation !== this.activeGeneration) return;
    await this.unlock();
    if (!this.audioContext) throw new Error("Audio playback is not available in this browser.");
    const decoded = await this.audioContext.decodeAudioData(wav.slice(0));
    if (generation !== this.activeGeneration) return;

    await new Promise<void>((resolve) => {
      if (!this.audioContext) return resolve();
      const source = this.audioContext.createBufferSource();
      this.source = source;
      source.buffer = decoded;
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
    this.worker?.terminate();
    this.worker = null;
    for (const pending of this.pending.values()) pending.reject(new Error("Neural voice stopped."));
    this.pending.clear();
    this.progressListeners.clear();
    void this.audioContext?.close();
    this.audioContext = null;
    this.ready = false;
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

  private getWorker(): Worker {
    if (this.worker) return this.worker;
    if (!neuralVoiceSupported()) throw new Error("Neural voice playback is not supported in this browser.");
    const workerUrl = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: "text/javascript" }));
    try {
      this.worker = new Worker(workerUrl, { type: "module", name: "lifeos-neural-voice" });
    } finally {
      URL.revokeObjectURL(workerUrl);
    }
    this.worker.onmessage = (event: MessageEvent<WorkerReply>) => this.handleWorkerReply(event.data);
    this.worker.onerror = (event) => {
      const error = new Error(event.message || "Neural voice worker failed to start.");
      for (const pending of this.pending.values()) pending.reject(error);
      this.pending.clear();
      this.progressListeners.clear();
      this.worker?.terminate();
      this.worker = null;
      this.ready = false;
    };
    return this.worker;
  }

  private handleWorkerReply(message: WorkerReply): void {
    const requestId = message.requestId;
    if (message.type === "progress" && requestId !== undefined) {
      this.progressListeners.get(requestId)?.({
        progress: typeof message.progress === "number" ? Math.round(message.progress) : null,
        label: message.label || "Preparing neural voice",
      });
      return;
    }
    if (requestId === undefined) return;
    const pending = this.pending.get(requestId);
    if (!pending) return;

    if (message.type === "error") {
      this.pending.delete(requestId);
      this.progressListeners.delete(requestId);
      pending.reject(new Error(message.message || "Neural voice failed."));
      return;
    }
    if (message.type === "ready") {
      this.ready = true;
      this.pending.delete(requestId);
      this.progressListeners.delete(requestId);
      pending.resolve();
      return;
    }
    if (message.type === "audio" && message.buffer) {
      this.ready = true;
      this.pending.delete(requestId);
      this.progressListeners.delete(requestId);
      pending.resolve(message.buffer);
    }
  }
}
