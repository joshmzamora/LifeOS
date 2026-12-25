/**
 * Tide's ocean: the water, and Tide steering itself through it. Two canvases, so the soft water can be
 * drawn small while Tide stays sharp, with the drawn world (tide-world.tsx) between them.
 * One unit is half of Tide's length. x is right, y is up, z comes toward you.
 */
import { buildProgram, createOrca, orcaModel } from "@/components/orca-model";
import type { OrcaAct } from "@/components/orca-scene";
import type { TideSound } from "@/lib/suite/tide-sounds";

export type Daytime = "day" | "dusk" | "night";

export interface OceanOptions {
  daytime: Daytime;
  /** 0–1, from the stage of growth. */
  scale: number;
  /** One quiet picture instead of a film. */
  still: boolean;
  asleep: boolean;
  /** How much of the top and bottom the controls cover, in CSS pixels. */
  top: number;
  bottom: number;
}

export interface Ocean {
  set(options: OceanOptions): void;
  play(act: Exclude<OrcaAct, "swim" | null>): void;
  /** Follow a finger, in CSS pixels from the top left. Null lets go. */
  touchAt(x: number, y: number): "head" | "belly" | null;
  follow(point: { x: number; y: number } | null): void;
  /** How far the water turns on the screen to stay level: radians, counterclockwise. Null when nobody holds it. */
  tilt(level: number | null): void;
  /** Bubbles from everywhere. */
  shake(): void;
  /** Draws both pictures onto a canvas for the postcard. */
  paint(context: CanvasRenderingContext2D, width: number, height: number): void;
  release(): void;
}

type Color = readonly [number, number, number];
interface Light { top: Color; middle: Color; deep: Color; water: Color; sun: Color; rays: number; stars: number }
const LIGHT: Record<Daytime, Light> = {
  day: { top: [.13, .63, .80], middle: [.03, .39, .60], deep: [.01, .13, .29], water: [.07, .42, .60], sun: [.92, 1, 1], rays: 1, stars: 0 },
  dusk: { top: [.96, .52, .42], middle: [.38, .24, .50], deep: [.07, .07, .24], water: [.36, .27, .50], sun: [1, .84, .70], rays: .8, stars: .15 },
  night: { top: [.07, .20, .42], middle: [.03, .10, .27], deep: [.01, .03, .11], water: [.07, .16, .36], sun: [.62, .80, 1], rays: .42, stars: 1 },
};

const screen = `#version 300 es
void main() { gl_Position = vec4(gl_VertexID==1 ? 3. : -1., gl_VertexID==2 ? 3. : -1., 0., 1.); }`;

const sea = `#version 300 es
precision highp float;
uniform vec4 view; // width, height, time, rays
uniform vec3 top, middle, deep, sun;
uniform float stars;
uniform float level; // the water stays level while the phone tips
out vec4 color;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3,289.1)))*43758.5453); }
void main() {
  vec2 uv = gl_FragCoord.xy/view.xy;
  float aspect = view.x/view.y, t = view.z;
  vec2 p = vec2((uv.x-.5)*aspect, uv.y);
  // Turned around the middle of the surface, so what one side loses the other gains.
  float c0 = cos(level), s0 = sin(level);
  p = mat2(c0,-s0,s0,c0)*(p-vec2(0.,1.))+vec2(0.,1.);
  uv.y = p.y;
  float wave = .012*sin(p.x*9.+t*.8)+.008*sin(p.x*17.-t*1.1);
  // A brief shower. Keep the expanding rings in the surface strip.
  float season = mod(t, 84.);
  float rain = smoothstep(52.,56.,season)*(1.-smoothstep(63.,69.,season));
  float y = uv.y + wave*smoothstep(.6,1.,uv.y);
  vec3 c = mix(deep, middle, smoothstep(-.05,.62,y));
  c = mix(c, top, smoothstep(.55,1.08,y));
  // The sun through the surface, and beams that lean and sway.
  vec2 s = p - vec2(.12*aspect, 1.12);
  c += sun*view.w*.34*exp(-dot(s,s)*7.);
  float a = atan(s.x, -s.y);
  float beams = 0.;
  beams += smoothstep(.35,1.,sin(a*21.+t*.13+sin(t*.09)*2.))*.5;
  beams += smoothstep(.2,1.,sin(a*37.-t*.21+1.7))*.34;
  beams += smoothstep(.5,1.,sin(a*11.+t*.07+4.))*.5;
  c *= 1.-rain*.13;
  beams *= 1.-rain*.65;
  if (rain > 0. && uv.y > .83) {
    vec2 cell = p*vec2(10.,36.);
    float seed = hash(floor(cell));
    float age = fract(t*(1.1+seed)+seed*17.);
    float rim = abs(length(fract(cell)-.5)-age*.47);
    c += vec3(.26,.42,.5)*rain*(1.-smoothstep(.01,.065,rim))*(1.-age)*smoothstep(.83,.93,uv.y);
  }
  c += mix(sun,top,.35)*beams*view.w*.30*(1.-smoothstep(.15,1.35,length(s)))*smoothstep(-.02,.5,uv.y);
  // Ripples on the underside of the surface.
  float q = (1.02-y)*view.y/view.x;
  float r = sin(p.x*22./(q*3.+.35)+t*.9+3.*sin(p.x*6.-t*.4))*sin(26.*q+t*.6+2.*sin(p.x*9.+t*.3));
  c += sun*view.w*.20*smoothstep(.45,1.,r)*(1.-smoothstep(.0,.30,q));
  // Specks that drift past at three distances.
  for (int k = 0; k < 3; k++) {
    float f = float(k), size = 9. + f*7.;
    vec2 g = p*size + vec2(t*(.05+.03*f), -t*(.045+.02*f)+f*7.);
    vec2 cell = floor(g), o = fract(g)-.5;
    float h = hash(cell+f*17.);
    o -= (vec2(hash(cell+3.),hash(cell+9.))-.5)*.7;
    float speck = (1.-smoothstep(.0,.055,length(o)))*step(.62,h);
    c += mix(sun,vec3(.45,1.,.9),stars)*speck*(.10+.22*stars*(.5+.5*sin(t*1.4+h*40.)))*smoothstep(.0,.25,uv.y+.1);
  }
  // A tipped phone sees over the surface on one side: calm air, and the bright edge of the water.
  float tipped = smoothstep(.02,.14,abs(s0));
  float over = p.y - 1. - .006*sin(p.x*26.+t*1.7) - .004*sin(p.x*43.-t*2.3);
  float blur = 1.5/view.y;
  c = mix(c, mix(middle,top,.62)+sun*.05, smoothstep(-blur,blur,over)*tipped);
  c += sun*(.42*exp(-pow(over*view.y/3.,2.))+.10*exp(-max(-over,0.)*42.)*step(over,0.))*tipped*(.45+.55*view.w);
  c += (hash(gl_FragCoord.xy)-.5)/200.; // no bands in the gradient
  color = vec4(c, 1.);
}`;

