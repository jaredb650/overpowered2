/**
 * First-person legs, for the two moves where a body would see its own: a slide and a vault. Three rigid pieces a leg
 * (thigh, shin, boot), six draw calls, and only while one of those moves is playing.
 *
 * Poses are written in the body's frame, with the eye at the origin, and the whole rig turns against the look's pitch.
 * So level eyes see the boots at the bottom of a slide, and looking down shows the legs under them.
 */
import * as THREE from 'three';
import type { MovePose } from '../../core/contracts';
import type { KickMove } from '../../core/gameplay';
import { FLYING_SIDE_KICK_TIMING, LEG_SWEEP_TIMING, SLIDE_TACKLE_TIMING, WALL_KICK_TIMING, type KickTiming } from '../melee/Kick';
import { clamp, lerp } from '../../core/math';
import { bakeAo } from './kit/ao';
import { F } from './kit/finishes';
import type { Kit } from './kit/kit';
import { layerGeometry, type Mesher, type V3 } from './kit/mesher';

const THIGH = 0.44;
const SHIN = 0.43;
/** Where a hidden rig waits, below the view. */
const STOW = 0.7;
const LEGS_SLIDE = 1;

const _z = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _d = new THREE.Vector3();
const _k = new THREE.Vector3();
const _h = new THREE.Vector3();
const _a = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _toe = new THREE.Vector3();
const _up = new THREE.Vector3();

/** Orients a piece whose -Z runs down the limb and whose +Y is its front. */
function lookAlong(dir: THREE.Vector3, up: THREE.Vector3, out: THREE.Quaternion): void {
  _z.copy(dir).negate().normalize();
  _x.crossVectors(up, _z);
  if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0);
  _x.normalize();
  _y.crossVectors(_z, _x);
  _m.makeBasis(_x, _y, _z);
  out.setFromRotationMatrix(_m);
}

/** A tapered limb from the origin down -Z, with cloth folds so it does not read as a pipe. */
function limb(m: Mesher, length: number, r0: number, r1: number, folds: number): void {
  const rings: V3[][] = [];
  const steps = 14;
  const n = 14;
  for (let i = 0; i <= steps; i++) {
    const k = i / steps;
    const z = -length + k * length;
    const r = r1 + (r0 - r1) * k;
    const ring: V3[] = [];
    for (let a = 0; a < n; a++) {
      const ang = (a / n) * Math.PI * 2;
      const fold = Math.sin(z * 60 + ang * 2 + Math.sin(ang * 3)) * folds;
      ring.push([Math.cos(ang) * (r + fold), Math.sin(ang) * (r * 0.92 + fold), z]);
    }
    rings.push(ring);
  }
  m.loft(rings, { capStart: true, capEnd: true });
}

function mesh(kit: Kit, build: (m: Mesher) => void, name: string): THREE.Mesh {
  const m = kit.mesher();
  build(m);
  bakeAo(m.tree, 0.9);
  const out = new THREE.Mesh(layerGeometry(m.tree.layers.get('hard')!, false), kit.mats.hard);
  out.frustumCulled = false;
  out.name = name;
  return out;
}

function thigh(m: Mesher): void {
  m.use(F.fabric);
  limb(m, THIGH, 0.088, 0.066, 0.0026);
  // Cargo pocket on the outside, and the strap of a drop holster.
  m.use(F.fabric);
  m.at([0.07, 0, -0.2], [0, 0, 0], () => m.box(0.03, 0.1, 0.13, 0.008));
  m.use(F.webbing);
  m.at([0, 0, -0.1], null, () => limb(m, 0.03, 0.09, 0.089, 0));
}

function shin(m: Mesher): void {
  m.use(F.fabric);
  limb(m, SHIN, 0.066, 0.05, 0.002);
  // Knee pad over the joint and a hard guard down the front of the shin.
  m.use(F.polymerGrey);
  m.at([0, 0.052, -0.02], [0.2, 0, 0], () => m.box(0.1, 0.035, 0.12, 0.012));
  m.use(F.carbon);
  m.at([0, 0.05, -0.21], [-0.03, 0, 0], () => m.box(0.078, 0.022, 0.24, 0.008));
  m.use(F.webbing);
  m.at([0, 0, -0.12], null, () => limb(m, 0.022, 0.064, 0.062, 0));
  m.at([0, 0, -0.3], null, () => limb(m, 0.022, 0.058, 0.056, 0));
}

/** Ankle at the origin, toe along -Z, sole along -Y. */
function boot(m: Mesher): void {
  m.use(F.leather);
  m.at([0, 0.03, 0.0], [Math.PI / 2, 0, 0], () => limb(m, 0.13, 0.058, 0.056, 0.001));
  m.at([0, -0.045, -0.07], null, () => m.box(0.1, 0.085, 0.25, 0.022));
  m.use(F.leatherGrey);
  m.at([0, -0.03, -0.185], null, () => m.box(0.104, 0.07, 0.07, 0.024));
  // Sole with a heel step and a tread that shows when the boots point at the camera in a slide.
  m.use(F.rubber);
  m.at([0, -0.098, -0.07], null, () => m.box(0.108, 0.026, 0.27, 0.008));
  m.at([0, -0.115, 0.03], null, () => m.box(0.1, 0.02, 0.07, 0.006));
  for (let i = 0; i < 5; i++) m.at([0, -0.113, -0.04 - i * 0.034], null, () => m.box(0.096, 0.012, 0.016, 0.003));
}

