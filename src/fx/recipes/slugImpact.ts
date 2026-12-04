/**
 * The Mattock's slug stopped by the world: a micro artillery hit (owner, 2026-12-04: "a micro artillery hit that kicks up a lot
 * of dirt and stuff"). Built from the 105's `fountain` (explosions.ts) brought down to one 23 mm slug, so it reads clearly bigger
 * than any bullet or buckshot impact (impacts.ts, the .50 class at `impactScale` 2.2 included) and clearly smaller than a frag.
 * No fire, no warm glow: this is a round hitting hard, not a blast.
 *
 *   slugImpact(core, point, normal, surface, scale = 1): void
 *
 * - `core`: the FxCore (in game code call `ctx.fx.slugImpact(point, normal, surface)`, fx/index.ts).
 * - `point`: where the slug stopped, on the face. `normal`: that face's normal (unit length).
 * - `surface`: the face's `SurfaceKind`. Dirt throws brown earth that falls back; concrete (and anything stony) grey grit and
 *   a paler dust that hangs; metal and armour a cold spark spray and a thin soot wisp, little dust; glass a frost of shards.
 *   `flesh` goes to the blood hit; `energy` and `lava` to the ordinary impact at the slug's size.
 * - `scale`: 1 for the slug; 0.5 to 1.5 is sensible (clamped 0.5 to 2).
 *
 * What it throws: a dense pop at the hole, a jet of dust and earth straight out of the face, a spray of grit up and out, a few
 * real chunks on high arcs that land and bounce, a faint ring of dust rolling out along the face, a haze left hanging, and a
 * big bullet hole (on concrete a crack round it). Every particle goes into the fixed GPU rings (`core.smoke`, `core.chips`,
 * `core.sparks`); nothing is allocated per call. Caps: `SLUG_CAPS` for one hit; past `SLUG_PER_FRAME` in one frame each
 * further one is the ordinary heavy impact, and a spot struck again within `SLUG_CROWD_WINDOW` drops its ring and haze.
 *
 * Co-op: a guest watching the slug re-runs the shooter's ray (`Combat.fireRay`, watch.ts `mattockSlug: look 'round'`), so if
 * the slug's wall stop calls `fx.slugImpact` in that ray, every screen draws it with nothing sent.
 */