/** Bubbles, hearts, toys: flat shapes that always face you. */
const spriteVertex = `#version 300 es
uniform vec4 place; // center, half size (clip space)
uniform vec4 look;  // kind, turn, opacity, depth
uniform vec2 more;
out vec2 at;
void main() {
  vec2 q = vec2(gl_VertexID&1, gl_VertexID>>1)*2.-1.;
  at = q;
  float c = cos(look.y), s = sin(look.y);
  vec2 r = mat2(c,s,-s,c)*q;
  gl_Position = vec4(place.xy + r*place.zw, -look.w, 1.);
}`;
const spriteFragment = `#version 300 es
precision highp float;
uniform vec4 look;
uniform vec2 more; // which half of a ring, spin of the ball
uniform vec3 tint;
in vec2 at;
out vec4 color;
void main() {
  float kind = look.x, r = length(at), a = 0.;
  vec3 c = tint;
  if (kind < .5) { // bubble
    a = (1.-smoothstep(.9,1.,r))*(.10+.75*smoothstep(.62,.95,r));
    a += .9*(1.-smoothstep(.12,.24,length(at-vec2(-.35,.4))));
  } else if (kind < 1.5) { // heart
    vec2 p = vec2(abs(at.x), at.y+.28)*1.12;
    float d = p.y+p.x > 1. ? length(p-vec2(.25,.75))-.3536 : sqrt(min(dot(p-vec2(0.,1.),p-vec2(0.,1.)), dot(p-.5*max(p.x+p.y,0.),p-.5*max(p.x+p.y,0.))))*sign(p.x-p.y);
    a = (1.-smoothstep(-.03,.03,d));
    c += .35*(1.-smoothstep(.0,.3,length(at-vec2(-.33,.36))));
  } else if (kind < 2.5) { // ring, one half at a time
    float w = abs(length(at)-.84);
    a = (1.-smoothstep(.09,.15,w))*step(0., at.x*more.x);
    c = mix(c, vec3(1.,.93,.72), (1.-smoothstep(.0,.07,abs(length(at)-.88))));
  } else if (kind < 3.5) { // fish
    vec2 p = at;
    float body = length((p-vec2(.14,0.))*vec2(1.35,2.35));
    vec2 q = p-vec2(-.58,0.);
    float tail = max(abs(q.y)-(.12+max(0.,-q.x)*.9), abs(q.x)-.30);
    float d = min(body-1., tail*2.);
    a = (1.-smoothstep(-.04,.06,d));
    c = mix(c, vec3(1.,.86,.55), (1.-smoothstep(-.55,-.1,p.y))+.35*(1.-smoothstep(.0,.2,abs(p.y))));
    c = mix(c, vec3(.06,.10,.2), (1.-smoothstep(.06,.10,length(p-vec2(.55,.10)))));
  } else if (kind < 4.5) { // ball
    a = (1.-smoothstep(.96,1.,r));
    float w = atan(at.y,at.x)+more.y;
    c = mix(vec3(1.,.97,.88), mod(floor((w+6.2832)/1.0472),3.) < 1. ? vec3(1.,.33,.33) : mod(floor((w+6.2832)/1.0472),3.) < 2. ? vec3(1.,.72,.20) : vec3(1.,.97,.88), 1.);
    c = mix(c, vec3(1.), (1.-smoothstep(.2,.24,r)));
    c *= .62+.5*smoothstep(-.9,.7,at.y-at.x*.4);
    c += .5*(1.-smoothstep(.0,.34,length(at-vec2(-.35,.45))));
  } else { // z
    vec2 p = at;
    float d = min(max(abs(abs(p.y)-.62)-.17, abs(p.x)-.68), max(abs(p.x-p.y*.86)-.2, abs(p.y)-.62));
    a = (1.-smoothstep(-.05,.05,d));
  }
  color = vec4(c*a*look.z, a*look.z);
}`;

