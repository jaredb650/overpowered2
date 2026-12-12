/**
 * The whip snap's gore (enemies/outpost/executions/scenes/whipSnap.ts, a bare-hand execution). Owned by `Gore` as
 * `gore.whip`. Single player only: nothing here is sent.
 *
 * - `take(char, side)`: one leg leaves him as a piece of his own skin and gear, posed as he is, not yet physical, with a bare
 *   pelvis and a length of spine on the top of it (whipSnapModel.ts). The scene holds it: `SnapLeg.pose` lays it where the hand
 *   has it, `settle` swings the spine under it.
 * - `burst(line, dir)`: the flesh coming off the rest of him along `line`, one way: meat, bone, blood, and what it paints
 *   beyond him. The rest of the burst is the ordinary gib's, thrown the same way (gibCone.ts, `execute_whipSnap`).
 * - `throwLeg(leg, velocity, spin)`: the held piece becomes a loose limb like any other, thrown, its spine still swinging.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type CharacterInstance, type Ctx, type RayHit, type SeveredLimb } from '../core/contracts';
import { HumanoidBone as B, type RigDef } from '../characters/rig';
import { rand, randomUnit } from '../core/math';
import { groups } from '../physics/Physics';
import type { BloodField } from './blood';
import type { ChunkField, ChunkKind } from './chunks';
import { LimbFilter } from './rag';
import { stumpMaterial, type StumpPatch } from './stumps';
import { PELVIS_HIP, pelvisSoup, SACRUM_TOP, VERTEBRA_LENGTH, VERTEBRAE, vertebraSoup } from './whipSnapModel';

/** The vertebrae are drawn this much wider than life: at arm's length and past it, life size reads as a bit of cord. */
const SPINE_GIRTH = 1.22;
/** The pelvis a shade over life, for the same reason. */
const PELVIS_SIZE = 1.18;
/**
 * Metres (at 1.85 m) the pelvis stands off the top of the thigh: the leg's own skin runs up past the hip joint, and seated
 * on the joint the near half of the pelvis was inside the meat. The ball and neck of the thigh bone cross the gap.
 */
const STAND_OFF = 0.125;

export const WhipSnapTuning = {
  /** Held or thrown pieces kept at once; past it the oldest is let go. */
  legs: 3,
  /** Seconds a thrown piece's spine goes on swinging before it is left as it lies. */
  swing: 3,
  /** The spine's own stiffness: how much of the way a vertebra is turned back toward the one before it, each step. */
  stiff: 0.07,
  /** And the first one toward the sacrum's own line. */
  rooted: 0.2,
  /** Speed the joints keep over 1/60 s: wet tissue, it settles within a swing or two instead of flailing. */
  damping: 0.84,
  /** Heavier than the world's, so the length of spine hangs straight enough to be read. */
  gravity: 24,
  /** Share of the sacrum's own movement the whole length is carried with, so a jerk of the hand does not fling it about. */
  carried: 0.8,
  /** The ball the pelvis rests on once thrown (metres at 1.85 m) and its mass. */
  pelvisRadius: 0.095,
  pelvisMass: 2.5,
  /** The leg is this wet with blood as it leaves him. */
  bloody: 0.75,
} as const;

/** What `WhipSnapGore` needs of `Gore`, whose own it is. */
export interface SnapHost {
  /** The leg leaves him, posed as he is: his own skin hides it, a torn end closes its top. Not physical yet. */
  takeSnap(char: CharacterInstance, bone: number): SeveredLimb;
  /** The held piece becomes an ordinary loose limb. Its rigid bodies, each with the bone it is. */
  throwSnap(rig: RigDef, archetype: string, piece: SeveredLimb, bone: number): readonly { bone: number; body: RAPIER.RigidBody }[];
  /** His head bursts along `dir`, now. */
  burstHeadOf(char: CharacterInstance, dir: THREE.Vector3): void;
  /** The game's light on a material, as gore's stumps take it. */
  snapPatch(): StumpPatch | undefined;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qi = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _inv = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
const _ray: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

let pelvisGeometry: [THREE.BufferGeometry, THREE.BufferGeometry] | null = null;
let vertebraGeometry: THREE.BufferGeometry[] | null = null;

/** The model's geometry, built once: the pelvis with either leg on, and the vertebrae. */
export function snapGeometry(): { pelvis: readonly [THREE.BufferGeometry, THREE.BufferGeometry]; vertebrae: readonly THREE.BufferGeometry[] } {
  pelvisGeometry ??= [pelvisSoup(1).geometry(), pelvisSoup(-1).geometry()];
  vertebraGeometry ??= Array.from({ length: VERTEBRAE }, (_u, i) => vertebraSoup(i === VERTEBRAE - 1, i * 3 + 1).geometry());
  return { pelvis: pelvisGeometry, vertebrae: vertebraGeometry };
}

/** One leg torn off with the pelvis and the spine on it. */
export class SnapLeg {
  /** The pelvis, hung on the thigh bone; the vertebrae are its children. */
  readonly pelvis = new THREE.Group();
  readonly vertebrae: THREE.Mesh[] = [];
  /** The spine's joints, world: [0] on the sacrum, [VERTEBRAE] the broken end. */
  readonly joints: THREE.Vector3[] = [];
  private readonly prev: THREE.Vector3[] = [];
  private readonly epoch: number;
  private seeded = false;
  thrown = false;
  released = false;
  /** Seconds since it was thrown. */
  age = 0;
  floor = -Infinity;
  /** A push on the spine besides its weight, m/s² (world), while it is held: the holder's swing, kept up so it shows. */
  readonly lean = new THREE.Vector3();
  /** Size against a 1.85 m man. */
  readonly scale: number;

