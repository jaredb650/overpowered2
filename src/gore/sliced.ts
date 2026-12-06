/**
 * The sword's signature. A slice replaces the character with two rigid meshes cut by the swing plane.
 * For a moment nothing moves, then the top slides off along the cut. That small delay is the whole effect.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type CharacterInstance, type Ctx, type DamageInfo, type EmitterHandle } from '../core/contracts';
import { groups } from '../physics/Physics';
import { rand } from '../core/math';
import type { BloodField } from './blood';
import type { ImpactEvents } from './impacts';
import { cutMesh, weldTable, type BoneCrossing, type CutResult, type CutSide } from './cut';
import { RagTuning } from './rag';
import { rigInfo } from './rigInfo';
import { sear, type Sear } from './sear';
import { TrailTuning, type GibTrail, type Ribbon } from './trail';
import { burnTint, FireTuning, type BurningPiece } from './fire';
import { cookable } from './cooked';
import { ARCHETYPES } from '../characters/archetypes';
import { HumanoidBone } from '../characters/rig';
import { flareCut, PeelTuning, ribCrossings } from './peel';
import { deformLimb, PeelBuild, peelFrame, type LimbRest, type PeelFrame } from './peelBuild';

const MACHINES = new Set(ARCHETYPES.filter(a => a.stumps === 'machine').map(a => a.id));

export const SliceTuning = {
  /**
   * Halves and broken trunk pieces kept (torso.ts). Past this the oldest sinks, but only once it has lain `minShown`
   * seconds: a crowd blown up in one go keeps every piece in sight a while. Past `hardCap` the oldest go whatever.
   */
  maxHalves: 28,
  minShown: 8,
  hardCap: 44,
  /** Seconds the two halves hang together before the upper one lets go. */
  holdSeconds: 0.14,
  /** Speed along the cut once it lets go, m/s. */
  slideSpeed: 1.9,
  /** Speed apart across the cut, m/s. */
  partSpeed: 0.55,
  /** Share of gravity during the hold. */
  holdGravity: 0.12,
  calmSpeed: 0.3,
  settle: 0.5,
  maxSimTime: 7,
  sinkSeconds: 2.2,
  density: 900,
  /**
   * A vaporizing cut's halves (the energy blade, DamageInfo.vaporize): they fall apart as any halves do, then once `lift` of
   * their time has gone they float up as the Lance's vaporized bodies do (VaporTuning's lift and drag), and are ash at the end
   * of `seconds`: long enough that the cut reads first. An ember and a spark every `ashEvery`.
   */
  vapor: { seconds: [1.1, 1.4] as const, lift: 0.3, gravity: -0.03, drag: 1.3, rise: 0.6, ashEvery: 0.09 },
};

/**
 * A katana execution's slice (`DamageInfo.sliceOpts`, gore/katana.ts). Never part of a plain slice: a cut with no options
 * runs the code above it as it always has.
 */
export const KatanaSlice = {
  /** Planes past the kill's own. */
  maxMore: 3,
  /** Pieces a many-plane cut leaves at most; the halves cap counts them as any halves. */
  maxPieces: 10,
  /** A piece less than this across (its longest side) is not kept: it goes as a spit of blood. */
  minAcross: 0.06,
  /** The longest the pieces may hang together, seconds. */
  holdMax: 0.6,
  /** A many-plane cut's pieces let go one after another over this many seconds, the highest first. */
  letGo: 0.12,
  /** Each piece of a many-plane cut is pushed out from the middle of his trunk at this many m/s. */
  push: [0.4, 0.9] as const,
  /** No piece leaves faster than this, m/s. */
  maxSpeed: 2.5,
  /** A precut is thrown away and the slice cut afresh if any bone has moved further than this since, metres. */
  poseSlack: 0.02,
  /** A plane given to the slice is the precut's own when the normals agree to this cosine (about 2 degrees)... */
  planeCos: 0.9994,
  /** ...and the planes lie within this many metres of each other. */
  planeOffset: 0.01,
  /** Precuts kept at once; the oldest goes. */
  maxJobs: 2,
  /** A precut nobody sliced is dropped after this many seconds. */
  jobSeconds: 6,
};

/** A plane in the world: a point on it and its unit normal. */
export interface CutPlane { readonly point: THREE.Vector3; readonly normal: THREE.Vector3 }

/**
 * Seconds hung together, m/s apart across the cut, m/s along it. `pin`: held kinematic until its own release whatever the
 * hold (a many-plane cut's pieces, whose releases are staggered past the hold). `seam: false`: an energy-cut piece burns
 * with no glowing seam (a peel's base, whose cut is the hidden waist).
 */
interface Parting { hold: number; part: number; slide: number; pin?: boolean; seam?: boolean }

/** A pooled body's life: counts up each time it is given back (`Character.epoch`). 0 for a body without one. */
export function epochOf(char: CharacterInstance): number {
  return (char as { epoch?: number }).epoch ?? 0;
}

/**
 * A cut worked out a plane at a time: from the body baked as it stood, the first plane cuts the whole of it, each next one
 * every piece the ones before made. `SliceField.precut` steps one a frame; a slice finishes whatever is left at once.
 */
class CutJob {
  /** The first plane's own result, for a one-plane cut's upper and lower halves. */
  first: CutResult | null = null;
  /** Every piece so far, origins in the world. */
  pieces: CutSide[] = [];
  done = 0;
  failed = false;
  born = 0;
  /** Its first plane carries his ribs as bone discs (`sliceOpts.reveal`): only a revealed kill may take it, and only it. */
  ribs = false;
  constructor(
    readonly char: CharacterInstance,
    readonly planes: CutPlane[],
    public geometry: THREE.BufferGeometry | null,
    readonly weld: Int32Array | null,
    /** The bones crossing each plane, in the world, as he stood. */
    readonly crossings: BoneCrossing[][],
    /** Every bone's world matrix as he stood, to tell whether his skin has moved since (`poseMoved`). */
    readonly pose: Float32Array,
    readonly machine: boolean,
    /** Which life of a pooled body this is for: a body given back and spawned again is another man. */
    readonly epoch: number,
  ) {}

  get finished(): boolean {
    return this.failed || this.done >= this.planes.length;
  }

  dispose(): void {
    this.geometry?.dispose();
    this.geometry = null;
    for (const p of this.pieces) p.geometry.dispose();
    this.pieces = [];
    this.first = null;
  }
}

const _up = new THREE.Vector3(0, 1, 0);
const _tint = new THREE.Color();
const IDENTITY = new THREE.Matrix4();

/** A half or a trunk piece. It can burn (`BurningPiece`: gore/fire.ts), drawn charred by its instance colour. */
export class Half implements BurningPiece {
  body: RAPIER.RigidBody | null = null;
  emitter: EmitterHandle | null = null;
  calm = 0;
  age = 0;
  releaseAt = 0;
  sinking = -1;
  pooled = false;
  born = 0;
  /** A trunk piece's geometry belongs to its archetype's kit, so it is never disposed with the piece. */
  shared = false;
  speed = 0;
  /** World time this half may next be heard landing. */
  nextThud = 0;
  /** A thrown trunk piece: the ribbon of blood it trails from its torn face while it flies (trail.ts). */
  ribbon: Ribbon | null = null;
  /** Burning away (a vaporizing cut): when it started, how long it takes, its materials, whether it has lifted, the next spark. */
  vapor = -1;
  vaporFor = 0;
  sear: Sear | null = null;
  lifted = false;
  ashAt = 0;
  readonly slide = new THREE.Vector3();
  readonly p = new THREE.Vector3();
  readonly q = new THREE.Quaternion();
  readonly v = new THREE.Vector3();
  /** 0..1 char: the body's when it was cut, and on from there if it is burning. */
  burn = 0;
  /** A piece of a machine's hull: it sparks, and has no blood in it. */
  scrap = false;
  /** Whether Rapier CCD is currently enabled on `body` (turned off once speed slows below 4 m/s). */
  ccd = false;
  /** Held kinematic through a katana slice's long hold (`KatanaSlice`): it turns dynamic as it lets go. */
  still = false;
  /** A katana peel's hinge this piece is in (`SliceField.cutPeel`): the base, or one of the two tops. */
  peel: PeelHinge | null = null;
  /** Its turn as it lets go, rad/s: a peel's top folding out. Zero for every other piece (none is set). */
  readonly spin = new THREE.Vector3();
  /** A peel's top: the point it turns about (world, as cut), and its loose arms. */
  readonly pivot = new THREE.Vector3();
  limbs: Limb[] | null = null;
  /** Stake pins attached to this half so waking a frozen pinned half restores its joints. */
  readonly pins: { local: THREE.Vector3; anchor: THREE.Vector3 }[] = [];
  constructor(readonly mesh: THREE.Mesh, readonly side: CutSide) {}

  get root(): THREE.Object3D {
    return this.mesh;
  }
  get min(): THREE.Vector3 {
    return this.side.min;
  }
  get max(): THREE.Vector3 {
    return this.side.max;
  }
  /** Burnt past the soot line: it has no blood left to spray, trail or pool. */
  get dry(): boolean {
    return this.burn >= FireTuning.sootFrom;
  }

  /** Only a piece made to burn (`SliceField.meshFor`) has a colour to write it in. */
  setBurn(amount: number): void {
    const mesh = this.mesh as THREE.InstancedMesh;
    if (!mesh.isInstancedMesh) return;
    this.burn = amount;
    mesh.setColorAt(0, burnTint(_tint, amount, 0, this.born));
    mesh.instanceColor!.needsUpdate = true;
  }
}

/**
 * A katana peel (`sliceOpts.hinge`): the base (his hips and legs) and the two tops cut apart down to it, each top held to
 * the base by one revolute joint at its own outer edge of his waist, so they fold out from the cut like a book opening.
 */
export class PeelHinge {
  readonly joints: RAPIER.ImpulseJoint[] = [];
  /** Where each top's joint is, in the base's frame and in the top's (the same point when it was cut), for checks. */
  readonly onBase: THREE.Vector3[] = [];
  readonly onTop: THREE.Vector3[] = [];
  /** The axis each top turns out about (world, as cut), and his waist's centre at the cut and its up, for checks. */
  readonly axes: THREE.Vector3[] = [];
  readonly centre = new THREE.Vector3();
  readonly up = new THREE.Vector3();
  /** Level, square to the cut, towards the first top. */
  readonly out = new THREE.Vector3();
  constructor(readonly base: Half, readonly tops: Half[]) {}
}

