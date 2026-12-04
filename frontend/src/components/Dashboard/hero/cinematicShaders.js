/**
 * Living-painting shaders for the cinematic hero (Step 32).
 *
 * PAINTING_FRAG draws hero-poster itself (same crop as the CSS <img>) and
 * animates it in a single pass:
 *   1. the enclosed core sphere and crystal rotate (one revolution per
 *      uWCrystal); the painted Quantum Ghost floats on a soft elliptical
 *      mask with a gentle cloak ripple, never touching the door;
 *   2. painted lights are relit, never repainted: the dial ticks and the
 *      violet ring brighten in waves travelling around the wheel (inner
 *      rings), and the frame's LED dots and a metallic glint circle the
 *      outer wheel; clamp lights are masked out;
 *   3. luminous overlays: a dashed orbit ring around the core, a breathing
 *      core glow, energy pulses along the painted cyan / violet conduits and
 *      the helix, glowing eyes, swaying ceiling beams, drifting floor fog.
 * All periodic terms are integer harmonics of one cycle (uCycle) or fixed
 * revolution speeds, so the animation is continuous and seamless. uIntensity
 * ramps the motion in once (0 → 1) so the live layer starts identical to the
 * still poster.
 */

import { NOISE_2D } from './shaders.js'

export const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

const COVER = /* glsl */ `
  uniform float uStageAspect;
  uniform float uImgAspect;
  uniform vec2 uCrop;
  // Stage fraction (x right, y down) -> image fraction, like object-fit: cover.
  vec2 qvToImage(vec2 s) {
    if (uStageAspect < uImgAspect) {
      float r = uImgAspect / uStageAspect;
      return vec2((s.x + (r - 1.0) * uCrop.x) / r, s.y);
    }
    float k = uStageAspect / uImgAspect;
    return vec2(s.x, (s.y + (k - 1.0) * uCrop.y) / k);
  }
  // Image fraction -> stage fraction (inverse of qvToImage).
  vec2 qvToStage(vec2 i) {
    if (uStageAspect < uImgAspect) {
      float r = uImgAspect / uStageAspect;
      return vec2(i.x * r - (r - 1.0) * uCrop.x, i.y);
    }
    float k = uStageAspect / uImgAspect;
    return vec2(i.x, i.y * k - (k - 1.0) * uCrop.y);
  }
`