  constructor(
    readonly piece: SeveredLimb,
    /** The thigh bone it left at, and which leg that is (+1 his left, -1 his right). */
    readonly bone: number,
    readonly side: 1 | -1,
    readonly rig: RigDef,
    readonly archetype: string,
    material: THREE.Material,
  ) {
    this.epoch = (piece as SeveredLimb & { epoch?: number }).epoch ?? 0;
    this.scale = rig.height / 1.85;
    const geo = snapGeometry();
    const hips = new THREE.Mesh(geo.pelvis[side > 0 ? 0 : 1], material);
    hips.name = 'snap:pelvis';
    hips.castShadow = true;
    hips.receiveShadow = true;
    hips.frustumCulled = false;
    this.pelvis.name = 'snap:hips';
    this.pelvis.add(hips);
    for (let i = 0; i < VERTEBRAE; i++) {
      const m = new THREE.Mesh(geo.vertebrae[i]!, material);
      m.name = `snap:vertebra:${i}`;
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      // Placed by its whole matrix from the world (`lay`), so the pelvis's own stretch never skews it.
      m.matrixAutoUpdate = false;
      this.vertebrae.push(m);
      this.pelvis.add(m);
    }
    for (let i = 0; i <= VERTEBRAE; i++) {
      this.joints.push(new THREE.Vector3());
      this.prev.push(new THREE.Vector3());
    }
    // The rig's own hip width over the model's: a broad man has a broad pelvis.
    const off = rig.bones[bone]!.offset;
    const wide = THREE.MathUtils.clamp(Math.abs(off[0]) / (PELVIS_HIP.x * this.scale), 0.85, 1.35);
    this.pelvis.scale.set(this.scale * wide, this.scale, this.scale).multiplyScalar(PELVIS_SIZE);
  }

  /** Still its own: not given back to the pool, by this or by anything else. */
  get live(): boolean {
    return !this.released && ((this.piece as SeveredLimb & { epoch?: number }).epoch ?? 0) === this.epoch;
  }

  /** The thigh bone's origin, world (the hip joint). */
  hipJoint(out: THREE.Vector3): THREE.Vector3 {
    const bone = this.piece.bones[this.bone]!;
    bone.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(bone.matrixWorld);
  }

  /** The middle of the pelvis, world. */
  pelvisCentre(out: THREE.Vector3): THREE.Vector3 {
    this.pelvis.updateWorldMatrix(true, false);
    return out.set(0, -0.02, -0.01).applyMatrix4(this.pelvis.matrixWorld);
  }

  /**
   * Laid where the hand has it, all world: the hip joint's place, the turns of the thigh, the shin and the foot, and the
   * turn of the pelvis on the joint. The bones' own offsets keep their lengths.
   */
  pose(hip: THREE.Vector3, thigh: THREE.Quaternion, shin: THREE.Quaternion, foot: THREE.Quaternion, pelvis: THREE.Quaternion): void {
    if (!this.live || this.thrown) return;
    const bones = this.piece.bones;
    const t = bones[this.bone]!, s = bones[this.bone + 1]!, f = bones[this.bone + 2]!;
    // The piece's root is at the world's origin (`SeveredPart.pose`), so its first bone's local frame is the world's.
    t.position.copy(hip);
    t.quaternion.copy(thigh);
    s.quaternion.copy(_qi.copy(thigh).invert()).multiply(shin);
    f.quaternion.copy(_qi.copy(shin).invert()).multiply(foot);
    this.seat(thigh, pelvis);
    this.piece.root.updateMatrixWorld(true);
  }

