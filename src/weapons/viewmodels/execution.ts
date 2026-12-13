/**
 * The two-hand layer for executions (enemies/outpost/executions): while a scene runs it owns BOTH first-person arms, with the
 * gun holstered, and the props a scene puts in them (a second Ultramag, a second Shiv, a second frag, a second Tachi and its
 * sheath).
 *
 * Why its own layer: `Rig.solveArms` hides both arms whenever the gun is hidden, and the gun is down for the whole scene. So
 * the rig skips its own arm solve while this layer owns them (`owns`), and this layer solves them late, in the renderer's
 * `beforeDraw`, after the victim has been posed in the same frame, so a hand on his collar never trails him by a frame.
 *
 * Targets are palm centres with the way the palm faces and the fingers point, as `Model.grasp` authors a grip; `setHand`
 * turns that into the wrist frame `Arm.solve` wants. A prop is rigid in its hand at its own grip socket: it never moves
 * apart from the hand. docs/notes/executions.md, "The two-hand layer".
 *
 * The katana (prop `katana`, models/sword.ts `katanaProp`) hangs from any of its sockets (`gripR`, or `gripRrev` for the
 * reverse grip), can be cut short (`clipBlade`), bloodied (`bladeBlood`), traced (`trail`), and lit (`setKatana`, `beam`).
 * `placeProp` puts a prop where a scene wants one of its sockets and moves its hand with it; `gripTarget` gives the other
 * hand's place on it. katanaKit.ts is the maths on top. docs/notes/viewmodels.md, "The execution katana".
 */
import * as THREE from 'three';
import type { ModId } from '../../core/gameplay';
import { executionFurrow, type FurrowProp } from './models/furrowFinish';
import type { Arm } from './arms';
import { POSE_SIZE } from './arms';
import type { Kit } from './kit/kit';
import type { Model } from './kit/model';
import { buildGrenade } from './models/devices';
import { claymoreProp } from './models/greatsword';
import { knifeDef } from './models/knife';
import { buildSheath } from './models/saya';
import { katanaProp, type KatanaProp } from './models/sword';
import { ultramagDef } from './models/ultramag';
import type { ViewDef } from './def';

export type ExecSide = 'L' | 'R';
export type ExecPropId = 'pistol' | 'knife' | 'grenade' | 'katana' | 'claymore' | 'sheath' | 'furrow';

