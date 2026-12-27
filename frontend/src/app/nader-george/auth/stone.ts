import type { Box, Carving } from './inscription';

/**
 * Lit stone, drawn on one WebGL canvas.
 *
 * Everything carved is painted in a flat map: red is depth, green is gilding and
 * blue is a recessed panel. The shader turns the map into relief, so a torch near
 * the surface catches the edges and drops shadows into the cuts.
 */

const slabVertex = `#version 300 es
uniform vec2 size;
uniform float open;
in vec2 corner;
in float side;
out vec2 at;
void main() {
  float half_ = size.x * 0.5;
  // Hinged on the outer edge, swinging away from the viewer.
  float reach = corner.x * half_;
  float angle = open * 1.5;
  float x = cos(angle) * reach;
  float z = sin(angle) * reach;
  float depth = 1.0 + z / (size.x * 0.5 + size.y * 0.75);
  float sx = side < 0.0 ? x : size.x - x;
  at = vec2(side < 0.0 ? reach : size.x - reach, corner.y * size.y);
  vec2 ndc = vec2(sx / half_ - 1.0, 1.0 - corner.y * 2.0);
  gl_Position = vec4(ndc, 0.0, depth);
}`;

const slabFragment = `#version 300 es
precision highp float;
uniform sampler2D carved;
uniform sampler2D grain;
uniform vec2 size;
uniform vec2 torch;
uniform float day, flame, glow, open, doors, relief;
in vec2 at;
out vec4 color;

float depth(vec2 p, float lod) {
  vec4 m = textureLod(carved, p / size, lod);
  return m.r + m.b * 0.8;
}

void main() {
  vec4 map = texture(carved, at / size);
  vec4 fine = texture(grain, at / 190.0);
  vec4 broad = texture(grain, at / 830.0 + 0.37);
  float here = depth(at, 0.0);

  vec2 e = vec2(1.0, 0.0);
  vec2 slope =
    vec2(depth(at + e.xy, 0.0) - depth(at - e.xy, 0.0), depth(at + e.yx, 0.0) - depth(at - e.yx, 0.0)) * 0.55
    + vec2(depth(at + e.xy * 2.0, 1.6) - depth(at - e.xy * 2.0, 1.6), depth(at + e.yx * 2.0, 1.6) - depth(at - e.yx * 2.0, 1.6)) * 0.6;
  vec2 rough = ((fine.gb - 0.5) * 0.4 + (broad.gb - 0.5) * 0.22) * mix(1.0, 0.5, day);
  vec3 normal = normalize(vec3(slope * relief + rough * (1.0 - map.g * 0.6), 1.0));

  vec2 away = torch - at;
  float reach = 250.0 + 0.2 * min(size.x, 1500.0);
  vec3 fire = normalize(vec3(away, 120.0));
  float falloff = flame / (1.0 + dot(away, away) / (reach * reach));
  falloff *= falloff;
  vec3 sun = normalize(vec3(-0.62, -0.68, 0.52));
  vec3 light = normalize(mix(fire, sun, day));

  // Walk from the cut toward the light and see whether an edge blocks it.
  float shade = 1.0;
  if (here > 0.03) {
    vec2 step_ = normalize(light.xy + 1e-4) * 1.15;
    float climb = light.z / max(length(light.xy), 0.05) * 1.15 / 7.0;
    for (int i = 1; i < 11; i++) {
      float gap = here - depth(at + step_ * float(i), 0.0) - climb * float(i);
      shade = min(shade, 1.0 - smoothstep(0.0, 0.45, gap));
    }
  }

  float mottle = fine.r * 0.65 + broad.r * 0.55;
  vec3 granite = mix(vec3(0.115, 0.034, 0.024), vec3(0.36, 0.115, 0.075), mottle);
  granite = mix(granite, vec3(0.5, 0.25, 0.18), smoothstep(0.7, 0.82, fine.a) * 0.6);
  granite *= 1.0 - smoothstep(0.32, 0.2, fine.a) * 0.75;
  vec3 limestone = mix(vec3(0.58, 0.41, 0.26), vec3(0.86, 0.7, 0.51), mottle);
  vec3 stone = mix(granite, limestone, day);
  stone *= 1.0 - map.r * mix(0.3, 0.38, day);
  // Text sits in the niche: dark enough by torchlight, pale enough by day.
  stone *= 1.0 - map.b * 0.9 * (1.0 - day);
  stone = mix(stone, vec3(1.0, 0.93, 0.82), map.b * 0.85 * day);
  vec3 gilt = mix(vec3(1.0, 0.56, 0.16), vec3(0.62, 0.27, 0.045), day);
  float gilded = map.g * smoothstep(0.1, 0.5, map.r);
  vec3 base = mix(stone, gilt, gilded);

  vec3 warm = mix(vec3(1.0, 0.66, 0.38) * 3.1, vec3(1.0, 0.94, 0.84) * 1.55, day);
  float lit = max(dot(normal, light), 0.0) * shade;
  vec3 halfway = normalize(light + vec3(0.0, 0.0, 1.0));
  float shine = pow(max(dot(normal, halfway), 0.0), mix(26.0, 14.0, gilded)) * shade;
  vec3 ambient = mix(vec3(0.1, 0.075, 0.075), vec3(0.34, 0.33, 0.35), day) * (1.0 + gilded * 2.2);
  float strength = mix(falloff, 0.86 + falloff * 0.18, day);
  vec3 result = base * (ambient + warm * lit * strength);
  result += warm * shine * strength * mix(0.018, 0.34, gilded) * mix(vec3(1.0), gilt, gilded);

  // Hold the torchlight back behind text, but not on the gilding.
  result *= 1.0 - map.b * 0.68 * (1.0 - gilded) * (1.0 - day);

  if (doors > 0.5) {
    float seam = abs(at.x - size.x * 0.5);
    // The niche is set over the join, so nothing shines through it while shut.
    float covered = smoothstep(0.0, 0.3, map.b) * (1.0 - smoothstep(0.0, 0.05, open));
    result *= mix(smoothstep(-0.4, 1.7, seam), 1.0, covered);
    float leak = glow * (exp(-seam / 2.2) * 2.2 + exp(-seam / 46.0) * 0.17) * (1.0 - covered);
    result += vec3(1.0, 0.6, 0.24) * leak * mix(1.0, 0.7, day);
    result *= 1.0 - open * 0.72;
    result += vec3(1.0, 0.55, 0.2) * open * exp(-seam / 90.0) * 0.45;
  }
  vec2 v = at / size - 0.5;
  result *= 1.0 - dot(v, v) * mix(0.75, 0.16, day);
  color = vec4(pow(1.0 - exp(-result * 1.25), vec3(1.0 / 2.2)), 1.0);
}`;