  /**
   * The pelvis on its joint: its socket over the thigh bone's origin, `STAND_OFF` out along the thigh, turned `pelvis` in the
   * world.
   */
  seat(thigh: THREE.Quaternion, pelvis: THREE.Quaternion): void {
    const off = this.rig.bones[this.bone]!.offset;
    _qi.copy(thigh).invert();
    this.pelvis.quaternion.copy(_qi).multiply(pelvis);
    this.pelvis.position.set(off[0] * PELVIS_SIZE, off[1] * PELVIS_SIZE, off[2] * PELVIS_SIZE).applyQuaternion(pelvis).negate().applyQuaternion(_qi);
    this.pelvis.position.y += STAND_OFF * this.scale;
  }

  /** The spine swings: one step of `dt` seconds on its sacrum, and the vertebrae laid along it. */
  settle(dt: number): void {
    if (!this.live) return;
    this.pelvis.updateWorldMatrix(true, false);
    const world = this.pelvis.matrixWorld;
    const anchor = _a.set(SACRUM_TOP.x, SACRUM_TOP.y, SACRUM_TOP.z).applyMatrix4(world);
    world.decompose(_v, _q, _s);
    const root = _b.set(0, 1, -0.12).normalize().applyQuaternion(_q);
    const L = VERTEBRA_LENGTH * this.scale;
    const j = this.joints, prev = this.prev;
    if (!this.seeded) {
      this.seeded = true;
      for (let i = 0; i <= VERTEBRAE; i++) {
        j[i]!.copy(anchor).addScaledVector(root, L * i);
        prev[i]!.copy(j[i]!);
      }
    }
    const step = Math.min(dt, 1 / 30);
    if (step > 0) {
      _d.subVectors(anchor, j[0]!).multiplyScalar(WhipSnapTuning.carried);
      for (let i = 1; i <= VERTEBRAE; i++) {
        j[i]!.add(_d);
        prev[i]!.add(_d);
      }
      const keep = WhipSnapTuning.damping ** (step * 60);
      for (let i = 1; i <= VERTEBRAE; i++) {
        const p = j[i]!;
        _c.subVectors(p, prev[i]!).multiplyScalar(keep);
        prev[i]!.copy(p);
        p.add(_c);
        p.y -= WhipSnapTuning.gravity * step * step;
        if (!this.thrown) p.addScaledVector(this.lean, step * step);
      }
    }
    prev[0]!.copy(j[0]!);
    j[0]!.copy(anchor);
    _d.copy(root);
    for (let i = 1; i <= VERTEBRAE; i++) {
      const p = j[i]!, from = j[i - 1]!;
      // Back toward the line of the one before, then held its own length from it.
      _c.copy(from).addScaledVector(_d, L);
      p.lerp(_c, i === 1 ? WhipSnapTuning.rooted : WhipSnapTuning.stiff);
      if (p.y < this.floor + 0.025) p.y = this.floor + 0.025;
      _c.subVectors(p, from);
      const len = _c.length();
      if (len > 1e-6) _c.multiplyScalar(1 / len);
      else _c.copy(_d);
      p.copy(from).addScaledVector(_c, L);
      _d.copy(_c);
    }
    this.lay();
  }

  /** The vertebrae along the joints. */
  private lay(): void {
    this.pelvis.updateWorldMatrix(true, false);
    _inv.copy(this.pelvis.matrixWorld).invert();
    this.pelvis.matrixWorld.decompose(_v, _q, _s);
    const front = _b.set(0, 0, 1).applyQuaternion(_q);
    for (let i = 0; i < VERTEBRAE; i++) {
      _y.subVectors(this.joints[i + 1]!, this.joints[i]!).normalize();
      _z.copy(front).addScaledVector(_y, -front.dot(_y));
      if (_z.lengthSq() < 1e-6) _z.set(1, 0, 0).addScaledVector(_y, -_y.x);
      _z.normalize();
      _x.crossVectors(_y, _z);
      _m.makeBasis(_x, _y, _z);
      // The lower vertebrae are the big ones.
      const k = this.scale * (SPINE_GIRTH - i * 0.028);
      _m.scale(_s.set(k, this.scale, k));
      _m.setPosition(this.joints[i]!);
      const mesh = this.vertebrae[i]!;
      mesh.matrix.multiplyMatrices(_inv, _m);
      mesh.matrixWorldNeedsUpdate = true;
    }
  }

