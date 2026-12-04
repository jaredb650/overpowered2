/**
 * The two-hand layer for executions (enemies/outpost/executions): while a scene runs it owns BOTH first-person arms, with the
 * gun holstered, and the props a scene puts in them (a second Ultramag, a second Shiv, a second frag).
 *
 * Why its own layer: `Rig.solveArms` hides both arms whenever the gun is hidden, and the gun is down for the whole scene. So
 * the rig skips its own arm solve while this layer owns them (`owns`), and this layer solves them late, in the renderer's
 * `beforeDraw`, after the victim has been posed in the same frame, so a hand on his collar never trails him by a frame.
 *
 * Targets are palm centres with the way the palm faces and the fingers point, as `Model.grasp` authors a grip; `setHand`
 * turns that into the wrist frame `Arm.solve` wants. A prop is rigid in its hand at its own grip socket: it never moves
 * apart from the hand. docs/notes/executions.md, "The two-hand layer".
 */
import * as THREE from 'three';
import type { Arm } from './arms';
import { POSE_SIZE } from './arms';
import type { Kit } from './kit/kit';
import type { Model } from './kit/model';
import { buildGrenade } from './models/devices';
import { knifeDef } from './models/knife';
import { ultramagDef } from './models/ultramag';
import type { ViewDef } from './def';

export type ExecSide = 'L' | 'R';
export type ExecPropId = 'pistol' | 'knife' | 'grenade';

/** A prop and the inverse of its grip socket in the model's own space, so the model can be hung from the hand. */
interface Prop {
  readonly model: Model;
  readonly gripInv: THREE.Matrix4;
  /** Its mod parts (suppressor, magwell, light...): kept hidden, a prop is always the bare gun. */
  readonly modParts: readonly THREE.Object3D[];
  hand: ExecSide;
  shown: boolean;
}

/** One hand's target this frame, in view space: the wrist frame `Arm.solve` takes, written by `setHand` or by a hook. */
export interface ExecHandTarget {
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  /** Finger curls, `POSE_SIZE` long; `trigger` 0..1 adds an index pull on top, as the rig's own `fingers` does. */
  readonly pose: Float32Array;
  trigger: number;
  /** Drawn and solved this frame. */
  shown: boolean;
}

/** Palm centre in hand space: the wrist sits behind and above it (kit/model.ts `hand`). */
const PALM_IN_HAND = new THREE.Vector3(0, -0.027, -0.062);

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _w = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);
const _sh = new THREE.Vector3();

/** Every mod part of a gun (its own part and any it shows with it), hidden; returned so they can be hidden again. */
function bare(def: ViewDef): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const mods = def.mods;
  if (!mods) return out;
  for (const id in mods) {
    const look = mods[id as keyof typeof mods]!;
    const part = def.model.parts[look.part];
    if (part) out.push(part);
    const also = look.also === undefined ? [] : typeof look.also === 'string' ? [look.also] : look.also;
    for (const name of also) {
      const p = def.model.parts[name];
      if (p) out.push(p);
    }
  }
  for (const p of out) p.visible = false;
  return out;
}

function gripInverse(model: Model, socket: string): THREE.Matrix4 {
  model.root.position.set(0, 0, 0);
  model.root.quaternion.identity();
  model.root.updateMatrixWorld(true);
  const s = model.sockets[socket];
  if (!s) throw new Error(`execution prop: no socket ${socket}`);
  return s.matrixWorld.clone().invert();
}

/**
 * Writes the wrist frame for a palm pressed at `contact`, the palm facing `palm` and the fingers leaving it along
 * `fingers` (all view space), exactly as `Model.grasp` authors a hand socket. Either hand: the left arm is a reflection.
 */
export function wristFrame(contact: THREE.Vector3, palm: THREE.Vector3, fingers: THREE.Vector3, outP: THREE.Vector3, outQ: THREE.Quaternion): void {
  _z.copy(fingers).negate().normalize();
  _x.crossVectors(palm, fingers);
  _x.addScaledVector(_z, -_x.dot(_z));
  if (_x.lengthSq() < 1e-10) _x.set(1, 0, 0).addScaledVector(_z, -_z.x);
  _x.normalize();
  _y.crossVectors(_z, _x);
  _m.makeBasis(_x, _y, _z);
  outQ.setFromRotationMatrix(_m);
  outP.copy(contact).sub(_v.copy(PALM_IN_HAND).applyQuaternion(outQ));
}

/** The palm centre of a wrist frame: the inverse of `wristFrame`'s position step. */
export function palmOf(wrist: THREE.Vector3, q: THREE.Quaternion, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(PALM_IN_HAND).applyQuaternion(q).add(wrist);
}

export class ExecHands {
  /** True while a scene owns both arms: the rig leaves them alone (`Rig.solveArms`). */
  owns = false;
  readonly R: ExecHandTarget = { position: new THREE.Vector3(0.2, -0.7, -0.3), quaternion: new THREE.Quaternion(), pose: new Float32Array(POSE_SIZE), trigger: 0, shown: false };
  readonly L: ExecHandTarget = { position: new THREE.Vector3(-0.2, -0.7, -0.3), quaternion: new THREE.Quaternion(), pose: new Float32Array(POSE_SIZE), trigger: 0, shown: false };
  readonly root = new THREE.Group();
  private readonly props: Record<ExecPropId, Prop>;
  /** The same props as a list, made once: the late solve walks it every frame without allocating. */
  private readonly propList: readonly Prop[];
  /** Where each arm's cut upper end was put by the last solve (the shoulder slides toward a far hand): view space. */
  readonly endR = new THREE.Vector3();
  readonly endL = new THREE.Vector3();