/** A prop, every socket of it in the model's own space and the inverse of each, so the model can hang from any of them. */
interface Prop {
  readonly model: Model;
  readonly sockets: ReadonlyMap<string, THREE.Matrix4>;
  readonly inverse: ReadonlyMap<string, THREE.Matrix4>;
  /** The socket it hangs from in its hand now, and that socket's inverse. */
  socket: string;
  readonly gripInv: THREE.Matrix4;
  /** That socket's own frame in the model (its forward matrix): a named socket's, or a slid one (`slideGrip`). */
  readonly hung: THREE.Matrix4;
  /** Its mod parts (suppressor, magwell, light...): kept hidden, a prop is always the bare gun. */
  readonly modParts: readonly THREE.Object3D[];
  hand: ExecSide;
  shown: boolean;
  /** When true, `solve` places the prop at `directPos`/`directQuat` instead of hanging it from `hand`. */
  direct: boolean;
  readonly directPos: THREE.Vector3;
  readonly directQuat: THREE.Quaternion;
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
  /**
   * 0..1 how far the forearm is turned from the plain two-bone solve onto the hand's own line (`Arm.solve`'s wrist
   * relief). Left out: 1, as for every hand on a grip. 0 is for a hand hooked round something with its wrist bent (the
   * face dent's clinch, both hands behind a man's head): there the relief swung each forearm out sideways to follow the
   * fingers, the elbows came up level with his head and the sleeves' cut ends hung in the middle of the picture.
   * Cleared when the layer is taken or given back.
   */
  relief?: number;
  /** Keep the sleeve attached during long reaches across a large body. */
  anchorSleeve?: boolean;
  /** View-space offset from the usual shoulder when a motion raises the whole arm. */
  shoulderOffset?: THREE.Vector3;
  /**
   * The forearm's own line, from elbow to wrist (view space), for a hand whose elbow matters: the elbow is put a
   * forearm's length back along it from the wrist, instead of where the solve from the shoulder leaves it. Its length is
   * how much of that is taken, 0..1, so it can be eased in. The face dent's clinch: the elbows down on the front of his
   * collarbones, the forearms up both sides of his neck. Cleared when the layer is taken or given back.
   */
  forearm?: THREE.Vector3 | null;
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
const _g = new THREE.Matrix4();
const _tq = new THREE.Quaternion();
const _ec = new THREE.Vector3();
const _ea = new THREE.Vector3();
const _eq = new THREE.Quaternion();
const _sa = new THREE.Vector3();
const _sb = new THREE.Vector3();
const _sc = new THREE.Vector3();
const _sp = new THREE.Vector3();
const _ax = new THREE.Vector3();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _qd = new THREE.Quaternion();
const _qr = new THREE.Quaternion();
const _qf = new THREE.Quaternion();
const _qe = new THREE.Quaternion();
const _qi = new THREE.Quaternion();

/**
 * Sockets where a palm presses flat on the end of a prop (the katana's pommel) rather than wrapping it. Inside a scene's
 * `turns` window (`ExecHands.slideOnEnds`) a hand on one of these slides round the end instead of turning with the prop.
 */
export const PALM_ON_END: ReadonlySet<string> = new Set(['pommelL']);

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

/** A prop hanging from `socket` in hand `hand`: every socket's place in the model, read once at load. */
function makeProp(model: Model, socket: string, modParts: readonly THREE.Object3D[], hand: ExecSide = 'R'): Prop {
  model.root.position.set(0, 0, 0);
  model.root.quaternion.identity();
  model.root.updateMatrixWorld(true);
  const sockets = new Map<string, THREE.Matrix4>();
  const inverse = new Map<string, THREE.Matrix4>();
  for (const name in model.sockets) {
    const m = model.sockets[name]!.matrixWorld.clone();
    sockets.set(name, m);
    inverse.set(name, m.clone().invert());
  }
  const gripInv = inverse.get(socket);
  if (!gripInv) throw new Error(`execution prop: no socket ${socket}`);
  return {
    model, sockets, inverse, socket, gripInv: gripInv.clone(), hung: sockets.get(socket)!.clone(), modParts, hand, shown: false,
    direct: false, directPos: new THREE.Vector3(), directQuat: new THREE.Quaternion(),
  };
}

function socketOf(p: Prop, name: string, table: ReadonlyMap<string, THREE.Matrix4>): THREE.Matrix4 {
  const m = table.get(name);
  if (!m) throw new Error(`execution prop: no socket ${name}`);
  return m;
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
  /** Who currently owns both first-person arms: execution always preempts Iaido. */
  private owner: 'none' | 'exec' | 'iaido' = 'none';
  /** True while either an execution scene or katana Iaido owns both arms: the rig leaves them alone (`Rig.solveArms`). */
  get owns(): boolean {
    return this.owner !== 'none';
  }
  /** True while an execution scene specifically owns both arms. */
  get execActive(): boolean {
    return this.owner === 'exec';
  }
  /** True while katana Iaido (sheath/draw/flick/noto) owns both arms. */
  get iaidoActive(): boolean {
    return this.owner === 'iaido';
  }
  readonly R: ExecHandTarget = { position: new THREE.Vector3(0.2, -0.7, -0.3), quaternion: new THREE.Quaternion(), pose: new Float32Array(POSE_SIZE), trigger: 0, shown: false };
  readonly L: ExecHandTarget = { position: new THREE.Vector3(-0.2, -0.7, -0.3), quaternion: new THREE.Quaternion(), pose: new Float32Array(POSE_SIZE), trigger: 0, shown: false };
  readonly root = new THREE.Group();
  private readonly props: Record<ExecPropId, Prop>;
  /** The same props as a list, made once: the late solve walks it every frame without allocating. */
  private readonly propList: Prop[];
  private rifle?: { prop: Prop; blade: FurrowProp };
  /** Where each arm's cut upper end was put by the last solve (the shoulder slides toward a far hand): view space. */
  readonly endR = new THREE.Vector3();
  readonly endL = new THREE.Vector3();
  /** The katana's blade controls (clip, blood, beam, ribbon, energy). */
  readonly katana: KatanaProp;
  /** The claymore's blade controls (clip, blood, ribbon). */
  readonly claymore: KatanaProp;
  /** Which sword prop receives clipBlade / trail / bladeBlood calls for the current scene. */
  private activeBlade: 'katana' | 'claymore' = 'katana';
  /** Seconds on the clock the katana's ribbon ages by: `solve(now)` sets it, or it steps 1/60 a solve without one. */
  private now = 0;
  /** Inside a `turns` window: hands on `PALM_ON_END` sockets slide round the end (`slideOnEnds`). */
  private sliding = false;
  /** Per such socket, the hand's frame and palm normal when the window started (view space). */
  private readonly slideRefs = new Map<string, { q: THREE.Quaternion; axis: THREE.Vector3 }>();

  constructor(
    readonly kit: Kit,
    private readonly armR: Arm,
    private readonly armL: Arm,
    private readonly shoulderR: THREE.Vector3,
    private readonly shoulderL: THREE.Vector3,
    private readonly poleR: THREE.Vector3,
    private readonly poleL: THREE.Vector3,
    readonly equipped?: () => import('./def').ViewDef | null,
  ) {
    this.root.name = 'executionProps';
    const pistol = ultramagDef(kit);
    const knife = knifeDef(kit);
    const grenade = buildGrenade(kit);
    this.katana = katanaProp(kit);
    this.claymore = claymoreProp(kit);
    const hands = this;
    this.props = {
      get furrow() { return hands.furrow.prop; },
      pistol: makeProp(pistol.model, 'gripR', bare(pistol)),
      knife: makeProp(knife.model, 'gripR', bare(knife)),
      grenade: makeProp(grenade, 'hold', []),
      katana: makeProp(this.katana.model, 'gripR', []),
      claymore: makeProp(this.claymore.model, 'gripR', []),
      sheath: makeProp(buildSheath(kit), 'mouth', [], 'L'),
    };
    this.propList = [this.props.pistol, this.props.knife, this.props.grenade, this.props.katana, this.props.claymore, this.props.sheath];
    for (const p of this.propList) {
      p.model.root.visible = false;
      p.model.root.matrixAutoUpdate = true;
      this.root.add(p.model.root);
    }
    // The ribbon is drawn in the eye's frame from wherever the blade has been: beside the props, never inside one.
    this.root.add(this.katana.trail);
    this.root.add(this.claymore.trail);
  }

  // Only construct the second rifle on the first execution with a fitted bayonet.
  private get furrow() {
    if (!this.rifle) {
      const blade = executionFurrow(this.kit, this.equipped?.());
      const prop = makeProp(blade.model, 'gripR', []);
      prop.model.root.visible = false;
      this.root.add(prop.model.root);
      this.propList.push(prop);
      this.rifle = { blade, prop };
    }
    return this.rifle;
  }

  fitFurrow(mods?: ReadonlySet<ModId>): FurrowProp {
    const { blade, prop } = this.furrow;
    blade.prepare(mods);
    // These measurement sockets move with the fitted barrel. Refresh the cached prop-space frames.
    const part = blade.model.parts.bayonet!;
    part.updateMatrix();
    for (const name of ['guard', 'mono', 'tip']) {
      const socket = blade.model.sockets[name]!;
      socket.updateMatrix();
      const frame = prop.sockets.get(name)!.multiplyMatrices(part.matrix, socket.matrix);
      prop.inverse.get(name)!.copy(frame).invert();
    }
    return blade;
  }

  /** One of the two arms, for measuring (the wrist bend). */
  arm(side: ExecSide): Arm {
    return side === 'R' ? this.armR : this.armL;
  }

  /** The prop's model: its parts and sockets (the slide, the muzzle, the blade), for a scene's own moves. */
  prop(id: ExecPropId): Model {
    return this.props[id].model;
  }

  /**
   * Puts a prop in a hand, or takes it away. `socket` is the one it hangs from in that hand (default: as it was; at load
   * `gripR` for the guns and the katana, `hold` for the frag, `mouth` for the sheath).
   */
  setProp(id: ExecPropId, hand: ExecSide, show: boolean, socket?: string): void {
    const p = this.props[id];
    p.hand = hand;
    p.shown = show;
    if (socket !== undefined && socket !== p.socket) {
      p.gripInv.copy(socketOf(p, socket, p.inverse));
      p.hung.copy(socketOf(p, socket, p.sockets));
      p.socket = socket;
    }
  }

  /**
   * Hangs a prop from a grip part way between two of its sockets that are the same hand turned half a turn about the hilt
   * (`gripR` and `gripRturn`): `u` 0 is `from`, 1 is `to`, between them the hand slid round the hilt's line (the palm
   * sliding on it), so a hand can change from one grip to the other over several frames instead of in one. `way` (1 or -1)
   * picks which way round it goes. The prop stays where `placeProp` puts it; only the hand's place on it moves. A later
   * `setProp` with a socket name hangs it from that socket again.
   */
  slideGrip(id: ExecPropId, from: string, to: string, u: number, way: 1 | -1 = 1): void {
    const p = this.props[id];
    const a = socketOf(p, from, p.sockets), b = socketOf(p, to, p.sockets);
    a.decompose(_sa, _qa, _s);
    b.decompose(_sb, _qb, _s);
    // The turn from one to the other: half a turn about the hilt's line, through the middle of the two places.
    _qd.copy(_qb).multiply(_tq.copy(_qa).invert());
    _ax.set(_qd.x, _qd.y, _qd.z);
    if (_ax.lengthSq() < 1e-10) _ax.set(0, 0, 1);
    _ax.normalize();
    // Signed along the hilt (the model's -Z, guard to point), then `way`.
    if (_ax.z > 0) _ax.negate();
    if (way < 0) _ax.negate();
    const k = Math.min(1, Math.max(0, u));
    const turn = 2 * Math.acos(Math.min(1, Math.abs(_qd.w)));
    _qr.setFromAxisAngle(_ax, turn * k);
    _sc.addVectors(_sa, _sb).multiplyScalar(0.5);
    _sp.subVectors(_sa, _sc).applyQuaternion(_qr).add(_sc);
    _qr.multiply(_qa);
    // What the turn leaves over at the end (the sockets are not exactly a half turn apart), taken up along the way.
    _qf.setFromAxisAngle(_ax, turn).multiply(_qa);
    _qe.copy(_qb).multiply(_qf.invert());
    _qr.premultiply(_qi.identity().slerp(_qe, k));
    _v.subVectors(_sa, _sc).applyQuaternion(_qf.setFromAxisAngle(_ax, turn)).add(_sc);
    _sp.addScaledVector(_v.subVectors(_sb, _v), k);
    p.hung.compose(_sp, _qr, _one);
    p.gripInv.copy(p.hung).invert();
    p.socket = `${from}>${to}`;
  }

  /**
   * Solves one arm from its hand's target as it stands and gives how far its wrist bends, degrees: the worse of extension and
   * deviation, the forearm's line read in the hand's frame (as executions/index.ts `wristBend` measures it). A trial for a
   * pose (katanaKit.ts `poseKatana` tries a hilt both ways round); `solve` does the frame's real one after.
   */
  trialBend(side: ExecSide): number {
    const r = side === 'R';
    const arm = r ? this.armR : this.armL;
    this.solveSide(r ? this.R : this.L, arm, r ? this.shoulderR : this.shoulderL, r ? this.poleR : this.poleL, r ? this.endR : this.endL);
    const fore = arm.bones[1]!;
    const hand = arm.bones[3]!;
    _v.subVectors(hand.position, fore.position).normalize().applyQuaternion(_tq.copy(hand.quaternion).invert());
    return THREE.MathUtils.radToDeg(Math.max(Math.abs(Math.atan2(-_v.y, -_v.z)), Math.abs(Math.atan2(-_v.x, -_v.z))));
  }

  /** The socket a prop hangs from now. */
  propSocket(id: ExecPropId): string {
    return this.props[id].socket;
  }

  /**
   * The frame of a prop's socket this frame, view space, from its hand's target as it stands (not the last solve): the
   * wrist frame for a hand put on that socket (the left hand of a two-handed grip on `gripL`), or where the guard, the
   * point or the sheath's line are.
   */
  gripTarget(id: ExecPropId, socket: string, outP: THREE.Vector3, outQ: THREE.Quaternion): void {
    const p = this.props[id];
    const h = p.hand === 'R' ? this.R : this.L;
    _w.compose(h.position, h.quaternion, _one).multiply(p.gripInv).multiply(socketOf(p, socket, p.sockets));
    _w.decompose(outP, outQ, _s);
    if (this.sliding && PALM_ON_END.has(socket)) this.slideOnEnd(socket, outP, outQ);
  }

  /**
   * Turns the sliding on or off: the core calls it every frame with whether the scene's time is inside one of its `turns`
   * windows (the stab's twist). While on, a palm pressed on the end of the prop (`PALM_ON_END`: the left palm on the
   * katana's pommel) follows the end's place and the hilt's direction but keeps the turn about the hilt it had when the
   * window started: a flat palm on a round pommel lets the hilt turn under it, so the right hand's grip takes the whole
   * twist and the left wrist stays as it was. Off, every socket is rigid, as before.
   */
  slideOnEnds(on: boolean): void {
    if (!on && this.slideRefs.size > 0) this.slideRefs.clear();
    this.sliding = on;
  }

  /** The rigid socket frame (outP, outQ) made to slide: the same palm point, the hand turned only as far as the hilt swung. */
  private slideOnEnd(socket: string, outP: THREE.Vector3, outQ: THREE.Quaternion): void {
    // The palm faces the hand frame's -Y; on an end socket that is along the hilt.
    palmOf(outP, outQ, _ec);
    _ea.set(0, -1, 0).applyQuaternion(outQ);
    const ref = this.slideRefs.get(socket);
    if (!ref) {
      this.slideRefs.set(socket, { q: outQ.clone(), axis: _ea.clone() });
      return;
    }
    // The start's frame swung (no twist) from the start's palm normal to this frame's: the hilt's direction followed.
    outQ.copy(_eq.setFromUnitVectors(ref.axis, _ea).multiply(ref.q));
    outP.copy(_ec).sub(_v.copy(PALM_IN_HAND).applyQuaternion(outQ));
  }

  /**
   * Moves a prop's hand so the prop's `socket` lands on this frame (view space): the prop stays rigid in the hand at the
   * socket it hangs from. The katana is placed by its `guard`.
   */
  placeProp(id: ExecPropId, socket: string, position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    const p = this.props[id];
    const h = p.hand === 'R' ? this.R : this.L;
    // Hand = socket's frame x inverse(socket in the model) x the hung-from socket in the model.
    _g.compose(position, quaternion, _one).multiply(socketOf(p, socket, p.inverse)).multiply(p.hung);
    _g.decompose(h.position, h.quaternion, _s);
  }

  /**
   * Places a prop directly in view space so its `socket` lands on `(position, quaternion)`, independent of which hand holds
   * it. Keeps a seated katana locked to its sheath while the hands slide or hand off between grips.
   */
  placePropDirect(id: ExecPropId, socket: string, position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    const p = this.props[id];
    _g.compose(position, quaternion, _one).multiply(socketOf(p, socket, p.inverse));
    _g.decompose(p.directPos, p.directQuat, _s);
    p.direct = true;
  }

  /** Returns one or all props from direct placement back to hanging from their assigned hand. */
  clearDirect(id?: ExecPropId): void {
    if (id !== undefined) {
      this.props[id].direct = false;
      return;
    }
    for (const p of this.propList) p.direct = false;
  }

  /**
   * The view-space frame of a prop's socket this frame, whether placed directly (`placePropDirect`) or hung from its hand.
   */
  propSocketWorld(id: ExecPropId, socket: string, outP: THREE.Vector3, outQ: THREE.Quaternion): void {
    const p = this.props[id];
    if (p.direct) {
      _w.compose(p.directPos, p.directQuat, _one).multiply(socketOf(p, socket, p.sockets));
      _w.decompose(outP, outQ, _s);
      return;
    }
    this.gripTarget(id, socket, outP, outQ);
  }

  /** Selects which sword prop (`katana` or `claymore`) receives blade clip, trail, and blood controls. */
  setBladeProp(id: 'katana' | 'claymore'): void {
    this.activeBlade = id;
  }

  private get bladeProp(): KatanaProp {
    return this.activeBlade === 'claymore' ? this.claymore : this.katana;
  }

  /** Steel or the energy blade (which draws no blood and has no sheath). */
  setKatana(o: { energy: boolean }): void {
    this.katana.setEnergy(o.energy);
  }

  /** The active sword drawn only `metres` from its guard, steel or beam (a stab going in); null draws it whole. */
  clipBlade(metres: number | null): void {
    this.bladeProp.clip(metres);
  }

  /** The afterimage ribbon on the active sword, pale for steel, cyan for the energy blade; `life` seconds a point lasts. */
  trail(on: boolean, life?: number): void {
    this.bladeProp.trailOn(on, life);
  }

  /** 0..1 blood on the last third of the active steel blade; 0 cleans it (the shake). */
  bladeBlood(amount: number): void {
    this.bladeProp.blood(amount);
  }

  /** The energy blade's length 0..1: it snaps off and on; 0 hides its light. */
  beam(amount: number): void {
    this.katana.beam(amount);
  }

  propShown(id: ExecPropId): boolean {
    if (id === 'furrow' && !this.rifle) return false;
    return this.props[id].shown;
  }

  /** A hand's target from a palm centre and directions, view space. */
  setHand(side: ExecSide, contact: THREE.Vector3, palm: THREE.Vector3, fingers: THREE.Vector3): void {
    const h = side === 'R' ? this.R : this.L;
    wristFrame(contact, palm, fingers, h.position, h.quaternion);
  }

  /** Takes both arms from the gun (an execution scene starts) or gives them back. Always preempts Iaido. */
  own(on: boolean): void {
    if (on) {
      this.owner = 'exec';
      this.resetLayer();
    } else if (this.owner !== 'iaido') {
      this.owner = 'none';
      this.resetLayer();
      this.armR.mesh.visible = false;
      this.armL.mesh.visible = false;
    }
  }

  /** Takes both arms for katana Iaido (sheath / draw / flick / noto) unless an execution owns them. */
  ownIaido(on: boolean): void {
    if (this.owner === 'exec') return;
    if (on) {
      if (this.owner !== 'iaido') {
        this.owner = 'iaido';
        this.resetLayer();
      }
    } else if (this.owner === 'iaido') {
      this.owner = 'none';
      this.resetLayer();
      this.armR.mesh.visible = false;
      this.armL.mesh.visible = false;
    }
  }

  private resetLayer(): void {
    this.slideOnEnds(false);
    this.activeBlade = 'katana';
    this.R.shown = this.L.shown = false;
    this.R.trigger = this.L.trigger = 0;
    this.R.relief = this.L.relief = undefined;
    this.R.anchorSleeve = this.L.anchorSleeve = false;
    this.R.shoulderOffset = this.L.shoulderOffset = undefined;
    this.R.forearm = this.L.forearm = null;
    for (const p of this.propList) {
      p.shown = false;
      p.direct = false;
      p.model.root.visible = false;
      // Back to rest for a scene's own moves (slide, hammer), which also shows every part: the mod parts go again.
      p.model.resetParts();
      for (const m of p.modParts) m.visible = false;
    }
    // Each scene starts with the knife, katana, and claymore on their default right-hand grips, and the sheath in the left.
    this.katana.reset();
    this.claymore.reset();
    this.setProp('knife', 'R', false, 'gripR');
    this.setProp('katana', 'R', false, 'gripR');
    this.setProp('claymore', 'R', false, 'gripR');
    this.setProp('sheath', 'L', false, 'mouth');
  }

  /**
   * Solves both arms and hangs the props, from this frame's targets. Run late (render `beforeDraw`), after the victim is
   * posed. Returns nothing; `endR`/`endL` hold where each sleeve's cut end went. `now` is the player's clock in seconds
   * (`ctx.time.playerElapsed`), which the katana's ribbon ages by.
   */
  solve(now?: number): void {
    if (!this.owns) return;
    this.now = now ?? this.now + 1 / 60;
    this.solveSide(this.R, this.armR, this.shoulderR, this.poleR, this.endR);
    this.solveSide(this.L, this.armL, this.shoulderL, this.poleL, this.endL);
    for (const p of this.propList) {
      if (p.direct) {
        p.model.root.visible = p.shown;
        if (!p.shown) continue;
        p.model.root.position.copy(p.directPos);
        p.model.root.quaternion.copy(p.directQuat);
        continue;
      }
      const h = p.hand === 'R' ? this.R : this.L;
      const on = p.shown && h.shown;
      p.model.root.visible = on;
      if (!on) continue;
      // Rigid in the hand at its grip socket: root = wrist frame x inverse(socket in the model).
      _w.compose(h.position, h.quaternion, _one).multiply(p.gripInv);
      _w.decompose(p.model.root.position, p.model.root.quaternion, _s);
    }
    if (this.rifle?.prop.model.root.visible) this.rifle.blade.update();
    if (this.props.katana.model.root.visible) this.katana.update(this.now);
    if (this.props.claymore.model.root.visible) this.claymore.update(this.now);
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
    // As on the equipped Claymore, keep the upper sleeve connected through high two-handed loads.
    const origin = h.shoulderOffset ? end.addVectors(shoulder, h.shoulderOffset) : shoulder;
    const anchored = this.props.claymore.shown || h.anchorSleeve === true || h.shoulderOffset !== undefined;
    arm.solve(h.position, h.quaternion, origin, pole, h.relief ?? 1, h.forearm, anchored);
    if (anchored) end.copy(origin);
    else sleeveEnd(h.position, shoulder, end);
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
