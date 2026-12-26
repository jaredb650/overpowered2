/**
 * The window cleaners' cradles: a platform on two cables, each cable on its own arm (docs/notes/world.md, "The cradles").
 *
 * One nobody has touched is triangles in the map's merged meshes and a few static colliders: nothing here draws or ticks it. When a
 * cable or an arm goes, those triangles are switched off and the same platform hangs in meshes of its own as one rigid body, on a rope
 * joint for each cable that still holds. It swings, hits what is in the way, comes to rest and is frozen where it lies; the last cable
 * can go after that too.
 *
 *  - A cable gives way to anything: rounds and blades add up, a blast counts by how near it is.
 *  - An arm is bolted steel: only big bore, a breaching blow and what breaks the building's frame take it down. It also goes with the
 *    roof, the parapet or the tower it stands on (`carried`).
 *  - What it falls on is hit as by any wreckage (`clatter`): glass, props, cars, people. Never the building's frame.
 *
 * Co-op (`net`): the host decides. A guest tells the host what it hit and draws the rows it is sent (`state`).
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type Ctx } from '../core/contracts';
import { type EnemyInstance, spares } from '../core/gameplay';
import { clamp, rand } from '../core/math';
import { groups, OWN_BLAST } from '../physics/Physics';
import type { PropLink } from './breakables';
import type { Carried } from './carriers';
import { type MeshRun, startOf, switchOff } from './carSkin';
import { classifyDamageSource, type DamageClass } from './destructionMaterials';
import { BLAST_REACH, blastPower } from './framedBuilding';
import { isEmissive, type Mat } from './kit/geo';
import type { NavGraph } from './nav';

export const CradleTuning = {
  /** A cable: three rounds of a submachine gun. An arm: raw damage of the guns that can hurt it at all. */
  cable: 60, arm: 220,
  /** Least time between two things it breaks by hitting them, and how hard a knock has to be, m/s. */
  every: 0.12, knock: 1.7,
  /** It is frozen once this still for this long, or this old and nearly still. */
  still: 0.5, most: 14,
};

export interface CradleArm {
  /** Where the cable leaves the arm, and where it meets the platform. */
  head: THREE.Vector3;
  lug: THREE.Vector3;
  /** What it stands on or is bolted to: it goes when any of them does. */
  holds: THREE.Vector3[];
  /** Its boxes: middle, half size, tilt about x. `solid` ones stop a body, the others only a round. */
  boxes: { c: THREE.Vector3; h: THREE.Vector3; tilt?: number; solid?: boolean }[];
  runs: MeshRun[];
  cable: MeshRun[];
}

export interface CradleSpec {
  /** Middle of the top of its floor, and half its floor. */
  at: THREE.Vector3;
  half: THREE.Vector3;
  arms: [CradleArm, CradleArm];
  runs: MeshRun[];
  /** The rail along its street side, which buckles outwards when it comes down flat. */
  rail: MeshRun[];
}

/** A box on the nav graph, and by how much it lifts the ground there: 0 for no way through. */
interface Cover { at: [x: number, z: number, y: number, ux: number, uz: number, halfLength: number, halfDepth: number]; step: number }
interface Strand { p: THREE.Vector3[]; was: THREE.Vector3[]; seg: number; floor: number; look: number }
interface Piece { group: THREE.Group; mid: THREE.Vector3; body: RAPIER.RigidBody | null; age: number; still: number; p: THREE.Vector3; q: THREE.Quaternion }

interface End {
  spec: CradleArm;
  /** Damage each has left. */
  cable: number; arm: number;
  /** Share of the cable, up from the platform, that still hangs from it; 1 while it is whole or came away at the top. */
  cut: number;
  joint: RAPIER.ImpulseJoint | null;
  wire: RAPIER.Collider | null;
  solids: RAPIER.Collider[];
  nav: [number, number, number, number, number, number, number] | null;
  piece: Piece | null;
  /** The loose lengths: up from the platform, down from the arm. */
  low: Strand | null; high: Strand | null;
}

export interface Cradle {
  readonly id: number;
  readonly spec: CradleSpec;
  readonly p: THREE.Vector3; readonly q: THREE.Quaternion;
  /** Where it was a frame ago, for whoever rides on it. */
  readonly wasP: THREE.Vector3; readonly wasQ: THREE.Quaternion;
  readonly ends: [End, End];
  body: RAPIER.RigidBody | null;
  floor: RAPIER.Collider | null;
  nav: Cover[];
  group: THREE.Group | null;
  rail: THREE.Group | null;
  /** How far the rail has gone over, 0 to 1. */
  fold: number;
  /** The frames across its ends: solid once it lies flat for good. */
  readonly frames: RAPIER.Collider[];
  back: (() => void)[];
  age: number; still: number; dt: number;
  readonly speed: [THREE.Vector3, THREE.Vector3];
  hitAt: number; hurtAt: number; told: boolean;
  source: string; owner: string | null;
  /** Guest: where the host has it, and whether it still moves there. */
  goal: { p: THREE.Vector3; q: THREE.Quaternion; moving: boolean } | null;
}

export interface CradleHooks {
  /** It hits something here. */
  clatter(at: THREE.Vector3): void;
  /** This much steel lies on that: true if it was something that breaks. */
  crush(what: RAPIER.Collider): boolean;
  shadows(every: number): void;
  coverGone?(at: THREE.Vector3): void;
}

