/**
 * 21-bone procedural quadruped animator for the Graft-Hound (`houndRig`).
 *
 * Drives `THREE.Bone` quaternions & root pelvis offset on a `HoundBone` skeleton:
 * - Speed-blended gaits: `walk` (< 2 m/s), `lope` (2-6 m/s), `gallop` (> 6 m/s with ±0.3 rad
 *   antiphase `spine` / `chest` flexion and paired hind landings).
 * - Strict hinge-limit enforcement matching `houndRig` in `src/characters/rig.ts`:
 *   - Forelimb elbows (`lowerFL`/`lowerFR`) bend backward on +X within `[0, 2.2]` rad.
 *   - Hind stifles (`shinBL`/`shinBR`) bend on X within `[-2.2, 0]` rad.
 *   - Hind hocks (`hockBL`/`hockBR`) bend on X within `[0, 1.8]` rad (never straightening past 0).
 *   - Jaw (`jaw`) hinges on X within `[0, 0.9]` rad.
 * - Named actions with timing marks: `lungeLow` (0.9 s; `launch` 0.25, `bite` 0.8),
 *   `vaultCover`, `biteHold` (5 Hz ±0.4 rad head shake), `flinchSkid`, `howlIdle`,
 *   `deathTumble`, `deathDrop`.
 * - Severed-limb adaptation:
 *   - 1 forelimb missing -> low three-legged lope (`three_legged`).
 *   - Both forelimbs missing -> hind-leg chest push (`chest_push`).
 *
 * Reference: `docs/notes/sump-models.md` §3.2, `src/characters/rig.ts` (`HoundBone`, `houndRig`).
 */
import * as THREE from 'three';
import type { AnimAction, CharacterAnimation, LocomotionInput } from '../../../core/contracts';
import { HoundBone as H, houndRig } from '../../../characters/rig';
import type { GetUpKind } from '../../../characters/animation/getUp';
import { BodyImpact, rootYaw } from '../../../characters/animation/impact';

export type HoundGait = 'idle' | 'walk' | 'lope' | 'gallop';

export type HoundAction =
  | 'lungeLow'
  | 'vaultCover'
  | 'biteHold'
  | 'flinchSkid'
  | 'howlIdle'
  | 'deathTumble'
  | 'deathDrop';

export type HoundMobilityMode = 'normal' | 'three_legged' | 'chest_push';

export interface HoundActionMark {
  readonly name: string;
  readonly time: number;
}

export interface HoundActionDef {
  readonly duration: number;
  readonly loop: boolean;
  readonly marks: readonly HoundActionMark[];
}

export const HOUND_ACTION_TIMING: Readonly<Record<HoundAction, HoundActionDef>> = {
  lungeLow: {
    duration: 0.9,
    loop: false,
    marks: [
      { name: 'launch', time: 0.25 },
      { name: 'bite', time: 0.8 },
    ],
  },
  vaultCover: {
    duration: 0.85,
    loop: false,
    marks: [
      { name: 'touch', time: 0.35 },
      { name: 'land', time: 0.8 },
    ],
  },
  biteHold: {
    duration: 0,
    loop: true,
    marks: [],
  },
  flinchSkid: {
    duration: 0.45,
    loop: false,
    marks: [{ name: 'recover', time: 0.4 }],
  },
  howlIdle: {
    duration: 1.4,
    loop: false,
    marks: [{ name: 'bark', time: 0.35 }],
  },
  deathTumble: {
    duration: 1.1,
    loop: false,
    marks: [
      { name: 'flip', time: 0.4 },
      { name: 'still', time: 1.0 },
    ],
  },
  deathDrop: {
    duration: 0.95,
    loop: false,
    marks: [
      { name: 'knees', time: 0.35 },
      { name: 'still', time: 0.9 },
    ],
  },
};

/** Exact hinge bounds from `houndRig` (`src/characters/rig.ts`). */
export const HOUND_HINGE_LIMITS = {
  jaw: { min: 0, max: 0.9 },
  foreElbow: { min: 0, max: 2.2 },
  hindShin: { min: -2.2, max: 0 },
  hindHock: { min: 0, max: 1.8 },
} as const;

export interface HoundGaitWeights {
  readonly idle: number;
  readonly walk: number;
  readonly lope: number;
  readonly gallop: number;
}

export interface HoundAnimatorState {
  readonly gait: HoundGait;
  readonly weights: HoundGaitWeights;
  readonly mobilityMode: HoundMobilityMode;
  readonly speed: number;
  readonly activeAction: HoundAction | null;
  readonly actionTime: number;
  readonly cyclePhase: number;
}

const clamp = (v: number, min: number, max: number): number => (v < min ? min : v > max ? max : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};
const damp = (a: number, b: number, rate: number, dt: number): number =>
  a + (b - a) * (1 - Math.exp(-rate * dt));
const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

const TAU = Math.PI * 2;
const eul = new THREE.Euler(0, 0, 0, 'YXZ');
const eulQ = new THREE.Quaternion();

const setEulerQ = (bone: THREE.Bone, rx: number, ry: number, rz: number): void => {
  eul.set(rx, ry, rz, 'YXZ');
  bone.quaternion.setFromEuler(eul);
};

const setHingeX = (bone: THREE.Bone, angle: number, min: number, max: number): void => {
  const clamped = clamp(angle, min, max);
  eul.set(clamped, 0, 0, 'YXZ');
  bone.quaternion.setFromEuler(eul);
};

/** Maps generic engine `AnimAction` values onto Graft-Hound specific moves. */
const GENERIC_ACTION_MAP: Partial<Record<AnimAction, HoundAction>> = {
  leap: 'lungeLow',
  attackMelee: 'biteHold',
  attackHeavy: 'lungeLow',
  roar: 'howlIdle',
  stagger: 'flinchSkid',
  deathStumble: 'deathDrop',
};

