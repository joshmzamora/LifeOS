"use client";

/** The ocean with Tide in it. Without WebGL, the drawn Tide (orca-scene.tsx) swims here instead. */
import { useEffect, useImperativeHandle, useRef, useState, useSyncExternalStore, type Ref } from "react";
import { OrcaScene, useOceanMotion, type OrcaAct } from "@/components/orca-scene";
import { TideWorld } from "@/components/tide-world";
import type { Ocean, OceanOptions } from "@/components/tide-ocean";
import { viewLoaders } from "@/lib/navigation/view-preload";
import { onStillChange, prefersStill } from "@/lib/pwa/motion-tokens";
import type { WorldThingId } from "@/lib/suite/orca";
import type { TideSound } from "@/lib/suite/tide-sounds";

export interface TideWaterHandle {
  play(act: Exclude<OrcaAct, "swim" | null>): void;
  touchAt(x: number, y: number): "head" | "belly" | null;
  follow(point: { x: number; y: number } | null): void;
  tilt(level: number | null): void;
  shake(): void;
  paint(context: CanvasRenderingContext2D, width: number, height: number): boolean;
}

interface TideWaterProps extends Pick<OceanOptions, "daytime" | "asleep" | "scale" | "top" | "bottom"> {
  /** The act and its count, for the drawn Tide. */
  act: OrcaAct;
  replay: number;
  world: readonly WorldThingId[];
  fresh?: WorldThingId | null;
  /** Something in the water made a sound. */
  onSound?(sound: TideSound): void;
  ref?: Ref<TideWaterHandle>;
}

/** Reduce Motion, Motion: Off and Ocean motion all make it one picture. */
export function useStillOcean(): boolean {
  const moves = useOceanMotion();
  return useSyncExternalStore(onStillChange, prefersStill, () => true) || !moves;
}

/** Longer than a good connection needs, so the drawn Tide is not seen first every time. */
const DRAWN_AFTER_MS = 2_500;

export function TideWater({ daytime, asleep, scale, top, bottom, act, replay, world, fresh, onSound, ref }: TideWaterProps) {
  const water = useRef<HTMLCanvasElement>(null);
  const tide = useRef<HTMLCanvasElement>(null);
  const ocean = useRef<Ocean | null>(null);
  const wanted = useRef<Exclude<OrcaAct, "swim" | null> | null>(null);
  const still = useStillOcean();
  /** A canvas that lost its graphics memory is replaced by a new one. */
  const [life, setLife] = useState(0);
  const [drawn, setDrawn] = useState(false);
  const hear = useRef(onSound);
  useEffect(() => { hear.current = onSound; }, [onSound]);
  const options = useRef<OceanOptions>({ daytime, asleep, scale, still, top, bottom });

  useEffect(() => {
    options.current = { daytime, asleep, scale, still, top, bottom };
    ocean.current?.set(options.current);
  }, [daytime, asleep, scale, still, top, bottom]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const drawnAfter = window.setTimeout(() => setDrawn(true), DRAWN_AFTER_MS);
    let again = 0;
    const revive = () => {
      ocean.current = null;
      if (signal.aborted) return;
      const renew = () => { if (!document.hidden) { window.clearTimeout(again); again = window.setTimeout(() => setLife((count) => count + 1), 300); } };
      renew();
      document.addEventListener("visibilitychange", renew, { signal });
    };
    void viewLoaders.TideOcean()
      .then(({ mountOcean }) => signal.aborted ? null : mountOcean(water.current!, tide.current!, options.current, signal, revive, (sound) => hear.current?.(sound)))
      .then((mounted) => {
        if (signal.aborted) return;
        window.clearTimeout(drawnAfter);
        setDrawn(!mounted);
        if (!mounted) return;
        ocean.current = mounted;
        mounted.set(options.current);
        if (wanted.current) mounted.play(wanted.current);
        wanted.current = null;
      })
      .catch(() => { if (!signal.aborted) setDrawn(true); });
    return () => { controller.abort(); window.clearTimeout(drawnAfter); window.clearTimeout(again); ocean.current = null; };
  }, [life]);

  useImperativeHandle(ref, () => ({
    play(next) { if (ocean.current) ocean.current.play(next); else wanted.current = next; },
    touchAt(x, y) { return ocean.current?.touchAt(x, y) ?? null; },
    follow(point) { ocean.current?.follow(point); },
    tilt(level) { ocean.current?.tilt(level); },
    shake() { ocean.current?.shake(); },
    paint(context, width, height) { ocean.current?.paint(context, width, height); return ocean.current !== null; },
  }), []);

  return (
    <div className="tide-water" data-daytime={daytime} data-still={still || undefined}>
      <canvas key={`water-${life}`} ref={water} aria-hidden="true" />
      {drawn && <OrcaScene act={act} replay={replay} scale={scale} size="sheet" />}
      <TideWorld has={world} fresh={fresh} />
      <canvas key={`tide-${life}`} ref={tide} aria-hidden="true" />
    </div>
  );
}
