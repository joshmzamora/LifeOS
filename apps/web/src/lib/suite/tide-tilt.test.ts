// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createShakeDetector, levelFrom, type Motion } from "./tide-tilt";

const G = 9.80665;
const degrees = (value: number | null) => Math.round(value! * 180 / Math.PI) || 0;
/** A phone turned clockwise by `turned` degrees as you look at it, leaning back by `back`: where Apple's gravity points in it. */
function held(turned: number, back = 0, hand = { x: 0, y: 0, z: 0 }): Motion {
  const [a, b] = [turned * Math.PI / 180, back * Math.PI / 180];
  const pull = { x: G * Math.sin(a) * Math.cos(b), y: -G * Math.cos(a) * Math.cos(b), z: -G * Math.sin(b) };
  return { accelerationIncludingGravity: { x: pull.x + hand.x, y: pull.y + hand.y, z: pull.z + hand.z }, acceleration: hand };
}
const android = ({ accelerationIncludingGravity: force, acceleration }: Motion): Motion =>
  ({ accelerationIncludingGravity: { x: -force!.x!, y: -force!.y!, z: -force!.z! }, acceleration });

describe("the level of the water", () => {
  it("is flat when the phone is upright, and turns against the phone", () => {
    expect(degrees(levelFrom(held(0), true, 0))).toBe(0);
    // Apple's documented values: resting on its right edge, an iPhone reports x = +1 g; on its left edge, -1 g.
    expect(levelFrom({ accelerationIncludingGravity: { x: G, y: 0, z: 0 }, acceleration: null }, true, 0)).toBeGreaterThan(.7);
    expect(levelFrom({ accelerationIncludingGravity: { x: -G, y: 0, z: 0 }, acceleration: null }, true, 0)).toBeLessThan(-.7);
    // Small tips one to one, large ones gently held back.
    expect(degrees(levelFrom(held(10), true, 0))).toBe(10);
    expect(degrees(levelFrom(held(-10), true, 0))).toBe(-10);
    expect(degrees(levelFrom(held(45), true, 0))).toBeLessThan(40);
  });
  it("reads the specification's sign the same way", () => {
    for (const turned of [-30, 0, 12]) expect(levelFrom(android(held(turned)), false, 0)).toBeCloseTo(levelFrom(held(turned), true, 0)!, 6);
  });
  it("is flat in both landscapes, and tips the same way there", () => {
    // Turned a quarter counterclockwise the screen says 90, the other way 270 (or -90 from the older property).
    for (const [turned, angle] of [[-90, 90], [90, 270], [90, -90], [180, 180]]) {
      expect(degrees(levelFrom(held(turned), true, angle))).toBe(0);
      expect(degrees(levelFrom(held(turned + 10), true, angle))).toBe(10);
    }
  });
  it("lies flat on a table, never flips upside down and ignores a moving hand", () => {
    expect(degrees(levelFrom(held(30, 89), true, 0))).toBe(0);
    expect(Math.abs(levelFrom(held(179), true, 0)! - levelFrom(held(-179), true, 0)!)).toBeLessThan(.02);
    expect(levelFrom(held(8, 20, { x: 6, y: -4, z: 2 }), true, 0)).toBeCloseTo(levelFrom(held(8, 20), true, 0)!, 6);
    expect(levelFrom({ accelerationIncludingGravity: { x: null, y: null, z: null }, acceleration: null }, true, 0)).toBeNull();
  });
});

it("knows a shake from a bump, and one shake from the next", () => {
  const push = (x: number): Motion => ({ accelerationIncludingGravity: null, acceleration: { x, y: 0, z: 0 } });
  const shaken = createShakeDetector();
  const feel = (from: number, ...pushes: number[]) => pushes.map((x, index) => shaken(push(x), from + index * 100)).filter(Boolean).length;
  expect(feel(0, 30, 28, 25)).toBe(0);
  expect(feel(2_000, 5, -6, 5, -6, 5)).toBe(0);
  expect(feel(4_000, 18, -20, 19)).toBe(1);
  // Still the same shake.
  expect(feel(4_300, -18, 20, -19, 18)).toBe(0);
  expect(feel(8_000, 18, -20, 19)).toBe(1);
});