/** Builds a valid 21-bone Three.js hierarchy directly from `houndRig`. Useful in tests and stand-in harnesses. */
export function createHoundBoneHierarchy(id = 'hound'): {
  root: THREE.Object3D;
  bones: THREE.Bone[];
} {
  const rig = houndRig(id);
  const root = new THREE.Object3D();
  const bones: THREE.Bone[] = rig.bones.map(def => {
    const bone = new THREE.Bone();
    bone.name = def.name;
    bone.position.set(def.offset[0], def.offset[1], def.offset[2]);
    return bone;
  });
  for (let i = 0; i < rig.bones.length; i++) {
    const parentIdx = rig.bones[i]!.parent;
    if (parentIdx < 0) root.add(bones[i]!);
    else bones[parentIdx]!.add(bones[i]!);
  }
  return { root, bones };
}

/**
 * Classifies horizontal speed into canonical Graft-Hound gaits:
 * `idle` (< 0.15 m/s), `walk` (< 2 m/s), `lope` (2-6 m/s), `gallop` (> 6 m/s).
 */
export function classifyHoundGait(speed: number): HoundGait {
  if (speed < 0.15) return 'idle';
  if (speed < 2) return 'walk';
  if (speed <= 6) return 'lope';
  return 'gallop';
}

/** Computes continuous normalized blend weights across `idle`, `walk`, `lope`, and `gallop`. */
export function computeHoundGaitWeights(speed: number): HoundGaitWeights {
  const s = Math.max(0, speed);
  const idle = 1 - smoothstep(0.05, 0.35, s);
  const active = 1 - idle;
  const toLope = smoothstep(1.5, 2.5, s);
  const toGallop = smoothstep(5.4, 6.6, s);
  const walk = active * (1 - toLope);
  const lope = active * toLope * (1 - toGallop);
  const gallop = active * toGallop;
  const total = idle + walk + lope + gallop || 1;
  return {
    idle: idle / total,
    walk: walk / total,
    lope: lope / total,
    gallop: gallop / total,
  };
}

/** Evaluates a single limb's normalized swing/stance wave at cycle phase `p` in `[0, 1)`. */
function legCycleWave(phase: number, dutyFactor: number): { swing: number; lift: number; planted: boolean } {
  const p = ((phase % 1) + 1) % 1;
  if (p < dutyFactor) {
    // Stance: sweeps smoothly from +1 (front contact) to -1 (push-off).
    const u = p / dutyFactor;
    return { swing: 1 - 2 * u, lift: 0, planted: true };
  }
  // Swing: sweeps smoothly from -1 back to +1 with parabolic paw lift.
  const u = (p - dutyFactor) / Math.max(1e-4, 1 - dutyFactor);
  const s = u * u * (3 - 2 * u);
  return { swing: -1 + 2 * s, lift: Math.sin(Math.PI * u), planted: false };
}

export class HoundAnimator implements CharacterAnimation {
  onFootstep: ((x: number, y: number, z: number, strength: number) => void) | null = null;
  treadmill = false;
  groundAt: ((x: number, y: number, z: number) => number) | null = null;

  private readonly restPelvisY: number;
  private readonly restPelvisZ: number;
  private readonly lastRootPos = new THREE.Vector3();
  private readonly vel = new THREE.Vector3();
  private readonly impact = new BodyImpact(0.27);
  /** Getting up off the floor: seconds into it (-1: not), how long, and the bones as the ragdoll left them. */
  private riseT = -1;
  private riseFor = 1;
  private readonly fellAt = new THREE.Vector3();
  private readonly fell: THREE.Quaternion[];
  private readonly markListeners = new Set<(mark: string, action: HoundAction) => void>();

  private initialized = false;
  private lastYaw = 0;
  private yawRate = 0;
  private speedIn = 0;
  private moveX = 0;
  private moveZ = 1;
  private aimYaw = 0;
  private aimPitch = 0;
  private grounded = true;

  private time = 0;
  private cyclePhase = 0;
  private acc = 0;
  private tickCount = 0;
  private prevPlanted = [true, true, true, true];

  private activeAction: HoundAction | null = null;
  private actionTime = 0;
  private actionSpeed = 1;
  private firedMarks = new Set<string>();

  constructor(
    private readonly bones: readonly THREE.Bone[],
    private readonly root: THREE.Object3D,
    private readonly isHidden: (bone: number) => boolean = () => false,
  ) {
    if (bones.length < 21) {
      throw new Error(`HoundAnimator requires 21 HoundBone entries, received ${bones.length}`);
    }
    this.restPelvisY = bones[H.pelvis]!.position.y;
    this.restPelvisZ = bones[H.pelvis]!.position.z;
    this.fell = bones.map(() => new THREE.Quaternion());
  }

  /** The gore lets go of a living hound where its ragdoll lies (`Gore.handBack`): from exactly there back onto its feet. */
  getUp(_kind: GetUpKind, seconds: number, _hurt: number): number {
    this.stopAction();
    this.impact.clear();
    this.vel.set(0, 0, 0);
    this.speedIn = 0;
    this.initialized = false;
    this.riseT = 0;
    this.riseFor = Math.max(0.5, seconds);
    this.fellAt.copy(this.bones[H.pelvis]!.position);
    this.fell.forEach((q, i) => q.copy(this.bones[i]!.quaternion));
    return this.riseFor;
  }

  /** Belly to the floor, legs gathered under it: what its ragdoll pulls itself toward before it is let go of. */
  poseGetUpStart(_kind: GetUpKind, hips: THREE.Vector3): void {
    for (const b of this.bones) b.quaternion.identity();
    this.tuck(1);
    hips.set(0, 0.24, this.restPelvisZ);
  }

  /** Legs folded by `u`. */
  private tuck(u: number): void {
    for (const [upper, lower] of [[H.upperFL, H.lowerFL], [H.upperFR, H.lowerFR]] as const) {
      this.bones[upper]!.quaternion.multiply(eulQ.setFromEuler(eul.set(-1.1 * u, 0, 0)));
      this.bones[lower]!.quaternion.multiply(eulQ.setFromEuler(eul.set(1.6 * u, 0, 0)));
    }
    for (const [thigh, shin, hock] of [[H.thighBL, H.shinBL, H.hockBL], [H.thighBR, H.shinBR, H.hockBR]] as const) {
      this.bones[thigh]!.quaternion.multiply(eulQ.setFromEuler(eul.set(-0.8 * u, 0, 0)));
      this.bones[shin]!.quaternion.multiply(eulQ.setFromEuler(eul.set(-0.7 * u, 0, 0)));
      this.bones[hock]!.quaternion.multiply(eulQ.setFromEuler(eul.set(1.2 * u, 0, 0)));
    }
  }