export const PAINTING_FRAG = /* glsl */ `
  #define TAU 6.28318530718
  #define PI 3.14159265359
  uniform sampler2D uArt;
  uniform float uTime;
  uniform float uCycle;
  uniform float uIntensity;
  uniform float uDebug;
  uniform vec2 uDoor;
  uniform float uSphere;
  uniform float uOrbit;
  uniform vec2 uTick;
  uniform float uVioletR;
  uniform float uLed;
  uniform float uFrame;
  uniform float uClampHalf;
  uniform float uWOuter;
  uniform float uWInner;
  uniform float uWCrystal;
  uniform vec2 uGhost;
  uniform vec2 uGhostR;
  uniform float uGhostFloat;
  uniform float uGhostClear;
  uniform vec2 uEyeL;
  uniform vec2 uEyeR;
  uniform vec2 uCyan[5];
  uniform vec2 uViolet[5];
  uniform vec4 uHelix;
  uniform vec2 uBeamFrom[3];
  uniform vec2 uBeamTo[3];
  uniform float uBeamW[3];
  varying vec2 vUv;
  ${COVER}
  ${NOISE_2D}

  vec3 art(vec2 i) { return texture2D(uArt, vec2(i.x, 1.0 - i.y)).rgb; }
  vec2 toH(vec2 i) { return vec2(i.x * uImgAspect, i.y); }
  vec2 fromH(vec2 h) { return vec2(h.x / uImgAspect, h.y); }

  // Distance to a 5-point polyline (height units) and the normalised position along it.
  vec2 pathInfo(vec2 p, vec2 a0, vec2 a1, vec2 a2, vec2 a3, vec2 a4) {
    vec2 pts[5];
    pts[0] = toH(a0); pts[1] = toH(a1); pts[2] = toH(a2); pts[3] = toH(a3); pts[4] = toH(a4);
    float best = 1e9; float along = 0.0; float acc = 0.0; float total = 0.0;
    for (int k = 0; k < 4; k++) total += length(pts[k + 1] - pts[k]);
    for (int k = 0; k < 4; k++) {
      vec2 a = pts[k]; vec2 b = pts[k + 1];
      vec2 ab = b - a; float len = length(ab);
      float h = clamp(dot(p - a, ab) / (len * len), 0.0, 1.0);
      float dd = length(p - a - ab * h);
      if (dd < best) { best = dd; along = (acc + h * len) / total; }
      acc += len;
    }
    return vec2(best, along);
  }

  float band(float r, float c, float w) { return smoothstep(c - w, c - w * 0.4, r) * (1.0 - smoothstep(c + w * 0.4, c + w, r)); }
  // Gaussian falloff via x*x: the GLSL power function is undefined for negative bases.
  float qvGauss(float x) { return exp(-x * x); }

  void main() {
    vec2 s = vec2(vUv.x, 1.0 - vUv.y);
    vec2 i = qvToImage(s);
    vec2 P = toH(i);
    vec2 D = toH(uDoor);
    vec2 d = P - D;
    float rr = length(d);
    float ang = atan(d.y, d.x);
    float t = uTime;
    float ph = TAU * t / uCycle;
    float K = uIntensity;

    // ── 1. Motion warps ────────────────────────────────────────────────
    vec2 G = toH(uGhost);
    vec2 gq = (P - G) / uGhostR;
    float gMask = (1.0 - smoothstep(0.55, 1.0, length(gq))) * smoothstep(uGhostClear, uGhostClear + 0.035, rr);
    float lower = smoothstep(-0.3, 0.9, gq.y);
    vec2 drift = vec2(sin(ph) * 0.45, sin(ph * 2.0) * 0.6 + sin(ph) * 0.35) * uGhostFloat;
    vec2 cloak = vec2(qvN(P * 16.0 + vec2(0.0, -t * 0.22)) - 0.5, qvN(P * 13.0 + vec2(t * 0.09, 0.0)) - 0.5) * vec2(0.006, 0.004) * lower;
    vec2 gOff = (drift + cloak) * gMask * K;
    vec2 iStatic = fromH(P - gOff);

    // uTime starts at 0 on the first rendered frame, so every rotation starts
    // exactly at the painted pose (no catch-up spin while uIntensity ramps).
    float a = uWCrystal * t;
    vec2 dr = mat2(cos(a), sin(a), -sin(a), cos(a)) * d;
    vec2 iCore = fromH(D + dr);
    float coreW = 1.0 - smoothstep(uSphere * 0.9, uSphere * 0.985, rr);
    vec3 base = mix(art(iStatic), art(iCore), coreW);
    vec3 col = base;

    // ── 2. Relight painted lights ──────────────────────────────────────
    float cyanish = smoothstep(0.06, 0.28, base.b - base.r) * smoothstep(0.3, 0.75, base.g + base.b * 0.4);
    float violetish = smoothstep(0.05, 0.25, base.b - base.g) * smoothstep(0.12, 0.35, base.r);
    float q = mod(ang, PI * 0.25);
    float free = smoothstep(uClampHalf * 0.55, uClampHalf, min(q, PI * 0.25 - q));
    float wInner = uWInner * t;
    float tickWave = pow(0.5 + 0.5 * cos(3.0 * (ang + wInner)), 4.0);
    float tickBand = smoothstep(uTick.x - 0.006, uTick.x, rr) * (1.0 - smoothstep(uTick.y, uTick.y + 0.006, rr));
    col += base * cyanish * tickBand * tickWave * free * 1.3 * K;
    float violetWave = pow(0.5 + 0.5 * cos(2.0 * (ang - wInner)), 4.0);
    col += base * violetish * band(rr, uVioletR, 0.025) * violetWave * free * 0.9 * K;
    float wOuter = uWOuter * t;
    float chase = pow(0.5 + 0.5 * cos(4.0 * (ang - wOuter)), 10.0);
    col += base * (cyanish + violetish) * band(rr, uLed, 0.02) * chase * 1.6 * K;
    float maxc = max(base.r, max(base.g, base.b));
    float metal = (1.0 - smoothstep(0.12, 0.35, maxc - min(base.r, min(base.g, base.b)))) * smoothstep(0.18, 0.55, maxc);
    float glint = pow(0.5 + 0.5 * cos(ang - wOuter + 0.6), 28.0);
    col += vec3(0.78, 0.86, 1.0) * metal * band(rr, uFrame - 0.035, 0.05) * glint * 0.4 * K;

    // ── 3. Luminous overlays ───────────────────────────────────────────
    vec3 cyan = vec3(0.0, 0.85, 1.0);
    vec3 violet = vec3(0.66, 0.33, 0.97);
    // Orbit ring between the sphere and the clamp tips (counter-rotating).
    float ring = qvGauss((rr - uOrbit) / 0.0022);
    float dash = smoothstep(0.35, 0.75, 0.5 + 0.5 * sin(ang * 18.0 - wInner * 18.0));
    col += mix(cyan, violet, 0.5 + 0.5 * sin(ang + ph)) * ring * dash * 0.45 * K;
    // Breathing core glow (85–100 %).
    float breath = 0.925 + 0.075 * sin(ph);
    col += mix(violet, cyan, 0.4) * qvGauss(rr / (uSphere * 0.85) * 1.483) * 0.16 * breath * K;

    // Energy flowing through the PAINTED conduits: pixels near each path that
    // are already cyan / violet are relit by pulses travelling along it, so
    // the flow follows the artwork exactly (no second, misaligned strand).
    float energy = clamp(cyanish + violetish, 0.0, 1.0);
    if (i.y > 0.55) {
      vec2 pc = pathInfo(P, uCyan[0], uCyan[1], uCyan[2], uCyan[3], uCyan[4]);
      float pulseC = pow(0.5 + 0.5 * sin((pc.y * 5.0 - t * 0.16) * TAU), 6.0);
      float nearC = qvGauss(pc.x / 0.035);
      col += base * energy * nearC * (0.2 + 1.3 * pulseC) * K;
      vec2 pv = pathInfo(P, uViolet[0], uViolet[1], uViolet[2], uViolet[3], uViolet[4]);
      float pulseV = pow(0.5 + 0.5 * sin((pv.y * 4.0 - t * 0.16) * TAU), 6.0);
      float nearV = qvGauss(pv.x / 0.035);
      col += base * energy * nearV * (0.2 + 1.3 * pulseV) * K;
    }

    // Painted helix above the door: rising pulses relight its strands.
    if (i.y < uHelix.y + 0.02) {
      float x0 = uHelix.x * uImgAspect;
      float amp = uHelix.z * uImgAspect;
      float region = 1.0 - smoothstep(amp + 0.02, amp + 0.05, abs(P.x - x0));
      float fade = 1.0 - smoothstep(uHelix.y - 0.03, uHelix.y + 0.01, P.y);
      float rise = pow(0.5 + 0.5 * sin(TAU * (P.y / 0.1 + t * 0.12)), 5.0);
      col += base * energy * region * fade * (0.15 + 1.2 * rise) * K;
    }

    // Glowing eyes (follow the ghost's float), subtle pulse.
    vec2 eOff = drift * K;
    float eyes = 0.0;
    for (int k = 0; k < 2; k++) {
      vec2 e = toH(k == 0 ? uEyeL : uEyeR) + eOff;
      float ed = length(P - e);
      eyes += qvGauss(ed / 0.0045) * 0.9 + qvGauss(ed / 0.016) * 0.22;
    }
    col += vec3(0.82, 0.55, 1.0) * eyes * (0.8 + 0.2 * sin(ph * 2.0 + 1.1)) * K;
    // Spectral haze rising through the ghost.
    float haze = qvFbm(P * 5.0 + vec2(0.0, t * 0.03));
    col += violet * haze * gMask * 0.06 * K;

    // Ceiling beams sway slowly (22 s and 26 s).
    for (int k = 0; k < 3; k++) {
      vec2 F = toH(uBeamFrom[k]);
      vec2 T = toH(uBeamTo[k]);
      float sway = sin(TAU * t / (k == 1 ? 26.0 : 22.0) + float(k)) * 0.045 * K;
      vec2 dir = T - F;
      float L = length(dir);
      dir = normalize(dir);
      dir = vec2(dir.x * cos(sway) - dir.y * sin(sway), dir.x * sin(sway) + dir.y * cos(sway));
      vec2 rel = P - F;
      float along = dot(rel, dir) / L;
      float perp = abs(rel.x * dir.y - rel.y * dir.x);
      float w = uBeamW[k] * (0.25 + along);
      float beam = qvGauss(perp / max(w, 1e-3)) * smoothstep(0.0, 0.12, along) * (1.0 - smoothstep(0.65, 1.05, along));
      col += vec3(0.55, 0.8, 1.0) * beam * 0.05 * K;
    }

    // Drifting floor fog.
    float fogBand = smoothstep(0.66, 0.8, i.y) * (1.0 - smoothstep(0.96, 1.0, i.y));
    float fog = qvFbm(P * vec2(2.0, 5.0) + vec2(t * 0.012, t * 0.003));
    col += vec3(0.36, 0.42, 0.78) * smoothstep(0.35, 0.85, fog) * fogBand * 0.09 * K;

    // Tuning aid (?heroDebug=1): ring radii, door centre and ghost mask.
    if (uDebug > 0.5) {
      float lineW = 0.0015;
      float rings = 0.0;
      rings += qvGauss((rr - uSphere) / lineW);
      rings += qvGauss((rr - uOrbit) / lineW);
      rings += qvGauss((rr - uTick.x) / lineW) + qvGauss((rr - uTick.y) / lineW);
      rings += qvGauss((rr - uVioletR) / lineW);
      rings += qvGauss((rr - uLed) / lineW);
      rings += qvGauss((rr - uFrame) / lineW);
      col = mix(col, vec3(1.0, 0.9, 0.2), clamp(rings, 0.0, 1.0));
      col = mix(col, vec3(1.0, 0.2, 0.6), gMask * 0.25);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`

