/**
 * Stickers as pages to print: 12 to a US Letter page, drawn once so the preview, the printer and the
 * shared picture are the same. Always black on white, whatever the app looks like.
 */
import { QR_QUIET, qrCode } from "@/lib/suite/qr-code";

export const STICKERS_PER_PAGE = 12;
const COLUMNS = 3;
const ROWS = 4;
/** 2.5 inches at 300 dots an inch. The page's margins are the printer's own. */
const CELL = 750;
/** The code with its white edge: about 1.8 inches, read easily from an arm's length. */
const CODE = 560;
const TITLE_WIDTH = CELL - 110;

export interface PaperSticker { title: string; url: string }

/** Lines that fit, the last one shortened when there are too many. */
export function wrapTitle(title: string, limit: number, width: (text: string) => number, most = 2): string[] {
  const lines: string[] = [""];
  for (const word of title.split(" ")) {
    const longer = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (width(longer) <= limit || !lines.at(-1)) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  const shown = lines.slice(0, most);
  if (lines.length > most) shown[most - 1] += "…";
  return shown.map((line) => {
    if (width(line) <= limit) return line;
    const letters = [...line.replace(/…$/, "")];
    while (letters.length > 1 && width(`${letters.join("").trimEnd()}…`) > limit) letters.pop();
    return `${letters.join("").trimEnd()}…`;
  });
}

function drawSticker(context: CanvasRenderingContext2D, { title, url }: PaperSticker, left: number, top: number, face: string) {
  const modules = qrCode(url);
  // Whole dots only, so every edge stays sharp.
  const dot = Math.floor(CODE / (modules.length + QR_QUIET * 2));
  const middle = left + CELL / 2;
  const wrap = (size: number, most: number) => {
    context.font = `700 ${size}px ${face}`;
    return wrapTitle(title, TITLE_WIDTH, (text) => context.measureText(text).width, most);
  };
  // A long name gets smaller letters and a third line before it is cut short.
  const short = wrap(50, 2);
  const [lines, step] = short.at(-1)!.endsWith("…") ? [wrap(40, 3), 47] : [short, 58];
  const height = modules.length * dot + 56 + lines.length * step + 38;
  const start = top + (CELL - height) / 2;
  modules.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) context.fillRect(Math.round(middle - modules.length * dot / 2) + x * dot, Math.round(start) + y * dot, dot, dot);
  }));
  const text = Math.round(start) + modules.length * dot + 56;
  lines.forEach((line, index) => context.fillText(line, middle, text + 34 + index * step));
  context.font = `500 32px ${face}`;
  context.fillText("Done? Scan me.", middle, text + 34 + lines.length * step - 4);
}

/** One picture a page. */
export async function makeStickerPages(stickers: PaperSticker[]): Promise<File[]> {
  const face = getComputedStyle(document.documentElement).getPropertyValue("--font-voice") || "system-ui";
  const pages: File[] = [];
  for (let first = 0; first < stickers.length; first += STICKERS_PER_PAGE) {
    const canvas = document.createElement("canvas");
    canvas.width = CELL * COLUMNS;
    canvas.height = CELL * ROWS;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser can’t draw the page.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.textAlign = "center";
    const shown = stickers.slice(first, first + STICKERS_PER_PAGE);
    // Where to cut: whole rows, so one straight cut frees each strip.
    const [wide, high] = [Math.min(shown.length, COLUMNS) * CELL, Math.ceil(shown.length / COLUMNS) * CELL];
    context.strokeStyle = "#a5a5ad";
    context.lineWidth = 3;
    context.setLineDash([15, 15]);
    context.beginPath();
    const line = (position: number, end: number) => Math.min(Math.max(position, 1.5), end - 1.5);
    for (let y = 0; y <= high; y += CELL) { context.moveTo(0, line(y, canvas.height)); context.lineTo(wide, line(y, canvas.height)); }
    for (let x = 0; x <= wide; x += CELL) { context.moveTo(line(x, canvas.width), 0); context.lineTo(line(x, canvas.width), high); }
    context.stroke();
    context.fillStyle = "#000";
    shown.forEach((sticker, index) => drawSticker(context, sticker, (index % COLUMNS) * CELL, Math.floor(index / COLUMNS) * CELL, face));
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("This browser can’t draw the page.");
    pages.push(new File([blob], stickers.length > STICKERS_PER_PAGE ? `pod-stickers-${pages.length + 1}.png` : "pod-stickers.png", { type: "image/png" }));
  }
  return pages;
}