interface Leg {
  thigh: THREE.Mesh;
  shin: THREE.Mesh;
  boot: THREE.Mesh;
}

const _kneePt = new THREE.Vector3();

/**
 * Maps a move's 0..1 progress onto the placeholder poses' own phases (chamber to 0.16, strike to 0.70, recovery after), so a
 * placeholder keys to the move's `KickTiming` from Kick.ts: the leg is out exactly while the kick can land.
 */
function phaseU(u: number, t: KickTiming): number {
  const c = t.chamberEnd / t.duration;
  const s = t.strikeEnd / t.duration;
  if (u < c) return (u / c) * 0.16;
  if (u < s) return 0.16 + ((u - c) / (s - c)) * 0.54;
  return 0.70 + ((u - s) / (1 - s)) * 0.30;
}
const _mid = new THREE.Vector3();

/** Straight blend between two body-space points. */
function lerp3(a: readonly number[], b: readonly number[], t: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(lerp(a[0]!, b[0]!, t), lerp(a[1]!, b[1]!, t), lerp(a[2]!, b[2]!, t));
}

/** Quadratic curve through three body-space points, for a foot's path. */
function along(a: readonly number[], b: readonly number[], c: readonly number[], t: number, out: THREE.Vector3): THREE.Vector3 {
  const u = 1 - t;
  // The control point is placed so the curve passes through `b` at the middle.
  const bx = 2 * b[0]! - 0.5 * (a[0]! + c[0]!);
  const by = 2 * b[1]! - 0.5 * (a[1]! + c[1]!);
  const bz = 2 * b[2]! - 0.5 * (a[2]! + c[2]!);
  return out.set(
    u * u * a[0]! + 2 * u * t * bx + t * t * c[0]!,
    u * u * a[1]! + 2 * u * t * by + t * t * c[1]!,
    u * u * a[2]! + 2 * u * t * bz + t * t * c[2]!,
  );
}

/** Tuned by eye from the camera. Body frame: +X right, +Y up, -Z ahead, eye at the origin. */
export const LEG_POSES = {
  slide: {
    hipL: [-0.11, -0.47, 0.12], footL: [-0.15, -0.5, -0.86],
    hipR: [0.11, -0.47, 0.12], footR: [0.17, -0.44, -0.6],
    toe: [0, 0.86, -0.5],
  },
  /** Feet come from behind on the right, pass at the bottom right of the view, and go down to the landing. */
  vault: {
    hip: [0.27, -0.52, 0.06],
    from: [0.62, -0.52, 0.3], mid: [0.5, -0.27, -0.7], to: [0.14, -0.74, -0.58],
    /** The second foot follows this far behind, and this far to the side. */
    lag: 0.16, spread: 0.13,
  },
  /** Sparta kick: right boot whips up and explodes straight through center-screen with flat sole slamming forward. */
  kick: {
    hip: [0.15, -0.46, 0.14],
    start: [0.22, -0.86, 0.10],
    chamber: [0.11, -0.24, -0.32],
    thrust: [0.00, -0.07, -1.04],
    peak: [-0.02, -0.04, -1.12],
    stow: [0.22, -0.90, 0.12],
    toeStart: [0, 0.42, -0.90],
    toeThrust: [-0.04, 0.94, -0.34],
  },
  /** Head stomp (curb stomp): high bent-knee chamber (~56° tuck -> ~74° apex coil) cleanly framed over skull, snapping to ~160° downward push kick. */
  stomp: {
    hip: [0.18, -0.44, -0.24],
    hipChamber: [0.14, -0.355, -0.325],
    hipCrush: [0.16, -0.40, -0.17],
    start: [0.24, -0.94, -0.60],
    liftMid: [0.11, -0.34, -0.68],
    poised: [0.015, 0.054, -0.635],
    crush: [-0.01, -0.125, -0.96],
    retractMid: [0.14, -0.46, -0.74],
    stow: [0.24, -0.96, -0.60],
    poleChamber: [0.02, 1.0, 0.16],
    poleCrush: [0.18, 1.0, 0.18],
    toeStart: [-0.04, 0.72, -0.69],
    toePoised: [-0.06, 0.88, -0.47],
    toeCrush: [-0.04, 0.93, -0.36],
  },
  /** Flying double-leg dropkick: BOTH boots shoot out together across center-screen, flat soles forward. */
  diveKick: {
    hipL: [-0.15, -0.44, 0.16],
    hipR: [0.15, -0.44, 0.16],
    startL: [-0.22, -0.86, 0.10],
    startR: [0.22, -0.86, 0.10],
    chamberL: [-0.14, -0.28, -0.28],
    chamberR: [0.14, -0.26, -0.30],
    thrustL: [-0.14, -0.10, -1.04],
    thrustR: [0.14, -0.07, -1.08],
    stowL: [-0.22, -0.90, 0.12],
    stowR: [0.22, -0.90, 0.12],
    toeStart: [0, 0.45, -0.89],
    toeThrust: [0, 0.92, -0.39],
  },
  /**
   * Flying side kick: the right knee chambers high and tight, then the leg drives straight out through center-screen with the
   * blade of the foot first (toes turned to the left, sole at the target), the hip turning in behind it. The left leg is
   * tucked under, glimpsed at the bottom left.
   */
  sideKick: {
    hip: [0.15, -0.46, 0.14],
    hipDrive: [0.2, -0.44, 0.02],
    start: [0.22, -0.86, 0.10],
    chamber: [0.3, -0.36, -0.26],
    thrust: [0.06, -0.2, -1.06],
    stow: [0.22, -0.90, 0.12],
    poleChamber: [0.85, 0.45, -0.1],
    poleThrust: [0.6, 0.8, 0.1],
    toeStart: [0, 0.45, -0.89],
    toeChamber: [-0.55, -0.15, -0.82],
    toeThrust: [-0.95, -0.12, -0.28],
    tuckHip: [-0.15, -0.46, 0.14],
    tuckFoot: [-0.2, -0.82, -0.12],
  },
  /**
   * Flying knee: the right thigh drives up and forward so the knee pad rises into the lower middle of the view, the shin
   * folded hard back under it, then the leg drops away.
   */
  knee: {
    hip: [0.16, -0.52, 0.12],
    hipDrive: [0.12, -0.43, -0.16],
    /** Thigh direction, hip to knee. */
    thighStart: [0.02, -1, 0.08],
    thighDrive: [-0.16, 0.4, -0.9],
    thighPeak: [-0.17, 0.64, -0.8],
    /** Shin direction, knee to ankle. */
    shinStart: [0, -1, 0.15],
    shinDrive: [0.04, -0.86, 0.5],
    toeStart: [0, 0.45, -0.89],
    toeDrive: [0, -0.75, -0.66],
  },
  /** Slide tackle placeholder: the right boot from the slide pose, chambered, then driven ahead low. */
  tackle: {
    start: [0.17, -0.44, -0.6],
    chamber: [0.16, -0.36, -0.36],
    thrust: [0.08, -0.36, -1.02],
    toeStart: [0, 0.86, -0.5],
    toeThrust: [0, 0.95, -0.3],
  },
  /**
   * Leg sweep (crouched + A/D), a placeholder until the animation pass: the bracing leg low, the sweeping shin crossing the
   * bottom of the view toward the strafe side. Written for a sweep to the left; a sweep to the right mirrors X.
   */
  legSweep: {
    hipL: [-0.13, -0.46, 0.12],
    hipR: [0.14, -0.46, 0.12],
    footL: [-0.22, -0.44, -0.72],
    fromR: [0.50, -0.42, -0.50],
    midR: [0.02, -0.30, -1.04],
    toR: [-0.42, -0.38, -0.80],
    stowR: [0.20, -0.76, -0.20],
  },
};

