/**
 * What makes the Rim a tip at the edge of a rendering works: burning slag tips on the skyline, a molten pour down the far pit
 * wall, clinker crust on every heap, ruts in the roads, the dead laid out in the yard, and wear on every surface. Nothing
 * here has a collider and nothing stands higher than a boot where anyone walks. It has its own random stream: the kit's
 * also shapes the heaps' colliders, so this must never draw from it.
 */
import * as THREE from 'three';
import { mulberry32 } from '../../../core/math';
import { createAsh } from '../../kit/ash';
import { FACE } from '../../kit/geo';
import { filmMesh, glow, glowMaterial, glowMesh } from '../../kit/glow';
import type { Kit } from '../../kit/kit';
import { createPlumes, plume } from '../../kit/plume';
import { blot, lump, type Rng, runs, WET, wrapped } from '../../kit/remains';
import { stencil } from '../../kit/stencil';
import { noise, type Shade, weather } from '../../kit/weather';
import type { MapSpec, Scenery } from '../spec';
import { DRAIN, PAD, TERRACES, WALL_H, WORKS } from './layout';
import { moundSkin, type P3, paint, quadTo, type Skin, TONE } from './parts';
import { BERM, GATES, HAUL_RAMP, HEAPS, LANE, LV, PIT, rampY, ROADS, SPITTER_PERCHES, SUMP_RIM_BOUNDS } from './plan';

const GREASE = [0.05, 0.055, 0.065] as const, RUST_RUN = [0.34, 0.2, 0.13] as const;
const TALLOW = [0.62, 0.58, 0.42] as const;

/**
 * A slag tip on the skyline: a long ridge `r` across its half and about `h` tall, tipped out in overlapping loads, so its crest
 * climbs in steps to the end where the belt drops. `hot` is how much of the last load still shows: 0 is a cold tip.
 */
function tip(k: Kit, rng: Rng, x: number, z: number, r: number, h: number, hot: number): void {
  const g = k.geo, N = 40, M = 9, seed = rng() * 90, yaw = rng() * 0.9 - 0.45, cy = Math.cos(yaw), sy = Math.sin(yaw), end = rng() < 0.5 ? 1 : -1;
  const at = (i: number, j: number): P3 => {
    const a = (i / N) * Math.PI * 2, f = j / M, c = Math.cos(a), s = Math.sin(a);
    const gully = (noise(c * 4 + seed, f * 1.2, s * 4) - 0.5) * 0.42 * Math.sin(Math.PI * Math.min(1, f * 1.15));
    const along = c * r * 1.5 * (1 - f * 0.5) * (1 + gully * 0.5), across = s * r * 0.75 * (1 - f * 0.94) * (1 + gully);
    // Four loads along the ridge, each its own height, the newest highest.
    const u = (along / (r * 1.5)) * end, crest = 0.56 + 0.44 * Math.max(0, Math.min(1, u + 0.55)) - 0.16 * Math.abs(Math.sin(u * 5.2 + seed)) + 0.12 * (noise(u * 7 + seed, 1, 4) - 0.5);
    return [x + along * cy - across * sy, h * Math.pow(f, 0.9) * crest, z + along * sy + across * cy];
  };
  // Nobody gets out past the built map, the fly-in included, so the far side of a tip is never drawn.
  const b = SUMP_RIM_BOUNDS, eyes = [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1]] as const;
  const seen = (p: P3, q: P3, o: P3): boolean => {
    const ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2], bx = o[0] - p[0], by = o[1] - p[1], bz = o[2] - p[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    if (nx * (p[0] - x) + ny * r * 0.4 + nz * (p[2] - z) < 0) { nx = -nx; ny = -ny; nz = -nz; }
    return eyes.some(([ex, ez]) => nx * (ex - p[0]) + ny * (90 - p[1]) + nz * (ez - p[2]) > 0);
  };
  g.use('dirt');
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) {
    const p = at(i, j), q = at(i + 1, j), t = at(i + 1, j + 1), o = at(i, j + 1);
    if (!seen(p, q, o)) continue;
    const v = (0.5 + 0.7 * noise(i * 0.8 + seed, j * 0.5, 2)) * (0.85 + 0.25 * noise(i * 2.3, j * 2.1, seed));
    g.tint(0.44 * v, 0.46 * v, 0.55 * v);
    quadTo(g, p, q, t, o, (p[0] + q[0]) / 2 - x, r * 0.4, (p[2] + q[2]) / 2 - z);
  }
  // The last load, down the face that looks at the lane: one crooked run that breaks up and cools, not a stripe.
  if (hot > 0) {
    const facing = z < 40 ? 0.25 : 0.75;
    let u = N * facing - end * (facing < 0.5 ? 1 : -1) * N * 0.11;
    const lift = (p: P3): P3 => { const lx = p[0] - x, lz = p[2] - z, l = Math.hypot(lx, lz) || 1; return [p[0] + (lx / l) * 0.5, p[1] + 0.4, p[2] + (lz / l) * 0.5]; };
    let w = 0.22;
    const stop = M - Math.round(2 + 4 * hot);
    for (let j = M; j > stop; j--) for (let n = 0; n < 2; n++) {
      const t = (M - j + n / 2) / (M - stop), u1 = u + (rng() - 0.5) * 0.5, w1 = (0.1 + rng() * 0.16) * (1 - t * 0.5);
      const mix = (v: number, f: number): P3 => { const p = at(v, j), q = at(v, j - 1); return lift([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f]); };
      const heat = (1 - t) * (0.55 + rng() * 0.45);
      if (rng() > 0.2 * t) quadTo(glow(k, 1.5 * heat + 0.12, 0.36 * heat * heat, 0.05 * heat * heat), mix(u - w, n / 2), mix(u + w, n / 2), mix(u1 + w1, (n + 1) / 2), mix(u1 - w1, (n + 1) / 2), at(u, 2)[0] - x, r * 0.4, at(u, 2)[2] - z);
      u = u1; w = w1;
    }
  }
  if (hot > 0) plume(k, x + end * cy * r * 0.4, h * 0.94, z + end * sy * r * 0.4, { smoke: 4 + 2 * hot, rise: 44, pale: 0.12, cover: 0.55 });
  // The belt that feeds it, on trestles, with a lamp at its head.
  const tx = x + end * cy * r * 0.5, tz = z + end * sy * r * 0.5, fx = x + end * cy * (r * 1.5 + 14), fz = z + end * sy * (r * 1.5 + 14);
  k.truss(fx, 2, fz, tx, h + 2.4, tz, 3.4, 1.8, 'steelDark', 0.15);
  for (const f of [0.3, 0.6]) {
    const px = fx + (tx - fx) * f, pz = fz + (tz - fz) * f, py = 2 + (h + 0.4) * f;
    for (const s of [-1, 1]) k.beam(px - sy * s * 1.8, 0, pz + cy * s * 1.8, px, py, pz, 0.2, 0.2, 'steelDark');
  }
  g.use('emissiveRed').box(tx, h + 4.4, tz, 0.3, 0.3, 0.3, FACE.all);
  g.tint(1);
}

