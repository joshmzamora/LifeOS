/**
 * Tide's sounds, drawn in code: nothing to download, and never quite the same twice. This file only builds
 * them on whatever audio context it gets, so `node scripts/render-tide-sounds.mjs` can render them to files and
 * measure them. When they may play is tide-voice.ts's business.
 */
export type TideSound = "clicks" | "whistle" | "splash" | "plip" | "bubbles";

export interface TideSounds {
  /** Everything goes through this, for fading in and out. */
  volume: GainNode;
  play(sound: TideSound, at?: number): void;
  /** The sea starts with the sounds and never ends by itself. */
  sea: GainNode;
}

const between = (low: number, high: number) => low + Math.random() * (high - low);
/** Exponential ramps can't reach zero. */
const SILENT = .0001;

/** Eight seconds of sea for one ear. The end melts into the start, so the loop has no seam. */
function seaSamples(rate: number): Float32Array<ArrayBuffer> {
  const length = rate * 8, seam = rate, raw = new Float32Array(length + seam);
  let slow = 0, middle = 0, fast = 0;
  for (let i = 0; i < raw.length; i++) {
    const white = Math.random() * 2 - 1;
    // Three speeds of noise together fall off like water far away.
    slow = .9965 * slow + .055 * white;
    middle = .965 * middle + .09 * white;
    fast = .57 * fast + .06 * white;
    raw[i] = slow + middle + fast;
  }
  const samples = raw.slice(0, length);
  for (let i = 0; i < seam; i++) {
    const turn = i / seam * Math.PI / 2;
    samples[i] = raw[i] * Math.sin(turn) + raw[length + i] * Math.cos(turn);
  }
  return samples;
}

/** A soft, dark echo, as if the water had walls far away. */
function echoSamples(rate: number, seconds: number): Float32Array<ArrayBuffer> {
  const samples = new Float32Array(Math.round(rate * seconds));
  let low = 0, energy = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / samples.length;
    low += (Math.random() * 2 - 1 - low) * (.45 - .35 * t);
    samples[i] = low * Math.min(1, i / (rate * .012)) * (1 - t) ** 3.2;
    energy += samples[i] ** 2;
  }
  return samples.map((sample) => sample / Math.sqrt(energy));
}

const kept = new Map<string, AudioBuffer>();
/** Made once and kept, so starting again after a while away takes no time. */
function stereo(name: string, sampleRate: number, channel: () => Float32Array<ArrayBuffer>): AudioBuffer {
  const key = `${name} ${sampleRate}`;
  let buffer = kept.get(key);
  if (!buffer) {
    const [left, right] = [channel(), channel()];
    buffer = new AudioBuffer({ numberOfChannels: 2, length: left.length, sampleRate });
    buffer.copyToChannel(left, 0);
    buffer.copyToChannel(right, 1);
    kept.set(key, buffer);
  }
  return buffer;
}

