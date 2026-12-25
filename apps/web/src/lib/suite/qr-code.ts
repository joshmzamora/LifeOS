/**
 * Makes a QR code on the device, for web addresses up to 152 bytes (versions 1 to 8, ISO/IEC 18004).
 * It uses the smallest code that fits with medium error correction, which survives a smudge or a
 * scratch on a printed sticker, and better correction when that needs no more room.
 */

/** Per level, then version 1 to 8: correction bytes in a block, and blocks. */
const ECC_BYTES = { M: [10, 16, 26, 18, 24, 16, 18, 22], Q: [13, 22, 18, 26, 18, 24, 18, 22], H: [17, 28, 22, 16, 22, 28, 26, 26] };
const BLOCKS = { M: [1, 1, 1, 2, 2, 4, 4, 4], Q: [1, 1, 2, 2, 4, 4, 6, 6], H: [1, 1, 2, 4, 4, 4, 5, 6] };
const LEVEL_BITS = { M: 0, Q: 3, H: 2 };
/** Data and correction bytes together. */
const TOTAL_BYTES = [26, 44, 70, 100, 134, 172, 196, 242];
type Level = keyof typeof ECC_BYTES;

const MASKS: Array<(x: number, y: number) => boolean> = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Multiplication in the field the correction bytes are made in. */
function times(left: number, right: number): number {
  let product = 0;
  for (let bit = 7; bit >= 0; bit -= 1) {
    product = (product << 1) ^ ((product >>> 7) * 0x11d);
    if ((right >>> bit) & 1) product ^= left;
  }
  return product;
}

function correction(data: number[], length: number): number[] {
  const divisor = [...Array<number>(length - 1).fill(0), 1];
  let root = 1;
  for (let index = 0; index < length; index += 1) {
    for (let place = 0; place < length; place += 1) divisor[place] = times(divisor[place], root) ^ (divisor[place + 1] ?? 0);
    root = times(root, 2);
  }
  const rest = Array<number>(length).fill(0);
  for (const byte of data) {
    const factor = byte ^ rest.shift()!;
    rest.push(0);
    divisor.forEach((value, place) => { rest[place] ^= times(value, factor); });
  }
  return rest;
}

const dataBytes = (version: number, level: Level) => TOTAL_BYTES[version - 1] - ECC_BYTES[level][version - 1] * BLOCKS[level][version - 1];

/** Rows of dark (true) and light modules, without the quiet edge. */
export function qrCode(text: string): boolean[][] {
  const bytes = [...new TextEncoder().encode(text)];
  const fits = (version: number, level: Level) => bytes.length + 2 <= dataBytes(version, level);
  const version = TOTAL_BYTES.findIndex((_total, index) => fits(index + 1, "M")) + 1;
  if (!version) throw new Error("That address is too long for a code.");
  const level = (["H", "Q", "M"] as const).find((choice) => fits(version, choice))!;
  const codewords = interleave(bytes, version, level);

  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const fixed = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const set = (x: number, y: number, dark: boolean) => { modules[y][x] = dark; fixed[y][x] = true; };

  for (let index = 0; index < size; index += 1) { set(6, index, index % 2 === 0); set(index, 6, index % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy += 1) for (let dx = -4; dx <= 4; dx += 1) {
      const [x, y, ring] = [cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy))];
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, ring !== 2 && ring !== 4);
    }
  }
  if (version > 1) {
    const middles = version < 7 ? [6, size - 7] : [6, version * 2 + 8, size - 7];
    for (const cx of middles) for (const cy of middles) {
      if ((cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6)) continue;
      for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }
  if (version >= 7) {
    let rest = version;
    for (let index = 0; index < 12; index += 1) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
    const bits = (version << 12) | rest;
    for (let index = 0; index < 18; index += 1) {
      const [far, near, dark] = [size - 11 + (index % 3), Math.floor(index / 3), ((bits >>> index) & 1) === 1];
      set(far, near, dark);
      set(near, far, dark);
    }
  }
  const drawFormat = (mask: number) => {
    const data = (LEVEL_BITS[level] << 3) | mask;
    let rest = data;
    for (let index = 0; index < 10; index += 1) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
    const bits = ((data << 10) | rest) ^ 0x5412;
    for (let index = 0; index < 15; index += 1) {
      const dark = ((bits >>> index) & 1) === 1;
      if (index < 6) set(8, index, dark);
      else if (index < 8) set(8, index + 1, dark);
      else if (index === 8) set(7, 8, dark);
      else set(14 - index, 8, dark);
      if (index < 8) set(size - 1 - index, 8, dark);
      else set(8, size - 15 + index, dark);
    }
    set(8, size - 8, true);
  };
  drawFormat(0);

  // Two columns at a time, up and down from the right, skipping the upright timing line.
  let bit = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) for (const x of [right, right - 1]) {
      const y = ((right + 1) & 2) === 0 ? size - 1 - step : step;
      if (fixed[y][x] || bit >= codewords.length * 8) continue;
      modules[y][x] = ((codewords[bit >>> 3] >>> (7 - (bit & 7))) & 1) === 1;
      bit += 1;
    }
  }

  const applyMask = (mask: number) => modules.forEach((row, y) => row.forEach((dark, x) => { if (!fixed[y][x] && MASKS[mask](x, y)) row[x] = !dark; }));
  const scores = MASKS.map((_test, mask) => {
    applyMask(mask);
    drawFormat(mask);
    const score = penalty(modules);
    applyMask(mask);
    return score;
  });
  const best = scores.indexOf(Math.min(...scores));
  applyMask(best);
  drawFormat(best);
  return modules;
}