/** A loose arm on a peel's top: its two bodies, its shoulder and elbow joints, where the bodies were made. */
export class Limb {
  constructor(
    readonly rest: LimbRest,
    readonly upper: RAPIER.RigidBody,
    readonly fore: RAPIER.RigidBody,
    readonly joints: RAPIER.ImpulseJoint[],
    readonly cu: THREE.Vector3,
    readonly cf: THREE.Vector3,
  ) {}
}

const _topPose = { t: new THREE.Vector3(), q: new THREE.Quaternion() };
const _upperPose = { t: new THREE.Vector3(), q: new THREE.Quaternion() };
const _forePose = { t: new THREE.Vector3(), q: new THREE.Quaternion() };

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _inv = new THREE.Quaternion();
const _vec = { x: 0, y: 0, z: 0 };
const _lv = { x: 0, y: 0, z: 0 };
const HALF_CCD_SPEED = 4.0;
const HALF_CCD_SPEED_SQ = HALF_CCD_SPEED * HALF_CCD_SPEED;

/** Pale fibres on grey. Vertex colour supplies the hue, so one texture serves muscle, fat and bone. */
function fleshTexture(): THREE.CanvasTexture {
  const n = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#b8b8b8';
  c.fillRect(0, 0, n, n);
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * n;
    const y = Math.random() * n;
    const a = 0.4 + (Math.random() - 0.5) * 0.7;
    const l = 10 + Math.random() * 34;
    const b = Math.random() < 0.6 ? 80 + Math.random() * 60 : 215 + Math.random() * 40;
    c.strokeStyle = `rgba(${b},${b},${b},0.5)`;
    c.lineWidth = 0.6 + Math.random() * 2;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    c.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class SliceField {
  private halves: Half[] = [];
  private capMaterial: THREE.Material | null = null;
  private readonly welds = new WeakMap<object, Int32Array>();
  lastDistance = 0;
  /** Cost of the last cut in milliseconds, excluding the character's own bakePose. */
  lastCutMs = 0;

  constructor(private readonly ctx: Ctx, private readonly blood: BloodField, private readonly impacts: ImpactEvents, private readonly trail: GibTrail | null = null) {}

  get count(): number {
    return this.halves.length;
  }

  private cap(): THREE.Material {
    if (this.capMaterial) return this.capMaterial;
    const m = new THREE.MeshPhysicalMaterial({
      // No canvas in Node, where the tests cut bodies: the vertex colours carry the cut face alone there.
      map: typeof document === 'undefined' ? null : fleshTexture(), vertexColors: true, roughness: 0.22, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.18,
      // Wet, and with a breath of its own red: a torn face is what says a piece was a body, and in a dark, blue-lit map a
      // matt dark red face on a dark floor read as nothing (the gore update's G2).
      emissive: new THREE.Color(0x2c0406),
    });
    // The cut face of a burnt piece is cooked, not wet (cooked.ts).
    cookable(m);
    this.capMaterial = this.ctx.render.materials?.patch ? this.ctx.render.materials.patch(m) ?? m : m;
    return this.capMaterial;
  }

  private wreckMaterial: THREE.Material | null = null;

  /**
   * The broken face of a machine's hull: dark burnt metal, a little oily, with nothing red in it. The cut's own vertex
   * colours (meat, fat and bone, for a body) are not read.
   */
  private wreckCap(): THREE.Material {
    if (this.wreckMaterial) return this.wreckMaterial;
    const m = new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.5, metalness: 0.85, emissive: new THREE.Color(0x120703) });
    this.wreckMaterial = this.ctx.render.materials?.patch ? this.ctx.render.materials.patch(m) ?? m : m;
    return this.wreckMaterial;
  }

  /**
   * A piece of a machine's broken hull (torso.ts `buildWreck`), thrown from where it sits at `p`, `q`, as `throwPiece`
   * throws a piece of a trunk: the same body, the same cap on moving pieces, a trail of sparks for blood, and nothing
   * pools under it.
   */
  throwWreck(side: CutSide, skin: THREE.Material, p: THREE.Vector3, q: THREE.Quaternion, v: THREE.Vector3, spin: number): Half {
    const half = this.throwPiece(side, skin, p, q, v, spin, 0, this.wreckCap());
    half.scrap = true;
    half.pooled = true;
    half.emitter?.stop();
    half.emitter = this.ctx.fx.attachEmitter(half.mesh, 'sparkTrail', side.capCenter, 1.6) ?? null;
    half.ribbon = null;
    return half;
  }

  /** The cut face's material: wet red meat by vertex colour. Slabs wear it on their underside (slabs.ts). */
  get flesh(): THREE.Material {
    return this.cap();
  }

  /** Bone discs for every bone that crosses the plane. */
  private crossings(char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3): BoneCrossing[] {
    const out: BoneCrossing[] = [];
    const info = rigInfo(char.rig);
    const defs = char.rig.bones;
    for (let i = 0; i < info.count; i++) {
      const kids = info.children[i]!;
      const r = (defs[i]!.hit?.radius ?? 0) * 0.34;
      if (r <= 0 || char.severed.has(defs[i]!.region)) continue;
      _v.setFromMatrixPosition(char.bones[i]!.matrixWorld);
      const a = _v2.copy(_v).sub(point).dot(normal);
      for (const k of kids) {
        _o.setFromMatrixPosition(char.bones[k]!.matrixWorld);
        const b = _d.copy(_o).sub(point).dot(normal);
        if (a > 0 === b > 0) continue;
        const t = a / (a - b);
        out.push({
          x: _v.x + (_o.x - _v.x) * t, y: _v.y + (_o.y - _v.y) * t, z: _v.z + (_o.z - _v.z) * t, radius: r,
        });
      }
    }
    return out;
  }

  /**
   * The mesh a piece is drawn as: an instanced mesh of one. An instance has a colour of its own, which is where a rigid
   * piece keeps how burnt it is and when it was made (`burnTint`): a burnt body's halves are burnt and can burn on, and
   * every cut face dries (cooked.ts).
   */
  private meshFor(side: CutSide, skin: THREE.Material, burn: number): THREE.Mesh {
    const mesh = new THREE.InstancedMesh(side.geometry, [skin, this.cap()], 1);
    mesh.setMatrixAt(0, IDENTITY);
    mesh.setColorAt(0, burnTint(_tint, burn, 0, this.ctx.time.elapsed));
    return mesh;
  }

  /**
   * Cuts `char` in two (or more) along the plane and returns the pieces. `burn` is the char on the body, 0..1: its
   * halves are as burnt, and one burnt past the soot line spills no blood.
   */
  cut(char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3, damage: DamageInfo, burn = 0, machine = MACHINES.has(char.archetype)): Half[] {
    // A katana execution's cut: many planes, a hold and a parting of its own. A plain slice never comes here.
    if (damage.sliceOpts) return this.cutKatana(char, point, normal, damage, damage.sliceOpts, burn, machine);
    const { fx } = this.ctx;
    const made = this.halves.length;
    const geometry = char.bakePose();
    const n = _v.copy(normal).normalize().clone();
    const weld = this.weldFor(char, geometry);
    const started = performance.now();
    let result = cutMesh(geometry, point, n, machine ? [] : this.crossings(char, point, n), weld);
    if (result.above.length === 0 || result.below.length === 0) {
      // The swing plane missed the mesh. A sword kill must still cut, so move the plane onto the body.
      const hips = _o.setFromMatrixPosition(char.bones[0]!.matrixWorld).clone();
      hips.y += char.rig.height * 0.1;
      result = cutMesh(geometry, hips, n, machine ? [] : this.crossings(char, hips, n), weld);
    }
    this.lastCutMs = performance.now() - started;
    geometry.dispose();
    if (result.above.length === 0 || result.below.length === 0) return [];

    // Which way the upper piece slides: downhill along the plane, or with the blade on a flat cut.
    const slide = _v2.set(0, -1, 0).addScaledVector(n, n.y);
    if (slide.lengthSq() < 0.02) slide.copy(damage.dir).addScaledVector(n, -damage.dir.dot(n));
    if (slide.lengthSq() < 1e-4) slide.set(1, 0, 0);
    slide.normalize();
    const aboveIsUpper = result.above[0]!.origin.y >= result.below[0]!.origin.y;

    const skin = char.skinMaterial;
    result.above.forEach((side, i) => this.spawn(side, skin, slide, n, 1, damage, aboveIsUpper && i === 0, burn, machine));
    result.below.forEach((side, i) => this.spawn(side, skin, slide, n, -1, damage, !aboveIsUpper && i === 0, burn, machine));
    const pieces = this.halves.slice(made);

    const at = _o.copy(point);
    if (machine) {
      fx.sparks(at, n, 14, 0xffd080);
      fx.sparks(at, _d.copy(n).negate(), 14, 0xffd080);
      if (damage.vaporize) this.ctx.render.lights?.flash(at, 0xffa860, 4, 5, 0.25);
      this.ctx.audio?.play('impact_armor', { position: at, volume: 0.9, pitch: 0.85 });
    } else if (burn >= FireTuning.sootFrom && !damage.vaporize) {
      // Cooked through: the blade opens dry, dark meat. A breath of ash where it passed, and nothing runs.
      fx.embers(at, 4, 0.3);
    } else if (damage.vaporize) {
      // Cauterized: no blood, a spit of molten sparks along the cut and a flash.
      fx.sparks(at, n, 14, 0xffb060);
      fx.sparks(at, _d.copy(n).negate(), 14, 0xffb060);
      this.ctx.render.lights?.flash(at, 0xffa860, 4, 5, 0.25);
    } else {
      fx.bloodJet(at, _d.copy(damage.dir), 0.5);
      // What the blade carried off: a fan the way it cut, and a line of drops flung off it.
      this.blood.fan(at, damage.dir, 1.25);
      this.blood.castOff(at, damage.dir, 0.9 + Math.random() * 0.6);
      this.blood.splatterAlong(at, damage.dir, 5, 7, 0.6);
      this.blood.spray(at, damage.dir, 10, 9, 0.5, 0.12);
    }
    this.enforce();
    return pieces;
  }

  /** The weld table of this body's rig (one point on the surface for a UV seam's split vertices), made once a rig. */
  private weldFor(char: CharacterInstance, geometry: THREE.BufferGeometry): Int32Array {
    let weld = this.welds.get(char.rig);
    const vertCount = geometry.getAttribute('position').count;
    if (!weld || weld.length !== vertCount) {
      const bindGeo = char.bakePose(true);
      if (bindGeo && bindGeo !== geometry && bindGeo.getAttribute('position').count === vertCount) {
        weld = weldTable(bindGeo);
        bindGeo.dispose();
      } else {
        weld = weldTable(geometry);
      }
      this.welds.set(char.rig, weld);
    }
    return weld;
  }

  private spawn(side: CutSide, skin: THREE.Material, slide: THREE.Vector3, n: THREE.Vector3, sign: number, damage: DamageInfo, upper: boolean, char = 0, machine = false, parting: Parting | null = null): Half {
    const { R, world } = this.ctx.physics;
    const cap = machine ? this.wreckCap() : this.cap();
    // A half is placed unturned at its origin, so the cut lies through its cap's centre along `n` in its own frame too.
    // A piece with no seam burns from a plane far off its body: no edge glows, it still burns away.
    const burn = damage.vaporize ? sear(skin, cap, n, parting?.seam === false ? side.capCenter.clone().addScaledVector(n, -50) : side.capCenter) : null;
    const mesh = burn ? new THREE.Mesh(side.geometry, burn.materials) : machine ? new THREE.Mesh(side.geometry, [skin, cap]) : this.meshFor(side, skin, char);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.copy(side.origin);
    side.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), side.max.length());
    this.ctx.render.scene.add(mesh);

    // A katana slice's hold longer than a plain one's: nothing drifts, no gravity and no speed, until it lets go.
    const hold = parting ? parting.hold : SliceTuning.holdSeconds;
    const still = parting?.pin === true || hold > SliceTuning.holdSeconds + 1e-6;
    const body = world.createRigidBody(
      (still ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.dynamic())
        .setTranslation(side.origin.x, side.origin.y, side.origin.z)
        .setGravityScale(still ? 0 : SliceTuning.holdGravity * RagTuning.gravityScale)
        .setLinearDamping(0.1)
        .setAngularDamping(0.6)
        .setCcdEnabled(true),
    );
    const collider = R.ColliderDesc.convexHull(side.hull)
      ?? R.ColliderDesc.cuboid(Math.max(side.max.x, 0.015), Math.max(side.max.y, 0.015), Math.max(side.max.z, 0.015));
    world.createCollider(
      collider
        .setDensity(SliceTuning.density)
        .setFriction(0.7)
        .setRestitution(0.03)
        .setCollisionGroups(groups(CG.Ragdoll, CG.World | CG.Ragdoll | CG.Gib)),
      body,
    );
    const half = new Half(mesh, side);
    half.born = this.ctx.time.elapsed;
    half.body = body;
    half.ccd = true;
    half.burn = burn ? 0 : char;
    half.scrap = machine;
    half.still = still;
    half.releaseAt = this.ctx.time.elapsed + hold;
    if (upper) half.slide.copy(slide).multiplyScalar(parting ? parting.slide : SliceTuning.slideSpeed);
    half.slide.addScaledVector(n, sign * (parting ? parting.part : SliceTuning.partSpeed));
    half.slide.addScaledVector(damage.dir, 0.4);
    if (burn) {
      half.sear = burn;
      half.vapor = this.ctx.time.elapsed;
      half.vaporFor = rand(SliceTuning.vapor.seconds[0], SliceTuning.vapor.seconds[1]);
      // It burns away before it would bleed or pool.
      half.pooled = true;
    } else if (machine) {
      half.pooled = true;
      half.emitter = this.ctx.fx.attachEmitter(mesh, 'sparkTrail', side.capCenter, 2.2) ?? null;
    } else if (half.dry) half.pooled = true;
    else half.emitter = this.ctx.fx.attachEmitter(mesh, 'stumpSpray', side.capCenter, 3.5) ?? null;
    this.halves.push(half);
    return half;
  }

  // -------------------------------------------------------------------------------------------
  // Katana executions: many planes, prepared ahead, a hold and a parting (gore/katana.ts)
  // -------------------------------------------------------------------------------------------

  private readonly jobs: CutJob[] = [];

  /** Re-cuts refused because they would have left a piece open (`split`). For checks. */
  refused = 0;

  /** Precuts waiting for their slice. For checks. */
  get precuts(): number {
    return this.jobs.length + this.peelJobs.length;
  }

  /**
   * Starts working out a cut of `char` on `planes` (the kill's own first) from his pose now. Each frame after this does
   * one plane (`stepJobs`); the slice that comes for him takes what is done if he has not moved, and finishes the rest.
   */
  precut(char: CharacterInstance, planes: readonly CutPlane[], machine = MACHINES.has(char.archetype), opts?: DamageInfo['sliceOpts'], vaporize = false): void {
    this.dropJob(char);
    // A peel is its own cut (`PeelBuild`): the kill's plane and the hinge, not the planes one after another.
    if (opts?.hinge && planes.length > 0) {
      this.precutPeel(char, planes[0]!, opts, machine, !vaporize);
      return;
    }
    while (this.jobs.length >= KatanaSlice.maxJobs) this.jobs.shift()!.dispose();
    const job = this.newJob(char, planes.slice(0, 1 + KatanaSlice.maxMore), machine, opts?.reveal === true);
    job.born = this.ctx.time.elapsed;
    this.jobs.push(job);
  }

  /** His precut goes: he has been given back to the pool, burnt away or cut up some other way. */
  dropJob(char: CharacterInstance): void {
    for (let i = this.jobs.length - 1; i >= 0; i--) {
      if (this.jobs[i]!.char !== char) continue;
      this.jobs[i]!.dispose();
      this.jobs.splice(i, 1);
    }
    for (let i = this.peelJobs.length - 1; i >= 0; i--) {
      if (this.peelJobs[i]!.char !== char) continue;
      this.peelJobs[i]!.dispose();
      this.peelJobs.splice(i, 1);
    }
  }

  /** One plane a frame for every precut, and none kept for a body that has gone or was never sliced. */
  private stepJobs(now: number): void {
    for (let i = this.jobs.length - 1; i >= 0; i--) {
      const job = this.jobs[i]!;
      if (!job.char.root.parent || epochOf(job.char) !== job.epoch || now - job.born > KatanaSlice.jobSeconds) {
        job.dispose();
        this.jobs.splice(i, 1);
        continue;
      }
      if (!job.finished) this.stepJob(job);
    }
    for (let i = this.peelJobs.length - 1; i >= 0; i--) {
      const job = this.peelJobs[i]!;
      if (!job.char.root.parent || epochOf(job.char) !== job.epoch || now - job.born > KatanaSlice.jobSeconds) {
        job.dispose();
        this.peelJobs.splice(i, 1);
        continue;
      }
      job.step();
    }
  }

  /**
   * The body as it stands now, baked, with the bones crossing each plane and where every bone is. `reveal`: his ribs cut
   * through on the first plane too (bone discs), as a revealed kill's cut has them, whether precut or fresh.
   */
  private newJob(char: CharacterInstance, planes: readonly CutPlane[], machine: boolean, reveal = false): CutJob {
    const geometry = char.bakePose();
    const weld = this.weldFor(char, geometry);
    const own = planes.map(p => ({ point: p.point.clone(), normal: p.normal.clone().normalize() }));
    const crossings = own.map(p => (machine ? [] : this.crossings(char, p.point, p.normal)));
    const job = new CutJob(char, own, geometry, weld, crossings, poseOf(char), machine, epochOf(char));
    if (reveal && !machine && own.length > 0) {
      ribCrossings(char, own[0]!.point, own[0]!.normal, crossings[0]!);
      job.ribs = true;
    }
    return job;
  }

  /** One plane of a job: the first cuts the baked body, each next one every piece so far. */
  private stepJob(job: CutJob): void {
    const plane = job.planes[job.done]!;
    if (job.done === 0) {
      const geometry = job.geometry!;
      let result = cutMesh(geometry, plane.point, plane.normal, job.crossings[0], job.weld);
      if (result.above.length === 0 || result.below.length === 0) {
        // As a plain slice: a kill must cut, so a plane that missed him is moved onto his body.
        const hips = _o.setFromMatrixPosition(job.char.bones[0]!.matrixWorld).clone();
        hips.y += job.char.rig.height * 0.1;
        (plane.point as THREE.Vector3).copy(hips);
        result = cutMesh(geometry, hips, plane.normal, job.machine ? [] : this.crossings(job.char, hips, plane.normal), job.weld);
      }
      geometry.dispose();
      job.geometry = null;
      job.done = 1;
      if (result.above.length === 0 || result.below.length === 0) {
        for (const s of [...result.above, ...result.below]) s.geometry.dispose();
        job.failed = true;
        return;
      }
      job.first = result;
      job.pieces = [...result.above, ...result.below];
      return;
    }
    job.pieces = this.split(job.pieces, plane, job.crossings[job.done]!);
    job.done++;
  }

  /**
   * Cuts every piece by the plane, in each piece's own frame, the biggest first. A piece the plane misses stays as it is.
   * No more than `KatanaSlice.maxPieces` come out of it: a piece cut when that is near keeps each side whole (islands
   * ride with it), and past it the rest are left uncut.
   */
  private split(pieces: CutSide[], plane: CutPlane, crossings: readonly BoneCrossing[]): CutSide[] {
    const order = pieces.slice().sort((a, b) => boxVolume(b) - boxVolume(a));
    const out: CutSide[] = [];
    let count = pieces.length;
    const p = _d;
    for (const side of order) {
      p.copy(plane.point).sub(side.origin);
      // Bone crossing the plane, in the piece's frame: the cut only draws a disc that lies inside one of its loops.
      const local = crossings.map(c => ({ x: c.x - side.origin.x, y: c.y - side.origin.y, z: c.z - side.origin.z, radius: c.radius }));
      const most = count + 3 <= KatanaSlice.maxPieces ? 2 : count + 1 <= KatanaSlice.maxPieces ? 1 : 0;
      if (most === 0) {
        out.push(side);
        continue;
      }
      // A piece cut before has its cut face as its own vertices: welded by position, it is one piece with its skin, and
      // only what really is apart (a hand) comes off as its own.
      const r = cutMesh(side.geometry, p, plane.normal, local, weldTable(side.geometry), most);
      // The cut cannot always close a face that runs across two or more old cut faces: its outline is found as no loop at
      // all, and the new face is left open. Such a piece is kept whole for this plane instead.
      if (r.above.length > 0 && r.below.length > 0 && r.loops === 0) {
        for (const s of r.above) s.geometry.dispose();
        for (const s of r.below) s.geometry.dispose();
        this.refused++;
        out.push(side);
        continue;
      }
      if (r.above.length === 0 || r.below.length === 0) {
        for (const s of r.above) s.geometry.dispose();
        for (const s of r.below) s.geometry.dispose();
        out.push(side);
        continue;
      }
      for (const s of r.above) s.origin.add(side.origin);
      for (const s of r.below) s.origin.add(side.origin);
      out.push(...r.above, ...r.below);
      count += r.above.length + r.below.length - 1;
      side.geometry.dispose();
    }
    return out;
  }

  /** The precut for `char` if it is the cut asked for and he has not moved since; it is taken off the list either way. */
  private takeJob(char: CharacterInstance, planes: readonly CutPlane[], reveal = false): CutJob | null {
    const i = this.jobs.findIndex(j => j.char === char);
    if (i < 0) return null;
    const job = this.jobs[i]!;
    this.jobs.splice(i, 1);
    if (job.failed || job.epoch !== epochOf(char) || !samePlanes(job.planes, planes) || poseMoved(char, job.pose) > KatanaSlice.poseSlack
      || job.ribs !== (reveal && !job.machine)) {
      job.dispose();
      return null;
    }
    return job;
  }

  /** How the last katana slice was made, for checks: 'precut' when a precut was taken, 'fresh' when it was cut then. */
  lastKatana: 'precut' | 'fresh' | '' = '';

  /**
   * A katana execution's slice: the kill's plane and `opts.more` after it, from a precut if one is ready for him; held
   * `opts.hold` seconds, then the pieces part. One plane parts as a plain slice does at the speeds given; several let go
   * one after another, each pushed out from the middle of his trunk.
   */
  private cutKatana(
    char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3, damage: DamageInfo, opts: NonNullable<DamageInfo['sliceOpts']>,
    burn: number, machine: boolean,
  ): Half[] {
    const { fx } = this.ctx;
    this.lastPeel = null;
    if (opts.hinge) {
      const peeled = this.cutPeel(char, point, normal, damage, opts, burn, machine);
      if (peeled) return peeled;
    }
    const made = this.halves.length;
    const planes: CutPlane[] = [{ point, normal: normal.clone().normalize() }];
    for (const m of (opts.more ?? []).slice(0, KatanaSlice.maxMore)) planes.push({ point: m.point, normal: m.normal.clone().normalize() });
    const parting: Parting = {
      hold: THREE.MathUtils.clamp(opts.hold ?? SliceTuning.holdSeconds, 0, KatanaSlice.holdMax),
      part: Math.min(opts.part ?? SliceTuning.partSpeed, KatanaSlice.maxSpeed),
      slide: Math.min(opts.slide ?? SliceTuning.slideSpeed, KatanaSlice.maxSpeed),
    };
    let job = this.takeJob(char, planes, opts.reveal === true);
    this.lastKatana = job ? 'precut' : 'fresh';
    const started = performance.now();
    // Revealed: his ribs cut through on the kill's plane, a precut's as a fresh one's.
    if (!job) job = this.newJob(char, planes, machine, opts.reveal === true);
    while (!job.finished) this.stepJob(job);
    this.lastCutMs = performance.now() - started;
    if (job.failed || !job.first) {
      job.dispose();
      return [];
    }
    const n = job.planes[0]!.normal;
    const at = job.planes[0]!.point;
    const skin = char.skinMaterial;

    if (job.planes.length === 1) {
      // One plane: the plain slice's two halves, its upper one sliding off, at the speeds asked for.
      const result = job.first;
      const slide = _v2.set(0, -1, 0).addScaledVector(n, n.y);
      if (slide.lengthSq() < 0.02) slide.copy(damage.dir).addScaledVector(n, -damage.dir.dot(n));
      if (slide.lengthSq() < 1e-4) slide.set(1, 0, 0);
      slide.normalize();
      const aboveIsUpper = result.above[0]!.origin.y >= result.below[0]!.origin.y;
      // Revealed: the skin's lip along both edges turned out.
      if (opts.reveal && !machine) {
        flareCut(result.above[0]!);
        flareCut(result.below[0]!);
      }
      result.above.forEach((side, i) => this.spawn(side, skin, slide, n, 1, damage, aboveIsUpper && i === 0, burn, machine, parting));
      result.below.forEach((side, i) => this.spawn(side, skin, slide, n, -1, damage, !aboveIsUpper && i === 0, burn, machine, parting));
      // The speeds asked for are the speeds it gets along their lines: the blade's own carry (`spawn` adds 0.4 of
      // `damage.dir`) keeps only what lies across both, and gives way first to the 2.5 m/s ceiling.
      const carry = _d.copy(damage.dir).addScaledVector(n, -damage.dir.dot(n));
      carry.addScaledVector(slide, -carry.dot(slide)).multiplyScalar(0.4);
      for (let i = made; i < this.halves.length; i++) {
        const v = this.halves[i]!.slide;
        v.addScaledVector(damage.dir, -0.4);
        const room = KatanaSlice.maxSpeed * KatanaSlice.maxSpeed - v.lengthSq();
        if (room > 0) v.addScaledVector(carry, Math.min(1, Math.sqrt(room) / Math.max(carry.length(), 1e-6)));
        v.clampLength(0, KatanaSlice.maxSpeed);
      }
    } else {
      // Several: what is too small to keep goes as blood; the rest let go from the top down over `letGo`, each pushed out
      // from the middle of his trunk. He comes apart; he does not burst.
      const kept: CutSide[] = [];
      // Room under the halves' hard cap, burning pieces counted: the oldest steady pieces go first, and what still does not
      // fit goes as blood, as a sliver does.
      const room = this.makeRoom(Math.min(KatanaSlice.maxPieces, job.pieces.length));
      for (const side of job.pieces) {
        if (acrossOf(side) >= KatanaSlice.minAcross && kept.length < room) kept.push(side);
        else this.spit(side, damage, burn, machine);
      }
      job.pieces = [];
      const pinned: Parting = { ...parting, pin: true };
      kept.sort((a, b) => b.origin.y - a.origin.y);
      const middle = trunkMiddle(char, _o);
      const now = this.ctx.time.elapsed;
      kept.forEach((side, i) => {
        const half = this.spawn(side, skin, _v2.set(0, 0, 0), side.capNormal, 1, damage, false, burn, machine, pinned);
        half.releaseAt = now + parting.hold + (kept.length > 1 ? (KatanaSlice.letGo * i) / (kept.length - 1) : 0);
        pushOut(half.slide, side.origin, middle, rand(KatanaSlice.push[0], KatanaSlice.push[1]));
      });
    }

    // What the blade leaves where it went through him: the plain slice's at the first plane, and less at each next one.
    for (let i = 0; i < job.planes.length; i++) {
      const p = job.planes[i]!;
      const first = i === 0;
      if (machine) {
        fx.sparks(p.point, p.normal, first ? 14 : 6, 0xffd080);
        fx.sparks(p.point, _d.copy(p.normal).negate(), first ? 14 : 6, 0xffd080);
      } else if (burn >= FireTuning.sootFrom && !damage.vaporize) {
        fx.embers(p.point, first ? 4 : 2, 0.3);
      } else if (damage.vaporize) {
        fx.sparks(p.point, p.normal, first ? 14 : 6, 0xffb060);
        fx.sparks(p.point, _d.copy(p.normal).negate(), first ? 14 : 6, 0xffb060);
      } else if (first) {
        fx.bloodJet(p.point, _d.copy(damage.dir), 0.5);
        this.blood.fan(p.point, damage.dir, 1.25);
        this.blood.castOff(p.point, damage.dir, 0.9 + Math.random() * 0.6);
        this.blood.splatterAlong(p.point, damage.dir, 5, 7, 0.6);
        this.blood.spray(p.point, damage.dir, 10, 9, 0.5, 0.12);
      } else {
        fx.bloodJet(p.point, _d.copy(damage.dir), 0.3);
        this.blood.spray(p.point, damage.dir, 5, 7, 0.5, 0.1);
      }
    }
    if (machine || damage.vaporize) this.ctx.render.lights?.flash(at, 0xffa860, 4, 5, 0.25);
    if (machine) this.ctx.audio?.play('impact_armor', { position: at, volume: 0.9, pitch: 0.85 });
    job.dispose();
    // The new pieces as made: the cap below may take older ones out of the list, which moves the new ones' places in it.
    const made2 = this.halves.slice(made);
    this.enforce();
    return made2.filter(h => this.halves.includes(h));
  }

  // -------------------------------------------------------------------------------------------
  // The banana peel (`sliceOpts.hinge`, gore/peel.ts)
  // -------------------------------------------------------------------------------------------

  private readonly peels: PeelHinge[] = [];
  /** The last peel made, for gore's reveal and for checks. Null after a cut that made none. */
  lastPeel: PeelHinge | null = null;

  /** Hinged cuts whose joints are still in the world. For checks. */
  get hinges(): number {
    return this.peels.length;
  }

  private readonly peelJobs: PeelBuild[] = [];
  /** How the last peel was made, for checks: 'precut' when a prepared one was taken, 'fresh' when it was cut then. */
  lastPeelFrom: 'precut' | 'fresh' | '' = '';
  /** Milliseconds the last peel's stages took, wherever they ran: the bake, the waist, the split, the arms. For checks. */
  readonly lastPeelStages = [0, 0, 0, 0];

  /**
   * Starts working out a peel of `char` on the kill's plane (`planes[0]`) from his pose now: the bake now, then a stage a
   * frame (`PeelBuild`). The kill that comes for him with the same plane, the same `hinge.at` and `reveal`, and his pose
   * not moved, only places the pieces.
   */
  private precutPeel(char: CharacterInstance, plane: CutPlane, opts: NonNullable<DamageInfo['sliceOpts']>, machine: boolean, limp: boolean): void {
    const at = typeof opts.hinge === 'object' && opts.hinge.at ? opts.hinge.at.clone() : null;
    const frame = peelFrame(char, plane.point, plane.normal, at);
    if (!frame) return;
    while (this.peelJobs.length >= KatanaSlice.maxJobs) this.peelJobs.shift()!.dispose();
    const job = new PeelBuild(char, frame, at, opts.reveal === true, machine, limp, poseOf(char), epochOf(char), this.peelDeps);
    job.born = this.ctx.time.elapsed;
    this.peelJobs.push(job);
  }

  private readonly peelDeps = {
    crossings: (char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3) => this.crossings(char, point, normal),
    weldFor: (char: CharacterInstance, geometry: THREE.BufferGeometry) => this.weldFor(char, geometry),
    moved: (char: CharacterInstance, pose: Float32Array) => poseMoved(char, pose) > KatanaSlice.poseSlack,
  };

  /** The prepared peel for `char` if it is the one asked for and he has not moved since; taken off the list either way. */
  private takePeel(char: CharacterInstance, frame: PeelFrame, at: THREE.Vector3 | null, reveal: boolean, machine: boolean, limp: boolean): PeelBuild | null {
    const i = this.peelJobs.findIndex(j => j.char === char);
    if (i < 0) return null;
    const job = this.peelJobs[i]!;
    this.peelJobs.splice(i, 1);
    const sameAt = (job.at === null) === (at === null) && (!at || job.at!.distanceTo(at) <= KatanaSlice.planeOffset)
      // The waist it cut: through the same hinge centre, square to the same up (a default hinge moves with the kill point).
      && job.frame.centre.distanceTo(frame.centre) <= KatanaSlice.planeOffset && job.frame.up.dot(frame.up) >= KatanaSlice.planeCos;
    if (job.failed || job.epoch !== epochOf(char) || !sameAt || job.reveal !== reveal || job.machine !== machine || job.limp !== limp
      || !samePlanes([{ point: job.frame.point, normal: job.frame.n }], [{ point: frame.point, normal: frame.n }])
      || poseMoved(char, job.pose) > KatanaSlice.poseSlack) {
      job.dispose();
      return null;
    }
    return job;
  }

  /**
   * A cut that stops at the low end and folds open there. A full plane from his belly to his shoulder would go on down
   * through a leg, so it is two cuts (`PeelBuild`): his waist across (`up`, through the hinge), which takes his hips and
   * legs off as the base, then the kill's plane through the rest only. Each top is held to the base by a revolute joint
   * and turns out about it as it lets go, its cut face turning towards the camera; its arm hangs loose on two bodies of
   * its own. Null when it cannot be made (not a man's rig, a plane square to his trunk, a cut that misses), and the caller
   * cuts as before.
   */
  private cutPeel(
    char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3, damage: DamageInfo, opts: NonNullable<DamageInfo['sliceOpts']>,
    burn: number, machine: boolean,
  ): Half[] | null {
    const hinge = typeof opts.hinge === 'object' ? opts.hinge : {};
    const at = hinge.at ? hinge.at.clone() : null;
    const frame = peelFrame(char, point, normal, at);
    if (!frame) {
      this.dropJob(char);
      return null;
    }
    const reveal = opts.reveal === true;
    const limp = !damage.vaporize;
    const started = performance.now();
    let job = this.takePeel(char, frame, at, reveal, machine, limp);
    this.lastPeelFrom = job ? 'precut' : 'fresh';
    this.dropJob(char);
    if (!job) job = new PeelBuild(char, frame, at, reveal, machine, limp, poseOf(char), epochOf(char), this.peelDeps);
    while (!job.finished) job.step();
    for (let i = 0; i < 4; i++) this.lastPeelStages[i] = job.ms[i]!;
    const parts = job.take();
    job.dispose();
    this.lastCutMs = performance.now() - started;
    if (!parts) return null;
    const { centre, up, out, n } = frame;

    // The pieces, held still through the hold and let go together. The base's burn shows no seam: its cut is the hidden
    // waist, and the energy blade's seam is the kill's diagonal alone.
    const parting: Parting = { hold: THREE.MathUtils.clamp(opts.hold ?? SliceTuning.holdSeconds, 0, KatanaSlice.holdMax), part: 0, slide: 0, pin: true };
    const skin = char.skinMaterial;
    // Room for its three pieces under the hard cap at once, burning pieces counted (a burning piece is not put down).
    this.roomFor(3);
    const baseHalf = this.spawn(parts.base, skin, _v2.set(0, 0, 0), up, -1, damage, false, burn, machine, { ...parting, seam: false });
    const topA = this.spawn(parts.a, skin, _v2.set(0, 0, 0), n, 1, damage, false, burn, machine, parting);
    const topB = this.spawn(parts.b, skin, _v2.set(0, 0, 0), n, -1, damage, false, burn, machine, parting);
    // The base goes over with the blade a little; the tops are what move.
    baseHalf.slide.copy(damage.dir).addScaledVector(up, -damage.dir.dot(up)).clampLength(0, 1).multiplyScalar(0.3);

    while (this.peels.length >= PeelTuning.maxHinges) this.dissolve(this.peels[0]!);
    const peel = new PeelHinge(baseHalf, [topA, topB]);
    peel.centre.copy(centre);
    peel.up.copy(up);
    peel.out.copy(out);
    const angle = THREE.MathUtils.clamp(hinge.angle ?? PeelTuning.angle, 0.2, PeelTuning.angleMax);
    const spin = THREE.MathUtils.clamp(hinge.spin ?? PeelTuning.spin, 0, PeelTuning.spinMax);
    const halfWidth = (char.rig.bones[HumanoidBone.spine]!.hit?.radius ?? 0.135) * PeelTuning.pivotOut;
    // Where the camera is, level from the hinge: each cut face turns towards it as it opens (his front with none).
    const view = _o.copy(this.ctx.render.camera?.position ?? centre).sub(centre);
    view.addScaledVector(up, -view.dot(up));
    if (view.lengthSq() < 1e-4) {
      view.setFromMatrixColumn(char.root.matrixWorld, 2);
      view.addScaledVector(up, -view.dot(up));
    }
    view.normalize();
    const { R, world } = this.ctx.physics;
    [topA, topB].forEach((t, i) => {
      const sign = i === 0 ? 1 : -1;
      // Its pivot: out from the cut's centre towards its own side, half way to its middle, so its inner edge parts first
      // and its weight is outside the pivot (at the outer edge of the waist, the top with his head was held shut by it).
      const reach = Math.max(0, _v.copy(t.side.origin).sub(centre).dot(out) * sign);
      const pivot = new THREE.Vector3().copy(centre).addScaledVector(out, sign * THREE.MathUtils.clamp(reach * 0.5, 0.02, halfWidth));
      // The line it turns about: square to his trunk and to the way it folds, tilted so the turn also swings its cut face
      // (facing the other top) round towards the camera: the opening is seen, not its edge.
      const axis = new THREE.Vector3().crossVectors(up, out).multiplyScalar(sign);
      const face = _d.copy(out).multiplyScalar(-sign);
      axis.addScaledVector(_v.crossVectors(face, view), PeelTuning.toward).normalize();
      const onBase = pivot.clone().sub(baseHalf.side.origin);
      const onTop = pivot.clone().sub(t.side.origin);
      const joint = world.createImpulseJoint(R.JointData.revolute(onBase, onTop, axis), baseHalf.body!, t.body!, true) as RAPIER.RevoluteImpulseJoint;
      // Outward is positive about this axis (`peel.test.ts` measures it). Limits set on the joint data are not read for a
      // revolute joint: they are set on the joint.
      joint.setLimits(-PeelTuning.inward, angle);
      // Heavy: the hinge's motor holds the fold to its pace (`angle` over `foldSeconds`) whatever its weight would do.
      joint.configureMotorVelocity(angle / PeelTuning.foldSeconds, PeelTuning.foldStrength);
      joint.setContactsEnabled(false);
      peel.joints.push(joint);
      peel.onBase.push(onBase);
      peel.onTop.push(onTop);
      peel.axes.push(axis);
      // Turning out about the pivot as it lets go, and moving as that turn moves it, so the joint has nothing to undo;
      // heavy, so the fold takes most of a second.
      t.spin.copy(axis).multiplyScalar(spin);
      t.slide.crossVectors(t.spin, _v.copy(t.side.origin).sub(pivot)).clampLength(0, KatanaSlice.maxSpeed);
      t.body!.setAngularDamping(PeelTuning.damping);
      // The tops meet along the cut and would push each other off: they touch the world and loose pieces only.
      t.body!.collider(0).setCollisionGroups(groups(CG.Ragdoll, CG.World | CG.Gib));
      t.peel = peel;
      t.pivot.copy(pivot);
      const rests = i === 0 ? parts.limbsA : parts.limbsB;
      if (rests.length > 0 && t.sear === null) this.hangLimbs(t, rests);
    });
    baseHalf.peel = peel;
    this.peels.push(peel);
    this.lastPeel = peel;

    const { fx } = this.ctx;
    if (machine) {
      fx.sparks(point, n, 14, 0xffd080);
      fx.sparks(point, _d.copy(n).negate(), 14, 0xffd080);
      this.ctx.audio?.play('impact_armor', { position: point, volume: 0.9, pitch: 0.85 });
    } else if (burn >= FireTuning.sootFrom && !damage.vaporize) {
      fx.embers(point, 4, 0.3);
    } else if (damage.vaporize) {
      fx.sparks(point, n, 14, 0xffb060);
      fx.sparks(point, _d.copy(n).negate(), 14, 0xffb060);
    } else {
      fx.bloodJet(point, _d.copy(damage.dir), 0.5);
      this.blood.fan(point, damage.dir, 1.25);
      this.blood.castOff(point, damage.dir, 0.9 + Math.random() * 0.6);
      this.blood.splatterAlong(point, damage.dir, 5, 7, 0.6);
      this.blood.spray(point, damage.dir, 10, 9, 0.5, 0.12);
    }
    if (machine || damage.vaporize) this.ctx.render.lights?.flash(point, 0xffa860, 4, 5, 0.25);
    this.enforce();
    // Its own three, not the list from where it stood before: the cap may have taken older pieces out of it.
    return [baseHalf, topA, topB].filter(h => this.halves.includes(h));
  }

  /**
   * Room for `want` new pieces under `SliceTuning.hardCap` now, every piece not sinking counted, burning ones too: the
   * oldest steady pieces sink (`makeRoom`), and if that is not enough the oldest burning ones go at once, as ash.
   */
  private roomFor(want: number): void {
    let short = want - this.makeRoom(want);
    for (let i = 0; i < this.halves.length && short > 0; i++) {
      const h = this.halves[i]!;
      if (h.sinking >= 0 || h.vapor < 0) continue;
      this.ctx.fx.embers(_v.copy(h.side.capCenter).applyQuaternion(h.mesh.quaternion).add(h.mesh.position), 4, 0.3);
      this.remove(h);
      this.halves.splice(i--, 1);
      short--;
    }
  }

  /**
   * His arm on a top hangs loose: an upper arm and a forearm body, each a capsule on the bone as cut, held by a ball joint
   * at the shoulder and a hinge at the elbow within the rig's bend, touching the world only. Held still with the top until
   * it lets go. The top's arm vertices follow the two bodies each frame (`deformLimb`).
   */
  private hangLimbs(top: Half, rests: readonly LimbRest[]): void {
    const { R, world } = this.ctx.physics;
    const geo = top.side.geometry;
    // The arm swings past the piece's box: drawn whatever its sphere says while it can.
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), top.side.max.length() + 0.8);
    top.limbs = [];
    for (const rest of rests) {
      const cu = rest.shoulder.clone().lerp(rest.elbow, 0.5);
      const cf = rest.elbow.clone().lerp(rest.wrist, 0.5);
      const body = (c: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, r: number): RAPIER.RigidBody => {
        const rb = world.createRigidBody(
          R.RigidBodyDesc.kinematicPositionBased().setTranslation(c.x, c.y, c.z).setGravityScale(0)
            .setLinearDamping(0.2).setAngularDamping(PeelTuning.limbDamping),
        );
        const len = Math.max(a.distanceTo(b), 0.02);
        const q = new THREE.Quaternion().setFromUnitVectors(_up, _v.copy(b).sub(a).normalize());
        world.createCollider(
          R.ColliderDesc.capsule(len * 0.5, r).setRotation(q).setDensity(SliceTuning.density).setFriction(0.7)
            .setCollisionGroups(groups(CG.Ragdoll, CG.World)),
          rb,
        );
        return rb;
      };
      const upper = body(cu, rest.shoulder, rest.elbow, rest.ru);
      const fore = body(cf, rest.elbow, rest.wrist, rest.rf);
      const shoulder = world.createImpulseJoint(
        R.JointData.spherical(rest.shoulder.clone().sub(top.side.origin), rest.shoulder.clone().sub(cu)), top.body!, upper, true,
      );
      shoulder.setContactsEnabled(false);
      const elbow = world.createImpulseJoint(
        R.JointData.revolute(rest.elbow.clone().sub(cu), rest.elbow.clone().sub(cf), rest.elbowAxis), upper, fore, true,
      ) as RAPIER.RevoluteImpulseJoint;
      // The rig's elbow bends the forearm by a negative turn about its x, 0 to -2.4 from straight; the bodies are made
      // unturned, so the limits are from the bend he had when cut.
      elbow.setLimits(-2.4 - rest.elbowAngle - 0.05, -rest.elbowAngle + 0.05);
      elbow.setContactsEnabled(false);
      top.limbs.push(new Limb(rest, upper, fore, [shoulder, elbow], cu, cf));
    }
  }

  /** The loose arms of a piece leave the world, joints first; the arm stays where it last hung. */
  private dropLimbs(h: Half): void {
    if (!h.limbs) return;
    const world = this.ctx.physics.world;
    for (const l of h.limbs) {
      for (const j of l.joints) if (j.isValid()) world.removeImpulseJoint(j, true);
      world.removeRigidBody(l.upper);
      world.removeRigidBody(l.fore);
    }
    h.limbs = null;
  }

  /** A piece's loose arms let go with it: falling, at the speed its turn gives them. */
  private releaseLimbs(h: Half): void {
    if (!h.limbs) return;
    const { R } = this.ctx.physics;
    for (const l of h.limbs) {
      for (const [b, c] of [[l.upper, l.cu], [l.fore, l.cf]] as const) {
        b.setBodyType(R.RigidBodyType.Dynamic, true);
        b.setGravityScale(RagTuning.gravityScale, true);
        b.setLinvel(_v.crossVectors(h.spin, _d.copy(c).sub(h.pivot)), true);
        b.setAngvel(h.spin, true);
      }
    }
  }

  /** A piece's arm vertices placed by its loose arms' bodies, this frame. */
  private bendLimbs(h: Half): void {
    const geo = h.side.geometry;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const nor = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const quat = geo.getAttribute('aSkinQuat') as THREE.BufferAttribute | undefined;
    const top = this.poseOf(h.body!, _topPose);
    for (const l of h.limbs!) {
      deformLimb(l.rest, top, h.side.origin, this.poseOf(l.upper, _upperPose), l.cu, this.poseOf(l.fore, _forePose), l.cf,
        pos.array as Float32Array, (nor?.array as Float32Array) ?? null, (quat?.array as Float32Array) ?? null);
    }
    pos.needsUpdate = true;
    if (nor) nor.needsUpdate = true;
    if (quat) quat.needsUpdate = true;
  }

  /** A body's pose into `out`, read in place (no allocation). */
  private poseOf(body: RAPIER.RigidBody, out: { t: THREE.Vector3; q: THREE.Quaternion }): { t: THREE.Vector3; q: THREE.Quaternion } {
    body.translation(out.t as never);
    body.rotation(out.q as never);
    return out;
  }

  /** A peel's joints leave the world and its pieces go on free (one of them frozen, gone, or the hinge cap reached). */
  private dissolve(peel: PeelHinge): void {
    const world = this.ctx.physics.world;
    for (const j of peel.joints) if (j.isValid()) world.removeImpulseJoint(j, true);
    peel.joints.length = 0;
    peel.base.peel = null;
    for (const t of peel.tops) t.peel = null;
    const i = this.peels.indexOf(peel);
    if (i >= 0) this.peels.splice(i, 1);
    if (this.lastPeel === peel) this.lastPeel = null;
  }

  /** Every piece of a peel has lain calm `settle` seconds (or has no body): only then may one of them be frozen. */
  private peelCalm(peel: PeelHinge, settle: number): boolean {
    if (peel.base.body && peel.base.calm <= settle) return false;
    for (const t of peel.tops) if (t.body && t.calm <= settle) return false;
    return true;
  }

  /**
   * Room for `want` new pieces under `SliceTuning.hardCap`, every piece not sinking counted, burning ones too: the oldest
   * steady pieces sink to make it (a burning piece cannot be put down, it is ash in a second). Returns how many fit.
   */
  private makeRoom(want: number): number {
    let live = 0;
    for (const h of this.halves) if (h.sinking < 0) live++;
    const now = this.ctx.time.elapsed;
    for (let i = 0; i < this.halves.length && live + want > SliceTuning.hardCap; i++) {
      const h = this.halves[i]!;
      if (h.sinking >= 0 || h.vapor >= 0) continue;
      this.freeze(h);
      h.mesh.matrixAutoUpdate = true;
      h.sinking = now;
      live--;
    }
    return Math.max(0, Math.min(want, SliceTuning.hardCap - live));
  }

  /** A piece too small to keep: a spit of blood where it was (sparks off a machine or a burning cut, ash off a burnt one). */
  private spit(side: CutSide, damage: DamageInfo, burn: number, machine: boolean): void {
    const at = _v.copy(side.capCenter).add(side.origin);
    if (machine || damage.vaporize) this.ctx.fx.sparks(at, side.capNormal, 4, 0xffb060);
    else if (burn >= FireTuning.sootFrom) this.ctx.fx.embers(at, 2, 0.2);
    else this.blood.spray(at, side.capNormal, 4, 3, 0.7, 0.06);
    side.geometry.dispose();
  }

  /**
   * A broken piece of a trunk (torso.ts), thrown from where it sits at `p`, `q`. Its geometry is the kit's and stays. `v`
   * is at full gravity: under the tempo dial it is slowed by its square root, as a limb's throw is, so it lands as far.
   */
  throwPiece(side: CutSide, skin: THREE.Material, p: THREE.Vector3, q: THREE.Quaternion, v: THREE.Vector3, spin: number, burn = 0, cap: THREE.Material | null = null): Half {
    const { R, world } = this.ctx.physics;
    const mesh = cap ? new THREE.Mesh(side.geometry, [skin, cap]) : this.meshFor(side, skin, burn);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.copy(p);
    mesh.quaternion.copy(q);
    this.ctx.render.scene.add(mesh);
    const k = Math.sqrt(RagTuning.gravityScale);
    const vx = v.x * k, vy = v.y * k, vz = v.z * k;
    const fast = vx * vx + vy * vy + vz * vz >= HALF_CCD_SPEED_SQ;
    _vec.x = rand(-spin, spin) * k;
    _vec.y = rand(-spin, spin) * k;
    _vec.z = rand(-spin, spin) * k;
    const body = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y, p.z)
        .setRotation(q)
        .setLinvel(vx, vy, vz)
        .setAngvel(_vec)
        .setGravityScale(RagTuning.gravityScale)
        .setLinearDamping(0.1)
        .setAngularDamping(0.6)
        .setCcdEnabled(fast),
    );
    const collider = R.ColliderDesc.convexHull(side.hull)
      ?? R.ColliderDesc.cuboid(Math.max(side.max.x, 0.015), Math.max(side.max.y, 0.015), Math.max(side.max.z, 0.015));
    world.createCollider(
      collider.setDensity(SliceTuning.density).setFriction(0.7).setRestitution(0.05)
        .setCollisionGroups(groups(CG.Ragdoll, CG.World | CG.Ragdoll | CG.Gib)),
      body,
    );
    const half = new Half(mesh, side);
    half.born = this.ctx.time.elapsed;
    half.shared = true;
    half.body = body;
    half.ccd = fast;
    half.burn = burn;
    // A piece of a burnt body is cooked through: it sprays, trails and pools nothing. Nor does a machine's (`throwWreck`).
    if (half.dry || cap) half.pooled = true;
    else {
      half.emitter = this.ctx.fx.attachEmitter(mesh, 'stumpSpray', side.capCenter, 2.5) ?? null;
      half.ribbon = this.trail?.open(half) ?? null;
    }
    this.halves.push(half);
    this.enforce();
    return half;
  }

  /**
   * Draws one piece out of sight for a frame, so the programs a cut piece is drawn with (the skin's unskinned variant, the
   * cut face) compile at load and not on the first gib or slice of a fight.
   */
  warm(side: CutSide, skin: THREE.Material): void {
    // And the burning copies (sear.ts), so the energy blade's first cut does not compile them mid-swing.
    const burn = sear(skin, this.cap(), _up, side.capCenter);
    const meshes: THREE.Mesh[] = [this.meshFor(side, skin, 0), new THREE.Mesh(side.geometry, burn.materials)];
    for (const mesh of meshes) {
      const isBurn = mesh.material === burn.materials;
      mesh.position.y = -500;
      mesh.frustumCulled = false;
      mesh.onAfterRender = () => {
        mesh.onAfterRender = () => {};
        queueMicrotask(() => {
          mesh.removeFromParent();
          (mesh as Partial<THREE.InstancedMesh>).dispose?.();
          if (isBurn) for (const m of burn.materials) m.dispose();
        });
      };
      this.ctx.render.scene.add(mesh);
    }
  }

  /** Compiles the machine wreck hull-cap shader at load so the first machine kill has no shader stall. */
  warmWreck(side: CutSide, skin: THREE.Material): void {
    const mesh = new THREE.Mesh(side.geometry, [skin, this.wreckCap()]);
    mesh.position.y = -500;
    mesh.frustumCulled = false;
    mesh.onAfterRender = () => {
      mesh.onAfterRender = () => {};
      queueMicrotask(() => {
        mesh.removeFromParent();
      });
    };
    this.ctx.render.scene.add(mesh);
  }

  /** Asked whether a piece could be seen from the camera (mess.ts). Left unset, every piece counts as in sight. */
  inView: ((at: THREE.Vector3, radius: number) => boolean) | null = null;

  private enforce(): void {
    let live = 0;
    for (const h of this.halves) if (h.sinking < 0 && h.vapor < 0) live++;
    const now = this.ctx.time.elapsed;
    // Out of sight first, and those go at once: there is nothing to watch.
    if (this.inView) {
      for (let i = 0; i < this.halves.length && live > SliceTuning.maxHalves; i++) {
        const h = this.halves[i]!;
        if (h.sinking >= 0 || h.vapor >= 0 || h.body || this.inView(h.mesh.position, 1)) continue;
        this.remove(h);
        this.halves.splice(i--, 1);
        live--;
      }
    }
    for (let i = 0; i < this.halves.length && live > SliceTuning.maxHalves; i++) {
      const h = this.halves[i]!;
      if (h.sinking >= 0 || h.vapor >= 0) continue;
      if (now - h.born < SliceTuning.minShown && live <= SliceTuning.hardCap) break;
      this.freeze(h);
      h.mesh.matrixAutoUpdate = true;
      h.sinking = this.ctx.time.elapsed;
      live--;
    }
  }

  private freeze(h: Half): void {
    // A peel's joints go before its body does: the world would drop them with the body, leaving the handles dangling.
    if (h.peel) this.dissolve(h.peel);
    if (h.limbs) this.dropLimbs(h);
    if (h.body) this.ctx.physics.world.removeRigidBody(h.body);
    h.body = null;
    h.ccd = false;
    // At rest it lies in its own pool and casts no shadow of its own, as a settled body and a limb at rest do not: with
    // one, twenty-eight pieces were 110 draws.
    h.mesh.castShadow = false;
    h.mesh.matrixAutoUpdate = false;
    h.mesh.updateMatrix();
    h.emitter?.stop();
    h.emitter = null;
    if (!h.pooled) {
      h.pooled = true;
      this.blood.pool(h.mesh.position, rand(1.1, 1.7), 3.5);
    }
  }

  private nextEnforce = 0;

  update(dt: number): void {
    const now = this.ctx.time.elapsed;
    if (this.jobs.length > 0 || this.peelJobs.length > 0) this.stepJobs(now);
    // Pieces kept past the cap while they were fresh go once they have been seen.
    if (now >= this.nextEnforce) {
      this.nextEnforce = now + 0.5;
      this.enforce();
    }
    const t = SliceTuning;
    // Landings are heard as they would be at full gravity: slower under the dial by its square root, like a body's.
    const heard = 1 / Math.sqrt(RagTuning.gravityScale);
    for (let i = this.halves.length - 1; i >= 0; i--) {
      const h = this.halves[i]!;
      if (h.sinking >= 0) {
        const k = (now - h.sinking) / t.sinkSeconds;
        if (k >= 1) {
          this.remove(h);
          this.halves.splice(i, 1);
        } else {
          h.mesh.position.y -= dt * 0.5;
        }
        continue;
      }
      if (h.vapor >= 0 && this.burnAway(h, now)) {
        this.remove(h);
        this.halves.splice(i, 1);
        continue;
      }
      const body = h.body;
      if (!body) continue;
      if (h.releaseAt > 0 && now >= h.releaseAt) {
        h.releaseAt = 0;
        if (h.still) {
          h.still = false;
          body.setBodyType(this.ctx.physics.R.RigidBodyType.Dynamic, true);
        }
        // Halves of a body fall the way a body does, on the tempo dial.
        body.setGravityScale(RagTuning.gravityScale, true);
        body.setLinvel(h.slide, true);
        if (h.spin.lengthSq() > 0) body.setAngvel(h.spin, true);
        if (h.limbs) this.releaseLimbs(h);
      }
      body.translation(h.p);
      body.rotation(h.q);
      body.linvel(h.v);
      const speed = h.v.length();
      if (h.ccd && h.releaseAt === 0 && speed < HALF_CCD_SPEED) {
        body.enableCcd(false);
        h.ccd = false;
      }
      if (!h.scrap) h.nextThud = this.impacts.land('body', (h.speed - speed) * heard, h.speed * heard, h.p, h.nextThud);
      h.speed = speed;
      // From its torn face, which is where a piece of a trunk bleeds.
      if (h.ribbon && speed > TrailTuning.minSpeed && now - h.born < TrailTuning.seconds) {
        this.trail!.feed(h.ribbon, h, _v.copy(h.side.capCenter).applyQuaternion(h.q).add(h.p), h.v);
      }
      h.mesh.position.copy(h.p);
      h.mesh.quaternion.copy(h.q);
      if (h.limbs) this.bendLimbs(h);
      h.age += dt;
      if (h.v.lengthSq() < t.calmSpeed * t.calmSpeed && h.releaseAt === 0) h.calm += dt;
      else h.calm = 0;
      // A burning half floats until it is gone.
      // A peel's pieces are frozen together, once all of them lie calm: the base frozen first would let the tops go.
      if (h.vapor < 0 && (h.calm > t.settle || h.age > t.maxSimTime) && (!h.peel || h.age > t.maxSimTime || this.peelCalm(h.peel, t.settle))) this.freeze(h);
    }
  }

  /** One frame of a half burning away (`SliceTuning.vapor`). True when it is ash, and should go. */
  private burnAway(h: Half, now: number): boolean {
    const v = SliceTuning.vapor;
    const k = (now - h.vapor) / h.vaporFor;
    const { fx } = this.ctx;
    const at = _v.copy(h.side.capCenter).applyQuaternion(h.mesh.quaternion).add(h.mesh.position);
    if (k >= 1) {
      fx.embers(at, 5, 0.4);
      fx.sparks(at, _up, 4, 0xffb060);
      return true;
    }
    h.sear!.k.value = k;
    // Its shadow would stay whole while it burns: none once it starts to go.
    if (k > 0.2) h.mesh.castShadow = false;
    const body = h.body;
    if (!h.lifted && k >= v.lift && body && h.releaseAt === 0) {
      h.lifted = true;
      body.setGravityScale(v.gravity, true);
      body.setLinearDamping(v.drag);
      body.linvel(h.v);
      _vec.x = h.v.x * 0.3;
      _vec.y = Math.max(h.v.y, 0) + v.rise * rand(0.8, 1.2);
      _vec.z = h.v.z * 0.3;
      body.setLinvel(_vec, true);
    }
    // A cut body is several pieces at once: a few embers a piece, not a body's worth each.
    if (now >= h.ashAt) {
      h.ashAt = now + v.ashEvery;
      fx.embers(at, 1, 0.2);
      fx.sparks(at, _up, 1, k < 0.5 ? 0xffc080 : 0x9fe0ff);
    }
    return false;
  }

  private remove(h: Half): void {
    this.freeze(h);
    h.mesh.removeFromParent();
    // An instanced mesh of one owns two GPU buffers (its matrix and its colour) that only its own dispose frees: left
    // out, every half and trunk piece ever made kept both (the leak soak: three buffers and three vertex arrays a kill).
    (h.mesh as Partial<THREE.InstancedMesh>).dispose?.();
    if (h.sear) for (const m of h.sear.materials) m.dispose();
    if (!h.shared) h.side.geometry.dispose();
  }

  /** Ray against each half's local bounding box. Halves are too irregular to bother with more. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, point: THREE.Vector3, normal: THREE.Vector3): Half | null {
    let best = maxDist;
    let found: Half | null = null;
    for (let i = 0; i < this.halves.length; i++) {
      const h = this.halves[i]!;
      if (h.sinking >= 0) continue;
      _inv.copy(h.mesh.quaternion).conjugate();
      _o.copy(origin).sub(h.mesh.position).applyQuaternion(_inv);
      _d.copy(dir).applyQuaternion(_inv);
      const t = slab(_o, _d, h.side.min, h.side.max);
      if (t >= 0 && t < best) {
        best = t;
        found = h;
      }
    }
    if (found) {
      this.lastDistance = best;
      point.copy(origin).addScaledVector(dir, best);
      normal.copy(dir).negate();
    }
    return found;
  }

  private wake(h: Half, ccd = false): void {
    if (h.body || h.sinking >= 0) return;
    const { R, world } = this.ctx.physics;
    const body = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(h.mesh.position.x, h.mesh.position.y, h.mesh.position.z)
        .setRotation(h.mesh.quaternion)
        .setGravityScale(RagTuning.gravityScale)
        .setLinearDamping(0.1)
        .setAngularDamping(0.6)
        .setCcdEnabled(ccd),
    );
    const collider = R.ColliderDesc.convexHull(h.side.hull)
      ?? R.ColliderDesc.cuboid(Math.max(h.side.max.x, 0.015), Math.max(h.side.max.y, 0.015), Math.max(h.side.max.z, 0.015));
    world.createCollider(
      collider.setDensity(SliceTuning.density).setFriction(0.7).setRestitution(0.03)
        .setCollisionGroups(groups(CG.Ragdoll, CG.World | CG.Ragdoll | CG.Gib)),
      body,
    );
    h.body = body;
    h.ccd = ccd;
    h.age = 0;
    h.calm = 0;
    h.mesh.matrixAutoUpdate = true;
    h.mesh.castShadow = true;
    if (h.pins.length > 0) {
      const anchorBody = this.ctx.physics.anchorBody;
      for (const p of h.pins) {
        const joint = world.createImpulseJoint(R.JointData.spherical(p.local, p.anchor), body, anchorBody, true);
        joint.setContactsEnabled(false);
      }
    }
  }

  damage(handle: unknown, point: THREE.Vector3, impulse: THREE.Vector3): void {
    if (!(handle instanceof Half)) return;
    this.wake(handle, true);
    if (handle.body && !handle.ccd) {
      handle.body.enableCcd(true);
      handle.ccd = true;
    }
    handle.body?.applyImpulseAtPoint(impulse, point, true);
  }

  /** Every piece sinks away now: the floor is being cleared. */
  dismiss(): void {
    for (const h of this.halves) {
      if (h.sinking >= 0 || h.vapor >= 0) continue;
      this.freeze(h);
      h.mesh.matrixAutoUpdate = true;
      h.sinking = this.ctx.time.elapsed;
    }
  }

  /**
   * Someone walked into the pieces lying at `at`: each still one within `radius` wakes and is shoved along `vx, vz`, away
   * from whoever it was, a couple a call. Returns how many.
   */
  shove(at: THREE.Vector3, radius: number, vx: number, vz: number): number {
    let n = 0;
    const speed = Math.hypot(vx, vz);
    for (let i = 0; i < this.halves.length && n < 2; i++) {
      const h = this.halves[i]!;
      if (h.sinking >= 0 || h.vapor >= 0) continue;
      const p = h.mesh.position;
      const dx = p.x - at.x;
      const dz = p.z - at.z;
      const d = Math.hypot(dx, dz);
      if (d > radius + 0.25 || p.y < at.y - 0.4 || p.y > at.y + 1.6) continue;
      const closing = d > 1e-3 ? (vx * dx + vz * dz) / d : speed;
      if (closing <= 0.3) continue;
      if (!h.body) {
        this.wake(h);
        n++;
      }
      const body = h.body;
      if (!body) continue;
      // One way only, as for a body: speed away from the walker up to a ceiling, never taken off.
      const want = Math.min(4.5, 0.8 + closing * 0.5);
      const v = body.linvel(_lv as never) as unknown as { x: number; y: number; z: number };
      const ux = d > 1e-3 ? dx / d : vx / speed;
      const uz = d > 1e-3 ? dz / d : vz / speed;
      const have = v.x * ux + v.z * uz;
      if (have >= want) continue;
      const j = (want - have) * body.mass();
      body.applyImpulse(_v.set(ux * j, j * 0.2, uz * j), true);
    }
    return n;
  }

  /**
   * A body at rest whose capsules filled the box `lo`..`hi` has gone from under whatever lay on it: each piece at rest
   * there that is not on the floor's own level is woken, and falls. Returns how many.
   */
  unsettle(lo: THREE.Vector3, hi: THREE.Vector3): number {
    let n = 0;
    for (let i = 0; i < this.halves.length && n < 3; i++) {
      const h = this.halves[i]!;
      if (h.body || h.sinking >= 0 || h.vapor >= 0) continue;
      const p = h.mesh.position;
      if (p.x < lo.x - 0.3 || p.x > hi.x + 0.3 || p.z < lo.z - 0.3 || p.z > hi.z + 0.3 || p.y < lo.y || p.y > hi.y + 0.8) continue;
      this.wake(h);
      n++;
    }
    return n;
  }

  pin(handle: unknown, point: THREE.Vector3, anchor: THREE.Vector3): void {
    if (!(handle instanceof Half) || handle.vapor >= 0 || handle.sinking >= 0) return;
    this.wake(handle);
    const body = handle.body;
    if (!body) return;
    const { R, world, anchorBody } = this.ctx.physics;
    const local = _v.copy(point).sub(handle.mesh.position).applyQuaternion(_inv.copy(handle.mesh.quaternion).conjugate()).clone();
    const pinAnchor = anchor.clone();
    handle.pins.push({ local, anchor: pinAnchor });
    const joint = world.createImpulseJoint(R.JointData.spherical(local, pinAnchor), body, anchorBody, true);
    joint.setContactsEnabled(false);
  }

  clear(): void {
    for (const h of this.halves) this.remove(h);
    this.halves = [];
    this.nextEnforce = 0;
    // Every peel went with its pieces (`freeze`); none is left with joints in the world.
    for (const p of [...this.peels]) this.dissolve(p);
    this.lastPeel = null;
    for (const j of this.jobs) j.dispose();
    this.jobs.length = 0;
    for (const j of this.peelJobs) j.dispose();
    this.peelJobs.length = 0;
  }
}