  /** Rolls onto its belly with its legs under it, then shoves itself up: from the fallen pose into this frame's own. */
  private rise(step: number): void {
    this.riseT += step;
    const u = clamp(this.riseT / this.riseFor, 0, 1);
    const pelvis = this.bones[H.pelvis]!;
    const roll = smoothstep(0, 0.6, u), up = smoothstep(0.45, 1, u);
    this.tuck(1 - up);
    this.bones.forEach((b, i) => b.quaternion.slerp(this.fell[i]!, 1 - roll));
    pelvis.position.x = this.fellAt.x * (1 - roll);
    pelvis.position.z = lerp(this.fellAt.z, pelvis.position.z, roll);
    pelvis.position.y = lerp(lerp(this.fellAt.y, 0.24, roll), pelvis.position.y, up);
    if (u >= 1) this.riseT = -1;
  }

  setLocomotion(input: LocomotionInput): void {
    this.speedIn = Math.max(0, input.speed);
    this.moveX = input.moveX;
    this.moveZ = input.moveZ;
    this.aimYaw = input.aimYaw;
    this.aimPitch = input.aimPitch;
    this.grounded = input.grounded;
  }

  /** Plays a Graft-Hound action (or mapped generic `AnimAction`). Returns its duration in seconds (0 for loops). */
  play(action: HoundAction | AnimAction, speed = 1): number {
    const resolved: HoundAction | undefined =
      action in HOUND_ACTION_TIMING
        ? (action as HoundAction)
        : GENERIC_ACTION_MAP[action as AnimAction];
    if (!resolved) return 0;
    const def = HOUND_ACTION_TIMING[resolved];
    this.activeAction = resolved;
    this.actionTime = 0;
    this.actionSpeed = Math.max(0.1, speed);
    this.firedMarks.clear();
    return def.loop ? 0 : def.duration / this.actionSpeed;
  }

  /** Stops a looping action (such as `biteHold`) or interrupts the current action. */
  stopAction(): void {
    this.activeAction = null;
    this.actionTime = 0;
    this.firedMarks.clear();
  }

  /** Subscribes to named action timing marks (`launch`, `bite`, `touch`, `land`, `bark`, `flip`, etc.). */
  onMark(listener: (mark: string, action: HoundAction) => void): () => void {
    this.markListeners.add(listener);
    return () => {
      this.markListeners.delete(listener);
    };
  }

  isPlaying(action?: HoundAction): boolean {
    return action === undefined ? this.activeAction !== null : this.activeAction === action;
  }

  flinch(_bone: number, dir: THREE.Vector3, magnitude: number): void {
    this.impact.apply(this.root, dir, magnitude);
  }

  reset(): void {
    this.initialized = false;
    this.vel.set(0, 0, 0);
    this.yawRate = 0;
    this.speedIn = 0;
    this.moveX = 0;
    this.moveZ = 1;
    this.aimYaw = 0;
    this.aimPitch = 0;
    this.grounded = true;
    this.time = 0;
    this.cyclePhase = 0;
    this.acc = 0;
    this.tickCount = 0;
    this.prevPlanted = [true, true, true, true];
    this.impact.clear();
    this.stopAction();
    this.riseT = -1;
    this.bones[H.pelvis]!.position.x = 0;
    this.bones[H.pelvis]!.position.y = this.restPelvisY;
    this.bones[H.pelvis]!.position.z = this.restPelvisZ;
    for (const b of this.bones) b.quaternion.identity();
  }

  /** Inspects which forelimbs are intact to choose `normal`, `three_legged`, or `chest_push`. */
  getMobilityMode(): HoundMobilityMode {
    const flMissing = this.isHidden(H.upperFL) || this.isHidden(H.lowerFL);
    const frMissing = this.isHidden(H.upperFR) || this.isHidden(H.lowerFR);
    if (flMissing && frMissing) return 'chest_push';
    if (flMissing || frMissing) return 'three_legged';
    return 'normal';
  }

  getState(): HoundAnimatorState {
    const speed = this.getEffectiveSpeed();
    return {
      gait: classifyHoundGait(speed),
      weights: computeHoundGaitWeights(speed),
      mobilityMode: this.getMobilityMode(),
      speed,
      activeAction: this.activeAction,
      actionTime: this.actionTime,
      cyclePhase: this.cyclePhase,
    };
  }

  private getEffectiveSpeed(): number {
    if (this.treadmill) return this.speedIn;
    const measured = Math.hypot(this.vel.x, this.vel.z);
    return Math.max(measured, this.speedIn);
  }

