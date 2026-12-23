"use client";

/** The ocean with Tide in it. Without WebGL, the drawn Tide (orca-scene.tsx) swims here instead. */
import { useEffect, useImperativeHandle, useRef, useSyncExternalStore, type Ref } from "react";
import { OrcaScene, useOceanMotion, type OrcaAct } from "@/components/orca-scene";
import { TideWorld } from "@/components/tide-world";
import type { Ocean, OceanOptions } from "@/components/tide-ocean";
import { onStillChange, prefersStill } from "@/lib/pwa/motion-tokens";
import type { WorldThingId } from "@/lib/suite/orca";

export interface TideWaterHandle {
  play(act: Exclude<OrcaAct, "swim" | null>): void;
  follow(point: { x: number; y: number } | null): void;
  paint(context: CanvasRenderingContext2D, width: number, height: number): boolean;
}

interface TideWaterProps extends Pick<OceanOptions, "daytime" | "asleep" | "scale" | "top" | "bottom"> {
  /** The act and its count, for the drawn Tide. */
  act: OrcaAct;
  replay: number;
  world: readonly WorldThingId[];
  fresh?: WorldThingId | null;
  ref?: Ref<TideWaterHandle>;
}

export function TideWater({ daytime, asleep, scale, top, bottom, act, replay, world, fresh, ref }: TideWaterProps) {
  const water = useRef<HTMLCanvasElement>(null);
  const tide = useRef<HTMLCanvasElement>(null);
  const ocean = useRef<Ocean | null>(null);
  const wanted = useRef<Exclude<OrcaAct, "swim" | null> | null>(null);
  const moves = useOceanMotion();
  const still = useSyncExternalStore(onStillChange, prefersStill, () => true) || !moves;
  const options = useRef<OceanOptions>({ daytime, asleep, scale, still, top, bottom });

  useEffect(() => {
    options.current = { daytime, asleep, scale, still, top, bottom };
    ocean.current?.set(options.current);
  }, [daytime, asleep, scale, still, top, bottom]);

  useEffect(() => {
    const controller = new AbortController();
    void import("@/components/tide-ocean")
      .then(({ mountOcean }) => controller.signal.aborted ? null : mountOcean(water.current!, tide.current!, options.current, controller.signal))
      .then((mounted) => {
        if (!mounted || controller.signal.aborted) return;
        ocean.current = mounted;
        mounted.set(options.current);
        if (wanted.current) mounted.play(wanted.current);
        wanted.current = null;
      })
      .catch(() => undefined); // The drawn Tide stays.
    return () => { controller.abort(); ocean.current = null; };
  }, []);

  useImperativeHandle(ref, () => ({
    play(next) { if (ocean.current) ocean.current.play(next); else wanted.current = next; },
    follow(point) { ocean.current?.follow(point); },
    paint(context, width, height) { ocean.current?.paint(context, width, height); return ocean.current !== null; },
  }), []);

  return (
    <div className="tide-water" data-daytime={daytime} data-still={still || undefined}>
      <canvas ref={water} aria-hidden="true" />
      <OrcaScene act={act} replay={replay} scale={scale} size="sheet" />
      <TideWorld has={world} fresh={fresh} />
      <canvas ref={tide} aria-hidden="true" />
    </div>
  );
}
