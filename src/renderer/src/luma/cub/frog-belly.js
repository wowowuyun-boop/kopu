/*
白肚皮青蛙，四种材质
含改自 bloub 的代码：https://github.com/meowsora/bloub

MIT License

Copyright (c) 2026 Jérémy Perret
Copyright (c) 2026 MeowSora

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

// 蛙/脸.ts
import { EXPRESSIONS, defineAction, defineExpression, defineState } from "@meowsora/bloub-core";
var NATURAL_GAP = 0.535;
function frogFace(id, spread, more = {}) {
  const base = EXPRESSIONS.find((e) => e.id === id);
  return defineExpression({ from: id, gap: spread + (base.gap - NATURAL_GAP) * 0.35, ...more });
}
function frogSleep(spread, lid = 1) {
  return defineState({
    name: "青蛙睡着",
    duration: 4.4,
    enter: 0.46,
    posterAt: 0.88,
    allowActions: false,
    pose(progress, p) {
      const up = Math.min(progress / 0.415, 1);
      const down = Math.max((progress - 0.415) / 0.585, 0);
      const s = (t) => t ** 3 * (10 + t * (6 * t - 15));
      const breath = s(up) - s(down);
      const lids = { width: 0.433 * lid, height: 0.106, bend: -0.097 * lid, dy: 0.018, oval: 0, open: 1, tilt: 0 };
      p.eye("both", lids);
      p.gap = spread;
      p.aim({ yaw: -4, pitch: -13 + 1.5 * breath, roll: 1 });
      p.move({
        x: -0.044,
        turn: -9.5 + 1.4 * Math.sin(2 * Math.PI * progress),
        squash: 0.142 - 0.059 * breath,
        ground: 1
      });
    }
  });
}
var quint = (t) => t ** 3 * (10 + t * (6 * t - 15));
function frogLaugh(lid = 1) {
  return defineAction({
    name: "青蛙笑",
    duration: 1.05,
    handoff: 0.24,
    takeover: 0.51,
    protectBlink: { until: 0.8 },
    pose(_progress, p) {
      const grin = p.bump(0, 0.169, 0.636, 0.991);
      const first = p.bump(0.054, 0.222, 0.236, 0.379);
      const second = 0.67 * p.bump(0.339, 0.501, 0.523, 0.713);
      const beat = first + second;
      const smile = quint(0.92 * grin);
      p.eye(
        "both",
        { width: 0.44 * lid, height: 0.125 * lid, bend: (0.13 + 0.018 * beat) * lid, dy: 7e-3, oval: 0, tilt: 0 },
        smile
      );
      p.aim({ yaw: 0, pitch: 2 + 3 * beat, roll: 0 }, smile);
      p.move({
        turn: -3.8 * first + 3 * second,
        squash: 0.075 * beat - 0.032 * grin,
        ground: 1
      });
    }
  });
}

// 蛙/原味.ts
import { defineColor } from "@meowsora/bloub-core";

// 轮廓.ts
import { defineShape } from "@meowsora/bloub-core";
var SAMPLES = 512;
var EYE_INSET = 0.07;
function edge(x, y, rx, ry, n) {
  const ax = Math.abs(x) / rx;
  const ay = Math.abs(y) / ry;
  const f = (ax ** n + ay ** n) ** (1 / n);
  if (f < 1e-6) return -Math.min(rx, ry);
  const gx = (ax / f) ** (n - 1) / rx;
  const gy = (ay / f) ** (n - 1) / ry;
  return (f - 1) / Math.hypot(gx, gy);
}
function join(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * h * k / 6;
}
function frogRadii({ body, bump, soft }) {
  const inside = (x, y) => {
    const eyes = edge(Math.abs(x) - bump.x, y - bump.y, bump.rx, bump.ry, 2);
    return join(edge(x, y - body.y, body.rx, body.ry, body.n), eyes, soft) < 0;
  };
  return Array.from({ length: SAMPLES }, (_, i) => {
    const angle = i / SAMPLES * Math.PI * 2;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    let r = 2;
    while (r > 0.05 && !inside(r * c, r * s)) r -= 0.01;
    let step = 0.01;
    for (let k = 0; k < 14; k++) {
      step /= 2;
      r += inside(r * c, r * s) ? step : -step;
    }
    return +r.toFixed(5);
  });
}
function frogShape(o) {
  const radii = frogRadii(o);
  const safeRadii = radii.map((r) => Math.max(0, r - EYE_INSET));
  const { name, color, faceY, travel } = o;
  return defineShape({ name, color, radii, safeRadii, faceY, travel });
}

// 蛙/原味.ts
var CLASSIC = {
  name: "frog",
  color: "#5fc21c",
  body: { y: 0.28, rx: 1.14, ry: 0.72, n: 2.3 },
  bump: { x: 0.58, y: -0.36, rx: 0.42, ry: 0.4 },
  soft: 0.34,
  faceY: -0.3,
  travel: [0.32, 0.22]
};
var SPREAD = 1.02;
var 原味 = {
  id: "classic",
  name: "原味",
  shape: frogShape(CLASSIC),
  expression: frogFace("natural", SPREAD),
  color: defineColor({ name: "leaf", body: "#5fc21c", eyes: "#ffffff" }),
  material: { type: "plush", brush: true },
  small: "flat",
  sleep: frogSleep(SPREAD),
  laugh: frogLaugh()
};

// 材质/平涂蛙.ts
import { defineMaterial as defineMaterial2 } from "@meowsora/bloub-core/player";

// ../bloub/packages/core/src/constants.ts
var DESIGN_SIZE = 305;
var DESIGN_RADIUS = 100;
var VIEW_EXTENT = DESIGN_SIZE / DESIGN_RADIUS;
var TAU = Math.PI * 2;
var RADIAL_SAMPLES = 512;
var MAX_PATH_POINTS = 80;
var EDGE_MARGIN_PIXELS = 1.5;

// ../bloub/packages/core/src/webgl/program.ts
function attachShader(gl, handle, type, source) {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error("Unable to allocate a shader");
  }
  try {
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) ?? "Shader compilation failed");
    }
    gl.attachShader(handle, shader);
  } finally {
    gl.deleteShader(shader);
  }
}
function linkProgram(gl, vertex, fragment2) {
  const handle = gl.createProgram();
  if (!handle) {
    throw new Error("Unable to allocate a shader program");
  }
  try {
    attachShader(gl, handle, gl.VERTEX_SHADER, vertex);
    attachShader(gl, handle, gl.FRAGMENT_SHADER, fragment2);
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(handle) ?? "Shader linking failed");
    }
  } catch (error) {
    gl.deleteProgram(handle);
    throw error;
  }
  return handle;
}
function createProgram(gl, vertex, fragment2) {
  const handle = linkProgram(gl, vertex, fragment2);
  const locations = /* @__PURE__ */ new Map();
  function locate(name) {
    let location = locations.get(name);
    if (location === void 0) {
      location = gl.getUniformLocation(handle, name);
      locations.set(name, location);
    }
    return location;
  }
  function set(name, ...values) {
    const location = locate(name);
    const [x = 0, y = 0, z = 0, w = 0] = values;
    switch (values.length) {
      case 1:
        gl.uniform1f(location, x);
        break;
      case 2:
        gl.uniform2f(location, x, y);
        break;
      case 3:
        gl.uniform3f(location, x, y, z);
        break;
      default:
        gl.uniform4f(location, x, y, z, w);
    }
  }
  function setArray(name, values, components) {
    const location = locate(`${name}[0]`);
    if (components === 2) {
      gl.uniform2fv(location, values);
    } else {
      gl.uniform4fv(location, values);
    }
  }
  return {
    use: () => gl.useProgram(handle),
    set,
    setInt: (name, value) => gl.uniform1i(locate(name), value),
    setArray,
    dispose: () => gl.deleteProgram(handle)
  };
}

// ../bloub/packages/core/src/webgl/shaders/path.frag.ts
var pathDistance = (
  /* glsl */
  `#version 300 es
precision highp float;

const int MAX_PATH_POINTS = ${MAX_PATH_POINTS};
const float ANTIALIAS_HALF_WIDTH = 0.69;
const float MIN_PIXEL_WIDTH = 1e-6;
const float MIN_NORMAL_LENGTH = 1e-6;
const float MIN_EDGE_SQUARED = 1e-12;
const float MAX_DISTANCE_SQUARED = 1e8;

in vec2 p;
uniform vec2 points[MAX_PATH_POINTS];
uniform float count;
uniform vec3 tint;
out vec4 result;

float distanceToPath(vec2 position, out vec2 normal) {
  bool inside = false;
  int n = int(count);
  vec2 a = points[n - 1];
  float nearest = MAX_DISTANCE_SQUARED;
  vec2 delta = vec2(0.0);

  for (int i = 0; i < n; i++) {
    vec2 b = points[i];
    vec2 edge = b - a;
    vec2 q = position - a;
    float along = clamp(dot(q, edge) / max(dot(edge, edge), MIN_EDGE_SQUARED), 0.0, 1.0);
    vec2 offset = q - edge * along;
    float squared = dot(offset, offset);
    if (squared < nearest) {
      nearest = squared;
      delta = offset;
    }

    if ((a.y > position.y) != (b.y > position.y) && q.x < edge.x * q.y / edge.y) {
      inside = !inside;
    }
    a = b;
  }

  float dist = sqrt(nearest);
  float signedDistance = inside ? -dist : dist;
  normal = dist > MIN_NORMAL_LENGTH ? delta / dist : vec2(1.0, 0.0);
  return signedDistance;
}

float distanceToPath(out vec2 normal) {
  return distanceToPath(p, normal);
}
`
);
var pathFragment = pathDistance + /* glsl */
`
void main() {
  vec2 normal;
  float signedDistance = distanceToPath(normal);
  float pixel = length(vec2(dot(normal, dFdx(p)), dot(normal, dFdy(p))));
  float w = ANTIALIAS_HALF_WIDTH * max(pixel, MIN_PIXEL_WIDTH);
  result = vec4(tint, 1.) * (1.0 - smoothstep(-w, w, signedDistance));
}
`;

// ../bloub/packages/core/src/webgl/shaders/quad.vert.ts
var quadVertex = (
  /* glsl */
  `#version 300 es

uniform vec4 model, view;
uniform vec4 bounds;
out vec2 p;

vec4 project(vec2 p) {
  vec2 world = mat2(model.xy, model.zw) * p + view.xy;

  return vec4(world * view.zw, 0.0, 1.0);
}

void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  p = bounds.xy + corner * bounds.zw;
  gl_Position = project(p);
}
`
);

