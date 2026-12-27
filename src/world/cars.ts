/**
 * The parked cars, and what happens to one that is shot, blown up, burnt, dropped or crushed (docs/notes/world.md, "The cars").
 *
 * A car nobody has touched is triangles in the map's merged meshes, two colliders and a nav block: nothing here draws or ticks it.
 * The first hit takes those triangles out and stands the same car in the pooled meshes of world/carSkin.ts, in parts. From there it
 * goes the usual way: holes and starred glass, a panel hanging and then gone, smoke, a fire with a few seconds of warning, the
 * explosion, a black shell that is still cover. A shove, a blast or a lost floor makes it one rigid body until it lies still again.
 *
 * A car that goes up hurts people, props, glass and facing as a barrel does. It never touches the building's frame.
 *
 * Co-op (`net`): the host decides. A guest marks its own hits at once and tells the host; stage, parts and place come as rows (`state`).
 */
import * as THREE from 'three';
import type { WaterField } from './water';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type Ctx } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { clamp, rand } from '../core/math';
import { groups, OWN_BLAST } from '../physics/Physics';
import type { PropLink } from './breakables';
import { BODIES, BONE, BONES, type BodyPlan, type CarSpec, CarSkin, cut, type CutCar, PANE_IN, PANES, type Struck, switchOff, turnOf } from './carSkin';
import { spares } from '../core/gameplay';
import { classifyDamageSource, type DamageClass } from './destructionMaterials';
import type { Mat } from './kit/geo';
import type { NavGraph } from './nav';
import { colliderFinishes } from './wallFinish';

export const CarTuning = {
  hp: 1000,
  /** Share of its health at which the engine smokes. */
  smokes: 0.5,
  /** Seconds it burns before it goes up, and how much damage takes one second off that. */
  fuse: [4.5, 6], hurry: 260,
  /** The same for a car lit by its neighbour, and the least time between two explosions. */
  chain: [0.8, 2.2], apart: 0.12,
  radius: 7, damage: 130,
  /** How far one sets off the next: across an empty bay. */
  reach: 10,
  glass: 45, windscreen: 110, tyre: 40, door: 260, bonnet: 320, boot: 280, bumper: 200,
  /** Seconds the shell burns, and smokes. */
  burn: 14, smoke: 26,
  /** At once: loose panels in the air, cars moving, cars whose fire is drawn, alarms. */
  flying: 24, moving: 12, fires: 8, alarms: 2,
  /** Seconds after a floor has gone in which cars and panels look at what they stand on. */
  unrest: 12,
};

/** What a class of blast does to a car, for each point of its damage, and how hard it throws it. */
const BLAST: Partial<Record<DamageClass | 'car', readonly [hurt: number, kick: number]>> = {
  light_explosive: [4, 0.006], heavy_explosive: [16, 0.02], armor_ordnance: [18, 0.02], siege_ordnance: [25, 0.02], nuke: [50, 0.05], car: [16, 0.012],
};

export const enum Stage { Whole, Smoking, Burning, Wreck }
const enum P { On, Loose, Off }

interface Panel {
  bone: number;
  way: 'lid' | 'door' | 'end';
  /** How far it hangs open, where the body says. */
  hangs: number | undefined;
  hp: number;
  most: number;
  state: P;
  /** Hinge, in the car's frame, the axis and how far it is open: now, how fast, and where it hangs. */
  hinge: THREE.Vector3;
  axis: THREE.Vector3;
  open: number; speed: number; rests: number;
  body: RAPIER.RigidBody | null;
  age: number; still: number;
  /** Off the car: where it is, for its bone. */
  p: THREE.Vector3; q: THREE.Quaternion;
}

export interface Car {
  readonly id: number;
  readonly spec: CarSpec;
  readonly plan: BodyPlan;
  /** On the ground under its middle. */
  readonly pos: THREE.Vector3;
  readonly q: THREE.Quaternion;
  hp: number;
  stage: Stage;
  /** Seconds to the explosion while it burns; seconds since it, after. */
  clock: number;
  live: CutCar | null;
  restore: (() => void) | null;
  colliders: RAPIER.Collider[];
  /** What `setBlocked` was given, to take it back. */
  nav: [number, number, number, number, number, number, number] | null;
  glass: number[];
  panes: number[];
  lamps: number;
  tyreHp: number[];
  tyres: number;
  panels: Panel[];
  drop: number[]; dropV: number[]; rests: number[];
  crush: number;
  alarm: number;
  body: RAPIER.RigidBody | null;
  age: number; still: number; fast: number;
  /** Corners that had floor under them when it last came to rest: three on the level, fewer across rubble. */
  corners: number;
  dents: { p: THREE.Vector3; d: THREE.Vector3; r: number; crush: number }[];
  dirty: boolean; busy: boolean; told: boolean;
  puff: number; lick: number; lit: number;
  /** Seconds water has been on its fire. */
  soaked: number;
  owner: string | null; source: string;
  hurtAt: number;
  /** Guest: where the host has it. */
  goal: { p: THREE.Vector3; q: THREE.Quaternion } | null;
}

export interface CarHooks {
  /** A car went up here: the props, the glass, the facing and the other cars, never the frame. */
  boom(at: THREE.Vector3, radius: number, damage: number, source: string): void;
  shadows(every: number): void;
  /** Whatever lay on a car that has moved. */
  left(box: THREE.Box3): void;
}