const BUBBLE = 0, HEART = 1, RING = 2, FISH = 3, BALL = 4, SLEEP = 5;
interface Drift { kind: number; x: number; y: number; z: number; vx: number; vy: number; size: number; age: number; life: number; tint: Color; grow?: number }

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const ease = (from: number, to: number, speed: number, dt: number) => from + (to - from) * (1 - Math.exp(-speed * dt));
const smooth = (low: number, high: number, value: number) => { const t = clamp((value - low) / (high - low), 0, 1); return t * t * (3 - 2 * t); };
const near = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const mix = (a: Color, b: Color, t: number): Color => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const random = (low: number, high: number) => low + Math.random() * (high - low);

/** Seconds, after the moment it takes to come to the front. */
const ACTS = { pet: 2.1, fish: 2.2, ball: 3.2, hoop: 2.2, spin: 1.7, splash: 1.9, flip: 2, roll: 1.8, ring: 2.6, leap: 2.8 };

/** What a trick sounds like. Petting answers at once, so the screen plays that itself. */
export const ACT_SOUNDS: Partial<Record<keyof typeof ACTS, TideSound>> = { fish: "splash", ball: "plip", hoop: "whistle", spin: "whistle", flip: "whistle", roll: "whistle", splash: "splash", leap: "splash", ring: "bubbles" };
/** How far into a trick it is heard: the fish in its mouth, the flukes on the water, the landing. */
const HEARD_AT: Partial<Record<keyof typeof ACTS, number>> = { fish: .52, splash: .32, leap: .64, ring: .27 };