const chipVertex = `#version 300 es
uniform vec2 size;
uniform float ratio;
in vec4 chip;
out float life;
void main() {
  life = chip.w;
  gl_Position = vec4(chip.x / size.x * 2.0 - 1.0, 1.0 - chip.y / size.y * 2.0, 0.0, 1.0);
  gl_PointSize = chip.z * ratio;
}`;

const chipFragment = `#version 300 es
precision mediump float;
uniform float day;
in float life;
out vec4 color;
void main() {
  float a = min(life * 2.0, 1.0);
  color = vec4(mix(vec3(0.86, 0.5, 0.32), vec3(0.5, 0.33, 0.2), day) * a, a);
}`;

/** A tiling texture: tone, surface slope and speckle. */
function grainPixels(n: number) {
  const layer = (cells: number, seed: number) => {
    let s = seed;
    const values = Float32Array.from({ length: cells * cells }, () => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    });
    return (x: number, y: number) => {
      const u = (x / n) * cells;
      const v = (y / n) * cells;
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const ease = (t: number) => t * t * (3 - 2 * t);
      const [a, b] = [ease(u - i), ease(v - j)];
      const get = (p: number, q: number) => values[(q % cells) * cells + (p % cells)];
      return (
        (get(i, j) * (1 - a) + get(i + 1, j) * a) * (1 - b) +
        (get(i, j + 1) * (1 - a) + get(i + 1, j + 1) * a) * b
      );
    };
  };
  const tone = [layer(6, 11), layer(17, 23), layer(47, 37), layer(128, 53)];
  const fleck = [layer(64, 71), layer(110, 89)];
  const height = new Float32Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      height[y * n + x] =
        tone[0](x, y) * 0.34 + tone[1](x, y) * 0.27 + tone[2](x, y) * 0.22 + tone[3](x, y) * 0.17;
  const pixels = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const right = height[y * n + ((x + 1) % n)];
      const below = height[((y + 1) % n) * n + x];
      pixels[i * 4] = height[i] * 255;
      pixels[i * 4 + 1] = 128 + Math.max(-1, Math.min(1, (height[i] - right) * 9)) * 127;
      pixels[i * 4 + 2] = 128 + Math.max(-1, Math.min(1, (height[i] - below) * 9)) * 127;
      pixels[i * 4 + 3] = (fleck[0](x, y) * 0.5 + fleck[1](x, y) * 0.5) * 255;
    }
  return pixels;
}