/** Every bone's world matrix, sixteen floats a bone. */
function poseOf(char: CharacterInstance): Float32Array {
  char.root.updateMatrixWorld(true);
  const out = new Float32Array(char.bones.length * 16);
  for (let i = 0; i < char.bones.length; i++) char.bones[i]!.matrixWorld.toArray(out, i * 16);
  return out;
}

const _m0 = new THREE.Matrix4();
const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();

/**
 * The furthest his skin can have moved since `pose`, metres: for every bone, the points its hit capsule reaches (both ends,
 * out by its radius every way) and its children's joints, where they were and where they are now. A turn of the head
 * moves the face though the head's joint stays put; that counts.
 */
export function poseMoved(char: CharacterInstance, pose: Float32Array): number {
  char.root.updateMatrixWorld(true);
  if (pose.length !== char.bones.length * 16) return Infinity;
  const defs = char.rig.bones;
  let worst = 0;
  const test = (i: number, x: number, y: number, z: number): void => {
    _p0.set(x, y, z).applyMatrix4(_m0);
    _p1.set(x, y, z).applyMatrix4(char.bones[i]!.matrixWorld);
    worst = Math.max(worst, _p0.distanceTo(_p1));
  };
  for (let i = 0; i < char.bones.length; i++) {
    _m0.fromArray(pose, i * 16);
    test(i, 0, 0, 0);
    const hit = defs[i]?.hit;
    if (hit) {
      const r = hit.radius;
      for (const e of [hit.from, hit.to]) {
        test(i, e[0] + r, e[1], e[2]); test(i, e[0] - r, e[1], e[2]);
        test(i, e[0], e[1] + r, e[2]); test(i, e[0], e[1] - r, e[2]);
        test(i, e[0], e[1], e[2] + r); test(i, e[0], e[1], e[2] - r);
      }
    }
    for (let k = 0; k < defs.length; k++) {
      if (defs[k]!.parent !== i) continue;
      const o = defs[k]!.offset;
      test(i, o[0], o[1], o[2]);
    }
  }
  return worst;
}