/** The text as data bytes in blocks, each with its correction, dealt out one byte from each in turn. */
function interleave(bytes: number[], version: number, level: Level): number[] {
  const capacity = dataBytes(version, level);
  // Byte mode (0100), an 8-bit length, the text and the end (0000): everything sits half a byte along.
  const nibbles = [4, bytes.length >>> 4, bytes.length & 15, ...bytes.flatMap((byte) => [byte >>> 4, byte & 15]), 0];
  const data = Array.from({ length: nibbles.length / 2 }, (_item, index) => (nibbles[index * 2] << 4) | nibbles[index * 2 + 1]);
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);

  const count = BLOCKS[level][version - 1];
  const short = Math.floor(capacity / count);
  const longer = capacity % count;
  let start = 0;
  const blocks = Array.from({ length: count }, (_item, index) => {
    const block = data.slice(start, start + short + (index >= count - longer ? 1 : 0));
    start += block.length;
    return block;
  });
  const extras = blocks.map((block) => correction(block, ECC_BYTES[level][version - 1]));
  const deal = (lists: number[][]) => Array.from({ length: Math.max(...lists.map((list) => list.length)) }, (_item, index) =>
    lists.flatMap((list) => index < list.length ? [list[index]] : [])).flat();
  return [...deal(blocks), ...deal(extras)];
}

/** Lower is easier to read: no long runs, blocks, fake corners or lopsided darkness. */
function penalty(modules: boolean[][]): number {
  const size = modules.length;
  const columns = modules.map((_row, x) => modules.map((row) => row[x]));
  let score = 0;
  for (const line of [...modules, ...columns]) {
    const text = line.map((dark) => dark ? "1" : "0").join("");
    for (const [run] of text.matchAll(/0{5,}|1{5,}/g)) score += run.length - 2;
    for (let index = 0; index <= size - 11; index += 1) {
      const part = text.slice(index, index + 11);
      if (part === "10111010000" || part === "00001011101") score += 40;
    }
  }
  let dark = 0;
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    const color = modules[y][x];
    if (color) dark += 1;
    if (x && y && color === modules[y][x - 1] && color === modules[y - 1][x] && color === modules[y - 1][x - 1]) score += 3;
  }
  return score + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
}

/** Edge of white a reader needs around the code, in modules. */
export const QR_QUIET = 4;

/** The dark modules as one SVG path, with the quiet edge included in the coordinates. */
export function qrPath(modules: boolean[][]): string {
  return modules.map((row, y) => [...row.map((dark) => dark ? "1" : "0").join("").matchAll(/1+/g)]
    .map((run) => `M${run.index + QR_QUIET} ${y + QR_QUIET}h${run[0].length}v1h-${run[0].length}z`).join("")).join("");
}
