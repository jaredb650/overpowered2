/**
 * Tables men throw over for cover. Standing, one is furniture like any other (world/furniture.ts): solid, shot to bits plank by plank.
 * `flip` heaves it over its far long edge. On its side its top is a wall about waist high, wood on a steel sheet: pistol and SMG rounds
 * and pellets stop in it, a rifle round goes on weaker (weapons/penetration.ts charges it as thin metal), it takes `hp` damage in all
 * and any real blast breaks it.
 *
 * It is one item of the furniture turned as it is, on its own bones: no mesh of its own, no draw. Its colliders are two boxes that are
 * there from the start, the whole table and the top on its side, and one of them is switched on. On its way over, and until nobody is
 * in the way, the second one holds nobody: whoever is there is shouldered out first.
 *
 * Nav: a table's boxes go up after the nav sample, as a divider's do, so the floor under it is on the graph and only counted as blocked
 * (`NavGraph.setBlocked`). Going over moves the block from the table's footprint to the line its top stands on. Nothing is sampled
 * again and `nav.revision` stays.
 *
 * Co-op (`net`, net/world/props.ts): only the host's soldiers throw one over, and only the host's copy is worn down by hits. A guest is
 * told of it in rows (`row`), and its table goes over the same way.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type Ctx, type FlipTable, type FlipTables } from '../core/contracts';
import { groups } from '../physics/Physics';
import type { Breakables, PropLink } from './breakables';
import type { Item, ItemKeeper, Part } from './furniture';
import type { NavGraph } from './nav';

export const FlipTuning = {
  /** Seconds from the heave to the floor. */
  fall: 0.45,
  /** Then it rocks on its edge: how far (radians) and how long, twice. */
  rock: [[0.13, 0.22], [0.035, 0.13]] as readonly (readonly [number, number])[],
  /** Damage a table on its side takes, and the share of it after which one board of the top is gone and shows the steel. */
  hp: 420, board: 0.12,
  /** What has to arrive of a blast to break it at once. */
  blast: 45,
  /** How thick the top counts for a round, metres of metal. */
  thick: 0.08,
  /** Where men stand: off the edge to throw it, behind the top and to either side of its middle once it is over. */
  grip: 0.45, behind: 0.6, apart: 0.5,
  /** A threat this near the line of its long side (radians) sees round either side of it. */
  end: (25 * Math.PI) / 180,
  /** Metres to the nearest open nav node a man's place may be. */
  onNav: 0.95,
  /** Nav is blocked this far round it: its ends, a standing one's sides, and either side of a fallen top (half a cell: it always takes a row). */
  round: 0.3, side: 0.4, line: 0.5,
  /** Metres a second a body in its way is shouldered at, at most. */
  shoulder: 4.5,
};

/** One table as a map writes it (`FurnitureSet.tables`, map/office/props.ts `flipTable`). */
export interface FlipSpec {
  /** Its place in `FurnitureSet.items`. */
  item: number;
  x: number; y: number; z: number; yaw: number;
  /** Its long side, its short side and its height; how far from its middle its feet reach along the short side. */
  w: number; d: number; h: number; foot: number;
  /** The boards of its top, by their number in the item. */
  boards: readonly number[];
}

type State = FlipTable['state'];
const STANDING = 0, DOWN = 1, BROKEN = 2;
const WHOLE = groups(CG.World, 0xffff);
/** What stops a body: the world, without the slight things that stop only rounds. */
const SOLID = groups(0xffff & ~(CG.Sturdy | CG.Hung), CG.World);
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), DOWNWARD = new THREE.Vector3(0, -1, 0);
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _h = new THREE.Vector3(), _at = new THREE.Vector3(), _shift = new THREE.Vector3();
const _q = new THREE.Quaternion(), _turn = new THREE.Quaternion();
const _hit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete' as const, collider: null as RAPIER.Collider | null };

class Table implements FlipTable, ItemKeeper {
  readonly position: THREE.Vector3;
  readonly yaw: number;
  readonly width: number;
  readonly depth: number;
  state: State = 'standing';
  readonly facing = new THREE.Vector3();
  readonly shelter: THREE.Vector3[] = [];
  readonly spots = [new THREE.Vector3(), new THREE.Vector3()];
  /** Which way it went: 1 along its own +z, -1 the other way. 0 while it stands. */
  side = 0;
  age = 0;
  hp = FlipTuning.hp;
  item!: Item;
  readonly boards = new Set<Part>();
  /** The table, and its top on its side. */
  box!: RAPIER.Collider;
  wall!: RAPIER.Collider;
  /** Something is still to happen to it: it falls, rocks, or waits for room. */
  busy = false;
  held = false;
  shed = false;
  swept = false;
  /** It has stopped moving. */
  lies = false;
  rocked = 0;
  waited = 0;
  /** What it blocks on the nav. */
  block: 'none' | 'foot' | 'line' = 'none';
  breaking = false;
  readonly turned = new THREE.Quaternion();
  readonly wallAt = new THREE.Vector3();
  readonly wallTurn = new THREE.Quaternion();

