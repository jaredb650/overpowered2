import * as THREE from 'three';
import { TAU, rand } from '../../core/math';
import type { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import { hot } from '../layers/shared';
import { tangents } from './bursts';
import { VaporBudget } from './sabot';

/**
 * The AUGER's 20 mm supersonic vortex vapor trail (replaces the plain ruled line tracer).
 *
 * No full-length straight line or static beam: what the player sees is a short incandescent 20 mm slug ripping
 * through the air and leaving a rifled, double-braided condensation corkscrew that twists, expands, sheds
 * Mach condensation rings and swirling lit mist billows, refracts the air behind it, and shreds into wisps
 * in under a second.
 *
 * - Dart (`LineLayer.bolt`): short 2.8 m tapered molten streak + 0.7 m white-hot nose at 460 m/s.
 * - Braided helix (`VaporLayer`, negative `sOffset` = helix radius): two opposing-phase helical ribbons plus a
 *   wider turbulent slipstream core, glowing warm amber right behind the shell then cooling to silvery-blue vapor.
 * - Mach condensation rings (`RingLayer` `trailRings` + `ShimmerLayer.hoop`): pop open sequentially along the
 *   trajectory as the round passes each station.
 * - Swirling vapor billows (`SmokeLayer`, `SmokeMode.Lit`): budgeted mist pockets shed tangentially off the
 *   helix; thinned near the eye so iron sights / scope stay clear.
 * - Air wake (`ShimmerLayer.tube` + `pulse`): wide refractive shock tube uncovering at slug speed plus an air
 *   thump where the round arrives.
 *
 * Zero per-shot heap allocations; multi-wall penetration segments chain seamlessly with continuous helix phase.
 */

export const AUGER_TRACER = {
  /** Short incandescent 20 mm dart + white-hot nose (never a full-length ruled line). */
  bolt: { speed: 460, length: 2.8, width: 0.03, core: 8, minPx: 1.6 },
  nose: { length: 0.7, width: 0.055, core: 11, minPx: 2.2 },
  /** Primary & counter-phase helical condensation ribbons + darker smoky slipstream for figure-ground contrast. */
  helixA: { radius: 0.06, width: 0.027, wander: 0.055, linger: 0.42, alpha: 0.13 },
  helixB: { radius: 0.05, width: 0.021, wander: 0.065, linger: 0.36, alpha: 0.08 },
  slipstream: { width: 0.045, wander: 0.08, linger: 0.4, alpha: 0.12 },
  /** Spatial angular velocity matching VaporLayer's `s * 1.65` helix twist (rad/m). */
  twistRadPerM: 1.65,
  /** Sequential Mach condensation rings along the path (pushed downrange so they never crowd the sight). */
  rings: { first: 5.0, every: 4.5, clear: 1.2, max: 7, radius: 0.22, life: 0.16, alpha: 0.075, band: 0.085 },
  /** Supersonic air refraction wake. */
  shimmer: { tubeRadius: 0.08, tubeLinger: 0.22, tubeStrength: 0.24, hoopRadius: 0.21, hoopLife: 0.14, hoopStrength: 0.15, thumpRadius: 0.65, thumpLife: 0.2, thumpStrength: 1.1 },
  /** Budgeted swirling mist billows shed along the vortex wake. */
  puffs: { cap: 200, lifeMax: 0.52, perSegment: 34 },
} as const;

const BOLT_COLOR = hot(0xffe0a8, 3.4);
const NOSE_COLOR = hot(0xfff4d8, 3.8);
const VAPOR_A = hot(0xf4f9ff, 1.35);
const VAPOR_B = hot(0xc4e6ff, 1.18);
const VAPOR_CORE = hot(0x52606e, 0.85);
const HEAT_A = hot(0xffe29a, 0.095);
const HEAT_B = hot(0x9ce2ff, 0.045);
const HEAT_CORE = hot(0xffc978, 0.21);
const RING_COLOR = hot(0xf0f7ff, 2.2);
const PUFF_COLOR = hot(0xebf4fc, 1.08);

const puffBudget = new VaporBudget(AUGER_TRACER.puffs.cap, AUGER_TRACER.puffs.lifeMax);

/** Multi-wall penetration chaining: later segments start when the slug arrives and keep helix phase continuous. */
const chain = {
  core: null as FxCore | null,
  now: -1,
  end: new THREE.Vector3(),
  arrive: 0,
  phase: 0,
  ringsLeft: 0,
  sinceRing: 0,
};

const _dir = new THREE.Vector3();
const _t = new THREE.Vector3();
const _b = new THREE.Vector3();
const _p = new THREE.Vector3();
const _stations = new Float32Array(AUGER_TRACER.rings.max);

/** Computes condensation-ring distances along a segment of `dist` m. */
export function augerRingStations(dist: number, out: Float32Array, first: number, room: number): number {
  const { every, clear } = AUGER_TRACER.rings;
  const cap = Math.min(room, out.length);
  let n = 0;
  for (let d = first; d <= dist - clear && n < cap; d += every) out[n++] = d;
  return n;
}

/** Perspective-aware puff spacing so billows read evenly downrange without clogging the muzzle. */
function puffSpacing(eye: THREE.Vector3, from: THREE.Vector3, d: number): number {
  _p.copy(from).addScaledVector(_dir, d);
  return Math.min(0.85 + 0.045 * _p.distanceTo(eye), 3.4);
}

/** Emits the AUGER's 20 mm supersonic vortex vapor trail from `from` to `to`. */
export function augerTracer(core: FxCore, from: THREE.Vector3, to: THREE.Vector3): void {
  _dir.subVectors(to, from);
  const dist = _dir.length();
  if (dist < 1e-3) return;
  _dir.multiplyScalar(1 / dist);

  const { bolt, nose, helixA, helixB, slipstream, rings, shimmer, puffs, twistRadPerM } = AUGER_TRACER;
  const now = core.now;
  const carriesOn = chain.core === core && chain.now === now && chain.end.distanceToSquared(from) < 4;
  const birth = carriesOn ? chain.arrive : now;
  const phase = carriesOn ? chain.phase : rand(0, TAU);
  if (!carriesOn) {
    chain.core = core;
    chain.now = now;
    chain.ringsLeft = rings.max;
    chain.sinceRing = 0;
  }
  const flight = dist / bolt.speed;
  chain.end.copy(to);
  chain.arrive = birth + flight;
  chain.phase = phase + dist * twistRadPerM;

  // 1. Short incandescent 20 mm dart + white-hot nose (never a full-length straight line).
  core.lines.bolt(from, to, BOLT_COLOR, bolt.width, birth, bolt.speed, bolt.length, bolt.core, bolt.minPx);
  core.lines.bolt(from, to, NOSE_COLOR, nose.width, birth, bolt.speed, nose.length, nose.core, nose.minPx);

  // 2. Double-braided helical condensation ribbons + darker smoky central slipstream.
  core.vapor.add(from, to, birth, bolt.speed, slipstream.linger, VAPOR_CORE, slipstream.alpha, slipstream.width, slipstream.wander, HEAT_CORE, phase * 1.7 + 1.3, 0);
  core.vapor.add(from, to, birth, bolt.speed, helixA.linger, VAPOR_A, helixA.alpha, helixA.width, helixA.wander, HEAT_A, phase, -helixA.radius);
  core.vapor.add(from, to, birth, bolt.speed, helixB.linger, VAPOR_B, helixB.alpha, helixB.width, helixB.wander, HEAT_B, phase + Math.PI, -helixB.radius);

  // 3. Supersonic air refraction shock tube + impact air thump.
  const sh = core.shimmer;
  sh.pulse(to.x, to.y, to.z, shimmer.thumpRadius, birth + flight, shimmer.thumpLife, shimmer.thumpStrength);
  if (dist > 0.6) {
    sh.tube(from.x, from.y, from.z, to.x, to.y, to.z, shimmer.tubeRadius, birth, bolt.speed, shimmer.tubeLinger, shimmer.tubeStrength, carriesOn ? 1 : 0);
  }

  // 4. Sequential Mach condensation rings + refraction hoops popping as the shell passes each station.
  const firstRing = carriesOn ? Math.max(rings.every - chain.sinceRing, 0.4) : rings.first;
  const ringCount = augerRingStations(dist, _stations, firstRing, chain.ringsLeft);
  for (let i = 0; i < ringCount; i++) {
    const d = _stations[i]!;
    const px = from.x + _dir.x * d;
    const py = from.y + _dir.y * d;
    const pz = from.z + _dir.z * d;
    const tAt = birth + d / bolt.speed;
    core.trailRings.add(px, py, pz, _dir.x, _dir.y, _dir.z, RING_COLOR, rings.alpha, tAt, rings.life, rings.radius, rings.band, 0.72, 0.25);
    sh.hoop(px, py, pz, _dir.x, _dir.y, _dir.z, shimmer.hoopRadius, tAt, shimmer.hoopLife, shimmer.hoopStrength);
  }
  chain.ringsLeft -= ringCount;
  chain.sinceRing = ringCount > 0 ? dist - _stations[ringCount - 1]! : chain.sinceRing + dist;

  // 5. Budgeted swirling lit vapor billows shed tangentially off the helical corkscrew.
  if (dist < 2.6) return;
  tangents(_dir, _t, _b);
  const eye = core.ctx.render.camera.position;
  let want = 0;
  for (let d = 2.6; d < dist - 0.4 && want < puffs.perSegment; d += puffSpacing(eye, from, d)) want++;
  const n = puffBudget.take(now, want);
  if (n === 0) return;
  const stretch = want / n;

  const s = core.smoke;
  const wind = rand(0, TAU);
  const wx = Math.cos(wind) * 0.08;
  const wz = Math.sin(wind) * 0.08;
  let d = 2.6 + rand(0, 0.3);
  for (let i = 0; i < n && d < dist - 0.4; i++, d += puffSpacing(eye, from, d) * stretch) {
    const hAng = d * twistRadPerM + phase + (i & 1 ? Math.PI : 0);
    const ca = Math.cos(hAng);
    const sa = Math.sin(hAng);
    // Radial outward (u) and tangential swirl (v) around the flight axis.
    const ux = _t.x * ca + _b.x * sa, uy = _t.y * ca + _b.y * sa, uz = _t.z * ca + _b.z * sa;
    const vx = _b.x * ca - _t.x * sa, vy = _b.y * ca - _t.y * sa, vz = _b.z * ca - _t.z * sa;

    _p.copy(from).addScaledVector(_dir, d);
    const eyeClear = Math.min(Math.max((eye.distanceTo(_p) - 2.6) / 7, 0), 1);
    const scale = 0.34 + 0.66 * eyeClear;
    const nearMuzzle = Math.exp(-d / 28);
    const life = (0.32 + 0.13 * nearMuzzle) * rand(0.88, 1.15) * (0.7 + 0.3 * eyeClear);
    const size0 = 0.075 * scale;
    const size1 = (0.18 + 0.06 * nearMuzzle) * rand(0.85, 1.2) * scale;
    const radialOff = helixA.radius * 0.85 * scale;
    const out = rand(0.08, 0.18) * scale;
    const swirl = rand(0.16, 0.28) * scale;
    const drag = rand(0.14, 0.30) * nearMuzzle;

    s.begin(PUFF_COLOR, 0.07 * (0.55 + 0.45 * eyeClear), birth + d / bolt.speed, life, size0, size1, 1.4, 0.055, 0.65, SmokeMode.Lit);
    s.add(
      _p.x + ux * radialOff,
      _p.y + uy * radialOff,
      _p.z + uz * radialOff,
      ux * out + vx * swirl + _dir.x * drag + wx,
      uy * out + vy * swirl + _dir.y * drag + 0.04,
      uz * out + vz * swirl + _dir.z * drag + wz,
      rand(-1.8, 1.8),
    );
  }
}