const setLegVisible = (leg: Leg, visible: boolean): void => {
  leg.thigh.visible = visible;
  leg.shin.visible = visible;
  leg.boot.visible = visible;
};

export class Legs {
  readonly root = new THREE.Group();
  private readonly legs: Leg[] = [];
  private time = 0;
  private kickMove: KickMove | null = null;
  private kickTime = 0;
  private kickDuration = 0;

  constructor(kit: Kit) {
    this.root.name = 'legs';
    for (const side of [-1, 1]) {
      const leg: Leg = {
        thigh: mesh(kit, thigh, 'thigh'),
        shin: mesh(kit, shin, 'shin'),
        boot: mesh(kit, boot, 'boot'),
      };
      // The pocket goes on the outside of each leg.
      leg.thigh.scale.x = side;
      this.legs.push(leg);
      this.root.add(leg.thigh, leg.shin, leg.boot);
    }
    this.root.visible = false;
  }

  /** Starts a first-person leg strike animation over `seconds`. */
  kick(move: KickMove, seconds: number): void {
    this.kickMove = move;
    this.kickTime = 0;
    this.kickDuration = Math.max(seconds, 0.12);
  }

  /** Cancels any kick/stomp animation in progress (e.g. holster or reset). */
  cancelKick(): void {
    this.kickMove = null;
    this.kickTime = 0;
    this.kickDuration = 0;
  }

  get kicking(): boolean {
    return this.kickMove !== null;
  }

  /** 0..1 weapon dip factor while the leg is in view, so the held gun whips aside cleanly without swapping. */
  get kickDip(): number {
    if (!this.kickMove || this.kickDuration <= 0) return 0;
    const u = clamp(this.kickTime / this.kickDuration);
    const holdEnd = this.kickMove === 'diveKick' || this.kickMove === 'flyingSideKick' || this.kickMove === 'tornadoL'
      || this.kickMove === 'tornadoR' || this.kickMove === 'stomp'
      ? 0.66
      : 0.56;
    if (u < 0.09) return u / 0.09;
    if (u < holdEnd) return 1;
    return clamp((1 - u) / (1 - holdEnd));
  }