  update(dt: number, lod = 0, _probing = false): void {
    if (dt <= 0) return;
    this.acc += dt;
    const every = lod <= 0 ? 1 : lod === 1 ? 2 : 4;
    if (++this.tickCount % every !== 0 && !(lod < 3 && this.impact.urgent)) return;
    const step = this.acc;
    this.acc = 0;
    this.time += step;

    const yaw = rootYaw(this.root);
    if (!this.initialized) {
      this.initialized = true;
      this.lastRootPos.copy(this.root.position);
      this.lastYaw = yaw;
    }

    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    if (this.treadmill) {
      this.vel.set(
        (this.moveX * c + this.moveZ * s) * this.speedIn,
        0,
        (-this.moveX * s + this.moveZ * c) * this.speedIn,
      );
    } else {
      const rx = (this.root.position.x - this.lastRootPos.x) / step;
      const rz = (this.root.position.z - this.lastRootPos.z) / step;
      this.vel.x = damp(this.vel.x, rx, 16, step);
      this.vel.z = damp(this.vel.z, rz, 16, step);
    }
    this.lastRootPos.copy(this.root.position);
    this.yawRate = damp(this.yawRate, wrapAngle(yaw - this.lastYaw) / step, 12, step);
    this.lastYaw = yaw;
    this.impact.advance(dt, step);

    // Advance active action and fire crossed timing marks.
    if (this.activeAction !== null) {
      const action = this.activeAction;
      const def = HOUND_ACTION_TIMING[action];
      const prevT = this.actionTime;
      this.actionTime += step * this.actionSpeed;
      for (const mark of def.marks) {
        if (!this.firedMarks.has(mark.name) && prevT <= mark.time && this.actionTime >= mark.time) {
          this.firedMarks.add(mark.name);
          for (const cb of this.markListeners) cb(mark.name, action);
        }
      }
      if (!def.loop && this.actionTime >= def.duration) {
        if (action === 'deathTumble' || action === 'deathDrop') {
          this.actionTime = def.duration;
        } else {
          this.stopAction();
        }
      }
    }

    const speed = this.getEffectiveSpeed();
    const weights = computeHoundGaitWeights(speed);
    const mode = this.getMobilityMode();

    // Advance gait phase proportional to horizontal speed.
    const cadenceHz =
      mode === 'chest_push'
        ? 1.15 + clamp(speed * 0.35, 0, 1.4)
        : lerp(1.1, 2.75, clamp(speed / 8.5, 0, 1));
    if (speed > 0.1) {
      this.cyclePhase = (this.cyclePhase + step * cadenceHz) % 1;
    }

    this.applyLocomotionPose(speed, weights, mode);

    if (this.activeAction !== null) {
      this.applyActionOverlay(this.activeAction, this.actionTime, mode);
    }

    if (this.riseT >= 0) this.rise(step);

    // Clamp every hinged bone to guarantee rig limits regardless of overlay combination.
    this.enforceHingeLimits();
  }

  private applyLocomotionPose(
    speed: number,
    w: HoundGaitWeights,
    mode: HoundMobilityMode,
  ): void {
    const flMissing = this.isHidden(H.upperFL) || this.isHidden(H.lowerFL);
    const frMissing = this.isHidden(H.upperFR) || this.isHidden(H.lowerFR);

    // Phase offsets per gait: [FL, FR, BL, BR]
    // Walk: lateral sequence (one foot at a time): BL 0.0, FL 0.25, BR 0.50, FR 0.75
    // Lope: asymmetric 3-beat: BL 0.0, BR 0.22, FL 0.42, FR 0.68
    // Gallop: paired hind push & paired fore reach: BL 0.0, BR 0.06, FL 0.50, FR 0.56
    const pFL = this.cyclePhase + (w.walk * 0.25 + w.lope * 0.42 + w.gallop * 0.50);
    const pFR = this.cyclePhase + (w.walk * 0.75 + w.lope * 0.68 + w.gallop * 0.56);
    const pBL = this.cyclePhase;
    const pBR =
      mode === 'chest_push'
        ? this.cyclePhase // synchronous hind push when both forelimbs are gone
        : this.cyclePhase + (w.walk * 0.50 + w.lope * 0.22 + w.gallop * 0.06);

    const duty =
      mode === 'chest_push'
        ? 0.58
        : w.idle * 1.0 + w.walk * 0.68 + w.lope * 0.52 + w.gallop * 0.36;

    const wFL = legCycleWave(pFL, duty);
    const wFR = legCycleWave(pFR, duty);
    const wBL = legCycleWave(pBL, duty);
    const wBR = legCycleWave(pBR, duty);

    // Footstep notifications when a non-severed limb transitions from swing -> stance.
    if (speed > 0.15 && this.grounded && this.activeAction !== 'deathTumble' && this.activeAction !== 'deathDrop') {
      const states: readonly [boolean, boolean, number, number][] = [
        [wFL.planted, flMissing, 0.18, 0.36],
        [wFR.planted, frMissing, -0.18, 0.36],
        [wBL.planted, this.isHidden(H.thighBL), 0.13, -0.57],
        [wBR.planted, this.isHidden(H.thighBR), -0.13, -0.57],
      ];
      const yaw = rootYaw(this.root);
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      for (let i = 0; i < 4; i++) {
        const [planted, hidden, lx, lz] = states[i]!;
        if (!hidden && planted && !this.prevPlanted[i]) {
          const wx = this.root.position.x + lx * c + lz * s;
          const wz = this.root.position.z - lx * s + lz * c;
          const gy = this.groundAt?.(wx, this.root.position.y + 1, wz) ?? this.root.position.y;
          const strength = clamp(0.12 + speed * 0.04, 0.12, 0.5);
          this.onFootstep?.(wx, gy, wz, strength);
        }
        this.prevPlanted[i] = planted;
      }
    }

    const moveAmp = clamp(1 - w.idle, 0, 1);
    const strideAmp = w.walk * 0.38 + w.lope * 0.62 + w.gallop * 0.85;
    const breath = Math.sin(this.time * 2.6) * 0.015;

    // Spine flexion during gallop: spine & chest pitch ±0.3 rad against each other.
    const gallopWave = Math.sin(this.cyclePhase * TAU);
    const spineFlex = gallopWave * 0.30 * w.gallop + Math.sin(this.cyclePhase * TAU) * 0.10 * w.lope;
    const chestFlex = -gallopWave * 0.30 * w.gallop - Math.sin(this.cyclePhase * TAU) * 0.08 * w.lope;

    // Pelvis height & posture adapted by gait and severed-limb state.
    const modeDropY = mode === 'chest_push' ? -0.34 : mode === 'three_legged' ? -0.12 : 0;
    const modePitch = mode === 'chest_push' ? 0.42 : mode === 'three_legged' ? 0.14 : 0;
    const modeRoll =
      mode === 'three_legged' ? (flMissing ? -0.16 : 0.16) : 0;

    const bob =
      (w.walk * Math.sin(this.cyclePhase * TAU * 2) * 0.025 +
        w.lope * Math.sin(this.cyclePhase * TAU) * 0.055 +
        w.gallop * Math.cos(this.cyclePhase * TAU) * 0.085) *
      (mode === 'chest_push' ? 0.4 : 1);

    const pelvis = this.bones[H.pelvis]!;
    pelvis.position.y = this.restPelvisY + modeDropY + bob + breath + this.impact.y * 0.1;
    pelvis.position.z =
      this.restPelvisZ + (mode === 'chest_push' ? Math.sin(this.cyclePhase * TAU) * 0.05 * moveAmp : 0);

    const turnRoll = clamp(-this.yawRate * 0.08, -0.25, 0.25);
    const pelvisPitch =
      modePitch +
      w.gallop * -gallopWave * 0.16 +
      this.impact.x * 0.18;
    setEulerQ(pelvis, pelvisPitch, 0, modeRoll + turnRoll + this.impact.z * 0.2);

    // Spine & chest: antiphase flexion at gallop + subtle lateral turn.
    const spineYaw = clamp(this.yawRate * 0.1, -0.25, 0.25) + Math.sin(this.cyclePhase * TAU) * 0.06 * w.walk;
    setEulerQ(this.bones[H.spine]!, spineFlex + this.impact.x * 0.12, spineYaw, 0);
    setEulerQ(
      this.bones[H.chest]!,
      chestFlex + (mode === 'chest_push' ? -0.22 : 0) + breath * 1.4,
      spineYaw * 0.8,
      mode === 'three_legged' ? modeRoll * 0.5 : 0,
    );

    // Neck, head & hanging jaw.
    const aimY = clamp(this.aimYaw, -0.7, 0.7);
    const aimP = clamp(this.aimPitch, -0.45, 0.45);
    const idleScan = Math.sin(this.time * 1.3) * 0.12 * w.idle;
    setEulerQ(
      this.bones[H.neck]!,
      0.12 + aimP * 0.4 - spineFlex * 0.35 + (mode === 'chest_push' ? -0.25 : 0),
      aimY * 0.45 + idleScan,
      0,
    );
    setEulerQ(
      this.bones[H.head]!,
      -0.08 + aimP * 0.6 + Math.sin(this.time * 3.1) * 0.03 * w.idle,
      aimY * 0.55 + idleScan * 0.6,
      0,
    );
    // The opposing hooks already clear each other in bind. Add only breathing and panting here.
    const idleJaw = 0.045 + Math.sin(this.time * 2.6) * 0.032 + clamp(speed / 32, 0, 0.15);
    setHingeX(this.bones[H.jaw]!, idleJaw, HOUND_HINGE_LIMITS.jaw.min, HOUND_HINGE_LIMITS.jaw.max);

    // Forelimbs: upper arm swings forward/back; elbow (`lowerF*`) bends BACKWARD (+X in [0, 2.2]).
    const foreSwingBoost = mode === 'three_legged' ? 1.25 : 1.0;
    if (!flMissing) {
      this.poseForelimb(H.upperFL, H.lowerFL, H.pawFL, wFL, strideAmp * foreSwingBoost, moveAmp, 1, mode);
    }
    if (!frMissing) {
      this.poseForelimb(H.upperFR, H.lowerFR, H.pawFR, wFR, strideAmp * foreSwingBoost, moveAmp, -1, mode);
    }

    // Hind limbs: 3-joint dog leg (thigh, stifle/shin in [-2.2, 0], hock in [0, 1.8]).
    const hindAmp = mode === 'chest_push' ? Math.max(0.55, strideAmp) : strideAmp;
    if (!this.isHidden(H.thighBL)) {
      this.poseHindlimb(H.thighBL, H.shinBL, H.hockBL, H.pawBL, wBL, hindAmp, moveAmp, 1, mode);
    }
    if (!this.isHidden(H.thighBR)) {
      this.poseHindlimb(H.thighBR, H.shinBR, H.hockBR, H.pawBR, wBR, hindAmp, moveAmp, -1, mode);
    }

    // Tail trails behind pelvis with speed-damped wag/counter-balance.
    setEulerQ(
      this.bones[H.tail]!,
      -0.18 + gallopWave * 0.22 * w.gallop,
      Math.sin(this.time * (3.2 + speed * 0.7)) * (0.14 + 0.1 * w.idle),
      0,
    );
  }