  constructor(readonly id: number, readonly spec: FlipSpec, private readonly own: Tables) {
    this.position = new THREE.Vector3(spec.x, spec.y, spec.z);
    this.yaw = spec.yaw;
    this.width = spec.w;
    this.depth = spec.d;
    this.turned.setFromAxisAngle(Y, spec.yaw);
  }

  /** From its middle, how far its top stands once it is over, to the top's face. */
  get reach(): number { return this.spec.foot + this.spec.h; }

  /** A point of the floor: `u` along the long side, `v` along the short one. */
  floor(u: number, v: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(u, 0, v).applyQuaternion(this.turned).add(this.position);
  }

  /** The other way round: x and z in its own frame, y over its floor. */
  local(p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    return out.subVectors(p, this.position).applyQuaternion(_q.copy(this.turned).invert());
  }

  struck(part: Part, amount: number, _at: THREE.Vector3, push: THREE.Vector3, blast: boolean): boolean {
    return this.own.struck(this, part, amount, push, blast);
  }

  lost(part: Part | null): void { this.own.lost(this, part); }
}

export class Tables implements FlipTables {
  readonly list: Table[];
  net: PropLink | null = null;
  readonly stats = { flips: 0, broken: 0, flipMs: 0 };
  private nav: NavGraph | null = null;
  private busy = 0;

  constructor(private readonly ctx: Ctx, specs: readonly FlipSpec[], private readonly props: Breakables) {
    this.list = specs.map((spec, id) => new Table(id, spec, this));
  }

  /** After the nav sample: the floor under a table stays on the graph. */
  attach(nav: NavGraph | null): void {
    this.nav = nav;
    const { physics } = this.ctx, { parts } = this.props;
    for (const t of this.list) {
      const { w, d, h, boards, item } = t.spec;
      t.item = parts.keep(item, t);
      for (const i of boards) t.boards.add(t.item.parts[i]!);
      t.box = physics.addStaticBox(_v.copy(t.position).setY(t.position.y + h / 2), _h.set(w / 2, h / 2, d / 2), t.turned, 'metal');
      t.item.whole.push(t.box);
      parts.own(t.box, t.item);
      t.wall = physics.addStaticBox(t.position, _h.set(w / 2, FlipTuning.thick / 2, d / 2), t.turned, 'metal');
      t.wall.setCollisionGroups(0);
      parts.own(t.wall, t.item);
      this.block(t, 'foot');
    }
  }

  // ---- where, and whether -------------------------------------------------------------------------------------

  grip(table: FlipTable, threat: THREE.Vector3, out: THREE.Vector3): boolean {
    const t = this.list[table.id];
    if (!t || t.state !== 'standing') return false;
    const p = t.local(threat, _w);
    if (Math.atan2(Math.abs(p.z), Math.abs(p.x)) < FlipTuning.end) return false;
    const side = p.z > 0 ? 1 : -1, off = t.depth / 2;
    t.floor(0, -side * (off + FlipTuning.grip), out);
    return this.stands(t, out, z => -side * z > off) && this.room(t, side) > 0;
  }

  flip(table: FlipTable, from: THREE.Vector3): boolean {
    const t = this.list[table.id];
    if (!t || t.state !== 'standing' || this.net?.guest) return false;
    const began = performance.now();
    const side = t.local(from, _w).z > 0 ? -1 : 1;
    const places = this.room(t, side);
    if (!places) return false;
    this.heave(t, side, places);
    this.stats.flipMs = performance.now() - began;
    return true;
  }

