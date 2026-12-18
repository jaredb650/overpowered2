/**
 * A really hard kick landing on a man (owner, 2026-12-06: something on screen that says "damn, this guy got hit really hard"):
 * a burst of air and dust at the contact point, blown on along the kick.
 *
 *   kickBurst(core, point, dir, speed, budget?, dust?): boolean
 *
 * - `point`: where the boot (or knee) met him. `dir`: the way the kick throws him (unit length, need not be flat).
 * - `speed`: how fast the kick throws him, m/s (enemies/damage.ts `kickThrowSpeed`): the burst is sized by it, `speed / 18`
 *   clamped to 0.7 to 1.5. Which kicks get one is the kick's call (weapons/melee/kickBurst.ts `kickBursts`).
 *
 * With dust off the spinning back kick keeps the air ring and grit so the target stays visible.
 * What it draws, all cold grey and white (the world is cold blue; the warm colours are the player's guns' and the blood's):
 * - a dense pale pop at the contact, open on the first frame and gone in a fifth of a second;
 * - a fast puff of dust and grit-dust blown out along the kick, braked hard by the air, in a narrow cone;
 * - a ring of air (a shockwave disc) square to the kick, out to `ringRadius` (0.75 m, 1.5 m across, at speed 18) in 0.12 s;
 * - a few bits of grit thrown on along the kick, falling to the floor.
 * No blood: the gore of the hit is the gore system's, untouched.
 *
 * Pooled: every particle goes into the fixed GPU rings (`core.smoke`, `core.waves`, `core.chips`), oldest out; nothing is
 * allocated per call. Capped: at most `KICK_BURST_PER_FRAME` in one frame and `KICK_BURST_CAP` alive at once (a burst lives
 * `KICK_BURST_LIFE`); past either the call draws nothing and returns false. At most `KICK_BURST_RECORDS` records a burst.
 */
