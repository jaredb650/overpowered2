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
import type { BodyHolds, LimbHold, MovePose } from '../../core/contracts';
import type { KickMove } from '../../core/gameplay';
import { clamp, lerp, smoothstep } from '../../core/math';
import type { BodyView } from './bodyView';
import { KICK_DEFS } from './kicks';
import { blendHinge } from './kicks/keyed';
import { SHIN, THIGH, along, hipOf, kneeOf } from './kicks/solve';
import type { KickFrame, KickOut, LegPose } from './kicks/types';
import { bakeAo } from './kit/ao';
import { F } from './kit/finishes';
import type { Kit } from './kit/kit';
import { layerGeometry, type Mesher, type V3 } from './kit/mesher';

/** Where a hidden rig waits, below the view. */
const STOW = 0.7;
/** How many times its own length the thigh is drawn for an execution's knee (`poseExecKnee`). */
const EXEC_THIGH = 1.35;
/** And for an execution's leg drawn at its true size: far enough back that its cut end is never in the picture. */
const TRUE_THIGH = 2.4;
/** Seconds a kick cut short is blended into the next. */
const CUT_BLEND = 0.09;
const LEGS_SLIDE = 1;
const LEGS_HOLDS = 3;
const LEGS_ROLL = 4;
const HALF_HEIGHT = Math.tan(29 * Math.PI / 180);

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
    // Full quadriceps and the high bulge of the calf taper into the joints.
    const muscle = length > 0.4 ? Math.sin(Math.PI * k) * (0.006 + 0.011 * k) : 0;
    const r = r1 + (r0 - r1) * k + muscle;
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
  limb(m, THIGH, 0.096, 0.069, 0.0032);
  m.use(F.fabricDark);
  m.at([0, 0, -0.31], null, () => limb(m, 0.027, 0.086, 0.082, 0.001));
  m.use(F.webbing);
  m.at([0, 0, -0.335], null, () => limb(m, 0.024, 0.084, 0.082, 0));
  // Cargo pocket on the outside, and the strap of a drop holster.
  m.use(F.fabric);
  m.at([0.07, 0, -0.2], [0, 0, 0], () => m.box(0.03, 0.1, 0.13, 0.008));
  m.use(F.webbing);
  m.at([0, 0, -0.1], null, () => limb(m, 0.03, 0.101, 0.101, 0));
}

function shin(m: Mesher): void {
  m.use(F.fabricDark);
  limb(m, SHIN, 0.067, 0.048, 0.0025);
  // Round, padded joint. The cap wraps over the knee even when the heel folds under the thigh.
  m.use(F.webbing);
  m.lathe([[0, 0.068], [0.038, 0.059], [0.063, 0.036], [0.073, 0.008], [0.069, -0.050], [0, -0.06]], 16, { smooth: 65 });
  m.use(F.polymer);
  m.at([0, 0.040, -0.015], [0.18, 0, 0], () => m.box(0.139, 0.064, 0.145, 0.023));
  m.use(F.polymerGrey);
  m.at([0, 0.056, -0.012], [0.24, 0, 0], () => {
    m.top([[-0.059, 0.036], [-0.044, 0.066], [0.044, 0.066], [0.059, 0.036],
      [0.051, -0.049], [0.029, -0.07], [-0.029, -0.07], [-0.051, -0.049]], 0.048, { bevel: 0.009 });
    m.use(F.carbon);
    m.at([0, 0.025, 0.001], null, () => m.box(0.076, 0.012, 0.087, 0.004, 0.012));
    m.use(F.bureauRed);
    m.at([0, 0.031, 0.015], null, () => m.box(0.053, 0.002, 0.009, 0.0006));
  });
  for (const s of [-1, 1]) {
    m.use(F.polymerGrey);
    m.at([s * 0.064, 0.009, 0], [0, Math.PI / 2, 0], () => m.cyl(0.038, 0.020, 12, 0.004));
    m.use(F.steelDark);
    m.at([s * 0.074, 0.009, 0], [0, Math.PI / 2, 0], () => m.cyl(0.018, 0.005, 8, 0.001));
  }
  m.use(F.webbing);
  m.at([0, 0, -0.104], null, () => limb(m, 0.030, 0.079, 0.077, 0));
  m.at([0, 0, -0.248], null, () => limb(m, 0.028, 0.068, 0.065, 0));
  m.use(F.polymerGrey);
  m.at([0, 0.058, -0.195], [-0.073, 0, 0], () => {
    m.top([[-0.055, 0.092], [0, 0.107], [0.055, 0.092], [0.036, -0.102], [0, -0.115], [-0.036, -0.102]],
      0.026, { bevel: 0.006 });
    m.use(F.carbon);
    m.at([0, 0.014, 0], null, () => m.box(0.066, 0.012, 0.18, 0.004));
    for (let i = 0; i < 3; i++) {
      m.use(i === 0 ? F.bureauRed : F.polymerGrey);
      m.at([0, 0.020, 0.062 - i * 0.018], [0, -0.21, 0], () => m.box(0.061, 0.004, 0.008, 0.001));
    }
  });
  // The cuff belongs to the shin. A cuff rigidly attached to the foot sticks out into space on a pointed toe.
  m.use(F.leather);
  m.lathe([[0, -0.29], [0.058, -0.29], [0.064, -0.30], [0.053, -0.38], [0.054, -0.44], [0, -0.46]], 16);
  m.use(F.rubber);
  for (const z of [-0.31, -0.338, -0.366]) {
    m.at([0, 0, z], null, () => m.cyl(0.064 + (z + 0.31) * 0.11, 0.018, 16, 0.004));
  }
}