/** Molten slag tapped over the far edge of the pit: out along a launder and down to the floor. What the pit looks at. */
function pour(k: Kit, rng: Rng): void {
  const g = k.geo, x = -51, z0 = PIT.z0 - 6, z1 = TERRACES.lowerZ + 2.2;
  k.along(x, 2.4, z0, x, 0.7, z1, len => {
    paint(g.use('steelDark'), TONE.conc, 0.9);
    g.box(len / 2, -0.25, 0, len / 2, 0.16, 1.15, FACE.all);
    for (const s of [-1, 1]) g.bevel(len / 2, 0.25, s * 1.1, len / 2, 0.55, 0.14, 0.05);
    for (let u = 1.2; u < len; u += 2.4) for (const s of [-1, 1]) g.box(u, 0.25, s * 1.28, 0.11, 0.6, 0.08, FACE.all);
    g.use('lava').tint(1).box(len / 2, 0.16, 0, len / 2, 0.02, 0.94, FACE.py);
  });
  for (const s of [-1, 1]) k.beam(x + s * 1.4, TERRACES.lowerY, TERRACES.lowerZ - 2.6, x + s * 1.1, 0.6, TERRACES.lowerZ + 1, 0.2, 0.24, 'steelDark');
  // The fall: ribbons at slightly different throws, so it has a ragged edge and some depth.
  const drop = 0.75 - PIT.floorY;
  for (let i = 0; i < 7; i++) {
    const u = -0.78 + i * 0.26, out = 1.3 + rng() * 0.9, w = 0.17 + rng() * 0.12, heat = 0.7 + rng() * 0.3;
    for (let n = 0; n < 9; n++) {
      const a = n / 9, b = (n + 1) / 9, wa = w * (1 - a * 0.45), wb = w * (1 - b * 0.45);
      const ya = 0.75 - drop * a * a, yb = 0.75 - drop * b * b, za = z1 + out * a * 1.8, zb = z1 + out * b * 1.8, sway = (t: number) => u * (1 - t * 0.35) + Math.sin(t * 9 + i) * 0.07 * t;
      const cool = heat * (1 - a * 0.4);
      glow(k, 3.4 * cool, 1.5 * cool * cool, 0.3 * cool * cool).quad(x + sway(b) - wb, yb, zb, x + sway(b) + wb, yb, zb, x + sway(a) + wa, ya, za, x + sway(a) - wa, ya, za);
    }
  }
  const fz = z1 + 3.4;
  blot(k, 'lava', [0.9, 0.8, 0.75], x, PIT.floorY + 0.05, fz, 4.2, rng, 1.25);
  paint(g.use('dirt'), TONE.soot, 1.4);
  for (let i = 0; i < 26; i++) { const a = rng() * 6.28, d = 4 + rng() * 2.6; lump(k, x + Math.cos(a) * d * 1.2, PIT.floorY + 0.2, fz + Math.sin(a) * d, 0.5 + rng() * 0.7, rng); }
  g.tint(1);
  plume(k, x, PIT.floorY + 1, fz, { smoke: 2.6, rise: 30, pale: 0.5, cover: 0.4 });
  k.light(x, -4, z1 + 3.5, 'orange', 90, 20);
  k.light(x, -15, z1 + 4.5, 'orange', 95, 22);
}

/**
 * Where a bank still burns inside: its crust has split into plates, and the fire shows down the cracks between them. The cracks
 * are the joints of a bent honeycomb laid on the skin in metres, whatever the size of the bank, so every one runs into the
 * next; they are widest and hottest at the seam's heart, low down, and close up toward its rim.
 */