  /** Everything given back at once (a reset). A thrown piece is gore's own by then and is left to it. */
  release(): void {
    if (this.released) return;
    if (!this.thrown && this.live) this.piece.release();
    this.released = true;
  }
}

/** The thigh bone of a side's leg on the humanoid rig. */
const THIGH = { legL: B.thighL, legR: B.thighR } as const;
const BONE_BITS: readonly ChunkKind[] = ['boneSliver', 'boneShaft', 'bonePlate', 'boneSliver', 'boneKnuckle'];

export class WhipSnapGore {
  private legs: SnapLeg[] = [];
  private material: THREE.Material | null = null;

  constructor(
    private readonly ctx: Ctx,
    private readonly host: SnapHost,
    private readonly blood: BloodField,
    private readonly chunks: ChunkField,
  ) {}

  private skin(): THREE.Material {
    this.material ??= stumpMaterial({ neck: 0xffffff, head: 0xffffff }, this.host.snapPatch());
    return this.material;
  }

  /** Builds the model now, so the crack does not wait for it. */
  warm(): void {
    snapGeometry();
  }

  /** How many are held or still swinging (checks). */
  get count(): number {
    return this.legs.length;
  }

  /** One of his legs off with the pelvis and spine on it, held; null for a man without that whole leg. */
  take(char: CharacterInstance, region: 'legL' | 'legR'): SnapLeg | null {
    const bone = THIGH[region];
    const def = char.rig.bones[bone];
    const shin = region === 'legL' ? 'shinL' : 'shinR';
    const foot = region === 'legL' ? 'footL' : 'footR';
    if (!def || def.region !== region || char.severed.has(region) || char.severed.has(shin) || char.severed.has(foot)) return null;
    while (this.legs.length >= WhipSnapTuning.legs) this.legs.shift()!.release();
    char.setBloodiness?.(Math.max(WhipSnapTuning.bloody, (char as CharacterInstance & { bloodiness?: number }).bloodiness ?? 0));
    const piece = this.host.takeSnap(char, bone);
    const leg = new SnapLeg(piece, bone, region === 'legL' ? 1 : -1, char.rig, char.archetype, this.skin());
    // Hung on the limb's first bone in the way a torn end is: it goes back with the piece, and is baked with it.
    const mount = piece as SeveredLimb & { mountEnd?(bone: number, prop: THREE.Object3D): void };
    const thigh = piece.bones[bone]!;
    thigh.updateWorldMatrix(true, false);
    if (mount.mountEnd) mount.mountEnd(bone, leg.pelvis);
    else thigh.add(leg.pelvis);
    // As it was on him: the pelvis square to the thigh.
    leg.seat(thigh.getWorldQuaternion(new THREE.Quaternion()), thigh.getWorldQuaternion(new THREE.Quaternion()));
    leg.floor = this.floorUnder(leg.hipJoint(_a));
    this.legs.push(leg);
    return leg;
  }

  private floorUnder(at: THREE.Vector3): number {
    _c.set(at.x, at.y + 0.2, at.z);
    return this.ctx.physics?.raycastInto?.(_c, _down, 6, CG.World, _ray) ? _ray.point.y : -Infinity;
  }

  /** Drips off the bone and the broken end while it is held. */
  bleed(leg: SnapLeg, seconds: number): void {
    if (!leg.live) return;
    const root = leg.piece.root;
    leg.pelvisCentre(_a);
    this.blood.bleed(leg.pelvis, _a, seconds, 0.09, root);
    const end = leg.vertebrae[VERTEBRAE - 1]!;
    this.blood.bleed(end, leg.joints[VERTEBRAE]!, seconds, 0.12, root);
    this.blood.bleed(leg.pelvis, _a.set(0.06 * leg.side, 0.03, -0.03).applyMatrix4(leg.pelvis.matrixWorld), seconds, 0.16, root);
  }