  private poseForelimb(
    upperIdx: number,
    lowerIdx: number,
    pawIdx: number,
    wave: { swing: number; lift: number },
    strideAmp: number,
    moveAmp: number,
    side: 1 | -1,
    mode: HoundMobilityMode,
  ): void {
    const restUpperPitch = mode === 'three_legged' ? -0.22 : -0.12;
    const upperPitch = restUpperPitch - wave.swing * strideAmp * 0.75 * moveAmp - wave.lift * 0.25 * moveAmp;
    const upperRoll = side * (mode === 'three_legged' ? -0.14 : 0.05);
    setEulerQ(this.bones[upperIdx]!, upperPitch, 0, upperRoll);

    // Forelimb elbow bends backward (+X in [0, 2.2]): deeper bend during swing lift & crouch.
    const baseElbow = mode === 'three_legged' ? 0.55 : 0.34;
    const elbowBend = baseElbow + wave.lift * 0.95 * moveAmp + Math.max(0, -wave.swing) * 0.25 * moveAmp;
    setHingeX(
      this.bones[lowerIdx]!,
      elbowBend,
      HOUND_HINGE_LIMITS.foreElbow.min,
      HOUND_HINGE_LIMITS.foreElbow.max,
    );

    // Knuckle-walking paw stays roughly level in stance, curls back slightly in swing.
    setEulerQ(this.bones[pawIdx]!, -0.15 + wave.lift * 0.35 * moveAmp, 0, 0);
  }

  private poseHindlimb(
    thighIdx: number,
    shinIdx: number,
    hockIdx: number,
    pawIdx: number,
    wave: { swing: number; lift: number },
    strideAmp: number,
    moveAmp: number,
    side: 1 | -1,
    mode: HoundMobilityMode,
  ): void {
    const chestPushBias = mode === 'chest_push' ? -0.28 : 0;
    const thighPitch =
      -0.18 + chestPushBias - wave.swing * strideAmp * 0.72 * moveAmp - wave.lift * 0.2 * moveAmp;
    setEulerQ(this.bones[thighIdx]!, thighPitch, 0, side * 0.04);

    // Stifle/shin hinges in [-2.2, 0]: negative X folds shin beneath thigh.
    const shinAngle = -0.35 - wave.lift * 0.85 * moveAmp - Math.max(0, wave.swing) * 0.28 * moveAmp;
    setHingeX(
      this.bones[shinIdx]!,
      shinAngle,
      HOUND_HINGE_LIMITS.hindShin.min,
      HOUND_HINGE_LIMITS.hindShin.max,
    );

    // Hock hinges in [0, 1.8]: NEVER straightened past 0 (stays >= 0.12 in locomotion so it reads dog-jointed).
    const hockAngle = 0.36 + wave.lift * 0.72 * moveAmp + Math.max(0, -wave.swing) * 0.18 * moveAmp;
    setHingeX(
      this.bones[hockIdx]!,
      hockAngle,
      HOUND_HINGE_LIMITS.hindHock.min,
      HOUND_HINGE_LIMITS.hindHock.max,
    );

    setEulerQ(this.bones[pawIdx]!, -0.1 + wave.lift * 0.3 * moveAmp, 0, 0);
  }