function seam(k: Kit, rng: Rng, skin: Skin, a: number, f: number): void {
  const far = (p: ReturnType<Skin>, q: ReturnType<Skin>) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
  const o = skin(a, f), perA = far(o, skin(a + 0.02, f)) / 0.02, perF = far(o, skin(a, f + 0.02)) / 0.02;
  const wide = 1.25 + rng() * 0.6, tall = 1.9 + rng() * 0.8, S = 0.33, lean = (rng() - 0.5) * 0.7;
  const nodes = new Map<string, readonly [u: number, v: number]>();
  const node = (i: number, j: number) => {
    const key = `${i},${j}`;
    let n = nodes.get(key);
    // Brick courses with every other joint pulled up or down are a honeycomb.
    if (!n) nodes.set(key, n = [i * S * 0.87 + (rng() - 0.5) * S * 0.6 + j * S * lean * 0.6, j * S * 1.5 + ((i + j) & 1 ? 0.25 : -0.25) * S + (rng() - 0.5) * S * 0.55]);
    return n;
  };
  const heat = ([u, v]: readonly [number, number]) => 1 - Math.hypot((u - v * lean * 0.4) / wide, v / (v < 0 ? 0.6 : tall));
  const at = (u: number, v: number, lift: number): P3 => { const [x, y, z, c, s] = skin(a + u / perA, Math.max(0.01, Math.min(0.94, f + v / perF))); return [x + c * lift, y + 0.02, z + s * lift]; };
  const crack = (p: readonly [number, number], q: readonly [number, number]) => {
    const h = (heat(p) + heat(q)) / 2;
    if (h < 0.03 || rng() > 0.72 + h) return;
    // The fine ends run straight; the hot heart is jagged.
    const mid = h < 0.25 ? q : [(p[0] + q[0]) / 2 + (rng() - 0.5) * 0.13, (p[1] + q[1]) / 2 + (rng() - 0.5) * 0.13] as const;
    const width = (n: readonly [number, number]) => 0.005 + 0.024 * Math.max(0, heat(n)) ** 1.6 * (0.6 + 0.4 * Math.sin(n[0] * 23 + n[1] * 17));
    const [, , , c, s] = skin(a + mid[0] / perA, Math.max(0.01, f + mid[1] / perF));
    for (const [m, n] of h < 0.25 ? [[p, q]] as const : [[p, mid], [mid, q]] as const) {
      const l = Math.hypot(n[0] - m[0], n[1] - m[1]) || 1, nu = -(n[1] - m[1]) / l, nv = (n[0] - m[0]) / l, w0 = width(m), w1 = width(n), hot = Math.min(1, h * 1.25) * (0.75 + rng() * 0.35);
      const strip = (grow: number, lift: number) => [at(m[0] - nu * w0 * grow, m[1] - nv * w0 * grow, lift), at(n[0] - nu * w1 * grow, n[1] - nv * w1 * grow, lift), at(n[0] + nu * w1 * grow, n[1] + nv * w1 * grow, lift), at(m[0] + nu * w0 * grow, m[1] + nv * w0 * grow, lift)] as const;
      quadTo(glow(k, 0.62 * hot, 0.07 * hot * hot, 0.008 * hot), ...strip(1.7, 0.09), c, 0.3, s);
      if (h > 0.4) quadTo(glow(k, 1.9 * hot, 0.52 * hot * hot, 0.06 * hot), ...strip(0.7, 0.1), c, 0.3, s);
    }
  };
  for (let j = -1; j <= Math.ceil(tall / (S * 1.5)); j++) for (let i = -7; i <= 7; i++) {
    crack(node(i, j), node(i + 1, j));
    if ((i + j) & 1) crack(node(i, j), node(i, j + 1));
  }
}

/**
 * Clinker crust on a heap: broken lumps bedded in its faces, a toe of fallen ones, and seams where it still burns inside.
 * Lumps stand 0.35 m proud at most, so a round that meets the heap's collider still meets the heap.
 */