import * as THREE from 'three';
import { clamp, rand } from '../../core/math';
import type { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import { hot } from '../layers/shared';
import { tangents } from './bursts';

export const KICK_BURST = {
  /** Throw speed (m/s) a burst is drawn at its own size for. */
  refSpeed: 18,
  /** The size's clamp: a kick at 12.6 m/s is 0.7, one at 27 m/s or more 1.5. */
  minScale: 0.7,
  maxScale: 1.5,
  /** The air ring: final radius (m) at scale 1, its life (s), its band (share of the radius), its alpha. */
  ringRadius: 0.75,
  ringLife: 0.12,
  ringBand: 0.14,
  ringAlpha: 0.55,
  /** Flying-knee slow-mo air ring (real time): ease-out expand (s), total held life (s), hairline band/alpha, refraction strength, and post-F blink fade (s). */
  slowRingExpand: 0.35,
  slowRingLife: 1.5,
  slowRingBand: 0.02,
  slowRingAlpha: 0.08,
  slowRingRefract: 0.85,
  slowRingBlinkFade: 0.3,
  /** Dust knots in the puff, their speed (m/s, at scale 1) and life (s). */
  dust: 9,
  dustSpeed: 9,
  dustLife: 0.55,
  /** Bits of grit, their speed (m/s, at scale 1). */
  grit: 8,
  gritSpeed: 11,
} as const;
/** Bursts drawn in one frame (a tornado through a crowd); past it, none. */
export const KICK_BURST_PER_FRAME = 4;
/** Bursts alive at once; past it, none until the oldest is done. */
export const KICK_BURST_CAP = 8;
/** How long a burst is alive (its longest piece). */
export const KICK_BURST_LIFE = 0.8;
/** Most particle records one burst writes: the pop, the dust, the ring, the grit at the largest scale. */
export const KICK_BURST_RECORDS = 1 + KICK_BURST.dust + 1 + Math.ceil(KICK_BURST.grit * KICK_BURST.maxScale);

const POP = hot(0xe8edf2, 1);
const DUST = [hot(0x9aa3ad, 0.95), hot(0xb9c1ca, 0.95), hot(0xd6dde4, 0.95)] as const;
const RING = hot(0xe4eef8, 1.5);
const SLOW_RING = hot(0xdce8f4, 1);
const GRIT = hot(0x8e979f, 0.85);

/** The burst's books: this frame's count and when each live burst was born (`KICK_BURST_CAP` slots). */
export interface KickBurstBudget {
  frame: { now: number; count: number };
  readonly born: Float64Array;
}

export function makeKickBurstBudget(): KickBurstBudget {
  return { frame: { now: -1, count: 0 }, born: new Float64Array(KICK_BURST_CAP).fill(-1e9) };
}

const BUDGET = makeKickBurstBudget();
const _t = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();

/** The burst's size for a throw at `speed` m/s. */
export const kickBurstScale = (speed: number): number =>
  clamp(speed / KICK_BURST.refSpeed, KICK_BURST.minScale, KICK_BURST.maxScale);

export function kickBurst(core: FxCore, point: THREE.Vector3, dir: THREE.Vector3, speed: number, budget: KickBurstBudget = BUDGET, dust = true): boolean {
  const now = core.now;
  const frame = budget.frame;
  if (frame.now !== now) {
    frame.now = now;
    frame.count = 0;
  }
  if (frame.count >= KICK_BURST_PER_FRAME) return false;
  // A free slot: one whose burst is done.
  const born = budget.born;
  let slot = -1;
  for (let i = 0; i < born.length; i++) {
    if (now - born[i]! >= KICK_BURST_LIFE || born[i]! > now) {
      slot = i;
      break;
    }
  }
  if (slot < 0) return false;
  frame.count++;
  born[slot] = now;

  const k = kickBurstScale(speed);
  _d.copy(dir);
  if (_d.lengthSq() < 1e-8) _d.set(0, 0, -1);
  _d.normalize();
  tangents(_d, _t, _b);
  const { x, y, z } = point;
  const dx = _d.x, dy = _d.y, dz = _d.z;
  const b = core.birth;
  const s = core.smoke;

  // The pop: one pale knot, open at once and gone in a fifth of a second.
  if (dust) {
    const popSize = 0.55 * k;
    s.begin(POP, 0.6, b, 0.2, popSize * 0.55, popSize, 9, 0, 0.45, SmokeMode.Lit);
    s.add(x, y, z, dx * 2.5 * k, dy * 2.5 * k, dz * 2.5 * k, rand(-1, 1));
    // The puff: dust blown on along the kick in a narrow cone, braked hard, each knot a few milliseconds after the last.
    for (let i = 0; i < KICK_BURST.dust; i++) {
      const grow = rand(0.7, 1.3);
      const a = rand(0, 6.2832);
      const cone = rand(0.05, 0.42);
      const ca = Math.cos(a) * cone, sa = Math.sin(a) * cone;
      const v = KICK_BURST.dustSpeed * k * rand(0.55, 1.3);
      const end = 0.6 * k * grow;
      s.begin(DUST[i % 3]!, 0.34 / (0.5 + grow * 0.5), b + i * 0.006, KICK_BURST.dustLife * rand(0.75, 1.25), end * 0.3, end, 7, 0.15, 0.55, SmokeMode.Lit);
      s.add(x, y, z, (dx + _t.x * ca + _b.x * sa) * v, (dy + _t.y * ca + _b.y * sa) * v, (dz + _t.z * ca + _b.z * sa) * v, rand(-1.2, 1.2));
    }
  }
  // The ring of air: a thin disc square to the kick, eased out to its radius in 0.12 s on normal kicks.
  // Under extreme slow-mo (0.01x flying-knee beat), run a real-time water-like refraction hoop paired with a
  // faint hairline edge ring: eases out over 0.35 s, holds and fades across 1.5 s (or over 0.3 s on F blink).
  const realRing = core.ctx.time.scale <= 0.1;
  const rx = x + dx * 0.1;
  const ry = y + dy * 0.1;
  const rz = z + dz * 0.1;
  const ringR = KICK_BURST.ringRadius * k;
  if (realRing) {
    // Peak refraction band in ShimmerLayer sits at rr = 0.84, so radius / 0.84 aligns its crest with ringR.
    core.realShimmer.heldHoop(
      rx, ry, rz, dx, dy, dz, ringR / 0.84,
      core.realNow, KICK_BURST.slowRingLife, KICK_BURST.slowRingExpand, KICK_BURST.slowRingRefract,
    );
    core.realWaves.add(
      rx, ry, rz, dx, dy, dz, SLOW_RING, KICK_BURST.slowRingAlpha,
      core.realNow, KICK_BURST.slowRingLife,
      ringR, KICK_BURST.slowRingBand, -KICK_BURST.slowRingExpand, 0.3,
    );
  } else {
    core.waves.add(
      rx, ry, rz, dx, dy, dz, RING, KICK_BURST.ringAlpha,
      now, KICK_BURST.ringLife,
      ringR, KICK_BURST.ringBand, 1, 0.3,
    );
  }
  // Grit: a few bits thrown on along the kick, falling to the floor.
  const grit = Math.ceil(KICK_BURST.grit * k);
  const floor = core.floorAt(x, y, z);
  const g = core.chips.begin('gem', GRIT, b, 0.9, -20, floor, 0.25, 0.5);
  for (let i = 0; i < grit; i++) {
    const a = rand(0, 6.2832);
    const side = rand(0.1, 0.45);
    const ca = Math.cos(a) * side, sa = Math.sin(a) * side;
    const v = KICK_BURST.gritSpeed * k * rand(0.6, 1.4);
    g.setLife(rand(0.5, 0.9));
    g.add(x, y, z, (dx + _t.x * ca + _b.x * sa) * v, (dy + _t.y * ca + _b.y * sa) * v + rand(0, 2), (dz + _t.z * ca + _b.z * sa) * v,
      rand(0.018, 0.04) * k, rand(-9, 9), rand(-9, 9), rand(-9, 9));
  }
  return true;
}