// ../bloub/packages/core/src/webgl/primitives.ts
function createPrimitives(gl) {
  const vertexArray = gl.createVertexArray();
  if (!vertexArray) {
    throw new Error("Unable to allocate a vertex array");
  }
  const coordinates = new Float32Array(MAX_PATH_POINTS * 2);
  let path;
  try {
    path = createProgram(gl, quadVertex, pathFragment);
  } catch (error) {
    gl.deleteVertexArray(vertexArray);
    throw error;
  }
  function dispose() {
    gl.useProgram(null);
    gl.deleteVertexArray(vertexArray);
    path.dispose();
  }
  function bind() {
    gl.bindVertexArray(vertexArray);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  function place(program, { scaleX, scaleY, x, y, roll }, pixel) {
    const cos = Math.cos(roll);
    const sin = Math.sin(roll);
    program.use();
    program.set("model", cos * scaleX, sin * scaleX, -sin * scaleY, cos * scaleY);
    program.set(
      "view",
      x,
      y,
      2 / (pixel * gl.drawingBufferWidth),
      -2 / (pixel * gl.drawingBufferHeight)
    );
  }
  function uploadPath(program, points, margin) {
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (let i = 0; i < points.length; i++) {
      const { x, y } = points[i];
      coordinates[i * 2] = x;
      coordinates[i * 2 + 1] = y;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    program.use();
    program.set(
      "bounds",
      (left + right) / 2,
      (top + bottom) / 2,
      (right - left) / 2 + margin,
      (bottom - top) / 2 + margin
    );
    const valid = points.length === MAX_PATH_POINTS ? coordinates : coordinates.subarray(0, points.length * 2);
    program.setArray("points", valid, 2);
    program.set("count", points.length);
  }
  function drawPath(points, color, margin) {
    uploadPath(path, points, margin);
    path.set("tint", ...color);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  return { bind, dispose, place, drawPath, uploadPath, path };
}

// ../bloub/packages/core/src/webgl/shaders/body.frag.ts
var bodyFragment = (
  /* glsl */
  `#version 300 es
precision highp float;

const int RADIAL_SAMPLES = ${RADIAL_SAMPLES};
const float TAU = ${TAU};
const float ANTIALIAS_HALF_WIDTH = 0.69;
const float MIN_PIXEL_WIDTH = 1e-6;
const float ANGLE_EPSILON = 1e-8;

in vec2 p;
uniform vec4 radii[RADIAL_SAMPLES / 4];
uniform vec3 ink;
out vec4 result;

float coverage(float distanceToEdge) {
  vec2 gradient = vec2(dFdx(distanceToEdge), dFdy(distanceToEdge));
  float w = ANTIALIAS_HALF_WIDTH * max(length(gradient), MIN_PIXEL_WIDTH);
  return 1.0 - smoothstep(-w, w, distanceToEdge);
}

float sampleAt(int index) {
  int wrapped = index & (RADIAL_SAMPLES - 1);
  return radii[wrapped >> 2][wrapped & 3];
}

float radiusAt(vec2 v) {
  float sampleIndex = atan(v.y, v.x + ANGLE_EPSILON) * (float(RADIAL_SAMPLES) / TAU);
  int i = int(floor(sampleIndex));
  float t = fract(sampleIndex);
  float a = sampleAt(i - 1);
  float b = sampleAt(i);
  float c = sampleAt(i + 1);
  float d = sampleAt(i + 2);

  float m0 = 0.5 * (c - a);
  float m1 = 0.5 * (d - b);
  float quadratic = 3.0 * (c - b) - 2.0 * m0 - m1;
  float cubic = 2.0 * (b - c) + m0 + m1;
  return b + t * (m0 + t * (quadratic + t * cubic));
}

void main() {
  float mask = coverage(length(p) - radiusAt(p));
  result = vec4(ink, 1.0) * mask;
}
`
);

// 材质/花纹.ts
var NO_MARKINGS = {
  belly: null,
  bellyInk: [1, 1, 1],
  cheeks: null,
  cheekInk: [1, 1, 1],
  paws: null,
  faceY: 0
};
var NONE = [0, 0, 0, 0];
function faceOf(frame, faceY) {
  const [a, b] = frame.eyes;
  if (!a || !b) return { x: 0, y: faceY, cos: 1, sin: 0 };
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    cos: (b.x - a.x) / length,
    sin: (b.y - a.y) / length
  };
}
function setMarkings(program, frame, m) {
  const face = faceOf(frame, m.faceY);
  program.set("uFace", face.x, face.y, face.cos, face.sin);
  program.set("uFaceY", m.faceY);
  program.set("uBelly", ...m.belly ?? NONE);
  program.set("uBellyInk", ...m.bellyInk);
  program.set("uCheek", ...m.cheeks ?? NONE);
  program.set("uCheekInk", ...m.cheekInk);
  program.set("uPaw", ...m.paws ?? NONE);
}
var markings = (
  /* glsl */
  `
const vec2 BELLY_FOLLOW = vec2(.38, .22);
uniform vec4 uFace;
uniform float uFaceY;
uniform vec4 uBelly;
uniform vec3 uBellyInk;
uniform vec4 uCheek;
uniform vec3 uCheekInk;
uniform vec4 uPaw;

float blob(vec2 p, vec4 box, float ragged, float soft) {
  if (box.z <= 0.) return 0.;
  float reach = min(box.z, box.w);
  float edge = (length((p - box.xy) / box.zw) - 1.) * reach + ragged;
  return 1. - smoothstep(-soft, soft, edge);
}

vec2 pawSpace(vec2 p) {
  return (vec2(abs(p.x), p.y) - uPaw.xy) / uPaw.zw;
}

vec3 dyeAt(vec2 p, vec3 color, float ragged, float soft) {
  vec2 lean = (uFace.xy - vec2(0., uFaceY)) * BELLY_FOLLOW;
  vec2 d = p - uFace.xy;
  vec2 f = vec2(dot(d, uFace.zw), dot(d, vec2(-uFace.w, uFace.z)));
  vec3 ink = mix(color, uBellyInk, blob(p - lean, uBelly, ragged, soft));
  ink = mix(ink, uCheekInk, blob(vec2(abs(f.x), f.y), uCheek, ragged, soft));
  return mix(ink, color, blob(vec2(abs(p.x), p.y), uPaw, ragged * .5, soft));
}
`
);

// 材质/毛绒蛙.ts
import { defineMaterial } from "@meowsora/bloub-core/player";

// ../bloub/packages/core/src/math.ts
function clamp(value, min = 0, max = 1) {
  return Math.min(Math.max(value, min), max);
}
function lerp(from, to, t) {
  return from + (to - from) * t;
}
function sizeWeight(size, midpoint, slope) {
  return 1 / (1 + (size / midpoint) ** slope);
}
function ramp(t, start, end) {
  return clamp((t - start) / (end - start));
}
function ease(t, start, end) {
  const u = ramp(t, start, end);
  const x = Math.min(u, 1 - u);
  const rise = x ** 3 * (10 + x * (6 * x - 15));
  return u <= 0.5 ? rise : 1 - rise;
}
function radians(degrees) {
  return degrees * Math.PI / 180;
}

// ../bloub/packages/core/src/geometry/curves.ts
function sampleCubics(controls, steps) {
  const points = [];
  for (let i = 0; i < controls.length - 1; i += 3) {
    const start = controls[i];
    const first = controls[i + 1];
    const second = controls[i + 2];
    const end = controls[i + 3];
    for (let j = 0; j < steps; j++) {
      const t = j / steps;
      const u = 1 - t;
      const a = u ** 3;
      const b = 3 * t * u ** 2;
      const c = 3 * t ** 2 * u;
      const d = t ** 3;
      points.push({
        x: a * start.x + b * first.x + c * second.x + d * end.x,
        y: a * start.y + b * first.y + c * second.y + d * end.y
      });
    }
  }
  return points;
}

// ../bloub/packages/core/src/geometry/eye.ts
var OUTLINE_LIMIT = 2;
var outlines = [];
var ROUND_EPSILON = 1e-5;
var MIN_SPAN = 1e-6;
var MIN_RISE = 1e-8;
var ELLIPSE_THRESHOLD = 0.999;
var MAX_RISE_RATIO = 0.91;
var CURVATURE_LIMIT = 2.15;
var STEPS_PER_SEGMENT = 10;
var QUARTER = 4 / 3 * Math.tan(Math.PI / 8);
var EIGHTH = 4 / 3 * Math.tan(Math.PI / 16);
function ellipse(rx, ry) {
  function anchor(angle, handle) {
    return {
      x: rx * (Math.sin(angle) + handle * EIGHTH * Math.cos(angle)),
      y: ry * (-Math.cos(angle) + handle * EIGHTH * Math.sin(angle))
    };
  }
  const controls = [anchor(0, 0)];
  for (let i = 0; i < 8; i++) {
    const start = i * Math.PI / 4;
    const end = start + Math.PI / 4;
    controls.push(anchor(start, 1), anchor(end, -1), anchor(end, 0));
  }
  return controls;
}
function eyeCurve({ width, height, bend = 0, oval = 0 }) {
  if (Math.abs(width - height) < ROUND_EPSILON || oval > ELLIPSE_THRESHOLD) {
    return ellipse(width / 2, height / 2);
  }
  const vertical = height > width;
  const length = Math.max(width, height);
  const radius = Math.min(width, height) / 2;
  const half = Math.max(MIN_SPAN, (length / 2 - radius) * (1 - oval));
  const stretch = length / (2 * (half + radius));
  const limit = vertical ? 0 : Math.min(half * MAX_RISE_RATIO, half ** 2 / (CURVATURE_LIMIT * radius));
  const rise = clamp(bend, -limit, limit);
  const angle = 2 * Math.atan(rise / half);
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  const handle = 4 / 3 * Math.tan(angle / 4);
  const mid = Math.abs(rise) < MIN_RISE ? half / 3 : handle * (half ** 2 + rise ** 2) / (2 * rise);
  const outer = mid + handle * radius;
  const inner = mid - handle * radius;
  function end(tangent, normal) {
    return {
      x: half + tangent * cos + normal * sin,
      y: rise / 2 + tangent * sin - normal * cos
    };
  }
  const cap = radius * QUARTER;
  const right = [
    { x: 0, y: -rise / 2 - radius },
    { x: outer, y: -rise / 2 - radius },
    end(-outer, radius),
    end(0, radius),
    end(cap, radius),
    end(radius, cap),
    end(radius, 0),
    end(radius, -cap),
    end(cap, -radius),
    end(0, -radius),
    end(-inner, -radius),
    { x: inner, y: -rise / 2 + radius },
    { x: 0, y: -rise / 2 + radius }
  ];
  const left = right.slice(0, -1).reverse().map(({ x, y }) => ({ x: -x, y }));
  return [...right, ...left].map(
    ({ x, y }) => vertical ? { x: -y, y: x * stretch } : { x: x * stretch, y }
  );
}
function eyeOutline(eye) {
  const { width, height, bend = 0, oval = 0 } = eye;
  for (const cached of outlines) {
    if (cached.width === width && cached.height === height && cached.bend === bend && cached.oval === oval) {
      return cached.points;
    }
  }
  const points = sampleCubics(eyeCurve(eye), STEPS_PER_SEGMENT);
  if (outlines.length === OUTLINE_LIMIT) {
    outlines.shift();
  }
  outlines.push({ width, height, bend, oval, points });
  return points;
}

// ../bloub/packages/core/src/materials/plush/constants.ts
var ATTRIBUTES = [2, 4, 4];
var STRIDE = ATTRIBUTES.reduce((sum, width) => sum + width, 0);
var RESOLUTION = 52;
var COAT_EXTENT = 1.34;
var EXTENT = 1.6;
var COMB_RANGE = 0.23;
var DENT_RANGE = 1.36;
var BYTE_MAX = 255;
var FIELD_ZERO = 128;
var FIELD_SPAN = BYTE_MAX - FIELD_ZERO;

// ../bloub/packages/core/src/materials/plush/brush.ts
var COMB = { stiffness: 156, damping: 17.5 };
var PRESS = { stiffness: 545, damping: 26 };
var LAG = { stiffness: 205, damping: 14 };
var MAX_TRAVEL = 0.21;
var MAX_SPEED = 2.9;
var MIN_STROKE = 1e-7;
var MAX_STROKE = 1.15;
var FIELD_TTL = 1.2;
var STROKE_STEP = 0.055;
var RELEASE_RATE = 7;
var STROKE_EPSILON = 1e-3;
var FULL_SPEED = 4.4;
var STROKE_ACCELERATION = 49;
var STROKE_ATTENUATION = 1.88;
var STROKE_RADIUS_SQUARED = 0.27;
var STROKE_FALLOFF = 23;
var PRESS_FALLOFF = 10.8;
var SWEEP_GAIN = 1.25;
var DENT_GAIN = 0.9;
var SPREAD_GAIN = 6.4;
var OPACITY_GAIN = 5.6;
var PRESS_SPREAD = 0.63;
var ROLL_LEVER = 0.8;
var DRIFT_LIMIT = 0.38;
var DRIFT_EPSILON = 1e-4;
var INITIAL_STEP = 1 / 60;
var MAX_STEP = 2;
var NODE_STRIDE = 6;
var CELL = 2 * EXTENT / RESOLUTION;
var COUNT = RESOLUTION * RESOLUTION;
var IDLE = { field: null, drift: [0, 0] };
function spring({ stiffness, damping }, dt) {
  const decay = damping / 2;
  const frequency = Math.sqrt(stiffness - decay * decay);
  const envelope = Math.exp(-decay * dt);
  const c = envelope * Math.cos(frequency * dt);
  const s = envelope * Math.sin(frequency * dt) / frequency;
  return { xx: c + decay * s, xv: s, vx: -stiffness * s, vv: c - decay * s };
}
function pack(value) {
  return clamp(Math.round(value * FIELD_SPAN) + FIELD_ZERO, 0, BYTE_MAX);
}
function advance({ state, field }, dt, x, y, dx, dy, force) {
  const comb = spring(COMB, dt);
  const dent = spring(PRESS, dt);
  const distance = dx * dx + dy * dy;
  const length = Math.sqrt(distance);
  const speed = Math.min(1, length / (STROKE_EPSILON + dt * FULL_SPEED));
  const direction = SWEEP_GAIN * speed / Math.sqrt(STROKE_EPSILON ** 2 + distance);
  const strength = STROKE_ACCELERATION * dt / (1 + STROKE_ATTENUATION * length);
  for (let i = 0; i < COUNT; i++) {
    const px = (i % RESOLUTION + 0.5) * CELL - EXTENT - x;
    const py = (Math.floor(i / RESOLUTION) + 0.5) * CELL - EXTENT - y;
    const j = i * NODE_STRIDE;
    let vx = state[j + 3];
    let vy = state[j + 4];
    let vz = state[j + 5];
    if (distance > 0) {
      const t = clamp(-(px * dx + py * dy) / distance);
      const rx = px + t * dx;
      const ry = py + t * dy;
      const radiusSquared = rx * rx + ry * ry;
      if (radiusSquared < STROKE_RADIUS_SQUARED) {
        const influence = Math.exp(-radiusSquared * STROKE_FALLOFF) * strength;
        vx += (dx * direction + rx * speed * SPREAD_GAIN) * influence;
        vy += (dy * direction + ry * speed * SPREAD_GAIN) * influence;
        vz += DENT_GAIN * influence * speed;
      }
    }
    const depth = force > 0 ? force * Math.exp(-(px * px + py * py) * PRESS_FALLOFF) : 0;
    const tx = PRESS_SPREAD * px * depth;
    const ty = PRESS_SPREAD * py * depth;
    const a = state[j] - tx;
    const b = state[j + 1] - ty;
    const z = state[j + 2] - depth;
    const nextX = clamp(tx + a * comb.xx + vx * comb.xv, -MAX_TRAVEL, MAX_TRAVEL);
    const nextY = clamp(ty + b * comb.xx + vy * comb.xv, -MAX_TRAVEL, MAX_TRAVEL);
    const nextZ = depth + z * dent.xx + vz * dent.xv;
    state[j] = nextX;
    state[j + 1] = nextY;
    state[j + 2] = nextZ;
    state[j + 3] = clamp(a * comb.vx + vx * comb.vv, -MAX_SPEED, MAX_SPEED);
    state[j + 4] = clamp(b * comb.vx + vy * comb.vv, -MAX_SPEED, MAX_SPEED);
    state[j + 5] = z * dent.vx + vz * dent.vv;
    const k = i * 4;
    field[k] = pack(nextX / COMB_RANGE);
    field[k + 1] = pack(nextY / COMB_RANGE);
    field[k + 2] = pack(nextZ / DENT_RANGE);
    field[k + 3] = Math.round(
      BYTE_MAX * clamp(Math.sqrt(nextX * nextX + nextY * nextY) * OPACITY_GAIN)
    );
  }
}
function createBrush() {
  let lattice;
  let previous = null;
  let clock;
  let touched = -Infinity;
  let pressed = -Infinity;
  let goalX = 0;
  let goalY = 0;
  let vx = 0;
  let vy = 0;
  let frame = IDLE;
  function lag(scene, dt) {
    const x = scene.x + scene.roll * ROLL_LEVER;
    const y = scene.y;
    const a = frame.drift[0] + (goalX - x);
    const b = frame.drift[1] + (goalY - y);
    goalX = x;
    goalY = y;
    if (!dt || !(a || b || vx || vy)) {
      return IDLE.drift;
    }
    const inertia = spring(LAG, dt);
    const dx = clamp(a * inertia.xx + vx * inertia.xv, -DRIFT_LIMIT, DRIFT_LIMIT);
    const dy = clamp(b * inertia.xx + vy * inertia.xv, -DRIFT_LIMIT, DRIFT_LIMIT);
    vx = a * inertia.vx + vx * inertia.vv;
    vy = b * inertia.vx + vy * inertia.vv;
    if (Math.abs(dx) + Math.abs(dy) + (Math.abs(vx) + Math.abs(vy)) / LAG.damping < DRIFT_EPSILON) {
      vx = 0;
      vy = 0;
      return IDLE.drift;
    }
    return [dx, dy];
  }
  function sample(input, scene) {
    if (input.still) {
      previous = null;
      return frame;
    }
    if (input.clock === clock) {
      return frame;
    }
    const dt = clock === void 0 ? INITIAL_STEP : Math.min(input.clock - clock, MAX_STEP);
    const drift = lag(scene, clock === void 0 ? 0 : dt);
    clock = input.clock;
    const point = input.contact;
    const x = point?.x ?? 0;
    const y = point?.y ?? 0;
    const dx = point && previous ? x - previous.x : 0;
    const dy = point && previous ? y - previous.y : 0;
    const distance = dx * dx + dy * dy;
    const sweep = distance > MIN_STROKE && distance < MAX_STROKE;
    if (point?.pressed) {
      pressed = clock;
    }
    previous = point;
    const force = point ? Math.max(0, 1 - (clock - pressed) * RELEASE_RATE) : 0;
    if (clock - touched >= FIELD_TTL) {
      lattice = void 0;
    }
    if (force || sweep) {
      touched = clock;
      lattice ??= {
        state: new Float32Array(COUNT * NODE_STRIDE),
        field: new Uint8Array(COUNT * 4)
      };
    }
    if (lattice) {
      advance(
        lattice,
        sweep ? Math.min(dt, STROKE_STEP) : dt,
        x,
        y,
        sweep ? dx : 0,
        sweep ? dy : 0,
        force
      );
    }
    frame = lattice || drift !== IDLE.drift ? { field: lattice?.field ?? null, drift } : IDLE;
    return frame;
  }
  return sample;
}
function createBrushes() {
  const brushes = /* @__PURE__ */ new WeakMap();
  return (input, scene) => {
    const { owner, settings } = input;
    if (settings.type !== "plush") {
      throw new Error("Expected plush settings");
    }
    if (!settings.brush) {
      brushes.delete(owner);
      return IDLE;
    }
    let sample = brushes.get(owner);
    if (!sample) {
      sample = createBrush();
      brushes.set(owner, sample);
    }
    return sample(input, scene);
  };
}

// ../bloub/packages/core/src/materials/plush/profile.ts
var STEP = TAU / RADIAL_SAMPLES;
var SPAN = 10;
var WINDOW = 2 * SPAN + 1;
var HALF_OCCLUSION_CURVATURE = 4;
var X = Float32Array.from({ length: RADIAL_SAMPLES }, (_, i) => Math.cos(i * STEP));
var Y = Float32Array.from({ length: RADIAL_SAMPLES }, (_, i) => Math.sin(i * STEP));
function wrap(i) {
  return (i + RADIAL_SAMPLES) % RADIAL_SAMPLES;
}
function smooth(input, output) {
  let sum = 0;
  for (let i = -SPAN; i <= SPAN; i++) {
    sum += input[wrap(i)];
  }
  for (let i = 0; i < RADIAL_SAMPLES; i++) {
    output[i] = sum / WINDOW;
    sum += input[wrap(i + SPAN + 1)] - input[wrap(i - SPAN)];
  }
}
function packProfile(radii, surface, samples) {
  for (let i = 0; i < RADIAL_SAMPLES; i++) {
    const r = surface[i];
    const left = surface[wrap(i - 1)];
    const right = surface[wrap(i + 1)];
    const slope = (right - left) / (2 * STEP);
    const second = (right + left - 2 * r) / (STEP * STEP);
    const speed2 = r * r + slope * slope;
    const hollow = Math.max(0, r * second - speed2 - slope * slope);
    samples[4 * i] = radii[i];
    samples[4 * i + 1] = slope;
    samples[4 * i + 2] = r;
    samples[4 * i + 3] = hollow > 0 ? hollow / (hollow + HALF_OCCLUSION_CURVATURE * speed2 * Math.sqrt(speed2)) : 0;
  }
}
function createProfile(gl) {
  const samples = new Float32Array(RADIAL_SAMPLES * 4);
  const surface = new Float64Array(RADIAL_SAMPLES);
  const scratch = new Float64Array(RADIAL_SAMPLES);
  let previous;
  return function upload(radii, transform) {
    if (previous !== radii) {
      smooth(radii, surface);
      smooth(surface, scratch);
      smooth(scratch, surface);
      packProfile(radii, surface, samples);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, RADIAL_SAMPLES, 1, gl.RGBA, gl.FLOAT, samples);
      previous = radii;
    }
    const dx = Math.sin(transform.roll) * transform.scaleX;
    const dy = Math.cos(transform.roll) * transform.scaleY;
    let floor = 0;
    for (let i = 0; i < RADIAL_SAMPLES; i++) {
      floor = Math.max(floor, radii[i] * (X[i] * dx + Y[i] * dy));
    }
    return floor;
  };
}

// ../bloub/packages/core/src/materials/plush/resources.ts
function createResources(gl) {
  const releases = [];
  function dispose() {
    gl.useProgram(null);
    for (const release of releases.splice(0)) {
      release();
    }
  }
  function own(resource, release) {
    if (!resource) {
      throw new Error("WebGL could not allocate a plush resource");
    }
    releases.push(() => release(resource));
    return resource;
  }
  function program(vertex, fragment2) {
    return own(createProgram(gl, vertex, fragment2), (item) => item.dispose());
  }
  function texture(width, height, format, mips = false) {
    const handle = own(gl.createTexture(), (item) => gl.deleteTexture(item));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, handle);
    const filter = format === gl.RGBA32F ? gl.NEAREST : gl.LINEAR;
    gl.texStorage2D(
      gl.TEXTURE_2D,
      mips ? 1 + Math.floor(Math.log2(width)) : 1,
      format,
      width,
      height
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return handle;
  }
  function buffer() {
    return own(gl.createBuffer(), (item) => gl.deleteBuffer(item));
  }
  function array() {
    return own(gl.createVertexArray(), (item) => gl.deleteVertexArray(item));
  }
  function target() {
    return own(gl.createFramebuffer(), (item) => gl.deleteFramebuffer(item));
  }
  return { program, texture, buffer, array, target, dispose };
}

// ../bloub/packages/core/src/materials/plush/shaders/common.glsl.ts
var lightDirection = (
  /* glsl */
  `
const vec2 LIGHT = vec2(-.55919, -.82904);
`
);
var header = (
  /* glsl */
  `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
const float TAU = ${TAU};
const float BORDER = ${COAT_EXTENT};
${lightDirection}
float sat(float x) { return clamp(x, 0., 1.); }
`
);
var space = (
  /* glsl */
  `
const float MIN_RADIUS = 1e-5;
const float FIELD_EXTENT = ${EXTENT};
const float COMB_RANGE = ${COMB_RANGE};
const float DENT_RANGE = ${DENT_RANGE};
const float BYTE_MAX = ${BYTE_MAX}.;
const float FIELD_ZERO = ${FIELD_ZERO}.;
const float FIELD_SPAN = ${FIELD_SPAN}.;
uniform vec2 uScreen;
uniform vec4 uScene;
uniform vec2 uTurn;
uniform float uPixel;
uniform sampler2D uProfile;
uniform sampler2D uField;
uniform bool uContact;

mat2 rotation() {
  return mat2(uTurn.x, uTurn.y, -uTurn.y, uTurn.x);
}

vec2 world(vec2 p) {
  return uScene.xy + rotation() * (p * uScene.zw);
}

vec4 deformation(vec2 p) {
  if (!uContact) return vec4(0.);
  vec4 stamp = textureLod(uField, p / (2. * FIELD_EXTENT) + .5, 0.);
  return vec4((stamp.xyz * BYTE_MAX - FIELD_ZERO) * vec3(COMB_RANGE, COMB_RANGE, DENT_RANGE) / FIELD_SPAN, stamp.w);
}

vec4 profileAt(float turn) {
  int n = textureSize(uProfile, 0).x;
  float index = fract(turn) * float(n);
  int i = int(index);
  vec4 a = texelFetch(uProfile, ivec2(i & (n - 1), 0), 0);
  vec4 b = texelFetch(uProfile, ivec2((i + 1) & (n - 1), 0), 0);
  vec4 profile = mix(a, b, fract(index));
  profile.xz = max(vec2(MIN_RADIUS), profile.xz);
  return profile;
}
`
);
var pile = (
  /* glsl */
  `
const float NAP_COVERAGE = .25;
const float NAP_BIAS = -1.03;
const vec2 PIXEL_RANGE = vec2(.045, .22);
const float PILE_RADIUS = 1.055;
const float EDGE_AA = .81;
const float MIN_ALPHA = .001;
uniform sampler2D uCoat;

vec4 coatAt(vec2 disk, float pixel, float compact) {
  vec4 texel = texture(uCoat, .5 + disk / (2. * BORDER), NAP_BIAS * compact);
  float r = length(disk);
  float aa = max(pixel, length(vec2(dFdx(r), dFdy(r)))) * EDGE_AA;
  float coverage = 1. - smoothstep(-aa, aa, r - PILE_RADIUS);
  float alpha = r < BORDER ? texel.a : 0.;
  float blend = mix(compact * NAP_COVERAGE, 1., smoothstep(PIXEL_RANGE.x, PIXEL_RANGE.y, pixel));
  return vec4(texel.rgb / max(texel.a, MIN_ALPHA), mix(alpha, coverage, blend));
}
`
);

// ../bloub/packages/core/src/materials/plush/shaders/guard.frag.ts
var liveFragment = header + /* glsl */
`
const vec2 EDGE_FADE = vec2(.32, 1.04);
in vec4 vColor;
in float vEdge;
out vec4 frag;
void main(){
  float alpha = vColor.a * (1.-smoothstep(EDGE_FADE.x, EDGE_FADE.y, abs(vEdge)));
  frag = vec4(vColor.rgb * alpha, alpha);
}
`;

// ../bloub/packages/core/src/materials/plush/shaders/quad.vert.ts
var quad = header + /* glsl */
`
out vec2 vPoint;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vPoint = p * 2. - 1.;
  gl_Position = vec4(vPoint, 0., 1.);
}
`;

// 材质/梳毛.ts
var LAYERS = {
  underfur: { seed: 562, length: 0.455, width: 1.38 },
  pile: { seed: 8955, length: 0.93, width: 1 },
  guard: { seed: 17348, length: 1.11, width: 0.76 }
};
var FLYAWAY = { chance: 0.035, length: 1.34, width: 0.47 };
var ROOT_LOFT = 0.427;
var SHADE_GAIN = 0.49;
var GLINT_GAIN = 0.096;
var SPREAD2 = { regular: 0.55, stray: 1.28 };
var WAVE = { flow: 0.245, tuft: 0.14 };
var LOFT = { flow: 0.05, tuft: 0.11 };
var BEND = { tuft: 0.058, flow: 0.049, variation: 0.16 };
var RELIEF = { flow: 0.05, locks: 0.055, wisps: 0.024, loft: 0.38, variation: 0.333 };
var DEPTH_STEP = (Math.sqrt(5) - 1) / 2;
function random(seed) {
  return () => {
    seed = Math.imul(seed, 1664525) + 1013904223 >>> 0;
    return seed / 4294967296;
  };
}
function roots(count, layer, cut) {
  const traits = LAYERS[layer];
  const live = layer === "guard";
  const rand = random(traits.seed);
  const output = new Float32Array(count * STRIDE);
  const { sin, cos, sqrt } = Math;
  let offset = 0;
  for (let i = 0; i < count; i++) {
    const t = live ? (i + 0.5) * DEPTH_STEP % 1 : (i + rand()) / count;
    const depth = t * (live ? 0.235 + 0.765 * t : 0.46 + 0.54 * t);
    const z = sqrt(depth);
    const r = sqrt(1 - depth);
    const turn = 1 - rand();
    const angleOnDisk = turn * TAU;
    const x = cos(angleOnDisk) * r;
    const y = sin(angleOnDisk) * r;
    const m = x + 0.063 * sin(3 * x - 4 * y) + 0.019 * cos(15 * y + 6 * x);
    const n = -y + 0.054 * cos(5 * x + y) + 0.018 * sin(11 * x - 12 * y);
    const flow = 0.52 * sin(9 * m - 6 * n) + 0.33 * cos(14 * n + 5 * m) + 0.18 * sin(22 * m + 17 * n);
    const locks = 0.62 * cos(32 * m - 15 * n + 3 * flow) + 0.38 * sin(51 * n + 23 * m + 2 * flow);
    const wisps = sin(83 * m + 17 * n + 4 * locks) * cos(61 * n - 39 * m) + 0.43 * cos(133 * m + 94 * n);
    const tuft = 0.74 * locks + 0.26 * wisps;
    const wave = WAVE.flow * flow + WAVE.tuft * tuft;
    const loft = LOFT.flow * flow + LOFT.tuft * tuft;
    const vx = x * (0.46 + 0.54 * r) + (0.24 + 0.48 * flow) * z;
    const vy = y * r * r + (1.22 + 0.18 * cos(3 * x)) * z;
    const flyaway = live && rand() < FLYAWAY.chance;
    const scale = flyaway ? FLYAWAY : traits;
    const spread = flyaway ? SPREAD2.stray : SPREAD2.regular;
    const angle = Math.atan2(vy, vx) - wave - (rand() - 0.5) * spread * cut.mess;
    const bend = BEND.tuft * tuft + BEND.flow * flow + (rand() - 0.5) * BEND.variation;
    const length = (0.068 + 0.088 * rand() + 0.047 * rand()) * (0.766 + 0.294 * r * r);
    const reach = length * (1 + loft) * scale.length * cut.length;
    const width = (119e-5 + 248e-5 * rand()) * scale.width * cut.width;
    const shade = RELIEF.flow * flow + RELIEF.locks * locks + RELIEF.wisps * wisps + RELIEF.loft * loft + RELIEF.variation * (rand() - 0.5);
    const phase = rand();
    const flex = rand();
    output[offset++] = x;
    output[offset++] = y;
    output[offset++] = reach * cos(angle);
    output[offset++] = reach * sin(angle);
    output[offset++] = bend;
    output[offset++] = phase;
    output[offset++] = ROOT_LOFT + SHADE_GAIN * shade + GLINT_GAIN * flex ** 7;
    output[offset++] = width;
    output[offset++] = flex;
    output[offset++] = turn;
  }
  return output;
}

// ../bloub/packages/core/src/materials/plush/shaders/bake.frag.ts
var undercoat = header + /* glsl */
`
const float BACKING_HEIGHT = .485;
const float EDGE_INSET = .07;
const float EDGE_OUTSET = .012;
in vec2 vPoint;
out vec4 frag;
void main() {
  float alpha = 1.-smoothstep(-EDGE_INSET, EDGE_OUTSET, length(vPoint*BORDER)-1.);
  frag = vec4(.5,.5,BACKING_HEIGHT,1.)*alpha;
}
`;

// ../bloub/packages/core/src/materials/plush/shaders/fiber.frag.ts
var strandFragment = header + /* glsl */
`
in vec4 vColor;
in float vEdge;
out vec4 frag;
void main() {
  float a = vColor.a * (1. - smoothstep(.48, 1.04, abs(vEdge)));
  frag = vec4(vColor.rgb * a, a);
}
`;

// ../bloub/packages/core/src/materials/plush/shaders/fiber.glsl.ts
var fiber = (
  /* glsl */
  `
layout(location = 0) in vec2 aRoot;
layout(location = 1) in vec4 aGuide;
layout(location = 2) in vec4 aTraits;
const float WAVE_FREQUENCY = 8.5;
const vec2 WAVE_AMPLITUDE = vec2(.024, .013);
const float TIP_FREQUENCY = 1.69;
const float BEND_LIMIT = .365;
const float TIP_TAPER = .84;
const float LOFT_GAIN = .165;
const float LOFT_WAVE = .025;
const float LOFT_FREQUENCY = 11.;
const float MIN_LENGTH = 1e-7;
uniform vec3 uGroom;
out float vEdge;
out vec4 vColor;

float section() {
  vEdge = (gl_VertexID & 1) == 0 ? -1. : 1.;
  return float(gl_VertexID >> 1) * uGroom.y;
}

float strand(float t, vec2 dir, float curvature, out vec2 path, out vec2 tangent) {
  vec2 across = vec2(dir.y, -dir.x) * curvature;
  float phase = aGuide.w * TAU;
  float phi = t * WAVE_FREQUENCY + phase;
  float arch = .5 * TAU * t;
  float tip = phi * TIP_FREQUENCY;
  float bend = aGuide.z * sin(arch) + WAVE_AMPLITUDE.x * (sin(phi) - sin(phase))
               + WAVE_AMPLITUDE.y * t * sin(tip);
  float turn = aGuide.z * .5 * TAU * cos(arch) + WAVE_AMPLITUDE.x * WAVE_FREQUENCY * cos(phi)
               + WAVE_AMPLITUDE.y * (sin(tip) + t * WAVE_FREQUENCY * TIP_FREQUENCY * cos(tip));
  float limit = 1. / (1. + abs(bend) / BEND_LIMIT);
  tangent = dir + across * turn * limit * limit;
  path = dir * t + across * bend * limit;
  return aTraits.x + LOFT_GAIN * t + LOFT_WAVE * sin(phase + t * LOFT_FREQUENCY);
}

float extrude(inout vec2 p, inout vec2 tangent, float t, float pixel) {
  tangent /= max(MIN_LENGTH, length(tangent));
  float width = aTraits.y * uGroom.x * (1. - TIP_TAPER * t * t);
  float span = max(width, pixel);
  p += vec2(-tangent.y, tangent.x) * span * vEdge;
  return width / span;
}

vec2 axis(vec2 n) {
  return vec2(n.x * n.x - n.y * n.y, 2. * n.x * n.y);
}
`
);

// ../bloub/packages/core/src/materials/plush/shaders/fiber.vert.ts
var strandVertex = header + fiber + /* glsl */
`
const vec2 OPACITY = vec2(.92, .29);
uniform float uTexel;
void main() {
  float t = section();
  vec2 p, tangent;
  float loft = strand(t, aGuide.xy, 1., p, tangent);
  float coverage = extrude(p, tangent, t, uTexel);
  vColor = vec4(axis(tangent) * .5 + .5, sat(loft), (OPACITY.x - OPACITY.y * t * t) * coverage);
  gl_Position = vec4((aRoot + p) / BORDER, 0., 1.);
}
`;

// 材质/铺毛.ts
var COAT_SIZE = 832;
var UNDERFUR = 9664;
var PILE = 20536;
var GUARDS = 10800;
var BAKED_SEGMENTS = 5;
var LIVE_SEGMENTS = 8;
var BAKED_WIDTH = 1.59;
var LIVE_WIDTH = 1.1;
var FULL_DETAIL = 880;
var DENSITY_POWER = 1.36;
var NAP_WIDTH = 0.45;
var WIDTH_POWER = 4;
var GUARD_WIDTH = 185e-5;
var MIN_DETAIL = 18;
function createCoat(gl, primitives, resources, cut) {
  const texture = resources.texture(COAT_SIZE, COAT_SIZE, gl.RGBA8, true);
  const ribbons = resources.array();
  const buffer = resources.buffer();
  function draw(program, count, segments, width) {
    gl.bindVertexArray(ribbons);
    program.set("uGroom", width, 1 / segments, count);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * (segments + 1), Math.ceil(count));
  }
  gl.bindVertexArray(ribbons);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const bytes = Float32Array.BYTES_PER_ELEMENT;
  let offset = 0;
  for (const [i, width] of ATTRIBUTES.entries()) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, width, gl.FLOAT, false, STRIDE * bytes, offset);
    offset += width * bytes;
    gl.vertexAttribDivisor(i, 1);
  }
  const bake = createResources(gl);
  try {
    const base = bake.program(quad, undercoat);
    const fibers = bake.program(strandVertex, strandFragment);
    primitives.bind();
    gl.bindFramebuffer(gl.FRAMEBUFFER, bake.target());
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error("Incomplete plush framebuffer");
    }
    gl.viewport(0, 0, COAT_SIZE, COAT_SIZE);
    gl.clear(gl.COLOR_BUFFER_BIT);
    base.use();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    fibers.use();
    fibers.set("uTexel", 2 * COAT_EXTENT / COAT_SIZE);
    gl.bufferData(gl.ARRAY_BUFFER, roots(UNDERFUR, "underfur", cut), gl.STATIC_DRAW);
    draw(fibers, UNDERFUR, BAKED_SEGMENTS, BAKED_WIDTH);
    gl.bufferData(gl.ARRAY_BUFFER, roots(PILE, "pile", cut), gl.STATIC_DRAW);
    draw(fibers, PILE, BAKED_SEGMENTS, BAKED_WIDTH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bufferData(gl.ARRAY_BUFFER, roots(GUARDS, "guard", cut), gl.STATIC_DRAW);
  } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    primitives.bind();
    bake.dispose();
  }
  function drawGuards(program, pixels, compact) {
    if (pixels <= MIN_DETAIL) {
      return;
    }
    const projected = clamp(pixels / FULL_DETAIL);
    const density = projected ** lerp(DENSITY_POWER, 1, compact);
    const count = GUARDS * density * ease(pixels, MIN_DETAIL, 2 * MIN_DETAIL);
    const minimum = NAP_WIDTH * VIEW_EXTENT / (GUARD_WIDTH * pixels);
    const width = (LIVE_WIDTH ** WIDTH_POWER + minimum ** WIDTH_POWER) ** (1 / WIDTH_POWER);
    draw(program, count, LIVE_SEGMENTS, width);
  }
  return { texture, drawGuards };
}