function crust(k: Kit, rng: Rng, heap: (typeof HEAPS)[number]): void {
  // The walkable heap gives its south edge up to the dozer track (spoil.ts).
  const g = k.geo, walk = heap.y1 === LV.heap, h = walk ? { ...heap, z1: 47.5 } : heap;
  const cx = (h.x0 + h.x1) / 2, cz = (h.z0 + h.z1) / 2, hx = (h.x1 - h.x0) / 2, hz = (h.z1 - h.z0) / 2;
  const skin = moundSkin(k, heap.x0, heap.z0);
  const onTrack = (z: number) => walk && z > 45.4;
  const n = Math.round((hx + hz) * 7.5);
  for (let i = 0; i < n; i++) {
    const a = rng() * Math.PI * 2, f = Math.pow(rng(), 0.8) * 0.97, [x, y, z, c, s] = skin(a, f);
    if (onTrack(z)) continue;
    const size = (0.22 + rng() * rng() * 0.5) * (1.15 - f * 0.4), v = 0.55 + rng() * 0.75;
    if (rng() < 0.16) g.use('rust').tint(0.7 * v, 0.6 * v, 0.55 * v); else paint(g.use('dirt'), TONE.slag, v);
    lump(k, x - c * size * 0.62, y, z - s * size * 0.62, size, rng, [c, 0, s, size * 0.62 - 0.14]);
  }
  for (let i = 0; i < n * 0.55; i++) {
    const [x, , z, c, s] = skin(rng() * Math.PI * 2, 0), out = rng() * rng() * 1.5, size = 0.08 + rng() * 0.17;
    if (onTrack(z)) continue;
    paint(g.use('dirt'), TONE.clinker, 0.7 + rng() * 0.6);
    lump(k, x + c * out, h.y0 + size * 0.25, z + s * out, size, rng, [0, 1, 0, -size * 0.25]);
  }
  // The crest: a broken comb of slab on the heaps nobody stands on. Its foot is on the collider's flat top.
  if (!walk && !SPITTER_PERCHES.some(p => p.at[0] > h.x0 && p.at[0] < h.x1 && p.at[2] > h.z0 && p.at[2] < h.z1)) {
    for (let i = 0; i < 16; i++) {
      const u = (rng() - 0.5) * 1.5 * (hx - 1.6), w = (rng() - 0.5) * 1.3 * (hz - 1.6), size = 0.35 + rng() * 0.6;
      paint(g.use('dirt'), TONE.slag, 0.6 + rng() * 0.6);
      lump(k, cx + u, h.y1 + size * 0.2, cz + w, size, rng, [0, 1, 0, -size * 0.2]);
    }
  }
  for (let i = 0; i < 4; i++) {
    const a0 = rng() * Math.PI * 2, f0 = 0.1 + rng() * 0.25;
    if (onTrack(skin(a0, f0)[2])) continue;
    seam(k, rng, skin, a0, f0);
    const [lx, ly, lz, c, s] = skin(a0, 0.3);
    if (i < 2) k.light(lx + c * 0.9, ly, lz + s * 0.9, 0xff6a22, 7, 4.5);
  }
  g.tint(1);
}

/** Ruts: two trenches of wet mud pressed into a tank road, with the mud they pushed up standing either side, ankle high. */
function ruts(k: Kit, rng: Rng, pts: readonly (readonly [number, number])[]): void {
  const g = k.geo;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i]!, [bx, bz] = pts[i + 1]!;
    k.along(ax, 0, az, bx, 0, bz, len => {
      for (const s of [-1, 1]) {
        // The bed of the rut, churned dark.
        for (let u = 0; u < len; u += 1.6) blot(k, 'wet', WET.soot, u + 0.8, 0.02 + rng() * 0.004, s * 1.62, 0.5, rng, 2.3);
        for (const e of [-1, 1]) {
          const c = s * 1.62 + e * 0.6;
          let h0 = 0.03, o0 = 0;
          for (let u = 0; u < len; u += 0.9) {
            const u1 = Math.min(len, u + 0.9), h1 = rng() < 0.3 ? 0.006 : 0.02 + rng() * 0.045, o1 = (rng() - 0.5) * 0.3;
            paint(g.use('dirt'), TONE.slag, 0.75 + rng() * 0.4);
            g.quad(u, 0.005, c + o0 + 0.34, u1, 0.005, c + o1 + 0.34, u1, h1, c + o1, u, h0, c + o0);
            g.quad(u, h0, c + o0, u1, h1, c + o1, u1, 0.005, c + o1 - 0.34, u, 0.005, c + o0 - 0.34);
            h0 = h1; o0 = o1;
          }
        }
      }
    });
  }
  g.tint(1);
}

/** The 14th's losses so far, in a row along the west wall of the yard under a work lamp, tagged and waiting for a form. */
function theDead(k: Kit, rng: Rng): void {
  const g = k.geo;
  for (let i = 0; i < 9; i++) {
    if (i === 6) continue;
    k.push(LANE.x0 + 0.9 + rng() * 0.2, 0.17, 74 + i * 0.95, (rng() - 0.5) * 0.12, -Math.PI / 2);
    wrapped(k, 1.8 + rng() * 0.15, rng, [0.36, 0.4, 0.36], rng() < 0.6);
    k.pop();
  }
  // The gap in the row, and which way it went.
  for (let i = 0; i < 6; i++) blot(k, 'wet', WET.blood, LANE.x0 + 1.6 + i * 0.75, 0.02 + i * 0.001, 79.7 - i * 0.28, 0.2 + rng() * 0.22, rng, 2, 0.35);
  k.push(LANE.x0 + 0.06, 3.4, 78, Math.PI / 2);
  g.use('steelDark').tint(0.8).bevel(0, 0, 0.12, 0.5, 0.12, 0.12, 0.03);
  g.use('emissiveWhite').tint(0.5).box(0, -0.12, 0.13, 0.42, 0.006, 0.08, FACE.ny);
  k.light(0, -0.8, 1.6, 0xd4e8ff, 18, 8);
  k.pop();
  g.tint(1);
}

/**
 * The line that brings the dead in: a rail down the wall side of the ramp, over head height and clear of the way down, with
 * bodies on its hooks as far as the gate. It breaks at the landing, where the adit's doors and the main lifts over them are.
 */
