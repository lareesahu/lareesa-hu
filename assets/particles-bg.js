/* React Bits "Particles" background (JavaScript + WebGL2), loaded as a classic
 * script so the page also works straight off the disk (file://). The shaders and
 * the simulation are the component's own (github.com/DavidHDev/react-bits,
 * MIT + Commons Clause); the React wrapper is replaced by a tiny harness.
 *
 * Preset in use (lareesa's props):
 *   particleColors ["#fde68a","#f59e0b","#fef3c7"], particleCount 1060,
 *   particleSpread 12, speed 0.07, particleBaseSize 145, glow 1.15,
 *   twinkle 0.8, moveParticlesOnHover, hoverEffect "attract", shape "sparkle",
 *   sizeRandomness 1.15, depthOfField 0.05, drift "forward", driftSpeed 0.15,
 *   particleHoverFactor 0.3, hoverRadius 100, alphaParticles, disableRotation.
 *
 * Usage:  var bg = createParticlesBackground(container, canvas, props);
 *         bg.setColors(['#7c3aed', ...]);   // live retint (keep every palette the
 *                                           // same length so the cloud layout holds)
 *         bg.setOpacity(0.9);
 */
(function () {
  var SHAPES = { circle: 0, square: 1, ring: 2, sparkle: 3 };
  var EFFECTS = { parallax: 0, repel: 1, attract: 2 };
  var DRIFTS = { none: 0, up: 1, down: 2, forward: 3 };
  var MAX_COUNT = 20000;
  var MAX_LINKED = 900;
  var MAX_LINES = 9000;
  var MAX_BURSTS = 4;
  var DEPTH = 10;
  var FOCAL = 1 / Math.tan((7.5 * Math.PI) / 180);
  var NEAR = 0.1;
  var FAR = 100;
  var INTRO_SECONDS = 1.8;
  var BURST_SECONDS = 1.5;
  var BURST_SPEED = 520;
  var BURST_WIDTH = 46;

  var PARTICLE_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec3 aPosition;
layout(location = 2) in vec4 aRandom;
layout(location = 3) in vec3 aColor;
uniform mat3 uRotation;
uniform vec3 uOffset;
uniform float uSpread;
uniform float uTime;
uniform float uCamera;
uniform float uAspect;
uniform vec2 uView;
uniform float uRatio;
uniform float uSize;
uniform float uRandomness;
uniform float uBlur;
uniform float uFocus;
uniform float uGlow;
uniform float uTwinkle;
uniform int uShape;
uniform int uDrift;
uniform float uTravel;
uniform vec4 uPointer;
uniform int uEffect;
uniform float uStrength;
uniform vec4 uBursts[${MAX_BURSTS}];
uniform int uBurstCount;
uniform float uReveal;
out vec2 vLocal;
out float vRadius;
out float vBlur;
out float vAlpha;
out float vHalo;
out float vSeed;
out vec3 vColor;

vec3 bob(vec4 r, float t) {
  return vec3(
    sin(t * r.z + 6.28 * r.w) * mix(0.1, 1.5, r.x),
    sin(t * r.y + 6.28 * r.x) * mix(0.1, 1.5, r.w),
    sin(t * r.w + 6.28 * r.y) * mix(0.1, 1.5, r.z)
  );
}

void main() {
  vec3 pos = aPosition * uSpread;
  pos.z *= ${DEPTH.toFixed(1)};
  vec3 wobble = bob(aRandom, uTime);
  vec3 world = uRotation * pos + uOffset + wobble;
  float edge = 1.0;
  if (uDrift == 1 || uDrift == 2) {
    float span = uSpread * 2.0 + 3.0;
    float k = mod(aRandom.w * span + uOffset.y + wobble.y + (uDrift == 1 ? uTravel : -uTravel), span);
    world.y = k - span * 0.5;
    edge = smoothstep(0.0, span * 0.12, k) * smoothstep(span, span * 0.88, k);
  } else if (uDrift == 3) {
    float span = uSpread * ${DEPTH.toFixed(1)} * 2.0 + 3.0;
    float k = mod(aRandom.y * span + uOffset.z + wobble.z + uTravel, span);
    world.z = k - span * 0.5;
    edge = smoothstep(0.0, span * 0.1, k);
  }
  vec3 view = world - vec3(0.0, 0.0, uCamera);
  float dist = length(view);
  float ahead = -view.z;
  if (ahead < ${NEAR.toFixed(2)} || ahead > ${FAR.toFixed(1)}) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  edge *= smoothstep(1.0, 4.0, ahead);
  vec2 ndc = vec2(view.x * ${FOCAL.toFixed(6)} / uAspect, view.y * ${FOCAL.toFixed(6)}) / ahead;
  vec2 screen = (ndc * 0.5 + 0.5) * uView;

  vec2 shift = vec2(0.0);
  float flash = 0.0;
  if (uEffect != 0 && uPointer.z > 0.001) {
    vec2 delta = screen - uPointer.xy;
    float reach = length(delta);
    float falloff = exp(-dot(delta, delta) / (uPointer.w * uPointer.w));
    vec2 away = reach > 0.001 ? delta / reach : vec2(0.0);
    shift += (uEffect == 1 ? away * uPointer.w * 0.5 : -delta * 0.6) * falloff * uStrength * uPointer.z;
  }
  for (int i = 0; i < ${MAX_BURSTS}; i++) {
    if (i >= uBurstCount) break;
    vec4 burst = uBursts[i];
    vec2 delta = screen - burst.xy;
    float reach = length(delta);
    float wave = exp(-pow((reach - burst.z * ${BURST_SPEED.toFixed(1)}) / ${BURST_WIDTH.toFixed(1)}, 2.0));
    vec2 away = reach > 0.001 ? delta / reach : vec2(0.0);
    float fade = (1.0 - burst.z) * (1.0 - burst.z) * burst.w;
    shift += away * wave * fade * 56.0 * smoothstep(0.0, 30.0, reach);
    flash += wave * fade;
  }
  screen += shift;

  float diameter = (uRandomness <= 0.0 ? uSize : uSize * (1.0 + uRandomness * (aRandom.x - 0.5)) / dist) * (1.0 + min(flash, 1.0) * 0.6);
  float device = diameter * uRatio;
  float radius = max(diameter, 1.0 / uRatio) * 0.5;
  float coverage = min(1.0, device * device);
  float blur = uBlur * max(uFocus - dist, 0.0) / max(dist, 1.0);
  float halo = uGlow > 0.0 ? radius * 2.5 + 2.0 : 0.0;
  float extent = radius * (uShape == 3 ? 1.6 : 1.0) + blur + halo + 1.5;

  float twinkle = 1.0 - uTwinkle * 0.6 * (0.5 + 0.5 * sin(uTime * (6.0 + aRandom.y * 14.0) + aRandom.w * 40.0));
  float far = smoothstep(${FAR.toFixed(1)}, ${(FAR * 0.9).toFixed(1)}, ahead);
  float focus = radius / (radius + blur);
  float reveal = clamp(uReveal * 1.6 - aRandom.z * 0.6, 0.0, 1.0);

  vLocal = aCorner * extent;
  vRadius = radius;
  vBlur = blur;
  vHalo = halo;
  vSeed = aRandom.y;
  vAlpha = min(1.0, coverage * twinkle * (1.0 + flash * 1.4)) * far * edge * max(focus, 0.35) * reveal * reveal;
  vColor = aColor;
  gl_Position = vec4((screen + aCorner * extent) / uView * 2.0 - 1.0, 0.0, 1.0);
}`;

  var PARTICLE_FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
uniform int uShape;
uniform float uGlow;
uniform float uRatio;
uniform float uTime;
uniform float uSoft;
uniform float uShimmer;
uniform float uOpacity;
in vec2 vLocal;
in float vRadius;
in float vBlur;
in float vAlpha;
in float vHalo;
in float vSeed;
in vec3 vColor;
out vec4 outColor;

float ray(vec2 q, float aa) {
  float width = 0.14 * max(0.0, 1.0 - q.x);
  return (1.0 - smoothstep(width - aa, width + aa, q.y)) * step(q.x, 1.0);
}

void main() {
  float soft = vBlur + 0.7 / uRatio + vRadius * uSoft;
  float d = length(vLocal);
  float shape;
  if (uShape == 1) {
    float box = max(abs(vLocal.x), abs(vLocal.y));
    shape = 1.0 - smoothstep(vRadius * 0.86 - soft, vRadius * 0.86 + soft, box);
  } else if (uShape == 2) {
    float edge = max(vRadius * 0.22, 0.6 / uRatio);
    shape = 1.0 - smoothstep(edge - soft, edge + soft, abs(d - vRadius * 0.8));
  } else if (uShape == 3) {
    float reach = vRadius * 1.6;
    vec2 q = abs(vLocal) / max(reach, 0.0001);
    float aa = soft / max(reach, 0.0001);
    shape = max(max(ray(q, aa), ray(q.yx, aa)), 1.0 - smoothstep(vRadius * 0.32 - soft, vRadius * 0.32 + soft, d));
  } else {
    shape = 1.0 - smoothstep(vRadius - soft, vRadius + soft, d);
  }
  float halo = vHalo > 0.0 ? exp(-d / (vHalo * 0.35)) * uGlow * 0.4 : 0.0;
  float alpha = clamp(shape + halo * (1.0 - shape), 0.0, 1.0) * vAlpha * uOpacity * (1.0 - uSoft);
  if (alpha < 0.002) discard;
  vec2 uv = vLocal / max(vRadius * 2.0, 0.0001) + 0.5;
  vec3 color = clamp(vColor + uShimmer * 0.2 * sin(uv.yxx + uTime + vSeed * 6.28), 0.0, 1.0);
  outColor = vec4(color * alpha, alpha);
}`;

  var LINE_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aEnds;
layout(location = 2) in vec4 aTint;
uniform vec2 uView;
uniform float uRatio;
uniform float uWidth;
out float vAcross;
out float vHalf;
out vec4 vTint;

void main() {
  vec2 a = aEnds.xy;
  vec2 b = aEnds.zw;
  vec2 along = b - a;
  float span = max(length(along), 0.0001);
  vec2 normal = vec2(-along.y, along.x) / span;
  float reach = uWidth * 0.5 + 1.0 / uRatio;
  vec2 point = mix(a, b, aCorner.x * 0.5 + 0.5) + normal * aCorner.y * reach;
  vAcross = aCorner.y * reach;
  vHalf = uWidth * 0.5;
  vTint = aTint;
  gl_Position = vec4(point / uView * 2.0 - 1.0, 0.0, 1.0);
}`;

  var LINE_FRAGMENT = `#version 300 es
precision highp float;
uniform float uRatio;
uniform float uOpacity;
in float vAcross;
in float vHalf;
in vec4 vTint;
out vec4 outColor;

void main() {
  float edge = 0.6 / uRatio;
  float cover = 1.0 - smoothstep(vHalf - edge, vHalf + edge, abs(vAcross));
  float alpha = cover * vTint.a * uOpacity;
  outColor = vec4(vTint.rgb * alpha, alpha);
}`;

  var clamp = function (value, min, max) { return Math.min(max, Math.max(min, value)); };

  var compile = function (gl, type, source) {
    var shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    gl.deleteShader(shader);
    return null;
  };

  var link = function (gl, vertexSource, fragmentSource) {
    var vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
    var fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
    var program = gl.createProgram();
    if (!vertex || !fragment || !program) return null;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return null;
    }
    var uniforms = {};
    var count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < count; i++) {
      var info = gl.getActiveUniform(program, i);
      if (info) uniforms[info.name.replace('[0]', '')] = gl.getUniformLocation(program, info.name);
    }
    return { program: program, uniforms: uniforms };
  };

  var seeded = function (seed) {
    var state = seed >>> 0;
    return function () {
      state = (state + 0x6d2b79f5) >>> 0;
      var t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  var easeOut = function (t) { return 1 - Math.pow(1 - clamp(t, 0, 1), 3); };
  var wrap = function (value, span) { return ((value % span) + span) % span; };

  var DEFAULTS = {
    particleCount: 200,
    particleSpread: 10,
    speed: 0.1,
    particleColors: ['#ffffff'],
    moveParticlesOnHover: true,
    particleHoverFactor: 1,
    alphaParticles: false,
    particleBaseSize: 100,
    sizeRandomness: 1,
    cameraDistance: 20,
    disableRotation: false,
    pixelRatio: undefined,
    shape: 'circle',
    glow: 0.5,
    twinkle: 0.3,
    depthOfField: 0,
    connections: false,
    connectionDistance: 110,
    hoverEffect: 'parallax',
    hoverRadius: 140,
    clickBurst: true,
    drift: 'none',
    driftSpeed: 1,
    variation: 0,
    intro: true,
    opacity: 1,
    lightMode: false,
    paused: false
  };

  window.createParticlesBackground = function (container, canvas, props) {
    var P = {};
    for (var k in DEFAULTS) P[k] = (props && props[k] !== undefined) ? props[k] : DEFAULTS[k];

    var palette = (Array.isArray(P.particleColors) ? P.particleColors : [P.particleColors]).filter(Boolean).map(String);
    var settings = {
      count: clamp(Math.round(P.particleCount), 1, MAX_COUNT),
      spread: Math.max(0.1, P.particleSpread),
      speed: P.speed,
      colors: palette.length ? palette : ['#ffffff'],
      mouse: P.moveParticlesOnHover,
      hoverFactor: Math.max(0, P.particleHoverFactor),
      soft: P.alphaParticles,
      size: Math.max(0, P.particleBaseSize),
      randomness: Math.max(0, P.sizeRandomness),
      camera: Math.max(1, P.cameraDistance),
      rotate: !P.disableRotation,
      dpr: P.pixelRatio,
      shape: SHAPES[P.shape] != null ? SHAPES[P.shape] : 0,
      glow: Math.max(0, P.glow),
      twinkle: clamp(P.twinkle, 0, 1),
      depthOfField: Math.max(0, P.depthOfField),
      connections: P.connections,
      connectionDistance: Math.max(10, P.connectionDistance),
      hoverEffect: EFFECTS[P.hoverEffect] != null ? EFFECTS[P.hoverEffect] : 0,
      hoverRadius: Math.max(20, P.hoverRadius),
      clickBurst: P.clickBurst,
      drift: DRIFTS[P.drift] != null ? DRIFTS[P.drift] : 0,
      driftSpeed: P.driftSpeed,
      variation: Math.max(0, Math.round(P.variation)),
      intro: P.intro,
      opacity: clamp(P.opacity, 0, 1),
      lightMode: P.lightMode,
      paused: P.paused
    };

    var gl = canvas && canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false
    });
    if (!container || !canvas) return null;
    if (!gl) {
      canvas.dataset.bgState = 'no-webgl';
      canvas.style.display = 'none';
      return null;
    }

    var dots = link(gl, PARTICLE_VERTEX, PARTICLE_FRAGMENT);
    var lines = link(gl, LINE_VERTEX, LINE_FRAGMENT);
    if (!dots || !lines) {
      canvas.dataset.bgState = 'shader-error';
      canvas.style.display = 'none';
      return null;
    }

    var corners = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    var positionBuffer = gl.createBuffer();
    var randomBuffer = gl.createBuffer();
    var colorBuffer = gl.createBuffer();
    var dotVao = gl.createVertexArray();
    gl.bindVertexArray(dotVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    var attach = function (buffer, location, width) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, width, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(location, 1);
    };
    attach(positionBuffer, 1, 3);
    attach(randomBuffer, 2, 4);
    attach(colorBuffer, 3, 3);

    var lineBuffer = gl.createBuffer();
    var lineData = new Float32Array(MAX_LINES * 8);
    var lineVao = gl.createVertexArray();
    gl.bindVertexArray(lineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, lineBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, lineData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);

    var probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches || false;
    var cache = new Map();
    var parse = function (value) {
      if (cache.has(value)) return cache.get(value);
      var rgb = [1, 1, 1];
      if (probe) {
        probe.clearRect(0, 0, 1, 1);
        probe.fillStyle = '#ffffff';
        probe.fillStyle = value;
        probe.fillRect(0, 0, 1, 1);
        var d = probe.getImageData(0, 0, 1, 1).data;
        rgb = [d[0] / 255, d[1] / 255, d[2] / 255];
      }
      cache.set(value, rgb);
      return rgb;
    };
    var ink = function (rgb) {
      var linear = rgb.map(function (v) { return Math.pow(v, 2.2); });
      var tone = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
      var depth = Math.min(1, 0.06 / Math.max(tone, 0.0001));
      return linear.map(function (v) { return Math.pow(v * depth, 1 / 2.2); });
    };

    var view = { width: 1, height: 1, ratio: 1 };
    var pointer = { x: 0, y: 0, sx: 0, sy: 0, nx: 0, ny: 0, inside: false, active: 0 };
    var state = {
      clock: 0,
      spin: 0,
      travel: 0,
      offsetX: 0,
      offsetY: 0,
      reveal: settings.intro && !reduce ? 0 : 1
    };
    var bursts = [];
    var packedBursts = new Float32Array(MAX_BURSTS * 4);
    var cloud = {
      baseKey: '',
      colorKey: '',
      count: 0,
      positions: new Float32Array(0),
      randoms: new Float32Array(0),
      colors: new Float32Array(0)
    };
    var screen = {
      x: new Float32Array(0),
      y: new Float32Array(0),
      ahead: new Float32Array(0),
      alpha: new Float32Array(0)
    };
    var raf = 0;
    var last = 0;
    var visible = true;

    /* A palette swap keeps count + variation, so the seeded cloud is identical and only
       the colour buffer is re-uploaded. (Keep every palette the same length.) */
    var rebuild = function (s) {
      var baseKey = s.count + '|' + s.variation;
      var colorKey = (s.lightMode ? 1 : 0) + '|' + s.colors.join(',');
      if (baseKey === cloud.baseKey && colorKey === cloud.colorKey) return;
      var fresh = baseKey !== cloud.baseKey;
      cloud.baseKey = baseKey;
      cloud.colorKey = colorKey;
      var next = seeded(s.variation * 7919 + 1);
      var total = s.count;
      var positions = new Float32Array(total * 3);
      var randoms = new Float32Array(total * 4);
      var tints = new Float32Array(total * 3);
      var swatches = s.colors.map(function (value) { return (s.lightMode ? ink(parse(value)) : parse(value)); });
      for (var i = 0; i < total; i++) {
        var x;
        var y;
        var z;
        var len;
        do {
          x = next() * 2 - 1;
          y = next() * 2 - 1;
          z = next() * 2 - 1;
          len = x * x + y * y + z * z;
        } while (len > 1 || len === 0);
        var r = Math.cbrt(next());
        positions.set([x * r, y * r, z * r], i * 3);
        randoms.set([next(), next(), next(), next()], i * 4);
        var sw = swatches[Math.floor(next() * swatches.length)];
        tints.set(sw, i * 3);
      }
      cloud.count = total;
      cloud.positions = positions;
      cloud.randoms = randoms;
      cloud.colors = tints;
      if (fresh) {
        var linked = Math.min(total, MAX_LINKED);
        screen.x = new Float32Array(linked);
        screen.y = new Float32Array(linked);
        screen.ahead = new Float32Array(linked);
        screen.alpha = new Float32Array(linked);
        gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, randomBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, randoms, gl.STATIC_DRAW);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, colorBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, tints, gl.STATIC_DRAW);
    };

    var rotationOf = function (s) {
      var elapsed = state.clock * 1000;
      var x = s.rotate ? Math.sin(elapsed * 0.0002) * 0.1 : 0;
      var y = s.rotate ? Math.cos(elapsed * 0.0005) * 0.15 : 0;
      var z = s.rotate ? state.spin : 0;
      var sx = Math.sin(x), cx = Math.cos(x), sy = Math.sin(y), cy = Math.cos(y), sz = Math.sin(z), cz = Math.cos(z);
      return [
        cy * cz + sy * sx * sz,
        cx * sz,
        -sy * cz + cy * sx * sz,
        -cy * sz + sy * sx * cz,
        cx * cz,
        sy * sz + cy * sx * cz,
        sy * cx,
        -sx,
        cy * cx
      ];
    };

    var offsetOf = function () { return [state.offsetX, state.offsetY, -(1 - easeOut(state.reveal)) * 70]; };

    var project = function (s, matrix) {
      var total = Math.min(cloud.count, MAX_LINKED);
      var off = offsetOf();
      var ox = off[0], oy = off[1], oz = off[2];
      var aspect = view.width / view.height;
      var time = state.clock;
      var radius = s.hoverRadius;
      var active = s.hoverEffect !== 0 ? pointer.active : 0;
      var spanY = s.spread * 2 + 3;
      var spanZ = s.spread * DEPTH * 2 + 3;
      for (var i = 0; i < total; i++) {
        var px = cloud.positions[i * 3] * s.spread;
        var py = cloud.positions[i * 3 + 1] * s.spread;
        var pz = cloud.positions[i * 3 + 2] * s.spread * DEPTH;
        var r0 = cloud.randoms[i * 4];
        var r1 = cloud.randoms[i * 4 + 1];
        var r2 = cloud.randoms[i * 4 + 2];
        var r3 = cloud.randoms[i * 4 + 3];
        var bobX = Math.sin(time * r2 + 6.28 * r3) * (0.1 + 1.4 * r0);
        var bobY = Math.sin(time * r1 + 6.28 * r0) * (0.1 + 1.4 * r3);
        var bobZ = Math.sin(time * r3 + 6.28 * r1) * (0.1 + 1.4 * r2);
        var wx = matrix[0] * px + matrix[3] * py + matrix[6] * pz + ox + bobX;
        var wy = matrix[1] * px + matrix[4] * py + matrix[7] * pz + oy + bobY;
        var wz = matrix[2] * px + matrix[5] * py + matrix[8] * pz + oz + bobZ;
        var edge = 1;
        if (s.drift === 1 || s.drift === 2) {
          var k = wrap(r3 * spanY + oy + bobY + (s.drift === 1 ? state.travel : -state.travel), spanY);
          wy = k - spanY / 2;
          var low = clamp(k / (spanY * 0.12), 0, 1);
          var high = clamp((spanY - k) / (spanY * 0.12), 0, 1);
          edge = low * low * (3 - 2 * low) * high * high * (3 - 2 * high);
        } else if (s.drift === 3) {
          var kz = wrap(r1 * spanZ + oz + bobZ + state.travel, spanZ);
          wz = kz - spanZ / 2;
          var freshEdge = clamp(kz / (spanZ * 0.1), 0, 1);
          edge = freshEdge * freshEdge * (3 - 2 * freshEdge);
        }
        var ahead = s.camera - wz;
        if (ahead < NEAR || ahead > FAR) {
          screen.alpha[i] = 0;
          continue;
        }
        var close = clamp((ahead - 1) / 3, 0, 1);
        edge *= close * close * (3 - 2 * close);
        var sx = ((wx * FOCAL) / aspect / ahead) * 0.5 * view.width + view.width / 2;
        var sy = ((wy * FOCAL) / ahead) * 0.5 * view.height + view.height / 2;
        var dx = 0;
        var dy = 0;
        if (active > 0.001) {
          var ex = sx - pointer.sx;
          var ey = sy - pointer.sy;
          var reach = Math.hypot(ex, ey);
          var falloff = Math.exp(-(ex * ex + ey * ey) / (radius * radius)) * s.hoverFactor * active;
          if (s.hoverEffect === 1 && reach > 0.001) {
            dx += (ex / reach) * radius * 0.5 * falloff;
            dy += (ey / reach) * radius * 0.5 * falloff;
          } else if (s.hoverEffect === 2) {
            dx -= ex * 0.6 * falloff;
            dy -= ey * 0.6 * falloff;
          }
        }
        for (var b = 0; b < bursts.length; b++) {
          var burst = bursts[b];
          var progress = burst.age / BURST_SECONDS;
          var bex = sx - burst.x;
          var bey = sy - burst.y;
          var breach = Math.hypot(bex, bey);
          if (breach < 0.001) continue;
          var wave = Math.exp(-Math.pow((breach - progress * BURST_SPEED) / BURST_WIDTH, 2));
          var ramp = clamp(breach / 30, 0, 1);
          var push = wave * (1 - progress) * (1 - progress) * 56 * ramp * ramp * (3 - 2 * ramp);
          dx += (bex / breach) * push;
          dy += (bey / breach) * push;
        }
        sx += dx;
        sy += dy;
        var far = clamp((FAR - ahead) / (FAR - FAR * 0.9), 0, 1);
        var reveal = clamp(state.reveal * 1.6 - r2 * 0.6, 0, 1);
        screen.x[i] = sx;
        screen.y[i] = sy;
        screen.ahead[i] = ahead;
        screen.alpha[i] = far * far * (3 - 2 * far) * edge * reveal * reveal;
      }
      return total;
    };

    var buildLines = function (s, matrix) {
      var total = project(s, matrix);
      var reach = s.connectionDistance;
      var columns = Math.max(1, Math.ceil(view.width / reach) + 2);
      var buckets = new Map();
      for (var i = 0; i < total; i++) {
        if (screen.alpha[i] < 0.02) continue;
        var key = (Math.floor(screen.y[i] / reach) + 1) * columns + Math.floor(screen.x[i] / reach) + 1;
        var bucket = buckets.get(key);
        if (bucket) bucket.push(i);
        else buckets.set(key, [i]);
      }
      var lineCount = 0;
      var limit = reach * reach;
      var offsets = [0, 1, columns - 1, columns, columns + 1];
      buckets.forEach(function (members, key) {
        for (var o = 0; o < offsets.length; o++) {
          var offset = offsets[o];
          var others = offset === 0 ? members : buckets.get(key + offset);
          if (!others) continue;
          for (var a = 0; a < members.length; a++) {
            var ii = members[a];
            for (var b = offset === 0 ? a + 1 : 0; b < others.length; b++) {
              var jj = others[b];
              var dx = screen.x[ii] - screen.x[jj];
              var dy = screen.y[ii] - screen.y[jj];
              var gap = dx * dx + dy * dy;
              if (gap > limit || lineCount >= MAX_LINES) continue;
              var layer = clamp(1 - Math.abs(screen.ahead[ii] - screen.ahead[jj]) / 18, 0, 1);
              if (layer <= 0) continue;
              var fade = 1 - Math.sqrt(gap) / reach;
              var base = lineCount * 8;
              lineData[base] = screen.x[ii];
              lineData[base + 1] = screen.y[ii];
              lineData[base + 2] = screen.x[jj];
              lineData[base + 3] = screen.y[jj];
              lineData[base + 4] = (cloud.colors[ii * 3] + cloud.colors[jj * 3]) / 2;
              lineData[base + 5] = (cloud.colors[ii * 3 + 1] + cloud.colors[jj * 3 + 1]) / 2;
              lineData[base + 6] = (cloud.colors[ii * 3 + 2] + cloud.colors[jj * 3 + 2]) / 2;
              lineData[base + 7] = fade * fade * layer * 0.7 * Math.min(screen.alpha[ii], screen.alpha[jj]);
              lineCount++;
            }
          }
        }
      });
      return lineCount;
    };

    var render = function () {
      var s = settings;
      rebuild(s);
      var matrix = rotationOf(s);
      var off = offsetOf();
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      if (s.connections) {
        var lineCount = buildLines(s, matrix);
        if (lineCount) {
          gl.useProgram(lines.program);
          gl.bindVertexArray(lineVao);
          gl.bindBuffer(gl.ARRAY_BUFFER, lineBuffer);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, lineData.subarray(0, lineCount * 8));
          gl.uniform2f(lines.uniforms.uView, view.width, view.height);
          gl.uniform1f(lines.uniforms.uRatio, view.ratio);
          gl.uniform1f(lines.uniforms.uWidth, 1);
          gl.uniform1f(lines.uniforms.uOpacity, s.opacity);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, lineCount);
        }
      }

      var u = dots.uniforms;
      var burstCount = 0;
      for (var i = bursts.length - 1; i >= 0 && burstCount < MAX_BURSTS; i--) {
        packedBursts.set([bursts[i].x, bursts[i].y, bursts[i].age / BURST_SECONDS, 1], burstCount * 4);
        burstCount++;
      }
      gl.useProgram(dots.program);
      gl.bindVertexArray(dotVao);
      gl.uniformMatrix3fv(u.uRotation, false, matrix);
      gl.uniform3f(u.uOffset, off[0], off[1], off[2]);
      gl.uniform1f(u.uSpread, s.spread);
      gl.uniform1f(u.uTime, state.clock);
      gl.uniform1f(u.uCamera, s.camera);
      gl.uniform1f(u.uAspect, view.width / view.height);
      gl.uniform2f(u.uView, view.width, view.height);
      gl.uniform1f(u.uRatio, view.ratio);
      gl.uniform1f(u.uSize, s.size);
      gl.uniform1f(u.uRandomness, s.randomness);
      gl.uniform1f(u.uBlur, s.depthOfField * 14);
      gl.uniform1f(u.uFocus, s.camera + 14);
      gl.uniform1f(u.uGlow, s.lightMode ? s.glow * 0.3 : s.glow);
      gl.uniform1f(u.uTwinkle, s.twinkle);
      gl.uniform1i(u.uShape, s.shape);
      gl.uniform1i(u.uDrift, s.drift);
      gl.uniform1f(u.uTravel, state.travel);
      gl.uniform4f(u.uPointer, pointer.sx, pointer.sy, pointer.active, s.hoverRadius);
      gl.uniform1i(u.uEffect, s.hoverEffect);
      gl.uniform1f(u.uStrength, s.hoverFactor);
      gl.uniform4fv(u.uBursts, packedBursts);
      gl.uniform1i(u.uBurstCount, burstCount);
      gl.uniform1f(u.uReveal, state.reveal);
      gl.uniform1f(u.uSoft, s.soft ? 0.2 : 0);
      gl.uniform1f(u.uShimmer, s.lightMode ? 0 : 1);
      gl.uniform1f(u.uOpacity, s.opacity);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, cloud.count);
      gl.bindVertexArray(null);
      if (canvas.dataset.bgState !== 'running') {
        canvas.dataset.bgState = gl.getError() === gl.NO_ERROR ? 'running' : 'gl-error';
      }
    };

    var frame = function (now) {
      raf = 0;
      if (!visible || document.hidden) return;
      var s = settings;
      var dt = last ? clamp((now - last) / 1000, 0.0005, 0.05) : 1 / 60;
      last = now;
      if (s.paused) {
        state.reveal = 1;
        render();
        last = 0;
        return;
      }
      var motion = reduce ? 0 : 1;
      var pace = dt * s.speed * motion;
      state.clock += pace;
      if (s.rotate) state.spin += pace * 0.6;
      state.travel += dt * s.driftSpeed * motion * (s.drift === 3 ? 6 : 0.9);

      var engaged = s.mouse && pointer.inside && !reduce;
      var follow = 1 - Math.exp(-dt / 0.35);
      var parallax = engaged && s.hoverEffect === 0 ? s.hoverFactor : 0;
      state.offsetX += (-pointer.nx * parallax - state.offsetX) * follow;
      state.offsetY += (-pointer.ny * parallax - state.offsetY) * follow;
      pointer.sx += (pointer.x - pointer.sx) * (1 - Math.exp(-dt / 0.06));
      pointer.sy += (pointer.y - pointer.sy) * (1 - Math.exp(-dt / 0.06));
      pointer.active += ((engaged ? 1 : 0) - pointer.active) * (1 - Math.exp(-dt / 0.2));

      for (var i = bursts.length - 1; i >= 0; i--) {
        bursts[i].age += dt;
        if (bursts[i].age >= BURST_SECONDS) bursts.splice(i, 1);
      }

      if (!s.intro || reduce) state.reveal = 1;
      else if (state.reveal < 1) state.reveal = Math.min(1, state.reveal + dt / INTRO_SECONDS);

      render();
      raf = requestAnimationFrame(frame);
    };

    var wake = function () {
      if (!raf && visible && !document.hidden) raf = requestAnimationFrame(frame);
    };

    var resize = function () {
      var width = Math.max(1, container.clientWidth);
      var height = Math.max(1, container.clientHeight);
      var ratio = Math.min(settings.dpr || window.devicePixelRatio || 1, 2);
      view.width = width;
      view.height = height;
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      view.ratio = canvas.width / width;
      render();
      wake();
    };

    var locate = function (event) {
      var rect = container.getBoundingClientRect();
      var x = event.clientX - rect.left;
      var y = event.clientY - rect.top;
      var wasInside = pointer.inside;
      pointer.inside = x >= 0 && y >= 0 && x <= rect.width && y <= rect.height;
      pointer.x = x;
      pointer.y = rect.height - y;
      pointer.nx = (x / Math.max(1, rect.width)) * 2 - 1;
      pointer.ny = -((y / Math.max(1, rect.height)) * 2 - 1);
      if (pointer.inside && !wasInside) {
        pointer.sx = pointer.x;
        pointer.sy = pointer.y;
      }
    };

    var onPointerMove = function (event) {
      locate(event);
      if (!settings.paused) wake();
    };
    var onPointerDown = function (event) {
      locate(event);
      if (!pointer.inside || !settings.clickBurst || settings.paused || reduce) return;
      bursts.push({ x: pointer.x, y: pointer.y, age: 0 });
      if (bursts.length > MAX_BURSTS) bursts.shift();
      wake();
    };
    var onPointerUp = function (event) {
      if (event.pointerType !== 'mouse') pointer.inside = false;
    };
    var onPointerLeave = function () { pointer.inside = false; };
    var onVisibility = function () { last = 0; wake(); };

    var resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    var intersection = new IntersectionObserver(function (entries) {
      visible = entries.some(function (entry) { return entry.isIntersecting; });
      if (visible) { last = 0; wake(); }
    });
    intersection.observe(container);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });
    document.documentElement.addEventListener('pointerleave', onPointerLeave);
    document.addEventListener('visibilitychange', onVisibility);
    resize();

    /* ---- live retint (scroll theme) ---------------------------------- */
    var api = {
      settings: settings,
      setColors: function (colors) {
        if (!colors || !colors.length) return;
        var list = colors.map(String);
        if (list.length !== settings.colors.length || list.join(',') === settings.colors.join(',')) return;
        settings.colors = list;
        wake();
      },
      setOpacity: function (v) {
        v = clamp(+v, 0, 1);
        if (v === settings.opacity) return;
        settings.opacity = v;
        wake();
      }
    };
    window.particlesBg = api;
    return api;
  };
})();
