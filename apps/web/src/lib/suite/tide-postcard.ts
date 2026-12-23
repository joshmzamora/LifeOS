/** A picture of Tide and the week, to send to the group chat. Made on the phone; nothing is uploaded. */
import type { OrcaState } from "@/lib/suite/orca";
import { personLabel } from "@/lib/suite/suite-model";

const WIDTH = 1080, HEIGHT = 1350;

const count = (value: number, one: string) => `${value} ${one}${value === 1 ? "" : "s"}`;

export function postcardLines(state: OrcaState): string[] {
  return state.helpers.filter(({ fish, hoops }) => fish + hoops > 0)
    .sort((a, b) => b.fish + b.hoops - a.fish - a.hoops)
    .map(({ actor, fish, hoops }) => `${personLabel(actor)}  ${[fish && count(fish, "chore"), hoops && count(hoops, "workout")].filter(Boolean).join(", ")}`);
}

export async function makePostcard(state: OrcaState, now: Date, paint: (context: CanvasRenderingContext2D, width: number, height: number) => boolean): Promise<File | null> {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const ground = context.createLinearGradient(0, 0, 0, HEIGHT);
  ground.addColorStop(0, "#1fa3c9");
  ground.addColorStop(1, "#052447");
  context.fillStyle = ground;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  paint(context, WIDTH, HEIGHT);
  const shade = context.createLinearGradient(0, HEIGHT * .55, 0, HEIGHT);
  shade.addColorStop(0, "rgb(2 14 34 / 0)");
  shade.addColorStop(1, "rgb(2 14 34 / .82)");
  context.fillStyle = shade;
  context.fillRect(0, 0, WIDTH, HEIGHT);
  const face = getComputedStyle(document.documentElement).getPropertyValue("--font-voice") || "system-ui";
  const write = (text: string, x: number, y: number, size: number, weight: number, opacity = 1) => {
    context.font = `${weight} ${size}px ${face}`;
    context.globalAlpha = opacity;
    context.fillText(text, x, y, WIDTH - x * 2);
    context.globalAlpha = 1;
  };
  context.fillStyle = "#ffffff";
  write(`${state.name}’s week`, 72, 150, 92, 800);
  write(now.toLocaleDateString("en-US", { month: "long", day: "numeric" }), 76, 212, 40, 600, .85);
  const lines = postcardLines(state);
  const top = HEIGHT - 96 - lines.length * 62;
  write(`${count(state.fish, "chore")}, ${count(state.hoops, "workout")}`, 72, top - 28, 68, 800);
  lines.forEach((line, index) => write(line, 76, top + 40 + index * 62, 42, 600, .92));
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  return blob && new File([blob], "tide.png", { type: "image/png" });
}

export async function sharePostcard(file: File): Promise<void> {
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (error) { if ((error as Error).name !== "AbortError") throw error; }
    return;
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2_000);
}