function haulLine(k: Kit, rng: Rng): void {
  const g = k.geo, z = HAUL_RAMP.z1 - 1.75, up = 5.3;
  for (const [xa, xb] of [[12.6, HAUL_RAMP.landingX0 + 3.6], [HAUL_RAMP.landingX1 - 3.8, HAUL_RAMP.footX + 1]] as const) {
    k.ibeam(xa, rampY(xa) + up, z, xb, rampY(xb) + up, z, 0.2, 0.14, 'steelDark');
    for (let x = xa - 1; x > xb; x -= 6) k.beam(x, rampY(x) + up, z, x, rampY(x) + up + 0.75, HAUL_RAMP.z1 - 0.2, 0.05, 0.05, 'steelDark');
    for (let x = xa - 1.2 - rng(); x > xb + 0.6; x -= 1.7 + rng() * 1.5) {
      const top = rampY(x) + up - 0.12, drop = 0.36 + rng() * 0.2;
      g.use('steelDark').tint(0.9).bevel(x, top - 0.05, z, 0.1, 0.07, 0.05, 0.02);
      g.use('steel').tint(0.8).cyl(x, top - drop, z, x, top - 0.1, z, 0.014, 0.014, 5, false, false);
      if (rng() < 0.2) continue;
      // Hung by the ankles.
      k.push(x, top - drop + 0.12, z, rng() * 6.3, (rng() - 0.5) * 0.09, Math.PI + (rng() - 0.5) * 0.09);
      wrapped(k, 1.72 + rng() * 0.22, rng, rng() < 0.35 ? [0.32, 0.34, 0.36] : [0.48, 0.45, 0.4], rng() < 0.8, true);
      k.pop();
      if (rng() >= 0.6) continue;
      k.push(x, rampY(x) + 0.055, z, 0, Math.atan(rampY(x + 0.5) - rampY(x - 0.5)));
      blot(k, 'wet', WET.blood, 0, 0, 0, 0.22 + rng() * 0.3, rng, 1.1);
      k.pop();
    }
  }
  // What has run off them down the gate's own face, and the pit breathing up over the apron's edge.
  const gt = GATES.blastGate, [gx, gy, gz] = gt.at, top = gy + gt.height;
  k.push(gx + 1.52, 0, gz, Math.PI / 2);
  runs(k, WET.blood, -gt.width / 2 - 1.2, gt.width / 2 + 1.2, gy + 3.2, top + 0.25, 0.02, 26, rng);
  runs(k, GREASE, -gt.width / 2 - 1.4, gt.width / 2 + 1.4, top + 0.3, top + 2, 0.02, 22, rng);
  k.pop();
  for (let i = 0; i < 9; i++) blot(k, 'wet', WET.blood, gx + 3 + i * 1.5, gy + 0.018 + i * 0.0006, gz + 1.6 + (rng() - 0.5) * 1.6, 0.35 + rng() * 0.6, rng, 2.2, (rng() - 0.5) * 0.4);
  for (const [x, dz] of [[gx + 6, -13.5], [gx + 14, -15], [-38, -17]] as const) plume(k, x, gy - 3, HAUL_RAMP.z0 + dz + 9, { smoke: 1.5, rise: 13, pale: 0.75, cover: 0.24 });
  g.tint(1);
}

/** Road flares someone dropped from the Pad to the wreck: the way off it, and a warm pool at each. */
function flares(k: Kit, rng: Rng): void {
  const g = k.geo;
  for (const [x, z] of [[-7.4, 101.6], [-10.2, 95.2], [-11.4, 89.4], [-10.6, 78.4], [-6.4, 71.2]] as const) {
    const y = z > PAD.z0 && z < PAD.z1 && x > PAD.x0 && x < PAD.x1 ? LV.pad : 0, a = rng() * 6.3, c = Math.cos(a) * 0.13, s = Math.sin(a) * 0.13;
    g.use('paintRed').tint(0.7).cyl(x - c, y + 0.02, z - s, x + c, y + 0.03, z + s, 0.018, 0.018, 6, true, true);
    plume(k, x + c * 1.2, y + 0.03, z + s * 1.2, { fire: 0.22, smoke: 0.12, rise: 2.4, pale: 0.6, cover: 0.3 });
    k.light(x + c, y + 0.35, z + s, 0xff4a22, 9, 5);
  }
  g.tint(1);
}

/** The Lip: a narrow-gauge track from the haul door to the edge, what has been dragged along it, and its drains. */
function lipApron(k: Kit, rng: Rng): void {
  const g = k.geo, x0 = WORKS.x1 + 0.6, z = 9, x1 = 5.5;
  g.use('rubber').tint(0.13).box((x0 + x1) / 2, 0.013, z, (x1 - x0) / 2, 0.001, 1.25, FACE.py);
  g.use('plywood').tint(0.3, 0.28, 0.27);
  for (let x = x0 + 0.4; x < x1; x += 0.85) g.box(x, 0.02, z, 0.13, 0.008, 1.1, FACE.py | FACE.px | FACE.nx);
  g.use('steel').tint(0.95, 1, 1);
  for (const s of [-1, 1]) g.box((x0 + x1) / 2, 0.045, z + s * 0.72, (x1 - x0) / 2, 0.022, 0.035, FACE.py | FACE.pz | FACE.nz);
  for (let i = 0; i < 13; i++) blot(k, i % 3 === 0 ? 'wet' : 'plaster', i % 3 === 0 ? WET.blood : TALLOW, x0 + 1 + i * 1.7 + rng(), 0.021 + i * 0.0006, z + (rng() - 0.5) * 3.4, 0.4 + rng() * 0.8, rng, 1.9, (rng() - 0.5) * 0.5);
  for (const dx of [-22, -9, 3]) {
    g.use('steelDark').tint(0.5).box(dx, 0.016, 14.6, 0.75, 0.001, 0.42, FACE.py);
    g.use('grate').tint(0.55).box(dx, 0.019, 14.6, 0.66, 0.001, 0.33, FACE.py);
    blot(k, 'wet', WET.grease, dx + 0.4, 0.0145, 14.2, 1.7, rng, 1.6);
  }
  // Haul cable, thrown down in loose bights by the fence.
  g.use('rubber').tint(0.3);
  for (const [cx, cz] of [[-24, -0.6], [-9.5, -0.9]] as const) {
    const p: number[] = [];
    for (let i = 0; i < 64; i++) { const a = i * 0.42, r = 0.85 + 0.35 * Math.sin(i * 0.37) + rng() * 0.05; p.push(cx + Math.cos(a) * r * 1.5 + i * 0.02, 0.05 + (i % 15) * 0.006, cz + Math.sin(a) * r * 0.62); }
    g.tube(p, 0.045, 5);
  }
  g.tint(1);
}