  /** True when a man fits at that floor point and there is open nav by it, on the side of the table that `beside` (its own z) says. */
  private stands(t: Table, at: THREE.Vector3, beside: (z: number) => boolean): boolean {
    // Where the table stands now is floor again once it is over.
    const { spec } = t, foot = (x: number, z: number): boolean => t.block === 'foot' && (t.local(_v.set(x, at.y, z), _v), Math.abs(_v.x) <= spec.w / 2 + FlipTuning.round && Math.abs(_v.z) <= spec.d / 2 + FlipTuning.side);
    if (this.nav && this.nav.openNear(at, FlipTuning.onNav, (x, z) => beside(t.local(_v.set(x, at.y, z), _v).z), foot) < 0) return false;
    const { R, world } = this.ctx.physics;
    return !world.intersectionWithShape({ x: at.x, y: at.y + 0.75, z: at.z }, { x: 0, y: 0, z: 0, w: 1 }, new R.Capsule(0.35, 0.24), undefined, SOLID, undefined, undefined, this.inWay(t));
  }

  private inWay(t: Table): (c: RAPIER.Collider) => boolean {
    return c => c.handle !== t.box.handle && c.handle !== t.wall.handle && !this.props.isLight(c);
  }

  /** Clear floor for the top to land on, and for at least one man behind it. Fills `spots`, those that are good first, and returns how many are. */
  private room(t: Table, side: number): number {
    const { R, world } = this.ctx.physics, { spec } = t, near = spec.d / 2 + 0.02, far = t.reach + 0.03;
    t.floor(0, side * (near + far) / 2, _at);
    if (world.intersectionWithShape({ x: _at.x, y: _at.y + spec.d / 2 + 0.05, z: _at.z }, t.turned, new R.Cuboid(spec.w / 2, spec.d / 2 - 0.05, (far - near) / 2), undefined, SOLID, undefined, undefined, this.inWay(t))) return 0;
    for (const s of [-1, 1]) {
      t.floor(s * (spec.w / 2 - 0.06), side * (t.reach - 0.02), _at).y += 0.25;
      if (!this.ctx.physics.raycastInto(_at, DOWNWARD, 0.33, CG.World, _hit)) return 0;
    }
    let n = 0;
    for (const s of [-1, 1]) {
      t.floor(s * FlipTuning.apart, side * (t.reach - FlipTuning.thick - FlipTuning.behind), _at);
      if (this.stands(t, _at, z => side * z < t.reach - FlipTuning.line)) t.spots[n++]!.copy(_at);
    }
    return n;
  }

  // ---- nav ------------------------------------------------------------------------------------------------------

  private block(t: Table, block: Table['block']): void {
    if (t.block === block) return;
    this.tally(t, t.block, false);
    t.block = block;
    this.tally(t, block, true);
  }

  private tally(t: Table, block: Table['block'], on: boolean): void {
    if (!this.nav || block === 'none') return;
    const { spec } = t, line = block === 'line';
    t.floor(0, line ? t.side * (t.reach - FlipTuning.thick / 2) : 0, _shift);
    this.nav.setBlocked(_shift.x, _shift.z, t.position.y, Math.cos(t.yaw), -Math.sin(t.yaw), spec.w / 2 + FlipTuning.round, line ? FlipTuning.line : spec.d / 2 + FlipTuning.side, on);
  }

  // ---- over it goes -----------------------------------------------------------------------------------------------

  private heave(t: Table, side: number, places: number): void {
    this.over(t, side, places);
    t.state = 'falling';
    t.busy = true;
    this.busy++;
    this.stats.flips++;
    const { audio, events } = this.ctx;
    // The legs leave the floor.
    audio.play('metal_clang', { position: t.position, pitch: 1.55, volume: 0.3, pitchJitter: 0.1 });
    audio.play('door_hinge', { position: t.position, pitch: 0.6, volume: 1.4, pitchJitter: 0.1 });
    this.tell(t);
    events.emit('table:flipped', { table: t });
  }

  /** What is true from the moment it goes, whether anybody sees it or not. */
  private over(t: Table, side: number, places: number): void {
    t.shelter.length = 0;
    for (let i = 0; i < places; i++) t.shelter.push(t.spots[i]!);
    t.side = side;
    t.facing.set(Math.sin(t.yaw) * side, 0, Math.cos(t.yaw) * side);
    t.age = t.rocked = t.waited = 0;
    t.held = t.shed = t.swept = t.lies = false;
    t.hp = FlipTuning.hp;
    for (const p of t.boards) p.hp = FlipTuning.hp * FlipTuning.board;
    t.item.oneBox = true;
    t.box.setCollisionGroups(0);
    this.block(t, 'line');
  }