/** Whether two lists of planes are the same cut: same count, and each pair's normals and offsets agree. */
export function samePlanes(a: readonly CutPlane[], b: readonly CutPlane[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const na = a[i]!.normal, nb = b[i]!.normal;
    const la = na.length() || 1, lb = nb.length() || 1;
    if (na.dot(nb) / (la * lb) < KatanaSlice.planeCos) return false;
    // How far each plane's point lies off the other plane.
    if (Math.abs(_v.copy(b[i]!.point).sub(a[i]!.point).dot(na) / la) > KatanaSlice.planeOffset) return false;
  }
  return true;
}

/** The longest side of a piece's box, metres. */
export function acrossOf(side: CutSide): number {
  return Math.max(side.max.x - side.min.x, side.max.y - side.min.y, side.max.z - side.min.z);
}

function boxVolume(side: CutSide): number {
  return (side.max.x - side.min.x) * (side.max.y - side.min.y) * (side.max.z - side.min.z);
}

/** The middle of his trunk: the spine on a man, else his root. */
function trunkMiddle(char: CharacterInstance, out: THREE.Vector3): THREE.Vector3 {
  const humanoid = char.rig.bones[HumanoidBone.spine]?.name === 'spine';
  return out.setFromMatrixPosition(char.bones[humanoid ? HumanoidBone.spine : 0]!.matrixWorld);
}