/**
 * What stands over the Lip. The winding house takes its deliveries here: two rails out of its face with bodies on the hooks,
 * all of it over 4 m up, and the works' promise across the wall. Behind the player the berm is raw slag, still burning inside.
 */
function lipWalls(k: Kit, rng: Rng): void {
  const g = k.geo, wx = WORKS.x1;
  // On a board of its own: the wall's pillars stand proud of its face and would cut the letters.
  k.push(wx + 0.3, 9.75, 9, Math.PI / 2);
  g.use('steelDark').tint(0.55).bevel(0, 0, 0.05, 8.6, 1.35, 0.09, 0.04);
  stencil(k, 'NOTHING IS WASTED', 0, 0, 0.15, 2.3, [0.5, 0.53, 0.58]);
  k.pop();
  for (const [z, reach] of [[1.6, 12], [16.6, 9]] as const) {
    const y = 6.7, end = wx + reach;
    // The hatch it comes out of, the rail, and the stays that carry it.
    g.use('steelDark').tint(0.9).bevel(wx + 0.12, y - 0.7, z, 0.14, 1.5, 1.15, 0.05);
    g.use('rubber').tint(0.05).box(wx + 0.27, y - 0.8, z, 0.005, 1.25, 0.9, FACE.px);
    k.ibeam(wx, y, z, end, y, z, 0.26, 0.18, 'steelDark');
    for (const f of [0.5, 0.96]) k.beam(wx + reach * f, y + 0.1, z, wx + 0.1, y + 1 + 4.4 * f, z, 0.03, 0.03, 'steelDark');
    g.use('emissiveWhite').tint(0.6).box(wx + reach * 0.55, y - 0.2, z + 0.4, 0.55, 0.006, 0.05, FACE.ny);
    g.use('steelDark').tint(0.8).bevel(wx + reach * 0.55, y - 0.14, z + 0.4, 0.62, 0.05, 0.1, 0.02);
    k.light(wx + reach * 0.55, y - 0.9, z + 0.9, 0xd4e8ff, 26, 10);
    for (let x = wx + 1.5; x < end - 0.4; x += 1.25 + rng() * 0.6) {
      const drop = 0.4 + rng() * 0.12;
      g.use('steel').tint(0.8).cyl(x, y - drop - 0.1, z, x, y - 0.1, z, 0.016, 0.016, 5, false, false);
      if (rng() < 0.14) continue;
      k.push(x, y - drop, z, rng() * 6.3, (rng() - 0.5) * 0.09, Math.PI + (rng() - 0.5) * 0.09);
      wrapped(k, 1.74 + rng() * 0.2, rng, rng() < 0.35 ? [0.32, 0.34, 0.36] : [0.48, 0.45, 0.4], rng() < 0.8, true);
      k.pop();
      if (rng() < 0.75) blot(k, 'wet', WET.blood, x, 0.024, z, 0.25 + rng() * 0.45, rng, 1.2);
    }
  }
  k.push(wx, 0, 9, Math.PI / 2);
  for (const u of [7.4, -7.6]) runs(k, WET.blood, u - 1.2, u + 1.2, 1.6, 4.5, 0.09, 16, rng);
  k.pop();
  for (const b of BERM) {
    const x0 = Math.max(b.x0, wx) + 0.6, len = b.x1 - 1 - x0;
    // `mound`'s profile again, on its north face (its shoulder is 0.7 there).
    const skin: Skin = (a, f) => [Math.min(b.x1 - 1, Math.max(x0, x0 + a * 5)), b.y1 * f, b.z0 + 0.7 * (f < 0.5 ? f * 0.88 : 0.44 + (f - 0.5) * 1.12), 0, -1];
    for (let i = 0; i < len * 7; i++) {
      const f = Math.pow(rng(), 0.8), [x, y, z] = skin((rng() * len) / 5, f), size = (0.2 + rng() * rng() * 0.5) * (1.15 - f * 0.4), v = 0.6 + rng() * 0.8;
      if (rng() < 0.12) g.use('rust').tint(0.7 * v, 0.6 * v, 0.55 * v); else paint(g.use('dirt'), TONE.slag, v);
      lump(k, x, y, z + size * 0.6, size, rng, [0, 0, -1, size * 0.6 - 0.14]);
    }
    for (let i = 0; i < len * 3; i++) {
      const size = 0.07 + rng() * 0.16;
      paint(g.use('dirt'), TONE.clinker, 0.7 + rng() * 0.6);
      lump(k, x0 + rng() * len, size * 0.25, b.z0 - rng() * rng() * 1.1, size, rng, [0, 1, 0, -size * 0.25]);
    }
    for (let u = 3 + rng() * 2; u < len; u += 5 + rng() * 5) {
      seam(k, rng, skin, u / 5, 0.12 + rng() * 0.15);
      const [x, y, z] = skin(u / 5, 0.3);
      k.light(x, y, z - 0.9, 0xff6a22, 9, 5);
    }
  }
  // The pit breathes: steam off the slurry, behind the fence and up past the floods.
  for (const [x, z, s] of [[-22, -40, 4.6], [6, -46, 4], [-62, -34, 3.6]] as const) plume(k, x, PIT.floorY + 6, z, { smoke: s, rise: 52, pale: 0.7, cover: 0.26 });
  g.tint(1);
}