  /** Turned by `angle` about its far feet, and past a quarter turn about the edge of its top, with its lowest point on the floor. */
  private pose(t: Table, angle: number): void {
    const { foot, d, h } = t.spec, s = Math.sin(angle), c = Math.cos(angle);
    let v: number, y: number;
    if (angle <= Math.PI / 2) {
      v = foot - foot * c;
      y = foot * s + Math.max(0, (d / 2 - foot) * s - h * c);
    } else {
      v = foot + h - (d / 2 * c + h * s);
      y = d / 2 * s - h * c;
    }
    _shift.set(0, y, t.side * v).applyQuaternion(t.turned);
    _turn.setFromAxisAngle(_v.copy(X).applyQuaternion(t.turned), t.side * angle);
    this.props.parts.place(t.item, t.position, _turn, _shift);
    t.wallTurn.copy(_turn).multiply(t.turned);
    t.wallAt.set(0, h - FlipTuning.thick / 2, 0).applyQuaternion(t.wallTurn).add(t.position).add(_shift);
    t.wall.setTranslation(t.wallAt);
    t.wall.setRotation(t.wallTurn);
  }

  update(dt: number): void {
    if (!this.busy || dt <= 0) return;
    for (const t of this.list) if (t.busy) this.move(t, dt);
  }

  private move(t: Table, dt: number): void {
    const { fall, rock } = FlipTuning;
    t.age += dt;
    const u = Math.min(1, t.age / fall);
    let angle = (Math.PI / 2) * (0.3 * u + 0.7 * u ** 3), rest = t.age - fall, still = rest >= 0;
    // At once, or on a slow screen the top would be past them before they moved; but a frame each, for the frame's sake.
    if (u > 0.05 && !t.shed) {
      t.shed = true;
      this.props.shed(t.item, _w.copy(t.facing).multiplyScalar(5.4).setY(1.6).clone());
    }
    if (u > 0.09 && !t.swept) {
      t.swept = true;
      this.sweep(t);
    }
    if (rest >= 0 && t.state === 'falling') this.land(t);
    if (rest >= 0) for (const [i, [far, time]] of rock.entries()) {
      if (rest < time) { angle += far * 4 * (rest / time) * (1 - rest / time); still = false; break; }
      rest -= time;
      if (t.rocked === i) {
        t.rocked++;
        // Back on its feet's edge.
        this.ctx.audio.play('metal_clang', { position: t.wallAt, pitch: 1.15 + i * 0.3, volume: 0.4 - i * 0.2, pitchJitter: 0.08 });
        if (!i) this.ctx.audio.play('door_stop', { position: t.wallAt, pitch: 0.8, volume: 0.7 });
      }
    }
    if (!t.lies) this.pose(t, angle);
    t.lies = still;
    const clear = this.clear(t, dt, Math.max(0.08, fall - t.age));
    if (clear !== t.held) {
      t.held = clear;
      t.wall.setCollisionGroups(clear ? WHOLE : 0);
    }
    if (still && t.held) this.rest(t);
  }

  private rest(t: Table): void {
    t.busy = false;
    this.busy--;
  }

  private land(t: Table): void {
    t.state = 'down';
    const { audio, fx, camera, player } = this.ctx, at = t.floor(0, t.side * t.reach, new THREE.Vector3());
    audio.play('door_kick', { position: at, pitch: 0.62, volume: 1.15, pitchJitter: 0.05 });
    audio.play('body_fall_concrete', { position: at, pitch: 0.7, volume: 0.9, pitchJitter: 0.05 });
    audio.play('metal_clang', { position: at, pitch: 0.78, volume: 0.5, pitchJitter: 0.08 });
    for (const u of [-0.36, 0, 0.36]) fx.dust?.(t.floor(u * t.width, t.side * (t.reach + 0.08), _at).setY(t.position.y + 0.05), _w.copy(t.facing).multiplyScalar(0.8).setY(0.5).normalize(), 0.5);
    if (player?.position instanceof THREE.Vector3) camera?.addTrauma?.(Math.max(0, 1 - player.position.distanceTo(at) / 6) * 0.22);
  }

  /** Chairs and plants where the top comes down are knocked out from under it. */
  private sweep(t: Table): void {
    const { w, d } = t.spec;
    this.props.sweep(at => {
      const p = t.local(at, _v);
      return Math.abs(p.y) < 1 && Math.abs(p.x) < w / 2 + 0.25 && t.side * p.z > d / 2 - 0.25 && t.side * p.z < t.reach + 0.3;
    }, _w.copy(t.facing).multiplyScalar(5.2).setY(1.6).clone());
  }

