/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from "vitest";
import { mountOcean, type OceanOptions } from "./tide-ocean";

vi.mock("@/components/orca-model", () => ({ buildProgram: () => ({}), orcaModel: async () => ({}), createOrca: () => ({ draw: vi.fn(), release: vi.fn() }) }));
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const STILL: OceanOptions = { daytime: "day", scale: 1, still: true, asleep: false, top: 0, bottom: 0 };
const RING = 2;

it("shows the bubble ring in its still picture, every time it is played", async () => {
  vi.useFakeTimers();
  let frame: FrameRequestCallback | null = null;
  const draw = () => { const next = frame; frame = null; next?.(16); };
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frame = callback; return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
  /** Kind and opacity of each flat shape in the last picture. */
  let shapes: Array<[kind: number, opacity: number]> = [];
  const gl = new Proxy({}, { get: (_, name) =>
    name === "getUniformLocation" ? (_program: unknown, uniform: string) => uniform
      : name === "isContextLost" ? () => false
      : name === "uniform4f" ? (at: string, kind: number, _turn: number, opacity: number) => { if (at === "look") shapes.push([kind, opacity]); }
      : typeof name === "string" && /^[A-Z_]+$/.test(name) ? 1 : () => ({}) });
  const canvas = () => Object.assign(document.createElement("canvas"), { getContext: () => gl, getBoundingClientRect: () => ({ width: 390, height: 800 }) }) as unknown as HTMLCanvasElement;
  const stop = new AbortController();
  const ocean = (await mountOcean(canvas(), canvas(), STILL, stop.signal, vi.fn()))!;
  for (let time = 0; time < 2; time++) {
    shapes = [];
    ocean.play("ring");
    draw();
    const rings = shapes.filter(([kind]) => kind === RING);
    expect(rings).toHaveLength(2);
    for (const [, opacity] of rings) expect(opacity).toBeGreaterThan(.5);
    // And it is put away again.
    shapes = [];
    vi.advanceTimersByTime(2_000);
    draw();
    expect(shapes).toEqual([]);
  }
  stop.abort();
});