import * as THREE from 'three';
import { clamp, rand } from '../../core/math';
import type { SurfaceKind } from '../../core/contracts';
import type { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import type { ChipShape } from '../layers/chips';
import { hot, type Rgb } from '../layers/shared';
import { CHIP } from '../palette';
import { bloodHit } from './blood';
import { impact } from './impacts';
import { sparkCone, tangents } from './bursts';

interface SlugLook {
  /** Dust tones, darkest first. */
  tones: readonly [Rgb, Rgb, Rgb];
  /** Jet knots and how hard they leave the face (m/s). */
  jet: number;
  speed: number;
  /** Final jet knot size, metres, before its own 0.6 to 1.35 spread. */
  size: number;
  /** Upward pull on the dust: earth falls back, stone dust hangs and drifts. */
  lift: number;
  alpha: number;
  /** Puffs in the ring along the face, 0 for none, and its alpha. */
  ring: number;
  ringAlpha: number;
  /** Haze veils left hanging. */
  haze: number;
  life: number;
  /** Grit: tiny fast specks. */
  grit: number;
  gritColor: Rgb;
  /** Chunks: real pieces on high arcs. */
  chunks: number;
  chunk: Rgb;
  shape: ChipShape;
  chunkSize: number;
  sparks: number;
  spark: Rgb;
  /** Bullet-hole decal and its quad edge, metres; a crack round it on stone. */
  decal: 'bullet' | 'bulletMetal' | 'bulletGlass' | null;
  decalSize: number;
  crack: boolean;
}

const STONE = [hot(0x707780, 0.95), hot(0x959ca4, 0.95), hot(0xb8bdc3, 0.95)] as const;
const EARTH = [hot(0x5a4e42, 0.95), hot(0x85765f, 0.95), hot(0x9e917e, 0.95)] as const;
const SOOT = [hot(0x666c75, 0.9), hot(0x80868e, 0.9), hot(0x9a9fa6, 0.9)] as const;
const FROST = [hot(0xa9bcc8, 0.9), hot(0xc6d6e0, 0.9), hot(0xdce8ef, 0.9)] as const;
/** Cold spark: white-blue, short. The slug is not a blast and nothing it does glows warm. */
const COLD_SPARK = hot(0xdcecff, 3.2);
const COLD_SPARK_DIM = hot(0xa8c8ff, 1.8);

const STONE_LOOK: SlugLook = {
  tones: STONE, jet: 12, speed: 17, size: 0.95, lift: 0.1, alpha: 0.42, ring: 16, ringAlpha: 0.24, haze: 2, life: 1.5,
  grit: 40, gritColor: hot(0x8a929b, 0.8), chunks: 10, chunk: CHIP.grey, shape: 'shard', chunkSize: 0.08,
  sparks: 0, spark: COLD_SPARK, decal: 'bullet', decalSize: 0.34, crack: true,
};

export const SLUG_LOOKS: Readonly<Record<SurfaceKind, SlugLook | null>> = {
  concrete: STONE_LOOK,
  dirt: {
    ...STONE_LOOK, tones: EARTH, jet: 13, speed: 18, size: 1, lift: -2.6, alpha: 0.5, ring: 16, ringAlpha: 0.24, life: 1.3,
    grit: 44, gritColor: hot(0x7d6c57, 0.85), chunks: 12, chunk: CHIP.dirt, shape: 'gem', chunkSize: 0.09, crack: false,
    decalSize: 0.38,
  },
  metal: {
    ...STONE_LOOK, tones: SOOT, jet: 6, speed: 8, size: 0.8, lift: 0.3, alpha: 0.4, ring: 10, ringAlpha: 0.12, haze: 1, life: 1,
    grit: 0, chunks: 5, chunk: CHIP.steel, shape: 'plate', chunkSize: 0.05, sparks: 24, decal: 'bulletMetal', decalSize: 0.3,
    crack: false,
  },
  grate: {
    ...STONE_LOOK, tones: SOOT, jet: 2, speed: 4, size: 0.35, lift: 0.3, alpha: 0.25, ring: 0, ringAlpha: 0, haze: 0, life: 0.7,
    grit: 0, chunks: 3, chunk: CHIP.steel, shape: 'plate', chunkSize: 0.035, sparks: 16, decal: null, decalSize: 0, crack: false,
  },
  armor: {
    ...STONE_LOOK, tones: SOOT, jet: 3, speed: 5, size: 0.4, lift: 0.3, alpha: 0.3, ring: 0, ringAlpha: 0, haze: 0, life: 0.8,
    grit: 0, chunks: 4, chunk: CHIP.steel, shape: 'plate', chunkSize: 0.04, sparks: 20, decal: null, decalSize: 0, crack: false,
  },
  glass: {
    ...STONE_LOOK, tones: FROST, jet: 6, speed: 8, size: 0.6, lift: 0.1, alpha: 0.3, ring: 6, ringAlpha: 0.08, haze: 1, life: 0.9,
    grit: 20, gritColor: CHIP.glass, chunks: 18, chunk: CHIP.glass, shape: 'shard', chunkSize: 0.04, sparks: 0,
    decal: 'bulletGlass', decalSize: 0.5, crack: false,
  },
  flesh: null,
  energy: null,
  lava: null,
};

/** Most of each thing one slug hit draws (the test holds the recipe to these). */
export const SLUG_CAPS = { smoke: 34, chips: 64, sparks: 24, decals: 2 } as const;
/** Full slug hits in one frame; past it the ordinary heavy impact (a pellet perk tripling the slug). */
export const SLUG_PER_FRAME = 3;
/** A spot struck again this near and this soon drops its ring and haze, so a magazine into one place never builds a wall. */
export const SLUG_CROWD_RADIUS = 1.2;
export const SLUG_CROWD_WINDOW = 0.8;
/** The `impactScale` the fallbacks use: the slug's own (mods.ts `mattockSlug`). */
export const SLUG_FALLBACK_SCALE = 2.2;

const CROWD_SLOTS = 8;

/**
 * Whose caps a burst counts against: the hits this frame (`SLUG_PER_FRAME`) and the spots struck lately (`SLUG_CROWD_WINDOW`).
 * The slug has its own; the AUGER's burst (augerImpact.ts) brings another, so neither thins the other's.
 */
export interface SlugBudget {
  readonly recent: { readonly x: Float32Array; readonly y: Float32Array; readonly z: Float32Array; readonly t: Float64Array; next: number };
  readonly frame: { now: number; count: number };
}

export function makeSlugBudget(): SlugBudget {
  return {
    recent: { x: new Float32Array(CROWD_SLOTS), y: new Float32Array(CROWD_SLOTS), z: new Float32Array(CROWD_SLOTS), t: new Float64Array(CROWD_SLOTS).fill(-1e9), next: 0 },
    frame: { now: -1, count: 0 },
  };
}

/** The Mattock slug's own. */
const SLUG_BUDGET = makeSlugBudget();

function crowded(recent: SlugBudget['recent'], x: number, y: number, z: number, now: number): boolean {
  let hit = false;
  const r2 = SLUG_CROWD_RADIUS * SLUG_CROWD_RADIUS;
  for (let i = 0; i < CROWD_SLOTS; i++) {
    const age = now - recent.t[i]!;
    if (age < 0 || age > SLUG_CROWD_WINDOW) continue;
    const dx = recent.x[i]! - x, dy = recent.y[i]! - y, dz = recent.z[i]! - z;
    if (dx * dx + dy * dy + dz * dz < r2) hit = true;
  }
  const k = recent.next;
  recent.x[k] = x;
  recent.y[k] = y;
  recent.z[k] = z;
  recent.t[k] = now;
  recent.next = (k + 1) % CROWD_SLOTS;
  return hit;
}

const _t = new THREE.Vector3();
const _b = new THREE.Vector3();

export function slugImpact(
  core: FxCore, point: THREE.Vector3, normal: THREE.Vector3, surface: SurfaceKind, scale = 1, budget: SlugBudget = SLUG_BUDGET,
): void {
  const frame = budget.frame;
  if (surface === 'flesh') {
    bloodHit(core, point, normal, 2);
    return;
  }
  const f = SLUG_LOOKS[surface];
  const now = core.now;
  if (frame.now !== now) {
    frame.now = now;
    frame.count = 0;
  }
  if (!f || frame.count++ >= SLUG_PER_FRAME) {
    impact(core, point, normal, surface, SLUG_FALLBACK_SCALE);
    return;
  }
  const k = Math.sqrt(clamp(scale, 0.5, 2));
  const nx = normal.x, ny = normal.y, nz = normal.z;
  const x = point.x + nx * 0.03, y = point.y + ny * 0.03, z = point.z + nz * 0.03;
  const again = crowded(budget.recent, x, y, z, now);
  const floor = core.floorAt(x, y, z);
  tangents(normal, _t, _b);
  const b = core.birth;
  const s = core.smoke;
  const thin = again ? 0.6 : 1;
  /** On a floor the dust falls back; on a wall it is thrown out, then sinks. */
  const flat = ny > 0.6;

  // The pop: one dense pale knot open on frame one and gone in a third of a second, so the hit reads at once.
  {
    const end = f.size * 0.75 * k;
    s.begin(f.tones[2], Math.min(0.9, f.alpha * 1.6) * thin, b, rand(0.28, 0.36), end * 0.6, end, 8, 0, 0.45, SmokeMode.Lit);
    s.add(x, y, z, nx * 2 * k, ny * 2 * k, nz * 2 * k, rand(-1, 1));
  }
  // The jet: dust and earth thrown straight out of the hole in a cone, braked hard by the air. Wisps, not balls: a wide spread
  // of sizes, the bigger the thinner, three tones, each born a few milliseconds after the last.
  for (let i = 0; i < f.jet; i++) {
    const grow = rand(0.6, 1.35);
    const a = rand(0, 6.2832);
    const cone = rand(0, 0.5);
    const ca = Math.cos(a) * cone, sa = Math.sin(a) * cone;
    const v = f.speed * k * rand(0.45, 1.25);
    const end = f.size * k * grow;
    s.begin(f.tones[i % 3]!, (f.alpha / (0.45 + grow * 0.55)) * thin, b + i * 0.008, f.life * rand(0.7, 1.2),
      end * rand(0.25, 0.4), end, 6, f.lift, rand(0.42, 0.62), SmokeMode.Lit);
    s.add(x, y, z, (nx + _t.x * ca + _b.x * sa) * v, (ny + _t.y * ca + _b.y * sa) * v, (nz + _t.z * ca + _b.z * sa) * v, rand(-1.2, 1.2));
  }
  // The ring: a faint skirt of dust rolling out along the face from the hole, as a shell's blast wave lifts off the floor.
  const ring = again ? 0 : f.ring;
  if (ring) {
    const turn = rand(0, 6.2832);
    const lift = flat ? 0 : 0.08;
    for (let i = 0; i < ring; i++) {
      const a = turn + (i / ring) * 6.2832 + rand(-0.2, 0.2);
      const ca = Math.cos(a), sa = Math.sin(a);
      const g = rand(0.7, 1.25);
      const out = rand(5, 7) * k;
      const size = 0.7 * k * g;
      s.begin(f.tones[(i + 1) % 3]!, f.ringAlpha / g, b + 0.015, rand(0.6, 0.95) * f.life, size * 0.35, size, 4, lift, 0.6, SmokeMode.Lit);
      s.add(x + (_t.x * ca + _b.x * sa) * 0.15 + nx * 0.1, y + (_t.y * ca + _b.y * sa) * 0.15 + ny * 0.1, z + (_t.z * ca + _b.z * sa) * 0.15 + nz * 0.1,
        (_t.x * ca + _b.x * sa) * out + nx * 0.4, (_t.y * ca + _b.y * sa) * out + ny * 0.4, (_t.z * ca + _b.z * sa) * out + nz * 0.4, rand(-0.6, 0.6));
    }
  }
  // The haze left hanging over the hole.
  const haze = again ? 0 : f.haze;
  for (let i = 0; i < haze; i++) {
    const end = f.size * 2.2 * k * rand(0.85, 1.15);
    s.begin(f.tones[2], 0.09, b + 0.1 + i * 0.08, f.life * rand(1.7, 2.3), end * 0.35, end, 1.6, Math.max(f.lift, 0.05) + 0.1, 0.65, SmokeMode.Lit);
    s.add(x + nx * 0.35 * k, y + ny * 0.35 * k + 0.1, z + nz * 0.35 * k, nx * 0.8 + rand(-0.15, 0.15), ny * 0.8 + 0.15, nz * 0.8 + rand(-0.15, 0.15), rand(-0.3, 0.3));
  }

  // Grit: the spray of earth and stone the eye catches in the first frames, thrown up and out in a wide cone, falling back.
  if (f.grit) {
    const g = core.chips.begin('gem', f.gritColor, b, 1.2, -20, floor, 0.25, 0.5);
    for (let i = 0; i < f.grit; i++) {
      const a = rand(0, 6.2832);
      const ca = Math.cos(a), sa = Math.sin(a);
      const v = rand(7, 20) * k;
      const side = rand(0.1, 0.75) * v;
      g.setLife(rand(0.6, 1.2));
      g.add(x, y, z,
        nx * v + (_t.x * ca + _b.x * sa) * side, ny * v + (_t.y * ca + _b.y * sa) * side + rand(0, 2), nz * v + (_t.z * ca + _b.z * sa) * side,
        rand(0.028, 0.065) * k, rand(-9, 9), rand(-9, 9), rand(-9, 9));
    }
  }
  // Chunks: real pieces thrown higher than they go out, so they hang over the hole and rain back round it.
  if (f.chunks) {
    const c = core.chips.begin(f.shape, f.chunk, b, 1.8, -20, floor, 0.3, 0.55);
    for (let i = 0; i < f.chunks; i++) {
      const a = rand(0, 6.2832);
      const ca = Math.cos(a), sa = Math.sin(a);
      const v = rand(4, 10) * k;
      const side = rand(0.25, 0.9) * v;
      c.setLife(rand(1.2, 1.8));
      c.add(x, y, z,
        nx * v + (_t.x * ca + _b.x * sa) * side, ny * v + (_t.y * ca + _b.y * sa) * side + rand(2, 5), nz * v + (_t.z * ca + _b.z * sa) * side,
        f.chunkSize * k * rand(0.6, 1.6), rand(-12, 12), rand(-12, 12), rand(-12, 12));
    }
  }
  if (f.sparks) {
    const fast = Math.ceil(f.sparks * 0.6);
    sparkCone(core, x, y, z, nx, ny, nz, COLD_SPARK, fast, floor, 20, 0.7, 0.01, 0.16);
    sparkCone(core, x, y, z, nx, ny, nz, COLD_SPARK_DIM, f.sparks - fast, floor, 9, 0.9, 0.012, 0.4);
  }

  const decals = core.ctx.render?.decals;
  if (decals && f.decal) {
    decals.add(f.decal, point, normal, f.decalSize * k, rand(0, 6.2832));
    if (f.crack && !again) decals.add('crack', point, normal, 0.8 * k, rand(0, 6.2832));
  }
}