  /**
   * True when nobody is where the top is or will be. Whoever is gets shouldered along: ahead of it from in front, back behind it from
   * the men's side, and the other way if that does not free them, so nobody is shut in or thrown.
   */
  private clear(t: Table, dt: number, left: number): boolean {
    let free = true;
    const { player, enemies } = this.ctx;
    const out = (feet: THREE.Vector3, radius: number): number => {
      const p = t.local(feet, _v), z = p.z * t.side, mid = t.reach - FlipTuning.thick / 2, half = FlipTuning.thick / 2 + radius, falls = t.state === 'falling';
      if (Math.abs(p.x) > t.width / 2 + radius || p.y > (falls ? 1.2 : t.depth - 0.05) || p.y < -1.7 || z > mid + half) return 0;
      // From the edge it goes over on, everybody before it goes along. Its top passes over whoever is behind that.
      if (z < (falls ? t.depth / 2 - 0.1 : mid - half)) {
        if (falls && z > -t.depth / 2 - 0.1) free = false;
        return 0;
      }
      free = false;
      const ahead = falls || (z > mid) !== (Math.floor(t.waited / 0.7) % 2 === 1);
      const go = ahead ? mid + half + 0.03 - z : z - (mid - half - 0.03);
      return (ahead ? 1 : -1) * Math.min(FlipTuning.shoulder, Math.max(0.8, go / left));
    };
    if (player?.alive && !player.parked && player.position instanceof THREE.Vector3) {
      const speed = out(player.position, 0.42), along = speed && player.velocity ? player.velocity.dot(t.facing) : 0;
      if (speed > 0 ? along < speed : speed < 0 && along > speed) player.push(_w.copy(t.facing).multiplyScalar(speed - along));
    }
    // Told of only: each of them is moved by his own game.
    if (this.net?.remotes) for (const r of this.net.remotes.values()) if (r.char.root.visible) out(r.char.root.position, 0.42);
    // A guest's enemies are where the host has them.
    const alive = enemies?.alive;
    for (let i = 0; alive && i < alive.length; i++) {
      const e = alive[i]!, speed = out(e.position, 0.36);
      if (speed && !this.net?.guest) e.position.addScaledVector(t.facing, speed * dt);
    }
    if (t.state === 'down') t.waited = free ? 0 : t.waited + dt;
    return free;
  }

  // ---- shot to bits -----------------------------------------------------------------------------------------------

  struck(t: Table, part: Part, amount: number, push: THREE.Vector3, blast: boolean): boolean {
    if (t.state === 'standing' || t.state === 'broken') return false;
    // The host has the count. What went here is told from there.
    if (this.net?.guest) return true;
    if (blast) {
      if (amount >= FlipTuning.blast) this.smash(t, push);
      return true;
    }
    t.hp -= amount;
    if (t.hp <= 0) this.smash(t, push);
    else if (t.boards.has(part) && (part.hp -= amount) <= 0) this.props.parts.takeOff(part, push, true);
    return true;
  }

  /** A part of it went, however: shot off while it stood, burnt, or with the floor. */
  lost(t: Table, part: Part | null): void {
    if (t.breaking || t.state === 'broken') {
      if (t.state === 'broken' && !t.side) this.gone(t);
      return;
    }
    if (t.state === 'standing') {
      if (part?.spec.light) return;
      // It stands on for a while, on fewer legs, but nobody throws that over.
      t.state = 'broken';
      this.gone(t);
      return;
    }
    // One board less still leaves the steel.
    if (part && t.boards.has(part)) return;
    this.smash(t, _w.set(0, 0.6, 0).clone(), part === null);
  }

  /** Nothing solid of a table shot standing is left: its floor is free. */
  private gone(t: Table): void {
    if (!t.item.parts.some(p => p.spec.solid && this.props.parts.on(p))) this.block(t, 'none');
  }