/**
 * Dirt: oil and soot worked into the yard, ash drifted along the walls, what the last lift burned into the Pad, and the way
 * the wounded were dragged off it. It is what stops a concrete floor 78 m wide from being one grey.
 */
function grime(k: Kit, rng: Rng): void {
  const lay = (rgb: readonly [number, number, number], x: number, y: number, z: number, r: number, stretch = 1.5, yaw = rng() * 3) => {
    // The drain is a hole: nothing lies on it.
    const m = r * stretch * 1.6;
    if (x > DRAIN.x0 - m && x < DRAIN.x1 + m && z > DRAIN.z0 - m && z < DRAIN.z1 + m) return;
    blot(k, 'wet', rgb, x, y + 0.016 + rng() * 0.006, z, r, rng, stretch, yaw);
  };
  for (let i = 0; i < 46; i++) lay(i % 3 ? WET.grease : WET.soot, LANE.x0 + 4 + rng() * (LANE.x1 - LANE.x0 - 8), 0, 69 + rng() * 32, 0.5 + rng() * rng() * 2.6);
  for (let i = 0; i < 34; i++) lay(i % 4 ? WET.grease : WET.soot, -56 + rng() * 74, 0, 23 + rng() * 28, 0.5 + rng() * rng() * 2.2);
  for (let i = 0; i < 26; i++) lay(i % 3 ? WET.grease : WET.soot, -30 + rng() * 48, 0, 1 + rng() * 17, 0.5 + rng() * rng() * 2.2);
  for (let i = 0; i < 40; i++) lay(WET.ash, LANE.x0 + 0.7 + rng() * 1.2, 0, 24 + rng() * 92, 0.5 + rng() * 0.8, 3, Math.PI / 2);
  // The Pad: a burnt ring under the skids, blast streaks out of it, oil, and blood going south to north to the row by the wall.
  const px = (PAD.x0 + PAD.x1) / 2, pz = (PAD.z0 + PAD.z1) / 2, y = LV.pad;
  for (let i = 0; i < 26; i++) { const a = (i / 26) * Math.PI * 2 + rng() * 0.2, d = 4.4 + rng() * 2.4; lay(WET.soot, px + Math.cos(a) * d, y, pz + Math.sin(a) * d, 0.7 + rng() * 0.7, 2.6, -a); }
  for (let i = 0; i < 16; i++) lay(WET.grease, PAD.x0 + 1.5 + rng() * (PAD.x1 - PAD.x0 - 3), y, PAD.z0 + 1.5 + rng() * (PAD.z1 - PAD.z0 - 3), 0.4 + rng() * 1.2);
  for (let i = 0; i < 24; i++) {
    const t = i / 23, x = -15 - 7 * t, z = PAD.z1 - 6 + (PAD.z0 - PAD.z1 + 7.8) * t;
    lay(WET.blood, x + Math.sin(i * 0.8) * 0.3, y, z, 0.16 + rng() * 0.26, 2.4, 1.3);
  }
  for (const [x, z, r] of [[-17, 106, 0.9], [-9.4, 103.5, 0.6], [-15.6, 91, 1], [-14.4, 89.2, 0.7], [-24, 78, 0.9], [4, 88, 0.6]] as const) lay(WET.blood, x, z > PAD.z0 && z < PAD.z1 ? y : 0, z, r, 1.4);
}

/** Runs down every big wall, and three long pale falls of old tallow down the pit's far side. */
function stains(k: Kit, rng: Rng): void {
  const wallRuns = (x: number, z: number, yaw: number, w: number, y0: number, y1: number, n: number, rgb: readonly [number, number, number], wide = 1) => {
    k.push(x, 0, z, yaw, 0, 0);
    if (wide !== 1) {
      const g = k.geo.use('plaster');
      for (let i = 0; i < n; i++) {
        const u = (rng() - 0.5) * w, hw = wide * (0.4 + rng() * 0.7), e = y0 + (y1 - y0) * rng() * 0.5, s = 0.5 + rng() * 0.5;
        g.tint(rgb[0] * s, rgb[1] * s, rgb[2] * s).quad(u - hw * 0.5, e, 0.06, u + hw * 0.4, e, 0.06, u + hw, y1, 0.06, u - hw, y1, 0.06);
      }
    } else runs(k, rgb, -w / 2, w / 2, y0, y1, 0.07, n, rng);
    k.pop();
  };
  wallRuns(LANE.x0, 74, Math.PI / 2, 100, 0.6, WALL_H - 0.5, 90, RUST_RUN);
  wallRuns(-20, LANE.z1, Math.PI, 70, 0.6, WALL_H - 0.5, 60, GREASE);
  wallRuns(WORKS.x1, 12, Math.PI / 2, 14, 1, WORKS.roofY - 0.6, 24, RUST_RUN);
  for (const [x, n] of [[-30, 5], [4, 7], [26, 5]] as const) wallRuns(x, PIT.z0 + 0.35, 0, 6, TERRACES.lowerY, -0.4, n, TALLOW, 0.8);
  wallRuns(-14, HAUL_RAMP.z1 - 0.4, Math.PI, 60, -9, -0.4, 60, GREASE);
}