const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0), X = new THREE.Vector3(1, 0, 0), ONE = new THREE.Vector3(1, 1, 1);
const NONE = new THREE.Matrix4().makeScale(0, 0, 0);
const WHOLE = groups(CG.World, 0xffff), SLIGHT = groups(CG.World, CG.Sturdy);
/** What a hit has to be to do anything to an arm. */
const BIG: ReadonlySet<DamageClass> = new Set<DamageClass>(['heavy_mg', 'autocannon', 'armor_ordnance', 'siege_ordnance', 'melee_breach']);
/** Points along a loose length, and half the width a round has to hit on a cable that is 3 cm thick. */
const POINTS = 9, WIDE = 0.045, THICK = 0.016;
const ROW = 12;
/** The rail's hinge over the floor, how far over it goes, and the highest floor a man steps onto. */
const HINGE = 0.17, OVER = 1.74, STEP = 0.35;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _box = new THREE.Box3();

const holding = (e: End): boolean => e.cable > 0 && e.arm > 0;

export class Cradles {
  readonly all: Cradle[] = [];
  readonly root = new THREE.Group();
  readonly stats = { cables: 0, arms: 0, knocks: 0 };
  net: PropLink | null = null;
  private readonly byCollider = new Map<number, { cradle: Cradle; end: End | null; wire: boolean }>();
  /** Those that no longer hang as built. */
  private readonly live: Cradle[] = [];
  private readonly wires: THREE.InstancedMesh | null = null;
  private readonly near: EnemyInstance[] = [];
  private nav: NavGraph | null = null;
  private time = 0;
  private nextTell = 0;