// 材质/打光.ts
var lighting = markings + /* glsl */
`
const vec3 KEY = normalize(vec3(LIGHT, 1.12));
const float WRAP = .48;
const float MID_LIGHT = .639;
const float MID_HEIGHT = .525;
const vec2 BODY_CONTRAST = vec2(1.185, .896);
const vec2 SHEEN = vec2(.073, .039);

const vec3 LUMA = vec3(.2126, .7152, .0722);
const vec2 DARK_RANGE = vec2(-.06, .42);
const float LIGHT_GAIN = .37;
const float MIN_LIGHT_GAIN = .24;
const float HIGHLIGHT_RANGE = .46;
const float TONE_RESERVE = .06;
const float SHOULDER = .12;
const float SPREAD_START = .6;
const float CONTRAST_GAIN = .30;
const float SHADOW_START = .87;
const vec2 SHADOW_CHROMA = vec2(1.7, .8);
const float RECOVERY_BASE = .4;
const float RECOVERY_GAIN = 3.;
const float RECOVERY_LIMIT = .95;
const float CUBIC_WEIGHT = .7;
const float EPSILON = 1e-6;
uniform vec3 uColor;
uniform vec4 uStyle;
uniform vec4 uBump;
uniform float uTime;
uniform vec2 uDrift;
uniform float uCompact;
const vec3 HALF_VECTOR = normalize(KEY + vec3(0., 0., 1.));
const vec3 FILL = normalize(vec3(-LIGHT, -.16));
const float GLOSS_POWER = 12.;
const float RIM_POWER = 2.4;
const float BALL_LIFT = .12;
const vec3 BUMP_BLEND = vec3(.72, .35, 1.12);
const vec3 PAW_BLEND = vec3(1., .93, 1.02);
const float PAW_CREASE = 2.6;
const float CREASE_FALLOFF = 5.5;
const vec3 GLOW = vec3(.40, .23, .04);
const vec2 GLOW_EDGE = vec2(.38, 1.);
const float RIM_BASE = .44;
const vec2 FIBER_CONTRAST = vec2(1.78, 1.6);
const vec2 RIM_LIGHT = vec2(.44, .32);
const float COMB_SHADE = .025;
const float DENT_SHADE = .09;
const float DENT_SCATTER = .24;
const float RIM_SOFTNESS = .09;
const float CROWN_HEIGHT = 1.26;
const vec2 OCCLUSION = vec2(.209, .125);
const float DRIFT_GAIN = .095;
const vec2 WIND = vec2(.004, .003);
const vec3 WIND_RATE = vec3(2.3, 1.7, 2.1);
const vec3 WIND_PHASE = vec3(-4., -8., 9.);

float wrappedLight(vec3 normal) {
  return sat((dot(normal, KEY) + WRAP) / (1. + WRAP));
}

float rollOff(float delta, float span) {
  return delta * span * inversesqrt(max(EPSILON, span * span + delta * delta));
}

float fiberTone(float luma, float white, float light, float detail) {
  float center = max(TONE_RESERVE, luma - TONE_RESERVE * white * white * white * white);
  float gain = max(MIN_LIGHT_GAIN, LIGHT_GAIN * smoothstep(DARK_RANGE.x, DARK_RANGE.y, luma));
  float span = light > 0. ? HIGHLIGHT_RANGE * (1. - center) : center;
  float tone = center + rollOff(gain * light, span) + gain * detail;
  float mid = clamp(tone, SHOULDER, 1. - SHOULDER);
  return mid + rollOff(tone - mid, SHOULDER);
}

vec3 dyeFiber(vec3 color, float light, float detail) {
  float luma = dot(color, LUMA);
  float low = min(min(color.r, color.g), color.b);
  float high = max(max(color.r, color.g), color.b);
  float weight = smoothstep(SPREAD_START, 1., high - low);
  float contrast = 1. + CONTRAST_GAIN * weight;
  float tone = fiberTone(luma, low, light * contrast, detail * contrast);

  float shadow = max(0., luma - tone) * smoothstep(SHADOW_START, 1., high);
  float chroma = 1. + mix(SHADOW_CHROMA.x, SHADOW_CHROMA.y, weight) * shadow;
  float limit = min(tone / max(luma - low, EPSILON), (1. - tone) / max(high - luma, EPSILON));
  vec3 rgb = tone + (color - luma) * min(chroma, limit);

  float room = dot(LUMA, color * (1. - color));
  float recovery = weight * min(RECOVERY_LIMIT, RECOVERY_BASE + RECOVERY_GAIN * room);
  vec3 axis = clamp(2. * color - luma - .5 * (high + low), -1., 1.);
  vec3 bend = mix(axis, axis * axis * axis, CUBIC_WEIGHT);
  return rgb + recovery * bend * rgb * (1. - rgb);
}

vec2 shift(vec2 p) {
  vec3 phase = uTime * WIND_RATE + p.yyx * WIND_PHASE;
  float r = min(1., dot(p, p));
  vec2 wind = vec2(WIND.x * sin(phase.x) + WIND.y * sin(phase.y),
                   -WIND.x * cos(phase.z));
  return (wind + uDrift * DRIFT_GAIN) * r;
}

float optical(vec2 weights) {
  return mix(weights.x, weights.y, uCompact);
}

vec4 ball(vec4 surface, vec2 p, vec4 box, vec3 blend, float crease) {
  if (box.z <= 0.) return surface;
  vec2 q = (vec2(abs(p.x), p.y) - box.xy) / box.zw;
  float d = length(q);
  vec3 dome = normalize(vec3(q.x * (p.x < 0. ? -1. : 1.), q.y, sqrt(max(0., 1. - d * d)) + BALL_LIFT));
  float inside = blend.x * (1. - smoothstep(blend.y, blend.z, d));
  float gap = crease * exp(-CREASE_FALLOFF * max(0., d - 1.)) * (1. - inside);
  return vec4(normalize(mix(surface.xyz, dome, inside)), max(surface.w * (1. - inside), gap));
}

vec4 volume(vec2 p, vec4 profile) {
  float radius = profile.z;
  float r2 = dot(p, p);
  float q = sat(r2 / (radius * radius));
  float d = mix(1., radius * radius, q);
  vec2 slope = p + vec2(p.y, -p.x) * (q * profile.y / radius);
  float z = sqrt((1. - q) * d * d * d + RIM_SOFTNESS * r2);
  vec4 surface = vec4(normalize(vec3(CROWN_HEIGHT * slope, z)), profile.w * q * (2. - q));
  return ball(ball(surface, p, uBump, BUMP_BLEND, 0.), p, uPaw, PAW_BLEND, PAW_CREASE * (1. - .75 * uCompact));
}

vec3 lit(vec3 color, vec4 surface, vec2 tangent, float height, float thin, vec2 touch) {
  mat2 turn = rotation();
  vec2 slope = surface.xy * (sqrt(uScene.z * uScene.w) / uScene.zw);
  vec3 normal = normalize(vec3(turn * slope, surface.z));
  float broad = wrappedLight(normal) - MID_LIGHT;
  float rim = pow(sat(1. - normal.z), RIM_POWER);
  float back = sat(dot(normal, FILL));
  float nh = dot(HALF_VECTOR, normal);
  vec2 h = transpose(turn) * (HALF_VECTOR.xy - normal.xy * ((nh + HALF_VECTOR.z) / (1. + normal.z)));
  vec2 angle = vec2(h.x * h.x - h.y * h.y, 2. * h.x * h.y);
  float parallel2 = .5 * (dot(h, h) + dot(tangent, angle));
  float glint = pow(sat(1. - parallel2), GLOSS_POWER) * sat(nh) * sat(nh);

  float relief = (height - MID_HEIGHT) * (1. - DENT_SCATTER * touch.x);
  float shade = optical(OCCLUSION) * surface.w + DENT_SHADE * touch.x + COMB_SHADE * touch.y;
  float scatter = mix(RIM_BASE, 1., back) * (rim + thin * (1. - uCompact));
  float light = broad * optical(BODY_CONTRAST) - shade;
  light += glint * optical(SHEEN) + scatter * optical(RIM_LIGHT);
  vec3 rgb = dyeFiber(color, light, relief * optical(FIBER_CONTRAST));
  float glow = uStyle.x * (1. - sat(1.6 * surface.w)) * smoothstep(GLOW_EDGE.x, GLOW_EDGE.y, dot(normal.xy, normalize(LIGHT)));
  return rgb + GLOW * glow * (.55 + .9 * height) * (1. - rgb * .55);
}
`;