  update(pose: MovePose | null, pitch: number, dt: number): void {
    if (this.kickMove) {
      this.kickTime += dt;
      if (this.kickTime >= this.kickDuration) {
        this.kickMove = null;
      } else {
        this.time += dt;
        this.updateKick(this.kickMove, clamp(this.kickTime / this.kickDuration));
        return;
      }
    }

    const w = pose ? pose.legsW : 0;
    if (!pose || w <= 0.01 || pose.legsMode === 0) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;
    setLegVisible(this.legs[0]!, true);
    setLegVisible(this.legs[1]!, true);
    this.time += dt;
    // Legs belong to the body, so they turn against the look. They rise from below the view rather than fading in.
    this.root.rotation.x = -clamp(pitch, -1.2, 1.2);
    const stow = (1 - w) * (1 - w) * STOW;
    const c = Math.cos(this.root.rotation.x);
    const s = Math.sin(this.root.rotation.x);
    this.root.position.set(0, -stow * c, -stow * s);

    if (pose.legsMode === LEGS_SLIDE) {
      const P = LEG_POSES.slide;
      // The floor is passing under them: a small shudder, out of step between the two.
      const j = Math.sin(this.time * 31) * 0.004;
      const j2 = Math.sin(this.time * 27 + 1.3) * 0.004;
      _toe.set(P.toe[0]!, P.toe[1]!, P.toe[2]!);
      this.place(this.legs[0]!, _h.set(P.hipL[0]!, P.hipL[1]!, P.hipL[2]!), _a.set(P.footL[0]!, P.footL[1]! + j, P.footL[2]!), _pole.set(-0.1, 1, 0), _toe);
      this.place(this.legs[1]!, _h.set(P.hipR[0]!, P.hipR[1]!, P.hipR[2]!), _a.set(P.footR[0]!, P.footR[1]! + j2, P.footR[2]!), _pole.set(0.2, 1, 0), _toe);
      return;
    }

    const P = LEG_POSES.vault;
    const p = pose.legsPhase;
    for (let i = 0; i < 2; i++) {
      const t = clamp(p * 1.12 - i * P.lag);
      along(P.from, P.mid, P.to, t * t * (3 - 2 * t), _a);
      _a.x += i * P.spread;
      _a.y -= i * 0.05;
      _h.set(P.hip[0]! + i * 0.14, P.hip[1]!, P.hip[2]!);
      // Toes lead the swing and drop for the landing.
      _toe.set(-0.35, 0.35 - 0.9 * t, -0.85);
      this.place(this.legs[i]!, _h, _a, _pole.set(0.5, 1, -0.1), _toe);
    }
  }