const ground: Shade = (x, y, z, up, out) => {
  const big = noise(x * 0.085, 3, z * 0.085), mid = noise(x * 0.31, 7, z * 0.31), fine = noise(x * 0.9, 11, z * 0.9);
  let v = 0.66 + 0.5 * big + 0.34 * mid * mid + 0.16 * fine;
  // Heaps and cut faces are banded by load.
  if (up < 0.85) v *= 0.78 + 0.4 * noise(x * 0.12, y * 1.5, z * 0.12);
  const rust = Math.min(1, Math.max(0, noise(x * 0.17 + 30, y * 0.2, z * 0.17) - 0.58) * 5);
  out[0] = v * (1 + 0.16 * rust); out[1] = v * (1 - 0.1 * rust); out[2] = v * (1 - 0.32 * rust);
};
const masonry: Shade = (x, y, z, up, out) => {
  let v = 0.74 + 0.42 * noise(x * 0.16, y * 0.16, z * 0.16);
  if (up > 0.5) v *= 0.76 + 0.4 * noise(x * 0.55, 5, z * 0.55);
  else v *= 0.66 + 0.5 * noise(x * 0.95, y * 0.09, z * 0.95);
  out[0] = v; out[1] = v * 0.99; out[2] = v * 0.98;
};
const metal: Shade = (x, y, z, _up, out) => {
  const v = 0.74 + 0.4 * noise(x * 0.8, y * 0.16, z * 0.8), rust = Math.min(1, Math.max(0, noise(x * 0.35 + 9, y * 0.3, z * 0.35) - 0.57) * 4);
  out[0] = v * (1 + 0.14 * rust); out[1] = v * (1 - 0.26 * rust); out[2] = v * (1 - 0.48 * rust);
};

export function authorRimScenery(k: Kit): void {
  const rng = mulberry32(0x51a6);
  // Ringed round the works, clear of the fly-in's circuit and of everything the lane needs to see.
  for (const [x, z, r, h, hot] of [
    [-104, -160, 50, 42, 0], [-10, -176, 58, 33, 0.5], [70, -152, 48, 46, 1], [140, -120, 44, 34, 0],
    [-176, 4, 46, 38, 0.8], [-172, 96, 48, 30, 0], [172, 34, 48, 40, 0.7], [168, 126, 44, 28, 0],
  ] as const) tip(k, rng, x, z, r, h, hot);
  // The plain they stand on, round the built map: from the fly-in there is ground under all of it.
  const o = SUMP_RIM_BOUNDS, far = 330, dirt = k.geo.use('dirt').tint(0.2, 0.21, 0.25);
  for (const [x0, z0, x1, z1] of [[-far, -far, far, o.z0], [-far, o.z1, far, far], [-far, o.z0, o.x0, o.z1], [o.x1, o.z0, far, o.z1]] as const) dirt.slab((x0 + x1) / 2, -0.8, (z0 + z1) / 2, (x1 - x0) / 2, 0.3, (z1 - z0) / 2, 45, FACE.py);
  dirt.tint(1);
  pour(k, rng);
  for (const h of HEAPS) crust(k, rng, h);
  ruts(k, rng, ROADS.tally1.stops.slice(1).map(s => [s.at[0], s.at[2]] as const));
  // The west road's ruts stop short of the drain on both sides.
  ruts(k, rng, [[-36, 54], [-36, DRAIN.z1 + 1.8]]);
  ruts(k, rng, [[-35.6, DRAIN.z0 - 1.8], [-35, 27]]);
  theDead(k, rng);
  grime(k, rng);
  lipApron(k, rng);
  lipWalls(k, rng);
  haulLine(k, rng);
  flares(k, rng);
  stains(k, rng);
  // Cold work light where the fights are: between the heaps, and over the wire.
  for (const [x, y, z, i, r] of [[-30, 6, 50, 34, 13], [-6, 6, 52, 34, 13], [12, 6, 41, 34, 14], [-48, 6, 38, 30, 13], [-2, 5.5, 33, 30, 12], [-38, 6, 27, 30, 13]] as const) k.light(x, y, z, 0xc4dcf4, i, r);
  weather(k, { dirt: ground, asphalt: ground, concrete: masonry, concreteDark: masonry, panel: metal, steel: metal, steelDark: metal, rust: metal });
}

export function rimScenery(k: Kit, spec: MapSpec): void {
  spec.scenery = (ctx): Scenery => {
    const root = new THREE.Group(), ash = createAsh(420, 170), lit = glowMesh(k, glowMaterial(ctx.render.materials)), wet = filmMesh(k, ctx.render.materials), smoke = createPlumes(k);
    root.name = 'rim-scenery';
    root.add(ash.points, lit, wet, smoke.mesh);
    return { root, update: time => { ash.update(time); smoke.update(time); }, reset: () => {}, dispose: () => { ash.dispose(); smoke.dispose(); for (const m of [lit, wet]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } root.removeFromParent(); } };
  };
}
