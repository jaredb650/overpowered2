/**
 * First-person legs: the slide, the vault, and every kick. Three rigid pieces a leg (thigh, shin, boot), six draw calls, and
 * only while one of those is playing.
 *
 * The slide and vault poses live here and are written in the body's frame, with the eye at the origin, and the whole rig
 * turns against the look's pitch. So level eyes see the boots at the bottom of a slide, and looking down shows the legs
 * under them. The kicks' poses, cues and laws live in `kicks/` (one file a family, kicks-and-parkour plan 4.2); this file
 * builds each kick's frame, asks `KICK_DEFS[move].anim` for both legs and the gun's dip, and places the meshes.
 */
import * as THREE from 'three';
import type { MovePose } from '../../core/contracts';
import type { KickMove } from '../../core/gameplay';
import { clamp } from '../../core/math';
import { KICK_DEFS } from './kicks';
import { SHIN, THIGH, along, hipOf, kneeOf } from './kicks/solve';
import type { KickFrame, KickOut, LegPose } from './kicks/types';
import { bakeAo } from './kit/ao';
import { F } from './kit/finishes';
import type { Kit } from './kit/kit';
import { layerGeometry, type Mesher, type V3 } from './kit/mesher';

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
const _eh = new THREE.Vector3();
const _ea = new THREE.Vector3();
const _ep = new THREE.Vector3();
const _et = new THREE.Vector3();
const _es = new THREE.Vector3();
/** The middle of the sole's tread, in the boot's own frame (ankle at the origin, toe along -Z, sole along -Y). */
const SOLE: readonly [number, number, number] = [0, -0.112, -0.07];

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
};