// 材质/毛底.ts
var coatFragment = header + space + pile.replace("const float PILE_RADIUS = 1.055;", "uniform float PILE_RADIUS;") + lighting + /* glsl */
`
const float PRESS_LIGHT = .115;
const float DARK_PRESS_LIMIT = .26;
const float PRESS_SHEEN = .21;
const vec2 PRESS_SLOPE = vec2(.035, .4);
const vec2 PRESS_LOFT = vec2(.4, .61);
const float DENT_STEP = .065;
const float DENT_SLOPE = 1.11;
const float DENT_PRESS = .049;
const float COMB_TILT = .23;
const float COMB_GAIN = .48;
const float MIN_LOFT_RADIUS = .0284;
const float TUFT_GAIN = .18;
const float TUFT_SLOPE = .50;
const float LIGHT_REACH = .044;
const float CAVITY_SHADE = .34;
const vec3 SHADOW_TINT = vec3(.135, .081, .065);
const vec3 CONTACT = vec3(5.4, 140., .188);
const vec3 AMBIENT = vec3(2.15, 45., .119);
uniform vec4 uShadow;
in vec2 vPoint;
out vec4 frag;

vec4 ground(vec2 screen) {
  if (uShadow.w <= 0.) return vec4(0.);
  vec2 q = (screen - uShadow.xy) / uShadow.z;
  float contact = CONTACT.z * exp(-dot(q * q, CONTACT.xy));
  float ambient = AMBIENT.z * exp(-dot(q * q, AMBIENT.xy));
  return vec4(SHADOW_TINT, 1.) * ((ambient + contact) * uShadow.w);
}

vec2 relief(vec2 disk, float height) {
  vec2 uv = .5 + disk / (2. * BORDER);
  float texels = float(textureSize(uCoat, 0).x) / (2. * BORDER);
  float lod = log2(max(uPixel, MIN_LOFT_RADIUS) * texels);
  vec2 offset = transpose(rotation()) * LIGHT * (LIGHT_REACH / (2. * BORDER));
  vec4 local = textureLod(uCoat, uv, lod);
  vec4 ahead = textureLod(uCoat, uv + offset, lod);
  float loft = local.b / max(MIN_ALPHA, local.a);
  float slope = loft * ahead.a - ahead.b;
  float cavity = max(0., loft - height);
  float raised = height + TUFT_GAIN * (height - loft) - cavity * CAVITY_SHADE + slope * TUFT_SLOPE;
  return vec2(raised, 1. - local.a);
}

void main() {
  vec2 screen = vPoint * uScreen;
  mat2 inverseTurn = transpose(rotation());
  vec2 p = inverseTurn * (screen - uScene.xy) / uScene.zw;
  vec4 stamp = deformation(screen);
  vec2 bend = inverseTurn * stamp.xy;
  vec2 material = p - shift(p) - COMB_GAIN * bend + p * stamp.z * DENT_PRESS;
  vec4 profile = profileAt(atan(material.y, material.x + 1e-8) / TAU);
  vec2 disk = material / mix(1., profile.x, sat(length(material) / profile.x));
  vec4 silk = coatAt(disk, uPixel / profile.x, uCompact);
  vec4 coat = vec4(0.);
  if (silk.a > MIN_ALPHA) {
    vec2 tuft = relief(disk, silk.b);
    vec4 surface = volume(material, profile);
    float sheen = 0.;
    if (uContact) {
      vec2 h = vec2(DENT_STEP, 0.);
      vec2 dent = vec2(deformation(screen + h).z - deformation(screen - h).z,
                       deformation(screen + h.yx).z - deformation(screen - h.yx).z) * DENT_SLOPE;
      surface.xy += inverseTurn * dent - COMB_TILT * bend;
      float facing = max(0., dot(dent, LIGHT));
      float peak = max(uColor.r, max(uColor.g, uColor.b));
      float dark = 1. - smoothstep(0., DARK_PRESS_LIMIT, peak);
      float ridge = smoothstep(PRESS_SLOPE.x, PRESS_SLOPE.y, facing);
      sheen = PRESS_SHEEN * dark * ridge * smoothstep(PRESS_LOFT.x, PRESS_LOFT.y, tuft.x);
      tuft.x += PRESS_LIGHT * facing;
    }
    float ragged = (silk.b - .5) * uStyle.y + (silk.r - .5) * uStyle.y * .6;
    vec3 ink = dyeAt(material, uColor, ragged, uStyle.z);
    vec3 rgb = lit(ink, surface, silk.rg * 2. - 1., tuft.x, tuft.y, stamp.zw);
    coat = vec4(mix(rgb, vec3(1.), sheen) * silk.a, silk.a);
  }
  frag = coat + ground(screen) * (1. - coat.a);
}
`;