/** Ankle at the origin, toe along -Z, sole along -Y. The heel and tread keep the execution contact point. */
function boot(m: Mesher): void {
  m.use(F.leather);
  m.side([[0.061, -0.087], [0.059, 0.022], [0.031, 0.047], [-0.040, 0.044], [-0.13, -0.003],
    [-0.202, -0.012], [-0.216, -0.038], [-0.211, -0.078], [-0.162, -0.087]], 0.108, { bevel: 0.012 });
  m.use(F.leatherGrey);
  m.at([0, -0.041, -0.181], [0.07, 0, 0], () => m.box(0.117, 0.081, 0.084, 0.016, 0.025));
  m.use(F.rubber);
  m.at([0, -0.039, 0.032], null, () => m.box(0.116, 0.097, 0.076, 0.014));
  m.use(F.polymerGrey);
  m.at([0, -0.028, 0.067], null, () => m.box(0.086, 0.025, 0.012, 0.004));
  // Padded tongue, crossed lacing and eyelets are seen from above on a straight kick.
  m.at([0, 0.021, -0.089], [-0.46, 0, 0], () => {
    m.use(F.fabricDark);
    m.box(0.072, 0.019, 0.112, 0.006);
    for (let i = 0; i < 4; i++) {
      for (const s of [-1, 1]) {
        const z = -0.038 + i * 0.023;
        m.use(F.steelDark);
        m.at([0.039 * s, 0.009, z], [Math.PI / 2, 0, 0], () => m.cyl(0.007, 0.008, 8, 0.001));
        m.use(F.webbing);
        m.at([0, 0.014, z + 0.008], [0, s * 0.23, 0], () => m.box(0.081, 0.005, 0.007, 0.0015));
      }
    }
  });
  m.use(F.rubber);
  m.at([0, -0.095, -0.07], null, () => m.box(0.12, 0.026, 0.283, 0.009));
  m.at([0, -0.114, 0.03], null, () => m.box(0.112, 0.021, 0.074, 0.005));
  for (let i = 0; i < 5; i++) {
    for (const s of [-1, 1]) {
      m.at([s * 0.032, -0.112, -0.045 - i * 0.034], [0, s * 0.25, 0], () => m.box(0.056, 0.015, 0.018, 0.003));
    }
  }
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
  /**
   * A landing roll, in the view and not the body: the head goes over with the knees, so they stay in front of it. Tucked they
   * fill the bottom of the picture, shins crossed low. They come up from under it and go down again to the floor.
   */
  roll: {
    hip: [0.13, -0.47, 0.0],
    away: [0.16, -1.05, -0.2], tuck: [0.14, -0.41, -0.6], land: [0.17, -0.98, -0.46],
  },
};

const newPose = (): LegPose => ({
  hip: new THREE.Vector3(), ankle: new THREE.Vector3(), pole: new THREE.Vector3(0, 1, 0), toe: new THREE.Vector3(0, 0, -1), visible: false,
});

