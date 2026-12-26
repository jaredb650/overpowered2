import * as THREE from 'three';
import { clamp, rand } from '../../core/math';
import type { DecalKind, ImpactSurface, PenetrationFace } from '../../core/contracts';
import type { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import type { ChipShape } from '../layers/chips';
import { hot, type Rgb } from '../layers/shared';
import { CHIP, SPARK } from '../palette';
import { bloodHit } from './blood';
import { sparkCone, tangents } from './bursts';

/**
 * A round striking a hard surface, built the way the 105 is (explosions.ts `fountain`, owner's favourite, 2026-12-02) and
 * brought down to a bullet's size. The old one was two round grey balls and a dome of 10 cm gems: a cartoon.
 *
 * - The jet: a few small dense knots of dust thrown straight out of the hole along the normal, braked hard by the air, each its
 *   own size (the bigger the thinner), three tones of the surface's colour, a soft frayed edge, born a few milliseconds apart.
 * - The crown: bigger, thinner puffs that roll out along the surface from the base of the jet and hang a little longer.
 * - The haze: one faint wide veil left standing, and only where no other haze is already hanging (`crowd`), so a magazine into
 *   one spot keeps a living puff there and never builds a wall.
 * - The spray: grit (tiny fast gems) in a tight cone off the face, and a few real chips of the surface (2 to 5 cm) on lower,
 *   slower arcs that land and bounce. On metal: sparks and a wisp of dark smoke. On dirt: clods, and the dust falls back.
 *
 * `scale` is the weapon's `impactScale` (pistols and SMGs about 0.5 to 1, rifles 1.1 to 1.3, the .50 class and the Sabot 1.8
 * to 2.3): more and bigger knots, faster grit, a wider crown. Counts are capped, and past `PER_FRAME_FULL` impacts in one frame
 * (a shotgun's pellets, a door gun) each new one is a lighter recipe, past `PER_FRAME_DUST` it is chips only.
 */
interface DustFx {
  /** Three tones, darkest first. */
  tones: readonly [Rgb, Rgb, Rgb];
  /** Knots in the jet and puffs in the crown, for a round of scale 1. */
  jet: number;
  crown: number;
  /** Final size of a jet knot in metres at scale 1 (before its own 0.6 to 1.35 spread). */
  size: number;
  /** How hard the jet leaves the face, m/s at scale 1. */
  speed: number;
  /** Upward pull: a little lift for stone dust, a fall back for earth. */
  lift: number;
  alpha: number;
  /** The haze veil's alpha, 0 for none. */
  haze: number;
  life: number;
}

interface SurfaceFx {
  /** Chips of the surface: real pieces on low arcs. */
  chunks: number;
  chunk: Rgb;
  shape: ChipShape;
  /** Grit: tiny fast specks in a tight cone. */
  grit: number;
  gritColor: Rgb;
  dust: DustFx | null;
  sparks: number;
  spark: Rgb;
  /** Small star for one or two frames at the hit: the crack of the envelope. */
  pop: Rgb | null;
  /** The mark it leaves, and the edge of its quad in metres for a round of ordinary size. */
  decal: DecalKind | null;
  decalSize: number;
}

/** Stone and plaster dust: the 105's rubble greys, a touch lighter so a small puff still reads on a dark wall. */
const STONE = [hot(0x767d86, 0.95), hot(0x9ca3aa, 0.95), hot(0xbcc1c6, 0.95)] as const;
/** The 105's earth. */
const EARTH = [hot(0x5e5246, 0.95), hot(0x8a7964, 0.95), hot(0xa29684, 0.95)] as const;
/** Metal and paint burnt off by the strike: a thin pale-grey wisp (a dark one vanishes against the night). */
const SOOT = [hot(0x6a7079, 0.9), hot(0x858b93, 0.9), hot(0x9ea3aa, 0.9)] as const;
/** Glass powder: pale and cold, very thin. */
const FROST = [hot(0xa9bcc8, 0.9), hot(0xc6d6e0, 0.9), hot(0xdce8ef, 0.9)] as const;

/** Gypsum: whiter and finer than stone. */
const POWDER = [hot(0xa8a59c, 0.95), hot(0xc8c5bc, 0.95), hot(0xe0ddd4, 0.95)] as const;
/** Lint and foam. */
const LINT = [hot(0x6e6a66, 0.9), hot(0x8f8a84, 0.9), hot(0xb0aaa2, 0.9)] as const;

const STONE_DUST: DustFx = { tones: STONE, jet: 5, crown: 2, size: 0.42, speed: 7, lift: 0.12, alpha: 0.5, haze: 0.085, life: 1 };
const EARTH_DUST: DustFx = { tones: EARTH, jet: 6, crown: 3, size: 0.5, speed: 8, lift: -0.9, alpha: 0.55, haze: 0.08, life: 1.1 };
const SOOT_WISP: DustFx = { tones: SOOT, jet: 1, crown: 0, size: 0.22, speed: 3, lift: 0.3, alpha: 0.3, haze: 0, life: 0.7 };
const GLASS_DUST: DustFx = { tones: FROST, jet: 2, crown: 1, size: 0.28, speed: 4, lift: 0.1, alpha: 0.22, haze: 0, life: 0.7 };

const POWDER_DUST: DustFx = { tones: POWDER, jet: 6, crown: 3, size: 0.48, speed: 5.5, lift: 0.06, alpha: 0.5, haze: 0.085, life: 1.25 };
const LINT_DUST: DustFx = { tones: LINT, jet: 2, crown: 1, size: 0.3, speed: 3, lift: -0.1, alpha: 0.3, haze: 0, life: 0.9 };

const BASE: SurfaceFx = {
  chunks: 3,
  chunk: CHIP.grey,
  shape: 'shard',
  grit: 6,
  gritColor: CHIP.debris,
  dust: STONE_DUST,
  sparks: 0,
  spark: SPARK.yellow,
  pop: null,
  decal: 'bullet',
  decalSize: 0.16,
};

const POP_HOT = hot(0xffdd88, 9);
const WHITE_HOT = hot(0xfff4dc, 6);
const POP_COLD = hot(0xbfeaff, 7);

export const SURFACES: Record<ImpactSurface, SurfaceFx> = {
  drywall: { ...BASE, chunks: 2, chunk: hot(0xe2dac9, 0.95), gritColor: hot(0xdcd6ca, 0.9),
    dust: { ...STONE_DUST, jet: 4, crown: 1, lift: 0.23 }, decalSize: 0.13 },
  concrete: { ...BASE, chunks: 4, grit: 8, gritColor: hot(0xa0a8b0, 0.85), sparks: 3, spark: hot(0xffe2b0, 3), pop: hot(0xdfe6ee, 3) },
  // Polished slabs: hard pale shards, a dry crack, a spark or two.
  stone: { ...BASE, chunks: 6, chunk: hot(0xcfc8bb, 0.95), grit: 10, gritColor: hot(0xc4bdb0, 0.9), sparks: 3, spark: hot(0xffe2b0, 3), pop: hot(0xeee8dc, 3), decalSize: 0.18 },
  plaster: { ...BASE, chunks: 4, chunk: hot(0xe4e0d6, 0.95), grit: 5, gritColor: hot(0xdedad0, 0.9), dust: POWDER_DUST, decalSize: 0.17 },
  carpet: { ...BASE, chunks: 5, chunk: hot(0x3a3c42, 0.95), shape: 'rod', grit: 3, gritColor: hot(0x5a5c62, 0.9), dust: LINT_DUST, decalSize: 0.085 },
  sheet: { ...BASE, chunks: 3, chunk: hot(0xb4b8bc, 0.95), shape: 'plate', grit: 0, dust: SOOT_WISP, sparks: 9, spark: SPARK.amber, pop: POP_HOT, decal: 'bulletDent', decalSize: 0.14 },
  electronics: { ...BASE, chunks: 6, chunk: hot(0x23262b, 0.95), shape: 'plate', grit: 5, gritColor: CHIP.glass, dust: { ...SOOT_WISP, jet: 3, size: 0.3, lift: 0.5, life: 1.3 }, sparks: 16, spark: SPARK.cyan, pop: POP_COLD, decal: 'bulletDent', decalSize: 0.1 },
  paper: { ...BASE, chunks: 9, chunk: hot(0xefebdf, 0.95), shape: 'plate', grit: 4, gritColor: hot(0xe6e2d6, 0.9), dust: { ...LINT_DUST, tones: POWDER, jet: 1 }, decalSize: 0.07 },
  upholstery: { ...BASE, chunks: 6, chunk: hot(0xe9dfc2, 0.95), shape: 'gem', grit: 3, gritColor: hot(0xd8ceb4, 0.9), dust: { ...LINT_DUST, tones: POWDER, jet: 3, size: 0.34 }, decalSize: 0.08 },
  // Thick paint over steel: flakes of it, a long shower, a deep dent.
  car: { ...BASE, chunks: 5, chunk: hot(0x8d949c, 0.95), shape: 'plate', grit: 4, gritColor: hot(0x6d747c, 0.9), dust: { ...SOOT_WISP, jet: 2 }, sparks: 20, pop: POP_HOT, decal: 'bulletDent', decalSize: 0.16 },
  metal: { ...BASE, chunks: 2, chunk: CHIP.steel, shape: 'plate', grit: 0, dust: SOOT_WISP, sparks: 16, pop: POP_HOT, decal: 'bulletDent', decalSize: 0.13 },
  wood: { ...BASE, chunks: 5, chunk: hot(0xc18e59, 0.95), shape: 'rod', grit: 5, gritColor: hot(0xcb9a65, 0.9),
    dust: { ...EARTH_DUST, jet: 3, crown: 0, lift: 0.15 }, decal: 'bulletWood', decalSize: 0.15 },
  grate: { ...BASE, chunks: 1, chunk: CHIP.steel, shape: 'plate', grit: 0, dust: null, sparks: 10, spark: SPARK.amber, pop: POP_HOT, decal: null },
  dirt: { ...BASE, chunks: 6, chunk: CHIP.dirt, shape: 'gem', grit: 10, gritColor: hot(0x9a8a72, 0.9), dust: EARTH_DUST, decal: 'bulletDirt', decalSize: 0.19 },
  glass: { ...BASE, chunks: 12, chunk: CHIP.glass, shape: 'shard', grit: 6, gritColor: CHIP.glass, dust: GLASS_DUST, sparks: 3, spark: SPARK.white, pop: POP_COLD, decal: 'bulletGlass', decalSize: 0.3 },
  flesh: { ...BASE },
  armor: { ...BASE, chunks: 3, chunk: CHIP.steel, shape: 'plate', grit: 0, dust: SOOT_WISP, sparks: 12, spark: SPARK.white, pop: hot(0xffffff, 9), decal: null },
  energy: { ...BASE, chunks: 6, chunk: CHIP.cyan, grit: 0, dust: null, sparks: 10, spark: SPARK.cyan, pop: POP_COLD, decal: null },
  lava: { ...BASE, chunks: 10, chunk: CHIP.orange, shape: 'gem', grit: 0, dust: null, sparks: 6, spark: SPARK.orange, pop: hot(0xffa030, 8), decal: null },
};

/** Impacts in one frame that get the whole recipe; after that a lighter one, and past `PER_FRAME_DUST` no dust at all. */
export const PER_FRAME_FULL = 4;
export const PER_FRAME_DUST = 12;
/** How near and how recent another impact must be to count as the same spot (the haze and crown thin out there). */
export const CROWD_RADIUS = 0.9;
export const CROWD_WINDOW = 0.6;

export interface ImpactPlan {
  jet: number;
  crown: number;
  haze: boolean;
  /** Multiplies every dust alpha. */
  thin: number;
  /** Multiplies every dust size. */
  size: number;
  chunks: number;
  grit: number;
  sparks: number;
}

/**
 * How much one impact draws: pure, so it is tested. `inFrame` is how many impacts came before this one in the same frame,
 * `crowd` how many struck within `CROWD_RADIUS` in the last `CROWD_WINDOW` seconds.
 */
export function impactPlan(surface: ImpactSurface, scale: number, inFrame: number, crowd: number, out: ImpactPlan): ImpactPlan {
  const f = SURFACES[surface];
  const s = clamp(scale, 0.3, 3);
  const d = f.dust;
  const lite = inFrame >= PER_FRAME_FULL;
  const noDust = inFrame >= PER_FRAME_DUST || !d;
  out.size = Math.sqrt(s);
  out.thin = 1 / (1 + 0.3 * crowd);
  out.jet = noDust ? 0 : Math.min(9, Math.max(1, Math.round(d.jet * (0.55 + 0.45 * s) * (lite ? 0.5 : 1))));
  out.crown = noDust || lite || crowd >= 3 ? 0 : Math.min(5, Math.round(d.crown * (0.6 + 0.4 * s)));
  out.haze = !noDust && !lite && crowd === 0 && d.haze > 0;
  out.chunks = Math.min(10, Math.round(f.chunks * Math.pow(s, 0.7) * (lite ? 0.5 : 1)));
  out.grit = Math.min(18, Math.round(f.grit * Math.pow(s, 0.8) * (lite ? 0.5 : 1)));
  out.sparks = Math.ceil(f.sparks * s * (lite ? 0.5 : 1));
  return out;
}

const plan: ImpactPlan = { jet: 0, crown: 0, haze: false, thin: 1, size: 1, chunks: 0, grit: 0, sparks: 0 };

/** Overlapping hits widen the chip without moving it outside the crater. */
export const CHEW_STEP = 0.003;
export const CHEW_CROWD = 5;
const _chew = new THREE.Vector3();
const _t = new THREE.Vector3();
const _b = new THREE.Vector3();

export function impact(core: FxCore, position: THREE.Vector3, normal: THREE.Vector3, surface: ImpactSurface, scale = 1, face?: PenetrationFace): void {
  if (surface === 'flesh') {
    bloodHit(core, position, normal, scale);
    return;
  }
  const f = SURFACES[surface];
  const now = core.now;
  const x = position.x + normal.x * 0.02;
  const y = position.y + normal.y * 0.02;
  const z = position.z + normal.z * 0.02;
  const frameIndex = core.impacts.inFrame(now);
  const crowd = core.impacts.record(x, y, z, now, CROWD_RADIUS, CROWD_WINDOW, 0.055);
  const repeats = Math.min(core.impacts.overlaps, CHEW_CROWD);
  const p = impactPlan(surface, scale, frameIndex, crowd, plan);
  const floor = core.floorAt(x, y, z);
  tangents(normal, _t, _b);
  const nx = normal.x, ny = normal.y, nz = normal.z;
  const k = p.size;
  const b = core.birth;

  if (crowd === 0 && frameIndex < PER_FRAME_FULL && f.decal) {
    core.ctx.world?.objects?.scatterLoose?.(position, 0.48 * k, 5 * k);
  }
  const d = f.dust;
  if (d && (p.jet || p.crown || p.haze)) {
    const s = core.smoke;
    // The puff of the hit itself: one dense pale knot sitting on the face, already open on frame one and gone in a quarter second,
    // so the strike reads at once while the jet is still leaving.
    if (p.jet) {
      const end = d.size * 0.55 * k;
      s.begin(d.tones[2], Math.min(0.85, d.alpha * 1.5) * p.thin, b, rand(0.22, 0.32), end * 0.7, end, 9, 0, 0.45, SmokeMode.Lit);
      s.add(x, y, z, nx * 1.5 * k, ny * 1.5 * k, nz * 1.5 * k, rand(-1, 1));
    }
    // The jet: straight out of the hole, braked hard. Wisps, not balls: a wide spread of sizes, the bigger the thinner.
    for (let i = 0; i < p.jet; i++) {
      const grow = rand(0.6, 1.35);
      const a = rand(0, 6.2832);
      const ca = Math.cos(a) * rand(0, 0.35), sa = Math.sin(a) * rand(0, 0.35);
      const v = d.speed * k * rand(0.5, 1.3);
      const end = d.size * k * grow;
      s.begin(d.tones[i % 3]!, (d.alpha / (0.45 + grow * 0.55)) * p.thin, b + i * 0.01, d.life * rand(0.65, 1.15),
        end * rand(0.3, 0.45), end, 7, d.lift, rand(0.42, 0.62), SmokeMode.Lit);
      s.add(x, y, z,
        (nx + _t.x * ca + _b.x * sa) * v, (ny + _t.y * ca + _b.y * sa) * v, (nz + _t.z * ca + _b.z * sa) * v, rand(-1.2, 1.2));
    }
    // The crown: rolls out along the face from the base of the jet, thinner and longer lived.
    for (let i = 0; i < p.crown; i++) {
      const grow = rand(0.8, 1.3);
      const a = rand(0, 6.2832);
      const ca = Math.cos(a), sa = Math.sin(a);
      const out = rand(1, 2.4) * k;
      const up = rand(0.4, 1.2) * k;
      const end = d.size * 1.5 * k * grow;
      s.begin(d.tones[(i + 1) % 3]!, 0.26 * (d.alpha / 0.5) * p.thin, b + 0.02 + i * 0.015, d.life * rand(1.1, 1.5),
        end * 0.3, end, 4, d.lift * 0.6, rand(0.5, 0.65), SmokeMode.Lit);
      s.add(x + nx * 0.04, y + ny * 0.04, z + nz * 0.04,
        (_t.x * ca + _b.x * sa) * out + nx * up, (_t.y * ca + _b.y * sa) * out + ny * up, (_t.z * ca + _b.z * sa) * out + nz * up,
        rand(-0.6, 0.6));
    }
    // The haze left standing: one faint wide veil that drifts off and up.
    if (p.haze) {
      const end = d.size * 2.8 * k;
      s.begin(d.tones[2], d.haze * p.thin, b + 0.08, d.life * rand(1.8, 2.4), end * 0.35, end, 2, Math.max(d.lift, 0.05) + 0.08, 0.65, SmokeMode.Lit);
      s.add(x + nx * 0.12 * k, y + ny * 0.12 * k, z + nz * 0.12 * k, nx * 0.5 + rand(-0.1, 0.1), ny * 0.5 + 0.12, nz * 0.5 + rand(-0.1, 0.1), rand(-0.3, 0.3));
    }
  }

  // Grit: a tight cone of tiny fast specks off the face, the spray the eye catches in the first frames.
  if (p.grit) {
    const g = core.chips.begin('gem', f.gritColor, b, 0.7, -20, floor, 0.25, 0.5);
    for (let i = 0; i < p.grit; i++) {
      const a = rand(0, 6.2832);
      const ca = Math.cos(a), sa = Math.sin(a);
      const v = rand(5, 13) * k;
      const side = rand(0, 0.45) * v;
      g.setLife(rand(0.45, 0.8));
      g.add(x, y, z,
        nx * v + (_t.x * ca + _b.x * sa) * side, ny * v + (_t.y * ca + _b.y * sa) * side, nz * v + (_t.z * ca + _b.z * sa) * side,
        rand(0.008, 0.018) * k, rand(-9, 9), rand(-9, 9), rand(-9, 9));
    }
  }
  // Chips of the surface: real pieces, wider and slower, that drop and bounce.
  if (p.chunks) {
    const c = core.chips.begin(f.shape, f.chunk, b, 1.1, -20, floor, 0.3, 0.55);
    for (let i = 0; i < p.chunks; i++) {
      const a = rand(0, 6.2832);
      const ca = Math.cos(a), sa = Math.sin(a);
      const v = rand(2.5, 7) * Math.sqrt(k);
      const side = rand(0.2, 0.8) * v;
      c.setLife(rand(0.8, 1.4));
      c.add(x, y, z,
        nx * v + (_t.x * ca + _b.x * sa) * side, ny * v + (_t.y * ca + _b.y * sa) * side + rand(0, 1.5), nz * v + (_t.z * ca + _b.z * sa) * side,
        rand(0.018, 0.045) * k * (surface === 'dirt' ? 1.4 : 1), rand(-12, 12), rand(-12, 12), rand(-12, 12));
    }
  }
  if (p.sparks) {
    // Stone throws a few short dull sparks; metal a full shower.
    if (surface === 'concrete' || surface === 'stone') sparkCone(core, x, y, z, nx, ny, nz, f.spark, p.sparks, floor, 9, 0.6, 0.009, 0.2);
    else {
      // Two kinds: a fast white-hot spray gone in a fifth of a second, and fewer slower ones that cool, fall and bounce.
      const fast = Math.ceil(p.sparks * 0.6);
      sparkCone(core, x, y, z, nx, ny, nz, WHITE_HOT, fast, floor, 19, 0.55, 0.009, 0.18);
      if (p.sparks > fast) sparkCone(core, x, y, z, nx, ny, nz, f.spark, p.sparks - fast, floor, 8, 0.85, 0.013, 0.55);
    }
  }
  // The crack where it struck: small and quick, two frames, four points, so it is a glint and not a cartoon star.
  if (f.pop) core.flashes.star(x, y, z, f.pop, (surface === 'concrete' ? 0.1 : 0.16) * k, core.now, 0.03, 4, 0.3, 0.7, 0.5, 8);
  // Concrete exits already get a wider spall mark in Combat.exitWall. A second
  // cavity underneath would slide independently of the first when viewed obliquely.
  // A parked car wears its own holes (world/carSkin.ts): a mark laid on the world would stay in the air when it moves.
  if (f.decal && surface !== 'car' && !(face === 'exit' && (surface === 'concrete' || surface === 'stone'))) {
    const mark = (surface === 'metal' || surface === 'sheet') && face ? 'bulletMetal' : f.decal;
    // Brittle stone chips out in proportion to the round. The reach of glass
    // cracks grows more slowly, as does the loose earth around a soil impact.
    const diameter = surface === 'glass' ? k : surface === 'dirt' ? k * Math.sqrt(k) : clamp(scale, 0.3, 3);
    const chew = repeats * CHEW_STEP * Math.min(k, diameter);
    let at = position;
    if (chew > 0) {
      const a = rand(0, 6.2832), r = chew * Math.sqrt(Math.random());
      at = _chew.copy(position).addScaledVector(_t, Math.cos(a) * r).addScaledVector(_b, Math.sin(a) * r);
    }
    const tear = surface === 'drywall' && face === 'exit' ? 1.55 : 1;
    const size = f.decalSize * diameter * tear * (1 + repeats * 0.04);
    // Keep torn fibres roughly aligned across the same board.
    const turn = surface === 'wood' ? rand(-0.12, 0.12) : rand(0, 6.2832);
    core.ctx.render.decals.add(mark, at, normal, size, turn);
  }
}

export { glassBreak } from './glass';