// 材质/毛尖.ts
var liveVertex = header + space + lighting + fiber + /* glsl */
`
const vec2 NAP_GUIDE = vec2(.72, 1.28);
const vec2 CURVATURE = vec2(1.12, .74);
const float SURFACE_TURN = .84;
const float PIXEL_PAD = .9;
const vec2 FLEX = vec2(.52, .73);
const float FLUTTER = .0055;
const vec2 FLUTTER_RATE = vec2(1.24, 1.17);
const vec2 FLUTTER_PHASE = vec2(3., 4.);
const vec2 PUFF_PHASE = vec2(2.45, .73);
const float PUFF = .007;
const vec2 DRAG = vec2(.29, .17);
const float ROOT_COMB = .23;
const vec2 TIP_FLEX = vec2(.25, 1.35);
const vec2 TIP_COMB = vec2(.85, .31);
const float PRESS_RETRACTION = .29;
const float PRESS_INSET = .036;
const float TIP_LOFT = .047;
const float TIP_SCATTER = .37;
const float TIP_ALPHA = .29;
const vec2 OPACITY = vec2(.35, .48);
const float DENSITY_FADE = .12;

void main() {
  float t = section();
  vec4 profile = profileAt(aTraits.w);
  vec2 base = aRoot * (profile.x / mix(profile.x, 1., length(aRoot)));
  vec4 surface = volume(base, profile);
  vec2 dir = aGuide.xy + (surface.xy - aRoot) * (length(aGuide.xy) * SURFACE_TURN);
  vec2 across = vec2(dir.y, -dir.x);
  dir = mix(dir, dir * NAP_GUIDE.x + across * (aGuide.w - .5) * NAP_GUIDE.y, uCompact);
  vec2 p, tangent;
  float loft = strand(t, dir, optical(CURVATURE), p, tangent);

  vec4 touch = deformation(world(base + shift(base)));
  vec2 comb = transpose(rotation()) * touch.xy;
  float flex = FLEX.x + FLEX.y * aTraits.z;
  float beat = uTime * (FLUTTER_RATE.x + aTraits.z) + aGuide.w * TAU;
  vec2 flutter = vec2(sin(beat - base.y * FLUTTER_PHASE.x),
                      -cos(beat * FLUTTER_RATE.y + base.x * FLUTTER_PHASE.y)) * FLUTTER;
  vec2 puff = surface.xy * (PUFF * sin(uTime * PUFF_PHASE.x - PUFF_PHASE.y * t));
  vec2 loose = (uDrift * (DRAG.x + DRAG.y * t) + flutter + puff) * flex;
  vec2 tip = comb * (TIP_COMB.x + TIP_COMB.y * aGuide.w) - dir * (PRESS_RETRACTION * touch.z);
  tip *= min(TIP_FLEX.y, flex + TIP_FLEX.x);
  p += base + shift(base + p) + ROOT_COMB * comb + tip * t + loose * t * t - surface.xy * PRESS_INSET * touch.z;
  tangent += tip + loose * 2. * t;
  float coverage = extrude(p, tangent, t, uPixel * PIXEL_PAD);

  vec3 ink = dyeAt(base, uColor, (aGuide.w - .5) * uStyle.y * .6, uStyle.z * .5);
  vec3 rgb = lit(ink, surface, axis(tangent), loft + TIP_LOFT * t, t * TIP_SCATTER, touch.zw);
  float opacity = (OPACITY.x + OPACITY.y * aTraits.z) * (1. - TIP_ALPHA * t * t);
  float visible = smoothstep(0., max(1., DENSITY_FADE * uGroom.z), uGroom.z - float(gl_InstanceID));
  vColor = vec4(rgb, opacity * coverage * visible);
  gl_Position = vec4(world(p) / uScreen, 0., 1.);
}
`;

// 材质/眼睛.ts
var eyeFragment = pathDistance + lightDirection + /* glsl */
`
const vec3 HASH_SCALE = vec3(.1031, .1030, .0973);
const float HASH_OFFSET = 33.33;
const float TUFT_SCALE = .28;
const vec2 GRAIN_STRETCH = vec2(1., .62);
const vec2 CROSS_STRETCH = vec2(.94, .59);
const vec2 TUFT_SHIFT = vec2(1.7, 1.3);
const float CROSS_GAIN = .63;
const vec2 CONTACT_WIDTH = vec2(.025, .072);
const vec2 CONTACT_DEPTH = vec2(.10, .225);
const float MIN_CONTACT_PX = 1.5;
const float NAP_CONTACT = .12;
const vec2 BEVEL_LIGHT = vec2(.051, .044);
const float FELT_BEVEL = .042;
const float EDGE_SOFTNESS = 1.12;
const float ICON_SOFTNESS = .652;
const vec2 THIN_EYE = vec2(.008, .044);
const float GRAIN_INSET = 1.65;
const float GRAIN_SCALE = 177.;
const float GRAIN_GAIN = .075;
const vec2 FELT_SIZE = vec2(.28, .32);
const vec2 LEFT_SEED = vec2(13.71, 37.83);
const vec2 RIGHT_SEED = vec2(79.17, 11.59);
const vec2 GRAIN_FOOTPRINT = vec2(.77, 1.78);
const vec2 STITCH_WIDTH = vec2(1., 2.4);
const float STITCH_WEIGHT = .18;
uniform vec4 uFeltPose;
uniform vec4 uFeltBasis;
uniform vec4 uFeltArc;
uniform int uEyeIndex;
uniform float uCompact;
uniform float uShine;
const vec2 SHINE_AT = vec2(-.17, -.24);
const float SHINE_RADIUS = .13;
const vec2 SHINE_OPEN = vec2(.7, 1.05);

float hash(vec2 p) {
  vec3 h = fract(p.xyx * HASH_SCALE);
  h += dot(h, h.yzx + HASH_OFFSET);
  return fract((h.x + h.y) * h.z);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

vec2 feltUV() {
  vec4 arc = uFeltArc;
  vec2 q = mat2(uFeltBasis.xy, uFeltBasis.zw) * (p - uFeltPose.xy);
  if (arc.w != 0.) {
    q.y += arc.x;
    float angle = atan(q.x * arc.z, 1. - q.y * arc.z);
    float t = clamp(angle / arc.w, -1., 1.);
    vec2 tangent = vec2(cos(t * arc.w), sin(t * arc.w));
    vec2 center = vec2(1., tangent.y / (1. + tangent.x)) * (tangent.y / arc.z);
    vec2 delta = q - center;
    q = vec2(t * arc.y + dot(delta, tangent), dot(delta, vec2(-tangent.y, tangent.x)));
  }
  vec2 seed = uEyeIndex == 0 ? LEFT_SEED : RIGHT_SEED;
  return q / uFeltPose.zw * FELT_SIZE * GRAIN_SCALE + seed;
}

void main() {
  vec2 direction;
  float edge = distanceToPath(direction);
  vec2 outward = edge < 0. ? -direction : direction;
  vec2 gradient = vec2(dot(outward, dFdx(p)), dot(outward, dFdy(p)));
  float pixel = max(length(gradient), MIN_PIXEL_WIDTH);
  float aa = mix(EDGE_SOFTNESS, ICON_SOFTNESS, smoothstep(THIN_EYE.x, THIN_EYE.y, pixel)) * pixel;
  float widthPx = min(uFeltPose.z, uFeltPose.w) / pixel;
  float resolved = smoothstep(STITCH_WIDTH.x, STITCH_WIDTH.y, widthPx);
  float stitch = STITCH_WEIGHT * (1. - resolved);
  float coverage = 1. - smoothstep(-aa, aa, edge - stitch * pixel);

  float facing = dot(gradient / pixel, vec2(LIGHT.x, -LIGHT.y));
  float away = .5 - .5 * facing;
  float width = mix(CONTACT_WIDTH.x, CONTACT_WIDTH.y, away);
  float depth = mix(CONTACT_DEPTH.x, CONTACT_DEPTH.y, away) * (1. + uCompact * NAP_CONTACT);
  float spread = max(width, MIN_CONTACT_PX * pixel);
  float shadow = depth * (1. - smoothstep(0., spread, edge));

  vec2 uv = feltUV();
  float footprint = max(length(dFdx(uv)), length(dFdy(uv)));
  float detail = 1. - smoothstep(GRAIN_FOOTPRINT.x, GRAIN_FOOTPRINT.y, footprint);
  float grain = 0.;
  if (detail > 0. && edge < 0.) {
    float tuft = noise(uv * TUFT_SCALE);
    grain = noise(uv * GRAIN_STRETCH + tuft * TUFT_SHIFT.x) - .5;
    grain += CROSS_GAIN * (noise(uv.yx * CROSS_STRETCH - tuft * TUFT_SHIFT.y) - .5);
    grain *= smoothstep(0., GRAIN_INSET * aa, -edge);
  }
  float bevel = smoothstep(-FELT_BEVEL, 0., edge);
  float relief = (BEVEL_LIGHT.x * facing - BEVEL_LIGHT.y) * bevel;
  vec3 thread = tint + resolved * relief + detail * GRAIN_GAIN * grain;
  if (uShine > 0.) {
    vec2 q = mat2(uFeltBasis.xy, uFeltBasis.zw) * (p - uFeltPose.xy);
    float d = length(q - SHINE_AT * uFeltPose.zw) - SHINE_RADIUS * uFeltPose.z;
    float open = smoothstep(SHINE_OPEN.x, SHINE_OPEN.y, uFeltPose.w / uFeltPose.z);
    thread = mix(thread, vec3(1.), uShine * open * (1. - smoothstep(-pixel, pixel, d)));
  }
  float alpha = coverage + shadow * (1. - coverage);
  result = vec4(clamp(thread, 0., 1.) * coverage, alpha);
}
`;