  constructor(
    kit: Kit,
    private readonly armR: Arm,
    private readonly armL: Arm,
    private readonly shoulderR: THREE.Vector3,
    private readonly shoulderL: THREE.Vector3,
    private readonly poleR: THREE.Vector3,
    private readonly poleL: THREE.Vector3,
  ) {
    this.root.name = 'executionProps';
    const pistol = ultramagDef(kit);
    const knife = knifeDef(kit);
    const grenade = buildGrenade(kit);
    this.props = {
      pistol: { model: pistol.model, gripInv: gripInverse(pistol.model, 'gripR'), modParts: bare(pistol), hand: 'R', shown: false },
      knife: { model: knife.model, gripInv: gripInverse(knife.model, 'gripR'), modParts: bare(knife), hand: 'R', shown: false },
      grenade: { model: grenade, gripInv: gripInverse(grenade, 'hold'), modParts: [], hand: 'R', shown: false },
    };
    this.propList = [this.props.pistol, this.props.knife, this.props.grenade];
    for (const p of this.propList) {
      p.model.root.visible = false;
      p.model.root.matrixAutoUpdate = true;
      this.root.add(p.model.root);
    }
  }

  /** One of the two arms, for measuring (the wrist bend). */
  arm(side: ExecSide): Arm {
    return side === 'R' ? this.armR : this.armL;
  }

  /** The prop's model: its parts and sockets (the slide, the muzzle, the blade), for a scene's own moves. */
  prop(id: ExecPropId): Model {
    return this.props[id].model;
  }

  /** Puts a prop in a hand, or takes it away. */
  setProp(id: ExecPropId, hand: ExecSide, show: boolean): void {
    const p = this.props[id];
    p.hand = hand;
    p.shown = show;
  }

  propShown(id: ExecPropId): boolean {
    return this.props[id].shown;
  }

  /** A hand's target from a palm centre and directions, view space. */
  setHand(side: ExecSide, contact: THREE.Vector3, palm: THREE.Vector3, fingers: THREE.Vector3): void {
    const h = side === 'R' ? this.R : this.L;
    wristFrame(contact, palm, fingers, h.position, h.quaternion);
  }

  /** Takes both arms from the gun (a scene starts) or gives them back. Props are put away either way. */
  own(on: boolean): void {
    this.owns = on;
    this.R.shown = this.L.shown = false;
    this.R.trigger = this.L.trigger = 0;
    for (const p of this.propList) {
      p.shown = false;
      p.model.root.visible = false;
      // Back to rest for a scene's own moves (slide, hammer), which also shows every part: the mod parts go again.
      p.model.resetParts();
      for (const m of p.modParts) m.visible = false;
    }
    if (!on) {
      this.armR.mesh.visible = false;
      this.armL.mesh.visible = false;
    }
  }

  /**
   * Solves both arms and hangs the props, from this frame's targets. Run late (render `beforeDraw`), after the victim is
   * posed. Returns nothing; `endR`/`endL` hold where each sleeve's cut end went.
   */
  solve(): void {
    if (!this.owns) return;
    this.solveSide(this.R, this.armR, this.shoulderR, this.poleR, this.endR);
    this.solveSide(this.L, this.armL, this.shoulderL, this.poleL, this.endL);
    for (const p of this.propList) {
      const h = p.hand === 'R' ? this.R : this.L;
      const on = p.shown && h.shown;
      p.model.root.visible = on;
      if (!on) continue;
      // Rigid in the hand at its grip socket: root = wrist frame x inverse(socket in the model).
      _w.compose(h.position, h.quaternion, _one).multiply(p.gripInv);
      _w.decompose(p.model.root.position, p.model.root.quaternion, _s);
    }
  }

  private solveSide(h: ExecHandTarget, arm: Arm, shoulder: THREE.Vector3, pole: THREE.Vector3, end: THREE.Vector3): void {
    arm.mesh.visible = h.shown;
    if (!h.shown) return;
    const out = arm.pose;
    out.set(h.pose);
    if (h.trigger > 0) {
      out[4] = out[4]! + h.trigger * 0.16;
      out[5] = out[5]! + h.trigger * 0.3;
    }
    arm.applyPose();
    // Full wrist relief, as the rig gives a hand on its grip: the forearm turns part way onto the hand's own line.
    arm.solve(h.position, h.quaternion, shoulder, pole, 1);
    sleeveEnd(h.position, shoulder, end);
  }
}

/** Upper arm plus forearm, 0.985 of full stretch: `Arm.solve`'s reach. */
const ARM_REACH = (0.3 + 0.27) * 0.985;

/** Where `Arm.solve` puts the shoulder (the sleeve's cut upper end) for a wrist at `wrist`: slid toward a far target. */
export function sleeveEnd(wrist: THREE.Vector3, shoulder: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  _sh.subVectors(wrist, shoulder);
  const d = _sh.length();
  out.copy(shoulder);
  if (d > ARM_REACH) out.addScaledVector(_sh, 1 - ARM_REACH / d);
  return out;
}

/**
 * True if a view-space point is inside the view camera's frustum: `tanHalf` is the tangent of half the vertical FOV,
 * `aspect` width over height. The sleeve's end must never be.
 */
export function inView(p: THREE.Vector3, tanHalf: number, aspect: number, margin = 0): boolean {
  const depth = -p.z;
  if (depth <= 0.01) return false;
  const yMax = depth * tanHalf;
  const xMax = yMax * aspect;
  return Math.abs(p.x) < xMax * (1 + margin) && Math.abs(p.y) < yMax * (1 + margin);
}
