import { onStillChange, prefersStill } from "@/lib/pwa/motion-tokens";

// Tide's bundled GLB has one indexed mesh with tightly packed position,
// normal, UV and index views, followed by its JPEG albedo. See docs/ORCA.md.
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

const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv;
uniform vec4 pose; // time, yaw, pitch, bank
uniform vec4 frame; // viewport scale, center
out vec2 tex;
out vec3 surface;
out vec3 world;
mat2 rotate2(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c,s,-s,c);
}
void main() {
  vec3 p = vec3(position.z, position.y - 1.60, -position.x) / 3.50;
  vec3 n = vec3(normal.z, normal.y, -normal.x);
  // The peduncle drives the stroke. Bend around the spine and let the
  // flukes trail, with the head counterbalancing the tail.
  float tail = smoothstep(.10,1.,-p.x);
  float phase = pose.x * 2.55;
  float bend = .30 * tail * sin(phase - 1.8*tail - abs(p.z)*.7);
  p.xy -= vec2(-.18, 0.);
  p.xy = rotate2(bend)*p.xy;
  p.xy += vec2(-.18, 0.);
  n.xy = rotate2(bend*1.55)*n.xy;
  mat2 roll = rotate2(pose.w);
  mat2 pitch = rotate2(pose.z);
  mat2 yaw = rotate2(pose.y);
  p.yz = roll*p.yz;
  n.yz = roll*n.yz;
  p.xy = pitch*p.xy;
  n.xy = pitch*n.xy;
  p.xz = yaw*p.xz;
  n.xz = yaw*n.xz;
  surface = n;
  world = p;
  tex = uv;
  float w = 1. - p.z*.24;
  gl_Position = vec4(p.xy * frame.xy + frame.zw*w, -p.z*.54, w);
}`;

const fragment = `#version 300 es
precision highp float;
uniform sampler2D skin;
uniform vec4 pose;
in vec2 tex;
in vec3 surface;
in vec3 world;
out vec4 color;
void main() {
  vec3 n = normalize(surface);
  vec3 v = normalize(vec3(0.,0.,4.17)-world);
  vec3 l = normalize(vec3(.34,.9,.48));
  vec3 albedo = texture(skin,tex).rgb;
  float light = max(0.,dot(n,l));
  float rim = pow(1.-clamp(dot(n,v),0.,1.),3.);
  float glint = pow(max(0.,dot(n,normalize(l+v))),40.);
  float u = world.x*15. + world.z*9. + pose.x*.72;
  float ripple = pow(max(0.,cos(u + 2.*sin(world.y*13.+pose.x+sin(u*.6)))),12.);
  vec3 base = albedo * vec3(.85,1.,1.05) * (.73+.38*light);
  vec3 sheen = vec3(.29,.70,.94)*(.06+.13*light+.35*rim+.13*ripple*light);
  color = vec4(base+sheen+vec3(.56,.87,1.)*glint*.42,1.);
}`;

export async function mountOrca(canvas: HTMLCanvasElement, signal: AbortSignal) {
  const scene = canvas.parentElement!;
  const lagoon = scene.closest<HTMLElement>(".tide-lagoon");
  const small = scene.dataset.size === "bar";
  // Keep the drawing buffer stable across rotation and sheet resizes.
  // Match the SVG viewBoxes and let object-fit scale the composited frame.
  canvas.width = small ? 260 : 900;
  canvas.height = small ? 156 : 550;
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "low-power" });
  if (!gl || signal.aborted) return;
  const asset = await (model ??= loadModel().catch(error => { model = undefined; throw error; }));
  if (signal.aborted || gl.isContextLost()) return;
  const program = gl.createProgram()!;
  const texture = gl.createTexture();
  const buffers = asset.buffers.map(() => gl.createBuffer());
  let request = 0;
  /** The last frame stays on the canvas, which its sheet still shows while sliding away. */
  function release() {
    cancelAnimationFrame(request);
    buffers.forEach(buffer => gl!.deleteBuffer(buffer));
    gl!.deleteProgram(program);
    gl!.deleteTexture(texture);
  }
  function dispose() {
    delete canvas.dataset.ready; // Back to the drawing.
    release();
  }
  signal.addEventListener("abort", release, { once: true });
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    dispose();
    return;
  }
  gl.useProgram(program);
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
  gl.enable(gl.DEPTH_TEST);
  if (gl.getError() !== gl.NO_ERROR) { dispose(); return; }
  const pose = gl.getUniformLocation(program, "pose");
  const frame = gl.getUniformLocation(program, "frame");
  let visible = true;
  let previous = 0, clock = 0, facing = 0, shift = 0;
  let started = performance.now();
  const draw = (now: number) => {
    request = 0;
    if (!visible || document.hidden || signal.aborted || gl.isContextLost()) return;
    const act = scene.dataset.act;
    const progress = prefersStill() ? 1 : Math.min(1, Math.max(0, (now - started) / 1600));
    const playing = act !== "idle" && progress < 1;
    const ambient = !prefersStill() && !scene.hasAttribute("data-still");
    const target = lagoon?.style.getPropertyValue("--tide-face") === "-1" ? 1 : 0;
    const offset = parseFloat(lagoon?.style.getPropertyValue("--tide-x") || "0");
    if ((ambient || playing) && now-previous < (small && !playing ? 65 : 30)) {
      request = requestAnimationFrame(draw);
      return;
    }
    const dt = Math.min(.08, (now - previous) / 1000);
    const blend = prefersStill() || !ambient && !playing ? 1 : 1 - Math.exp(-dt * 8);
    facing += (target - facing) * blend;
    shift += (offset - shift) * blend;
    if (ambient || playing || Math.abs(target-facing) > .001 || Math.abs(offset-shift) > .1) request = requestAnimationFrame(draw);
    previous = now;
    if (ambient) clock += dt;
    const beat = playing ? Math.sin(progress * Math.PI) : 0;
    const turn = Math.PI * (1 - Math.cos(progress * Math.PI));
    const wave = Math.sin(clock * 2.55);
    let yaw = .46 + .13 * Math.sin(clock*.76);
    let pitch = .095 + .047 * wave;
    let bank = .12 + .11 * Math.cos(clock*1.22);
    let size = 133 * Number(scene.dataset.scale);
    let travel = shift;
    let lift = -7 + 4 * Math.sin(clock*1.4);
    switch (act) {
      case "spin": yaw += turn; break;
      case "flip": pitch += turn; size *= 1 - .41*beat; lift += 15*beat; break;
      case "hoop":
        travel -= 34 * Math.sin(turn);
        lift += 28 * beat;
        pitch += .24 * Math.sin(turn);
        break;
      case "fish": pitch += .27 * beat; lift += 5*beat; break;
      case "ball": pitch += .28 * beat * Math.cos((progress - .39) * 18.5); break;
      case "splash": pitch -= .34 * Math.sin(turn); break;
      case "pet": bank += .6*beat; yaw += .45*beat; lift += 8*beat; break;
    }
    yaw += facing * (Math.PI - 2*yaw);
    const w = canvas.width, h = canvas.height;
    const unit = 2 * (small ? Math.min(w/310, h/186) : Math.min(w/360, h/220));
    gl.uniform4f(pose, clock, yaw, pitch, bank);
    gl.uniform4f(frame, size*unit/w, size*unit/h, travel*unit/w, (lift+(small ? 8 : 0))*unit/h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES, asset.count, asset.type, 0);
    if (!canvas.dataset.ready) canvas.dataset.ready = "true";
  };
  function wake() {
    if (!request) request = requestAnimationFrame(draw);
  }
  const controls = new MutationObserver(changes => {
    if (changes.some(c => c.attributeName === "data-replay" || c.attributeName === "data-act")) started = performance.now();
    wake();
  });
  const visibility = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; wake(); });
  visibility.observe(canvas);
  wake();
  controls.observe(scene, { attributes: true });
  if (lagoon) controls.observe(lagoon, { attributeFilter: ["style"] });
  document.addEventListener("visibilitychange", wake, { signal });
  signal.addEventListener("abort", onStillChange(wake), { once: true });
  canvas.addEventListener("webglcontextlost", dispose, { signal });
  signal.addEventListener("abort", () => {
    visibility.disconnect();
    controls.disconnect();
  }, { once: true });
}
