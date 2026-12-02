import * as THREE from 'three';
import type { TracerKind } from '../../core/contracts';
import type { FxCore } from '../core';
import { hot } from '../layers/shared';
import { HYPER_FLASH } from './muzzle';

/**
 * The Heat Slug: what the Ultramag's Hyper Mag Rebarrel fires (weapons/mods.ts `ultramagHyper`). The round is hardly seen. What
 * is seen is what it does to the air (owner's brief: "you barely see the bullet, you see what it does to the air").
 *
 * - The slug: a short white-hot needle with a thin orange rim, a third as long as the `heavy` tracer and twice as fast, and a
 *   small ember on its nose so the shooter can follow it. Lines, additive, as every tracer.
 * - The streak (owner's playtest: "if it just had a slight tracer, it would look perfect"): a faint warm tail riding with the
 *   slug, the same `LineLayer.tracer` as every gun's, a quarter as wide as `heavy`, two thirds as long, about half as bright, and
 *   gone in well under half the time. Not drawn through the suppressor.
 * - The wake: a thin tube of bent air behind it, laid along the whole path at once and uncovered by the slug's own speed. Each
 *   point of it hangs `wake.linger` and goes, so it leaves from the gun's end forward. From the side it is a wavy line; from
 *   behind the gun it is a sliver beside the crosshair. No smoke: it is the shimmer layer's refraction and covers nothing.
 * - Pressure rings: a small ring of bent air pops across the path every `rings.every` metres as the slug passes, and opens.
 * - The thump: one small pulse of bent air where it lands, as the slug arrives.
 * - `heatSlugComp` (the compensator): the wake leaves the two top ports as a V and closes into one line `comp.join` metres out.
 * - `heatGhost` (the suppressor): the same air, and no light at all on the round.
 *
 * Everything is written once, when the shot is fired, into two fixed rings (`LineLayer`, `ShimmerLayer.wake`); nothing is
 * allocated and nothing is touched again. A shot takes `SHOT_RECORDS` wake records at most, through however many walls.
 */
export type HeatSlugKind = Extract<TracerKind, 'heatSlug' | 'heatSlugComp' | 'heatGhost'>;

export const HEAT_SLUG = {
  /** `heavy` is 18 m long at 340 m/s and 0.032 m wide. */
  slug: { speed: 700, length: 6, width: 0.014, core: 11, minPx: 1.3 },
  /**
   * The slight tracer behind it: rides with the slug (same speed), a faint warm tail. `heavy` is 0.032 m wide, 18 m long, rim
   * gain 3, core 6, at least 1.5 px. Not drawn through the suppressor.
   */
  streak: { width: 0.008, length: 12, gain: 1.4, core: 2.5, minPx: 0.9 },
  /** The glow on its nose, for the shooter: dimmer, shorter. Not drawn through the suppressor. */
  ember: { length: 1.3, width: 0.026, core: 2.2, minPx: 1.9 },
  /** Half width of the tube at its fullest (metres), how long a point of it hangs (seconds), and how hard it bends the picture. */
  wake: { radius: 0.095, linger: 0.36, strength: 1.2 },
  /** One every `every` metres from the muzzle, `max` a shot, none within `clear` of where it lands. */
  rings: { every: 2.5, max: 12, clear: 1, radius: 0.24, life: 0.18, strength: 0.75 },
  thump: { radius: 0.36, life: 0.13, strength: 0.85 },
  /**
   * The compensator's V. The arms start at the vented plumes off the comp's ports (muzzle.ts `HYPER_FLASH.jet`: `back`,
   * `half`, `deck`, `side`, `up`) and meet on the path `join` metres out, or halfway to a nearer target.
   */
  comp: { join: 2.8, sideReach: 0.72, upReach: 0.95, arm: 0.65 },
} as const;

/** Wake records one shot may take: the tube (or two arms and the tube), `rings.max` rings and the thump, with one spare. */
export const SHOT_RECORDS = 16;

export function isHeatSlug(kind: TracerKind): kind is HeatSlugKind {
  return kind === 'heatSlug' || kind === 'heatSlugComp' || kind === 'heatGhost';
}

/**
 * Where the rings pop along a path `dist` long, in metres from its start, written into `out`. `first` is how far along the
 * first one is (a path that carries on past a wall keeps the shot's spacing). Returns how many, never more than `room`.
 */
export function ringStations(dist: number, out: Float32Array, first: number = HEAT_SLUG.rings.every, room: number = HEAT_SLUG.rings.max): number {
  const { every, clear } = HEAT_SLUG.rings;
  const cap = Math.min(room, out.length);
  let n = 0;
  for (let d = first; d <= dist - clear && n < cap; d += every) out[n++] = d;
  return n;
}

const SLUG_RIM = hot(0xff7a1a, 3);
const EMBER = hot(0xff5a10, 1.1);
const STREAK = hot(0xffb060, HEAT_SLUG.streak.gain);