const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0), X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1), ONE = new THREE.Vector3(1, 1, 1);
const NONE = new THREE.Matrix4().makeScale(0, 0, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _h = new THREE.Vector3(), _w = new THREE.Vector3(), _spot = new THREE.Vector3();
const _q = new THREE.Quaternion(), _r = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _n = new THREE.Matrix4(), _car = new THREE.Matrix4();
const _box = new THREE.Box3();
const _struck: Struck = { point: new THREE.Vector3(), normal: new THREE.Vector3(), bone: 0, distance: 0 };
const GLASS_AT = (i: number): number => (i === 0 ? CarTuning.windscreen : CarTuning.glass);
const ROW = 17;

export class Cars {
  readonly cars: Car[] = [];
  readonly root = new THREE.Group();
  readonly stats = { hits: 0, booms: 0, live: 0 };
  net: PropLink | null = null;
  private readonly skin: CarSkin | null = null;
  private readonly byCollider = new Map<number, Car>();
  private readonly active: Car[] = [];
  private readonly pending: { at: number; c: THREE.Vector3; source: string; owner: string | null }[] = [];
  /** Blasts on cars nobody had hit yet, one car a frame: cutting one up takes some 9 ms, and a charge in a car park reaches five. */
  private readonly later: { car: Car; go: () => void; owner: string | null }[] = [];
  private cutThisFrame = false;
  private readonly near: EnemyInstance[] = [];
  private nav: NavGraph | null = null;
  private time = 0;
  private unrest = -1;
  private nextLook = 0;
  private nextBoom = 0;
  private nextTell = 0;
  private flying = 0;
  /** The blast being dealt is a car's own. */
  private chaining = false;

  constructor(private readonly ctx: Ctx, specs: readonly CarSpec[], material: (m: Mat) => THREE.Material, private readonly hooks: CarHooks) {
    this.root.name = 'cars';
    if (!specs.length) return;
    this.skin = new CarSkin(specs, material);
    this.root.add(this.skin.root);
    for (const spec of specs) this.cars.push(this.fresh(spec, this.cars.length));
  }

  private fresh(spec: CarSpec, id: number): Car {
    const car: Car = {
      id, spec, plan: BODIES[spec.body], pos: new THREE.Vector3(), q: new THREE.Quaternion(), hp: 0, stage: Stage.Whole, clock: 0, live: null, restore: null, colliders: [], nav: null,
      glass: [], panes: [], lamps: 0, tyreHp: [], tyres: 0, panels: [], drop: [], dropV: [], rests: [], crush: 0, alarm: 0, body: null, age: 0, still: 0, fast: 0, corners: 3,
      dents: [], dirty: false, busy: false, told: true, puff: 0, lick: 0, lit: 0, soaked: 0, owner: null, source: '', hurtAt: -1, goal: null,
    };
    this.whole(car);
    return car;
  }

  /** As the map built it. */
  private whole(car: Car): void {
    const { spec } = car;
    car.pos.set(spec.x, spec.y, spec.z);
    turnOf(spec.yaw, car.q);
    car.hp = CarTuning.hp;
    car.stage = Stage.Whole;
    car.corners = 3;
    car.clock = car.lamps = car.tyres = car.crush = car.alarm = car.age = car.still = car.fast = car.puff = car.lick = car.lit = 0;
    car.glass = Array.from({ length: PANES }, (_, i) => GLASS_AT(i));
    car.panes = Array<number>(PANES).fill(0);
    car.tyreHp = Array<number>(4).fill(CarTuning.tyre);
    car.drop = [0, 0, 0, 0]; car.dropV = [0, 0, 0, 0]; car.rests = [0, 0, 0, 0];
    car.dents.length = 0;
    car.dirty = car.busy = false;
    car.told = true;
    car.owner = null; car.source = ''; car.hurtAt = -1; car.goal = null;
    car.panels = car.plan.panels.map(([bone, kind, hinge, axis, way, hangs]): Panel => {
      const hp = CarTuning[kind];
      return { bone, way, hangs, hp, most: hp, state: P.On, hinge: new THREE.Vector3(...hinge), axis: new THREE.Vector3(...axis), open: 0, speed: 0, rests: 0, body: null, age: 0, still: 0, p: new THREE.Vector3(), q: new THREE.Quaternion() };
    });
  }

  /** After the nav sample, as the props are: the floor under a car is floor, blocked for as long as it stands there. */
  attach(nav: NavGraph): void {
    this.nav = nav;
    for (const car of this.cars) this.stand(car);
  }

  owns(collider: RAPIER.Collider | null): boolean { return !!collider && this.byCollider.has(collider.handle); }

  // ---- where it stands -----------------------------------------------------------------------------------------

  /** Middle and half size of its two boxes. */
  private boxes(car: Car): readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] {
    const { low, cab: [x, foot, hx, hz], crush, x: half, z } = car.plan, roof = car.spec.top - car.crush * crush.roof - 0.02;
    _a.set(0, low[0], 0); _b.set(half, low[1], z);
    _c.set(x, (roof + foot) / 2, 0); _d.set(hx, (roof - foot) / 2, hz);
    return [_a, _b, _c, _d];
  }

  private stand(car: Car): void {
    this.lift(car);
    const [a, ah, b, bh] = this.boxes(car);
    const add = (at: THREE.Vector3, half: THREE.Vector3, surface: 'metal' | 'glass') => {
      const c = this.ctx.physics.addStaticBox(at.applyQuaternion(car.q).add(car.pos), half, car.q, surface);
      colliderFinishes.set(c, 'car');
      this.byCollider.set(c.handle, car);
      car.colliders.push(c);
    };
    add(a, ah, 'metal');
    add(b, bh, car.stage === Stage.Wreck || !car.plan.glazed ? 'metal' : 'glass');
    if (!this.nav || car.pos.y < -20) return;
    // Its footprint along its own long side, or across if it stands on its nose, and a man's width round it.
    const along = _h.copy(X).applyQuaternion(car.q).setY(0);
    if (along.lengthSq() < 0.1) along.copy(Z).applyQuaternion(car.q).setY(0);
    along.normalize();
    _box.makeEmpty();
    const { x, z, h } = car.plan;
    for (let i = 0; i < 8; i++) {
      _w.set(i & 1 ? x : -x, i & 2 ? h : 0, i & 4 ? z : -z).applyQuaternion(car.q);
      _box.expandByPoint(_spot.set(_w.x * along.x + _w.z * along.z, _w.y, _w.z * along.x - _w.x * along.z));
    }
    const mid = _box.getCenter(_w), half = _box.getSize(_spot).multiplyScalar(0.5);
    car.nav = [car.pos.x + mid.x * along.x - mid.z * along.z, car.pos.z + mid.x * along.z + mid.z * along.x, car.pos.y + _box.min.y, along.x, along.z, half.x + 0.35, half.z + 0.35];
    this.nav.setBlocked(...car.nav, true);
  }

  /** Its colliders and its nav block go. */
  private lift(car: Car): void {
    for (const c of car.colliders) { this.byCollider.delete(c.handle); this.ctx.physics.world.removeCollider(c, false); }
    car.colliders.length = 0;
    if (car.nav) this.nav?.setBlocked(...car.nav, false);
    car.nav = null;
  }

  private bounds(car: Car): THREE.Box3 {
    const x = car.plan.x + 0.05, z = car.plan.z + 0.03;
    _box.makeEmpty();
    for (let i = 0; i < 8; i++) _box.expandByPoint(_w.set(i & 1 ? x : -x, i & 2 ? car.spec.top : 0, i & 4 ? z : -z).applyQuaternion(car.q).add(car.pos));
    return _box;
  }

  /** A world point in the car's frame. */
  private local(car: Car, at: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 { return out.copy(at).sub(car.pos).applyQuaternion(_q.copy(car.q).invert()); }
  private world(car: Car, x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 { return out.set(x, y, z).applyQuaternion(car.q).add(car.pos); }
  /** Where lamp or wheel `i` is, in the car's frame. */
  private spot(at: { x: number; y: number; z: number }, i: number, out: THREE.Vector3): THREE.Vector3 { return out.set(i < 2 ? at.x : -at.x, at.y, i & 1 ? at.z : -at.z); }

  /** The first hit: the car leaves the merged map for the pooled meshes. */
  private touch(car: Car): CutCar {
    if (car.live) return car.live;
    car.live = cut(car.spec);
    car.restore = switchOff(car.spec.runs);
    this.skin!.add(car.id, car.live);
    car.dirty = true;
    this.active.push(car);
    this.stats.live++;
    this.hooks.shadows(0.2);
    return car.live;
  }

  /** Something about it that every screen has to know has changed. */
  private changed(car: Car): void { car.told = false; car.busy = car.dirty = true; }

  // ---- being hit -----------------------------------------------------------------------------------------------

  /** A round, a blade or a flame on one of these colliders. True if it was a car. */
  hit(collider: RAPIER.Collider | null, amount: number, source: string, at?: THREE.Vector3): boolean {
    const car = collider ? this.byCollider.get(collider.handle) : undefined;
    if (!car) return false;
    if (this.net?.guest) this.net.hit('c', car.id, amount, source, at);
    const you = this.ctx.player;
    this.strike(car, amount, source, at, you?.eye instanceof THREE.Vector3 ? you.eye : undefined);
    return true;
  }

  /** Host: a guest's round, from where that guest stands. */
  hitById(id: number, amount: number, source: string, from: THREE.Vector3, at?: THREE.Vector3): void {
    const car = this.cars[id];
    if (car) this.strike(car, amount, source, at, _spot.copy(from).setY(from.y + 1.4));
  }

  /** A friend's round, drawn here: the mark and nothing else. */
  mark(collider: RAPIER.Collider | null, at: THREE.Vector3): void {
    const car = collider ? this.byCollider.get(collider.handle) : undefined;
    if (!car) return;
    const live = this.touch(car);
    if (this.find(car, live, at, undefined)) this.skin!.marks.hole(car.id, _struck.point, _struck.normal, 0.024);
  }

  private gone(car: Car, bone: number): boolean {
    if (bone >= BONE.pane && bone < BONE.lamp) return car.panes[bone - BONE.pane] === 2;
    if (bone >= BONE.lamp && bone < BONE.glow) return !!(car.lamps & (1 << (bone - BONE.lamp)));
    return bone > 0 && bone < BONE.wheel && car.panels[bone - 1]!.state === P.Off;
  }

  /** What a round meets that struck the car's box at `at`: the real metal behind it. Into `_struck`, in the car's frame. */
  private find(car: Car, live: CutCar, at: THREE.Vector3, eye: THREE.Vector3 | undefined): boolean {
    const p = this.local(car, at, _a), d = _d;
    if (eye) this.local(car, eye, d).sub(p).negate(); else d.set(0, 0.7, 0).sub(p);
    if (d.lengthSq() < 1e-6) d.set(0, -1, 0);
    d.normalize();
    const gone = (b: number) => this.gone(car, b);
    if (this.skin!.ray(live, _b.copy(p).addScaledVector(d, -0.6), d, car.plan.x + 1.2, gone, _struck)) return true;
    // Past it: the box is a little bigger than the car.
    d.set(clamp(p.x, 0.3 - car.plan.x, car.plan.x - 0.3), clamp(p.y, 0.4, car.plan.h - 0.2), 0).sub(p).normalize();
    return this.skin!.ray(live, _b.copy(p).addScaledVector(d, -0.4), d, 3, gone, _struck);
  }

  private strike(car: Car, amount: number, source: string, at: THREE.Vector3 | undefined, eye: THREE.Vector3 | undefined): void {
    if (!(amount > 0)) return;
    const live = this.touch(car), marks = this.skin!.marks, kind = classifyDamageSource(source);
    this.stats.hits++;
    const hitAt = at ? _spot.copy(at) : this.world(car, 0, 0.7, 0, _spot);
    if (!this.find(car, live, hitAt, eye)) return this.hurt(car, amount * 0.5, source);
    const p = _struck.point.clone(), n = _struck.normal.clone(), { bone } = _struck;
    car.busy = true;
    if (kind === 'fire') {
      marks.soot(car.id, p, n, 0.5, clamp(0.3 + amount / 60, 0, 0.8));
      return this.hurt(car, amount * 1.2, source);
    }
    const melee = kind.startsWith('melee') || kind.startsWith('ram'), big = !!BLAST[kind];
    const pane = bone >= BONE.pane && bone < BONE.lamp ? bone - BONE.pane : -1;
    if (pane >= 0) {
      this.crack(car, pane, amount, p, n, hitAt);
      return this.hurt(car, amount * 0.3, source);
    }
    if (bone >= BONE.lamp && bone < BONE.glow) this.lampOut(car, bone - BONE.lamp);
    else for (let i = 0; i < 4; i++) if (this.spot(car.plan.lamp, i, _a).distanceTo(p) < 0.24) this.lampOut(car, i);
    if (bone >= BONE.wheel && bone < BONE.pane) {
      this.puncture(car, bone - BONE.wheel, amount);
      return this.hurt(car, amount * 0.25, source);
    }
    if (!melee && !big) marks.hole(car.id, p, n, 0.02 + Math.min(0.03, amount / 4000));
    this.dent(car, p, n.clone().negate(), melee || big ? 0.42 : 0.2 + Math.min(0.12, amount / 900), melee || big ? 0.06 : 0.012 + Math.min(0.045, amount / 2600));
    if (bone > 0 && bone < BONE.wheel) this.wear(car, car.panels[bone - 1]!, amount, n);
    // The engine and the tank count for more than a door.
    this.hurt(car, amount * (melee ? 0.4 : p.x > car.plan.engine.from ? 1.25 : p.x < -1.2 && p.y < 0.75 ? 1.3 : 0.8), source);
    if (car.stage < Stage.Burning && !car.alarm && Math.random() < 0.3 * Math.min(1, amount / 25)) this.sound(car);
  }

  private dent(car: Car, p: THREE.Vector3, along: THREE.Vector3, r: number, depth: number): void {
    if (car.dents.length > 23) car.dents.shift();
    car.dents.push({ p, d: along.multiplyScalar(depth), r, crush: 0 });
    car.busy = true;
  }

  private crack(car: Car, i: number, amount: number, p: THREE.Vector3, n: THREE.Vector3, at?: THREE.Vector3): void {
    if (car.panes[i] === 2) return;
    car.glass[i]! -= amount;
    this.skin!.marks.star(car.id, p, n, i === 0 ? 0.34 : 0.26);
    if (car.panes[i] === 0) { car.panes[i] = 1; this.changed(car); }
    if (car.glass[i]! <= 0) this.smash(car, i, at);
    else this.ctx.audio.play('impact_glass', { position: at ?? car.pos, volume: 0.6 });
  }

  private smash(car: Car, i: number, at?: THREE.Vector3, quiet = false): void {
    if (car.panes[i] === 2) return;
    car.panes[i] = 2;
    this.changed(car);
    const box = this.touch(car).box[BONE.pane + i]!;
    if (quiet || box.isEmpty()) return;
    const c = box.getCenter(_a), size = box.getSize(_h).multiplyScalar(0.5);
    // A pane's own frame looks along z: the side glass already does, the screens are turned and laid back.
    if (car.plan.screens.includes(i)) {
      const lean = Math.atan2(size.x, size.y);
      _r.setFromAxisAngle(UP, i ? -Math.PI / 2 : Math.PI / 2).multiply(_q.setFromAxisAngle(X, -lean));
      size.set(size.z, Math.hypot(size.x, size.y), 0.01);
    } else { _r.identity(); size.z = 0.01; }
    c.applyQuaternion(car.q).add(car.pos);
    this.ctx.fx.glassBreak?.(c, _r.premultiply(car.q), size, at);
    this.ctx.audio.play('glass_break', { position: c, volume: 0.8, pitch: 1.1, pitchJitter: 0.1 });
    this.ctx.events?.emit('world:glassBreak', { position: c.clone() });
  }

  private lampOut(car: Car, i: number, quiet = false): void {
    if (car.lamps & (1 << i)) return;
    car.lamps |= 1 << i;
    this.changed(car);
    if (quiet) return;
    this.world(car, ...this.spot(car.plan.lamp, i, _a).toArray(), _a);
    this.ctx.fx.sparks(_a, _b.set(i < 2 ? 1 : -1, 0.3, 0).applyQuaternion(car.q), 7, 0xffd9a0);
    this.ctx.fx.chips(_a, i < 2 ? 0xdfe8ee : 0xb01810, 8);
    this.ctx.audio.play('glass_break', { position: _a, volume: 0.45, pitch: 1.5 });
  }

  private puncture(car: Car, i: number, amount: number, quiet = false): void {
    if (car.tyres & (1 << i) || (car.tyreHp[i]! -= amount) > 0) return;
    car.tyres |= 1 << i;
    car.rests[i] = 0.075 + car.id % 3 * 0.006;
    this.changed(car);
    if (quiet) { car.drop[i] = car.rests[i]!; return; }
    const { x, z } = car.plan.wheel;
    this.world(car, i < 2 ? x : -x, 0.2, (i & 1 ? 1 : -1) * (z + 0.14), _a);
    this.ctx.fx.dust(_a, UP, 0.7);
    this.ctx.audio.play('steam_burst', { position: _a, volume: 0.6, pitch: 1.5 });
  }

  /** A panel takes damage: past a point it hangs, and then it is off. `out` is the way it was struck from, in the car's frame. */
  private wear(car: Car, p: Panel, amount: number, out: THREE.Vector3): void {
    if (p.state === P.Off) return;
    p.hp -= amount;
    if (p.hp <= 0) {
      if (this.net?.guest) return;
      _w.copy(out).multiplyScalar(1.6);
      _w.y += 1.6;
      this.tear(car, p, _w);
    } else if (p.state === P.On && p.hp < p.most * 0.6) this.loosen(car, p);
  }

  private loosen(car: Car, p: Panel, quiet = false): void {
    if (p.state !== P.On) return;
    p.state = P.Loose;
    const bumper = p.bone >= BONE.bumperF;
    p.rests = p.hangs ?? (bumper ? 0.16 : p.bone === BONE.bonnet ? 0.55 : p.bone === BONE.boot ? 0.8 : 0.45 + ((car.id * 7 + p.bone) % 5) * 0.12);
    if (quiet) p.open = p.rests;
    else {
      p.speed = 2.5;
      this.ctx.audio.play(bumper ? 'metal_clang' : 'metal_groan', { position: this.world(car, p.hinge.x, p.hinge.y, p.hinge.z, _a), volume: 0.5, pitch: 1.3, pitchJitter: 0.1 });
    }
    this.changed(car);
  }

  /** Off it comes, at `vel` in the car's frame. */
  private tear(car: Car, p: Panel, vel: THREE.Vector3 | null): void {
    if (p.state === P.Off) return;
    const live = this.touch(car), speed = vel?.clone().applyQuaternion(car.q);
    for (let i = 0; i < PANES; i++) if (PANE_IN(i, car.spec.body) === p.bone) this.smash(car, i, undefined, !vel);
    const box = live.box[p.bone]!, c = box.getCenter(new THREE.Vector3());
    // Where it hangs now is where it leaves from.
    this.hung(p, _m);
    _m.decompose(_a, p.q, _b);
    p.p.copy(c).applyMatrix4(_m).applyQuaternion(car.q).add(car.pos);
    p.q.premultiply(car.q);
    p.state = P.Off;
    p.age = p.still = 0;
    this.changed(car);
    if (!speed) {
      // Told late: it lies beside the car.
      this.world(car, c.x * 1.35, 0.6, c.z * 2.1 + (Math.abs(c.z) < 0.2 ? (p.bone & 1 ? 1.7 : -1.7) : 0), p.p);
      const under = this.ctx.physics.raycast(p.p, DOWN, 6, CG.World, k => !this.byCollider.has(k.handle));
      if (under) p.p.y = under.point.y + 0.06;
      p.q.setFromAxisAngle(X, Math.abs(c.z) > 0.6 ? Math.PI / 2 : 0).premultiply(_q.setFromAxisAngle(UP, car.id + p.bone));
      return;
    }
    this.fly(car, p, speed);
    this.ctx.audio.play('sheet_metal_destroyed', { position: p.p, volume: 0.55, pitchJitter: 0.12 });
    this.ctx.fx.sparks(p.p, UP, 6, 0xffc070);
  }

  private fly(car: Car, p: Panel, vel: THREE.Vector3): void {
    if (this.flying >= CarTuning.flying) for (const c of this.active) { const old = c.panels.find(o => o.body); if (old) { this.rest(old); break; } }
    const { R, world } = this.ctx.physics, half = car.live!.box[p.bone]!.getSize(_h).multiplyScalar(0.5);
    p.body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(p.p.x, p.p.y, p.p.z).setRotation(p.q).setLinvel(vel.x, vel.y, vel.z)
      .setAngvel({ x: rand(-4, 4), y: rand(-4, 4), z: rand(-4, 4) }).setAngularDamping(0.7).setLinearDamping(0.1));
    world.createCollider(R.ColliderDesc.cuboid(Math.max(0.03, half.x * 0.92), Math.max(0.03, half.y * 0.85), Math.max(0.03, half.z * 0.92)).setDensity(120).setFriction(0.7)
      .setRestitution(0.2).setCollisionGroups(groups(CG.Debris, CG.World | CG.Debris)), p.body);
    p.age = p.still = 0;
    this.flying++;
    car.busy = true;
  }

  private rest(p: Panel): void {
    if (!p.body) return;
    this.ctx.physics.world.removeRigidBody(p.body);
    p.body = null;
    this.flying--;
  }

  /** The alarm: indicators and horn, for a few seconds. */
  private sound(car: Car): void {
    if (this.net?.guest || this.active.filter(c => c.alarm > 0).length >= CarTuning.alarms) return;
    car.alarm = 7;
    this.changed(car);
  }

  // ---- health and fire -----------------------------------------------------------------------------------------

  private hurt(car: Car, amount: number, source: string, fuse?: readonly number[]): void {
    if (this.net?.guest || car.stage === Stage.Wreck || !(amount > 0)) return;
    car.hp -= amount;
    car.source = source;
    car.owner = this.net?.owner() ?? null;
    if (car.stage === Stage.Burning) car.clock -= amount / CarTuning.hurry;
    if (car.stage < Stage.Smoking && car.hp < CarTuning.hp * CarTuning.smokes) this.enter(car, Stage.Smoking);
    if (car.hp > 0) return;
    if (car.stage < Stage.Burning) {
      const [a, b] = fuse ?? CarTuning.fuse;
      car.clock = rand(a!, b!);
      this.enter(car, Stage.Burning);
    }
    // Far more than it could take: no fire to run from, it goes.
    if (car.hp < -400 && !fuse) car.clock = Math.min(car.clock, rand(0.12, 0.4));
  }

  private enter(car: Car, stage: Stage): void {
    if (stage <= car.stage) return;
    car.stage = stage;
    this.changed(car);
    this.world(car, car.plan.engine.x, car.plan.engine.y, 0, _a);
    if (stage === Stage.Smoking) {
      this.loosen(car, car.panels[0]!);
      this.ctx.audio.play('steam_burst', { position: _a, volume: 0.6, pitch: 0.8 });
    } else if (stage === Stage.Burning) {
      this.loosen(car, car.panels[0]!);
      car.alarm = 0;
      this.ctx.audio.play('explosion_small', { position: _a, volume: 0.55, pitch: 1.2 });
      this.ctx.render.lights.flash(_a, 0xff8a30, 26, 9, 0.4);
    }
  }

  private explode(car: Car, source: string): void {
    const { fx, render, audio, camera, player, events } = this.ctx, { radius, damage } = CarTuning;
    this.stats.booms++;
    const c = this.world(car, 0, 0.75, 0, new THREE.Vector3());
    fx.explosion(c, { radius, kind: 'barrel', scale: 1.8 });
    render.lights.flash(c, 0xff8a30, 95, radius * 2.6, 0.6);
    audio.play('explosion_tank', { position: c });
    audio.play('metal_plate_destroyed', { position: c, volume: 0.7, delay: 0.12 });
    if (player?.position instanceof THREE.Vector3) camera.addTrauma(clamp(1 - player.position.distanceTo(c) / (radius * 4)) * 0.85);
    this.gut(car, false);
    if (this.net?.guest) return this.net.feel(c, radius, damage, 'tank', source);
    this.wake(car);
    if (car.body) {
      const m = car.body.mass() * car.plan.thrown, side = rand(-1, 1);
      car.body.applyImpulse({ x: rand(-1.1, 1.1) * m, y: rand(4.2, 5.8) * m, z: rand(-1.1, 1.1) * m }, true);
      _a.set(side * 1.5, rand(-0.5, 0.5), rand(-0.7, 0.7)).multiplyScalar(car.plan.thrown).applyQuaternion(car.q);
      car.body.setAngvel(_a, true);
    }
    this.ctx.world?.objects?.fire?.spillFuel(car.pos, UP, 2.2, 'oil', 0.8);
    events.emit('world:explosion', { position: c, radius, damage, kind: 'tank', source });
    this.pending.push({ at: this.time + 0.14, c, source, owner: car.owner });
  }

  /** The look of a car that has burnt out: black, no glass, on its rims, doors hanging or gone. */
  private gut(car: Car, quiet: boolean): void {
    const live = this.touch(car);
    car.stage = Stage.Wreck;
    car.clock = quiet ? CarTuning.smoke : 0;
    car.hp = 0;
    car.alarm = 0;
    for (let i = 0; i < PANES; i++) this.smash(car, i, undefined, quiet || i > 3);
    for (let i = 0; i < 4; i++) {
      this.lampOut(car, i, true);
      this.puncture(car, i, 1e6, true);
      car.rests[i] = 0.1 + ((car.id * 5 + i * 3) % 4) * 0.012;
    }
    this.skin!.marks.burn(car.id);
    this.skin!.char(live);
    // Blown out from inside: roof and flanks bulge, the ends buckle.
    const { x, z, h, engine } = car.plan;
    this.dent(car, new THREE.Vector3(0.1, h, 0.1), new THREE.Vector3(0, 1, 0), 0.9, 0.07);
    this.dent(car, new THREE.Vector3(x - 0.45, engine.y, -0.3), new THREE.Vector3(-0.3, -1, 0.1).normalize(), 0.75, 0.13);
    this.dent(car, new THREE.Vector3(0.4 - x, 0.8, 0.4), new THREE.Vector3(0.6, 0.6, -0.2).normalize(), 0.7, 0.1);
    for (const s of [-1, 1]) this.dent(car, new THREE.Vector3(s * 0.4, h / 2, s * (z + 0.01)), new THREE.Vector3(0, 0, s), 0.8, 0.06);
    if (this.net?.guest) return;
    for (const p of car.panels) {
      const lid = p.way === 'lid', door = p.way === 'door';
      if (Math.random() < (p.bone === BONE.bonnet ? 0.95 : lid ? 0.6 : door ? 0.4 : 0.5)) {
        const s = Math.sign(p.hinge.z) || 1;
        this.tear(car, p, _w.set(lid ? rand(-1.5, 1.5) : door ? rand(-1, 1) : Math.sign(p.hinge.x) * rand(3, 6), lid ? rand(8, 12) : rand(2, 5), door ? s * rand(4, 8) : rand(-2, 2)));
      } else this.loosen(car, p, true);
    }
  }

  // ---- blasts, shoves, falls ---------------------------------------------------------------------------------------

  /** A blast. `crush`: it is a piece of the building landing here (world/destruction.ts). */
  blast(center: THREE.Vector3, radius: number, amount: number, source: string, crush = false): void {
    if (this.net?.guest) return;
    if (this.chaining) radius = CarTuning.reach;
    const kind = this.chaining ? 'car' : classifyDamageSource(source), [hurts, kicks] = BLAST[kind] ?? [2, 0.004];
    const { chaining } = this, at = center.clone();
    for (const car of this.cars) {
      const { x, z } = car.plan, near = radius + x + 0.3;
      if (Math.abs(car.pos.x - center.x) > near || Math.abs(car.pos.z - center.z) > near || Math.abs(car.pos.y - center.y) > near) continue;
      const from = this.local(car, center, new THREE.Vector3()), skin = new THREE.Vector3(clamp(from.x, -x, x), clamp(from.y, 0.2, car.spec.top), clamp(from.z, -z, z));
      const d = from.distanceTo(skin);
      if (d > radius) continue;
      if (crush) { if (from.y > 0.7) this.squash(car, amount * (1 - (d / radius) * 0.6), from); continue; }
      const share = (1 - (d / radius) * 0.6) * (this.walled(car, center) ? 0.15 : 1), dealt = amount * share;
      if (dealt < 4) continue;
      const take = () => this.blasted(car, from, skin, d, dealt, at, hurts, kicks, source, chaining);
      if (!car.live && this.cutThisFrame) { this.later.push({ car, go: take, owner: this.net?.owner() ?? null }); continue; }
      if (!car.live) this.cutThisFrame = true;
      take();
    }
  }

  /** One car's share of a blast: `from` and `skin` are the blast and the nearest point of the car to it, in its frame, `d` apart. */
  private blasted(car: Car, from: THREE.Vector3, skin: THREE.Vector3, d: number, dealt: number, center: THREE.Vector3, hurts: number, kicks: number, source: string, chaining: boolean): void {
    const live = this.touch(car), inward = d > 0.05 ? skin.clone().sub(from).normalize() : new THREE.Vector3(0, -1, 0);
    const power = Math.min(1, (dealt * hurts) / 1400);
    this.skin!.marks.soot(car.id, skin, inward.clone().negate(), 0.5 + power * 0.9, 0.35 + power * 0.4);
    this.dent(car, skin, inward.clone(), 0.5 + power * 0.7, 0.05 + power * 0.2);
    for (let i = 0; i < PANES; i++) if (!live.box[BONE.pane + i]!.isEmpty() && live.box[BONE.pane + i]!.distanceToPoint(from) < d + 0.6 + power * 2.5) this.crack(car, i, dealt * 2, live.box[BONE.pane + i]!.getCenter(new THREE.Vector3()), car.plan.screens.includes(i) ? X : Z, center);
    for (let i = 0; i < 4; i++) {
      if (this.spot(car.plan.lamp, i, _a).distanceTo(from) < d + 0.5 + power) this.lampOut(car, i);
      if (this.spot(car.plan.wheel, i, _a).distanceTo(from) < d + 0.4 + power * 0.5) this.puncture(car, i, dealt);
    }
    for (const p of car.panels) if (p.state !== P.Off && live.box[p.bone]!.distanceToPoint(from) < d + 0.5 + power) this.wear(car, p, dealt * (hurts > 5 ? 2 : 1), _w.copy(inward).multiplyScalar(-1.5));
    this.hurt(car, dealt * hurts, source, chaining ? CarTuning.chain : undefined);
    // It rocks on its springs, or it goes.
    for (let i = 0; i < 4; i++) car.dropV[i]! += (i < 2 ? -1 : 1) * inward.x * power * 0.9 + (i & 1 ? -1 : 1) * inward.z * power * 0.9;
    const kick = Math.min(14, dealt * kicks) * car.plan.thrown;
    if (kick > 1) this.shove(car, _w.copy(inward).applyQuaternion(car.q), kick, skin);
    this.changed(car);
  }

  /** Thrown along `dir` at `speed`, from a point on it (in its frame): under or beside its weight, so a big one rolls it. */
  private shove(car: Car, dir: THREE.Vector3, speed: number, at: THREE.Vector3): void {
    const d = dir.clone();
    d.y = Math.max(d.y, 0.25 + Math.min(0.5, speed * 0.05));
    d.normalize();
    this.wake(car);
    if (!car.body) return;
    const m = car.body.mass() * speed, p = this.world(car, at.x * 0.45, Math.min(0.35, at.y), at.z * 0.9, new THREE.Vector3());
    car.body.applyImpulseAtPoint(d.multiplyScalar(m), p, true);
    this.ctx.audio.play('veh_crash_heavy', { position: car.pos, volume: Math.min(1, speed / 7), pitchJitter: 0.1 });
  }

  /** A vehicle drives into it. */
  ram(collider: RAPIER.Collider, speed: number, at: THREE.Vector3, dir: THREE.Vector3): boolean {
    const car = this.byCollider.get(collider.handle);
    if (!car) return false;
    if (this.net?.guest || speed < 3) return true;
    this.touch(car);
    const p = this.local(car, at, new THREE.Vector3());
    this.dent(car, p.clone(), dir.clone().applyQuaternion(_q.copy(car.q).invert()), 0.8, 0.16);
    this.shove(car, dir, Math.min(8, speed * 0.55) * car.plan.thrown, p);
    this.hurt(car, speed * 22, 'vehicle_ram');
    return true;
  }

  private squash(car: Car, amount: number, from: THREE.Vector3): void {
    const more = Math.min(1 - car.crush, amount / 260);
    if (more < 0.04) return;
    this.touch(car);
    car.crush += more;
    if (car.dents.length > 23) car.dents.shift();
    car.dents.push({ p: from.clone(), d: new THREE.Vector3(), r: 0, crush: more });
    for (let i = 0; i < PANES; i++) if (car.crush > 0.25 || i === 0) this.smash(car, i);
    for (let i = 0; i < 4; i++) { car.dropV[i]! += more * 1.2; if (car.crush > 0.6) this.puncture(car, i, 1e6); }
    for (const p of car.panels) if (car.crush > 0.4) this.loosen(car, p);
    this.ctx.audio.play('metal_plate_destroyed', { position: car.pos, volume: 0.5 + more * 0.5, pitchJitter: 0.1 });
    this.hurt(car, more * 700, 'structural_collapse');
    if (!car.body) this.stand(car);
    this.hooks.shadows(0.25);
    this.changed(car);
  }

  /** A wall between them takes most of it. Another car does not. */
  private walled(car: Car, from: THREE.Vector3): boolean {
    // From a hand above it: most go off lying on the floor.
    const start = _c.copy(from).setY(from.y + 0.25), d = this.world(car, 0, 0.8, 0, _b).sub(start), far = d.length();
    if (far < 0.6) return false;
    return !!this.ctx.physics.raycast(start, d.multiplyScalar(1 / far), far - 0.3, CG.World, c => !this.byCollider.has(c.handle));
  }

  /** Radiant heat from a fire close by. */
  heat(center: THREE.Vector3, radius: number, energy: number): void {
    if (this.net?.guest || energy <= 0) return;
    for (const car of this.cars) {
      if (car.stage === Stage.Wreck || Math.abs(car.pos.y - center.y) > 2) continue;
      const p = this.local(car, center, _a), d = Math.hypot(Math.max(0, Math.abs(p.x) - car.plan.x), Math.max(0, Math.abs(p.z) - car.plan.z));
      if (d > radius) continue;
      this.touch(car);
      this.hurt(car, energy * 26 * (1 - (d / (radius + 0.01)) * 0.8), 'world_fire');
    }
  }

  /** Part of the building went in this box: whatever stood on it looks down for a while. */
  drop(_box: THREE.Box3): void { this.unrest = this.time + CarTuning.unrest; }

  /** How many of its corners have floor under them. */
  private held(car: Car): number {
    const { x, z } = car.plan.wheel;
    let n = 0;
    for (let i = 0; i < 4; i++) {
      this.world(car, i < 2 ? x : -x, 0.5, (i & 1 ? 1 : -1) * (z - 0.06), _a);
      if (this.ctx.physics.raycast(_a, DOWN, 1.3, CG.World, c => this.byCollider.get(c.handle) !== car)) n++;
    }
    return n;
  }

  private look(): void {
    for (const car of this.cars) {
      if (!car.body && car.pos.y > -20 && this.held(car) < Math.max(1, car.corners)) {
        if (!car.live) {
          if (this.cutThisFrame) { this.nextLook = this.time; continue; }
          this.cutThisFrame = true;
        }
        this.touch(car);
        this.wake(car, true);
      }
      if (car.live) for (const p of car.panels) if (p.state === P.Off && !p.body && !this.ctx.physics.raycast(p.p, DOWN, 1.1, CG.World)) this.fly(car, p, _w.set(0, -0.4, 0));
    }
  }

  /** From standing to a body that moves. */
  private wake(car: Car, falls = false): void {
    if (car.body || this.net?.guest) return;
    const moving = this.active.filter(c => c.body).length;
    if (moving >= CarTuning.moving && !falls) return;
    const box = this.bounds(car).clone();
    this.ctx.events?.emit('world:coverGone', { position: car.pos.clone() });
    this.lift(car);
    this.hooks.left(box);
    const { R, world } = this.ctx.physics, [a, ah, b, bh] = this.boxes(car);
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(car.pos.x, car.pos.y, car.pos.z).setRotation(car.q).setLinearDamping(0.12).setAngularDamping(0.5).setCcdEnabled(true));
    const add = (at: THREE.Vector3, h: THREE.Vector3, density: number) => world.createCollider(R.ColliderDesc.cuboid(h.x, h.y, h.z).setTranslation(at.x, at.y, at.z).setDensity(density)
      .setFriction(0.75).setRestitution(0.08).setCollisionGroups(groups(CG.Debris, CG.World | CG.Debris)), body);
    add(a, ah, 150);
    add(b, bh, 60);
    const [y, hx, hy, hz] = car.plan.chassis;
    add(_a.set(0, y, 0), _b.set(hx, hy, hz), 220);
    body.userData = OWN_BLAST;
    car.body = body;
    car.age = car.still = car.fast = 0;
    this.changed(car);
  }

  private move(car: Car, dt: number): void {
    const body = car.body!, t = body.translation(), r = body.rotation(), v = body.linvel(), w = body.angvel();
    car.pos.set(t.x, t.y, t.z);
    car.q.set(r.x, r.y, r.z, r.w);
    car.dirty = true;
    car.told = false;
    car.age += dt;
    const speed = Math.hypot(v.x, v.y, v.z), turn = Math.hypot(w.x, w.y, w.z);
    if (car.fast > 4 && speed < car.fast - 2.2) {
      // It landed, or ran into something.
      const hard = Math.min(1, (car.fast - speed) / 9);
      this.ctx.audio.play('wreck_land', { position: car.pos, volume: 0.35 + hard * 0.65, pitchJitter: 0.08 });
      this.ctx.fx.dust(car.pos, UP, 1.6 + hard * 2.5);
      if (car.fast > 7) {
        for (let i = 0; i < PANES; i++) this.smash(car, i);
        const end = car.plan.x - 0.3;
        this.dent(car, new THREE.Vector3(end, 0.6, 0), new THREE.Vector3(-1, 0.25, 0).normalize(), 1, 0.12 * hard);
        this.dent(car, new THREE.Vector3(-end, 0.6, 0), new THREE.Vector3(1, 0.25, 0).normalize(), 1, 0.12 * hard);
        for (let i = 0; i < 4; i++) this.puncture(car, i, 1e6);
        this.hurt(car, (car.fast - 5) * 90, car.source || 'structural_collapse');
      }
    }
    car.fast = speed;
    if (speed > 3) this.runOver(car, _w.set(v.x, v.y, v.z), speed);
    car.still = speed < 0.3 && turn < 0.4 ? car.still + dt : 0;
    if (car.still > 0.4 || (car.age > 7 && speed < 1) || car.age > 16 || car.pos.y < -40) this.settle(car);
  }

  private settle(car: Car): void {
    if (!car.body) return;
    this.ctx.physics.world.removeRigidBody(car.body);
    car.body = null;
    car.corners = Math.min(3, this.held(car));
    this.stand(car);
    this.changed(car);
    this.hooks.shadows(0);
    // Nobody is left inside it.
    const you = this.ctx.player;
    if (!(you?.position instanceof THREE.Vector3) || !you.alive) return;
    const p = this.local(car, _b.copy(you.position).setY(you.position.y + 0.9), _a);
    const { x, z } = car.plan;
    if (Math.abs(p.x) > x + 0.35 || Math.abs(p.z) > z + 0.38 || p.y < -0.6 || p.y > car.spec.top + 0.8) return;
    const out = _b.copy(Z).applyQuaternion(car.q).setY(0).normalize().multiplyScalar((p.z < 0 ? -1 : 1) * (z + 0.58 - Math.abs(p.z)));
    you.teleport(out.add(you.position));
  }

  private runOver(car: Car, v: THREE.Vector3, speed: number): void {
    const { enemies, player } = this.ctx, dir = v.clone().divideScalar(speed), at = this.world(car, 0, 0.7, 0, new THREE.Vector3());
    const inside = (p: THREE.Vector3) => { this.local(car, p, _a); return Math.abs(_a.x) < car.plan.x + 0.4 && Math.abs(_a.z) < car.plan.z + 0.43 && _a.y > -0.7 && _a.y < car.spec.top + 0.6; };
    const n = enemies?.query?.(at, car.plan.x + 1, this.near) ?? 0;
    for (let i = 0; i < n; i++) {
      const e = this.near[i]!;
      if (e.alive && inside(e.center)) enemies.applyDamage(e, { amount: 60 * speed, type: 'crush', point: e.center.clone(), dir, force: 180, source: car.source || 'car' });
    }
    if (spares(car.source) || !(player?.position instanceof THREE.Vector3) || !player.alive || this.time - car.hurtAt < 0.8 || !inside(_b.copy(player.position).setY(player.position.y + 0.9))) return;
    car.hurtAt = this.time;
    player.takeDamage({ amount: clamp(speed * 7, 15, 60), from: at, type: 'crush', source: 'car' });
    player.push(dir.multiplyScalar(speed * 0.8).setY(2.5));
  }

  // ---- frame ---------------------------------------------------------------------------------------------------

  update(dt: number): void {
    this.time += dt;
    if (this.time < this.unrest && this.time >= this.nextLook && !this.net?.guest) {
      this.nextLook = this.time + 0.3;
      this.look();
    }
    while (this.later.length && !this.cutThisFrame) {
      const { car, go, owner } = this.later.shift()!;
      this.cutThisFrame = !car.live;
      if (this.net) this.net.as(owner, go); else go();
    }
    this.cutThisFrame = false;
    if (!this.active.length) return;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const b = this.pending[i]!;
      if (this.time < b.at) continue;
      this.pending.splice(i, 1);
      const go = () => { this.chaining = true; try { this.hooks.boom(b.c, CarTuning.radius, CarTuning.damage, b.source); } finally { this.chaining = false; } };
      if (this.net) this.net.as(b.owner, go); else go();
    }
    let fires = 0;
    for (const car of this.active) {
      if (car.body) this.move(car, dt);
      if (car.goal) this.follow(car, dt);
      if (car.dents.length) this.bend(car);
      if (car.stage !== Stage.Whole) fires += this.burn(car, dt, fires < CarTuning.fires) ? 1 : 0;
      if (car.alarm > 0) this.honk(car, dt);
      if (car.busy) this.swing(car, dt);
      if (car.dirty) this.pose(car);
    }
    this.skin!.bones.flush();
    if (this.net && !this.net.guest && this.time >= this.nextTell) {
      this.nextTell = this.time + 0.1;
      const rows = this.active.filter(c => !c.told);
      if (rows.length) this.net.cars?.(rows.map(c => this.row(c)));
      for (const c of rows) c.told = true;
    }
  }

  private honk(car: Car, dt: number): void {
    const beat = Math.floor(car.alarm / 0.42);
    car.alarm -= dt;
    if (car.alarm <= 0) { car.alarm = 0; this.changed(car); return; }
    if (Math.floor(car.alarm / 0.42) === beat) return;
    car.dirty = true;
    this.world(car, 0, 0.8, 0, _a);
    if (beat & 1) {
      this.ctx.audio.play('vehicle_horn', { position: _a, volume: 0.5, pitch: 1.12 });
      this.ctx.render.lights.flash(_a, 0xff9a30, 9, 7, 0.3);
    }
  }

  /** Smoke, then fire, then the end of it, then the shell burning out. True if it is a fire. */
  private burn(car: Car, dt: number, draw: boolean): boolean {
    const { fx, audio, render } = this.ctx, wreck = car.stage === Stage.Wreck;
    if (wreck) {
      if (car.clock >= CarTuning.smoke) return false;
      car.clock += dt;
    }
    const { engine: { x: ex, y: ey }, x, h } = car.plan, long = x / 2.2, tall = h / 1.4;
    const fire = car.stage === Stage.Burning || (wreck && car.clock < CarTuning.burn), left = wreck ? 1 - car.clock / CarTuning.burn : 1;
    if (draw && (car.puff -= dt) <= 0) {
      car.puff = fire ? 0.13 : wreck ? 0.3 : 0.17;
      this.world(car, wreck ? rand(-1.2, 1.6) * long : ex - 0.05 + rand(-0.2, 0.2), wreck ? 1.2 * tall : ey + 0.15, rand(-0.35, 0.35), _a);
      if (fire) fx.smoke(_a.setY(_a.y + 0.6), 0x17140f, 1.5 + rand(0, 0.7), 2.6);
      else if (wreck) fx.smoke(_a, 0x2a2826, 1.2, 2.8);
      else fx.smoke(_a, car.hp < CarTuning.hp * 0.25 ? 0x3a3a3c : 0x8b9094, 0.65 + rand(0, 0.35), 1.7);
    }
    if (!fire) return false;
    // Water on it puts out the engine before it goes up, and a burnt-out shell too. Its word is the host's.
    const wet = this.net?.guest ? undefined : (this.ctx.world?.objects as { wet?: WaterField } | undefined)?.wet;
    if (wet?.at(this.world(car, wreck ? 0 : ex, ey, 0, _a)) && (car.soaked += dt) > 0.8) {
      car.soaked = 0;
      wet.hiss(_a, 1.6);
      if (wreck) car.clock = CarTuning.burn;
      else {
        car.stage = Stage.Smoking;
        car.hp = Math.max(car.hp, CarTuning.hp * 0.2);
      }
      this.changed(car);
      return false;
    }
    this.world(car, wreck ? 0.2 : ex - 0.2, ey + 0.1, 0, _a);
    audio.fireBed?.('fire', car, _a, wreck ? 0.4 + left * 0.5 : 0.9);
    if (draw && (car.lick -= dt) <= 0) {
      // The last second shows: the fire has reached the cabin.
      const late = !wreck && car.clock < 1.6;
      car.lick = 0.035;
      for (let i = 0; i < (wreck || late ? 2 : 1); i++) {
        this.world(car, wreck || late ? rand(-1.7, 1.9) * long : ex + rand(-0.55, 0.5), wreck ? rand(0.5, 1.15) * tall : late ? rand(0.7, 1.4) * tall : ey + 0.05, rand(-0.65, 0.65), _b);
        fx.flameLick?.(_b, wreck ? 0.35 + left * 0.75 : late ? rand(0.8, 1.5) : rand(0.6, 1.05), wreck ? 0.35 + left * 0.65 : 1);
      }
    }
    if (draw && (car.lit -= dt) <= 0) {
      car.lit = 0.11;
      render.lights.flash(_a.setY(_a.y + 0.7), 0xff7a24, (wreck ? 5 + left * 9 : 16) * rand(0.75, 1.2), 9, 0.26);
    }
    if (wreck || this.net?.guest) return true;
    if (car.clock > 0) car.clock -= dt;
    if (car.clock <= 0 && this.time >= this.nextBoom) {
      this.nextBoom = this.time + CarTuning.apart;
      if (this.net) this.net.as(car.owner, () => this.explode(car, car.source)); else this.explode(car, car.source);
    }
    return true;
  }

  /** The metal that this frame's hits moved, all at once. */
  private bend(car: Car): void {
    const dents = car.dents, { top } = car.spec, { from, metal } = car.plan.crush;
    this.skin!.bend(car.live!, (rest, now) => {
      let moved = false;
      for (const { p, d, r, crush } of dents) {
        if (crush) {
          if (rest.y < from) continue;
          // Down on the sills, further under the blow, and creased.
          const near = 1 - Math.min(1, Math.hypot(rest.x - p.x, rest.z - p.z) / 3.4), fold = 0.85 + 0.15 * Math.sin(rest.x * 9.1 + rest.z * 5.3);
          now.y -= clamp((rest.y - from) / (top - from), 0, 1) * crush * (metal + near * 0.12) * fold;
          now.z += Math.sin(rest.x * 4.7 + rest.y * 3) * crush * 0.03;
          moved = true;
          continue;
        }
        const far = Math.hypot(rest.x - p.x, rest.y - p.y, rest.z - p.z);
        if (far >= r) continue;
        const f = 1 - far / r, crease = r > 0.35 ? 0.65 + 0.5 * Math.abs(Math.sin(rest.x * 7.3 + rest.y * 11.7 + rest.z * 5.1)) : 1;
        // However often it is hit there, it is still a car.
        const been = rest.distanceTo(now), room = Math.max(0, 1 - been / (r > 0.35 ? 0.3 : 0.085));
        now.addScaledVector(d, f * f * (3 - 2 * f) * crease * room);
        moved = true;
      }
      return moved;
    });
    dents.length = 0;
  }

  /** Springs, hinges and what flies. `busy` until all of it is still. */
  private swing(car: Car, dt: number): void {
    const step = Math.min(dt, 1 / 30);
    let busy = !!car.body;
    for (let i = 0; i < 4; i++) {
      const off = car.rests[i]! - car.drop[i]!;
      if (Math.abs(off) < 0.0008 && Math.abs(car.dropV[i]!) < 0.004) { car.drop[i] = car.rests[i]!; car.dropV[i] = 0; continue; }
      car.dropV[i]! += (off * 150 - car.dropV[i]! * 9) * step;
      car.drop[i] = clamp(car.drop[i]! + car.dropV[i]! * step, -0.09, 0.17);
      busy = car.dirty = true;
    }
    for (const p of car.panels) {
      if (p.body) {
        const t = p.body.translation(), r = p.body.rotation(), v = p.body.linvel();
        p.p.set(t.x, t.y, t.z); p.q.set(r.x, r.y, r.z, r.w);
        p.age += dt;
        p.still = Math.hypot(v.x, v.y, v.z) < 0.25 ? p.still + dt : 0;
        busy = car.dirty = true;
        if (p.still > 0.5 || p.age > 8 || p.p.y < -40) { this.rest(p); this.hooks.shadows(0.5); }
      } else if (p.state === P.Loose && (Math.abs(p.rests - p.open) > 0.002 || Math.abs(p.speed) > 0.01)) {
        p.speed += ((p.rests - p.open) * 60 - p.speed * 4.5) * step;
        p.open = Math.max(0, p.open + p.speed * step);
        busy = car.dirty = true;
      }
    }
    if (!busy) { car.busy = false; this.hooks.shadows(0.5); }
  }

  /** A hanging panel, in the car's frame. */
  private hung(p: Panel, out: THREE.Matrix4): THREE.Matrix4 {
    if (p.state === P.On) return out.identity();
    _r.setFromAxisAngle(p.axis, p.open);
    return out.compose(_d.copy(p.hinge).applyQuaternion(_r).negate().add(p.hinge), _r, ONE);
  }

  /** Writes its bones. */
  private pose(car: Car): void {
    car.dirty = false;
    const { bones } = this.skin!, live = car.live!, at = car.id * BONES, [fl, fr, rl, rr] = car.drop as [number, number, number, number];
    _car.compose(car.pos, car.q, ONE);
    _r.setFromAxisAngle(Z, Math.atan(((rl + rr) / 2 - (fl + fr) / 2) / (2 * car.plan.wheel.x))).multiply(_q.setFromAxisAngle(X, Math.atan(((fr + rr) / 2 - (fl + rl) / 2) / (2 * car.plan.wheel.z))));
    _car.multiply(_m.compose(_a.set(0, -(fl + fr + rl + rr) / 4, 0), _r, ONE));
    for (let b = 0; b < BONES; b++) if (b === 0 || b >= BONE.wheel) bones.set(at + b, this.gone(car, b) || (b === BONE.glow && !(car.alarm > 0 && Math.floor(car.alarm / 0.42) & 1)) ? NONE : _car);
    for (const p of car.panels) {
      if (p.state === P.Off) {
        live.box[p.bone]!.getCenter(_b);
        _m.compose(p.p, p.q, ONE).multiply(_n.makeTranslation(-_b.x, -_b.y, -_b.z));
      } else _m.multiplyMatrices(_car, this.hung(p, _n));
      bones.set(at + p.bone, _m);
      for (let i = 0; i < PANES; i++) if (car.panes[i] !== 2 && PANE_IN(i, car.spec.body) === p.bone) bones.set(at + BONE.pane + i, _m);
    }
  }

  // ---- co-op ---------------------------------------------------------------------------------------------------

  /** One car, in numbers: id, stage, panes starred, panes gone, lamps, tyres, panels, crush, alarm, moving, place, turn. */
  private row(car: Car): number[] {
    const bits = (list: readonly number[], v: number) => list.reduce((s, x, i) => (x === v ? s | (1 << i) : s), 0), at = (n: number, k: number) => Math.round(n * k) / k;
    return [car.id, car.stage, bits(car.panes, 1), bits(car.panes, 2), car.lamps, car.tyres, car.panels.reduce((s, p, i) => s | (p.state << (i * 2)), 0), Math.round(car.crush * 100),
      car.alarm > 0 ? 1 : 0, car.body ? 1 : 0, at(car.pos.x, 1e3), at(car.pos.y, 1e3), at(car.pos.z, 1e3), ...car.q.toArray().map(n => at(n as number, 1e4))].slice(0, ROW) as number[];
  }

  /** Host: every car that is not as the map built it. */
  state(): number[][] { return this.active.map(c => this.row(c)); }

  /** Guest: a car as the host has it. `quiet`: it was so before this guest came. */
  adopt(row: readonly number[], quiet = false): void {
    const car = this.cars[row[0]!];
    if (!car || row.length !== ROW || !row.every(Number.isFinite)) return;
    this.touch(car);
    const [, stage, , gone, lamps, tyres, panels, crush, alarm, moving, x, y, z, qx, qy, qz, qw] = row as number[];
    if (crush! / 100 > car.crush + 0.005) {
      const more = Math.min(1, crush! / 100) - car.crush;
      car.crush += more;
      car.dents.push({ p: new THREE.Vector3(0, car.plan.h + 0.1, 0), d: new THREE.Vector3(), r: 0, crush: more });
      if (!quiet) this.ctx.audio.play('metal_plate_destroyed', { position: car.pos, volume: 0.7 });
    }
    if (stage === Stage.Wreck && car.stage < Stage.Wreck) { if (quiet) this.gut(car, true); else this.explode(car, 'car'); }
    // Water put its engine out.
    else if (stage === Stage.Smoking && car.stage === Stage.Burning) car.stage = Stage.Smoking;
    else if (stage! > car.stage) { if (quiet) car.stage = stage!; else this.enter(car, stage!); }
    for (let i = 0; i < PANES; i++) if (gone! & (1 << i)) this.smash(car, i, undefined, quiet);
    for (let i = 0; i < 4; i++) {
      if (lamps! & (1 << i)) this.lampOut(car, i, quiet);
      if (tyres! & (1 << i)) this.puncture(car, i, 1e6, quiet);
    }
    for (const [i, p] of car.panels.entries()) {
      const want = (panels! >> (i * 2)) & 3;
      if (want === P.Loose) this.loosen(car, p, quiet);
      else if (want === P.Off) this.tear(car, p, quiet ? null : _w.set(p.hinge.x * 0.8, stage === Stage.Wreck ? 6 : 2, p.hinge.z * 3));
    }
    car.alarm = alarm ? car.alarm || 7 : 0;
    const goal = { p: new THREE.Vector3(x, y, z), q: new THREE.Quaternion(qx, qy, qz, qw).normalize() };
    if (quiet) {
      car.pos.copy(goal.p); car.q.copy(goal.q); car.goal = null;
      this.stand(car);
    } else if (moving || goal.p.distanceToSquared(car.pos) > 1e-4 || goal.q.angleTo(car.q) > 0.01) {
      if (!car.goal) this.lift(car);
      car.goal = goal;
      car.age = moving ? 0 : 1;
    } else if (!car.goal) this.stand(car);
    this.changed(car);
  }

  /** Guest: a car on the host's word, eased between two of them. */
  private follow(car: Car, dt: number): void {
    const g = car.goal!, f = 1 - Math.exp(-dt * 14);
    car.pos.lerp(g.p, f);
    car.q.slerp(g.q, f);
    car.dirty = true;
    if (!car.age || g.p.distanceToSquared(car.pos) > 4e-4) return;
    car.pos.copy(g.p); car.q.copy(g.q); car.goal = null;
    this.stand(car);
    this.hooks.shadows(0);
  }

  /** Guest: the whole street as the host has it. */
  adoptAll(rows: readonly (readonly number[])[]): void {
    this.reset();
    for (const r of rows) this.adopt(r, true);
  }

  // ---- reset ---------------------------------------------------------------------------------------------------

  /** Every car back as the map built it: place, paint, glass, colliders, nav. */
  reset(): void {
    this.pending.length = this.later.length = 0;
    this.cutThisFrame = false;
    this.unrest = -1;
    this.nextLook = this.nextBoom = this.nextTell = this.time = 0;
    if (!this.active.length) return;
    for (const car of this.active) {
      for (const p of car.panels) this.rest(p);
      if (car.body) { this.ctx.physics.world.removeRigidBody(car.body); car.body = null; }
      this.lift(car);
      car.restore?.();
      car.live = null; car.restore = null;
      this.whole(car);
      this.stand(car);
    }
    this.active.length = 0;
    this.stats.live = this.flying = 0;
    this.skin!.clear();
    this.hooks.shadows(0);
  }

  dispose(): void { this.skin?.dispose(); }
}
