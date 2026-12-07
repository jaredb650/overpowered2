import * as THREE from 'three';
import { rand } from '../../core/math';
import type { CharacterInstance, SeveredLimb } from '../../core/contracts';
import type { FxCore } from '../core';
import { hot } from '../layers/shared';
import { SmokeMode } from '../layers/smoke';
import { SUPERSONIC } from './supersonic';

/**
 * Flying-knee supersonic body trail (long-barrel `scoutLong` bolt + torn air wake + `ShimmerLayer.tube` air bending,
 * plus subtle sonic shock rings and tiny grey smoke wisps).
 *
 * Driven per frame on world time (`ctx.time.dt`) for every body launched by a flying knee, lethal or not, on
 * every screen (host, solo, and co-op guests). Holds silently while the 1% flying-knee slow-mo freeze is active
 * (`time.scale <= holdScale`), begins emitting on release (or immediately on contact in co-op where there is no
 * slow-mo), and stops emitting when body speed falls below 10 m/s, on first hard impact, or after 1.5 s of flight,
 * whichever happens first; already-emitted torn wake, shimmer, rings, and smoke fade naturally on the GPU.
 *
 * Reuses the exact `SUPERSONIC.scoutLong` layers (`LineLayer.bolt`, `VaporLayer.add`, `ShimmerLayer.tube`) scaled up
 * for a ~0.3–0.5 m human body at 150 m/s:
 * - Bright flickering bolt + hot nose riding ON his pelvis/torso every frame, tracing his actual curved path.
 * - Chained torn air wake (`VaporLayer`) trailing behind along the curved path: brief warm heat chase right behind
 *   the body, cooling into cold grey torn vapour that widens, wanders in waves, rises, breaks up, and clears tail-to-head.
 * - Air-bending `ShimmerLayer.tube` along the same curved chords.
 *
 * Pooled with a hard cap of 8 simultaneous trails and zero hot-path allocations.
 */

/** Bone index of the upper torso (`B.chest` in characters/rig.ts). */
const CHEST_BONE = 2;