export interface Panel extends Box {
  /** 0 to 1. Fields sit deeper than the niche around them. */
  depth: number;
  radius: number;
}

export interface Scene {
  carvings: Carving[];
  panels: Panel[];
}

interface Cut {
  carving: Carving;
  depth: number;
  gold: number;
  x: number;
  y: number;
  sx: number;
  sy: number;
  leaving: boolean;
}

export interface Stone {
  resize(width: number, height: number): void;
  setScene(scene: Scene): void;
  setDay(day: boolean): void;
  /** Light behind the doors, from 0 to 1. */
  setGlow(glow: number): void;
  /** Follow the pointer. Null returns the torch to its own drift. */
  point(at: { x: number; y: number } | null): void;
  /** Stops drawing while nobody can see the stone. */
  rest(resting: boolean): void;
  /** Bring the torch to the middle for a moment. */
  present(): void;
  jolt(): void;
  openDoors(): Promise<void>;
  destroy(): void;
}

function makeProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost())
    throw new Error(
      gl
        .getAttachedShaders(program)!
        .map((shader) => gl.getShaderInfoLog(shader))
        .join('\n')
    );
  const uniforms = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    uniform(name: string) {
      if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(program, name));
      return uniforms.get(name)!;
    },
  };
}

function makePipeline(gl: WebGL2RenderingContext) {
  const slab = makeProgram(gl, slabVertex, slabFragment);
  const chip = makeProgram(gl, chipVertex, chipFragment);

  const slabArray = gl.createVertexArray();
  gl.bindVertexArray(slabArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  const leaf = (side: number) =>
    [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]].flatMap(([x, y]) => [x, y, side]);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([...leaf(-1), ...leaf(1)]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(slab.program, 'corner');
  const side = gl.getAttribLocation(slab.program, 'side');
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 12, 0);
  gl.enableVertexAttribArray(side);
  gl.vertexAttribPointer(side, 1, gl.FLOAT, false, 12, 8);

  const chipArray = gl.createVertexArray();
  gl.bindVertexArray(chipArray);
  const chipBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, chipBuffer);
  const chipAt = gl.getAttribLocation(chip.program, 'chip');
  gl.enableVertexAttribArray(chipAt);
  gl.vertexAttribPointer(chipAt, 4, gl.FLOAT, false, 0, 0);

  const texture = (unit: number, wrap: number) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  };
  texture(1, gl.REPEAT);
  const n = 256;
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, grainPixels(n));
  gl.generateMipmap(gl.TEXTURE_2D);
  texture(0, gl.CLAMP_TO_EDGE);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return { slab, chip, slabArray, chipArray, chipBuffer };
}

const approach = (from: number, to: number, rate: number) =>
  Math.abs(to - from) < 0.002 ? to : from + (to - from) * rate;