// 材质/毛绒蛙.ts
var FUR = {
  ...NO_MARKINGS,
  cut: { length: 1, width: 1, mess: 1 },
  bumps: null,
  glow: 0,
  ragged: 0.1,
  soft: 0.03,
  shine: 0,
  mouth: null
};
var EYE_PADDING = 0.08;
var BODY_SCALE = 0.905;
var FLOOR_CLEARANCE = 0.165;
var SHADOW_OPACITY = 0.43;
var MIN_RISE2 = 1e-6;
var SHORT_SIZE = 220;
var LONG_SIZE = 560;
var REFERENCE_WEIGHT = 0.9;
var MID_SIZE = Math.sqrt(SHORT_SIZE * LONG_SIZE);
var SLOPE = 2 * Math.log(REFERENCE_WEIGHT / (1 - REFERENCE_WEIGHT)) / Math.log(LONG_SIZE / SHORT_SIZE);
function placeFelt(program, eye, index) {
  const { x, y, width, height, matrix, points } = eye;
  const [a, b, c, d] = matrix;
  const det = a * d - b * c;
  const inv = Math.abs(det) > Number.EPSILON ? 1 / det : 0;
  program.set("uFeltBasis", d * inv, -b * inv, -c * inv, a * inv);
  program.set("uFeltPose", x, y, width, height);
  program.setInt("uEyeIndex", index);
  const top = points[0];
  const bottom = points[Math.floor(points.length / 2)];
  const rise = ((top.x + bottom.x - 2 * x) * b - (top.y + bottom.y - 2 * y) * a) * inv;
  const half = (width - height) / 2;
  const curved = half > 0 && Math.abs(rise) > MIN_RISE2;
  const angle = curved ? 2 * Math.atan(rise / half) : 0;
  const curvature = curved ? 2 * rise / (half * half + rise * rise) : 0;
  program.set("uFeltArc", rise / 2, half, curvature, angle);
}
function mouthOf(frame, mouth, faceY) {
  const { x, y, cos, sin } = faceOf(frame, faceY);
  const { width, height, bend } = mouth;
  const cx = x - sin * mouth.y;
  const cy = y + cos * mouth.y;
  const outline2 = eyeOutline({ width, height, bend, tilt: 0, open: 1 });
  return {
    x: cx,
    y: cy,
    width,
    height,
    matrix: [cos, sin, -sin, cos],
    points: outline2.map((p) => ({ x: cx + cos * p.x - sin * p.y, y: cy + sin * p.x + cos * p.y }))
  };
}
function frogFur(name, look = {}) {
  const defaults = { ...FUR, ...look };
  const { cut } = defaults;
  return defineMaterial({
    name,
    contact: true,
    defaults,
    create({ gl, onDispose }) {
      const resources = createResources(gl);
      onDispose(resources.dispose);
      const primitives = createPrimitives(gl);
      onDispose(primitives.dispose);
      const felt = resources.program(quadVertex, eyeFragment);
      const shade = resources.program(quad, coatFragment);
      const live = resources.program(liveVertex, liveFragment);
      const profile = resources.texture(RADIAL_SAMPLES, 1, gl.RGBA32F);
      const field = resources.texture(RESOLUTION, RESOLUTION, gl.RGBA8);
      const coat = createCoat(gl, primitives, resources, cut);
      const uploadProfile = createProfile(gl);
      const sampleBrush = createBrushes();
      function bind(unit, texture) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
      }
      return {
        drawBody(input) {
          const { frame, colors, pixel, options, clock, still, contact, instance } = input;
          const { transform } = frame;
          primitives.bind();
          const scale = Math.sqrt(transform.scaleX * transform.scaleY);
          const pixels = VIEW_EXTENT * scale / pixel;
          const sx = transform.scaleX * BODY_SCALE;
          const sy = transform.scaleY * BODY_SCALE;
          const localPixel = pixel / Math.min(sx, sy);
          const brush = sampleBrush(
            { owner: instance, settings: { type: "plush", brush: true }, clock, still, contact },
            transform
          );
          const compact = sizeWeight(input.size * scale, MID_SIZE, SLOPE);
          bind(0, coat.texture);
          bind(1, profile);
          const floor = uploadProfile(frame.body.radii, transform);
          bind(2, field);
          if (brush.field) {
            const n = RESOLUTION;
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, brush.field);
          }
          function setPose(program) {
            program.use();
            program.setInt("uProfile", 1);
            program.setInt("uField", 2);
            program.setInt("uContact", brush.field ? 1 : 0);
            program.set(
              "uScreen",
              gl.drawingBufferWidth * pixel / 2,
              -gl.drawingBufferHeight * pixel / 2
            );
            program.set("uScene", transform.x, transform.y, sx, sy);
            program.set("uTurn", Math.cos(transform.roll), Math.sin(transform.roll));
            program.set("uTime", clock);
            program.set("uDrift", ...brush.drift);
            program.set("uPixel", localPixel);
            program.set("uCompact", compact);
            program.set("uColor", ...colors.body);
            setMarkings(program, frame, options);
            program.set("uBump", ...options.bumps ?? [0, 0, 0, 0]);
            program.set("uStyle", options.glow, options.ragged, Math.max(options.soft, localPixel), 0);
          }
          setPose(shade);
          shade.setInt("uCoat", 0);
          shade.set("PILE_RADIUS", 1 + 0.055 * Math.min(1, cut.length) ** 2);
          shade.set(
            "uShadow",
            transform.x,
            transform.y + floor * BODY_SCALE + FLOOR_CLEARANCE * sy,
            sx,
            SHADOW_OPACITY * (1 - compact) * clamp(sy)
          );
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          setPose(live);
          coat.drawGuards(live, pixels, compact);
          gl.activeTexture(gl.TEXTURE0);
          primitives.bind();
          if (!frame.eyes.length) return;
          const pad = Math.max(EYE_PADDING, 2 * pixel / Math.min(transform.scaleX, transform.scaleY));
          primitives.place(felt, transform, pixel);
          felt.set("uCompact", compact);
          felt.set("tint", ...colors.eyes);
          const parts = [...frame.eyes];
          if (options.mouth) parts.push(mouthOf(frame, options.mouth, options.faceY));
          for (const [index, part] of parts.entries()) {
            primitives.uploadPath(felt, part.points, pad);
            placeFelt(felt, part, index);
            felt.set("uShine", index < 2 ? options.shine : 0);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          }
        }
      };
    }
  });
}

// 材质/平涂蛙.ts
var BODY_BOUNDS = 1.125;
var fragment = bodyFragment.replace("void main() {", () => markings + "\nvoid main() {").replace("vec4(ink, 1.0)", "vec4(dyeAt(p, ink, 0., .75 * fwidth(p.x)), 1.0)");
function flatFrog(name, look = {}) {
  return defineMaterial2({
    name,
    defaults: { ...FUR, ...look },
    create({ gl, onDispose }) {
      const primitives = createPrimitives(gl);
      onDispose(primitives.dispose);
      const program = createProgram(gl, quadVertex, fragment);
      onDispose(program.dispose);
      return {
        drawBody({ frame, colors, pixel, options }) {
          const { transform, body, eyes } = frame;
          const margin = 1.5 * pixel / Math.min(transform.scaleX, transform.scaleY);
          const reach = Math.max(...body.radii) * BODY_BOUNDS + margin;
          primitives.bind();
          primitives.place(program, transform, pixel);
          program.set("bounds", 0, 0, reach, reach);
          program.setArray("radii", body.radii, 4);
          program.set("ink", ...colors.body);
          setMarkings(program, frame, options);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          if (!eyes.length) return;
          primitives.place(primitives.path, transform, pixel);
          for (const eye of eyes) primitives.drawPath(eye.points, colors.eyes, margin);
          if (options.mouth) {
            const mouth = mouthOf(frame, options.mouth, options.faceY);
            primitives.drawPath(mouth.points, colors.eyes, margin);
          }
        }
      };
    }
  });
}

// 材质/点阵蛙.ts
import { defineMaterial as defineMaterial3 } from "@meowsora/bloub-core/player";

// ../bloub/packages/core/src/materials/matrix/grid.glsl.ts
var grid = (
  /* glsl */
  `
const float DIODE_RADIUS = .342;
const float DIODE_AA = .68;
const float LENS_TILT = .12;
const float LENS_GAIN = .23;
const float LENS_POWER = 15.;
uniform vec3 uGrid;

vec2 withinCell() {
  return fract(p / uGrid.x + .5) - .5;
}

float disk(float r, float radius) {
  float w = DIODE_AA * uGrid.y;
  return 1. - smoothstep(radius - w, radius + w, r);
}

float lens(vec2 uv) {
  vec2 highlight = uv + LENS_TILT;
  return 1. + LENS_GAIN * exp(-LENS_POWER * dot(highlight, highlight));
}
`
);

// ../bloub/packages/core/src/materials/matrix/eyes.frag.ts
var eyeFragment2 = pathDistance + grid + /* glsl */
`
const float CELL_FILTER = .76;
const float LIT_RADIUS = .389;
const float BLOOM_RADIUS = .12;
const float BLOOM_GAIN = .21;
const float NEAR_GAIN = .092;
const float NEAR_RADIUS = .044;
const float EMITTER_GAIN = .99;
const float CORE_GAIN = .61;
const float CORE_FALLOFF = 9.;
const float EDGE_GAIN = .235;
const float ICON_HIGHLIGHT = .64;
const float MIN_STROKE_PX = .13;

void main() {
  vec2 uv = withinCell();
  float pitch = uGrid.x;
  float pixel = pitch * uGrid.y;
  float detail = uGrid.z;
  vec2 offset = uv * pitch * detail;
  vec2 normal;
  float edge = distanceToPath(p - offset, normal);
  float shell = max(0., edge + sign(edge) * dot(normal, offset));
  float w = mix(ANTIALIAS_HALF_WIDTH * pixel, CELL_FILTER * pitch, detail);
  float power = 1. - smoothstep(-w, w, edge - (1. - detail) * MIN_STROKE_PX * pixel);
  float r = length(uv);
  float near = 1. - smoothstep(0., NEAR_RADIUS, shell);
  float bloom = 1. - smoothstep(0., BLOOM_RADIUS, shell);
  float glow = BLOOM_GAIN * bloom * bloom + NEAR_GAIN * near;
  float led = power * mix(1., disk(r, LIT_RADIUS), detail);
  float hot = CORE_GAIN * power * mix(1., exp(-CORE_FALLOFF * r * r), detail);
  vec3 peak = vec3(max(tint.r, max(tint.g, tint.b)));
  vec3 light = mix(tint * EMITTER_GAIN * lens(uv), peak, hot + EDGE_GAIN * power);
  light = mix(mix(tint, peak, ICON_HIGHLIGHT), light, detail);
  vec3 rgb = mix(glow * tint, light, led);
  result = vec4(rgb, glow + led * (1. - glow));
}
`;

// ../bloub/packages/core/src/materials/outline.ts
var OUTLINE_PADDING = 0.28;
function placeOutline(primitives, program, frame, color, pixel, scale) {
  const { transform, body } = frame;
  const pose = {
    ...transform,
    scaleX: transform.scaleX * scale,
    scaleY: transform.scaleY * scale
  };
  const localPixel = pixel / Math.min(pose.scaleX, pose.scaleY);
  const reach = Math.max(...body.radii) + OUTLINE_PADDING + EDGE_MARGIN_PIXELS * localPixel;
  primitives.place(program, pose, pixel);
  program.set("bounds", 0, 0, reach, reach);
  program.setArray("radii", body.radii, 4);
  program.set("uColor", ...color);
  program.set("uPixel", localPixel);
  return { pose, localPixel };
}

// ../bloub/packages/core/src/materials/outline.glsl.ts
var outline = (
  /* glsl */
  `#version 300 es
precision highp float;
precision highp int;

const int SAMPLE_COUNT = ${RADIAL_SAMPLES};
const float TAU = ${TAU};
const float STEP = TAU / float(SAMPLE_COUNT);
const vec2 TURN = vec2(cos(STEP), sin(STEP));
const float ANGLE_EPSILON = 1e-8;
const float MIN_EDGE_SQUARED = 1e-12;
const float BAND = .51;
const int SPAN = 13;
const float AA_WIDTH = .69;

in vec2 p;
uniform vec4 radii[SAMPLE_COUNT / 4];
uniform vec3 uColor;
uniform float uPixel;
out vec4 result;

float coverage(float distance) {
  float w = AA_WIDTH * uPixel;
  return 1. - smoothstep(-w, w, distance);
}

float sampleAt(int i) {
  int wrapped = i & (SAMPLE_COUNT - 1);
  return radii[wrapped >> 2][wrapped & 3];
}

float edgeDistance(vec2 q) {
  float index = atan(q.y, q.x + ANGLE_EPSILON) / STEP;
  int mid = int(floor(index));
  float r = length(q);
  float delta = r - mix(sampleAt(mid), sampleAt(mid + 1), fract(index));
  if (abs(delta) > BAND) return delta;

  int start = mid - SPAN;
  float phase = (float(start) - index) * STEP;
  vec2 axis = vec2(cos(phase), sin(phase));
  vec2 a = axis * sampleAt(start) - vec2(r, 0.);
  float nearest = delta * delta;
  for (int k = 1; k <= 2 * SPAN + 1; ++k) {
    axis = mat2(TURN, vec2(-TURN.y, TURN.x)) * axis;
    vec2 b = axis * sampleAt(start + k) - vec2(r, 0.);
    vec2 stepVector = b - a;
    float t = clamp(-dot(a, stepVector) / max(dot(stepVector, stepVector), MIN_EDGE_SQUARED), 0., 1.);
    vec2 offset = a + stepVector * t;
    nearest = min(nearest, dot(offset, offset));
    a = b;
  }
  return sign(delta) * sqrt(nearest);
}
`
);