export const KNEE_TRAIL = {
  slots: 8,
  /** Path history ring-buffer capacity per slot for curved-path bolt sampling and visible length tracking. */
  pointsPerSlot: 192,
  /** World time scale at or below which we are in the 1% slow-mo hold (do not emit). */
  holdScale: 0.05,
  /** Real-time safety timeout for a waiting slot if slow-mo never releases (s). */
  waitTimeout: 5.0,
  /** Stop emitting once smoothed body speed drops below this (m/s). */
  stopSpeed: 10,
  /** Hard emission cap on world flight time (s). */
  maxFlight: 1.5,
  /** Grace window before a zero-displacement substep frame can stop emission (s). */
  substepGrace: 0.05,
  /** Torn air wake lifetime per point (s) — slightly longer than `scoutLong` (0.55 s) for a 150 m/s human body. */
  vaporLinger: 0.72,
  /** Fresh wake half-width (m) — blooms ~3x as it ages and breaks up (~0.3–0.5 m body read). */
  vaporWidth: 0.18,
  /** Cross-track wave wander at full age (m) — gentle organic curling drift matching `scoutLong` without corkscrewing. */
  vaporWander: 0.13,
  /** Torn air wake base opacity (scaled from `scoutLong`'s 0.45). */
  vaporAlpha: 0.50,
  /** Minimum world chord length (m) before flushing a chained vapor + shimmer segment along the curved path. */
  segmentStep: 1.5,
  /** Maximum elapsed world time (s) before flushing a pending vapor + shimmer chord. */
  segmentMaxDt: 0.05,
  /** Minimum world spacing between recorded curved-path samples (m). */
  minPointDist: 0.18,
  /** Body-riding bright bolt half-width at the head (m) -> ~0.32 m across tapering smoothly down the tail. */
  boltWidth: 0.16,
  /** Bolt tail length per m/s of body speed (~16.5 m at 150 m/s, shortening cleanly as the body slows). */
  boltLengthPerSpeed: 0.11,
  boltLengthMin: 2.5,
  boltLengthMax: 18.0,
  boltMinPx: 1.4,
  /** Hot nose riding right on his torso/pelvis (m half-width -> ~0.46 m across). */
  noseWidth: 0.23,
  noseLengthPerSpeed: 0.018,
  noseLengthMin: 0.8,
  noseLengthMax: 2.8,
  noseMinPx: 2.0,
  /** Air-bending shimmer tube radius (m) along the path (~0.48 m sleeve wrapping the body wake). */
  shimmerRadius: 0.24,
  /** Air-bending shimmer linger per point (s). */
  shimmerLinger: 0.38,
  /** Air-bending shimmer refraction strength (scaled inversely with radius so metres = r * strength stays subtle like scoutLong). */
  shimmerStrength: 0.20,
  /** Minimum smoothed speed to spawn subtle sonic shock rings (m/s). */
  ringMinSpeed: 30,
  /** Minimum travel distance between sonic shock rings at low supersonic speeds (m). */
  ringEvery: 3.5,
  /** Target world-time interval between sonic rings (s) so the max 5 spread across the flight at 150 m/s (~16.5 m apart). */
  ringTimeStep: 0.11,
  /** Maximum sonic shock rings per flight. */
  ringMax: 5,
  /** Sonic ring diameter at birth (m). */
  ringStartDiameter: 0.4,
  /** Sonic ring diameter at end of expansion (m). */
  ringEndDiameter: 1.6,
  /** Sonic ring lifetime (s). */
  ringLife: 0.20,
  /** Sonic ring peak opacity (<= 0.35 spec). */
  ringPeakOpacity: 0.28,
  /** Travel distance between tiny smoke wisps (m) — ~3 per metre. */
  smokeEvery: 0.34,
  /** Cap smoke wisps spawned per frame per slot (2.5 m / 0.34 = 7.4 wisps/frame at 150 m/s, 60 Hz). */
  smokeMaxPerFrame: 10,
  /** Smoke wisp peak opacity (<= 0.25 spec). */
  smokePeakOpacity: 0.22,
  smokeOpacityMin: 0.17,
  smokeLifeMin: 0.90,
  smokeLifeMax: 1.15,
  /** Smoke half-width at birth (m) -> ~0.11–0.15 m across. */
  smokeSize0Min: 0.055,
  smokeSize0Max: 0.075,
  /** Smoke half-width at death (m) -> ~0.19–0.25 m across. */
  smokeSize1Min: 0.095,
  smokeSize1Max: 0.125,
} as const;

/** Distance (m) between consecutive sonic rings at `speed` (m/s): spreads the max 5 across the flight instead of bunching. */
export function kneeRingSpacing(speed: number): number {
  return Math.max(KNEE_TRAIL.ringEvery, speed * KNEE_TRAIL.ringTimeStep);
}

const VEL_SMOOTH = 0.5;
const RING_COLOR = hot(0xc6dcf0, 0.50);
const SMOKE_COLOR = hot(0x7c8b9c, 0.42);
/** Warm chase glow behind the body-riding bolt, scaled from `scoutLong`'s needle-thin `heat` so a 0.3–0.5 m body wake cools fast into torn grey air. */
const VAPOR_HEAT = hot(0xffe8c8, 0.55);
const RING_START_FRAC = KNEE_TRAIL.ringStartDiameter / KNEE_TRAIL.ringEndDiameter;
const RING_END_RADIUS = KNEE_TRAIL.ringEndDiameter * 0.5;
/** One-frame bolt hold epsilon (1 ms): float32-safe for hour-long sessions, visible on pause, expired on the very next world tick (even in 4x slow-mo). */
const BOLT_FRAME_EPS = 1e-3;

export type KneeTrailStopReason = 'none' | 'speed' | 'splat' | 'timeout' | 'lost';

