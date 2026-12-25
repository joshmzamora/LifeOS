/**
 * Renders Tide's sounds (src/lib/suite/tide-sounds.ts) to WAV files and measures them, for whoever changes one and
 * wants numbers besides ears. Usage, from apps/web: node scripts/render-tide-sounds.mjs <folder>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { webkit } from "@playwright/test";

const folder = process.argv[2];
if (!folder) throw new Error("Where to? node scripts/render-tide-sounds.mjs <folder>");
mkdirSync(folder, { recursive: true });
const bundle = await build({ entryPoints: ["src/lib/suite/tide-sounds.ts"], bundle: true, write: false, format: "iife", globalName: "tide" });
const browser = await webkit.launch();
const page = await browser.newPage();
await page.addScriptTag({ content: bundle.outputFiles[0].text });
const RATE = 48_000;
const report = [];
for (const [name, seconds] of Object.entries({ sea: 30, clicks: 2.5, whistle: 2.8, splash: 2.8, plip: 1.6, bubbles: 2.6, together: 4 })) {
  const channels = await page.evaluate(async ([sound, length, rate]) => {
    const context = new OfflineAudioContext(2, length * rate, rate);
    const { play, sea } = window.tide.createTideSounds(context);
    if (sound !== "sea" && sound !== "together") sea.disconnect();
    if (sound === "together") for (const each of ["clicks", "whistle", "splash", "plip", "bubbles", "splash"]) play(each, .3);
    else if (sound !== "sea") play(sound, .2);
    const buffer = await context.startRendering();
    // As text: a browser hands long lists over slowly.
    return [0, 1].map((side) => { let text = ""; for (const byte of new Uint8Array(new Int16Array([...buffer.getChannelData(side)].map((value) => Math.max(-1, Math.min(1, value)) * 32767)).buffer)) text += String.fromCharCode(byte); return btoa(text); });
  }, [name, seconds, RATE]);
  const sides = channels.map((text) => { const bytes = Buffer.from(text, "base64"); return new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2); });
  report.push({ sound: name, ...measure(sides) });
  writeFileSync(join(folder, `${name}.wav`), wav(sides));
}
await browser.close();
console.table(report);

function measure([left, right]) {
  let peak = 0, jump = 0, loudest = 0, total = 0;
  const window = RATE / 10;
  for (let from = 0; from < left.length; from += window) {
    let sum = 0;
    for (let i = from; i < Math.min(left.length, from + window); i++) {
      for (const side of [left, right]) { const value = side[i] / 32767; peak = Math.max(peak, Math.abs(value)); sum += value ** 2 / 2; if (i) jump = Math.max(jump, Math.abs(value - side[i - 1] / 32767)); }
    }
    loudest = Math.max(loudest, sum / window);
    total += sum;
  }
  const db = (power) => (10 * Math.log10(power || 1e-12)).toFixed(1);
  // How much of the sound lies in each band, from a plain spectrum of one second around the middle of its energy.
  const size = 16384, start = Math.max(0, Math.min(left.length - size, loudestAt(left) - size / 4)), real = new Float64Array(size), imaginary = new Float64Array(size);
  for (let i = 0; i < size; i++) real[i] = left[start + i] / 32767 * (.5 - .5 * Math.cos(2 * Math.PI * i / size));
  transform(real, imaginary);
  const share = (low, high) => { let part = 0, all = 0; for (let i = 1; i < size / 2; i++) { const power = real[i] ** 2 + imaginary[i] ** 2, hertz = i * RATE / size; all += power; if (hertz >= low && hertz < high) part += power; } return `${Math.round(part / all * 100)}%`; };
  return { peak: db(peak ** 2), "loudest 0.1 s": db(loudest), average: db(total / left.length), "biggest step": jump.toFixed(3), "<200 Hz": share(0, 200), "200-800": share(200, 800), "800-3k": share(800, 3000), ">3k": share(3000, 24000) };
}
function loudestAt(side) {
  let best = 0, at = 0;
  for (let from = 0; from + 2400 < side.length; from += 2400) { let sum = 0; for (let i = 0; i < 2400; i++) sum += side[from + i] ** 2; if (sum > best) { best = sum; at = from; } }
  return at;
}
function transform(real, imaginary) {
  const size = real.length;
  for (let i = 1, j = 0; i < size; i++) { let bit = size >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) [real[i], real[j]] = [real[j], real[i]]; }
  for (let span = 2; span <= size; span *= 2) for (let from = 0; from < size; from += span) for (let k = 0; k < span / 2; k++) {
    const angle = -2 * Math.PI * k / span, c = Math.cos(angle), s = Math.sin(angle), a = from + k, b = a + span / 2;
    const x = real[b] * c - imaginary[b] * s, y = real[b] * s + imaginary[b] * c;
    real[b] = real[a] - x; imaginary[b] = imaginary[a] - y; real[a] += x; imaginary[a] += y;
  }
}
function wav([left, right]) {
  const bytes = Buffer.alloc(44 + left.length * 4);
  bytes.write("RIFF", 0); bytes.writeUInt32LE(36 + left.length * 4, 4); bytes.write("WAVEfmt ", 8); bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(2, 22);
  bytes.writeUInt32LE(RATE, 24); bytes.writeUInt32LE(RATE * 4, 28); bytes.writeUInt16LE(4, 32); bytes.writeUInt16LE(16, 34); bytes.write("data", 36); bytes.writeUInt32LE(left.length * 4, 40);
  left.forEach((value, i) => { bytes.writeInt16LE(value, 44 + i * 4); bytes.writeInt16LE(right[i], 46 + i * 4); });
  return bytes;
}