// Dust motes over the hall and spectral motes rising off the ghost's cloak.
export const MOTES_VERT = /* glsl */ `
  #define TAU 6.28318530718
  uniform float uTime;
  uniform float uCycle;
  uniform float uIntensity;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform vec2 uGhost;
  uniform vec2 uGhostR;
  attribute vec2 aHome;
  attribute float aSeed;
  attribute float aKind;
  attribute float aRate;
  varying float vA;
  varying float vKind;
  ${COVER}
  void main() {
    float life = fract(uTime * aRate + aSeed);
    float ph = TAU * uTime / uCycle;
    vec2 i;
    if (aKind > 0.5) {
      // Ghost mote: starts low in the cloak, rises up and slightly right.
      vec2 start = uGhost + vec2(aHome.x * uGhostR.x / uImgAspect, (0.25 + aHome.y * 0.6) * uGhostR.y);
      i = start + vec2(0.02 * life + sin(ph + aSeed * 30.0) * 0.004, -0.16 * life);
      vA = smoothstep(0.0, 0.2, life) * (1.0 - smoothstep(0.6, 1.0, life)) * 0.75;
    } else {
      i = aHome + vec2(sin(ph + aSeed * 20.0) * 0.006, -0.05 * life);
      vA = (0.25 + 0.35 * (0.5 + 0.5 * sin(ph * 3.0 + aSeed * 40.0))) * smoothstep(0.0, 0.15, life) * (1.0 - smoothstep(0.8, 1.0, life));
    }
    vec2 s = qvToStage(i);
    gl_Position = vec4(s.x * 2.0 - 1.0, 1.0 - s.y * 2.0, 0.0, 1.0);
    gl_PointSize = uSize * uPixelRatio * (aKind > 0.5 ? 1.25 : 0.85);
    vA *= uIntensity;
    vKind = aKind;
  }
`

export const MOTES_FRAG = /* glsl */ `
  varying float vA;
  varying float vKind;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float s = smoothstep(0.5, 0.0, d);
    vec3 col = mix(vec3(0.66, 0.74, 1.0), vec3(0.8, 0.62, 1.0), vKind);
    gl_FragColor = vec4(col, s * s * vA);
  }
`