  /** Animates the leg(s) in camera space for every movement-intertwined kick move. */
  private updateKick(move: KickMove, u: number): void {
    this.root.visible = true;
    this.root.rotation.set(0, 0, 0);
    this.root.position.set(0, 0, 0);

    if (move === 'kick' || move === 'backKick') {
      setLegVisible(this.legs[0]!, false);
      setLegVisible(this.legs[1]!, true);
      const P = LEG_POSES.kick;
      const lift = move === 'backKick' ? 0.05 : 0;
      if (u < 0.14) {
        const t = 1 - (1 - u / 0.14) ** 4;
        along(P.start, P.chamber, P.thrust, t, _a);
        _a.y += lift * t;
        _toe.set(
          lerp(P.toeStart[0]!, P.toeThrust[0]!, t),
          lerp(P.toeStart[1]!, P.toeThrust[1]!, t),
          lerp(P.toeStart[2]!, P.toeThrust[2]!, t),
        );
      } else if (u < 0.42) {
        const t = (u - 0.14) / 0.28;
        const hold = Math.sin(t * Math.PI);
        const jitter = Math.sin(this.time * 140) * 0.011 * (1 - t);
        _a.set(
          lerp(P.thrust[0]!, P.peak[0]!, hold) + jitter,
          lerp(P.thrust[1]!, P.peak[1]!, hold) + lift + jitter * 0.7 - 0.03 * t,
          lerp(P.thrust[2]!, P.peak[2]!, hold),
        );
        _toe.set(P.toeThrust[0]!, P.toeThrust[1]!, P.toeThrust[2]!);
      } else {
        const t = (u - 0.42) / 0.58;
        const e = Math.pow(t, 1.5);
        along(P.thrust, P.chamber, P.stow, e, _a);
        _toe.set(
          lerp(P.toeThrust[0]!, P.toeStart[0]!, e),
          lerp(P.toeThrust[1]!, P.toeStart[1]!, e),
          lerp(P.toeThrust[2]!, P.toeStart[2]!, e),
        );
      }
      _h.set(P.hip[0]!, P.hip[1]!, P.hip[2]!);
      this.place(this.legs[1]!, _h, _a, _pole.set(0.22, 1, 0.14), _toe);
      return;
    }

    if (move === 'diveKick') {
      // Double-leg flying dropkick: both boots snap out side-by-side straight through center-screen!
      setLegVisible(this.legs[0]!, true);
      setLegVisible(this.legs[1]!, true);
      const P = LEG_POSES.diveKick;
      const flutter = Math.sin(this.time * 95) * 0.012;
      for (let i = 0; i < 2; i++) {
        const isR = i === 1;
        const hip = isR ? P.hipR : P.hipL;
        const start = isR ? P.startR : P.startL;
        const chamber = isR ? P.chamberR : P.chamberL;
        const thrust = isR ? P.thrustR : P.thrustL;
        const stow = isR ? P.stowR : P.stowL;
        const lag = isR ? 0 : 0.025;
        const uu = clamp((u - lag) / (1 - lag));
        if (uu < 0.14) {
          const t = 1 - (1 - uu / 0.14) ** 4;
          along(start, chamber, thrust, t, _a);
          _toe.set(
            lerp(P.toeStart[0]!, P.toeThrust[0]!, t),
            lerp(P.toeStart[1]!, P.toeThrust[1]!, t),
            lerp(P.toeStart[2]!, P.toeThrust[2]!, t),
          );
        } else if (uu < 0.68) {
          const t = (uu - 0.14) / 0.54;
          const sag = Math.sin(t * Math.PI) * 0.03;
          _a.set(
            thrust[0]! + (isR ? 1 : -1) * 0.015 * Math.sin(t * Math.PI),
            thrust[1]! + sag + flutter * (isR ? 1 : -1),
            thrust[2]! - 0.05 * Math.sin(t * Math.PI),
          );
          _toe.set(P.toeThrust[0]!, P.toeThrust[1]!, P.toeThrust[2]!);
        } else {
          const t = (uu - 0.68) / 0.32;
          const e = Math.pow(t, 1.45);
          along(thrust, chamber, stow, e, _a);
          _toe.set(
            lerp(P.toeThrust[0]!, P.toeStart[0]!, e),
            lerp(P.toeThrust[1]!, P.toeStart[1]!, e),
            lerp(P.toeThrust[2]!, P.toeStart[2]!, e),
          );
        }
        _h.set(hip[0]!, hip[1]!, hip[2]!);
        this.place(this.legs[i]!, _h, _a, _pole.set(isR ? 0.25 : -0.25, 1, 0.16), _toe);
      }
      return;
    }

    if (move === 'flyingSideKick') {
      this.sideKickPose(phaseU(u, FLYING_SIDE_KICK_TIMING));
      return;
    }

    if (move === 'flyingKnee') {
      this.kneePose(u);
      return;
    }

    if (move === 'legSweepL' || move === 'legSweepR') {
      // Placeholder: the bracing boot low, the sweeping shin whipping across the bottom of the view toward the strafe side.
      const m = move === 'legSweepR' ? -1 : 1;
      u = phaseU(u, LEG_SWEEP_TIMING);
      setLegVisible(this.legs[0]!, true);
      setLegVisible(this.legs[1]!, true);
      const P = LEG_POSES.legSweep;
      const shake = Math.sin(this.time * 42) * 0.006;
      _h.set(P.hipL[0]! * m, P.hipL[1]!, P.hipL[2]!);
      _a.set(P.footL[0]! * m, P.footL[1]! + shake, P.footL[2]!);
      _toe.set(-0.2 * m, 0.82, -0.54);
      this.place(this.legs[0]!, _h, _a, _pole.set(-0.35 * m, 1, 0.1), _toe);

      if (u < 0.56) {
        const t = 1 - (1 - u / 0.56) ** 3;
        along(P.fromR, P.midR, P.toR, t, _a);
        _a.x *= m;
        _toe.set(lerp(0.6, -0.75, t) * m, 0.36, -0.62);
      } else {
        const t = (u - 0.56) / 0.44;
        const e = t * t;
        _a.set(
          lerp(P.toR[0]!, P.stowR[0]!, e) * m,
          lerp(P.toR[1]!, P.stowR[1]!, e),
          lerp(P.toR[2]!, P.stowR[2]!, e),
        );
        _toe.set(-0.2 * m, 0.6, -0.75);
      }
      _h.set(P.hipR[0]! * m, P.hipR[1]!, P.hipR[2]!);
      this.place(this.legs[1]!, _h, _a, _pole.set(0.45 * m, 0.85, 0.2), _toe);
      return;
    }

    if (move === 'slideTackle') {
      this.tacklePose(phaseU(u, SLIDE_TACKLE_TIMING));
      return;
    }

    if (move === 'roundhouseL' || move === 'roundhouseR' || move === 'tornadoL' || move === 'tornadoR') {
      // Roundhouse (grounded whip) & Tornado (high dramatic aerial spinning whip):
      // Kicking LEFT swings the RIGHT leg from +X -> -X across screen; kicking RIGHT swings the LEFT leg from -X -> +X.
      const kickRight = move === 'roundhouseR' || move === 'tornadoR';
      const tornado = move === 'tornadoL' || move === 'tornadoR';
      const dir = kickRight ? 1 : -1;
      const strikeIdx = kickRight ? 0 : 1;
      const otherIdx = 1 - strikeIdx;
      setLegVisible(this.legs[strikeIdx]!, true);
      // Tornado briefly flashes the chambering knee at the bottom as you spin into the whip.
      const showChamber = tornado && u < 0.26;
      setLegVisible(this.legs[otherIdx]!, showChamber);
      if (showChamber) {
        const ct = Math.sin((u / 0.26) * Math.PI);
        _h.set(dir * 0.16, -0.46, 0.14);
        _a.set(dir * lerp(0.24, 0.08, ct), lerp(-0.82, -0.34, ct), lerp(0.06, -0.42, ct));
        _toe.set(dir * 0.3, 0.35, -0.88);
        this.place(this.legs[otherIdx]!, _h, _a, _pole.set(dir * 0.45, 1, 0.1), _toe);
      }

      const spanX = tornado ? 0.72 : 0.58;
      const yPeak = tornado ? 0.04 : -0.08;
      const zPeak = tornado ? -1.08 : -0.94;
      const fromX = -dir * spanX;
      const toX = dir * spanX;
      const windEnd = tornado ? 0.18 : 0.12;
      const whipEnd = tornado ? 0.58 : 0.48;

      if (u < windEnd) {
        const t = 1 - (1 - u / windEnd) ** 3;
        _a.set(lerp(-dir * 0.26, fromX, t), lerp(-0.84, yPeak - 0.14, t), lerp(0.08, -0.48, t));
        _toe.set(-dir * 0.65, 0.28, -0.70);
      } else if (u < whipEnd) {
        const t = (u - windEnd) / (whipEnd - windEnd);
        const s = 1 - (1 - t) ** 3;
        const arc = Math.sin(s * Math.PI);
        _a.set(
          lerp(fromX, toX, s),
          yPeak + arc * (tornado ? 0.08 : 0.03) - (1 - arc) * 0.10,
          lerp(-0.48, -0.68, s) + arc * (zPeak + 0.58),
        );
        _toe.set(dir * lerp(-0.4, 0.92, s), 0.18, lerp(-0.85, -0.34, s));
      } else {
        const t = (u - whipEnd) / (1 - whipEnd);
        const e = Math.pow(t, 1.45);
        _a.set(lerp(toX, -dir * 0.22, e), lerp(yPeak - 0.10, -0.90, e), lerp(-0.68, 0.10, e));
        _toe.set(dir * 0.4, 0.35, -0.84);
      }
      _h.set(-dir * 0.16, -0.44, 0.14);
      this.place(this.legs[strikeIdx]!, _h, _a, _pole.set(-dir * 0.85, 0.55, 0.15), _toe);
      return;
    }

    if (move === 'wallKickL' || move === 'wallKickR') {
      // Placeholder until the animation pass: the same straight drive as the flying side kick, keyed to the wall kick's phases.
      this.sideKickPose(phaseU(u, WALL_KICK_TIMING));
      return;
    }

    // Head stomp (curb stomp / downward push kick):
    //   0.00..0.24  High bent-knee chamber: thigh climbs with smoothstep weight through a ~56° tuck into a ~76° high knee.
    //   0.24..0.30  Loaded apex beat: crisp micro-coil tightening the bend (~74°) right over the victim before firing straight down.
    //   0.30..0.39  Explosive piston extension: knee violently straightens (~74° -> ~160°) driving the flat sole down along -Z into the skull.
    //   0.39..0.70  Heavy weight-bearing crush-grind hold inside lower-center frame while the head bursts underneath.
    //   0.70..1.00  Knee re-bends low through `retractMid` off the bottom-right edge while the weapon draws back up.
    setLegVisible(this.legs[0]!, false);
    setLegVisible(this.legs[1]!, true);
    const P = LEG_POSES.stomp;
    let hx = P.hip[0]!, hy = P.hip[1]!, hz = P.hip[2]!;
    let px = P.poleChamber[0]!, py = P.poleChamber[1]!, pz = P.poleChamber[2]!;
    if (u < 0.24) {
      const lin = u / 0.24;
      const t = lin * lin * (3 - 2 * lin);
      along(P.start, P.liftMid, P.poised, t, _a);
      hx = lerp(P.hip[0]!, P.hipChamber[0]!, t);
      hy = lerp(P.hip[1]!, P.hipChamber[1]!, t);
      hz = lerp(P.hip[2]!, P.hipChamber[2]!, t);
      px = lerp(P.poleCrush[0]!, P.poleChamber[0]!, t);
      py = lerp(P.poleCrush[1]!, P.poleChamber[1]!, t);
      pz = lerp(P.poleCrush[2]!, P.poleChamber[2]!, t);
      _toe.set(
        lerp(P.toeStart[0]!, P.toePoised[0]!, t),
        lerp(P.toeStart[1]!, P.toePoised[1]!, t),
        lerp(P.toeStart[2]!, P.toePoised[2]!, t),
      );
    } else if (u < 0.30) {
      // Loaded apex beat: slight tight upward/inward coil pulling the boot closer to hip right before firing down.
      const t = (u - 0.24) / 0.06;
      const coil = Math.sin(t * Math.PI * 0.5);
      _a.set(
        P.poised[0]!,
        P.poised[1]! + 0.008 * coil,
        P.poised[2]! + 0.014 * coil,
      );
      hx = P.hipChamber[0]!;
      hy = P.hipChamber[1]! + 0.006 * coil;
      hz = P.hipChamber[2]!;
      _toe.set(P.toePoised[0]!, P.toePoised[1]!, P.toePoised[2]!);
    } else if (u < 0.39) {
      // Explosive downward push kick: knee pistons from acute chamber (~74°) to locked straight (~160°).
      const lin = (u - 0.30) / 0.09;
      const t = Math.pow(lin, 1.75);
      const peakY = P.poised[1]! + 0.008;
      const peakZ = P.poised[2]! + 0.014;
      _a.set(
        lerp(P.poised[0]!, P.crush[0]!, t),
        lerp(peakY, P.crush[1]!, t),
        lerp(peakZ, P.crush[2]!, t),
      );
      hx = lerp(P.hipChamber[0]!, P.hipCrush[0]!, t);
      hy = lerp(P.hipChamber[1]! + 0.006, P.hipCrush[1]!, t);
      hz = lerp(P.hipChamber[2]!, P.hipCrush[2]!, t);
      px = lerp(P.poleChamber[0]!, P.poleCrush[0]!, t);
      py = lerp(P.poleChamber[1]!, P.poleCrush[1]!, t);
      pz = lerp(P.poleChamber[2]!, P.poleCrush[2]!, t);
      _toe.set(
        lerp(P.toePoised[0]!, P.toeCrush[0]!, t),
        lerp(P.toePoised[1]!, P.toeCrush[1]!, t),
        lerp(P.toePoised[2]!, P.toeCrush[2]!, t),
      );
    } else if (u < 0.70) {
      // Heavy weight-bearing crush-grind hold inside the lower-center frame while the skull bursts underneath.
      const t = (u - 0.39) / 0.31;
      const grind = Math.sin(this.time * 165) * 0.012 * (1 - t);
      _a.set(
        P.crush[0]! + grind,
        P.crush[1]! - 0.030 * Math.sin(t * Math.PI),
        P.crush[2]! - 0.020 * (1 - t),
      );
      hx = P.hipCrush[0]!;
      hy = P.hipCrush[1]!;
      hz = P.hipCrush[2]!;
      px = P.poleCrush[0]!;
      py = P.poleCrush[1]!;
      pz = P.poleCrush[2]!;
      _toe.set(P.toeCrush[0]!, P.toeCrush[1]!, P.toeCrush[2]!);
    } else {
      // Natural low knee re-bend as the boot peels off the skull and lowers cleanly out of the bottom-right frame.
      const t = (u - 0.70) / 0.30;
      const e = Math.pow(t, 1.3);
      along(P.crush, P.retractMid, P.stow, e, _a);
      hx = lerp(P.hipCrush[0]!, P.hip[0]!, e);
      hy = lerp(P.hipCrush[1]!, P.hip[1]!, e);
      hz = lerp(P.hipCrush[2]!, P.hip[2]!, e);
      px = P.poleCrush[0]!;
      py = P.poleCrush[1]!;
      pz = P.poleCrush[2]!;
      _toe.set(
        lerp(P.toeCrush[0]!, P.toeStart[0]!, e),
        lerp(P.toeCrush[1]!, P.toeStart[1]!, e),
        lerp(P.toeCrush[2]!, P.toeStart[2]!, e),
      );
    }
    _h.set(hx, hy, hz);
    this.place(this.legs[1]!, _h, _a, _pole.set(px, py, pz), _toe);
  }