  private applyActionOverlay(action: HoundAction, t: number, mode: HoundMobilityMode): void {
    const pelvis = this.bones[H.pelvis]!;
    const flMissing = this.isHidden(H.upperFL) || this.isHidden(H.lowerFL);
    const frMissing = this.isHidden(H.upperFR) || this.isHidden(H.lowerFR);

    switch (action) {
      case 'lungeLow': {
        // 0..0.25 s: crouch (chest drops 0.2 m); 0.25..0.8 s: flat leap reaching with jaw 0.8 rad; 0.8..0.9 s: bite snap.
        if (t < 0.25) {
          const u = smoothstep(0, 0.25, t);
          pelvis.position.y = this.restPelvisY - 0.20 * u;
          setEulerQ(pelvis, 0.22 * u, 0, 0);
          setEulerQ(this.bones[H.spine]!, -0.18 * u, 0, 0);
          setEulerQ(this.bones[H.chest]!, 0.20 * u, 0, 0);
          setEulerQ(this.bones[H.neck]!, -0.25 * u, 0, 0);
          setHingeX(this.bones[H.jaw]!, 0.35 * u, HOUND_HINGE_LIMITS.jaw.min, HOUND_HINGE_LIMITS.jaw.max);
          if (!flMissing) {
            setEulerQ(this.bones[H.upperFL]!, -0.45 * u, 0, 0.08);
            setHingeX(this.bones[H.lowerFL]!, 1.15 * u + 0.3, HOUND_HINGE_LIMITS.foreElbow.min, HOUND_HINGE_LIMITS.foreElbow.max);
          }
          if (!frMissing) {
            setEulerQ(this.bones[H.upperFR]!, -0.45 * u, 0, -0.08);
            setHingeX(this.bones[H.lowerFR]!, 1.15 * u + 0.3, HOUND_HINGE_LIMITS.foreElbow.min, HOUND_HINGE_LIMITS.foreElbow.max);
          }
          setEulerQ(this.bones[H.thighBL]!, -0.65 * u, 0, 0.05);
          setHingeX(this.bones[H.shinBL]!, -1.1 * u - 0.3, HOUND_HINGE_LIMITS.hindShin.min, HOUND_HINGE_LIMITS.hindShin.max);
          setHingeX(this.bones[H.hockBL]!, 0.9 * u + 0.3, HOUND_HINGE_LIMITS.hindHock.min, HOUND_HINGE_LIMITS.hindHock.max);
          setEulerQ(this.bones[H.thighBR]!, -0.65 * u, 0, -0.05);
          setHingeX(this.bones[H.shinBR]!, -1.1 * u - 0.3, HOUND_HINGE_LIMITS.hindShin.min, HOUND_HINGE_LIMITS.hindShin.max);
          setHingeX(this.bones[H.hockBR]!, 0.9 * u + 0.3, HOUND_HINGE_LIMITS.hindHock.min, HOUND_HINGE_LIMITS.hindHock.max);
        } else if (t < 0.8) {
          const u = clamp((t - 0.25) / 0.55, 0, 1);
          const arc = Math.sin(Math.PI * u);
          pelvis.position.y = this.restPelvisY + arc * 0.22;
          setEulerQ(pelvis, lerp(-0.18, 0.12, u), 0, 0);
          setEulerQ(this.bones[H.spine]!, -0.22 * arc, 0, 0);
          setEulerQ(this.bones[H.chest]!, 0.16 * arc, 0, 0);
          setEulerQ(this.bones[H.neck]!, -0.22, 0, 0);
          setEulerQ(this.bones[H.head]!, -0.1, 0, 0);
          // Open off the crouch and snap the trap shut on the bite marker.
          const gape = lerp(0.35, 0.8, smoothstep(0.25, 0.38, t)) * (1 - smoothstep(0.725, 0.8, t));
          setHingeX(this.bones[H.jaw]!, gape, HOUND_HINGE_LIMITS.jaw.min, HOUND_HINGE_LIMITS.jaw.max);
          if (!flMissing) {
            setEulerQ(this.bones[H.upperFL]!, -1.05, 0, 0.12);
            setHingeX(this.bones[H.lowerFL]!, 0.28, HOUND_HINGE_LIMITS.foreElbow.min, HOUND_HINGE_LIMITS.foreElbow.max);
          }
          if (!frMissing) {
            setEulerQ(this.bones[H.upperFR]!, -1.05, 0, -0.12);
            setHingeX(this.bones[H.lowerFR]!, 0.28, HOUND_HINGE_LIMITS.foreElbow.min, HOUND_HINGE_LIMITS.foreElbow.max);
          }
          setEulerQ(this.bones[H.thighBL]!, 0.72, 0, 0.04);
          setHingeX(this.bones[H.shinBL]!, -0.25, HOUND_HINGE_LIMITS.hindShin.min, HOUND_HINGE_LIMITS.hindShin.max);
          setHingeX(this.bones[H.hockBL]!, 0.22, HOUND_HINGE_LIMITS.hindHock.min, HOUND_HINGE_LIMITS.hindHock.max);
          setEulerQ(this.bones[H.thighBR]!, 0.72, 0, -0.04);
          setHingeX(this.bones[H.shinBR]!, -0.25, HOUND_HINGE_LIMITS.hindShin.min, HOUND_HINGE_LIMITS.hindShin.max);
          setHingeX(this.bones[H.hockBR]!, 0.22, HOUND_HINGE_LIMITS.hindHock.min, HOUND_HINGE_LIMITS.hindHock.max);
        } else {
          // Bite snap on landing.
          const u = clamp((t - 0.8) / 0.1, 0, 1);
          pelvis.position.y = this.restPelvisY - 0.08 * (1 - u);
          setHingeX(this.bones[H.jaw]!, 0.05 * u, HOUND_HINGE_LIMITS.jaw.min, HOUND_HINGE_LIMITS.jaw.max);
        }
        break;
      }

      case 'vaultCover': {
        // Forelimbs touch obstacle top (~0.35 s), hind limbs tuck cleanly over 1.1 m obstacle.
        const u = clamp(t / HOUND_ACTION_TIMING.vaultCover.duration, 0, 1);
        const crest = Math.sin(Math.PI * u);
        pelvis.position.y = this.restPelvisY + crest * 0.55;
        setEulerQ(pelvis, lerp(-0.35, 0.28, u), 0, 0);
        setEulerQ(this.bones[H.spine]!, 0.28 * crest, 0, 0);
        setEulerQ(this.bones[H.chest]!, -0.22 * crest, 0, 0);
        if (!flMissing) {
          setEulerQ(this.bones[H.upperFL]!, lerp(-0.85, -0.3, u), 0, 0.08);
          setHingeX(this.bones[H.lowerFL]!, 0.45 + crest * 0.55, HOUND_HINGE_LIMITS.foreElbow.min, HOUND_HINGE_LIMITS.foreElbow.max);
        }
        if (!frMissing) {
          setEulerQ(this.bones[H.upperFR]!, lerp(-0.85, -0.3, u), 0, -0.08);
          setHingeX(this.bones[H.lowerFR]!, 0.45 + crest * 0.55, HOUND_HINGE_LIMITS.foreElbow.min, HOUND_HINGE_LIMITS.foreElbow.max);
        }
        // Hind limbs tuck tightly under belly around peak.
        const tuck = Math.sin(Math.PI * clamp((u - 0.15) / 0.7, 0, 1));
        setEulerQ(this.bones[H.thighBL]!, -0.85 * tuck, 0, 0.08);
        setHingeX(this.bones[H.shinBL]!, -1.65 * tuck - 0.2, HOUND_HINGE_LIMITS.hindShin.min, HOUND_HINGE_LIMITS.hindShin.max);
        setHingeX(this.bones[H.hockBL]!, 1.35 * tuck + 0.2, HOUND_HINGE_LIMITS.hindHock.min, HOUND_HINGE_LIMITS.hindHock.max);
        setEulerQ(this.bones[H.thighBR]!, -0.85 * tuck, 0, -0.08);
        setHingeX(this.bones[H.shinBR]!, -1.65 * tuck - 0.2, HOUND_HINGE_LIMITS.hindShin.min, HOUND_HINGE_LIMITS.hindShin.max);
        setHingeX(this.bones[H.hockBR]!, 1.35 * tuck + 0.2, HOUND_HINGE_LIMITS.hindHock.min, HOUND_HINGE_LIMITS.hindHock.max);
        break;
      }

      case 'biteHold': {
        // Jaw locked, head shaking ±0.4 rad yaw at 5 Hz, hind limbs braced backward.
        const shakeYaw = Math.sin(t * TAU * 5) * 0.4;
        pelvis.position.y = this.restPelvisY - (mode === 'chest_push' ? 0.34 : 0.14);
        setEulerQ(pelvis, 0.14, -shakeYaw * 0.18, 0);
        setEulerQ(this.bones[H.spine]!, -0.08, shakeYaw * 0.25, 0);
        setEulerQ(this.bones[H.chest]!, 0.08, shakeYaw * 0.35, 0);
        setEulerQ(this.bones[H.neck]!, -0.1, shakeYaw * 0.5, 0);
        setEulerQ(this.bones[H.head]!, 0.05, shakeYaw, shakeYaw * 0.22);
        setHingeX(this.bones[H.jaw]!, 0.035 + 0.065 * Math.abs(shakeYaw), HOUND_HINGE_LIMITS.jaw.min, HOUND_HINGE_LIMITS.jaw.max);
        // Hind limbs braced firmly backward.
        setEulerQ(this.bones[H.thighBL]!, 0.48, 0, 0.12);
        setHingeX(this.bones[H.shinBL]!, -0.55, HOUND_HINGE_LIMITS.hindShin.min, HOUND_HINGE_LIMITS.hindShin.max);
        setHingeX(this.bones[H.hockBL]!, 0.45, HOUND_HINGE_LIMITS.hindHock.min, HOUND_HINGE_LIMITS.hindHock.max);
        setEulerQ(this.bones[H.thighBR]!, 0.48, 0, -0.12);
        setHingeX(this.bones[H.shinBR]!, -0.55, HOUND_HINGE_LIMITS.hindShin.min, HOUND_HINGE_LIMITS.hindShin.max);
        setHingeX(this.bones[H.hockBR]!, 0.45, HOUND_HINGE_LIMITS.hindHock.min, HOUND_HINGE_LIMITS.hindHock.max);
        break;
      }

      case 'flinchSkid': {
        // Chest drops low and forelimbs extend forward in a braking skid.
        const env = Math.sin(Math.PI * clamp(t / HOUND_ACTION_TIMING.flinchSkid.duration, 0, 1));
        pelvis.position.y = this.restPelvisY - 0.18 * env;
        setEulerQ(pelvis, 0.24 * env, 0, 0.12 * env);
        setEulerQ(this.bones[H.chest]!, 0.22 * env, 0, -0.14 * env);
        setEulerQ(this.bones[H.head]!, -0.25 * env, 0.2 * env, 0);
        if (!flMissing) {
          setEulerQ(this.bones[H.upperFL]!, -0.75 * env, 0, 0.16 * env);
          setHingeX(this.bones[H.lowerFL]!, 0.22 + 0.2 * env, HOUND_HINGE_LIMITS.foreElbow.min, HOUND_HINGE_LIMITS.foreElbow.max);
        }
        if (!frMissing) {
          setEulerQ(this.bones[H.upperFR]!, -0.75 * env, 0, -0.16 * env);
          setHingeX(this.bones[H.lowerFR]!, 0.22 + 0.2 * env, HOUND_HINGE_LIMITS.foreElbow.min, HOUND_HINGE_LIMITS.foreElbow.max);
        }
        break;
      }

      case 'howlIdle': {
        // Head thrown back, jaw open for pack barks.
        const env = Math.sin(Math.PI * clamp(t / HOUND_ACTION_TIMING.howlIdle.duration, 0, 1));
        pelvis.position.y = this.restPelvisY - 0.05 * env;
        setEulerQ(this.bones[H.chest]!, -0.18 * env, 0, 0);
        setEulerQ(this.bones[H.neck]!, -0.62 * env, 0, 0);
        setEulerQ(this.bones[H.head]!, -0.45 * env, 0, 0);
        setHingeX(
          this.bones[H.jaw]!,
          0.16 + 0.62 * env,
          HOUND_HINGE_LIMITS.jaw.min,
          HOUND_HINGE_LIMITS.jaw.max,
        );
        break;
      }

      case 'deathTumble': {
        // At speed: forelimbs fold under, body pitches forward over its own head.
        const u = clamp(t / HOUND_ACTION_TIMING.deathTumble.duration, 0, 1);
        const ease = u * u * (3 - 2 * u);
        pelvis.position.y = lerp(this.restPelvisY, 0.22, ease) + Math.sin(Math.PI * u) * 0.18;
        setEulerQ(pelvis, ease * Math.PI * 0.85, 0, ease * 0.45);
        setEulerQ(this.bones[H.spine]!, 0.35 * ease, 0, 0);
        setEulerQ(this.bones[H.chest]!, 0.42 * ease, 0, 0);
        setEulerQ(this.bones[H.neck]!, 0.4 * ease, 0, 0);
        setHingeX(this.bones[H.jaw]!, 0.45 * ease, HOUND_HINGE_LIMITS.jaw.min, HOUND_HINGE_LIMITS.jaw.max);
        if (!flMissing) {
          setEulerQ(this.bones[H.upperFL]!, 0.55 * ease, 0, 0.25 * ease);
          setHingeX(this.bones[H.lowerFL]!, 1.85 * ease, HOUND_HINGE_LIMITS.foreElbow.min, HOUND_HINGE_LIMITS.foreElbow.max);
        }
        if (!frMissing) {
          setEulerQ(this.bones[H.upperFR]!, 0.55 * ease, 0, -0.25 * ease);
          setHingeX(this.bones[H.lowerFR]!, 1.85 * ease, HOUND_HINGE_LIMITS.foreElbow.min, HOUND_HINGE_LIMITS.foreElbow.max);
        }
        break;
      }

      case 'deathDrop': {
        // Standing death: hind limbs collapse first, pelvis drops before chest settles.
        const u = clamp(t / HOUND_ACTION_TIMING.deathDrop.duration, 0, 1);
        const hindCollapse = smoothstep(0, 0.45, u);
        const frontCollapse = smoothstep(0.3, 0.9, u);
        pelvis.position.y = lerp(this.restPelvisY, 0.16, hindCollapse * 0.75 + frontCollapse * 0.25);
        setEulerQ(pelvis, -0.35 * hindCollapse + 0.35 * frontCollapse, 0, 0.55 * frontCollapse);
        setEulerQ(this.bones[H.chest]!, 0.22 * frontCollapse, 0, 0.25 * frontCollapse);
        setEulerQ(this.bones[H.neck]!, 0.3 * frontCollapse, 0, 0);
        setHingeX(this.bones[H.jaw]!, 0.38 * frontCollapse, HOUND_HINGE_LIMITS.jaw.min, HOUND_HINGE_LIMITS.jaw.max);
        setEulerQ(this.bones[H.thighBL]!, -0.9 * hindCollapse, 0, 0.2 * hindCollapse);
        setHingeX(this.bones[H.shinBL]!, -1.9 * hindCollapse, HOUND_HINGE_LIMITS.hindShin.min, HOUND_HINGE_LIMITS.hindShin.max);
        setHingeX(this.bones[H.hockBL]!, 1.5 * hindCollapse, HOUND_HINGE_LIMITS.hindHock.min, HOUND_HINGE_LIMITS.hindHock.max);
        setEulerQ(this.bones[H.thighBR]!, -0.9 * hindCollapse, 0, -0.2 * hindCollapse);
        setHingeX(this.bones[H.shinBR]!, -1.9 * hindCollapse, HOUND_HINGE_LIMITS.hindShin.min, HOUND_HINGE_LIMITS.hindShin.max);
        setHingeX(this.bones[H.hockBR]!, 1.5 * hindCollapse, HOUND_HINGE_LIMITS.hindHock.min, HOUND_HINGE_LIMITS.hindHock.max);
        break;
      }
    }
  }