export function createStone(
  canvas: HTMLCanvasElement,
  { doors, still, onChip }: { doors: boolean; still: boolean; onChip: () => void }
): Stone {
  const gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'low-power' });
  const plain = gl ? null : canvas.getContext('2d');
  let pipeline = gl && makePipeline(gl);
  const map = document.createElement('canvas');
  const pen = map.getContext('2d', { alpha: false })!;

  let width = 0;
  let height = 0;
  let ratio = 1;
  let scene: Scene = { carvings: [], panels: [] };
  const cuts = new Map<string, Cut>();
  let chips: { x: number; y: number; vx: number; vy: number; size: number; life: number }[] = [];
  let dirty = true;
  let first = true;
  let targetDay = 0;
  let day: number | null = null;
  let targetGlow = 0;
  let glow = 0;
  let open = 0;
  let opening: { from: number; done: () => void } | null = null;
  let shake = 0;
  let pointer: { x: number; y: number } | null = null;
  let lure: { x: number; y: number; until: number } | null = null;
  const torch = { x: 0, y: 0, placed: false };
  let frame = 0;
  let last = 0;
  let lost = false;
  let resting = false;

  function paint() {
    const scale = map.width / width;
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    pen.globalCompositeOperation = 'source-over';
    pen.fillStyle = '#000';
    pen.fillRect(0, 0, width, height);
    pen.globalCompositeOperation = 'lighten';
    const all = [...cuts.values()];
    for (const cut of all) if (cut.carving.behind) engrave(cut, scale);
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    pen.globalCompositeOperation = 'source-over';
    for (const { x, y, w, h, radius, depth } of scene.panels) {
      pen.fillStyle = `rgb(0 0 ${Math.round(depth * 255)})`;
      pen.beginPath();
      pen.roundRect(x, y, w, h, radius);
      pen.fill();
    }
    pen.globalCompositeOperation = 'lighten';
    for (const cut of all) if (!cut.carving.behind) engrave(cut, scale);
  }

  function engrave(cut: Cut, scale: number) {
    const style = `rgb(${Math.round(cut.depth * 255)} ${Math.round(cut.gold * cut.depth * 255)} 0)`;
    pen.setTransform(scale * cut.sx, 0, 0, scale * cut.sy, scale * cut.x, scale * cut.y);
    if (cut.carving.stroke) {
      pen.lineCap = 'round';
      pen.lineWidth = cut.carving.stroke;
      pen.strokeStyle = style;
      pen.stroke(cut.carving.path);
    } else {
      pen.fillStyle = style;
      pen.fill(cut.carving.path);
      // The outlines are fine, so widen the cut by about a pixel.
      pen.lineWidth = 0.9 / Math.abs(cut.sx);
      pen.strokeStyle = style;
      pen.stroke(cut.carving.path);
    }
  }

  function advance(seconds: number) {
    const slide = still ? 1 : 1 - Math.exp(-seconds * 13);
    for (const [key, cut] of cuts) {
      const { carving } = cut;
      const goal = cut.leaving ? 0 : 1;
      const gold = carving.gold ? 1 : 0;
      if (
        cut.depth === goal &&
        cut.gold === gold &&
        cut.x === carving.x &&
        cut.y === carving.y &&
        cut.sx === carving.sx
      )
        continue;
      dirty = true;
      cut.depth = still
        ? goal
        : goal
          ? Math.min(1, cut.depth + seconds / 0.32)
          : Math.max(0, cut.depth - seconds / 0.18);
      cut.gold = still ? gold : approach(cut.gold, gold, 1 - Math.exp(-seconds * 5));
      cut.x = Math.abs(cut.x - carving.x) < 0.05 ? carving.x : approach(cut.x, carving.x, slide);
      cut.y = Math.abs(cut.y - carving.y) < 0.05 ? carving.y : approach(cut.y, carving.y, slide);
      const near = Math.abs(cut.sx - carving.sx) < 1e-4;
      cut.sx = near ? carving.sx : cut.sx + (carving.sx - cut.sx) * slide;
      cut.sy = near ? carving.sy : cut.sy + (carving.sy - cut.sy) * slide;
      if (cut.leaving && cut.depth === 0) cuts.delete(key);
    }
    for (const chip of chips) {
      chip.vy += 900 * seconds;
      chip.x += chip.vx * seconds;
      chip.y += chip.vy * seconds;
      chip.life -= seconds * 1.5;
    }
    chips = chips.filter((chip) => chip.life > 0);
  }

  function shed(x: number, y: number, count: number, spread: number) {
    if (still) return;
    for (let i = 0; i < count; i++)
      chips.push({
        x: x + (Math.random() - 0.5) * spread,
        y: y + (Math.random() - 0.5) * Math.min(spread, 34),
        vx: (Math.random() - 0.5) * 130,
        vy: -Math.random() * 150,
        size: 1 + Math.random() * 2.6,
        life: 0.6 + Math.random() * 0.5,
      });
  }

  function draw(time: number) {
    if (!gl || !pipeline) return;
    const { slab, chip, slabArray, chipArray, chipBuffer } = pipeline;
    if (dirty) {
      paint();
      gl.activeTexture(gl.TEXTURE0);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, map);
      gl.generateMipmap(gl.TEXTURE_2D);
      dirty = false;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(slab.program);
    const offset = shake ? Math.sin(time / 17) * shake * 5 : 0;
    const flame = still ? 1 : 1 + Math.sin(time / 93) * 0.025 + Math.sin(time / 41) * 0.018 + Math.sin(time / 610) * 0.03;
    gl.uniform1i(slab.uniform('carved'), 0);
    gl.uniform1i(slab.uniform('grain'), 1);
    gl.uniform2f(slab.uniform('size'), width, height);
    gl.uniform2f(slab.uniform('torch'), torch.x + offset * 6, torch.y);
    gl.uniform1f(slab.uniform('day'), day ?? 0);
    gl.uniform1f(slab.uniform('flame'), flame);
    gl.uniform1f(slab.uniform('glow'), glow);
    gl.uniform1f(slab.uniform('open'), open + (shake ? Math.abs(offset) * 0.0016 : 0));
    gl.uniform1f(slab.uniform('doors'), doors ? 1 : 0);
    gl.uniform1f(slab.uniform('relief'), 2.6);
    gl.bindVertexArray(slabArray);
    gl.drawArrays(gl.TRIANGLES, 0, 12);
    if (chips.length) {
      gl.useProgram(chip.program);
      gl.uniform2f(chip.uniform('size'), width, height);
      gl.uniform1f(chip.uniform('ratio'), ratio);
      gl.uniform1f(chip.uniform('day'), day ?? 0);
      gl.bindVertexArray(chipArray);
      gl.bindBuffer(gl.ARRAY_BUFFER, chipBuffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array(chips.flatMap(({ x, y, size, life }) => [x, y, size, life])),
        gl.DYNAMIC_DRAW
      );
      gl.drawArrays(gl.POINTS, 0, chips.length);
    }
  }

  // Without WebGL the signs are still legible, as flat ink on plain stone.
  function drawPlain() {
    if (!plain) return;
    const scale = canvas.width / width;
    plain.setTransform(1, 0, 0, 1, 0, 0);
    plain.clearRect(0, 0, canvas.width, canvas.height);
    if (open >= 1) return;
    plain.fillStyle = targetDay ? '#dcc4a4' : '#2b1310';
    plain.fillRect(0, 0, canvas.width, canvas.height);
    for (const { carving, depth, gold, x, y, sx, sy } of cuts.values()) {
      plain.globalAlpha = depth;
      plain.setTransform(scale * sx, 0, 0, scale * sy, scale * x, scale * y);
      const ink = gold > 0.5 ? (targetDay ? '#8a4a12' : '#e9a94c') : targetDay ? '#a8835c' : '#5d3027';
      if (carving.stroke) {
        plain.lineWidth = carving.stroke;
        plain.strokeStyle = ink;
        plain.stroke(carving.path);
      } else {
        plain.fillStyle = ink;
        plain.fill(carving.path);
      }
    }
    plain.globalAlpha = 1;
  }

  function tick(time: number) {
    frame = 0;
    if (lost || !width) return;
    const busy = dirty || opening || shake > 0 || chips.length > 0;
    // The flame alone doesn't need every frame.
    if (!busy && !still && time - last < 30) return schedule();
    const seconds = Math.min(0.05, (time - last) / 1000 || 0.016);
    last = time;
    advance(seconds);

    day = day === null || still ? targetDay : approach(day, targetDay, 1 - Math.exp(-seconds * 4));
    glow = still ? targetGlow : approach(glow, targetGlow, 1 - Math.exp(-seconds * 3.5));
    shake = Math.max(0, shake - seconds * 2.4);
    if (lure && time > lure.until) lure = null;
    const goal = lure ??
      pointer ?? {
        x: width * (0.5 + 0.24 * Math.sin(time / 3100)),
        y: Math.min(height, 900) * (0.3 + 0.1 * Math.sin(time / 2300)),
      };
    if (!torch.placed || still) {
      torch.x = still ? width * 0.36 : goal.x;
      torch.y = still ? Math.min(height, 900) * 0.2 : goal.y;
      torch.placed = true;
    } else {
      const pull = 1 - Math.exp(-seconds * (lure ? 8 : 5));
      torch.x += (goal.x - torch.x) * pull;
      torch.y += (goal.y - torch.y) * pull;
    }
    if (opening) {
      const t = Math.min(1, (time - opening.from) / 1900);
      open = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      if (t === 1) {
        opening.done();
        opening = null;
      }
    }
    if (gl) draw(time);
    else {
      drawPlain();
      dirty = false;
    }
    const settling = [...cuts.values()].some(
      (cut) => cut.leaving || cut.depth < 1 || cut.gold !== (cut.carving.gold ? 1 : 0)
    );
    if ((!still && gl) || settling || opening || glow !== targetGlow) schedule();
  }

  function schedule() {
    if (!frame && !resting) frame = requestAnimationFrame(tick);
  }

  function onLost(event: Event) {
    event.preventDefault();
    lost = true;
  }
  function onRestored() {
    pipeline = gl && makePipeline(gl);
    lost = false;
    dirty = true;
    schedule();
  }
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  return {
    resize(w, h) {
      if (w === width && h === height) return;
      width = w;
      height = h;
      // Fill rate is the real cost, so cap the pixels rather than the density.
      const density = Math.min(window.devicePixelRatio || 1, 2);
      ratio = Math.min(density, Math.sqrt(2_600_000 / (w * h)));
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      map.width = canvas.width;
      map.height = canvas.height;
      dirty = true;
      schedule();
    },
    setScene(next) {
      scene = next;
      const keys = new Set(next.carvings.map(({ key }) => key));
      for (const [key, cut] of cuts) if (!keys.has(key)) cut.leaving = true;
      for (const carving of next.carvings) {
        const existing = cuts.get(carving.key);
        if (existing) {
          existing.carving = carving;
          existing.leaving = false;
          continue;
        }
        const { x, y, sx, sy, center } = carving;
        cuts.set(carving.key, {
          carving, x, y, sx, sy,
          depth: first ? 1 : 0,
          gold: first && carving.gold ? 1 : 0,
          leaving: false,
        });
        if (center && !first) {
          shed(center.x, center.y, 12, 30);
          lure = { x: center.x + 70, y: center.y - 46, until: performance.now() + 1100 };
          onChip();
        }
      }
      first = false;
      dirty = true;
      schedule();
    },
    setDay(value) {
      targetDay = value ? 1 : 0;
      schedule();
    },
    setGlow(value) {
      targetGlow = value;
      schedule();
    },
    point(at) {
      pointer = at;
    },
    rest(value) {
      resting = value;
      if (!value) return schedule();
      cancelAnimationFrame(frame);
      frame = 0;
    },
    present() {
      lure = { x: width * 0.6, y: height * 0.42, until: performance.now() + 6000 };
      schedule();
    },
    jolt() {
      if (still) return;
      shake = 1;
      shed(width / 2, 20, 46, width * 0.5);
      schedule();
    },
    openDoors() {
      return new Promise((done) => {
        if (still || !gl) {
          open = 1;
          schedule();
          done();
          return;
        }
        opening = { from: performance.now(), done };
        schedule();
      });
    },
    destroy() {
      cancelAnimationFrame(frame);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    },
  };
}