  /**
   * Flying side kick, by phase of the move:
   *   0.00..0.16  chamber: boot comes up from below into a high, tight knee with the toes turning in.
   *   0.16..0.30  drive: the leg extends straight out through center-screen, the hip turning in behind it.
   *   0.30..0.70  flight: held out, blade of the foot first, the body flying behind it.
   *   0.70..1.00  draw back down and out of view.
   */
  private sideKickPose(u: number): void {
    const P = LEG_POSES.sideKick;
    setLegVisible(this.legs[1]!, true);
    // The trailing leg tucked under the body: only glimpsed at the bottom left while the kick is out.
    const tuck = u > 0.08 && u < 0.8;
    setLegVisible(this.legs[0]!, tuck);
    if (tuck) {
      const k = Math.sin(clamp((u - 0.08) / 0.72) * Math.PI);
      _h.set(P.tuckHip[0]!, P.tuckHip[1]!, P.tuckHip[2]!);
      _a.set(P.tuckFoot[0]!, P.tuckFoot[1]! + 0.12 * k, P.tuckFoot[2]! - 0.1 * k);
      _toe.set(0.2, -0.3, -0.93);
      this.place(this.legs[0]!, _h, _a, _pole.set(-0.2, 0.6, -1), _toe);
    }

    let hipT = 0;
    let poleT = 0;
    if (u < 0.16) {
      const t = 1 - (1 - u / 0.16) ** 3;
      lerp3(P.start, P.chamber, t, _a);
      lerp3(P.toeStart, P.toeChamber, t, _toe);
    } else if (u < 0.30) {
      const t = 1 - (1 - (u - 0.16) / 0.14) ** 4;
      lerp3(P.chamber, P.thrust, t, _a);
      lerp3(P.toeChamber, P.toeThrust, t, _toe);
      hipT = t;
      poleT = t;
    } else if (u < 0.70) {
      const t = (u - 0.30) / 0.40;
      const flutter = Math.sin(this.time * 90) * 0.008 * (1 - t);
      _a.set(P.thrust[0]! + flutter, P.thrust[1]! + flutter * 0.6 - 0.04 * t, P.thrust[2]! + 0.03 * t);
      _toe.set(P.toeThrust[0]!, P.toeThrust[1]!, P.toeThrust[2]!);
      hipT = 1;
      poleT = 1;
    } else {
      const t = (u - 0.70) / 0.30;
      const e = Math.pow(t, 1.4);
      along(P.thrust, P.chamber, P.stow, e, _a);
      lerp3(P.toeThrust, P.toeStart, e, _toe);
      hipT = 1 - e;
      poleT = 1 - e;
    }
    lerp3(P.hip, P.hipDrive, hipT, _h);
    lerp3(P.poleChamber, P.poleThrust, poleT, _pole);
    this.place(this.legs[1]!, _h, _a, _pole, _toe);
  }