  private enforceHingeLimits(): void {
    const clampBoneX = (idx: number, min: number, max: number): void => {
      const bone = this.bones[idx]!;
      eul.setFromQuaternion(bone.quaternion, 'YXZ');
      setHingeX(bone, eul.x, min, max);
    };
    clampBoneX(H.jaw, HOUND_HINGE_LIMITS.jaw.min, HOUND_HINGE_LIMITS.jaw.max);
    clampBoneX(H.lowerFL, HOUND_HINGE_LIMITS.foreElbow.min, HOUND_HINGE_LIMITS.foreElbow.max);
    clampBoneX(H.lowerFR, HOUND_HINGE_LIMITS.foreElbow.min, HOUND_HINGE_LIMITS.foreElbow.max);
    clampBoneX(H.shinBL, HOUND_HINGE_LIMITS.hindShin.min, HOUND_HINGE_LIMITS.hindShin.max);
    clampBoneX(H.shinBR, HOUND_HINGE_LIMITS.hindShin.min, HOUND_HINGE_LIMITS.hindShin.max);
    clampBoneX(H.hockBL, HOUND_HINGE_LIMITS.hindHock.min, HOUND_HINGE_LIMITS.hindHock.max);
    clampBoneX(H.hockBR, HOUND_HINGE_LIMITS.hindHock.min, HOUND_HINGE_LIMITS.hindHock.max);
  }
}
