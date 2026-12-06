import * as THREE from 'three';
import { rand } from '../../core/math';
import type { CharacterInstance, SeveredLimb } from '../../core/contracts';
import type { FxCore } from '../core';
import { OUTPUT_FRAG } from '../gpu/glsl';
import type { HoseStyle } from '../layers/hose';
import { hot } from '../layers/shared';
import { SmokeMode } from '../layers/smoke';

/**
 * Flying-knee flight trail (vapor contrail + subtle sonic shock rings + tiny grey smoke wisps).
 *
 * Driven per frame on world time (`ctx.time.dt`) for every body launched by a flying knee, lethal or not, on
 * every screen (host, solo, and co-op guests). Holds silently while the 1% flying-knee slow-mo freeze is active
 * (`time.scale <= holdScale`), begins emitting on release (or immediately on contact in co-op where there is no
 * slow-mo), and stops emitting when body speed falls below 10 m/s, on wall splat, or after 1.5 s of flight,
 * whichever happens first; already-drawn vapor fades naturally.
 *
 * Pooled with a hard cap of 8 simultaneous trails and zero hot-path allocations.
 */

/** Bone index of the upper torso (`B.chest` in characters/rig.ts). */
const CHEST_BONE = 2;

export const KNEE_TRAIL = {
  slots: 8,
  /** Enough ring-buffer capacity for 150 m/s over the full 0.85 s vaporLife (~128 m) with zero tail clipping. */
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
  /** Vapor point lifetime (s) — inside 0.6–0.9 s spec. */
  vaporLife: 0.85,
  /** Vapor ribbon width right behind the body (m) — inside 0.25–0.4 m spec. */
  vaporWidthStart: 0.36,
  /** Vapor ribbon width as a point finishes fading (m) — widens/softens slightly. */
  vaporWidthEnd: 0.56,
  /** Minimum world spacing between newly pushed vapor vertices (m). */
  minPointDist: 0.18,
  /** Subdivide a single high-speed frame step above this length (m) to keep Catmull-Rom smooth at 150 m/s. */
  maxStepPerPoint: 1.25,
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
const RING_START_FRAC = KNEE_TRAIL.ringStartDiameter / KNEE_TRAIL.ringEndDiameter;
const RING_END_RADIUS = KNEE_TRAIL.ringEndDiameter * 0.5;

const VAPOR_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uFogColor;
uniform vec3 uCore;
uniform vec3 uSheath;
uniform float uLife;
varying vec4 vS;
varying float vFog;

float kvHash21(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453123); }
float kvNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = kvHash21(i);
  float b = kvHash21(i + vec2(1.0, 0.0));
  float c = kvHash21(i + vec2(0.0, 1.0));
  float d = kvHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  float x = abs(vS.x);
  float k = clamp(vS.z / uLife, 0.0, 1.0);
  if (k >= 1.0) discard;

  // Multi-scale contrail turbulence locked to metres-along-path (vS.y), curling slowly in air.
  float n1 = kvNoise(vec2(vS.y * 0.55, vS.x * 1.45 + uTime * 0.18));
  float n2 = kvNoise(vec2(vS.y * 1.65 - uTime * 0.42, vS.x * 3.4 - uTime * 0.24));
  float n3 = kvNoise(vec2(vS.y * 3.6 + uTime * 0.22, vS.x * 5.2 + 1.7));
  float n = n1 * 0.52 + n2 * 0.33 + n3 * 0.15;

  // Wispy outer envelope widens and softens as it ages; edge ripples organically like condensed air.
  float edge = mix(0.84, 0.98, k) + (n - 0.5) * mix(0.32, 0.48, k);
  float feather = mix(0.38, 0.70, k);
  float sheath = 1.0 - smoothstep(max(edge - feather, 0.04), edge, x);
  if (sheath <= 0.004) discard;

  // Condensation core narrows/tapers with age and carries subtle internal wisps so it never reads as a solid rod.
  float coreW = mix(0.50, 0.16, k);
  float core = (1.0 - smoothstep(0.0, coreW, x + (0.5 - n) * 0.22)) * (0.78 + 0.34 * n);
  core = clamp(core, 0.0, 1.0);

  // Soften launch origin over the first 0.18 m so the tail never starts with a square edge.
  float originFade = smoothstep(0.0, 0.18, vS.y);
  // Hold clear readability through the first ~40% of its 0.85 s life, then dissipate smoothly.
  float lifeFade = (1.0 - smoothstep(0.06, 1.0, k)) * (1.0 - k * 0.22);
  float a = sheath * mix(0.42, 0.86, core) * lifeFade * originFade;
  // Break gently into curling wisps as it dissipates.
  a *= mix(0.88 + 0.20 * n, smoothstep(0.18, 0.64, n + 0.30 * (1.0 - k)), smoothstep(0.32, 1.0, k));
  if (a <= 0.004) discard;

  // Cold off-white condensation core framed by cool pale slate-blue outer mist: readable on dark floor & light wall.
  vec3 col = mix(uSheath, uCore, smoothstep(0.06, 0.88, core));
  // Strictly cold and below visible bloom -> zero glow/bloom.
  col = min(mix(col, uFogColor, vFog * 0.65), vec3(0.68));
  gl_FragColor = vec4(col * a, a);
  ${OUTPUT_FRAG}
}
`;

/** Metres across by age: 0.36 m at the body, widening gently to 0.58 m as it softens and fades. */
export function kneeVaporWidth(age: number): number {
  const k = Math.min(Math.max(age / KNEE_TRAIL.vaporLife, 0), 1);
  return KNEE_TRAIL.vaporWidthStart + (KNEE_TRAIL.vaporWidthEnd - KNEE_TRAIL.vaporWidthStart) * k ** 0.75;
}

export const KNEE_VAPOR_HOSE: HoseStyle = {
  name: 'fx.kneeVapor',
  fragment: VAPOR_FRAG,
  uniforms: {
    uCore: { value: new THREE.Vector3(0.58, 0.63, 0.68) },
    uSheath: { value: new THREE.Vector3(0.14, 0.20, 0.28) },
    uLife: { value: KNEE_TRAIL.vaporLife },
  },
  width: kneeVaporWidth,
  points: KNEE_TRAIL.slots * KNEE_TRAIL.pointsPerSlot,
};

export type KneeTrailStopReason = 'none' | 'speed' | 'splat' | 'timeout' | 'lost';

export interface KneeTrailStats {
  activeSlots: number;
  emittingSlots: number;
  totalStarted: number;
  totalStopped: number;
  totalRings: number;
  totalSmoke: number;
  /** Visible arc length (m) of the most recent active vapor trail (points with age < 92% of vaporLife). */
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
const _eye = new THREE.Vector3();

export class KneeTrailPool {
  private readonly slots: TrailSlot[];
  private readonly chain: Float32Array;
  private lastSlot: TrailSlot | null = null;
  private drew = false;
  private readonly statsOut: KneeTrailStats = {
    activeSlots: 0,
    emittingSlots: 0,
    totalStarted: 0,
    totalStopped: 0,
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
    this.chain = new Float32Array(KNEE_TRAIL.slots * KNEE_TRAIL.pointsPerSlot * 6);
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
    slot.tail = 0;
    slot.count = 0;
    if (this.readPos(slot, _here)) {
      slot.prev.copy(_here);
      slot.hasPrev = true;
    }
    this.lastSlot = slot;
    this.statsOut.totalStarted++;
  }

  /** Stops emission for `char` (e.g. on wall splat); already-drawn trail fades naturally. */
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
      s.count = 0;
      s.tail = 0;
    }
    this.lastSlot = null;
    if (this.drew) {
      this.core.vaporHose.clear();
      this.drew = false;
    }
  }

  /** Advances all slots on world time (`ctx.time.dt`) and rebuilds the pooled vapor ribbon. */
  update(): void {
    const ctx = this.core.ctx;
    const { dt, realDt, scale, paused } = ctx.time;
    const held = scale <= KNEE_TRAIL.holdScale;
    let totalPts = 0;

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

      if (s.state !== 'free' && s.count >= 2) {
        totalPts = this.packSlot(s, totalPts);
      }
    }

    if (totalPts > 0) {
      const m = ctx.render.camera.matrixWorld.elements;
      _eye.set(m[12]!, m[13]!, m[14]!);
      this.core.vaporHose.draw(this.chain, totalPts, _eye);
      this.drew = true;
    } else if (this.drew) {
      this.core.vaporHose.draw(this.chain, 0, _eye);
      this.drew = false;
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
      return;
    }
    if (dt > 0) this.advanceEmitting(s, dt, _here);
  }

  private tickEmitting(s: TrailSlot, dt: number): void {
    this.ageAndPrune(s, dt);
    if (!this.readPos(s, _here)) {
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
      s.state = 'fading';
      s.stopReason = 'timeout';
      return;
    }
    if (s.hasVel && speed < KNEE_TRAIL.stopSpeed) {
      s.state = 'fading';
      s.stopReason = 'speed';
      return;
    }

    if (stepLen > 1e-5) {
      const startFlown = s.flown;
      s.flown += stepLen;
      this.appendVaporPoints(s, s.prev, here, stepLen, startFlown, dt);
      this.emitShockRings(s, s.prev, here, stepLen, speed);
      this.emitSmokeWisps(s, s.prev, here, stepLen);
    }
    s.prev.copy(here);
  }

  private appendVaporPoints(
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
    if (stepLen > KNEE_TRAIL.maxStepPerPoint) {
      const segs = Math.min(6, Math.ceil(stepLen / KNEE_TRAIL.maxStepPerPoint));
      for (let k = 1; k <= segs; k++) {
        const t = k / segs;
        this.pushPoint(
          s,
          from.x + (to.x - from.x) * t,
          from.y + (to.y - from.y) * t,
          from.z + (to.z - from.z) * t,
          dt * (1 - t),
          startFlown + stepLen * t,
        );
      }
      return;
    }
    const lastIdx = (s.tail + s.count - 1) % KNEE_TRAIL.pointsPerSlot;
    const dx = to.x - s.px[lastIdx]!;
    const dy = to.y - s.py[lastIdx]!;
    const dz = to.z - s.pz[lastIdx]!;
    if (dx * dx + dy * dy + dz * dz >= KNEE_TRAIL.minPointDist * KNEE_TRAIL.minPointDist || s.count < 2) {
      this.pushPoint(s, to.x, to.y, to.z, 0, startFlown + stepLen);
    } else {
      // Keep the leading tip glued to the torso on high-Hz frames without spending extra ring slots.
      s.px[lastIdx] = to.x;
      s.py[lastIdx] = to.y;
      s.pz[lastIdx] = to.z;
      s.pAge[lastIdx] = 0;
      s.pDist[lastIdx] = startFlown + stepLen;
    }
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
    // Keep one anchor past vaporLife while the next point is still alive so the fading tail never pops abruptly.
    while (s.count > 1) {
      const nextIdx = (s.tail + 1) % cap;
      if (s.pAge[nextIdx]! < KNEE_TRAIL.vaporLife) break;
      s.tail = nextIdx;
      s.count--;
    }
    if (s.count === 1 && s.pAge[s.tail]! >= KNEE_TRAIL.vaporLife) {
      s.count = 0;
    }
  }

  /** Packs one slot newest-first into `this.chain` (6 floats/point: x, y, z, age, dist, breakFlag). */
  private packSlot(s: TrailSlot, offsetPts: number): number {
    const cap = KNEE_TRAIL.pointsPerSlot;
    const chain = this.chain;
    let outPts = offsetPts;
    for (let k = s.count - 1; k >= 0; k--) {
      const idx = (s.tail + k) % cap;
      const o = outPts * 6;
      chain[o] = s.px[idx]!;
      chain[o + 1] = s.py[idx]!;
      chain[o + 2] = s.pz[idx]!;
      chain[o + 3] = s.pAge[idx]!;
      chain[o + 4] = s.pDist[idx]!;
      chain[o + 5] = k === s.count - 1 ? 1 : 0;
      outPts++;
    }
    return outPts;
  }

  private measureVisibleLength(s: TrailSlot): number {
    if (s.state === 'free' || s.count < 2) return 0;
    const cap = KNEE_TRAIL.pointsPerSlot;
    const visAge = KNEE_TRAIL.vaporLife * 0.92;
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
