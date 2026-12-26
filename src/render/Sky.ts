import * as THREE from 'three';
import type { EngineUniforms } from './engine';

export type Atmosphere = 'night' | 'dawn' | 'canyon' | 'overcast' | 'day' | 'harbour';

/** Shared with the offline reflection map generator. */
export const SUN_DIRECTION: Record<Atmosphere, [number, number, number]> = {
  night: [-0.42, 0.56, -0.71], day: [0.42, 0.72, 0.55], overcast: [0.32, 0.72, -0.61],
  harbour: [0.63, 0.245, -0.76], canyon: [0.54, 0.47, -0.71], dawn: [0.46, 0.32, -0.83],
};

/** Radiance of the sky in a world direction. Shared by the dome and the environment bake. */
export const SKY_GLSL = /* glsl */ `
uniform vec3 opMoonDir;
uniform float uSkyTime;
uniform float uDawn;
uniform float uOvercast;
uniform float uHarbour;
uniform float uDay;
uniform sampler2D opNoise;

#define SKY_PI 3.14159265

float skyHash(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float skyHash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float skyHash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

vec3 skyGradient(vec3 d) {
  float h = max(d.y, 0.0);
  if (uDay > 0.5) {
    // Crisp clear corporate midday sky: clean blue zenith easing down into bright pale sunlit horizon haze.
    vec3 zenith = vec3(0.16, 0.39, 0.74);
    vec3 mid = vec3(0.42, 0.66, 0.92);
    vec3 horizon = vec3(0.80, 0.88, 0.95);
    vec3 c = mix(horizon, mid, 1.0 - exp(-h * 6.5));
    c = mix(c, zenith, 1.0 - exp(-h * 2.1));
    float towardSun = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(opMoonDir.x, 0.0, opMoonDir.z))), 0.0);
    c += vec3(0.16, 0.15, 0.11) * exp(-h * 7.0) * pow(towardSun, 2.0);
    return c;
  }
  if (uOvercast > 0.5) {
    // War-torn overcast front: brooding storm-slate zenith descending into smoky ash mist + faint distant firelight on the north horizon.
    vec3 zenith = vec3(0.145, 0.168, 0.198);
    vec3 mid = vec3(0.255, 0.274, 0.296);
    vec3 horizon = vec3(0.395, 0.408, 0.422);
    vec3 c = mix(horizon, mid, 1.0 - exp(-h * 6.0));
    c = mix(c, zenith, 1.0 - exp(-h * 2.0));
    float northGlow = max(-d.z, 0.0);
    c += vec3(0.16, 0.068, 0.025) * exp(-h * 14.0) * pow(northGlow, 2.2);
    return c;
  }
  if (uHarbour > 0.5) {
    // A narrow bank of amber mist over the roads, violet cloud base and
    // a cobalt upper sky. Keep the cool half of the sky on the salt pans.
    float light = max(dot(d.xz, opMoonDir.xz), 0.0);
    vec3 horizon = mix(vec3(0.35, 0.225, 0.30), vec3(1.23, 0.54, 0.205), pow(light, 2.5));
    vec3 band = mix(vec3(0.225, 0.15, 0.245), vec3(0.62, 0.24, 0.175), light);
    vec3 haze = mix(horizon, band, smoothstep(0.0, 0.22, h));
    vec3 upper = mix(vec3(0.076, 0.142, 0.238), vec3(0.014, 0.035, 0.105), h);
    return mix(haze, upper, smoothstep(0.07, 0.55, h));
  }
  if (uDawn > 0.5) {
    // Golden desert dawn: warm sunlit ochre-amber horizon rising through dusty rose into clear pale dawn blue.
    vec3 zenith = vec3(0.11, 0.175, 0.30);
    vec3 mid = vec3(0.42, 0.28, 0.24);
    vec3 horizon = vec3(0.84, 0.48, 0.23);
    vec3 c = mix(horizon, mid, 1.0 - exp(-h * 7.5));
    c = mix(c, zenith, 1.0 - exp(-h * 2.1));
    float towardSun = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(opMoonDir.x, 0.0, opMoonDir.z))), 0.0);
    c += vec3(0.55, 0.26, 0.08) * exp(-h * 9.0) * pow(towardSun, 2.2);
    return c;
  }
  vec3 zenith = vec3(0.0085, 0.0145, 0.036);
  vec3 mid = vec3(0.028, 0.054, 0.102);
  vec3 horizon = vec3(0.115, 0.17, 0.225);
  vec3 c = mix(horizon, mid, 1.0 - exp(-h * 9.0));
  c = mix(c, zenith, 1.0 - exp(-h * 2.2));
  // The last of the day, low on the far side from the moon. A cold rose, not a sunset.
  float away = max(dot(normalize(vec3(d.x, 0.0, d.z)), -normalize(vec3(opMoonDir.x, 0.0, opMoonDir.z))), 0.0);
  c += vec3(0.052, 0.036, 0.058) * exp(-h * 16.0) * away * away;
  return c;
}

vec3 stars(vec3 d) {
  vec3 sum = vec3(0.0);
  for (int layer = 0; layer < 2; layer++) {
    float scale = layer == 0 ? 170.0 : 380.0;
    vec3 p = d * scale;
    vec3 cell = floor(p);
    float h = skyHash3(cell + float(layer) * 19.0);
    if (h < 0.9) continue;
    vec3 o = vec3(skyHash3(cell + 3.1), skyHash3(cell + 5.7), skyHash3(cell + 9.3)) * 0.8 + 0.1;
    float r = length(p - cell - o);
    // Magnitudes follow a steep power law: a handful of bright stars over a dust of faint ones.
    float mag = pow((h - 0.9) / 0.1, 14.0) * (layer == 0 ? 3.2 : 0.8) + 0.035;
    float twinkle = 0.8 + 0.2 * sin(uSkyTime * (1.5 + h * 5.0) + h * 91.0);
    vec3 tint = mix(vec3(0.7, 0.82, 1.0), vec3(1.0, 0.93, 0.86), skyHash3(cell + 12.0));
    sum += tint * mag * twinkle * exp(-r * r * 46.0);
  }
  return sum;
}

// Moon (or daytime sun when uDay > 0.5; low golden desert sunrise disc when uDawn > 0.5; hidden behind heavy clouds on overcast).
vec3 moonDisc(vec3 d, out float cover) {
  if (uOvercast > 0.5) { cover = 0.0; return vec3(0.0); }
  float facing = dot(d, opMoonDir);
  if (facing < 0.995) { cover = 0.0; return vec3(0.0); }
  float radius = uDay > 0.5 ? 0.044 : (uDawn > 0.5 ? 0.056 : 0.082);
  vec3 m = opMoonDir;
  vec3 up = abs(m.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 ax = normalize(cross(up, m));
  vec3 ay = cross(m, ax);
  vec2 q = vec2(dot(d, ax), dot(d, ay)) / radius;
  float r2 = dot(q, q);
  cover = 1.0 - smoothstep(0.96, 1.04, sqrt(r2));
  if (cover <= 0.0) return vec3(0.0);
  if (uDay > 0.5) {
    float core = pow(max(1.0 - r2, 0.0), 0.3);
    return vec3(2.9, 2.75, 2.4) * (0.85 + core * 0.65);
  }
  if (uDawn > 0.5) {
    float core = pow(max(1.0 - r2, 0.0), 0.35);
    return vec3(2.8, 1.75, 0.92) * (0.75 + core * 0.85);
  }
  float z = sqrt(max(1.0 - r2, 0.0));
  vec2 s = q / (1.0 + z * 0.8);
  float maria = texture2D(opNoise, s * 0.19 + 0.31).r * 0.6 + texture2D(opNoise, s * 0.41 + 0.07).g * 0.4;
  float albedo = 0.62 + smoothstep(0.5, 0.42, maria) * -0.34 + smoothstep(0.54, 0.7, texture2D(opNoise, s * 0.9).b) * 0.2;
  float craters = texture2D(opNoise, s * 1.7 + 0.5).b;
  albedo *= 0.88 + craters * 0.24;
  float limb = pow(z, 0.45);
  // Bright enough to bloom, dim enough that the tone curve keeps the maria.
  return vec3(0.86, 0.91, 1.0) * albedo * limb * 2.3;
}

float cloudField(vec2 p, float t) {
  float a = texture2D(opNoise, p * 0.11 + vec2(t, t * 0.3)).r;
  vec3 b = texture2D(opNoise, p * 0.27 + vec2(-t * 1.3, t * 0.5)).rgb;
  vec3 c = texture2D(opNoise, p * 1.9 + vec2(-t * 3.0, t * 1.7)).rgb;
  return (a + b.g * 0.5 + b.b * 0.25 + c.g * 0.125 + c.b * 0.0625) / 1.9375;
}

// Thin cirrus lit from behind by the moon/sun, then a lower broken deck that shows dark against the glow.
vec3 clouds(vec3 d, vec3 base, float moonAmount) {
  if (d.y < 0.015) return base;
  float t = uSkyTime * 0.0009;
  if (uDay > 0.5) {
    float fade = smoothstep(0.015, 0.14, d.y);
    vec2 high = d.xz / (d.y + 0.10) * vec2(0.65, 1.6);
    float hc = cloudField(high + 3.0, t);
    float cirrus = smoothstep(0.52, 0.78, hc) * fade;
    vec3 c = mix(base, vec3(0.95, 0.97, 1.0), cirrus * 0.48);
    vec2 low = d.xz / (d.y + 0.24) * 1.45;
    float lc = cloudField(low + 9.0, t * 1.8);
    float puff = smoothstep(0.54, 0.76, lc) * fade;
    float rim = smoothstep(0.52, 0.64, lc) * (1.0 - smoothstep(0.64, 0.78, lc));
    vec3 shade = mix(vec3(0.70, 0.78, 0.88), vec3(0.94, 0.96, 0.99), smoothstep(0.08, 0.55, d.y) * 0.6 + moonAmount * 0.4);
    vec3 bright = vec3(1.04, 1.03, 1.0);
    return mix(c, mix(shade, bright, rim * 0.85 + smoothstep(0.64, 0.78, lc) * 0.45), puff * 0.72);
  }
  if (uOvercast > 0.5) {
    float fade = smoothstep(0.015, 0.12, d.y);
    vec2 high = d.xz / (d.y + 0.12) * vec2(0.85, 1.35);
    float hc = cloudField(high + 2.0, t * 1.5);
    float overcastSheet = smoothstep(0.30, 0.72, hc) * fade;
    vec3 sheetCol = mix(vec3(0.32, 0.34, 0.37), vec3(0.49, 0.51, 0.54), moonAmount * 0.65);
    vec3 c = mix(base, sheetCol, overcastSheet * 0.78);
    vec2 low = d.xz / (d.y + 0.22) * 1.95;
    float lc = cloudField(low + 7.5, t * 2.6);
    float stormDeck = smoothstep(0.40, 0.68, lc) * fade;
    vec3 stormUnder = mix(vec3(0.12, 0.135, 0.155), vec3(0.22, 0.24, 0.265), smoothstep(0.08, 0.55, d.y));
    float silverEdge = smoothstep(0.38, 0.48, lc) * (1.0 - smoothstep(0.48, 0.62, lc));
    return mix(c, stormUnder + vec3(0.35, 0.38, 0.42) * silverEdge * (0.6 + moonAmount), stormDeck * 0.86);
  }
  // The moon/sun is the map's landmark, so the deck parts around it.
  float clear = 1.0 - smoothstep(0.962, 0.992, dot(d, opMoonDir)) * 0.94;
  float fade = smoothstep(0.015, 0.14, d.y) * clear;
  vec2 high = d.xz / (d.y + 0.09) * vec2(0.7, 1.9);
  float hc = cloudField(high + 3.0, t);
  float cirrus = smoothstep(0.5, 0.74, hc) * fade;
  vec3 lit = uDawn > 0.5
    ? vec3(0.62, 0.38, 0.24) + vec3(1.15, 0.72, 0.36) * moonAmount
    : vec3(0.075, 0.105, 0.155) + vec3(0.5, 0.58, 0.72) * moonAmount;
  vec3 c = mix(base, lit, cirrus * (uDawn > 0.5 ? 0.52 : 0.42));

  vec2 low = d.xz / (d.y + 0.2) * 1.7;
  float lc = cloudField(low + 9.0, t * 2.2);
  float deck = smoothstep(0.5, 0.7, lc) * fade;
  float rim = smoothstep(0.52, 0.6, lc) * (1.0 - smoothstep(0.6, 0.72, lc));
  if (uHarbour > 0.5) {
    float edge = smoothstep(0.45, 0.57, lc) * (1.0 - smoothstep(0.57, 0.69, lc));
    vec3 shade = mix(vec3(0.12, 0.075, 0.122), vec3(0.033, 0.057, 0.102), smoothstep(0.1, 0.68, d.y));
    vec3 copper = vec3(1.28, 0.45, 0.154) * (0.25 + moonAmount * 2.5);
    return mix(c, shade + copper * edge, smoothstep(0.44, 0.71, lc) * fade * 0.89);
  }
  if (uDawn > 0.5) {
    vec3 under = mix(vec3(0.24, 0.16, 0.15), vec3(0.36, 0.24, 0.21), smoothstep(0.1, 0.5, d.y));
    return mix(c, under + vec3(1.25, 0.74, 0.34) * (0.25 + moonAmount) * rim * 2.0, deck * 0.65);
  }
  vec3 under = mix(vec3(0.012, 0.02, 0.038), vec3(0.03, 0.045, 0.07), smoothstep(0.1, 0.5, d.y));
  return mix(c, under + vec3(0.42, 0.5, 0.64) * moonAmount * rim * 2.2, deck * 0.9);
}

// Distant storm-shrouded mountain ridges & battle-smoke horizon for the overcast war front.
vec3 overcastRidges(vec3 d, vec3 c) {
  if (d.y > 0.22 || d.y < -0.04) return c;
  float a = atan(d.x, d.z);
  float e = d.y;
  vec3 haze = skyGradient(vec3(d.x, 0.015, d.z));
  float farRidge = 0.032 + 0.026 * sin(a * 3.0 + 0.4) + 0.016 * sin(a * 7.0 - 1.1) + 0.009 * sin(a * 13.0 + 2.3);
  c = mix(c, mix(haze, vec3(0.16, 0.18, 0.20), 0.42), step(e, max(0.008, farRidge)));
  float nearRidge = 0.014 + 0.018 * sin(a * 5.0 - 0.8) + 0.010 * sin(a * 11.0 + 1.5);
  c = mix(c, mix(haze, vec3(0.10, 0.11, 0.12), 0.68), step(e, max(0.004, nearRidge)));
  return c;
}

// Distant sandstone desert mesas & dunes for the dawn desert horizon (replaces city skyline on desert map).
vec3 desertMesas(vec3 d, vec3 c) {
  if (d.y > 0.24 || d.y < -0.04) return c;
  float a = atan(d.x, d.z);
  float e = d.y;
  vec3 haze = skyGradient(vec3(d.x, 0.015, d.z));
  // Far hazy mesa ridge
  float farWave = 0.028 + 0.024 * sin(a * 3.0 + 0.7) + 0.014 * sin(a * 7.0 - 1.2);
  float farPlateau = clamp(farWave + 0.018 * smoothstep(0.35, 0.65, sin(a * 5.0 + 2.1)), 0.008, 0.078);
  c = mix(c, mix(haze, vec3(0.36, 0.22, 0.16), 0.38), step(e, farPlateau));
  // Nearer flat-topped buttes & sweeping dune line
  float nearWave = 0.014 + 0.016 * sin(a * 4.0 - 0.5) + 0.010 * sin(a * 11.0 + 1.8);
  float butte = step(0.55, sin(a * 6.0 + 0.9)) * 0.024 * (1.0 - smoothstep(0.7, 0.95, abs(fract(a * 0.95) - 0.5) * 2.0));
  float nearTop = max(0.004, nearWave + butte);
  c = mix(c, mix(haze, vec3(0.24, 0.14, 0.10), 0.62), step(e, nearTop));
  return c;
}

// One row of the distant skyline. Returns the silhouette's top at azimuth a, in sine-of-elevation units.
float skylineRow(float a, float cells, float tall, float seed, out float id, out float across) {
  float x = a * cells;
  float i = floor(x);
  float f = x - i;
  id = i + seed;
  across = f;
  float h = skyHash(id * 1.37);
  h = h * h * h;
  float fill = 0.55 + 0.45 * skyHash(id * 2.11 + 3.0);
  float inside = step(abs(f - 0.5), fill * 0.5);
  float setback = step(abs(f - 0.5), fill * 0.3);
  float top = tall * (0.16 + h) * (0.62 + 0.38 * setback);
  // A mast on some of the taller blocks.
  float mast = step(abs(f - 0.5), 0.022) * step(0.55, skyHash(id * 3.7)) * tall * 0.34;
  return (top + mast) * inside;
}

// Reactor-scale forms on the horizon: hyperboloid stacks with a city climbing their sides, far
// enough away to go blue. Ribs and service rings keep them from reading as smooth cones.
float colossus(float a, float e, out float glow, out float ribs) {
  float s = 0.0;
  glow = 0.0;
  ribs = 0.0;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float centre = -2.9 + fi * 1.07 + 0.34 * sin(fi * 2.1);
    float da = a - centre;
    da = da - 6.2831853 * floor(da / 6.2831853 + 0.5);
    float w = 0.05 + 0.06 * skyHash(fi + 9.0);
    // Max half-width is w * 1.20 and glow support ends at width * 1.6 <= w * 1.92.
    if (abs(da) > w * 2.0) continue;
    float h = 0.15 + 0.24 * skyHash(fi + 4.0);
    float t = clamp(e / h, 0.0, 1.0);
    float u = (t - 0.74) * 1.35;
    float width = w * (0.58 + 0.62 * u * u);
    float wall = (1.0 - smoothstep(width * 0.97, width * 1.03, abs(da))) * step(e, h);
    // Mast clusters on the rim.
    float mast = step(abs(fract(da / width * 2.5) - 0.5), 0.05) * step(abs(da), width) * step(h, e) * step(e, h + 0.018 + 0.02 * skyHash(floor(da / width * 2.5) + fi));
    s = max(s, max(wall, mast));
    float band = step(0.82, fract(t * 9.0 + fi * 0.3)) * wall;
    float strut = step(0.9, fract(da / width * 7.0 + t * 1.5)) * wall;
    ribs = max(ribs, max(band, strut * 0.6));
    glow = max(glow, (1.0 - smoothstep(0.0, width * 1.6, abs(da))) * exp(-abs(e - h) * 70.0));
  }
  return s;
}

vec3 skyline(vec3 d, vec3 c) {
  if (d.y > 0.5 || d.y < -0.04) return c;
  float a = atan(d.x, d.z);
  float e = d.y;
  vec3 haze = skyGradient(vec3(d.x, 0.012, d.z));
  // Far to near, each row less hazy than the last.
  float id, across;
  float top = skylineRow(a, 30.0, 0.075, 11.0, id, across);
  float glow, ribs;
  float big = colossus(a, e, glow, ribs);
  float top2 = skylineRow(a, 62.0, 0.05, 37.0, id, across);
  float row2 = step(e, top2);
  if (uDay > 0.5) {
    c = mix(c, mix(haze, vec3(0.56, 0.65, 0.76), 0.28), step(e, top));
    c = mix(c, mix(haze, vec3(0.46, 0.56, 0.68), 0.44 + ribs * 0.12), big);
    c = mix(c, mix(haze, vec3(0.38, 0.46, 0.56), 0.62), row2);
    return c;
  }
  c = mix(c, mix(haze, vec3(0.032, 0.058, 0.094), 0.22), step(e, top));
  c = mix(c, mix(haze, vec3(0.016, 0.03, 0.054), 0.55 + ribs * 0.2), big);
  c += vec3(0.1, 0.34, 0.44) * glow * 0.5;
  vec3 near = vec3(0.0105, 0.018, 0.032);
  c = mix(c, near, row2 * 0.9);
  // Sparse window lights, and red beacons on the masts.
  vec2 win = vec2(across * 7.0 + id, e * 600.0);
  float lit = step(0.975, skyHash2(floor(win))) * row2;
  c += vec3(0.52, 0.72, 0.9) * lit * 0.28;
  float beacon = 1.0 - smoothstep(0.0, 0.0022, length(vec2((across - 0.5) / 62.0, e - top2)));
  float blink = step(0.5, fract(uSkyTime * 0.5 + skyHash(id) * 3.0));
  c += vec3(2.4, 0.08, 0.05) * beacon * blink * step(0.55, skyHash(id * 3.7));
  return c;
}

vec3 skyRadiance(vec3 d) {
  vec3 c = skyGradient(d);
  float moonCos = max(dot(d, opMoonDir), 0.0);
  if (uDay > 0.5) {
    float halo = pow(moonCos, 140.0) * 0.75 + pow(moonCos, 24.0) * 0.16 + pow(moonCos, 5.0) * 0.06;
    c += vec3(1.0, 0.96, 0.88) * halo;
  } else if (uOvercast > 0.5) {
    float diffuseHalo = pow(moonCos, 16.0) * 0.14 + pow(moonCos, 4.0) * 0.07;
    c += vec3(0.56, 0.59, 0.64) * diffuseHalo;
  } else if (uDawn > 0.5) {
    float halo = pow(moonCos, 120.0) * 0.9 + pow(moonCos, 20.0) * 0.24 + pow(moonCos, 4.0) * 0.09;
    c += vec3(1.15, 0.64, 0.28) * halo;
    if (d.y > 0.35) c += stars(d) * smoothstep(0.35, 0.75, d.y) * 0.16;
  } else {
    float halo = pow(moonCos, 180.0) * 0.32 + pow(moonCos, 28.0) * 0.05 + pow(moonCos, 6.0) * 0.012;
    c += vec3(0.5, 0.64, 0.92) * halo;
    if (d.y > 0.03) {
      float starFade = smoothstep(0.03, 0.3, d.y) * (1.0 - min(pow(moonCos, 12.0) * 3.0, 1.0));
      if (starFade > 0.0) c += stars(d) * starFade;
    }
  }
  float cover;
  vec3 disc = moonDisc(d, cover);
  c = mix(c, disc, cover);
  c = clouds(d, c, pow(moonCos, 10.0) * 0.5 + pow(moonCos, 80.0) * 0.5);
  // Canyon uses solid mountain ranges. A painted horizon would float above them at altitude.
  if (uOvercast > 0.5 || uHarbour > 0.5) c = overcastRidges(d, c);
  else if (uDawn < 0.5) c = skyline(d, c);
  else if (uDawn < 1.5) c = desertMesas(d, c);
  // Below the horizon is a ground haze the map hides.
  vec3 groundHaze = uDay > 0.5
    ? vec3(0.54, 0.59, 0.65)
    : (uOvercast > 0.5 ? vec3(0.18, 0.185, 0.19) : (uDawn > 0.5 ? vec3(0.34, 0.22, 0.14) : vec3(0.02, 0.032, 0.05)));
  if (d.y < 0.0) c = mix(c, groundHaze, clamp(-d.y * 8.0, 0.0, 1.0));
  return c;
}
`;

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`;

const FRAG = /* glsl */ `
varying vec3 vDir;
uniform vec3 uSkyTint;
${SKY_GLSL}
void main() {
  gl_FragColor = vec4(skyRadiance(normalize(vDir)) * uSkyTint, 1.0);
}`;

// A retry must also avoid compiling the original dome shader when the first world frame draws.
const SAFE_FRAG = /* glsl */ `
varying vec3 vDir;
uniform samplerCube skyMap;
uniform bool hasSkyMap;
void main() {
  vec3 d = normalize(vDir);
  vec3 c = hasSkyMap ? textureCube(skyMap, vec3(-d.x, d.yz)).rgb
                     : mix(vec3(0.12, 0.17, 0.23), vec3(0.01, 0.02, 0.04), max(0.0, d.y));
  gl_FragColor = vec4(c, 1.0);
}`;

/** Procedural dome (blue-hour night default, golden dawn desert, overcast storm war front, or clear city day) plus PMREM environment. */
export class Sky {
  readonly mesh: THREE.Mesh;
  /** Multiplies the drawn dome (`SceneLook`). */
  readonly tint = new THREE.Vector3(1, 1, 1);
  private readonly material: THREE.ShaderMaterial;

  constructor(engine: EngineUniforms, safe = false) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: safe ? SAFE_FRAG : FRAG,
      uniforms: {
        skyMap: { value: null }, hasSkyMap: { value: false },
        opMoonDir: engine.opMoonDir,
        opNoise: engine.opNoise,
        uSkyTime: { value: 0 },
        uSkyTint: { value: this.tint },
        uDawn: { value: 0 },
        uHarbour: { value: 0 },
        uOvercast: { value: 0 },
        uDay: { value: 0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      toneMapped: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), this.material);
    this.mesh.frustumCulled = false;
    // Last among opaques: the tiler's hidden-surface pass then skips every pixel the world covers.
    this.mesh.renderOrder = 1e6;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
  }

  setEnvironment(texture: THREE.Texture | null): void {
    this.material.uniforms.skyMap!.value = texture;
    this.material.uniforms.hasSkyMap!.value = !!texture;
  }

  setAtmosphere(preset: Atmosphere): void {
    const harbour = preset === 'harbour' ? 1 : 0;
    const dawn = preset === 'canyon' ? 2 : preset === 'dawn' || harbour ? 1 : 0;
    const overcast = preset === 'overcast' ? 1 : 0;
    const day = preset === 'day' ? 1 : 0;
    if (
      this.material.uniforms.uDawn!.value === dawn
      && this.material.uniforms.uHarbour!.value === harbour
      && this.material.uniforms.uOvercast!.value === overcast
      && this.material.uniforms.uDay!.value === day
    ) return;
    this.material.uniforms.uDawn!.value = dawn;
    this.material.uniforms.uHarbour!.value = harbour;
    this.material.uniforms.uOvercast!.value = overcast;
    this.material.uniforms.uDay!.value = day;
  }

  update(time: number): void {
    this.material.uniforms.uSkyTime!.value = time;
  }
}