export interface KneeTrailStats {
  activeSlots: number;
  emittingSlots: number;
  totalStarted: number;
  totalStopped: number;
  totalBolts: number;
  totalVaporSegments: number;
  totalShimmerTubes: number;
  totalRings: number;
  totalSmoke: number;
  /** Visible arc length (m) of the most recent active wake (points with age < 92% of vaporLinger). */
  visibleLength: number;
  /** Peak smoothed speed (m/s) seen on the most recent trail. */
  peakSpeed: number;
  /** World-time flight duration (s) of the most recent trail. */
  lastFlightAge: number;
  /** Sonic rings emitted on the most recent trail. */
  lastRings: number;
  /** Why the most recent trail stopped emitting. */
  lastStopReason: KneeTrailStopReason;
}

type SlotState = 'free' | 'waiting' | 'emitting' | 'fading';

interface TrailSlot {
  state: SlotState;
  char: CharacterInstance | null;
  limb: SeveredLimb | null;
  waitAge: number;
  flightAge: number;
  flown: number;
  peakSpeed: number;
  ringPhase: number;
  rings: number;
  smokeAccum: number;
  hasPrev: boolean;
  hasVel: boolean;
  stopReason: KneeTrailStopReason;
  seed: number;
  segBirth: number;
  segS: number;
  segIndex: number;
  hasSeg: boolean;
  readonly segStart: THREE.Vector3;
  readonly prev: THREE.Vector3;
  readonly vel: THREE.Vector3;
  readonly px: Float32Array;
  readonly py: Float32Array;
  readonly pz: Float32Array;
  readonly pAge: Float32Array;
  readonly pDist: Float32Array;
  tail: number;
  count: number;
}

function makeSlot(): TrailSlot {
  const cap = KNEE_TRAIL.pointsPerSlot;
  return {
    state: 'free',
    char: null,
    limb: null,
    waitAge: 0,
    flightAge: 0,
    flown: 0,
    peakSpeed: 0,
    ringPhase: 0,
    rings: 0,
    smokeAccum: 0,
    hasPrev: false,
    hasVel: false,
    stopReason: 'none',
    seed: 0,
    segBirth: 0,
    segS: 0,
    segIndex: 0,
    hasSeg: false,
    segStart: new THREE.Vector3(),
    prev: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    px: new Float32Array(cap),
    py: new Float32Array(cap),
    pz: new Float32Array(cap),
    pAge: new Float32Array(cap),
    pDist: new Float32Array(cap),
    tail: 0,
    count: 0,
  };
}

const _here = new THREE.Vector3();
const _step = new THREE.Vector3();
const _boltTail = new THREE.Vector3();
const _noseTail = new THREE.Vector3();

export class KneeTrailPool {
  private readonly slots: TrailSlot[];
  private lastSlot: TrailSlot | null = null;
  private readonly statsOut: KneeTrailStats = {
    activeSlots: 0,
    emittingSlots: 0,
    totalStarted: 0,
    totalStopped: 0,
    totalBolts: 0,
    totalVaporSegments: 0,
    totalShimmerTubes: 0,
    totalRings: 0,
    totalSmoke: 0,
    visibleLength: 0,
    peakSpeed: 0,
    lastFlightAge: 0,
    lastRings: 0,
    lastStopReason: 'none',
  };

  constructor(private readonly core: FxCore) {
    this.slots = Array.from({ length: KNEE_TRAIL.slots }, makeSlot);
  }

  /** Registers a body just struck by a flying knee. Waits silently through any 1% slow-mo hold. */
  start(char: CharacterInstance): void {
    const slot = this.pickSlot(char);
    if (slot.char === char && (slot.state === 'waiting' || (slot.state === 'emitting' && slot.flightAge < 0.25))) {
      return;
    }
    slot.state = 'waiting';
    slot.char = char;
    slot.limb = null;
    slot.waitAge = 0;
    slot.flightAge = 0;
    slot.flown = 0;
    slot.peakSpeed = 0;
    // Offset first ring 0.45 spacings downrange (~7.4 m at 150 m/s) so it reads cleanly past the contact kickBurst ring.
    slot.ringPhase = 0.55;
    slot.rings = 0;
    slot.smokeAccum = 0;
    slot.hasPrev = false;
    slot.hasVel = false;
    slot.stopReason = 'none';
    slot.seed = Math.random() * 100;
    slot.segBirth = this.core.now;
    slot.segS = 0;
    slot.segIndex = 0;
    slot.hasSeg = false;
    slot.tail = 0;
    slot.count = 0;
    if (this.readPos(slot, _here)) {
      slot.prev.copy(_here);
      slot.hasPrev = true;
    }
    this.lastSlot = slot;
    this.statsOut.totalStarted++;
  }

