/**
 * Tide's body: the bundled model, how it bends and how light falls on it. Shared by the small portraits
 * (orca-renderer.ts) and the ocean (tide-ocean.ts). The numbers below fit this one file (docs/ORCA.md).
 */

// One indexed mesh with tightly packed position, normal, UV and index views, followed by its JPEG albedo.
async function loadModel() {
  const response = await fetch("/tide-v1.glb");
  if (!response.ok) throw new Error("Orca asset unavailable");
  const bytes = await response.arrayBuffer();
  const header = new DataView(bytes);
  if (header.getUint32(0, true) !== 0x46546c67) throw new Error("Invalid GLB");
  const length = header.getUint32(12, true);
  const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, length)));
  const view = (index: number) => {
    const { byteOffset = 0, byteLength } = gltf.bufferViews[index];
    return new Uint8Array(bytes, 28 + length + byteOffset, byteLength);
  };
  const url = URL.createObjectURL(new Blob([view(4)], { type: "image/jpeg" }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return { image, buffers: [view(0), view(1), view(2), view(3)], count: gltf.accessors[3].count as number, type: gltf.accessors[3].componentType as number };
  } finally {
    URL.revokeObjectURL(url);
  }
}

let model: ReturnType<typeof loadModel> | undefined;
export const orcaModel = () => model ??= loadModel().catch((error) => { model = undefined; throw error; });