  constructor(private readonly ctx: Ctx, specs: readonly CradleSpec[], private readonly material: (m: Mat) => THREE.Material, private readonly hooks: CradleHooks) {
    this.root.name = 'cradles';
    if (!specs.length) return;
    const line = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
    const wires = this.wires = new THREE.InstancedMesh(line, new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.6, metalness: 0.7 }), specs.length * 4 * (POINTS - 1));
    wires.visible = wires.frustumCulled = false;
    wires.castShadow = true;
    wires.userData.dynamicShadow = true;
    this.root.add(wires);
    for (const spec of specs) this.all.push(this.fresh(spec, this.all.length));
  }

  private fresh(spec: CradleSpec, id: number): Cradle {
    const end = (arm: CradleArm): End => ({ spec: arm, cable: CradleTuning.cable, arm: CradleTuning.arm, cut: 1, joint: null, wire: null, solids: [], nav: null, piece: null, low: null, high: null });
    return {
      id, spec, p: spec.at.clone(), q: new THREE.Quaternion(), wasP: spec.at.clone(), wasQ: new THREE.Quaternion(), ends: [end(spec.arms[0]), end(spec.arms[1])], body: null, floor: null, nav: [],
      group: null, rail: null, fold: 0, frames: [], back: [], age: 0, still: 0, dt: 0, speed: [new THREE.Vector3(), new THREE.Vector3()], hitAt: 0, hurtAt: -1, told: true, source: '', owner: null, goal: null,
    };
  }

  /** After the nav sample, as the cars are. */
  attach(nav: NavGraph): void {
    this.nav = nav;
    for (const c of this.all) { this.lay(c); for (const e of c.ends) this.rig(c, e); }
  }

  owns(collider: RAPIER.Collider | null): boolean { return !!collider && this.byCollider.has(collider.handle); }

  /** What each arm stands on, for world/carriers.ts. */
  *carried(): Iterable<Carried> {
    for (const c of this.all) for (const e of c.ends) for (const point of e.spec.holds) yield { point, fall: () => this.breakArm(c, e, 'structural_collapse') };
  }

  // ---- what stands in the world -----------------------------------------------------------------------------------

  private own(c: Cradle, end: End | null, wire: boolean, at: THREE.Vector3, half: THREE.Vector3, q: THREE.Quaternion, solid: boolean): RAPIER.Collider {
    const k = this.ctx.physics.addStaticBox(at, half, q, 'metal');
    if (!solid) k.setCollisionGroups(SLIGHT);
    this.byCollider.set(k.handle, { cradle: c, end, wire });
    return k;
  }

  private free(k: RAPIER.Collider | null): null {
    if (k) { this.byCollider.delete(k.handle); this.ctx.physics.world.removeCollider(k, false); }
    return null;
  }

  /** An arm and its cable as built. */
  private rig(c: Cradle, e: End): void {
    for (const b of e.spec.boxes) e.solids.push(this.own(c, e, false, b.c, b.h, _q.setFromAxisAngle(X, b.tilt ?? 0), !!b.solid));
    const base = e.spec.boxes[0]!;
    if (base.solid) this.nav?.setBlocked(...(e.nav = [base.c.x, base.c.z, base.c.y - base.h.y, 1, 0, base.h.x + 0.35, base.h.z + 0.35]), true);
    this.string(c, e);
  }

  /** The collider of a cable that holds, from the arm to wherever the platform is now. */
  private string(c: Cradle, e: End): void {
    const lug = this.lug(c, e, _a), d = _b.copy(e.spec.head).sub(lug), long = d.length();
    _q.setFromUnitVectors(UP, d.divideScalar(long));
    _c.copy(lug).add(e.spec.head).multiplyScalar(0.5);
    if (!e.wire) { e.wire = this.own(c, e, true, _c, _d.set(WIDE, long / 2, WIDE), _q, false); return; }
    e.wire.setTranslation(_c);
    e.wire.setRotation(_q);
    e.wire.setHalfExtents(_d.set(WIDE, long / 2, WIDE));
  }

  /** The floor as a thing to stand on, where the platform is now. */
  private lay(c: Cradle): void {
    this.lift(c);
    const { half } = c.spec;
    c.floor = this.own(c, null, false, _a.set(0, -half.y, 0).applyQuaternion(c.q).add(c.p), half, c.q, true);
    if (this.live.includes(c)) this.block(c);
  }

  /** The floor as it lay, off the world and the nav graph. */
  private lift(c: Cradle): void {
    c.floor = this.free(c.floor);
    for (const k of c.frames) this.free(k);
    c.frames.length = 0;
    for (const { at, step } of c.nav) if (step) this.nav?.raise(...at, -step); else this.nav?.setBlocked(...at, false);
    c.nav.length = 0;
  }

  private cover(c: Cradle, step: number, ...at: Cover['at']): void {
    c.nav.push({ at, step });
    if (step) this.nav!.raise(...at, step); else this.nav!.setBlocked(...at, true);
  }

  /** Flat on the ground it is a step up and down again. Any other way nobody walks through the end of it that is down. */
  private block(c: Cradle): void {
    if (!this.nav) return;
    const { half } = c.spec, along = _c.copy(X).applyQuaternion(c.q), low = along.y > 0 ? -1 : 1, foot = this.point(c, low * half.x, -2 * half.y, 0, _a);
    const under = this.ctx.physics.raycast(_b.copy(foot).setY(foot.y + 0.3), DOWN, 2.5, CG.World, k => !this.owns(k));
    if (!under) return;
    const ground = under.point.y, flat = Math.hypot(along.x, along.z) || 1, ux = along.x / flat, uz = along.z / flat;
    if (c.ends.every(e => !holding(e)) && _b.copy(UP).applyQuaternion(c.q).y > 0.99 && c.p.y + Math.abs(along.y) * half.x - ground < STEP) {
      this.cover(c, c.p.y - ground, c.p.x, c.p.z, ground, ux, uz, half.x, half.z);
      for (const s of [-1, 1]) {
        const at = this.point(c, s * (half.x - 0.03), 0.6, 0, new THREE.Vector3());
        c.frames.push(this.own(c, null, false, at, _d.set(0.03, 0.6, half.z), c.q, true));
        this.cover(c, 0, at.x, at.z, ground, ux, uz, 0.38, half.z + 0.35);
      }
      return;
    }
    // As far along as a man's head would meet it.
    const rise = Math.abs(along.y), far = Math.min(2 * half.x, rise > 0.05 ? Math.max(0, 1.9 - (foot.y - ground)) / rise : 2 * half.x);
    if (far <= 0) return;
    const mid = this.point(c, low * (half.x - far / 2), 0, 0, _d);
    this.cover(c, 0, mid.x, mid.z, ground, ux, uz, (far / 2) * flat + 0.35, half.z + 0.35);
  }

  private point(c: Cradle, x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 { return out.set(x, y, z).applyQuaternion(c.q).add(c.p); }
  private lug(c: Cradle, e: End, out: THREE.Vector3): THREE.Vector3 { return out.copy(e.spec.lug).sub(c.spec.at).applyQuaternion(c.q).add(c.p); }
  private local(c: Cradle, at: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 { return out.copy(at).sub(c.p).applyQuaternion(_q.copy(c.q).invert()); }

  // ---- being hit ----------------------------------------------------------------------------------------------------

  /** A round or a blade on one of these colliders. True if it was a cradle's. */
  hit(collider: RAPIER.Collider | null, amount: number, source: string, at?: THREE.Vector3): boolean {
    const hit = collider ? this.byCollider.get(collider.handle) : undefined;
    if (!hit) return false;
    if (!hit.end) return true;
    const part = hit.cradle.ends.indexOf(hit.end) + (hit.wire ? 0 : 2);
    if (this.net?.guest) this.net.hit('g', hit.cradle.id * 4 + part, amount, source, at);
    else this.strike(hit.cradle, part, amount, source, at);
    return true;
  }

  /** Host: a guest's hit on part `id` (0 and 1 the cables, 2 and 3 the arms, of each cradle in turn). */
  hitById(id: number, amount: number, source: string, at?: THREE.Vector3): void {
    const c = this.all[id >> 2];
    if (c) this.strike(c, id & 3, amount, source, at);
  }

  private strike(c: Cradle, part: number, amount: number, source: string, at: THREE.Vector3 | undefined): void {
    const e = c.ends[part & 1]!, kind = classifyDamageSource(source);
    if (!(amount > 0) || kind === 'fire') return;
    if (part < 2) {
      if (!holding(e)) return;
      if (amount >= e.cable) this.cutCable(c, e, source, at); else e.cable -= amount;
      return;
    }
    if (e.arm <= 0 || !BIG.has(kind)) return;
    if (amount >= e.arm) this.breakArm(c, e, source); else e.arm -= amount;
  }

  blast(center: THREE.Vector3, radius: number, amount: number, source: string): void {
    if (this.net?.guest) return;
    const big = blastPower(source, radius) > 0;
    for (const c of this.all) {
      for (const e of c.ends) {
        if (e.arm > 0 && big && e.spec.boxes.some(b => _a.copy(center).sub(b.c).applyQuaternion(_q.setFromAxisAngle(X, -(b.tilt ?? 0))).distanceTo(_b.copy(_a).clamp(_c.copy(b.h).negate(), b.h)) < radius * BLAST_REACH)) this.breakArm(c, e, source);
        if (!holding(e)) continue;
        const lug = this.lug(c, e, _a), d = _b.copy(e.spec.head).sub(lug), near = _c.copy(lug).addScaledVector(d, clamp(_d.copy(center).sub(lug).dot(d) / d.lengthSq())), far = near.distanceTo(center);
        if (far >= radius) continue;
        const dealt = amount * (1 - far / radius) ** 2;
        if (dealt >= e.cable) this.cutCable(c, e, source, near.clone()); else e.cable -= dealt;
      }
      if (!this.live.includes(c)) continue;
      // Hanging or down, it is thrown as any wreck is.
      const near = this.local(c, center, _a).clamp(_b.copy(c.spec.half).negate(), c.spec.half).applyQuaternion(c.q).add(c.p).clone(), d = near.distanceTo(center);
      if (d >= radius) continue;
      this.wake(c);
      const kick = Math.min(5, amount * 0.02) * (1 - d / radius) * c.body!.mass() * 0.6;
      c.body!.applyImpulseAtPoint(_c.copy(near).sub(center).normalize().multiplyScalar(kick), near, true);
    }
  }

  private cutCable(c: Cradle, e: End, source: string, at?: THREE.Vector3): void {
    if (!holding(e)) return;
    this.free(e.wire); e.wire = null;
    this.stats.cables++;
    const lug = this.lug(c, e, new THREE.Vector3()), long = lug.distanceTo(e.spec.head);
    e.cable = 0;
    e.cut = clamp(at ? at.distanceTo(lug) / long : 0.6, 0.06, 0.94);
    e.low = this.strand(lug, e.spec.head, 0, e.cut);
    e.high = this.strand(e.spec.head, lug, 0, 1 - e.cut);
    this.snap(at ?? _a.copy(lug).lerp(e.spec.head, e.cut));
    this.loose(c, e, source);
  }

  /** `told`: by the host, on a guest's screen. */
  private breakArm(c: Cradle, e: End, source: string, told = false): void {
    if (e.arm <= 0 || (this.net?.guest && !told)) return;
    const held = holding(e);
    e.arm = 0;
    this.stats.arms++;
    this.touch(c);
    for (const k of e.solids) this.free(k);
    e.solids.length = 0;
    if (e.nav) this.nav?.setBlocked(...e.nav, false);
    e.nav = null;
    e.piece = this.fell(e);
    c.back.push(switchOff(e.spec.runs));
    const at = e.spec.head;
    this.ctx.audio.play('metal_plate_destroyed', { position: at, volume: 0.8, pitchJitter: 0.1 });
    this.ctx.fx.sparks(at, DOWN, 14, 0xffc070);
    if (held) {
      this.free(e.wire); e.wire = null;
      e.cut = 1;
      e.low = this.strand(this.lug(c, e, new THREE.Vector3()), at, 0, 1);
      this.loose(c, e, source);
    } else c.told = false;
    this.hooks.shadows(0.2);
  }

  private snap(at: THREE.Vector3): void {
    this.ctx.audio.play('metal_clang', { position: at, volume: 0.9, pitch: 1.5, pitchJitter: 0.1 });
    this.ctx.fx.sparks(at, UP, 10, 0xffd9a0);
  }

  /** One end has nothing to hang on any more. */
  private loose(c: Cradle, e: End, source: string): void {
    this.touch(c);
    c.source = source;
    c.told = false;
    c.owner = this.net?.owner() ?? null;
    if (this.net?.guest) return;
    if (e.joint) this.ctx.physics.world.removeImpulseJoint(e.joint, true);
    e.joint = null;
    const hung = !c.body;
    this.wake(c);
    // It hangs outboard of the wall: the end that goes twists in towards the glass.
    if (hung && c.ends.some(holding)) c.body!.setAngvel({ x: 0, y: (e === c.ends[0] ? -1 : 1) * rand(0.35, 0.55), z: 0 }, true);
    this.ctx.audio.play('metal_groan', { position: c.p, volume: 0.9, pitchJitter: 0.08 });
  }

  // ---- from the map's meshes to its own ---------------------------------------------------------------------------------

  private touch(c: Cradle): void {
    if (this.live.includes(c)) return;
    this.live.push(c);
    if (!c.group) {
      c.group = this.meshes(c.spec.runs, c.spec.at);
      c.rail = this.meshes(c.spec.rail, _a.set(0, HINGE, c.spec.half.z).add(c.spec.at));
      c.group.add(c.rail);
    }
    c.group.visible = true;
    c.back.push(switchOff(c.spec.runs), switchOff(c.spec.rail), switchOff(c.ends[0].spec.cable), switchOff(c.ends[1].spec.cable));
    this.root.add(c.group);
    this.wires!.visible = true;
    this.pose(c);
    this.hooks.shadows(0.2);
  }

  /** Triangles of the merged map as meshes of their own, round `mid`. */
  private meshes(runs: readonly MeshRun[], mid: THREE.Vector3): THREE.Group {
    const group = new THREE.Group();
    group.matrixAutoUpdate = false;
    for (const run of runs) {
      if (!run.bucket.home) continue;
      const src = run.bucket.home.mesh.geometry, index = src.index!.array.slice(startOf(run), startOf(run) + run.count), seen = new Map<number, number>();
      const idx = Array.from(index, i => { let k = seen.get(i); if (k === undefined) seen.set(i, (k = seen.size)); return k; });
      const g = new THREE.BufferGeometry().setIndex(idx);
      for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 4]] as const) {
        const from = src.getAttribute(name) as THREE.BufferAttribute, to = new (from.array.constructor as Float32ArrayConstructor)(seen.size * size);
        for (const [i, k] of seen) for (let j = 0; j < size; j++) to[k * size + j] = from.array[i * size + j]!;
        g.setAttribute(name, new THREE.BufferAttribute(to, size, from.normalized));
      }
      g.translate(-mid.x, -mid.y, -mid.z);
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, this.material(run.mat));
      mesh.castShadow = mesh.receiveShadow = !isEmissive(run.mat);
      mesh.userData.dynamicShadow = mesh.castShadow;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    return group;
  }

  private place(group: THREE.Group, p: THREE.Vector3, q: THREE.Quaternion): void {
    group.matrix.compose(p, q, ONE);
    group.updateMatrixWorld(true);
  }

  private pose(c: Cradle): void {
    c.rail!.matrix.makeRotationX(OVER * c.fold * c.fold).setPosition(0, HINGE, c.spec.half.z);
    this.place(c.group!, c.p, c.q);
  }

  /** Down, with nothing to hold it: true until it falls again. */
  private down(c: Cradle): boolean { return !c.ends.some(holding) && c.p.y < c.spec.at.y - 1; }

  /** The arm off its fixings, as a thing of its own. */
  private fell(e: End): Piece {
    const box = new THREE.Box3(), { R, world } = this.ctx.physics;
    for (const b of e.spec.boxes) box.expandByPoint(b.c);
    const mid = box.getCenter(new THREE.Vector3()), group = this.meshes(e.spec.runs, mid);
    this.root.add(group);
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(mid.x, mid.y, mid.z).setAngularDamping(0.6).setLinearDamping(0.05)
      .setLinvel(0, 0, rand(0.8, 1.6)).setAngvel({ x: rand(2.4, 3.2), y: rand(-0.5, 0.5), z: rand(-0.6, 0.6) }));
    // Top heavy, or it would stand there on its ballast with nothing to hold.
    for (const b of e.spec.boxes) world.createCollider(R.ColliderDesc.cuboid(b.h.x, b.h.y, b.h.z).setTranslation(b.c.x - mid.x, b.c.y - mid.y, b.c.z - mid.z)
      .setRotation(_q.setFromAxisAngle(X, b.tilt ?? 0)).setDensity(b === e.spec.boxes[0] ? 25 : 600).setFriction(0.8).setRestitution(0.1).setCollisionGroups(groups(CG.Debris, CG.World)), body);
    const piece: Piece = { group, mid, body, age: 0, still: 0, p: mid.clone(), q: new THREE.Quaternion() };
    this.place(group, piece.p, piece.q);
    return piece;
  }

  // ---- moving --------------------------------------------------------------------------------------------------------------

  private wake(c: Cradle): void {
    if (c.body) return;
    this.lift(c);
    const { R, world } = this.ctx.physics, { half, at } = c.spec;
    const body = c.body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(c.p.x, c.p.y, c.p.z).setRotation(c.q).setLinearDamping(0.06).setAngularDamping(0.55).setCcdEnabled(true));
    // The floor is ground to whoever stands on it, but not held up by a splinter that is gone in a second. The frame round it only meets the world: a body gets off over the rail.
    c.floor = world.createCollider(R.ColliderDesc.cuboid(half.x, half.y, half.z).setTranslation(0, -half.y, 0).setDensity(260).setFriction(0.35).setRestitution(0.12).setCollisionGroups(groups(CG.World, 0xffff & ~CG.Debris)), body);
    this.byCollider.set(c.floor.handle, { cradle: c, end: null, wire: false });
    const frame = groups(CG.Debris, CG.World);
    world.createCollider(R.ColliderDesc.cuboid(half.x, 0.5, 0.03).setTranslation(0, 0.5, half.z - 0.03).setDensity(30).setFriction(0.35).setCollisionGroups(frame), body);
    for (const s of [-1, 1]) world.createCollider(R.ColliderDesc.cuboid(0.05, 0.6, half.z).setTranslation(s * (half.x - 0.05), 0.6, 0).setDensity(60).setFriction(0.35).setCollisionGroups(frame), body);
    body.userData = OWN_BLAST;
    c.age = c.still = 0;
    for (const v of c.speed) v.set(0, 0, 0);
    for (const e of c.ends) {
      e.joint = null;
      if (!holding(e)) continue;
      const lug = _a.copy(e.spec.lug).sub(at);
      e.joint = world.createImpulseJoint(R.JointData.rope(e.spec.head.distanceTo(e.spec.lug), e.spec.head, lug), this.ctx.physics.anchorBody, body, true);
    }
    this.hooks.coverGone?.(c.p.clone());
  }

  private move(c: Cradle, dt: number): void {
    const body = c.body!, t = body.translation(), r = body.rotation(), v = body.linvel(), w = body.angvel();
    c.p.set(t.x, t.y, t.z);
    c.q.set(r.x, r.y, r.z, r.w);
    c.told = false;
    c.age += dt;
    const speed = Math.hypot(v.x, v.y, v.z), turn = Math.hypot(w.x, w.y, w.z);
    // A knock is an end that stops or turns in one frame. A rope pulling tight at the other end is not one.
    for (let i = 0; i < 2; i++) {
      const at = this.point(c, (i ? 1 : -1) * c.spec.half.x, 0, 0, _d), u = body.velocityAtPoint(at), now = _e.set(u.x, u.y, u.z), was = c.speed[i]!, hard = now.distanceTo(was) - 40 * dt;
      if (c.age > 0.1 && hard > CradleTuning.knock && !holding(c.ends[i]!) && this.time >= c.hitAt) {
        c.hitAt = this.time + CradleTuning.every;
        this.stats.knocks++;
        const spot = at.clone();
        was.copy(now);
        this.ctx.audio.play('wreck_land', { position: spot, volume: clamp(0.3 + hard * 0.09), pitch: 1.2, pitchJitter: 0.1 });
        this.ctx.fx.dust(spot, UP, clamp(hard * 0.3, 0.6, 2.4));
        this.ctx.fx.sparks(spot, UP, 6, 0xffc070);
        this.as(c, () => this.hooks.clatter(spot));
      } else was.copy(now);
    }
    if (speed > 2.5 || turn > 0.8) this.as(c, () => this.crush(c));
    c.still = speed < 0.18 && turn < 0.12 ? c.still + dt : 0;
    // A chair or a plant pot does not hold it up.
    if (speed < 2 && c.age > 0.3 && c.age < CradleTuning.most) {
      const { world } = this.ctx.physics, near: [RAPIER.Collider, RAPIER.Collider][] = [], under = new Set<RAPIER.Collider>();
      for (let i = 0; i < body.numColliders(); i++) { const own = body.collider(i); world.contactPairsWith(own, k => { if (k) near.push([own, k]); }); }
      // A pair is only near each other until it has a contact.
      for (const [own, k] of near) world.contactPair(own, k, m => { if (m.numContacts()) under.add(k); });
      for (const k of under) if (k.isValid()) this.as(c, () => { if (this.hooks.crush(k)) c.still = 0; });
    }
    if (c.still > CradleTuning.still || (c.age > CradleTuning.most && speed < 0.6) || c.age > 25 || c.p.y < -40) this.settle(c);
  }

  private as(c: Cradle, run: () => void): void { if (this.net) this.net.as(c.owner, run); else run(); }

  /** Whoever is under it. Who stands on it rides it down. */
  private crush(c: Cradle): void {
    const { enemies, player } = this.ctx, { half } = c.spec, body = c.body!;
    const under = (p: THREE.Vector3): number => {
      this.local(c, p, _a);
      if (Math.abs(_a.x) > half.x + 0.3 || Math.abs(_a.z) > half.z + 0.35 || _a.y > -0.1 || _a.y < -1.1) return 0;
      const v = body.velocityAtPoint(p);
      // Only what comes at them: the way from the floor's underside down.
      return Math.max(0, -_b.copy(UP).applyQuaternion(c.q).dot(_c.set(v.x, v.y, v.z)));
    };
    const n = enemies?.query?.(c.p, half.x + 1.5, this.near) ?? 0;
    for (let i = 0; i < n; i++) {
      const e = this.near[i]!, hard = e.alive ? under(e.center) : 0;
      if (hard > 2.5) enemies.applyDamage(e, { amount: 55 * hard, type: 'crush', point: e.center.clone(), dir: DOWN.clone(), force: 160, source: c.source || 'debris_crash' });
    }
    if (spares(c.source) || !(player?.position instanceof THREE.Vector3) || !player.alive || this.time - c.hurtAt < 0.8) return;
    const hard = under(_e.copy(player.position).setY(player.position.y + 0.9));
    if (hard <= 2.5) return;
    c.hurtAt = this.time;
    player.takeDamage({ amount: clamp(hard * 8, 15, 60), from: c.p.clone(), type: 'crush', source: 'debris_crash' });
  }

  private settle(c: Cradle): void {
    if (!c.body) return;
    this.byCollider.delete(c.floor!.handle);
    this.ctx.physics.world.removeRigidBody(c.body);
    c.body = c.floor = null;
    for (const e of c.ends) { e.joint = null; if (holding(e)) this.string(c, e); }
    this.lay(c);
    c.told = false;
    this.pose(c);
    this.hooks.shadows(0);
    this.out(c);
  }

  /** Nobody is left inside the floor. */
  private out(c: Cradle): void {
    const you = this.ctx.player, { half } = c.spec;
    if (!(you?.position instanceof THREE.Vector3) || !you.alive) return;
    const p = this.local(c, _b.copy(you.position).setY(you.position.y + 0.9), _a);
    if (Math.abs(p.x) > half.x + 0.3 || Math.abs(p.z) > half.z + 0.3 || p.y > 0.3 || p.y < -2 * half.y - 0.3) return;
    you.teleport(_b.set(0, 1.25 - p.y, 0).applyQuaternion(c.q).add(you.position));
  }

  /** Part of the building went: what lay on it looks again. */
  drop(box: THREE.Box3): void {
    if (this.net?.guest) return;
    for (const c of this.live) if (!c.body && c.p.y > -20 && this.bounds(c).expandByScalar(0.5).intersectsBox(box)) this.wake(c);
  }

  private bounds(c: Cradle): THREE.Box3 {
    const { half } = c.spec;
    _box.makeEmpty();
    for (let i = 0; i < 8; i++) _box.expandByPoint(this.point(c, i & 1 ? half.x : -half.x, i & 2 ? 0 : -2 * half.y, i & 4 ? half.z : -half.z, _a));
    return _box;
  }

  /** How the floor under someone standing here moves. */
  velocityAt(position: THREE.Vector3, out: THREE.Vector3): boolean {
    for (const c of this.live) {
      if (c.dt <= 0 || (!c.body && !c.goal)) continue;
      const p = this.local(c, position, _a), { half } = c.spec;
      if (Math.abs(p.x) > half.x + 0.35 || Math.abs(p.z) > half.z + 0.35 || p.y < -0.35 || p.y > 0.7) continue;
      out.copy(p).applyQuaternion(c.q).add(c.p).sub(_b.copy(p).applyQuaternion(c.wasQ).add(c.wasP)).divideScalar(c.dt);
      return true;
    }
    return false;
  }

  // ---- the loose lengths of cable --------------------------------------------------------------------------------------------

  private strand(from: THREE.Vector3, to: THREE.Vector3, a: number, b: number): Strand {
    const p = Array.from({ length: POINTS }, (_, i) => from.clone().lerp(to, a + ((b - a) * i) / (POINTS - 1)));
    // It whips away from the break.
    const was = p.map((v, i) => v.clone().add(_a.set(rand(-0.03, 0.03), 0, rand(-0.05, 0.01)).multiplyScalar(i / POINTS)));
    return { p, was, seg: (from.distanceTo(to) * (b - a)) / (POINTS - 1), floor: -Infinity, look: 0 };
  }

  private hang(c: Cradle, s: Strand, pin: THREE.Vector3, dt: number): void {
    const { p, was, seg } = s, h = Math.min(dt, 1 / 30), { half } = c.spec;
    if ((s.look -= dt) <= 0) {
      s.look = 0.25;
      s.floor = this.ctx.physics.raycast(p[POINTS - 1]!.clone().setY(Math.max(p[POINTS - 1]!.y, pin.y) + 0.2), DOWN, 30, CG.World, k => !this.owns(k))?.point.y ?? -Infinity;
    }
    for (let i = 1; i < POINTS; i++) {
      const v = p[i]!;
      _a.copy(v).sub(was[i]!).multiplyScalar(0.985);
      was[i]!.copy(v);
      v.add(_a);
      v.y -= 14 * h * h;
    }
    p[0]!.copy(pin);
    for (let pass = 0; pass < 8; pass++) {
      for (let i = 1; i < POINTS; i++) {
        const a = p[i - 1]!, b = p[i]!, d = _a.copy(b).sub(a), l = d.length() || 1, off = (l - seg) / l;
        if (i === 1) b.addScaledVector(d, -off); else { a.addScaledVector(d, off / 2); b.addScaledVector(d, -off / 2); }
      }
    }
    for (let i = 1; i < POINTS; i++) {
      const v = p[i]!, l = this.local(c, v, _b);
      if (Math.abs(l.x) < half.x && Math.abs(l.z) < half.z && l.y < THICK && l.y > -0.4) v.copy(this.point(c, l.x, THICK, l.z, _a));
      if (v.y < s.floor + THICK) { v.y = s.floor + THICK; was[i]!.lerp(v, 0.5); }
    }
  }

  private draw(): void {
    const w = this.wires!;
    let n = 0;
    const put = (a: THREE.Vector3, b: THREE.Vector3) => {
      const long = a.distanceTo(b);
      if (long < 1e-4) return;
      _q.setFromUnitVectors(UP, _c.copy(b).sub(a).divideScalar(long));
      w.setMatrixAt(n++, _m.compose(_d.copy(a).add(b).multiplyScalar(0.5), _q, _e.set(THICK, long, THICK)));
    };
    for (const c of this.live) for (const e of c.ends) {
      if (holding(e)) put(this.lug(c, e, _a), _b.copy(e.spec.head));
      for (const s of [e.low, e.high]) if (s) for (let i = 1; i < POINTS; i++) put(s.p[i - 1]!, s.p[i]!);
    }
    for (let i = n; i < w.count; i++) w.setMatrixAt(i, NONE);
    w.instanceMatrix.needsUpdate = true;
  }

  // ---- frame -------------------------------------------------------------------------------------------------------------------

  update(dt: number): void {
    this.time += dt;
    if (!this.live.length || dt <= 0) return;
    let busy = false;
    for (const c of this.live) {
      c.wasP.copy(c.p); c.wasQ.copy(c.q); c.dt = dt;
      const moving = !!c.body || !!c.goal || (c.fold > 0 && c.fold < 1);
      if (c.body) this.move(c, dt);
      else if (c.goal) this.follow(c, dt);
      // The rail goes with the first knock that stops the fall.
      if (c.fold < 1 && (c.fold > 0 || (moving && this.down(c) && c.p.y > c.wasP.y - 1.5 * dt))) {
        c.fold = Math.min(1, c.fold + dt / 0.45);
        if (c.fold === 1) this.ctx.audio.play('metal_plate_destroyed', { position: this.point(c, 0, 0, c.spec.half.z + 0.6, new THREE.Vector3()), volume: 0.6, pitch: 0.8, pitchJitter: 0.1 });
      }
      if (moving) {
        this.pose(c);
        for (const e of c.ends) if (holding(e)) this.string(c, e);
      }
      for (const e of c.ends) {
        const { piece } = e;
        if (piece?.body) {
          const t = piece.body.translation(), r = piece.body.rotation(), v = piece.body.linvel(), fast = Math.hypot(v.x, v.y, v.z);
          piece.p.set(t.x, t.y, t.z); piece.q.set(r.x, r.y, r.z, r.w);
          this.place(piece.group, piece.p, piece.q);
          if (piece.age > 0.2 && piece.still === 0 && fast < 0.6) this.ctx.audio.play('metal_clang', { position: piece.p, volume: 0.7, pitch: 0.7, pitchJitter: 0.1 });
          piece.age += dt;
          piece.still = fast < 0.6 ? piece.still + dt : 0;
          if (piece.still > 0.8 || piece.age > 10) { this.ctx.physics.world.removeRigidBody(piece.body); piece.body = null; this.hooks.shadows(0); }
          busy = true;
        }
        if (e.low || e.high) {
          const quiet = (s: Strand | null) => !s || s.p.every((p, i) => p.distanceToSquared(s.was[i]!) < 4e-7);
          if (moving || piece?.body || !quiet(e.low) || !quiet(e.high)) {
            if (e.low) this.hang(c, e.low, this.lug(c, e, _e).clone(), dt);
            // An arm that has gone took the upper length with it.
            if (e.high) this.hang(c, e.high, piece ? _e.copy(e.spec.head).sub(piece.mid).applyQuaternion(piece.q).add(piece.p).clone() : e.spec.head, dt);
            busy = true;
          }
        }
      }
      busy ||= moving;
    }
    if (busy) this.draw();
    if (busy) this.hooks.shadows(0.1);
    if (this.net && !this.net.guest && this.time >= this.nextTell) {
      this.nextTell = this.time + 0.1;
      const rows = this.live.filter(c => !c.told);
      if (rows.length) this.net.cradles?.(rows.map(c => this.row(c)));
      for (const c of rows) c.told = true;
    }
  }

  // ---- co-op ---------------------------------------------------------------------------------------------------------------------

  /** One cradle, in numbers: id, arms gone, where each cable is cut (0: whole, in hundredths up from the platform), moving, place, turn. */
  private row(c: Cradle): number[] {
    const at = (n: number, k: number) => Math.round(n * k) / k, cut = (e: End) => (e.cable > 0 ? 0 : Math.max(1, Math.round(e.cut * 100)));
    return [c.id, (c.ends[0].arm > 0 ? 0 : 1) | (c.ends[1].arm > 0 ? 0 : 2), cut(c.ends[0]), cut(c.ends[1]), c.body ? 1 : 0, ...c.p.toArray().map(n => at(n, 1e3)), ...c.q.toArray().map(n => at(n as number, 1e4))];
  }

  /** Host: every cradle that does not hang as built. */
  state(): number[][] { return this.live.map(c => this.row(c)); }

  /** Guest: a cradle as the host has it. `quiet`: it was so before this guest came. */
  adopt(row: readonly number[], quiet = false): void {
    const c = this.all[row[0]!];
    if (!c || row.length !== ROW || !row.every(Number.isFinite)) return;
    const [, arms, cut0, cut1, moving, x, y, z, qx, qy, qz, qw] = row as number[];
    for (const [i, e] of c.ends.entries()) {
      const cut = i ? cut1! : cut0!;
      if (cut && holding(e)) this.cutCable(c, e, 'debris_crash', this.lug(c, e, new THREE.Vector3()).lerp(e.spec.head, cut / 100));
      if (arms! & (1 << i)) this.breakArm(c, e, 'debris_crash', true);
    }
    this.touch(c);
    c.goal = { p: new THREE.Vector3(x, y, z), q: new THREE.Quaternion(qx, qy, qz, qw).normalize(), moving: !!moving };
    if (!quiet) return;
    c.p.copy(c.goal.p); c.q.copy(c.goal.q);
    c.goal = null;
    c.fold = this.down(c) ? 1 : 0;
    this.lay(c);
    this.pose(c);
    for (const e of c.ends) if (holding(e)) this.string(c, e);
  }

  /** Guest: eased between two of the host's words, the floor with it. */
  private follow(c: Cradle, dt: number): void {
    const g = c.goal!, f = 1 - Math.exp(-dt * 14), done = !g.moving && g.p.distanceToSquared(c.p) < 4e-4;
    c.p.lerp(g.p, done ? 1 : f);
    c.q.slerp(g.q, done ? 1 : f);
    if (done) { c.goal = null; this.lay(c); this.hooks.shadows(0); this.out(c); return; }
    c.floor?.setTranslation(_a.set(0, -c.spec.half.y, 0).applyQuaternion(c.q).add(c.p));
    c.floor?.setRotation(c.q);
  }

  /** Guest: all of them as the host has them. */
  adoptAll(rows: readonly (readonly number[])[]): void {
    this.reset();
    for (const r of rows) this.adopt(r, true);
  }

  /** Where part `id` is, for the host's check of a guest's reach. */
  at(id: number): THREE.Vector3 | undefined { return this.all[id >> 2]?.p; }

  // ---- reset -----------------------------------------------------------------------------------------------------------------------

  reset(): void {
    const { world } = this.ctx.physics;
    for (const c of this.all) {
      if (!this.live.includes(c)) { for (const e of c.ends) { e.cable = CradleTuning.cable; e.arm = CradleTuning.arm; } continue; }
      if (c.body) { this.byCollider.delete(c.floor!.handle); world.removeRigidBody(c.body); c.body = c.floor = null; }
      c.goal = null;
      for (const e of c.ends) {
        if (e.piece?.body) world.removeRigidBody(e.piece.body);
        if (e.piece) { this.root.remove(e.piece.group); for (const m of e.piece.group.children) (m as THREE.Mesh).geometry.dispose(); }
        for (const k of e.solids) this.free(k);
        this.free(e.wire);
        if (e.nav) this.nav?.setBlocked(...e.nav, false);
        Object.assign(e, { cable: CradleTuning.cable, arm: CradleTuning.arm, cut: 1, joint: null, wire: null, solids: [], nav: null, piece: null, low: null, high: null } satisfies Partial<End>);
      }
      for (const f of c.back) f();
      c.back.length = 0;
      c.group!.visible = false;
      c.p.copy(c.spec.at); c.q.identity(); c.fold = 0;
      c.told = true; c.hitAt = 0; c.hurtAt = -1; c.source = ''; c.owner = null;
      this.live.splice(this.live.indexOf(c), 1);
      this.lay(c);
      for (const e of c.ends) this.rig(c, e);
    }
    this.time = this.nextTell = 0;
    if (!this.wires?.visible) return;
    this.wires.visible = false;
    this.hooks.shadows(0);
  }

  dispose(): void {
    this.root.traverse(o => { if (o instanceof THREE.Mesh) (o as THREE.Mesh).geometry.dispose(); });
    (this.wires?.material as THREE.Material | undefined)?.dispose();
  }
}