  /** Stops emission for `char` (e.g. on wall/ground impact); already-emitted torn wake fades naturally on the GPU. */
  stop(char: CharacterInstance): void {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (s.char !== char) continue;
      if (s.state === 'waiting') {
        s.state = 'free';
        s.char = null;
        s.limb = null;
        s.stopReason = 'splat';
        this.statsOut.totalStopped++;
      } else if (s.state === 'emitting') {
        this.flushWakeChord(s, s.prev, this.core.now, true);
        s.state = 'fading';
        s.stopReason = 'splat';
        this.statsOut.totalStopped++;
      }
    }
  }

  /** Mid-flight waist split (`gore:limb` with chest bone in mask): keep following the severed upper torso. */
  onLimb(char: CharacterInstance, limb: SeveredLimb, mask: Uint8Array): void {
    if (mask[CHEST_BONE] !== 1) return;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (s.char !== char || (s.state !== 'waiting' && s.state !== 'emitting')) continue;
      s.limb = limb;
    }
  }

  clear(): void {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      s.state = 'free';
      s.char = null;
      s.limb = null;
      s.hasSeg = false;
      s.count = 0;
      s.tail = 0;
    }
    this.lastSlot = null;
  }

  /** Advances all slots on world time (`ctx.time.dt`) and emits `scoutLong` bolt + torn wake + shimmer + rings + smoke. */
  update(): void {
    const ctx = this.core.ctx;
    const { dt, realDt, scale, paused } = ctx.time;
    const held = scale <= KNEE_TRAIL.holdScale;

    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (s.state === 'free') continue;

      if (!paused) {
        if (s.state === 'waiting') {
          this.tickWaiting(s, dt, realDt, held);
        } else if (s.state === 'emitting') {
          if (dt > 0) this.tickEmitting(s, dt);
        } else if (s.state === 'fading') {
          if (dt > 0) {
            this.ageAndPrune(s, dt);
            if (s.count < 2) {
              s.state = 'free';
              s.char = null;
              s.limb = null;
            }
          }
        }
      }
    }
  }

  /** Debug & test readout. Mutates and returns a single reusable object (zero allocations). */
  stats(): KneeTrailStats {
    let active = 0;
    let emitting = 0;
    for (let i = 0; i < this.slots.length; i++) {
      const st = this.slots[i]!.state;
      if (st !== 'free') active++;
      if (st === 'emitting') emitting++;
    }
    const out = this.statsOut;
    out.activeSlots = active;
    out.emittingSlots = emitting;
    const last = this.lastSlot;
    if (last) {
      out.visibleLength = this.measureVisibleLength(last);
      out.peakSpeed = last.peakSpeed;
      out.lastFlightAge = last.flightAge;
      out.lastRings = last.rings;
      out.lastStopReason = last.stopReason;
    } else {
      out.visibleLength = 0;
      out.peakSpeed = 0;
      out.lastFlightAge = 0;
      out.lastRings = 0;
      out.lastStopReason = 'none';
    }
    return out;
  }

  // -------------------------------------------------------------------------------------------

  private tickWaiting(s: TrailSlot, dt: number, realDt: number, held: boolean): void {
    s.waitAge += realDt;
    if (!this.readPos(s, _here)) {
      if (s.waitAge >= KNEE_TRAIL.waitTimeout) {
        s.state = 'free';
        s.char = null;
        s.limb = null;
        s.stopReason = 'lost';
      }
      return;
    }
    if (held) {
      // Still inside the 1% freeze: keep anchor pinned to body, emit nothing.
      s.prev.copy(_here);
      s.hasPrev = true;
      if (s.waitAge >= KNEE_TRAIL.waitTimeout) {
        s.state = 'free';
        s.char = null;
        s.limb = null;
        s.stopReason = 'timeout';
      }
      return;
    }
    // Slow-mo released (or co-op where there is no slow-mo): begin emitting immediately.
    s.state = 'emitting';
    if (!s.hasPrev) {
      s.prev.copy(_here);
      s.hasPrev = true;
      s.segStart.copy(_here);
      s.segBirth = this.core.now;
      s.hasSeg = true;
      return;
    }
    s.segStart.copy(s.prev);
    s.segBirth = Math.max(0, this.core.now - dt);
    s.hasSeg = true;
    if (dt > 0) this.advanceEmitting(s, dt, _here);
  }

  private tickEmitting(s: TrailSlot, dt: number): void {
    this.ageAndPrune(s, dt);
    if (!this.readPos(s, _here)) {
      this.flushWakeChord(s, s.prev, this.core.now, true);
      s.state = 'fading';
      s.stopReason = 'lost';
      return;
    }
    this.advanceEmitting(s, dt, _here);
  }

  private advanceEmitting(s: TrailSlot, dt: number, here: THREE.Vector3): void {
    s.flightAge += dt;
    _step.subVectors(here, s.prev);
    const stepLen = _step.length();

    // On >60 Hz displays, a single frame can have 0 physics substeps right at release; allow brief grace when step === 0.
    if (stepLen >= 1e-5 || s.flightAge >= KNEE_TRAIL.substepGrace) {
      const invDt = 1 / dt;
      const vx = _step.x * invDt;
      const vy = _step.y * invDt;
      const vz = _step.z * invDt;
      if (s.hasVel) {
        s.vel.x += (vx - s.vel.x) * VEL_SMOOTH;
        s.vel.y += (vy - s.vel.y) * VEL_SMOOTH;
        s.vel.z += (vz - s.vel.z) * VEL_SMOOTH;
      } else {
        s.vel.set(vx, vy, vz);
        s.hasVel = true;
      }
    }

    const speed = s.hasVel ? s.vel.length() : 0;
    if (speed > s.peakSpeed) s.peakSpeed = speed;

    // Stop rules: speed < 10 m/s or flight time >= 1.5 s.
    if (s.flightAge >= KNEE_TRAIL.maxFlight) {
      this.flushWakeChord(s, here, this.core.now, true);
      s.state = 'fading';
      s.stopReason = 'timeout';
      return;
    }
    if (s.hasVel && speed < KNEE_TRAIL.stopSpeed) {
      this.flushWakeChord(s, here, this.core.now, true);
      s.state = 'fading';
      s.stopReason = 'speed';
      return;
    }

    if (stepLen > 1e-5) {
      const startFlown = s.flown;
      s.flown += stepLen;
      this.recordPathPoint(s, s.prev, here, stepLen, startFlown, dt);
      this.emitBodyBolt(s, here, speed);
      this.flushWakeChord(s, here, this.core.now, false);
      this.emitShockRings(s, s.prev, here, stepLen, speed);
      this.emitSmokeWisps(s, s.prev, here, stepLen);
    }
    s.prev.copy(here);
  }

  /**
   * Emits the `scoutLong` bright flickering bolt + hot nose riding directly ON his body (pelvis/torso),
   * tracing backward along his actual curved path. Lives for this frame only (`BOLT_FRAME_EPS`) so consecutive
   * frames never stack into a solid bar while remaining frozen cleanly on pause.
   */
  private emitBodyBolt(s: TrailSlot, here: THREE.Vector3, speed: number): void {
    if (s.flown < 0.15 || s.count < 2) return;
    const f = SUPERSONIC.scoutLong;
    const now = this.core.now;
    const spd = Math.max(speed, 10);

    const boltLen = Math.min(
      s.flown,
      Math.max(KNEE_TRAIL.boltLengthMin, Math.min(KNEE_TRAIL.boltLengthMax, spd * KNEE_TRAIL.boltLengthPerSpeed)),
    );
    if (this.sampleBack(s, boltLen, _boltTail)) {
      const dist = _boltTail.distanceTo(here);
      if (dist > 0.05) {
        const travel = dist / spd;
        this.core.lines.bolt(
          _boltTail, here, f.bolt.color, KNEE_TRAIL.boltWidth, now - travel,
          spd, dist, f.bolt.core, KNEE_TRAIL.boltMinPx, travel + BOLT_FRAME_EPS,
        );
        this.statsOut.totalBolts++;
      }
    }

    const noseLen = Math.min(
      s.flown,
      Math.max(KNEE_TRAIL.noseLengthMin, Math.min(KNEE_TRAIL.noseLengthMax, spd * KNEE_TRAIL.noseLengthPerSpeed)),
    );
    if (this.sampleBack(s, noseLen, _noseTail)) {
      const dist = _noseTail.distanceTo(here);
      if (dist > 0.05) {
        const travel = dist / spd;
        this.core.lines.bolt(
          _noseTail, here, f.nose.color, KNEE_TRAIL.noseWidth, now - travel,
          spd, dist, f.nose.core, KNEE_TRAIL.noseMinPx, travel + BOLT_FRAME_EPS,
        );
      }
    }
  }

  /**
   * Emits chained `VaporLayer` torn air wake + `ShimmerLayer.tube` refraction chords along the actual curved body path.
   * Uses `sOffset = s.segS + 0.001` so `VaporLayer` keeps wave/noise continuity across chords with zero segment seams.
   */
  private flushWakeChord(s: TrailSlot, to: THREE.Vector3, now: number, force: boolean): void {
    if (!s.hasSeg) {
      s.segStart.copy(to);
      s.segBirth = now;
      s.hasSeg = true;
      return;
    }
    const segDist = s.segStart.distanceTo(to);
    const segDt = now - s.segBirth;
    if (!force && segDist < KNEE_TRAIL.segmentStep && segDt < KNEE_TRAIL.segmentMaxDt) return;
    if (segDist < 0.2) return;

    const f = SUPERSONIC.scoutLong;
    const segSpeed = Math.max(segDist / Math.max(segDt, 1e-4), 1);
    const birth = Math.max(0, s.segBirth);
    this.core.vapor.add(
      s.segStart, to, birth, segSpeed, KNEE_TRAIL.vaporLinger,
      f.vapor.color, KNEE_TRAIL.vaporAlpha, KNEE_TRAIL.vaporWidth, KNEE_TRAIL.vaporWander,
      VAPOR_HEAT, s.seed, s.segS + 0.001,
    );
    this.statsOut.totalVaporSegments++;

    this.core.shimmer.tube(
      s.segStart.x, s.segStart.y, s.segStart.z,
      to.x, to.y, to.z,
      KNEE_TRAIL.shimmerRadius, birth, segSpeed, KNEE_TRAIL.shimmerLinger,
      KNEE_TRAIL.shimmerStrength, s.segIndex === 0 ? 0 : 1,
    );
    this.statsOut.totalShimmerTubes++;

    s.segStart.copy(to);
    s.segBirth = now;
    s.segS += segDist;
    s.segIndex++;
  }

  private recordPathPoint(
    s: TrailSlot,
    from: THREE.Vector3,
    to: THREE.Vector3,
    stepLen: number,
    startFlown: number,
    dt: number,
  ): void {
    if (s.count === 0) {
      this.pushPoint(s, from.x, from.y, from.z, Math.min(dt, 0.05), startFlown);
    }
    const lastIdx = (s.tail + s.count - 1) % KNEE_TRAIL.pointsPerSlot;
    const dx = to.x - s.px[lastIdx]!;
    const dy = to.y - s.py[lastIdx]!;
    const dz = to.z - s.pz[lastIdx]!;
    if (dx * dx + dy * dy + dz * dz >= KNEE_TRAIL.minPointDist * KNEE_TRAIL.minPointDist || s.count < 2) {
      this.pushPoint(s, to.x, to.y, to.z, 0, startFlown + stepLen);
    } else {
      s.px[lastIdx] = to.x;
      s.py[lastIdx] = to.y;
      s.pz[lastIdx] = to.z;
      s.pAge[lastIdx] = 0;
      s.pDist[lastIdx] = startFlown + stepLen;
    }
  }

  /** Samples the recorded curved body path `distBack` metres behind the latest point into `out`. */
  private sampleBack(s: TrailSlot, distBack: number, out: THREE.Vector3): boolean {
    if (s.count < 2) return false;
    const cap = KNEE_TRAIL.pointsPerSlot;
    const headIdx = (s.tail + s.count - 1) % cap;
    const targetDist = s.pDist[headIdx]! - distBack;
    for (let k = s.count - 1; k >= 1; k--) {
      const b = (s.tail + k) % cap;
      const a = (s.tail + k - 1) % cap;
      const da = s.pDist[a]!;
      const db = s.pDist[b]!;
      if (da <= targetDist || k === 1) {
        const span = db - da;
        const t = span > 1e-5 ? Math.min(1, Math.max(0, (targetDist - da) / span)) : 0;
        out.set(
          s.px[a]! + (s.px[b]! - s.px[a]!) * t,
          s.py[a]! + (s.py[b]! - s.py[a]!) * t,
          s.pz[a]! + (s.pz[b]! - s.pz[a]!) * t,
        );
        return true;
      }
    }
    return false;
  }

  private emitShockRings(
    s: TrailSlot,
    from: THREE.Vector3,
    to: THREE.Vector3,
    stepLen: number,
    speed: number,
  ): void {
    if (speed <= KNEE_TRAIL.ringMinSpeed || s.rings >= KNEE_TRAIL.ringMax) return;
    const spacing = kneeRingSpacing(speed);
    s.ringPhase += stepLen / spacing;
    const nx = (to.x - from.x) / stepLen;
    const ny = (to.y - from.y) / stepLen;
    const nz = (to.z - from.z) / stepLen;
    const now = this.core.now;

    while (s.ringPhase >= 1 && s.rings < KNEE_TRAIL.ringMax) {
      s.ringPhase -= 1;
      const distBack = s.ringPhase * spacing;
      const t = stepLen > 1e-5 ? Math.min(1, Math.max(0, 1 - distBack / stepLen)) : 1;
      const rx = from.x + (to.x - from.x) * t;
      const ry = from.y + (to.y - from.y) * t;
      const rz = from.z + (to.z - from.z) * t;
      // Soft translucent Gaussian sonic ring (whiten < 0 encodes startFrac -> 0.4 m to 1.6 m across in 0.2 s).
      this.core.waves.add(
        rx, ry, rz, nx, ny, nz,
        RING_COLOR, KNEE_TRAIL.ringPeakOpacity,
        now, KNEE_TRAIL.ringLife,
        RING_END_RADIUS, 0.14, 1, -RING_START_FRAC,
      );
      // Paired subtle air-refraction hoop perpendicular to flight direction so it reads cleanly against light walls too.
      this.core.shimmer.hoop(rx, ry, rz, nx, ny, nz, RING_END_RADIUS * 1.04, now, KNEE_TRAIL.ringLife, 0.52);
      s.rings++;
      this.statsOut.totalRings++;
    }
  }

  private emitSmokeWisps(
    s: TrailSlot,
    from: THREE.Vector3,
    to: THREE.Vector3,
    stepLen: number,
  ): void {
    s.smokeAccum += stepLen;
    let spawned = 0;
    const smoke = this.core.smoke;
    const birth = this.core.birth;
    const driftVx = s.vel.x * 0.04;
    const driftVy = s.vel.y * 0.04;
    const driftVz = s.vel.z * 0.04;

    while (s.smokeAccum >= KNEE_TRAIL.smokeEvery && spawned < KNEE_TRAIL.smokeMaxPerFrame) {
      s.smokeAccum -= KNEE_TRAIL.smokeEvery;
      const t = Math.min(1, Math.max(0, 1 - s.smokeAccum / stepLen));
      const sx = from.x + (to.x - from.x) * t + rand(-0.10, 0.10);
      const sy = from.y + (to.y - from.y) * t + rand(-0.08, 0.08);
      const sz = from.z + (to.z - from.z) * t + rand(-0.10, 0.10);
      const alpha = rand(KNEE_TRAIL.smokeOpacityMin, KNEE_TRAIL.smokePeakOpacity);
      const life = rand(KNEE_TRAIL.smokeLifeMin, KNEE_TRAIL.smokeLifeMax);
      const s0 = rand(KNEE_TRAIL.smokeSize0Min, KNEE_TRAIL.smokeSize0Max);
      const s1 = rand(KNEE_TRAIL.smokeSize1Min, KNEE_TRAIL.smokeSize1Max);
      smoke
        .begin(SMOKE_COLOR, alpha, birth, life, s0, s1, 3.2, 0.18, 0.62, SmokeMode.Lit)
        .add(sx, sy, sz, driftVx + rand(-0.45, 0.45), driftVy + rand(-0.25, 0.45), driftVz + rand(-0.45, 0.45), rand(-1.4, 1.4));
      spawned++;
      this.statsOut.totalSmoke++;
    }
    if (s.smokeAccum >= KNEE_TRAIL.smokeEvery) s.smokeAccum %= KNEE_TRAIL.smokeEvery;
  }

  private pushPoint(s: TrailSlot, x: number, y: number, z: number, age: number, dist: number): void {
    const cap = KNEE_TRAIL.pointsPerSlot;
    if (s.count >= cap) {
      s.tail = (s.tail + 1) % cap;
      s.count--;
    }
    const idx = (s.tail + s.count) % cap;
    s.px[idx] = x;
    s.py[idx] = y;
    s.pz[idx] = z;
    s.pAge[idx] = age;
    s.pDist[idx] = dist;
    s.count++;
  }

  private ageAndPrune(s: TrailSlot, dt: number): void {
    const cap = KNEE_TRAIL.pointsPerSlot;
    for (let k = 0; k < s.count; k++) {
      const idx = (s.tail + k) % cap;
      s.pAge[idx]! += dt;
    }
    while (s.count > 1) {
      const nextIdx = (s.tail + 1) % cap;
      if (s.pAge[nextIdx]! < KNEE_TRAIL.vaporLinger) break;
      s.tail = nextIdx;
      s.count--;
    }
    if (s.count === 1 && s.pAge[s.tail]! >= KNEE_TRAIL.vaporLinger) {
      s.count = 0;
    }
  }

  private measureVisibleLength(s: TrailSlot): number {
    if (s.state === 'free' || s.count < 2) return 0;
    const cap = KNEE_TRAIL.pointsPerSlot;
    const visAge = KNEE_TRAIL.vaporLinger * 0.92;
    let len = 0;
    for (let k = 1; k < s.count; k++) {
      const a = (s.tail + k - 1) % cap;
      const b = (s.tail + k) % cap;
      if (s.pAge[a]! >= visAge && s.pAge[b]! >= visAge) continue;
      len += Math.hypot(
        s.px[b]! - s.px[a]!,
        s.py[b]! - s.py[a]!,
        s.pz[b]! - s.pz[a]!,
      );
    }
    return len;
  }

  private readPos(s: TrailSlot, out: THREE.Vector3): boolean {
    if (s.limb) {
      if (!s.limb.root || s.limb.root.parent === null) return false;
      out.copy(s.limb.root.position);
      return true;
    }
    if (!s.char) return false;
    const gore = this.core.ctx.gore;
    if (gore?.centerOf?.(s.char, out)) return true;
    // Before ragdoll/knockdown sync on the very first contact frame, fall back to root + standing pelvis height.
    if (s.state === 'waiting' && s.char.root) {
      out.copy(s.char.root.position);
      out.y += 1.0;
      return true;
    }
    return false;
  }

  private pickSlot(char: CharacterInstance): TrailSlot {
    let free: TrailSlot | null = null;
    let bestFading: TrailSlot | null = null;
    let oldestActive: TrailSlot = this.slots[0]!;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]!;
      if (s.state !== 'free' && s.char === char) return s;
      if (s.state === 'free' && !free) free = s;
      if (s.state === 'fading' && (!bestFading || s.count < bestFading.count)) bestFading = s;
      if (s.flightAge + s.waitAge > oldestActive.flightAge + oldestActive.waitAge) oldestActive = s;
    }
    return free ?? bestFading ?? oldestActive;
  }
}