const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv;
uniform vec4 pose;   // time, yaw, pitch, bank
uniform vec4 frame;  // viewport scale, center
uniform vec4 life;   // blink, jaw, flippers, sideways bend
uniform vec4 stroke; // tail phase, tail reach, breath, depth
out vec2 tex;
out vec3 surface;
out vec3 world;
out vec3 body;
mat2 rotate2(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c,s,-s,c);
}
void turn(inout vec2 p, inout vec2 n, vec2 at, float a) {
  mat2 r = rotate2(a);
  p = r*(p-at)+at;
  n = r*n;
}
void main() {
  // Nose along +x, back along +y. The body is two units long.
  vec3 p = vec3(position.z, position.y - 1.60, -position.x) / 3.50;
  vec3 n = vec3(normal.z, normal.y, -normal.x);
  body = p;
  p.yz *= 1. + stroke.z * .022 * (1.-smoothstep(.2,.75,abs(p.x)));
  // The lower jaw swings on a hinge under the eye.
  float lip = mix(-.012,-.055,clamp((p.x-.70)/.24,0.,1.));
  float jaw = life.y * smoothstep(.69,.78,p.x) * (1.-smoothstep(lip-.006,lip+.002,p.y));
  turn(p.xy, n.xy, vec2(.69,-.02), -.19*jaw);
  // Flippers row from the shoulder.
  float side = sign(p.z);
  float flipper = smoothstep(.17,.30,abs(p.z)) * step(.2,p.x);
  turn(p.yz, n.yz, vec2(-.15,.17*side), life.z*flipper*side);
  // The peduncle drives the stroke. Bend around the spine and let the
  // flukes trail, with the head counterbalancing the tail.
  float tail = smoothstep(.10,1.,-p.x);
  float beat = stroke.y * sin(stroke.x - 1.8*tail - abs(p.z)*.7);
  turn(p.xy, n.xy, vec2(-.18,0.), beat*tail);
  turn(p.xy, n.xy, vec2(.1,0.), -beat*.11*smoothstep(.1,.9,p.x));
  // Curve into a turn, nose first.
  turn(p.xz, n.xz, vec2(-.05,0.), -life.w*(1.-smoothstep(-1.,-.05,p.x)));
  turn(p.xz, n.xz, vec2(.2,0.), life.w*.55*smoothstep(.2,1.,p.x));
  mat2 roll = rotate2(pose.w);
  mat2 pitch = rotate2(pose.z);
  mat2 yaw = rotate2(pose.y);
  p.yz = roll*p.yz;   n.yz = roll*n.yz;
  p.xy = pitch*p.xy;  n.xy = pitch*n.xy;
  p.xz = yaw*p.xz;    n.xz = yaw*n.xz;
  surface = n;
  world = p;
  tex = uv;
  float w = 1. - p.z*.24;
  gl_Position = vec4(p.xy * frame.xy + frame.zw*w, (-p.z*.4 - stroke.w)*w, w);
}`;

const fragment = `#version 300 es
precision highp float;
uniform sampler2D skin;
uniform vec4 pose;
uniform vec4 life;
uniform vec4 water; // the color it fades into, and how far away it is
uniform vec3 sun;
in vec2 tex;
in vec3 surface;
in vec3 world;
in vec3 body;
out vec4 color;
// The net of light that waves throw on whatever swims below.
float net(vec2 p, float t) {
  vec2 i = p;
  float c = 1.;
  for (int k = 0; k < 3; k++) {
    float a = t*(1. - 3.5/float(k+1));
    i = p + vec2(cos(a-i.x)+sin(a+i.y), sin(a-i.y)+cos(a+i.x));
    c += 1./length(vec2(p.x/(sin(i.x+a)*200.), p.y/(cos(i.y+a)*200.)));
  }
  return pow(abs(1.17-pow(c/3.,1.4)),8.);
}
void main() {
  vec3 n = normalize(surface);
  vec3 v = normalize(vec3(0.,0.,4.17)-world);
  vec3 l = normalize(vec3(.30,.92,.42));
  vec3 albedo = pow(texture(skin,tex).rgb, vec3(1.15));
  float white = smoothstep(.18,.55,albedo.g);
  float up = n.y*.5+.5;
  float light = max(0.,dot(n,l));
  float rim = pow(1.-clamp(dot(n,v),0.,1.),2.6);
  vec3 h = normalize(l+v);
  float glint = pow(max(0.,dot(n,h)),70.);
  float gloss = pow(max(0.,dot(n,h)),12.);
  float waves = min(1.4, net(world.xz*3.1+world.y*1.3+vec2(pose.x*.12,0.)+12., pose.x*.55)) * smoothstep(-.05,.75,n.y);
  vec3 sea = water.rgb;
  // Black skin is really the color of the water around it; white skin glows a little from below.
  vec3 ink = vec3(.012,.020,.034) + sea*(.05+.30*up*up) + sun*.16*gloss;
  vec3 pearl = albedo*mix(sea*1.25+.16, sun*1.04, smoothstep(.0,.8,up*.72+light*.4));
  vec3 base = mix(ink+albedo*.35, pearl, white);
  base += sun*waves*mix(.20,.24,white);
  base += (sea*1.5+.10)*rim*mix(.75,.35,white);
  base += sun*glint*mix(.75,.25,white);
  // The mouth, seen only while the jaw opens.
  float lip = mix(-.012,-.055,clamp((body.x-.70)/.24,0.,1.));
  float mouth = smoothstep(.02,.16,life.y)*smoothstep(.70,.73,body.x)*(1.-smoothstep(.004,.0075,abs(body.y-lip)));
  base = mix(base, vec3(.78,.27,.34)*(.55+.4*up), mouth);
  // An eye that catches the light, with a lid.
  vec2 e = (body.xy-vec2(.763,.0245))/.0235;
  float r = length(e);
  if (r < 1.7 && abs(body.z) > .06) {
    base = mix(base, ink, (1.-smoothstep(1.2,1.6,r))*smoothstep(-1.5,-.9,e.x)*(1.-white)); // over the one in the photo
    float lid = mix(1.3,-1.05,life.x) - .22*e.x*e.x;
    float ball = (1.-smoothstep(.95,1.05,r))*(1.-smoothstep(lid-.08,lid+.08,e.y));
    vec3 iris = mix(vec3(.05,.13,.20), vec3(.27,.52,.64), smoothstep(-.9,.7,-e.y))*(1.-smoothstep(.78,1.,r));
    vec3 eye = mix(iris, vec3(.006,.010,.016), (1.-smoothstep(.5,.62,r)));
    eye += vec3(1.)*(1.-smoothstep(.2,.30,length(e-vec2(.24,.34))));
    eye += vec3(.55,.75,.85)*(1.-smoothstep(.08,.16,length(e+vec2(.26,.30))));
    base = mix(base, eye, ball);
    float crease = (1.-smoothstep(.04,.17,abs(e.y-lid)))*(1.-smoothstep(.9,1.2,r))*smoothstep(.55,.95,life.x);
    base = mix(base, sea*.9+.16, crease);
  }
  color = vec4(mix(base, sea, water.a), 1.);
}`;

export interface OrcaPose {
  time: number;
  yaw: number;
  pitch: number;
  bank: number;
  /** Clip-space scale and center. */
  scale: [number, number];
  center: [number, number];
  blink?: number;
  jaw?: number;
  flippers?: number;
  bend?: number;
  phase?: number;
  reach?: number;
  breath?: number;
  /** Larger is nearer. */
  depth?: number;
  /** The water around it, 0–1, and how much of it lies between Tide and you. */
  water?: readonly [number, number, number];
  haze?: number;
  sun?: readonly [number, number, number];
}

export const DAYLIGHT = { water: [.07, .42, .60], sun: [.92, 1, 1] } as const;

export function buildProgram(gl: WebGL2RenderingContext, vertexSource: string, fragmentSource: string): WebGLProgram | null {
  const program = gl.createProgram()!;
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  gl.deleteProgram(program);
  return null;
}

/** Puts Tide on the graphics chip. Null when this device can't draw it. */
export function createOrca(gl: WebGL2RenderingContext, asset: Awaited<ReturnType<typeof loadModel>>): { draw(pose: OrcaPose): void; release(): void } | null {
  const program = buildProgram(gl, vertex, fragment);
  if (!program) return null;
  const texture = gl.createTexture();
  const array = gl.createVertexArray();
  const buffers = asset.buffers.map(() => gl.createBuffer());
  gl.bindVertexArray(array);
  asset.buffers.forEach((data, i) => {
    const target = i === 3 ? gl.ELEMENT_ARRAY_BUFFER : gl.ARRAY_BUFFER;
    gl.bindBuffer(target, buffers[i]);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    if (i < 3) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, i === 2 ? 2 : 3, gl.FLOAT, false, 0, 0);
    }
  });
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, asset.image);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.bindVertexArray(null);
  const at = Object.fromEntries(["pose", "frame", "life", "stroke", "water", "sun"].map((name) => [name, gl.getUniformLocation(program, name)]));
  return {
    draw(p) {
      gl.useProgram(program);
      gl.bindVertexArray(array);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      const [r, g, b] = p.water ?? DAYLIGHT.water;
      gl.uniform4f(at.pose, p.time, p.yaw, p.pitch, p.bank);
      gl.uniform4f(at.frame, ...p.scale, ...p.center);
      gl.uniform4f(at.life, p.blink ?? 0, p.jaw ?? 0, p.flippers ?? 0, p.bend ?? 0);
      gl.uniform4f(at.stroke, p.phase ?? p.time * 2.55, p.reach ?? .3, p.breath ?? 0, p.depth ?? 0);
      gl.uniform4f(at.water, r, g, b, p.haze ?? 0);
      gl.uniform3f(at.sun, ...p.sun ?? DAYLIGHT.sun);
      gl.drawElements(gl.TRIANGLES, asset.count, asset.type, 0);
      gl.bindVertexArray(null);
    },
    release() {
      buffers.forEach((buffer) => gl.deleteBuffer(buffer));
      gl.deleteVertexArray(array);
      gl.deleteProgram(program);
      gl.deleteTexture(texture);
    },
  };
}