  /** The held piece is let go with this velocity (m/s) and spin (rad/s): a loose limb from here. */
  throwLeg(leg: SnapLeg, velocity: THREE.Vector3, spin: THREE.Vector3): boolean {
    if (!leg.live || leg.thrown) return false;
    leg.thrown = true;
    leg.age = 0;
    leg.piece.root.updateMatrixWorld(true);
    leg.pelvisCentre(_d);
    const parts = this.host.throwSnap(leg.rig, leg.archetype, leg.piece, leg.bone);
    let top: RAPIER.RigidBody | null = null;
    for (const part of parts) {
      part.body.setLinvel(velocity, true);
      part.body.setAngvel(spin, true);
      if (part.bone === leg.bone) top = part.body;
    }
    if (top) {
      // The pelvis is bone and rests on it: without a shape of its own it would sink into the floor.
      const { R, world } = this.ctx.physics;
      const t = top.translation(), r = top.rotation();
      _qi.set(r.x, r.y, r.z, r.w).invert();
      _a.set(_d.x - t.x, _d.y - t.y, _d.z - t.z).applyQuaternion(_qi);
      const filter = groups(LimbFilter.membership, LimbFilter.collidesWith);
      world.createCollider(
        R.ColliderDesc.ball(WhipSnapTuning.pelvisRadius * leg.scale).setTranslation(_a.x, _a.y, _a.z).setMass(WhipSnapTuning.pelvisMass)
          .setFriction(0.8).setRestitution(0.2).setCollisionGroups(filter),
        top,
      );
    }
    return true;
  }

  /**
   * The flesh leaving the rest of him one way (`dir`, flat and unit): from each point of `line` (hips to head), strips of
   * meat and splinters of bone flat and fast with the blow, the spray, and what lands past him.
   */
  burst(line: readonly THREE.Vector3[], dir: THREE.Vector3): void {
    if (line.length === 0) return;
    const { fx } = this.ctx;
    const flat = _x.set(dir.x, 0, dir.z);
    if (flat.lengthSq() < 1e-6) return;
    flat.normalize();
    const side = _z.set(-flat.z, 0, flat.x);
    for (let i = 0; i < line.length; i++) {
      const p = line[i]!;
      this.chunks.floor = this.floorUnder(p);
      for (let k = 0; k < 5; k++) {
        const speed = rand(6, 14);
        _v.copy(flat).multiplyScalar(speed).addScaledVector(side, rand(-1.8, 1.8));
        _v.y = rand(-0.4, 1.6);
        this.chunks.spawn('meat', p.x + rand(-0.06, 0.06), p.y + rand(-0.07, 0.07), p.z + rand(-0.06, 0.06), _v.x, _v.y, _v.z, rand(0.022, 0.055));
      }
      for (let k = 0; k < 2; k++) {
        _v.copy(flat).multiplyScalar(rand(7, 12)).addScaledVector(side, rand(-2.4, 2.4));
        _v.y = rand(0, 2.2);
        _q.setFromUnitVectors(_y.set(0, 1, 0), randomUnit(_c));
        this.chunks.spawn(BONE_BITS[(i * 2 + k) % BONE_BITS.length]!, p.x, p.y, p.z, _v.x, _v.y, _v.z, rand(0.035, 0.06), _q, 20);
      }
      // Thrown strands, no cloud: the gib's own burst is cloud enough, and the pieces must be seen leaving.
      _d.copy(flat);
      _d.y = 0.06;
      _d.normalize();
      this.blood.spray(p, _d, 7, rand(9, 13), 0.16, 0.08);
    }
    this.chunks.floor = -Infinity;
    const mid = line[Math.floor(line.length / 2)]!;
    const end = line[line.length - 1]!;
    _d.set(flat.x, 0.05, flat.z).normalize();
    fx.bloodSpray?.(mid, _d, 0.7);
    this.blood.fan(mid, flat, 2.6);
    this.blood.fan(end, flat, 1.9, 0.05);
    this.blood.splatterAlong(mid, flat, 14, 10, 0.75);
    this.blood.sheetBehind(mid, flat, 2.2, 6);
  }

  /** His head bursts with the crack, the same way. */
  burstHead(char: CharacterInstance, dir: THREE.Vector3): void {
    if (!char.severed.has('head')) this.host.burstHeadOf(char, dir);
  }

  /** Thrown pieces' spines go on swinging for a moment; held ones are stepped by their scene. */
  update(dt: number): void {
    for (let i = this.legs.length - 1; i >= 0; i--) {
      const leg = this.legs[i]!;
      if (!leg.live) {
        leg.release();
        this.legs.splice(i, 1);
        continue;
      }
      if (!leg.thrown) continue;
      leg.age += dt;
      leg.floor = this.floorUnder(leg.hipJoint(_a));
      leg.settle(dt);
      if (leg.age >= WhipSnapTuning.swing) this.legs.splice(i, 1);
    }
  }

  clear(): void {
    for (const leg of this.legs) leg.release();
    this.legs.length = 0;
  }
}