// 材质/点阵屏面.ts
var bodyFragment2 = outline + grid + markings + /* glsl */
`
const float RIM = .034;
const float TRIM = .009;
const float THICKNESS = .027;
const float SHADOW_WIDTH = .065;
const float SHADOW_DEPTH = .27;
const float GLASS_INSET = .03;
const float EDGE_FALLOFF = .10;
const vec3 GRAPHITE = vec3(.034, .037, .066);
const vec3 METAL = vec3(.43, .44, .52);
const vec2 LIGHT = vec2(-.52, -.85);
const vec2 REFLECTION = vec2(-.32, -.95);
const float REFLECTION_BIAS = .38;
const float REFLECTION_SHARPNESS = 10.;
const float REFLECTION_STRENGTH = .29;
const float GLASS_TINT = .064;
const float GLASS_REFLECTION = .088;
const float PANEL_GLOW = .039;
const float LAMP_TINT = .044;
const float LAMP_BASE = .031;
const float LAMP_FALLOFF = .22;
const float LAMP_COVERAGE = .38;
const float BEZEL_TINT = .15;
const float BEZEL_SHADE = .25;
const float EDGE_LIGHT = .42;
const float GRAZE = .19;
const float GLINT = .21;
const float GLINT_POWER = 16.;
const float RECESS = .52;
const float SHELL = .31;
const float SIDE = .048;
uniform float uRoll;
uniform vec2 uDim;
const float ICON_DIM = .55;
const float CELL_SOFT = .6;

vec3 dimLamps(vec2 q) {
  vec2 lean = (uFace.xy - vec2(0., uFaceY)) * BELLY_FOLLOW;
  vec2 d = q - uFace.xy;
  vec2 f = vec2(dot(d, uFace.zw), dot(d, vec2(-uFace.w, uFace.z)));
  float soft = CELL_SOFT * uGrid.x;
  vec3 light = uBellyInk * uDim.x * blob(q - lean, uBelly, 0., soft);
  return mix(light, uCheekInk * uDim.y, blob(vec2(abs(f.x), f.y), uCheek, 0., soft));
}

vec3 glass(float edge) {
  vec2 uv = withinCell();
  float r = length(uv);
  vec2 center = p - uv * uGrid.x;
  float sweep = dot(REFLECTION, p) - REFLECTION_BIAS - uRoll;
  float light = smoothstep(0., 1., sweep) + REFLECTION_STRENGTH * exp(-REFLECTION_SHARPNESS * sweep * sweep);
  vec3 panel = GRAPHITE + uColor * GLASS_TINT;
  panel += GLASS_REFLECTION * light;
  panel += PANEL_GLOW * smoothstep(0., 1., dot(p, -REFLECTION));
  vec3 sites = LAMP_BASE + uColor * LAMP_TINT;
  float visible = smoothstep(GLASS_INSET, EDGE_FALLOFF, -edge);
  float lamp = disk(r, DIODE_RADIUS) * lens(uv);
  float contrast = 1. + LAMP_FALLOFF * dot(REFLECTION, center);
  panel += sites * contrast * visible * mix(LAMP_COVERAGE, lamp, uGrid.z);
  panel += dimLamps(mix(p, center, uGrid.z)) * visible * mix(ICON_DIM, lamp, uGrid.z);
  return panel * mix(RECESS, 1., smoothstep(0., EDGE_FALLOFF, -edge));
}

void main() {
  float edge = edgeDistance(p);
  vec2 normal = vec2(dFdx(edge), -dFdy(edge));
  normal /= max(length(normal), ANGLE_EPSILON);
  float facing = dot(normal, LIGHT);
  float light = BEZEL_SHADE + EDGE_LIGHT * (.5 + .5 * facing);
  light += GLINT * pow(abs(facing), GLINT_POWER);
  vec3 metal = METAL + BEZEL_TINT * uColor;
  vec3 finish = metal * (light + GRAZE * abs(facing));
  float outer = edge - RIM;
  float trim = coverage(outer + TRIM) - coverage(edge - TRIM);
  finish = min(finish + trim * light * metal, vec3(1.));
  vec3 color = mix(finish, glass(edge), coverage(edge));
  float side = outer;
  if (outer > -uPixel && outer < THICKNESS + SHADOW_WIDTH) {
    side = min(side, edgeDistance(p - vec2(0., THICKNESS)) - RIM);
  }
  vec3 casing = mix(GRAPHITE + SIDE * uColor, finish * SHELL, 1. - max(0., normal.y));
  color = mix(casing, color, coverage(outer));
  float mask = coverage(side);
  float shadow = SHADOW_DEPTH * (1. - smoothstep(-SHADOW_WIDTH, SHADOW_WIDTH, side));
  result = vec4(color * mask, mask + (1. - mask) * shadow);
}
`;

// 材质/点阵蛙.ts
var BODY_SCALE2 = 0.972;
var COLUMNS = 56;
var MIN_PITCH = 2.3;
var ICON_GRID = 6;
var FULL_GRID = 16;
var MIN_PIXELS = 1.4;
var FULL_PIXELS = 3.1;
var EYE_PADDING2 = 0.12;
var COOL_WHITE = [0.69, 0.84, 1];
var ICE = [0.32, 0.73, 1];
var INK_FADE = 0.34;
var SILVER_LOW = 0.66;
var SILVER_HIGH = 0.92;
var INK_CHROMA = 0.045;
var FULL_CHROMA = 0.08;
var PASTEL_CHROMA = 0.16;
var LIGHT_FLOOR = 0.68;
var PANEL_FLOOR = 0.4;
function emission(color) {
  const peak = Math.max(...color);
  const low = Math.min(...color);
  const value = (peak + low) / 2;
  const spread = peak - low;
  const ink = 1 - ease(spread, 0, INK_CHROMA);
  const black = ink * (1 - ease(value, 0, INK_FADE));
  const white = ink * ease(value, 1 - INK_FADE, 1);
  const silver = (1 - black - white) * lerp(SILVER_LOW, SILVER_HIGH, value);
  const chroma = ease(spread, 0, FULL_CHROMA);
  const gain = peak === 0 ? 0 : lerp(LIGHT_FLOOR, 1, peak) / peak;
  const pastel = low * (1 - ease(spread, 0, PASTEL_CHROMA));
  function channel(i) {
    const neutral = COOL_WHITE[i] * black + ICE[i] * white + silver;
    const dye = color[i] * gain - (peak - color[i]) * pastel;
    return lerp(neutral, dye, chroma);
  }
  return [channel(0), channel(1), channel(2)];
}
function gridPitch(size) {
  return Math.hypot(2 / COLUMNS, MIN_PITCH * VIEW_EXTENT / (size * BODY_SCALE2));
}
function frogMatrix(name, look) {
  return defineMaterial3({
    name,
    defaults: { ...NO_MARKINGS, dim: [0, 0], ...look },
    create({ gl, onDispose }) {
      const primitives = createPrimitives(gl);
      onDispose(primitives.dispose);
      const body = createProgram(gl, quadVertex, bodyFragment2);
      onDispose(body.dispose);
      const eyes = createProgram(gl, quadVertex, eyeFragment2);
      onDispose(eyes.dispose);
      return {
        drawBody({ frame, colors, pixel, size, options }) {
          primitives.bind();
          const color = emission(colors.body);
          const tint = lerp(PANEL_FLOOR, 1, Math.max(...colors.body));
          const panel = [color[0] * tint, color[1] * tint, color[2] * tint];
          const { pose, localPixel } = placeOutline(primitives, body, frame, panel, pixel, BODY_SCALE2);
          const pitch = gridPitch(size);
          const sampling = ease(pitch / localPixel, MIN_PIXELS, FULL_PIXELS);
          const detail = ease(1 / pitch, ICON_GRID, FULL_GRID) * sampling;
          body.set("uGrid", pitch, localPixel / pitch, sampling);
          body.set("uRoll", pose.roll);
          body.set("uDim", ...options.dim);
          setMarkings(body, frame, options);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          if (!frame.eyes.length) return;
          primitives.place(eyes, pose, pixel);
          eyes.set("uGrid", pitch, localPixel / pitch, detail);
          for (const eye of frame.eyes) {
            primitives.uploadPath(eyes, eye.points, EYE_PADDING2 + localPixel);
            eyes.set("tint", ...color);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          }
        }
      };
    }
  });
}

// 材质/贴纸蛙.ts
import { defineMaterial as defineMaterial4 } from "@meowsora/bloub-core/player";