export async function mountOcean(waterCanvas: HTMLCanvasElement, tideCanvas: HTMLCanvasElement, first: OceanOptions, signal: AbortSignal, onLost: () => void, onSound: (sound: TideSound) => void = () => undefined): Promise<Ocean | null> {
  const water = waterCanvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
  const gl = tideCanvas.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "low-power" });
  if (!water || !gl) return null;
  // iPhone takes the graphics memory of an app in the background. A canvas never gets it back by itself.
  for (const [canvas, context] of [[tideCanvas, gl], [waterCanvas, water]] as const) {
    if (context.isContextLost()) { onLost(); return null; }
    canvas.addEventListener("webglcontextlost", () => { delete canvas.dataset.ready; onLost(); }, { signal, once: true });
  }
  const seaProgram = buildProgram(water, screen, sea);
  const spriteProgram = buildProgram(gl, spriteVertex, spriteFragment);
  const asset = await orcaModel();
  const orca = signal.aborted || !seaProgram || !spriteProgram || gl.isContextLost() || water.isContextLost() ? null : createOrca(gl, asset);
  if (!orca || !seaProgram || !spriteProgram) {
    water.deleteProgram(seaProgram);
    gl.deleteProgram(spriteProgram);
    return null;
  }
  const seaAt = Object.fromEntries(["view", "top", "middle", "deep", "sun", "stars", "level"].map((name) => [name, water.getUniformLocation(seaProgram, name)]));
  const spriteAt = Object.fromEntries(["place", "look", "more", "tint"].map((name) => [name, gl.getUniformLocation(spriteProgram, name)]));
  const empty = gl.createVertexArray();

  let options = first;
  let light = LIGHT[options.daytime];
  let width = 1, height = 1, density = 1, unit = 100, middle = 0, reachX = 1, reachY = 1;
  let request = 0, previous = 0, clock = 0, slow = 0, visible = true;

  // Swims in from the left, or is found asleep.
  const tide = { x: options.asleep ? .1 : -2.6, y: options.asleep ? 0 : .25, z: options.asleep ? -.25 : -.9, yaw: .35, pitch: 0, bank: 0, speed: .9, bend: 0, phase: 0, reach: .3, flippers: 0, jaw: 0, blink: 0, asleep: options.asleep ? 1 : 0 };
  let goal = { x: 0, y: 0, z: 0, until: 0, look: false };
  let finger: { x: number; y: number } | null = null;
  let nextBlink = 1.5, blinking = 0, nextBreath = 3;
  let show: { act: keyof typeof ACTS; at: number; ready: number; heard?: boolean } | null = null;
  const drifts: Drift[] = [];
  /** What the current trick added in the last frame. */
  let last = { yaw: 0, pitch: 0, bank: 0, x: 0, y: 0, jaw: 0, blink: 0 };
  const ball = { x: 0, y: 0, vy: 0, spin: 0 };
  /** Where level is, and the water and Tide on their way there. The water sloshes a little; Tide takes its time. */
  const tip = { to: 0, water: 0, speed: 0, tide: 0 };

  function measure() {
    const box = tideCanvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    width = box.width;
    height = box.height;
    density = Math.min(2, window.devicePixelRatio || 1) * (slow > 1 ? .62 : slow ? .8 : 1);
    tideCanvas.width = Math.round(width * density);
    tideCanvas.height = Math.round(height * density);
    // The water is soft, so a third of the pixels is plenty.
    waterCanvas.width = Math.round(width * .5);
    waterCanvas.height = Math.round(height * .5);
    place();
  }
  function place() {
    const open = Math.max(140, height - options.top - options.bottom);
    unit = Math.min(width * .40, open * .52) * (.55 + options.scale * .45);
    middle = (options.bottom - options.top) / 2; // CSS px above the center of the canvas
    reachX = Math.max(.12, width / 2 / unit - .45);
    reachY = Math.max(.08, open / 2 / unit - .38);
  }
  /** Things further away are smaller and nearer to the middle. */
  const near2 = (z: number) => 1 / (1 - z * .34);
  const clip = (x: number, y: number, z: number): [number, number] => {
    const k = unit * near2(z);
    return [x * k * 2 / width, (y * k + middle) * 2 / height];
  };
  const depth = (z: number) => z * .12;

  function wander(now: number) {
    const roll = Math.random();
    if (options.asleep) goal = { x: random(-.2, .2), y: reachY * -.35, z: -.25, until: now + 9, look: false };
    // Comes over to look at you.
    else if (roll < .34) goal = { x: random(-.25, .25) * reachX, y: random(-.2, .25) * reachY, z: .25, until: now + random(3.2, 5.2), look: true };
    else {
      // Across the view, mostly toward the side it is not on.
      const side = tide.x > 0 ? -1 : 1;
      goal = { x: side * random(.7, 1.9) * reachX, y: random(-.85, .85) * reachY, z: random(-1.5, .1), until: now + random(3, 6), look: false };
    }
  }

  function bubble(x: number, y: number, z: number, size: number, vx = 0, vy = random(.35, .6)) {
    if (drifts.length < 90) drifts.push({ kind: BUBBLE, x, y, z, vx, vy, size, age: 0, life: random(1.6, 3), tint: [.85, 1, 1] });
  }
  /** How Tide is turned, leaning against a tipped phone. Seen from the side that is its pitch, from the front its bank. */
  function posture(extra: ReturnType<typeof perform>) {
    const yaw = tide.yaw + extra.yaw;
    return { yaw, pitch: tide.pitch + extra.pitch + tip.tide * Math.cos(yaw), bank: tide.bank + extra.bank + tip.tide * Math.sin(yaw) };
  }
  /** A point on Tide, in the same units as its position. */
  function on(x: number, y: number, side = 0) {
    const { pitch, yaw } = posture(last);
    const px = x * Math.cos(pitch) - y * Math.sin(pitch), py = x * Math.sin(pitch) + y * Math.cos(pitch);
    return { x: tide.x + last.x + px * Math.cos(yaw) - side * Math.sin(yaw), y: tide.y + last.y + py, z: tide.z + px * Math.sin(yaw) + side * Math.cos(yaw) };
  }

  function sprite(kind: number, x: number, y: number, z: number, size: number, tint: Color, opacity = 1, turn = 0, half = 0, spin = 0, stretch = 1, forward = .2) {
    const [cx, cy] = clip(x, y, z);
    const k = size * unit * near2(z) * 2;
    gl!.uniform4f(spriteAt.place, cx, cy, k * stretch / width, k / height);
    gl!.uniform4f(spriteAt.look, kind, turn, opacity, depth(z) + forward);
    gl!.uniform2f(spriteAt.more, half, spin);
    gl!.uniform3f(spriteAt.tint, ...tint);
    gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4);
  }

  /** Ends a trick wherever it is. Tide goes on from there instead of jumping back. */
  function stop() {
    if (show?.ready) {
      tide.x += last.x;
      tide.y += last.y;
      tide.yaw = near(tide.yaw + last.yaw);
      tide.pitch = near(tide.pitch + last.pitch);
      tide.bank = near(tide.bank + last.bank);
    }
    last = { yaw: 0, pitch: 0, bank: 0, x: 0, y: 0, jaw: 0, blink: 0 };
    show = null;
    drawFish = null;
    blown = false;
  }
  function interruptVisit() {
    visit = 0;
    nextVisit = Math.max(nextVisit, clock + 6);
  }
  function start(act: keyof typeof ACTS) {
    interruptVisit();
    stop();
    show = { act, at: clock, ready: 0 };
    nextBlink = clock + 4;
    ball.x = 0;
  }

  /** Returns what a trick adds to where Tide is and how it is turned. */
  function perform(now: number, dt: number) {
    const extra = { yaw: 0, pitch: 0, bank: 0, x: 0, y: 0, jaw: 0, blink: 0 };
    if (!show) return extra;
    // First to the front, facing right and a little toward you.
    if (!show.ready) {
      goal = { x: 0, y: 0, z: .1, until: now + 4, look: false };
      const far = Math.hypot(tide.x, tide.y, tide.z - .1);
      if (far < .34 || now - show.at > 1.3) { show.ready = now; ball.y = reachY + .7; ball.vy = 0; }
      return extra;
    }
    const length = ACTS[show.act];
    const t = (now - show.ready) / length;
    if (t >= 1) { show = null; goal.until = now + .8; return extra; }
    const sound = ACT_SOUNDS[show.act];
    if (sound && dt && !show.heard && show.act !== "ball" && t >= (HEARD_AT[show.act] ?? 0)) { show.heard = true; onSound(sound); }
    const s = smooth(0, 1, t);
    const arc = Math.sin(Math.PI * t);
    goal = { x: 0, y: 0, z: .1, until: now + 1, look: false };
    switch (show.act) {
      case "pet":
        extra.bank = -.62 * arc + .12 * Math.sin(now * 9) * arc;
        extra.yaw = .4 * arc;
        extra.blink = smooth(.12, .25, t) * smooth(.95, .8, t);
        extra.y = .08 * arc;
        if (Math.random() < dt * 6 && t < .7) drifts.push({ kind: HEART, x: tide.x + random(-.35, .55), y: tide.y + .28, z: tide.z + .5, vx: random(-.08, .08), vy: random(.35, .6), size: random(.06, .12), age: 0, life: 1.5, tint: [1, .36, .5] });
        break;
      case "fish": {
        const mouth = on(.95, -.05);
        const bite = .52;
        extra.pitch = .55 * smooth(0, .4, t) * smooth(.85, .55, t);
        extra.y = .22 * arc;
        extra.jaw = smooth(.2, .4, t) * smooth(.62, .52, t) + .5 * Math.max(0, Math.sin((t - .6) * 40)) * smooth(.6, .64, t) * smooth(.9, .8, t);
        extra.blink = smooth(.6, .66, t) * smooth(.95, .88, t);
        if (t < bite) {
          const p = t / bite, from = { x: 1.1, y: reachY + .6 };
          drawFish = { x: from.x + (mouth.x - from.x) * p, y: from.y + (mouth.y + .02 - from.y) * p * p, turn: -.9 + .5 * Math.sin(now * 14) };
        } else if (drawFish) { drawFish = null; for (let i = 0; i < 9; i++) bubble(mouth.x, mouth.y, tide.z + .2, random(.015, .05), random(-.3, .3)); }
        break;
      }
      case "ball": {
        // Falls, is nudged back up twice, then flies off.
        const nose = on(1.02, .06);
        const before = ball.vy;
        ball.vy -= 2.5 * dt;
        ball.y += ball.vy * dt;
        ball.spin += dt * (before > 0 ? 5 : 2);
        const rest = nose.y + .17;
        if (ball.y < rest && ball.vy < 0) { ball.y = rest; ball.vy = t > .62 ? 3.4 : 1.65; bumped = now; onSound("plip"); for (let i = 0; i < 5; i++) bubble(nose.x, nose.y + .1, tide.z + .2, random(.012, .035), random(-.4, .4)); }
        ball.x = t > .62 && ball.vy > 0 ? ball.x + dt * .7 : nose.x;
        extra.pitch = .12 + .5 * Math.exp(-Math.pow((now - bumped - .06) * 9, 2)) + .1 * Math.sin(now * 3);
        extra.y = .1 * Math.exp(-Math.pow((now - bumped - .06) * 9, 2));
        break;
      }
      case "hoop":
        extra.x = -Math.sin(2 * Math.PI * s) * Math.max(.45, reachX * .8);
        extra.yaw = 0;
        extra.y = .3 * arc * arc - .06;
        extra.pitch = .34 * Math.sin(2 * Math.PI * t + .5) * arc;
        break;
      case "spin": extra.yaw = 2 * Math.PI * s; extra.bank = -.5 * arc; extra.y = .1 * arc; break;
      case "roll": extra.bank = 4 * Math.PI * s; extra.x = .2 * Math.sin(2 * Math.PI * t); break;
      case "flip": extra.pitch = 2 * Math.PI * s; extra.y = .35 * arc; extra.x = -.3 * Math.sin(2 * Math.PI * t); break;
      case "splash":
        extra.pitch = -.75 * smooth(0, .3, t) * smooth(1, .75, t) + .3 * Math.sin(t * 26) * smooth(.3, .4, t) * smooth(.8, .7, t);
        if (t > .32 && t < .75 && Math.random() < dt * 60) { const fluke = on(-.95, .12); bubble(fluke.x, fluke.y, tide.z + random(-.2, .3), random(.012, .06), random(-.7, .7), random(.1, .9)); }
        break;
      case "ring": {
        const mouth = on(1.0, -.03);
        extra.pitch = .5 * smooth(0, .25, t) * smooth(1, .7, t);
        extra.jaw = smooth(.18, .26, t) * smooth(.44, .34, t);
        if (t > .27 && !blown) { blown = true; drifts.push({ kind: RING, x: mouth.x, y: mouth.y, z: tide.z + .3, vx: .12, vy: .42, size: .07, grow: .24, age: 0, life: 2.1, tint: [.85, 1, 1] }); }
        break;
      }
      case "leap":
        // Down, straight up through the surface, and back.
        extra.y = t < .22 ? -.3 * smooth(0, .22, t) : t < .5 ? -.3 + (reachY + 2.3) * smooth(.2, .52, t) : (reachY + 2) * smooth(.84, .5, t);
        extra.pitch = t < .5 ? 1.35 * smooth(.1, .3, t) : 1.35 - 2.5 * smooth(.46, .62, t) + 1.15 * smooth(.78, .98, t);
        if ((t > .3 && t < .42 || t > .62 && t < .78) && Math.random() < dt * 80) bubble(tide.x + random(-.4, .4), Math.min(reachY + .2, tide.y + extra.y), tide.z + random(-.3, .4), random(.015, .06), random(-.3, .3), random(.1, .7));
        break;
    }
    return extra;
  }
  let drawFish: { x: number; y: number; turn: number } | null = null;
  let bumped = -9, blown = false;

  // Visitors only use the visible animation clock. They never change the earned reef or XP.
  let nextVisit = random(5, 9), visit = 0, direction = 1;
  const schoolDepth = -1.6;
  function schoolX(progress: number) {
    const span = width / (2 * unit * near2(schoolDepth)) + 1;
    return direction * (2 * progress - 1) * span;
  }
  function step(dt: number) {
    clock += dt;
    const now = clock;
    tip.speed += ((tip.to - tip.water) * 46 - tip.speed * 6.5) * dt;
    tip.water += tip.speed * dt;
    tip.tide = ease(tip.tide, tip.water * .85, 3.2, dt);
    if (!finger && !show && !options.asleep && now >= nextVisit) {
      direction = tide.x > 0 ? -1 : 1;
      visit = now;
      nextVisit = now + random(32, 48);
    }
    const elapsed = now - visit;
    const chasing = visit && elapsed < 8;
    const floating = visit && elapsed >= 14 && elapsed < 20;
    if (chasing) {
      goal = { x: clamp(schoolX(elapsed / 8) * near2(schoolDepth) - direction * .5, -reachX, reachX),
        y: reachY * .28, z: -.45, until: now + .3, look: false };
    } else if (floating) {
      goal = { x: 0, y: .1 * reachY, z: 0, until: now + .3, look: true };
    } else if (visit && elapsed >= 24) {
      visit = 0;
      start(Math.random() < .5 ? "splash" : "leap");
    } else if (!finger && !show && now > goal.until) wander(now);
    if (finger) goal = { x: clamp((finger.x - width / 2) / unit, -reachX * 1.4, reachX * 1.4), y: clamp((height / 2 - finger.y - middle) / unit, -reachY * 1.2, reachY * 1.2), z: .1, until: now + .6, look: false };
    const extra = perform(now, dt);

    // Steer: turn toward the goal, lean into the turn and curve the body with it.
    const dx = goal.x - tide.x, dy = goal.y - tide.y, dz = goal.z - tide.z;
    const far = Math.hypot(dx, dy, dz);
    const arrived = far < .30;
    const performing = Boolean(show?.ready);
    let want = Math.atan2(dz * .8, dx);
    if (performing) want = .32;
    else if (arrived || goal.look && far < .5) want = goal.look ? (Math.cos(tide.yaw) >= 0 ? .85 : Math.PI - .85) : Math.cos(tide.yaw) >= 0 ? .3 : Math.PI - .3;
    // Never swims straight at you or straight away: that hides its shape.
    if (!performing && Math.abs(Math.cos(want)) < .5) want = Math.cos(want) >= 0 ? Math.sign(Math.sin(want)) * 1.05 : Math.sign(Math.sin(want)) * (Math.PI - 1.05);
    const turn = near(want - tide.yaw);
    const quick = show || finger ? 5.5 : options.asleep ? .8 : 2;
    const swing = clamp(turn * quick, -4.2, 4.2) * (options.asleep ? .5 : 1);
    tide.yaw = near(tide.yaw + swing * dt);
    tide.bend = ease(tide.bend, clamp(swing * .16, -.5, .5), 5, dt);
    // A curious sideways float while watching the visitor. Steering takes over on contact.
    const resting = goal.look && arrived && !show && !finger && !options.asleep;
    const lean = floating ? Math.PI * smooth(14, 16, elapsed) * smooth(20, 18, elapsed) : resting ? 1.15 * smooth(0, 1.2, goal.until - now) : 0;
    tide.bank = ease(tide.bank, lean + clamp(-swing * .22 * Math.sign(Math.cos(tide.yaw) || 1), -.6, .6) + .1 * Math.sin(now * .9), 4, dt);
    const speed = options.asleep ? .08 : finger ? 2.6 : show ? 2.4 : arrived ? .05 : clamp(far * .8, .22, .85);
    tide.speed = ease(tide.speed, speed, 2.4, dt);
    const move = Math.min(far, tide.speed * dt) / (far || 1);
    tide.x += dx * move;
    tide.y += dy * move;
    tide.z += dz * move;
    tide.pitch = ease(tide.pitch, performing ? .06 : clamp(Math.atan2(dy, Math.hypot(dx, dz) + .35), -.6, .6) * smooth(.1, .6, far), 3, dt);

    // The tail works as hard as the swimming needs.
    const effort = clamp(tide.speed / 1.4, 0, 1);
    tide.phase += dt * (options.asleep ? 1.1 : 2.1 + effort * 6.5);
    tide.reach = ease(tide.reach, options.asleep ? .13 : .2 + effort * .17, 3, dt);
    tide.flippers = ease(tide.flippers, .14 * Math.sin(now * 1.3) + clamp((tip.water - tip.tide) * 1.6, -.4, .4) + (arrived ? .22 * Math.sin(now * 2.1) : 0) + tide.bend * .5, 5, dt);
    tide.asleep = ease(tide.asleep, options.asleep && !show && !finger ? 1 : 0, 2.5, dt);
    if (now > nextBlink) { blinking = now; nextBlink = now + (Math.random() < .22 ? .35 : random(2.2, 6)); }
    const lid = clamp(1 - Math.abs((now - blinking) / .11 - 1), 0, 1);
    tide.blink = Math.max(lid, extra.blink, tide.asleep);
    tide.jaw = ease(tide.jaw, extra.jaw, 22, dt);
    if (now > nextBreath) {
      nextBreath = now + (options.asleep ? 4.5 : random(3.5, 8));
      if (options.asleep) { const head = on(.6, .3); drifts.push({ kind: SLEEP, ...head, z: tide.z + .3, vx: .07, vy: .2, size: .07, grow: .02, age: 0, life: 3.2, tint: [.86, .95, 1] }); }
      else { const hole = on(.62, .2); for (let i = 0; i < 6; i++) bubble(hole.x + random(-.03, .03), hole.y + i * .03, tide.z, random(.01, .034), random(-.05, .05)); }
    }
    for (let i = drifts.length; i--;) {
      const d = drifts[i];
      d.age += dt;
      const sideways = d.vx + (d.kind === BUBBLE ? Math.sin(d.age * 5 + d.size * 400) * .05 : 0);
      // Air rises to the surface, wherever that is now.
      const [along, up] = d.kind === BUBBLE ? [Math.cos(tip.water), Math.sin(tip.water)] : [1, 0];
      d.x += (sideways * along - d.vy * up) * dt;
      d.y += (d.vy * along + sideways * up) * dt;
      d.size += (d.grow ?? 0) * dt;
      if (d.age > d.life) drifts.splice(i, 1);
    }
    return extra;
  }

  function render(extra: ReturnType<typeof perform>) {
    water!.viewport(0, 0, waterCanvas.width, waterCanvas.height);
    water!.useProgram(seaProgram);
    water!.uniform4f(seaAt.view, waterCanvas.width, waterCanvas.height, clock + 30, light.rays);
    water!.uniform3f(seaAt.top, ...light.top);
    water!.uniform3f(seaAt.middle, ...light.middle);
    water!.uniform3f(seaAt.deep, ...light.deep);
    water!.uniform3f(seaAt.sun, ...light.sun);
    water!.uniform1f(seaAt.stars, light.stars);
    water!.uniform1f(seaAt.level, tip.water);
    water!.drawArrays(water!.TRIANGLES, 0, 3);

    gl!.viewport(0, 0, tideCanvas.width, tideCanvas.height);
    gl!.clearColor(0, 0, 0, 0);
    gl!.clear(gl!.COLOR_BUFFER_BIT | gl!.DEPTH_BUFFER_BIT);
    gl!.enable(gl!.DEPTH_TEST);
    gl!.disable(gl!.BLEND);
    const k = unit * near2(tide.z) * 2;
    const bob = .035 * Math.sin(clock * 1.25);
    orca!.draw({
      time: clock, ...posture(extra),
      scale: [k / width, k / height], center: clip(tide.x + extra.x, tide.y + extra.y + bob, tide.z),
      blink: tide.blink, jaw: tide.jaw, flippers: tide.flippers, bend: tide.bend, phase: tide.phase, reach: tide.reach,
      breath: Math.sin(clock * (options.asleep ? .8 : 1.5)), depth: depth(tide.z),
      water: light.water, haze: smooth(.1, -2.2, tide.z) * .62, sun: light.sun,
    });
    gl!.enable(gl!.BLEND);
    gl!.blendFunc(gl!.ONE, gl!.ONE_MINUS_SRC_ALPHA);
    gl!.depthMask(false);
    gl!.useProgram(spriteProgram);
    gl!.bindVertexArray(empty);
    if (visit && clock - visit < 8) {
      const progress = (clock - visit) / 8;
      const x = schoolX(progress);
      const fade = smooth(0, .12, progress) * smooth(1, .88, progress);
      for (let i = 0; i < 5; i++) {
        const y = reachY * .32 + .11 * Math.sin(clock * 3 + i) + (i % 2 ? .14 : -.12);
        sprite(FISH, x - direction * i * .19, y, schoolDepth, .12, [.55, .92, 1], .72 * fade,
          direction < 0 ? Math.PI : 0, 0, 0, 1, -.4);
      }
    }
    if (show?.ready && show.act === "hoop") {
      const t = (clock - show.ready) / ACTS.hoop, pop = smooth(0, .16, t) * smooth(1, .86, t);
      // The far half is hidden behind Tide, the near half passes in front.
      sprite(RING, 0, .12, tide.z, .62 * pop, [1, .55, .18], 1, 0, -1, 0, .42, -.4);
      sprite(RING, 0, .12, tide.z, .62 * pop, [1, .72, .25], 1, 0, 1, 0, .42, .45);
    }
    if (show?.ready && show.act === "ball") sprite(BALL, ball.x, ball.y, tide.z + .1, .17, [1, 1, 1], 1, 0, 0, ball.spin, 1, .45);
    if (drawFish) sprite(FISH, drawFish.x, drawFish.y, tide.z + .1, .16, [1, .52, .22], 1, drawFish.turn, 0, 0, 1, .45);
    for (const d of drifts) {
      const fade = smooth(0, .12, d.age) * smooth(d.life, d.life * .7, d.age);
      if (d.kind === RING) { sprite(RING, d.x, d.y, d.z, d.size, d.tint, fade * .8, .5, 1, 0, .5, .45); sprite(RING, d.x, d.y, d.z, d.size, d.tint, fade * .8, .5, -1, 0, .5, .45); }
      else sprite(d.kind, d.x, d.y, d.z, d.size, d.kind === BUBBLE ? mix(d.tint, light.sun, .5) : d.tint, fade, d.kind === HEART ? Math.sin(d.age * 5) * .25 : 0, 0, 0, 1, .45);
    }
    gl!.bindVertexArray(null);
    gl!.depthMask(true);
    waterCanvas.dataset.ready = tideCanvas.dataset.ready = "true";
  }

  let frames = 0, spent = 0;
  function frame(now: number) {
    request = 0;
    if (signal.aborted || !visible || document.hidden || gl!.isContextLost() || water!.isContextLost()) { previous = 0; return; }
    const gap = previous ? (now - previous) / 1000 : 1 / 60;
    previous = now;
    if (options.still) { pose(); hold(); render(last); return; }
    // A phone that can't keep up gets fewer pixels. Low Power Mode holds every phone at 30 frames, which is fine.
    if (gap < .2) { frames++; spent += gap; if (frames === 90) { if (spent / frames > 1 / 26 && slow < 2) { slow++; measure(); } frames = 0; spent = 0; } }
    last = step(Math.min(gap, .05));
    render(last);
    request = requestAnimationFrame(frame);
  }
  /** Where Tide rests when nothing may move. */
  function pose() {
    Object.assign(tide, { x: 0, y: 0, z: 0, yaw: .42, pitch: .07, bank: .1, bend: .08, phase: 1.2, reach: .24, flippers: .1, jaw: 0, blink: options.asleep ? 1 : 0, asleep: options.asleep ? 1 : 0 });
    Object.assign(tip, { to: 0, water: 0, speed: 0, tide: 0 });
    last = { yaw: 0, pitch: 0, bank: 0, x: 0, y: 0, jaw: 0, blink: 0 };
    drifts.length = 0;
    show = null;
    drawFish = null;
    blown = false;
  }
  /** With motion off a trick is one picture, from its best moment. */
  let held: keyof typeof ACTS | null = null, letGo = 0;
  function hold() {
    if (!held) return;
    Object.assign(ball, { x: .95, y: .62, vy: 0 });
    show = { act: held, at: clock, ready: clock - ACTS[held] * (held === "ring" ? .3 : held === "fish" ? .46 : held === "spin" || held === "roll" ? .4 : .5) };
    last = perform(clock, 0);
    // What a trick has just let go of is still see-through.
    for (const drift of drifts) Object.assign(drift, { age: .8, x: drift.x + drift.vx * .8, y: drift.y + drift.vy * .8, size: drift.size + (drift.grow ?? 0) * .8 });
    tide.jaw = last.jaw;
    tide.blink = Math.max(tide.blink, last.blink);
  }
  function wake() { if (!request && !signal.aborted) request = requestAnimationFrame(frame); }

  const sizes = new ResizeObserver(() => { measure(); wake(); });
  sizes.observe(tideCanvas);
  const seen = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; wake(); });
  seen.observe(tideCanvas);
  document.addEventListener("visibilitychange", wake, { signal });
  measure();
  wake();

  function release() {
    cancelAnimationFrame(request);
    window.clearTimeout(letGo);
    sizes.disconnect();
    seen.disconnect();
    orca!.release();
    gl!.deleteProgram(spriteProgram);
    gl!.deleteVertexArray(empty);
    water!.deleteProgram(seaProgram);
  }
  signal.addEventListener("abort", release, { once: true });

  return {
    set(next) {
      const woke = options.asleep !== next.asleep;
      options = next;
      light = LIGHT[next.daytime];
      place();
      if (woke || next.still) {
        interruptVisit();
        goal.until = 0;
      }
      wake();
    },
    play(act) {
      if (!options.still) { start(act); return; }
      const sound = ACT_SOUNDS[act];
      if (sound) onSound(sound);
      held = act;
      window.clearTimeout(letGo);
      letGo = window.setTimeout(() => { held = null; wake(); }, 1_700);
      wake();
    },
    touchAt(x, y) {
      const distance = (along: number, up: number) => {
        const point = on(along, up);
        const [cx, cy] = clip(point.x, point.y, point.z);
        return Math.hypot(x - (cx + 1) * width / 2, y - (1 - cy) * height / 2);
      };
      const head = distance(.61, .1), belly = distance(.04, -.18);
      if (Math.min(head, belly) > unit * .42) return null;
      return head < belly ? "head" : "belly";
    },
    follow(point) {
      if (options.still) return;
      if (point) interruptVisit();
      if (point && show) stop();
      if (!point && finger) goal.until = clock + .9;
      finger = point;
    },
    tilt(level) { tip.to = options.still ? 0 : level ?? 0; },
    shake() {
      if (options.still) return;
      onSound("bubbles");
      for (let i = 0; i < 34; i++) bubble(random(-1.15, 1.15) * (reachX + .4), random(-1.1, .4) * (reachY + .3), random(-.9, .5), random(.012, .06), random(-.35, .35), random(.35, 1.1));
    },
    paint(context, w, h) {
      // In the middle and in full, wherever it was swimming and however the phone is held.
      const [before, extra, held] = [{ ...tide }, last, { ...tip }];
      Object.assign(tip, { water: 0, tide: 0 });
      Object.assign(tide, { x: 0, y: .1, z: 0, yaw: .5, pitch: .1, bank: .08, bend: .1, blink: 0, jaw: 0 });
      render({ yaw: 0, pitch: 0, bank: 0, x: 0, y: 0, jaw: 0, blink: 0 });
      // Filled edge to edge, like the screen, whatever the shape.
      const zoom = Math.max(w / width, h / height);
      for (const canvas of [waterCanvas, tideCanvas]) context.drawImage(canvas, (w - width * zoom) / 2, (h - height * zoom) / 2, width * zoom, height * zoom);
      Object.assign(tide, before);
      Object.assign(tip, held);
      render(extra);
    },
    release,
  };
}