const copyPose = (to: LegPose, from: LegPose): void => {
  to.hip.copy(from.hip);
  to.ankle.copy(from.ankle);
  to.pole.copy(from.pole);
  to.toe.copy(from.toe);
  to.visible = from.visible;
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
  /** `kickTime` when the kick landed (`hit`), -1 before. */
  private hitAt = -1;
  private variant = 0;
  private aim = 0;
  private dip = 0;
  private entryDip = 0;
  private readonly frame: KickFrame = { t: 0, u: 0, duration: 0, hitT: -1, time: 0, variant: 0, aim: 0 };
  private readonly out: KickOut = { L: newPose(), R: newPose(), dip: 0 };
  /**
   * A kick cut short by the next (the chain): the legs as they were, and seconds since. The new kick's legs are blended in from
   * them, and a leg it does not use drops out of the picture, so a leg never vanishes or jumps.
   */
  private readonly was: readonly [LegPose, LegPose] = [newPose(), newPose()];
  private wasSince = CUT_BLEND;
  private hingeCut = false;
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
   * Pass soleUp for a planted boot. Its rotation then follows the contact plane even as the shin passes the toe axis.
   * `squash`: the points and directions are then in the world camera's space and the drawn leg is narrowed by this much, so
   * a leg standing on something in the world is the size a leg is there even when the hands' view is narrower than the
   * world's (1 when they are the same). The thigh of such a leg is drawn on back out of the picture.
   */
  poseExecLeg(
    side: 'L' | 'R', hip: THREE.Vector3, sole: THREE.Vector3, pole: THREE.Vector3, toe: THREE.Vector3,
    out?: { hip: THREE.Vector3; knee: THREE.Vector3; ankle: THREE.Vector3; sole: THREE.Vector3 },
    soleUp?: THREE.Vector3, squash?: number,
  ): void {
    this.execOverride = true;
    this.root.visible = true;
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.root.scale.set(squash ?? 1, squash ?? 1, 1);
    const i = side === 'L' ? 0 : 1;
    const leg = this.legs[i]!;
    // Ensure any prior `poseExecKnee` thigh stretch is never carried into an IK kick pose.
    for (const l of this.legs) l.thigh.scale.z = 1;
    setLegVisible(this.legs[1 - i]!, false);
    setLegVisible(leg, true);
    if (soleUp) {
      // The boot's world orientation determines the ankle exactly. Feeding the shin's direction
      // back into the boot solve at high knee flexion can flip the tread to the other side.
      lookAlong(toe, soleUp, leg.boot.quaternion);
      _ea.fromArray(SOLE).applyQuaternion(leg.boot.quaternion).negate().add(sole);
      this.place(leg, _eh.copy(hip), _ea, pole, toe, soleUp);
    } else {
      _ea.copy(sole);
      for (let n = 0; n < 4; n++) {
        this.place(leg, _eh.copy(hip), _ep.copy(_ea), _et.copy(pole), _es.copy(toe));
        _es.set(SOLE[0], SOLE[1], SOLE[2]).applyQuaternion(leg.boot.quaternion).add(leg.boot.position);
        _ea.add(_ep.subVectors(sole, _es));
      }
      this.place(leg, _eh.copy(hip), _ep.copy(_ea), _et.copy(pole), _es.copy(toe));
    }
    if (squash !== undefined) {
      // Seen from over it at its true size the top of the thigh is in the picture: drawn on back past the hip, out of it.
      leg.thigh.position.sub(leg.shin.position).multiplyScalar(TRUE_THIGH).add(leg.shin.position);
      leg.thigh.scale.z = TRUE_THIGH;
    }
    if (out) {
      out.hip.copy(leg.thigh.position);
      out.knee.copy(leg.shin.position);
      out.ankle.copy(leg.boot.position);
      out.sole.set(SOLE[0], SOLE[1], SOLE[2]).applyQuaternion(leg.boot.quaternion).add(leg.boot.position);
    }
  }

  /**
   * Poses the right leg as a knee strike in view space, the front of its knee pad on `kneecapView`; writes where the pad
   * ended up (view space) into `outKneecapView`. `drive` 0..1 is how far through the strike the leg is: at 0 it is coming
   * up off the floor (thigh ahead and a little up, the shin hanging under it), at 1 the knee is driven home (thigh steep,
   * rising away from the camera, the heel pulled up under it so the knee is a point).
   *
   * The leg always comes up from under the bottom of the screen, right of the middle, the thigh seen from above running
   * away to the knee, never across the lens (it was a black shape filling the screen when the hip sat beside the camera).
   * A knee in the middle of the screen at arm's length is further from the screen's bottom edge than a thigh is long, so
   * the thigh is drawn `EXEC_THIGH` times its length (it is seen end-on, where its length cannot be judged): its hip end
   * is then well under the edge wherever the knee is.
   *
   * `straight`: the straight knee of a clinch (the face dent's), which lands low in the picture under a head pulled down
   * to it: the leg comes up the middle, the shin folded back under the thigh.
   */
  poseExecKnee(kneecapView: THREE.Vector3, outKneecapView?: THREE.Vector3, drive = 1, straight = false): void {
    this.execOverride = true;
    this.root.scale.set(1, 1, 1);
    this.root.visible = true;
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    setLegVisible(this.legs[0]!, false);
    setLegVisible(this.legs[1]!, true);
    const s = clamp(drive);
    // The thigh's line from hip to knee and the shin's from knee to ankle, view space (x right, y up, -z ahead). The leg
    // comes in from the lower right, half turned to the camera, so its knee and the pad on it are seen from the side.
    // At full drive the knee is the point of a wide "A": the thigh up to it from the lower right, the shin down from it to
    // the lower left. That outline is what says "knee" (a tight fold seen from behind was one dark bar).
    if (straight) {
      // A straight knee thrown from a clinch (`straight`), seen from over it: the thigh comes up the middle of the picture
      // from under its bottom edge, a hand's width right of centre, and runs away and up to the knee; the shin is folded
      // back under it, the heel pulled up to the buttock, so the leg is a narrow hairpin with the knee as its point and
      // the shin going back down out of the picture beside the thigh.
      _d.set(-0.13 - 0.03 * s, 0.34 + 0.34 * s, -0.93 + 0.22 * s).normalize();
      _toe.set(-0.1 - 0.06 * s, -0.97, 0.2 - 0.26 * s).normalize();
    } else {
      _d.set(-0.4 - 0.02 * s, 0.25 + 0.47 * s, -0.88 + 0.33 * s).normalize();
      _toe.set(0.05 - 0.41 * s, -0.98 + 0.06 * s, 0.1).normalize();
    }
    // The knee joint a pad's depth behind the kneecap; the hip and ankle a thigh and a shin from it.
    _k.copy(kneecapView);
    _h.copy(_k).addScaledVector(_d, -THIGH);
    _a.copy(_k).addScaledVector(_toe, SHIN);
    // The pole that solves back to exactly this knee: the knee's own offset from the line hip to ankle.
    _x.subVectors(_a, _h).normalize();
    _pole.subVectors(_k, _h);
    _pole.addScaledVector(_x, -_pole.dot(_x));
    if (_pole.lengthSq() < 1e-8) _pole.set(0, 0.3, -0.95);
    // Toes pointed down and back, as a struck knee carries them.
    if (straight) _toe.set(-0.04, -0.86, 0.5);
    else _toe.set(0.03 - 0.2 * s, -0.9, 0.44);
    this.place(this.legs[1]!, _h, _a, _pole, _toe);
    // The shin's front faces away from the thigh. `place` gives both pieces one "up", which is right for a leg bent a
    // little; with the heel pulled up under the thigh (a fold past a right angle) it put the knee pad on the calf.
    const bent = this.legs[1]!;
    _x.subVectors(bent.boot.position, bent.shin.position).normalize();
    _y.subVectors(bent.thigh.position, bent.shin.position).normalize();
    _pole.copy(_y).addScaledVector(_x, -_y.dot(_x)).negate();
    if (_pole.lengthSq() > 1e-8) lookAlong(_k.copy(_x), _pole, bent.shin.quaternion);
    // The whole leg moved as one so the front of the knee pad is on the point asked for.
    const leg = this.legs[1]!;
    _k.set(0, 0.052, -0.02).applyQuaternion(leg.shin.quaternion).add(leg.shin.position);
    _d.subVectors(kneecapView, _k);
    leg.thigh.position.add(_d);
    leg.shin.position.add(_d);
    leg.boot.position.add(_d);
    // The thigh drawn longer, from the knee back: its hip end goes further down and out of the picture.
    _d.subVectors(leg.thigh.position, leg.shin.position);
    leg.thigh.position.copy(leg.shin.position).addScaledVector(_d, EXEC_THIGH);
    leg.thigh.scale.z = EXEC_THIGH;
    if (outKneecapView) {
      outKneecapView.set(0, 0.052, -0.02).applyQuaternion(leg.shin.quaternion).add(leg.shin.position);
    }
  }

  /** Releases any execution leg override and hides the legs rig. */
  clearExecLeg(): void {
    if (!this.execOverride) return;
    this.endExec();
    this.root.visible = false;
  }

  /** The execution's leg is over: the thigh back to its own length for the kicks, the slide and the vault. */
  private endExec(): void {
    this.execOverride = false;
    this.root.scale.set(1, 1, 1);
    for (const l of this.legs) l.thigh.scale.z = 1;
  }

  /** Starts a first-person leg strike animation over `seconds`; `variant` picks the shape of a move that has more than one. */
  kick(move: KickMove, seconds: number, variant = 0): void {
    this.endExec();
    this.entryDip = this.kickDip;
    const cut = this.kickMove !== null && this.kickTime > 0 && KICK_DEFS[this.kickMove].space === KICK_DEFS[move].space;
    this.wasSince = cut ? 0 : CUT_BLEND;
    this.hingeCut = this.kickMove !== null && !!KICK_DEFS[this.kickMove].law.keyed && !!KICK_DEFS[move].law.keyed;
    if (cut) {
      copyPose(this.was[0], this.out.L);
      copyPose(this.was[1], this.out.R);
    }
    this.kickMove = move;
    this.kickTime = 0;
    this.kickDuration = Math.max(seconds, 0.12);
    this.hitAt = -1;
    this.variant = variant;
    this.aim = 0;
    this.dip = this.entryDip;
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
    this.endExec();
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

  update(pose: MovePose | null, pitch: number, dt: number, view?: BodyView): void {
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
    if (pose.legsMode === LEGS_HOLDS) {
      if (pose.holds && view) this.onHolds(pose.holds, w, view);
      else this.root.visible = false;
      return;
    }
    if (pose.legsMode === LEGS_ROLL) {
      this.roll(pose.legsPhase, w);
      return;
    }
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
      // Lead with the boots through a bank, pulling the inside knee up.
      const bank = pose.legsPhase;
      _toe.set(P.toe[0]! + bank * 0.22, P.toe[1]!, P.toe[2]!);
      this.place(this.legs[0]!, _h.set(P.hipL[0]!, P.hipL[1]!, P.hipL[2]!), _a.set(
        P.footL[0]! + bank * 0.17, P.footL[1]! + j, P.footL[2]! + Math.max(0, -bank) * 0.13,
      ), _pole.set(-0.1 + bank * 0.35, 1, 0), _toe);
      this.place(this.legs[1]!, _h.set(P.hipR[0]!, P.hipR[1]!, P.hipR[2]!), _a.set(
        P.footR[0]! + bank * 0.13, P.footR[1]! + j2, P.footR[2]! + Math.max(0, bank) * 0.1,
      ), _pole.set(0.2 + bank * 0.35, 1, 0), _toe);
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

  /**
   * Boots on the wall, the pole or the post they are really on, and the knees bent to them from the hips. Level eyes see none
   * of it. Looking down does.
   */
  private onHolds(holds: BodyHolds, w: number, view: BodyView): void {
    this.root.rotation.set(0, 0, 0);
    this.root.position.set(0, -(1 - w) * (1 - w) * STOW, 0);
    for (let i = 0; i < 2; i++) {
      const foot = i === 0 ? holds.footL : holds.footR;
      const leg = this.legs[i]!;
      setLegVisible(leg, foot.on);
      if (!foot.on) continue;
      this.onHold(leg, foot, holds, i === 0 ? -1 : 1, view);
    }
  }

  private onHold(leg: Leg, foot: LimbHold, holds: BodyHolds, side: number, view: BodyView): void {
    view.point(_ep.copy(holds.hip).addScaledVector(holds.side, side * 0.17), _h);
    view.point(foot.p, _a);
    view.dir(foot.back, _up);
    view.dir(foot.along, _toe);
    // The tread is on the surface: the ankle is a boot's height off it and behind the ball of the foot.
    _a.addScaledVector(_up, 0.112).addScaledVector(_toe, -0.05);
    // Knees out from the wall and up, and a little apart.
    view.dir(_ep.copy(foot.back).multiplyScalar(0.7).addScaledVector(holds.side, side * 0.45).setY(foot.back.y * 0.4 + 0.8), _pole);
    _es.copy(_up);
    this.place(leg, _h, _a, _pole, _toe, _es);
  }

  /** Over the shoulder: knees up to the chest while the head is going round, and out from under it to stand on. */
  private roll(p: number, w: number): void {
    const P = LEG_POSES.roll;
    this.root.rotation.set(0, 0, 0);
    this.root.position.set(0, -(1 - w) * (1 - w) * STOW, 0);
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1;
      // One leg a touch behind the other, so they read as two.
      const u = clamp(p - i * 0.05);
      const into = smoothstep(0.08, 0.36, u);
      const out = smoothstep(0.66, 0.96, u);
      const at = (k: number) => lerp(lerp(P.away[k]!, P.tuck[k]!, into), P.land[k]!, out);
      _h.set(s * P.hip[0]!, P.hip[1]!, P.hip[2]!);
      _a.set(s * at(0), at(1), at(2) - i * 0.05 * (1 - out));
      _pole.set(s * 0.35, 1, -0.5);
      _toe.set(s * 0.12, -0.15 - 0.45 * into * (1 - out), -1);
      this.place(this.legs[i]!, _h, _a, _pole, _toe);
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
    if (this.wasSince < CUT_BLEND) this.blendCut(out);
    for (let i = 0; i < 2; i++) {
      const pose = i === 0 ? out.L : out.R;
      const leg = this.legs[i]!;
      setLegVisible(leg, pose.visible);
      if (!pose.visible) continue;
      this.place(leg, _h.copy(pose.hip), _a.copy(pose.ankle), _pole.copy(pose.pole), _toe.copy(pose.toe));
      if (def.space === 'view') {
        // A high knee can expose the hip end of the mesh. Continue the thigh down past the
        // bottom plane of the 58° camera, keeping the knee and both other pieces fixed.
        const hip = leg.thigh.position;
        _d.subVectors(hip, leg.shin.position);
        const margin = hip.y - HALF_HEIGHT * hip.z + 0.11;
        const slope = HALF_HEIGHT * _d.z - _d.y;
        if (margin > 0 && slope > 0) {
          const extra = Math.min(1.5, margin / slope);
          hip.addScaledVector(_d, extra);
          leg.thigh.scale.z += extra;
        }
      }
    }
    // A follow-up can replace the first strike before its recovery. Keep the weapon out of the way.
    const blend = clamp(1 - f.t / 0.08);
    this.dip = out.dip + (1 - out.dip) * this.entryDip * blend * blend;
  }

  /** The first moments of a kick that cut another short: from where the legs were into its own poses. */
  private blendCut(out: KickOut): void {
    const k = clamp(this.kickTime / CUT_BLEND);
    this.wasSince = this.kickTime;
    const w = k * k * (3 - 2 * k);
    for (let i = 0; i < 2; i++) {
      const pose = i === 0 ? out.L : out.R;
      const was = this.was[i]!;
      if (!was.visible) continue;
      if (pose.visible) {
        if (this.hingeCut) {
          blendHinge(was, pose, w);
          continue;
        }
        pose.hip.lerpVectors(was.hip, pose.hip, w);
        pose.ankle.lerpVectors(was.ankle, pose.ankle, w);
        pose.pole.lerpVectors(was.pole, pose.pole, w);
        pose.toe.lerpVectors(was.toe, pose.toe, w).normalize();
      } else if (k < 1) {
        copyPose(pose, was);
        pose.ankle.y -= 0.95 * k * (0.4 + 0.6 * k);
        pose.hip.y -= this.hingeCut ? 0.95 * k * (0.4 + 0.6 * k) : 0.5 * k;
      }
    }
  }

  /** Two-bone solve from hip to ankle (`kicks/solve.ts`). Out of reach, the hip follows the foot: it is off screen and never seen to move. */
  private place(leg: Leg, hip: THREE.Vector3, ankle: THREE.Vector3, pole: THREE.Vector3, toe: THREE.Vector3, soleUp?: THREE.Vector3): void {
    kneeOf(hip, ankle, pole, _k);
    hipOf(hip, ankle, hip);
    _d.subVectors(ankle, hip).normalize();
    _up.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();

    leg.thigh.scale.z = 1;
    leg.thigh.position.copy(hip);
    lookAlong(_d.subVectors(_k, hip), _up, leg.thigh.quaternion);
    leg.shin.position.copy(_k);
    _d.subVectors(ankle, _k);
    lookAlong(_d, _up, leg.shin.quaternion);
    leg.boot.position.copy(ankle);
    // The top of the foot faces back up the shin.
    lookAlong(toe, soleUp ?? _d.negate(), leg.boot.quaternion);
  }
}