// 材质/贴纸印面.ts
var bodyFragment3 = outline + markings + /* glsl */
`
const vec3 PINK = vec3(1., .53, .77);
const vec3 LILAC = vec3(.78, .68, 1.);
const vec3 SKY = vec3(.53, .84, 1.);
const vec3 MINT = vec3(.51, 1., .87);
const vec3 HONEY = vec3(1., .90, .63);
const vec3 ROSE = vec3(1., .62, .75);
const vec2 LILAC_RANGE = vec2(.015, .32);
const vec2 SKY_RANGE = vec2(.23, .51);
const vec2 MINT_RANGE = vec2(.43, .69);
const vec2 HONEY_RANGE = vec2(.615, .86);
const vec2 ROSE_RANGE = vec2(.78, 1.);
const vec3 PAPER = vec3(1., .997, 1.);
const vec3 PAPER_EDGE = vec3(.785, .765, .863);
const vec3 SHADOW = vec3(.11, .063, .235);
const vec3 PEARL = vec3(.81, .78, 1.);
const vec2 SPECTRUM = vec2(.39, .29);
const vec2 SHINE = vec2(.92, .39);
const float DRIFT = .095;
const float TILT = .43;
const float GLINT_SPEED = 1.08;
const float GLINT_RANGE = .54;
const float GLINT_CENTER = -.42;
const float GLINT_TILT = 1.35;
const float GLOSS = .49;
const vec3 MAIN_GLINT = vec3(0., .037, .81);
const vec3 MAIN_GLOW = vec3(-.147, .101, .64);
const vec3 SECOND_GLINT = vec3(.54, .019, .38);
const vec3 SECOND_GLOW = vec3(.66, .17, .47);
const vec3 HUE_AXIS = vec3(.57735027);
const vec3 HUE_SWEEP = vec3(.32, .34, .4);
const vec3 DYE_GAIN = vec3(1., .72, 1.);
const float LINE_WIDTH = .012;
const float LINE_INK = .55;
const vec2 DYE_RANGE = vec2(.595, .812);
const vec3 SILVER = vec3(.69, .72, .79);
const float SILVER_TINT = .32;
const vec2 SILVER_MIDTONES = vec2(.46, .59);
const float SILVER_CHROMA = .035;
const float SILVER_CONTRAST = .54;
const float SILVER_LIFT_LIMIT = .05;
const float SHADOW_FADE = .12;
const float OPAL_MIX = .074;
const float PEARL_LIGHT = .062;
const float FULL_CHROMA = .16;
const float INK_FADE = .32;
const float INK_HIGHLIGHT = .14;
const float INK_WEIGHT = .027;
const float MIN_INK_PX = .64;
const float EDGE_WIDTH = .018;
const float EDGE_SHINE = .5;
const float DOT_PITCH = .05;
const float DOT_SIZE = .28;
const float DOT_INK = .19;
const vec2 DOT_SLOPE = vec2(.31, .95);
const vec2 PRINT_RANGE = vec2(.09, .79);
const vec2 DOT_FADE = vec2(.19, .5);
const int STAR_COUNT = 3;
const int MAX_PATH_POINTS = ${MAX_PATH_POINTS};
const float STAR_GAP = .015;
const float MIN_GAP_PX = .75;
const float STAR_STROKE = .011;
const float STAR_STRETCH = 1.18;
const float STAR_CURVE = 1.35;
const float STAR_PULSE = .075;
const float STAR_SPEED = 2.15;
const vec2 STAR_FADE = vec2(1.5, 4.);
const vec2 CAST_OFFSET = vec2(.008, .045);
const float CAST_SPREAD = .095;
const float CAST_DEPTH = .23;
const float CONTACT_DEPTH = .28;
const float CONTACT_SPREAD = .034;
const float PAPER_LIP = .014;
const float PAPER_BEVEL = .012;
const float FOLD_SHADOW = .46;
const float FOLD_SPREAD = .106;
const float FOLD_SOFTNESS = .06;
const float FOLD_TINT = .19;
const float FOLD_RANGE = .36;
const float FOLD_BRIGHT = .089;
const float FOLD_DARK = .032;
const float FOLD_RIM = .009;
const float BACK_LIGHT = .32;
const float CREASE_SHADE = .28;
const float EDGE_TINT = .66;
const float EDGE_GLINT = .68;
uniform vec3 uInk;
uniform vec4 uStars[STAR_COUNT];
uniform vec4 uPaths[MAX_PATH_POINTS];
uniform vec3 uEyes[2];
uniform vec2 uCounts;
uniform vec4 uFold;
uniform vec2 uLight;

float bell(float x, float width) {
  float t = x / width;
  return exp(-t * t);
}

vec3 iridescence(float t, vec3 dyeColor, int part) {
  vec3 color = mix(PINK, LILAC, smoothstep(LILAC_RANGE.x, LILAC_RANGE.y, t));
  color = mix(color, SKY, smoothstep(SKY_RANGE.x, SKY_RANGE.y, t));
  color = mix(color, MINT, smoothstep(MINT_RANGE.x, MINT_RANGE.y, t));
  color = mix(color, HONEY, smoothstep(HONEY_RANGE.x, HONEY_RANGE.y, t));
  color = mix(color, ROSE, smoothstep(ROSE_RANGE.x, ROSE_RANGE.y, t));
  float high = max(dyeColor.r, max(dyeColor.g, dyeColor.b));
  float low = min(dyeColor.r, min(dyeColor.g, dyeColor.b));
  float spread = high - low;
  float value = (high + low) * .5;
  float silver = smoothstep(0., INK_FADE, min(value, 1. - value));
  vec3 ink = mix(color, PAPER, value * INK_HIGHLIGHT);
  float middle = (SILVER_MIDTONES.x + SILVER_MIDTONES.y) * .5;
  float anchor = clamp(value, SILVER_MIDTONES.x, SILVER_MIDTONES.y);
  float pivot = mix(anchor, middle, smoothstep(0., SILVER_CHROMA, spread));
  float tone = min((value - pivot) * SILVER_CONTRAST, SILVER_LIFT_LIMIT);
  float weight = tone < 0. ? smoothstep(0., SHADOW_FADE, value) : silver;
  vec3 metal = mix(ink, mix(SILVER, color, SILVER_TINT), silver) + tone * weight;
  float phase = (t - .5) * HUE_SWEEP[part];
  vec3 neutral = HUE_AXIS * dot(HUE_AXIS, dyeColor);
  vec3 pigment = neutral + (dyeColor - neutral) * cos(phase) + cross(HUE_AXIS, dyeColor) * sin(phase);
  float intensity = mix(DYE_RANGE.x, DYE_RANGE.y, spread);
  vec3 dye = mix(PAPER, clamp(pigment, 0., 1.), intensity * DYE_GAIN[part] + PEARL_LIGHT * cos(TAU * t));
  return mix(metal, mix(dye, color, OPAL_MIX), smoothstep(0., FULL_CHROMA, spread));
}

float blobEdge(vec2 q, vec4 box) {
  if (box.z <= 0.) return 1.;
  vec2 v = (q - box.xy) / box.zw;
  float f = length(v);
  return (f - 1.) * f / max(length(v / box.zw), 1e-5);
}

vec3 printed(float t, float edge) {
  vec2 lean = (uFace.xy - vec2(0., uFaceY)) * BELLY_FOLLOW;
  vec2 d = p - uFace.xy;
  vec2 f = vec2(dot(d, uFace.zw), dot(d, vec2(-uFace.w, uFace.z)));
  float belly = blobEdge(p - lean, uBelly);
  float cheek = blobEdge(vec2(abs(f.x), f.y), uCheek);
  vec3 color = iridescence(t, uColor, 0);
  color = mix(color, iridescence(t, uBellyInk, 1), coverage(belly));
  float line = max(LINE_WIDTH, .5 * uPixel);
  color = mix(color, uInk, LINE_INK * coverage(abs(belly) - line) * smoothstep(0., .04, -edge));
  return mix(color, iridescence(t, uCheekInk, 2), coverage(cheek));
}

float halftone() {
  float footprint = uPixel / DOT_PITCH;
  float amount = smoothstep(PRINT_RANGE.x, PRINT_RANGE.y, dot(DOT_SLOPE, p));
  vec2 uv = p / DOT_PITCH;
  uv.x += .5 * mod(floor(uv.y), 2.);
  float d = length(fract(uv) - .5);
  float width = footprint * AA_WIDTH;
  float dots = 1. - smoothstep(-width, width, d - DOT_SIZE * amount);
  return dots * amount * (1. - smoothstep(DOT_FADE.x, DOT_FADE.y, footprint));
}

float band(float phase, vec3 profile) {
  return profile.z * bell(phase - profile.x, profile.y);
}

vec3 foil(float edge) {
  float shift = sin(uLight.x * GLINT_SPEED);
  float hue = dot(p, SPECTRUM) + .5 - DRIFT * shift - TILT * uLight.y;
  vec3 color = printed(hue, edge);
  color = mix(color, uInk, DOT_INK * halftone());
  float shine = dot(p, SHINE) - GLINT_CENTER - GLINT_RANGE * shift - GLINT_TILT * uLight.y;
  float ribbon = band(shine, MAIN_GLINT) + band(shine, MAIN_GLOW);
  ribbon += band(shine, SECOND_GLINT) + band(shine, SECOND_GLOW);
  float sheen = GLOSS * ribbon + EDGE_SHINE * bell(edge + EDGE_WIDTH, EDGE_WIDTH);
  return mix(color, PAPER, sheen);
}

vec2 eyePoint(int side, int index) {
  vec4 pair = uPaths[index];
  return side == 0 ? pair.xy : pair.zw;
}

float printMask() {
  float gap = max(STAR_GAP, MIN_GAP_PX * uPixel);
  float reach = gap + AA_WIDTH * uPixel;
  float nearest = reach * reach;
  for (int side = 0; side < 2; ++side) {
    int n = int(uCounts[side]);
    vec3 eye = uEyes[side];
    if (n == 0 || length(p - eye.xy) > eye.z + reach) continue;
    vec2 a = eyePoint(side, n - 1);
    for (int i = 0; i < n; ++i) {
      vec2 b = eyePoint(side, i);
      vec2 edge = b - a;
      float t = clamp(dot(p - a, edge) / max(dot(edge, edge), MIN_EDGE_SQUARED), 0., 1.);
      vec2 offset = p - a - edge * t;
      nearest = min(nearest, dot(offset, offset));
      a = b;
    }
  }
  return 1. - coverage(sqrt(nearest) - gap);
}

vec3 printStars(vec3 color) {
  for (int i = 0; i < STAR_COUNT; ++i) {
    vec4 star = uStars[i];
    float pulse = 1. + STAR_PULSE * sin(STAR_SPEED * uLight.x + star.w);
    float r = star.z * pulse;
    vec2 q = abs(p - star.xy) / vec2(1., STAR_STRETCH);
    float c = r * STAR_CURVE;
    vec2 tip = vec2(max(q.x, q.y) - r, min(q.x, q.y));
    float d = tip.x * c > tip.y * (c - r)
      ? length(tip)
      : length(vec2(c - r, c)) - length(q - c);
    float stroke = coverage(d - STAR_STROKE);
    float fade = smoothstep(STAR_FADE.x, STAR_FADE.y, r / uPixel);
    if (stroke > 0. && fade > 0.) {
      vec3 print = mix(mix(color, uInk, stroke), PAPER, coverage(d));
      color = mix(color, print, fade * printMask());
    }
  }
  return color;
}

vec3 corner(vec3 color, float crease, float paper) {
  if (crease < -FOLD_RANGE || crease > uPixel) return color;
  vec2 reflected = p - 2. * crease * uFold.xy;
  float edge = edgeDistance(reflected) - paper;
  float shadow = 1. - smoothstep(-FOLD_SOFTNESS, FOLD_SPREAD, edge);
  color = mix(color, SHADOW, FOLD_SHADOW * shadow);
  vec3 back = mix(PEARL, clamp(uColor + BACK_LIGHT, 0., 1.), FOLD_TINT);
  float light = smoothstep(0., FOLD_BRIGHT, -crease);
  back = mix(back, PAPER, light);
  back = mix(back, SHADOW, CREASE_SHADE * bell(crease, FOLD_DARK));
  back = mix(back, PEARL, EDGE_TINT * bell(edge + FOLD_DARK, FOLD_DARK));
  back = mix(back, PAPER, EDGE_GLINT * bell(edge, FOLD_RIM));
  return mix(color, back, coverage(edge));
}

void main() {
  float edge = edgeDistance(p);
  float paper = uFold.w;
  float crease = dot(p, uFold.xy) - uFold.z;
  float cut = max(edge - paper, crease);
  float shadow = 0.;
  if (cut > -uPixel && cut < CAST_SPREAD + length(CAST_OFFSET)) {
    float castEdge = max(edgeDistance(p - CAST_OFFSET) - paper, crease - dot(CAST_OFFSET, uFold.xy));
    shadow = CAST_DEPTH * (1. - smoothstep(-CAST_SPREAD, CAST_SPREAD, castEdge));
    shadow += CONTACT_DEPTH * (1. - smoothstep(0., CONTACT_SPREAD, cut));
  }
  float ink = max(INK_WEIGHT, min(paper * .5, uPixel * MIN_INK_PX));
  vec3 stock = mix(PAPER_EDGE, PAPER, smoothstep(0., PAPER_BEVEL, paper - edge));
  vec3 printColor = mix(uInk, printStars(foil(edge)), coverage(edge));
  vec3 color = mix(stock, printColor, coverage(edge - ink));
  color = corner(color, crease, paper);
  float lip = cut - PAPER_LIP * smoothstep(0., 1., p.y);
  float alpha = coverage(lip);
  color = mix(PAPER_EDGE, color, coverage(cut));
  float shade = (1. - alpha) * shadow;
  result = vec4(color * alpha + SHADOW * shade, alpha + shade);
}
`;

// 材质/贴纸蛙.ts
var BODY_SCALE3 = 0.923;
var INK = [0.102, 0.073, 0.195];
var PAPER = 0.103;
var DEPTH = 0.185;
var CLEARANCE = 0.09;
var ANGLE = radians(35);
var NX = Math.cos(ANGLE);
var NY = Math.sin(ANGLE);
var PROJECTION = Float32Array.from(
  { length: RADIAL_SAMPLES },
  (_, i) => Math.cos(i * TAU / RADIAL_SAMPLES - ANGLE)
);
var FLEX = 0.012;
var FREQUENCY = 1.6;
function foldPlane(frame, clock) {
  const { radii } = frame.body;
  let reach = 0;
  let face = 0;
  for (let i = 0; i < RADIAL_SAMPLES; i++) {
    reach = Math.max(reach, radii[i] * PROJECTION[i]);
  }
  for (const eye of frame.eyes) {
    for (const point of eye.points) {
      face = Math.max(face, point.x * NX + point.y * NY);
    }
  }
  const edge2 = reach + PAPER;
  const depth = DEPTH + FLEX * Math.sin(clock * FREQUENCY + frame.transform.roll);
  const crease = Math.max(edge2 - depth, (edge2 + face + CLEARANCE) / 2);
  return [NX, NY, crease, PAPER];
}
function frogSticker(name, look, stars) {
  return defineMaterial4({
    name,
    defaults: { ...NO_MARKINGS, ...look },
    create({ gl, onDispose }) {
      const primitives = createPrimitives(gl);
      onDispose(primitives.dispose);
      const body = createProgram(gl, quadVertex, bodyFragment3);
      onDispose(body.dispose);
      const sparkles = new Float32Array(stars.flat());
      const paths = new Float32Array(MAX_PATH_POINTS * 4);
      function placeEyes(eyes) {
        body.set("uCounts", eyes[0]?.points.length ?? 0, eyes[1]?.points.length ?? 0);
        if (!eyes.length) return;
        for (const [side, eye] of eyes.entries()) {
          let extent = 0;
          for (let i = 0; i < eye.points.length; i++) {
            const { x, y } = eye.points[i];
            paths[4 * i + 2 * side] = x;
            paths[4 * i + 2 * side + 1] = y;
            extent = Math.max(extent, (x - eye.x) ** 2 + (y - eye.y) ** 2);
          }
          body.set(`uEyes[${side}]`, eye.x, eye.y, Math.sqrt(extent));
        }
        body.setArray("uPaths", paths, 4);
      }
      return {
        drawBody({ frame, colors, pixel, clock, options }) {
          primitives.bind();
          const { pose, localPixel } = placeOutline(primitives, body, frame, colors.body, pixel, BODY_SCALE3);
          body.set("uInk", ...INK);
          body.set("uFold", ...foldPlane(frame, clock));
          body.set("uLight", clock, pose.roll);
          setMarkings(body, frame, options);
          placeEyes(frame.eyes);
          body.setArray("uStars", sparkles, 4);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          if (!frame.eyes.length) return;
          primitives.place(primitives.path, pose, pixel);
          for (const eye of frame.eyes) {
            primitives.drawPath(eye.points, INK, EDGE_MARGIN_PIXELS * localPixel);
          }
        }
      };
    }
  });
}

// 蛙/黑豆眼.ts
import { defineColor as defineColor2 } from "@meowsora/bloub-core";
var BEAN = { both: { width: 0.27, height: 0.42, oval: 1 } };
var 黑豆眼 = {
  ...原味,
  id: "bean",
  name: "黑豆眼",
  expression: frogFace("natural", SPREAD, { ...BEAN, gaze: { yaw: 4, pitch: 4, roll: -2 } }),
  color: defineColor2({ name: "leaf-bean", body: "#5fc21c", eyes: "#15151a" })
};

// 蛙/白肚皮.ts
var marks = {
  faceY: CLASSIC.faceY,
  belly: [0, 0.66, 0.78, 0.55],
  bellyInk: [1, 0.965, 0.83],
  cheeks: [0.74, 0.36, 0.17, 0.115],
  cheekInk: [1, 0.55, 0.6],
  paws: null
};
var finishes = {
  plush: frogFur("belly-frog", { ...marks, ragged: 0.12, soft: 0.035 }),
  flat: flatFrog("belly-frog-flat", marks),
  sticker: frogSticker("belly-frog-sticker", marks, [
    [-0.92, 0.36, 0.08, 0],
    [-0.89, 0.57, 0.036, 1],
    [0.22, 0.74, 0.07, 2]
  ]),
  matrix: frogMatrix("belly-frog-matrix", {
    ...marks,
    bellyInk: [0.62, 0.95, 0.42],
    dim: [0.3, 0.6]
  })
};
var 白肚皮 = {
  ...黑豆眼,
  id: "belly",
  name: "白肚皮",
  material: finishes.plush,
  small: finishes.flat
};

// 蛙/交接.ts
function frogAvatar({ finish = "plush", state = "idle" } = {}) {
  return {
    shape: 白肚皮.shape,
    expression: 白肚皮.expression,
    color: 白肚皮.color,
    material: finishes[finish],
    state: state === "sleep" ? 白肚皮.sleep : state
  };
}
var frogLaugh2 = 白肚皮.laugh;
var frogExpression = (id) => frogFace(id, SPREAD);
export {
  frogAvatar,
  frogExpression,
  finishes as frogFinishes,
  frogLaugh2 as frogLaugh
};