/**
 * `out` becomes a push of `speed` m/s straight out from `middle` through `at`, level: a piece below his trunk is pushed
 * aside, not into the floor. Never faster than `KatanaSlice.maxSpeed`.
 */
export function pushOut(out: THREE.Vector3, at: THREE.Vector3, middle: THREE.Vector3, speed: number): THREE.Vector3 {
  out.set(at.x - middle.x, 0, at.z - middle.z);
  if (out.lengthSq() < 1e-6) out.set(Math.random() - 0.5, 0, Math.random() - 0.5);
  if (out.lengthSq() < 1e-8) out.set(1, 0, 0);
  return out.normalize().multiplyScalar(Math.min(speed, KatanaSlice.maxSpeed));
}

function slab(o: THREE.Vector3, d: THREE.Vector3, min: THREE.Vector3, max: THREE.Vector3): number {
  let lo = 0;
  let hi = Infinity;
  for (const axis of ['x', 'y', 'z'] as const) {
    const inv = 1 / d[axis];
    let a = (min[axis] - o[axis]) * inv;
    let b = (max[axis] - o[axis]) * inv;
    if (a > b) [a, b] = [b, a];
    if (a > lo) lo = a;
    if (b < hi) hi = b;
    if (lo > hi) return -1;
  }
  return lo;
}