const newPose = (): LegPose => ({
  hip: new THREE.Vector3(), ankle: new THREE.Vector3(), pole: new THREE.Vector3(0, 1, 0), toe: new THREE.Vector3(0, 0, -1), visible: false,
});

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
  /** `kickTime` when the kick landed (`hit`), -1 before. */
  private hitAt = -1;
  private variant = 0;
  private aim = 0;
  private dip = 0;
  private readonly frame: KickFrame = { t: 0, u: 0, duration: 0, hitT: -1, time: 0, variant: 0, aim: 0 };
  private readonly out: KickOut = { L: newPose(), R: newPose(), dip: 0 };
  private execOverride = false;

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

  /**
   * An execution poses one leg itself (the other is hidden), in view space (x right, y up, -z ahead, metres from the eye):
   * the hip, the middle of the boot's sole (`sole`), the way the knee bends (`pole`) and the way the toes point (`toe`).
   * The leg is solved as every kick's is (hip to ankle, `kicks/solve.ts`), with the ankle found so that the middle of the
   * sole lands on `sole`. Writes the solved joints (view space) into `out` when given: the hip as used (pulled toward the
   * foot when the foot is out of reach), the knee, the ankle and the middle of the sole.
   */
  poseExecLeg(
    side: 'L' | 'R', hip: THREE.Vector3, sole: THREE.Vector3, pole: THREE.Vector3, toe: THREE.Vector3,
    out?: { hip: THREE.Vector3; knee: THREE.Vector3; ankle: THREE.Vector3; sole: THREE.Vector3 },
  ): void {
    this.execOverride = true;
    this.root.visible = true;
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    const i = side === 'L' ? 0 : 1;
    const leg = this.legs[i]!;
    setLegVisible(this.legs[1 - i]!, false);
    setLegVisible(leg, true);
    _ea.copy(sole);
    for (let n = 0; n < 4; n++) {
      this.place(leg, _eh.copy(hip), _ep.copy(_ea), _et.copy(pole), _es.copy(toe));
      _es.set(SOLE[0], SOLE[1], SOLE[2]).applyQuaternion(leg.boot.quaternion).add(leg.boot.position);
      _ea.add(_ep.subVectors(sole, _es));
    }
    this.place(leg, _eh.copy(hip), _ep.copy(_ea), _et.copy(pole), _es.copy(toe));
    if (out) {
      out.hip.copy(leg.thigh.position);
      out.knee.copy(leg.shin.position);
      out.ankle.copy(leg.boot.position);
      out.sole.set(SOLE[0], SOLE[1], SOLE[2]).applyQuaternion(leg.boot.quaternion).add(leg.boot.position);
    }
  }

  /** The execution's leg is over: the legs go back to the kicks, the slide and the vault, hidden until one of them plays. */
  clearExecLeg(): void {
    if (!this.execOverride) return;
    this.execOverride = false;
    this.root.visible = false;
  }

  /** Starts a first-person leg strike animation over `seconds`; `variant` picks the shape of a move that has more than one. */
  kick(move: KickMove, seconds: number, variant = 0): void {
    this.execOverride = false;
    this.kickMove = move;
    this.kickTime = 0;
    this.kickDuration = Math.max(seconds, 0.12);
    this.hitAt = -1;
    this.variant = variant;
    this.aim = 0;
    this.dip = 0;
  }

  /** The kick landed: its animation takes the load from now (`KickFrame.hitT`). Once a kick. */
  hit(strength: number): void {
    if (!this.kickMove || this.hitAt >= 0 || strength <= 0) return;
    this.hitAt = this.kickTime;
  }

  /** How far above (+) or below (-) the usual line the target is at full reach, metres (`KickFrame.aim`). */
  setAim(metres: number): void {
    this.aim = clamp(metres, -0.35, 0.45);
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

  /** 0..1 weapon dip factor while the leg is in view, so the held gun whips aside cleanly without swapping. Set by the move's animation. */
  get kickDip(): number {
    if (!this.kickMove || this.kickDuration <= 0) return 0;
    return this.dip;
  }

  update(pose: MovePose | null, pitch: number, dt: number): void {
    if (this.execOverride) {
      this.root.visible = true;
      return;
    }
    if (this.kickMove) {
      this.kickTime += dt;
      if (this.kickTime >= this.kickDuration) {
        this.kickMove = null;
      } else {
        this.time += dt;
        this.updateKick(this.kickMove, clamp(this.kickTime / this.kickDuration), pitch);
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

  /** Poses the legs for a kick: builds its frame, asks the move's animation for both legs and the dip, places them. */
  private updateKick(move: KickMove, u: number, pitch: number): void {
    const def = KICK_DEFS[move];
    this.root.visible = true;
    // View space: fixed to the screen. Body space: the same axes turned against the look's pitch, as the slide's legs are.
    this.root.rotation.set(def.space === 'body' ? -clamp(pitch, -1.2, 1.2) : 0, 0, 0);
    this.root.position.set(0, 0, 0);
    const f = this.frame;
    f.t = this.kickTime;
    f.u = u;
    f.duration = this.kickDuration;
    f.hitT = this.hitAt < 0 ? -1 : this.kickTime - this.hitAt;
    f.time = this.time;
    f.variant = this.variant;
    f.aim = this.aim;
    const out = this.out;
    def.anim(f, out);
    for (let i = 0; i < 2; i++) {
      const pose = i === 0 ? out.L : out.R;
      const leg = this.legs[i]!;
      setLegVisible(leg, pose.visible);
      if (pose.visible) this.place(leg, _h.copy(pose.hip), _a.copy(pose.ankle), _pole.copy(pose.pole), _toe.copy(pose.toe));
    }
    this.dip = out.dip;
  }

  /** Two-bone solve from hip to ankle (`kicks/solve.ts`). Out of reach, the hip follows the foot: it is off screen and never seen to move. */
  private place(leg: Leg, hip: THREE.Vector3, ankle: THREE.Vector3, pole: THREE.Vector3, toe: THREE.Vector3): void {
    kneeOf(hip, ankle, pole, _k);
    hipOf(hip, ankle, hip);
    _d.subVectors(ankle, hip).normalize();
    _up.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();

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