export function createTideSounds(context: BaseAudioContext): TideSounds {
  const volume = context.createGain();
  // Only catches several sounds landing together. One alone stays below it.
  const ceiling = new DynamicsCompressorNode(context, { threshold: -10, knee: 6, ratio: 12, attack: .003, release: .2 });
  volume.connect(ceiling).connect(context.destination);

  const voice = context.createGain();
  const echo = new ConvolverNode(context, { buffer: stereo("echo", context.sampleRate, () => echoSamples(context.sampleRate, 1.6)), disableNormalization: true });
  const wet = new GainNode(context, { gain: .34 });
  voice.connect(volume);
  voice.connect(echo).connect(wet).connect(volume);

  // The sea: no rumble a phone can't play, no hiss, and two slow swells that never line up.
  const noise = stereo("sea", context.sampleRate, () => seaSamples(context.sampleRate));
  const water = new AudioBufferSourceNode(context, { buffer: noise, loop: true });
  const sea = new GainNode(context, { gain: .042 });
  const shape = new BiquadFilterNode(context, { type: "lowpass", frequency: 720, Q: .3 });
  water.connect(new BiquadFilterNode(context, { type: "highpass", frequency: 170, Q: .5 })).connect(shape).connect(sea).connect(volume);
  for (const [frequency, louder, brighter] of [[.071, .013, 170], [.113, .008, 90]]) {
    const swell = new OscillatorNode(context, { frequency });
    swell.connect(new GainNode(context, { gain: louder })).connect(sea.gain);
    swell.connect(new GainNode(context, { gain: brighter })).connect(shape.frequency);
    swell.start();
  }
  water.start();

  /** One note: a wave with a soft start and a long end, a little to one side. */
  function note(at: number, { from, to, length, loud, attack = .004, side = 0, type = "sine" }: { from: number; to: number; length: number; loud: number; attack?: number; side?: number; type?: OscillatorType }) {
    const tone = new OscillatorNode(context, { type, frequency: from });
    const level = new GainNode(context, { gain: SILENT });
    tone.frequency.setValueAtTime(from, at);
    tone.frequency.exponentialRampToValueAtTime(to, at + length);
    level.gain.setValueAtTime(SILENT, at);
    level.gain.exponentialRampToValueAtTime(loud, at + attack);
    level.gain.exponentialRampToValueAtTime(SILENT, at + length);
    tone.connect(level).connect(new StereoPannerNode(context, { pan: side })).connect(voice);
    tone.start(at);
    tone.stop(at + length + .02);
  }
  /** Air under water rings like a tiny bell that slides up. */
  const drop = (at: number, loud: number, pitch = between(420, 1150)) =>
    note(at, { from: pitch, to: pitch * between(1.25, 1.7), length: between(.05, .11), loud, side: between(-.5, .5) });

  function wash(at: number, { length, loud, from, to }: { length: number; loud: number; from: number; to: number }) {
    const burst = new AudioBufferSourceNode(context, { buffer: noise });
    const band = new BiquadFilterNode(context, { type: "bandpass", frequency: from, Q: .55 });
    const level = new GainNode(context, { gain: SILENT });
    band.frequency.setValueAtTime(from, at);
    band.frequency.exponentialRampToValueAtTime(to, at + length);
    level.gain.setValueAtTime(SILENT, at);
    level.gain.exponentialRampToValueAtTime(loud, at + .018);
    level.gain.exponentialRampToValueAtTime(loud * .3, at + length * .35);
    level.gain.exponentialRampToValueAtTime(SILENT, at + length);
    burst.connect(band).connect(level).connect(voice);
    burst.start(at, between(0, 6), length + .02);
  }

  const sounds: Record<TideSound, (at: number) => void> = {
    // A hello: a purr of soft clicks that hurries, then lets go.
    clicks(at) {
      const count = Math.round(between(7, 11)), pitch = between(1350, 1750), side = between(-.25, .25);
      for (let i = 0, when = at; i < count; i++) {
        const along = i / (count - 1), swell = Math.sin(Math.PI * (.18 + .72 * along));
        note(when, { from: pitch * (1 + .22 * along), to: pitch * .55, length: .026, loud: .2 * swell, attack: .0015, side });
        note(when, { from: 520, to: 260, length: .032, loud: .1 * swell, attack: .002, side });
        when += (.092 - .052 * Math.sin(Math.PI * along)) * between(.92, 1.08);
      }
    },
    // One breath that rises, wavers and settles.
    whistle(at) {
      const pitch = between(760, 940), length = between(.72, .95), side = between(-.2, .2);
      const level = new GainNode(context, { gain: SILENT });
      const waver = new OscillatorNode(context, { frequency: 5.4 });
      const depth = new GainNode(context, { gain: 0 });
      const curve = Math.random() < .5 ? [1, 1.32, 1.62, 1.38, 1.22] : [1.18, 1, 1.24, 1.56, 1.5];
      depth.gain.setValueAtTime(0, at);
      depth.gain.linearRampToValueAtTime(13, at + length * .7);
      waver.connect(depth);
      level.gain.setValueAtTime(SILENT, at);
      level.gain.exponentialRampToValueAtTime(.11, at + .13);
      level.gain.linearRampToValueAtTime(.08, at + length * .45);
      level.gain.exponentialRampToValueAtTime(SILENT, at + length);
      for (const [times, loud] of [[1, 1], [2, .1], [3, .025]]) {
        const tone = new OscillatorNode(context, { frequency: pitch * times });
        tone.frequency.setValueCurveAtTime(smooth(curve.map((step) => step * pitch * times)), at, length);
        depth.connect(tone.frequency);
        tone.connect(new GainNode(context, { gain: loud })).connect(level);
        tone.start(at);
        tone.stop(at + length + .02);
      }
      level.connect(new StereoPannerNode(context, { pan: side })).connect(voice);
      waver.start(at);
      waver.stop(at + length + .02);
    },
    splash(at) {
      note(at, { from: 210, to: 95, length: .2, loud: .16, attack: .006 });
      wash(at, { length: .75, loud: .4, from: 1500, to: 480 });
      for (let i = 0; i < 7; i++) drop(at + .1 + i * between(.045, .085), .075 * (1 - i / 9));
    },
    plip(at) {
      note(at, { from: 470, to: 760, length: .1, loud: .17 });
      drop(at + .07, .06);
    },
    bubbles(at) {
      for (let i = 0, when = at; i < 14; i++) { drop(when, between(.035, .085), between(380, 760) * (1 + i * .05)); when += between(.03, .11); }
    },
  };
  return { volume, sea, play: (sound, at = context.currentTime) => sounds[sound](at) };
}

/** Steps joined into one curve without corners. */
function smooth(steps: number[], points = 128): Float32Array<ArrayBuffer> {
  return Float32Array.from({ length: points }, (_, index) => {
    const place = index / (points - 1) * (steps.length - 1), step = Math.min(steps.length - 2, Math.floor(place)), t = place - step;
    const [a, b, c, d] = [steps[Math.max(0, step - 1)], steps[step], steps[step + 1], steps[Math.min(steps.length - 1, step + 2)]];
    return b + .5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  });
}