/** A shot's later pieces (past a wall, off a ricochet) are the same shot: they start when the slug gets there. */
const chain = {
  core: null as FxCore | null,
  now: -1,
  end: new THREE.Vector3(),
  arrive: 0,
  /** Wake records the shot has left, and rings. */
  records: 0,
  rings: 0,
  /** Metres from the last ring to the end of the last piece. */
  sinceRing: 0,
};

const _stations = new Float32Array(HEAT_SLUG.rings.max);
const _dir = new THREE.Vector3();
const _join = new THREE.Vector3();
const _arm = new THREE.Vector3();

export function heatSlug(core: FxCore, from: THREE.Vector3, to: THREE.Vector3, kind: HeatSlugKind): void {
  const { slug, streak, ember, wake, rings, thump, comp } = HEAT_SLUG;
  _dir.subVectors(to, from);
  const dist = _dir.length();
  if (dist < 1e-3) return;
  _dir.multiplyScalar(1 / dist);

  const now = core.now;
  const carriesOn = chain.core === core && chain.now === now && chain.end.distanceToSquared(from) < 4;
  const birth = carriesOn ? chain.arrive : core.birth;
  if (!carriesOn) {
    chain.core = core;
    chain.now = now;
    chain.records = SHOT_RECORDS;
    chain.rings = rings.max;
    chain.sinceRing = 0;
  }
  const flight = dist / slug.speed;
  chain.end.copy(to);
  chain.arrive = birth + flight;

  if (kind !== 'heatGhost') {
    const l = core.lines;
    l.tracer(from, to, SLUG_RIM, slug.width, birth, slug.speed, slug.length, slug.core, slug.minPx);
    l.tracer(from, to, EMBER, ember.width, birth, slug.speed, ember.length, ember.core, ember.minPx);
    l.tracer(from, to, STREAK, streak.width, birth, slug.speed, streak.length, streak.core, streak.minPx);
  }

  const s = core.shimmer;
  // The thump comes first out of the shot's records: where it lands matters more than its last ring.
  if (chain.records > 0) {
    s.pulse(to.x, to.y, to.z, thump.radius, birth + flight, thump.life, thump.strength);
    chain.records--;
  }
  if (dist < 0.5 || chain.records <= 0) return;

  if (kind === 'heatSlugComp' && !carriesOn && chain.records >= 3) {
    // Out of the two top ports and in to the path. The gun's right is the bore across straight up, as the flash has it.
    const sl = Math.hypot(_dir.x, _dir.z);
    const sx = sl > 1e-4 ? -_dir.z / sl : 1;
    const sz = sl > 1e-4 ? _dir.x / sl : 0;
    const ux = -sz * _dir.y, uy = sz * _dir.x - sx * _dir.z, uz = sx * _dir.y;
    const along = Math.min(comp.join, dist * 0.5);
    _join.copy(from).addScaledVector(_dir, along);
    const jet = HYPER_FLASH.jet;
    const back = jet.back[0];
    const sideOff = jet.half + jet.side * comp.sideReach;
    const upOff = jet.deck + jet.up * comp.upReach;
    const meet = along / slug.speed;
    for (let side = -1; side <= 1; side += 2) {
      _arm.set(
        from.x - _dir.x * back + ux * upOff + sx * side * sideOff,
        from.y - _dir.y * back + uy * upOff,
        from.z - _dir.z * back + uz * upOff + sz * side * sideOff,
      );
      // Each arm's head gets to the join as the slug does.
      s.tube(_arm.x, _arm.y, _arm.z, _join.x, _join.y, _join.z, wake.radius * comp.arm, birth, _arm.distanceTo(_join) / meet, wake.linger, wake.strength, 0);
    }
    s.tube(_join.x, _join.y, _join.z, to.x, to.y, to.z, wake.radius, birth + meet, slug.speed, wake.linger, wake.strength, comp.arm);
    chain.records -= 3;
  } else {
    // Past a wall it is already as wide as it gets.
    s.tube(from.x, from.y, from.z, to.x, to.y, to.z, wake.radius, birth, slug.speed, wake.linger, wake.strength, carriesOn ? 1 : 0);
    chain.records--;
  }

  const first = carriesOn ? Math.max(rings.every - chain.sinceRing, 0.3) : rings.every;
  const n = ringStations(dist, _stations, first, Math.min(chain.rings, chain.records));
  for (let i = 0; i < n; i++) {
    const d = _stations[i]!;
    s.hoop(from.x + _dir.x * d, from.y + _dir.y * d, from.z + _dir.z * d, _dir.x, _dir.y, _dir.z, rings.radius, birth + d / slug.speed, rings.life, rings.strength);
  }
  chain.rings -= n;
  chain.records -= n;
  chain.sinceRing = n > 0 ? dist - _stations[n - 1]! : chain.sinceRing + dist;
}