  /**
   * Flying knee, by phase of the move:
   *   0.00..0.20  drive: thigh swings up from hanging to forward-and-up, shin folding back under it, hips driving forward.
   *   0.20..0.58  the knee keeps rising into the target.
   *   0.58..1.00  the leg drops away below the view.
   */
  private kneePose(u: number): void {
    const P = LEG_POSES.knee;
    setLegVisible(this.legs[0]!, false);
    setLegVisible(this.legs[1]!, true);
    let hipT: number;
    if (u < 0.20) {
      const t = 1 - (1 - u / 0.20) ** 3;
      lerp3(P.thighStart, P.thighDrive, t, _k);
      lerp3(P.shinStart, P.shinDrive, t, _d);
      lerp3(P.toeStart, P.toeDrive, t, _toe);
      hipT = t;
    } else if (u < 0.58) {
      const t = (u - 0.20) / 0.38;
      const s = Math.sin(t * Math.PI * 0.5);
      lerp3(P.thighDrive, P.thighPeak, s, _k);
      _d.set(P.shinDrive[0]!, P.shinDrive[1]!, P.shinDrive[2]!);
      _toe.set(P.toeDrive[0]!, P.toeDrive[1]!, P.toeDrive[2]!);
      hipT = 1;
    } else {
      const t = (u - 0.58) / 0.42;
      const e = Math.pow(t, 1.3);
      lerp3(P.thighPeak, P.thighStart, e, _k);
      lerp3(P.shinDrive, P.shinStart, e, _d);
      lerp3(P.toeDrive, P.toeStart, e, _toe);
      hipT = 1 - e;
    }
    lerp3(P.hip, P.hipDrive, hipT, _h);
    // Knee from the thigh's direction, ankle from the shin's; the pole puts the bend exactly at that knee.
    const knee = _kneePt.copy(_h).addScaledVector(_k.normalize(), THIGH);
    _a.copy(knee).addScaledVector(_d.normalize(), SHIN * 0.98);
    _pole.copy(knee).sub(_mid.addVectors(_h, _a).multiplyScalar(0.5));
    this.place(this.legs[1]!, _h, _a, _pole, _toe);
  }