  private smash(t: Table, push: THREE.Vector3, silent = false): void {
    if (t.breaking) return;
    t.breaking = true;
    const { audio, fx, events } = this.ctx, { parts } = this.props;
    const at = t.wallAt.clone(), away = new THREE.Vector3(push.x, 0, push.z);
    this.stats.broken++;
    if (!silent) {
      // One board thrown whole, the rest in splinters, and the frame burst apart from its middle.
      if (away.lengthSq() < 0.01) away.copy(t.facing).negate();
      away.setLength(Math.min(7, Math.max(3.4, push.length())));
      const along = _at.set(1, 0, 0).applyQuaternion(t.turned).clone(), fly = (p: Part, k: number): THREE.Vector3 =>
        _w.copy(away).multiplyScalar(k).addScaledVector(along, 2.2 * _v.subVectors(p.c, at).dot(along)).setY(1.2 + 1.3 * k).clone();
      // Head over heels the way it is pushed: a sheet left on its edge would look like cover.
      const over = new THREE.Vector3(away.z, 0, -away.x).setLength(5).addScaledVector(Y, 0.7);
      let kept = false;
      for (const p of t.boards) {
        const whole: boolean = !kept && parts.on(p);
        kept ||= whole;
        parts.takeOff(p, fly(p, 1), !whole, over);
      }
      for (const p of t.item.parts) parts.takeOff(p, fly(p, p.spec.on ? 0.75 : 0.35), false, over);
      audio.play('wood_destroyed', { position: at, pitch: 1.05, volume: 0.9 });
      audio.play('sheet_metal_destroyed', { position: at, pitch: 1.15, volume: 0.6 });
      fx.chips(at, 0xb98a58, 18);
      fx.dust?.(at, Y, 0.9);
    }
    this.finish(t);
    t.breaking = false;
    this.tell(t);
    events.emit('table:broken', { table: t });
    events.emit('world:coverGone', { position: at.setY(t.position.y) });
  }

  private finish(t: Table): void {
    t.state = 'broken';
    t.wall.setCollisionGroups(0);
    t.held = false;
    if (t.busy) this.rest(t);
    this.block(t, 'none');
  }

  // ---- as it was, and co-op ---------------------------------------------------------------------------------------

  /** Before the furniture's own reset, which puts back whatever came off. */
  private stand(t: Table): void {
    if (t.busy) this.rest(t);
    if (t.side) {
      this.props.parts.place(t.item, t.position, _turn.identity(), _shift.set(0, 0, 0));
      t.wall.setCollisionGroups(0);
      t.box.setCollisionGroups(WHOLE);
    }
    this.block(t, 'foot');
    t.item.oneBox = t.held = false;
    t.state = 'standing';
    t.side = 0;
    t.shelter.length = 0;
    t.facing.set(0, 0, 0);
  }

  reset(): void {
    for (const t of this.list) this.stand(t);
    this.stats.flips = this.stats.broken = 0;
  }

  /** Its number, which way it went (1, or 2 for the other), and whether it lies there or is gone. */
  private row(t: Table): number[] {
    return [t.id, t.side > 0 ? 1 : 2, t.state === 'broken' ? BROKEN : t.side ? DOWN : STANDING];
  }

  private tell(t: Table): void {
    if (this.net && !this.net.guest) this.net.tables?.([this.row(t)]);
  }

  /** Host: every table that went over. One shot to bits where it stood is told with the furniture's parts. */
  state(): number[][] {
    return this.list.filter(t => t.side).map(t => this.row(t));
  }

  /** Guest: the host's word on one table, seen now. */
  adopt(row: readonly number[]): void {
    const t = this.list[row[0]!];
    if (!t || row.length !== 3) return;
    const side = row[1] === 1 ? 1 : -1;
    if (!t.side) {
      if (t.state === 'broken') return;
      if (row[2] === DOWN) return this.heave(t, side, this.room(t, side));
      this.lay(t, side);
    }
    if (row[2] === BROKEN && t.state !== 'broken') this.smash(t, _w.copy(t.facing).multiplyScalar(-1.5).setY(1).clone());
  }

  /** Guest: all of them as the host has them, without a sound. Before the furniture's own `adopt`. */
  adoptAll(rows: readonly (readonly number[])[]): void {
    const by = new Map(rows.map(r => [r[0]!, r]));
    for (const t of this.list) {
      const row = by.get(t.id);
      if (!row) { if (t.side || t.state === 'broken') this.stand(t); continue; }
      const side = row[1] === 1 ? 1 : -1, broken = row[2] === BROKEN;
      if (t.side === side && (t.state === 'broken') === broken) continue;
      if (t.side || t.state === 'broken') this.stand(t);
      this.lay(t, side);
      if (broken) this.finish(t);
    }
  }

  /** On its side, as if it had been for a while. */
  private lay(t: Table, side: number): void {
    this.over(t, side, this.room(t, side));
    t.state = 'down';
    t.shed = t.swept = true;
    t.rocked = FlipTuning.rock.length;
    t.age = 100;
    this.pose(t, Math.PI / 2);
    t.busy = true;
    this.busy++;
  }
}
