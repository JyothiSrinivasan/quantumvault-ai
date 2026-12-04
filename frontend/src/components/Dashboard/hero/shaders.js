/**
 * GLSL for the cinematic vault hero (Step 32). WebGL2 (three r168).
 * Every animated element is computed on the GPU from uTime; the CPU only
 * updates a handful of uniforms per frame.
 */

export const NOISE_2D = /* glsl */ `
  float qvH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float qvN(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(qvH(i), qvH(i + vec2(1, 0)), f.x), mix(qvH(i + vec2(0, 1)), qvH(i + vec2(1, 1)), f.x), f.y);
  }
  float qvFbm(vec2 p) {
    float v = 0.0; float a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * qvN(p); p *= 2.03; a *= 0.5; }
    return v;
  }
`

export const BASIC_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

export const FRESNEL_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vP;
  void main() {
    vUv = uv;
    vP = position;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    vV = normalize(cameraPosition - world.xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

// Energy conduit: pulses travel along the tube (uv.x = length).
export const STRAND_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSpeed;
  uniform vec3 uColor;
  uniform float uIntensity;
  varying vec2 vUv;
  void main() {
    float x = vUv.x;
    float pulse = pow(0.5 + 0.5 * sin((x * 22.0 - uTime * uSpeed) * 3.14159), 8.0);
    float core = 0.35 + 0.65 * pow(1.0 - abs(vUv.y - 0.5) * 2.0, 2.0);
    float fade = smoothstep(0.0, 0.05, x) * smoothstep(1.0, 0.97, x);
    // A steady visible base (0.45) with brighter travelling pulses on top.
    float a = (0.45 + 0.55 * pulse) * core * fade * uIntensity;
    gl_FragColor = vec4(uColor * (0.8 + pulse * 0.9), min(a, 1.0));
  }
`

// Particles riding a polyline stored in a uniform array.
export const PATH_PARTICLE_VERT = /* glsl */ `
  uniform vec3 uPath[64];
  uniform float uTime;
  uniform float uSpeed;
  uniform float uSize;
  uniform float uPixelRatio;
  attribute float aOffset;
  attribute float aJitter;
  varying float vA;
  void main() {
    float t = fract(aOffset + uTime * uSpeed);
    float f = t * 63.0;
    int i = int(floor(f));
    vec3 p = mix(uPath[i], uPath[min(i + 1, 63)], fract(f));
    p += vec3(sin(aJitter * 12.0 + uTime), cos(aJitter * 9.0 + uTime * 1.3), sin(aJitter * 7.0 - uTime)) * 0.035;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = uSize * uPixelRatio * (8.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
    vA = smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.9, t) * (0.5 + 0.5 * fract(aJitter * 31.0));
  }
`

export const SOFT_POINT_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vA;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float s = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(uColor, s * s * vA * uOpacity);
  }
`

// Quantum Ghost particles. All periodic motion uses integer harmonics of
// uPhase (2π · t / 14 s) and per-particle rates of k / 14 s, so the figure
// loops seamlessly every 14 s. uLum (0.8–1.0) and uEmerge (0→1 once) come
// from ghostMotion.js; the body never fades below uLum.
//   kind 0 body: fixed on the silhouette; breathes, sways, flutters at the hem.
//   kind 1 trail: detaches from the lower robe, drifts up and back, dissolves.
//   kind 2 streamer: flows down the cloak surface (aBase = angle, 0, jitter).
export const GHOST_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uPhase;
  uniform float uSize;
  uniform float uPixelRatio;
  attribute vec3 aBase;
  attribute float aSeed;
  attribute float aKind;
  attribute float aRate;
  varying float vA;
  varying float vMix;
  varying float vHot;
  vec3 qvH3(float n) { return fract(sin(vec3(n, n + 1.31, n + 2.77)) * 43758.5453) * 2.0 - 1.0; }
  float robeR(float y) { return 0.34 + (0.72 - y) / 2.07 * 0.46; }
  void main() {
    float life = fract(uTime * aRate + aSeed);
    vec3 p;
    float a;
    if (aKind > 1.5) {
      // Streamer: slides down the cloak, spiralling slightly.
      float y = 0.72 - life * 2.07;
      float ang = aBase.x + sin(uPhase * 2.0 + aSeed * 20.0) * 0.12 + (0.72 - y) * 0.3;
      float r = robeR(y) * 1.03 + aBase.z;
      p = vec3(cos(ang) * r, y, sin(ang) * r * 0.8);
      a = smoothstep(0.0, 0.12, life) * smoothstep(1.0, 0.8, life) * 0.85;
      vHot = 1.0;
    } else {
      p = aBase;
      p.x += sin(uPhase * 2.0 + p.y * 1.8 + aSeed * 6.0) * 0.045;
      p.z += cos(uPhase + p.y * 2.1 + aSeed * 4.0) * 0.045;
      float hem = smoothstep(0.0, -1.3, aBase.y);
      p.y += (1.0 - aKind) * sin(atan(aBase.z, aBase.x) * 7.0 + uPhase * 4.0) * 0.07 * hem;
      vec3 drift = vec3(sin(aSeed * 40.0 + uPhase) * 0.5, 1.1, -0.7);
      p += aKind * (drift * life * 1.6 + qvH3(aSeed * 91.0) * life * 0.55);
      float flick = 0.7 + 0.3 * sin(uPhase * 5.0 + aSeed * 50.0);
      a = mix(0.62 * flick * (1.0 - hem * 0.25), (1.0 - life) * 0.5, aKind);
      vHot = 0.0;
    }
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = uSize * uPixelRatio * (1.0 + aKind * 0.35) * (8.0 / -mv.z);
    gl_Position = projectionMatrix * mv;
    vA = a;
    vMix = clamp(p.y * 0.35 + 0.55, 0.0, 1.0);
  }
`

export const GHOST_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform float uLum;
  uniform float uEmerge;
  uniform vec3 uLow;
  uniform vec3 uHigh;
  varying float vA;
  varying float vMix;
  varying float vHot;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float s = smoothstep(0.5, 0.0, d);
    vec3 col = mix(uLow, uHigh, max(vMix, vHot * 0.85));
    gl_FragColor = vec4(col, s * s * vA * uOpacity * uLum * uEmerge);
  }
`

// Quantum Ghost veil: a translucent hooded shroud under the particles that
// gives the figure a readable silhouette (fresnel rim, ragged hem).
export const VEIL_VERT = /* glsl */ `
  uniform float uPhase;
  varying vec3 vN;
  varying vec3 vV;
  varying float vY;
  void main() {
    vec3 p = position;
    float hem = smoothstep(0.2, -1.35, p.y);
    float ang = atan(p.z, p.x);
    p.y += sin(ang * 7.0 + uPhase * 4.0) * 0.07 * hem;
    p.xz *= 1.0 + sin(uPhase * 2.0 + p.y * 2.4) * 0.05 * hem;
    vec4 world = modelMatrix * vec4(p, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    vV = normalize(cameraPosition - world.xyz);
    vY = position.y;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

export const VEIL_FRAG = /* glsl */ `
  uniform float uOpacity;
  uniform float uLum;
  uniform float uEmerge;
  uniform vec3 uRim;
  uniform vec3 uBody;
  varying vec3 vN;
  varying vec3 vV;
  varying float vY;
  void main() {
    float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.6);
    float hem = smoothstep(-1.4, -0.7, vY);
    // Brighter hood rim so the hooded head reads from a distance.
    float hood = smoothstep(0.7, 1.0, vY) * 0.35;
    vec3 col = mix(uBody, uRim, clamp(fres + hood, 0.0, 1.0));
    gl_FragColor = vec4(col, (0.1 + 0.75 * fres + hood * 0.4) * hem * uOpacity * uLum * uEmerge);
  }
`

// Hybrid heart: cyan and violet bands swirl together (classical + PQ).
export const HEART_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uA;
  uniform vec3 uB;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vP;
  void main() {
    float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
    float swirl = 0.5 + 0.5 * sin(vP.y * 9.0 + uTime * 1.4 + sin(vP.x * 7.0 + uTime * 0.8) * 2.2);
    vec3 col = mix(uA, uB, swirl);
    float beat = 0.9 + 0.1 * sin(uTime * 1.6);
    // Bright inner body plus a white-hot rim: the core reads as the light source.
    vec3 c = (col * (0.9 + fres * 1.6) + vec3(1.0) * pow(fres, 4.0) * 0.7) * beat;
    // Translucent energy shell: the faceted crystal inside stays visible.
    gl_FragColor = vec4(c, 0.3 + 0.7 * fres);
  }
`

// Floor inlay: concentric rings, rotating ticks and a slow scan sweep.
export const FLOOR_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uA;
  uniform vec3 uB;
  varying vec2 vUv;
  void main() {
    vec2 p = (vUv - 0.5) * 14.0;
    float r = length(p);
    float a = atan(p.y, p.x);
    float ring = smoothstep(0.035, 0.0, abs(r - 2.6))
      + smoothstep(0.02, 0.0, abs(r - 3.25)) * 0.7
      + smoothstep(0.015, 0.0, abs(r - 4.4)) * 0.45
      + smoothstep(0.012, 0.0, abs(r - 5.6)) * 0.3;
    float ticks = step(0.93, fract((a + uTime * 0.025) / 6.28318 * 96.0)) * smoothstep(0.22, 0.0, abs(r - 3.8));
    float sweep = pow(max(0.0, cos(a - uTime * 0.3)), 30.0) * smoothstep(4.8, 2.4, r) * smoothstep(1.8, 2.6, r);
    vec3 col = mix(uA, uB, smoothstep(2.4, 5.0, r));
    float v = (ring + ticks * 0.7 + sweep * 0.45) * smoothstep(7.0, 2.2, r);
    gl_FragColor = vec4(col, min(v * 0.5, 1.0));
  }
`

// Floor glow under the door in composite mode: the core's light pooling on
// the painted floor, stretched towards the viewer like a wet reflection.
export const GLOW_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uA;
  uniform vec3 uB;
  varying vec2 vUv;
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float pool = exp(-dot(p * vec2(1.6, 0.9), p * vec2(1.6, 0.9)) * 3.0);
    // Plane is laid flat: uv.y = 0 is nearest the viewer.
    float streak = exp(-p.x * p.x * 40.0) * (1.0 - smoothstep(0.0, 0.9, abs(p.y + 0.15)));
    float breathe = 0.85 + 0.15 * sin(uTime * 1.3);
    vec3 col = mix(uA, uB, 0.5 + 0.5 * p.x);
    gl_FragColor = vec4(col, (pool * 0.45 + streak * 0.45) * breathe);
  }
`

// Light shaft on an open cone: soft edges, slow internal streaks.
export const SHAFT_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
    float v = smoothstep(0.0, 0.4, vUv.y) * smoothstep(1.0, 0.7, vUv.y);
    float streak = 0.7 + 0.3 * sin(vUv.x * 38.0 + uTime * 0.4) * sin(vUv.x * 15.0 - uTime * 0.25);
    gl_FragColor = vec4(uColor, edge * v * streak * uOpacity);
  }
`

// Low drifting mist.
export const MIST_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  ${NOISE_2D}
  void main() {
    vec2 p = vUv * vec2(3.2, 1.4);
    float n = qvFbm(p + vec2(uTime * 0.018, uTime * 0.004));
    float m = smoothstep(0.38, 0.85, n);
    float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x) * smoothstep(0.0, 0.3, vUv.y) * smoothstep(1.0, 0.35, vUv.y);
    gl_FragColor = vec4(uColor, m * edge * uOpacity);
  }
`