  /**
   * Slide tackle, a placeholder until the animation pass: the left leg braced along the slide as in a slide, the right knee
   * chambering then driving the boot straight ahead low, sole first.
   */
  private tacklePose(u: number): void {
    const S = LEG_POSES.slide;
    setLegVisible(this.legs[0]!, true);
    setLegVisible(this.legs[1]!, true);
    _toe.set(S.toe[0]!, S.toe[1]!, S.toe[2]!);
    this.place(this.legs[0]!, _h.set(S.hipL[0]!, S.hipL[1]!, S.hipL[2]!), _a.set(S.footL[0]!, S.footL[1]!, S.footL[2]!), _pole.set(-0.1, 1, 0), _toe);
    const P = LEG_POSES.tackle;
    if (u < 0.16) {
      const t = 1 - (1 - u / 0.16) ** 3;
      lerp3(P.start, P.chamber, t, _a);
      lerp3(P.toeStart, P.toeThrust, t, _toe);
    } else if (u < 0.30) {
      const t = 1 - (1 - (u - 0.16) / 0.14) ** 4;
      lerp3(P.chamber, P.thrust, t, _a);
      _toe.set(P.toeThrust[0]!, P.toeThrust[1]!, P.toeThrust[2]!);
    } else if (u < 0.70) {
      _a.set(P.thrust[0]!, P.thrust[1]! + Math.sin(this.time * 40) * 0.006, P.thrust[2]!);
      _toe.set(P.toeThrust[0]!, P.toeThrust[1]!, P.toeThrust[2]!);
    } else {
      const e = Math.pow((u - 0.70) / 0.30, 1.4);
      lerp3(P.thrust, P.start, e, _a);
      lerp3(P.toeThrust, P.toeStart, e, _toe);
    }
    this.place(this.legs[1]!, _h.set(S.hipR[0]!, S.hipR[1]!, S.hipR[2]!), _a, _pole.set(0.2, 1, 0), _toe);
  }

  /** Two-bone solve from hip to ankle. Out of reach, the hip follows the foot: it is off screen and never seen to move. */
  private place(leg: Leg, hip: THREE.Vector3, ankle: THREE.Vector3, pole: THREE.Vector3, toe: THREE.Vector3): void {
    _d.subVectors(ankle, hip);
    let d = _d.length();
    const reach = (THIGH + SHIN) * 0.985;
    if (d > reach) {
      hip.addScaledVector(_d, 1 - reach / d);
      _d.subVectors(ankle, hip);
      d = reach;
    }
    _d.normalize();
    const a = (THIGH * THIGH - SHIN * SHIN + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, THIGH * THIGH - a * a));
    _up.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
    _k.copy(hip).addScaledVector(_d, a).addScaledVector(_up, h);

    leg.thigh.position.copy(hip);
    lookAlong(_d.subVectors(_k, hip), _up, leg.thigh.quaternion);
    leg.shin.position.copy(_k);
    _d.subVectors(ankle, _k);
    lookAlong(_d, _up, leg.shin.quaternion);
    leg.boot.position.copy(ankle);
    // The top of the foot faces back up the shin.
    lookAlong(toe, _d.negate(), leg.boot.quaternion);
  }
}
