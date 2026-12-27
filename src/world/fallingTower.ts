/**
 * The tower over a framed building comes down (docs/notes/world.md, "The Office comes apart"). It stands as storeys of real members.
 * When one storey has too little left to carry the rest (structuralFrame.ts, `towerBreak`), everything above it is lifted out of the
 * map as it is, storey by storey, and goes over: it leans over its edge with the groans of its frame while its windows burst from the
 * foot up and its lights go; its foot is crushed; and it falls, bending at every floor line. Each storey that meets something bursts
 * there into its own columns, floors and cladding, glass, paper and dust, and breaks what it hit.
 *
 * It moves by its own few lines of mechanics, not by the physics engine: a body of fifty metres would push the whole map about.
 */
import * as THREE from 'three';
import { clamp, smoothstep } from '../core/math';
import type { DestructionManager, StructuralCluster, StructuralNode, StructuralNodeSpec } from './destruction';
import type { FramedBuilding } from './framedBuilding';
import { ofTower, type TowerSpec } from './structuralFrame';
import { noise, stressFracture, stressPlan, type FracturePiece } from './structuralFracture';
import type { SkinPart, StructuralSkin } from './structuralSkin';

/** 1/s²: how readily it topples, and the gravity of the fall. */
const TOPPLE = 0.62;
const GRAVITY = 11;
/** Radians it leans before its foot gives way. */
const SNAP = 0.3;
/** Pieces of one storey that fly as bodies, and the members they are cut from. The rest of it goes straight to rubble. */
const FLYING = 14;
const CRACKED = 7;
/** Of those pieces, made in one frame. The dust hides that the last ones come a moment late. */
const THROWN = 4;
/** Cubic metres of rubble a storey leaves. */
const HEAP = 24;
/** Power and reach of a storey's landing against the building under it. */
const LANDING = 330;
const REACH = 7.5;
/** Seconds between shadow redraws while it moves: its shadow lies over half the map, haze included. */
const RECAST = 0.1;
/** Radians its top lags behind its foot as it falls, for each radian a second it turns; and the most of that. */
const LAG = 0.42, BENT = 0.34;
/** Storeys whose colliders go in one frame once it has broken loose. */
const FREED = 2;

interface Panel { spec: StructuralNodeSpec & { pos: THREE.Vector3; half: THREE.Vector3 }; parts: SkinPart[]; at: THREE.Vector3; cells: FracturePiece[] | null; skins: SkinPart[][] }
/** `y` is its floor over the foot of the block, `h` its height; its mesh stands on the middle of that floor. */
interface Storey { index: number; y: number; h: number; nodes: StructuralNode[]; panels: Panel[]; mesh: THREE.Mesh; up: boolean; twist: THREE.Vector2 }

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _at = new THREE.Vector3(), _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** A member's own triangles where they stood, from a point of the block's. */
function placed(p: SkinPart, by: THREE.Vector3, turn: THREE.Quaternion): SkinPart {
  const flat = Math.abs(turn.w) > 0.99999, at = p.p.slice(), n = flat ? p.n : p.n.slice();
  for (let i = 0; i < at.length; i += 3) {
    _v.fromArray(at, i);
    if (!flat) { _v.applyQuaternion(turn); _w.fromArray(n, i).applyQuaternion(turn).toArray(n, i); }
    _v.add(by).toArray(at, i);
  }
  return { ...p, p: at, n };
}

export class FallingTower {
  private readonly root = new THREE.Group();
  private readonly storeys: Storey[] = [];
  /** Members still to be lifted out of the map, by storey, from the foot up. */
  private readonly waiting: StructuralNode[][] = [];
  /** The middle of its foot, half its outline, and its height. */
  private readonly foot = new THREE.Vector3();
  private readonly half = new THREE.Vector3();
  private readonly tall: number;
  /** The way it goes, the edge it goes over, and the axis it turns about. */
  private readonly way = new THREE.Vector3();
  private readonly hinge = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  /** From that edge to the middle of its foot, as it stood. */
  private readonly arm = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();
  /** How far over it may lie: its top stays inside the map. */
  private lay = 1.45;
  private angle = 0.004;
  private spin = 0.012;
  private bend = 0;
  private snapped = false;
  private snapAt = SNAP;
  private fallen = 0;
  private freed = 0;
  private emptied = 0;
  private clock = 0;
  private groanIn = 0;
  private crackIn = 0;
  private cracked = 0;
  private readonly flights: (() => void)[] = [];
  /** Furniture under a landing, a patch a frame: breaking it is the dearest thing here. */
  private readonly crushes: THREE.Vector3[] = [];

  /** `level` is the floor it breaks loose at; `away` the side with the least left under it; `push` what a blast adds, rad/s. */
  constructor(
    private readonly host: DestructionManager, private readonly frame: FramedBuilding, private readonly cluster: StructuralCluster,
    private readonly skin: StructuralSkin, private readonly tower: TowerSpec, private readonly level: number, away: { x: number; z: number }, push: number,
  ) {
    const { x0, x1, z0, z1, levels } = tower, top = levels[levels.length - 1]!;
    this.foot.set((x0 + x1) / 2, levels[level]!, (z0 + z1) / 2);
    this.half.set((x1 - x0) / 2, 0, (z1 - z0) / 2);
    this.tall = Math.max(4, top - levels[level]!);
    this.way.set(away.x, 0, away.z);
    if (this.way.lengthSq() < 1e-4) this.way.set(0, 0, 1);
    this.way.normalize();
    const { way, half } = this, out = half.x * Math.abs(way.x) + half.z * Math.abs(way.z);
    this.hinge.copy(this.foot).addScaledVector(way, out);
    this.axis.set(way.z, 0, -way.x);
    this.arm.subVectors(this.foot, this.hinge);
    this.spin += push;
    // Near the edge of the map it goes down more upright, so its top comes to earth inside.
    const bounds = host.ctx.world?.bounds;
    let room = 60;
    if (bounds) {
      if (Math.abs(way.x) > 0.05) room = Math.min(room, ((way.x > 0 ? bounds.max.x : bounds.min.x) - this.hinge.x) / way.x);
      if (Math.abs(way.z) > 0.05) room = Math.min(room, ((way.z > 0 ? bounds.max.z : bounds.min.z) - this.hinge.z) / way.z);
    }
    this.snapAt = Math.min(SNAP, Math.asin(clamp((room * 0.5) / this.tall, 0.08, 1)));
    this.lay = Math.min(1.45, Math.asin(clamp((room * 0.92) / this.tall, 0.12, 1)));
    for (let k = level; k < levels.length; k++) this.waiting.push([]);
    for (const n of cluster.nodes) {
      if (n.state !== 'intact' || !ofTower(tower, n, level)) continue;
      let k = level;
      while (k + 1 < levels.length && n.basePos.y > levels[k + 1]! - 0.5) k++;
      this.waiting[k - level]!.push(n);
    }
    this.root.position.copy(this.foot);
    host.root.add(this.root);
    this.groan(1);
  }

  /** Off the ground still. */
  get up(): boolean { return this.waiting.length > 0 || this.freed < this.storeys.length || this.flights.length > 0 || this.crushes.length > 0 || this.storeys.some(s => s.up); }

  /** Takes one storey out of the map and into a mesh of its own. */
  private lift(nodes: StructuralNode[]): void {
    const { host, tower: t, level } = this, index = this.storeys.length, k = level + index, y = t.levels[k]! - this.foot.y, h = (t.levels[k + 1] ?? t.levels[k]! + 4) - t.levels[k]!;
    const all: SkinPart[] = [], panels: Panel[] = [], base = new THREE.Vector3(this.foot.x, t.levels[k]!, this.foot.z);
    for (const n of nodes) {
      const at = n.basePos.clone().sub(base), parts = host.lift(n);
      for (const p of parts) all.push(placed(p, at, n.baseQuat));
      if (n.isFractureCell || n.materialClass !== 'concrete' || Math.abs(n.baseQuat.w) < 0.9999) continue;
      const spec = { ...n.spec, id: `${n.id}/f`, pos: at.clone(), half: n.half.clone(), holds: undefined, anchored: false } as Panel['spec'];
      if (stressPlan(spec, spec.half)) panels.push({ spec, parts, at, cells: null, skins: [] });
    }
    // A few of them come down as pieces that can be told apart, the biggest first; the rest is rubble and dust.
    panels.sort((a, b) => area(b.spec.half) * (0.6 + noise(index, area(b.spec.half) * 7 + b.at.x)) - area(a.spec.half) * (0.6 + noise(index, area(a.spec.half) * 7 + a.at.x)));
    panels.length = Math.min(panels.length, CRACKED);
    const mesh = this.skin.body(all, 7);
    mesh.castShadow = mesh.receiveShadow = mesh.userData.staticShadow = true;
    mesh.frustumCulled = false;
    this.root.add(mesh);
    this.storeys.push({ index, y, h, nodes, panels, mesh, up: true, twist: new THREE.Vector2(noise(index, 41) - 0.5, noise(index, 43) - 0.5) });
    host.refresh();
  }

  /** Cracks one member ahead of time. */
  private crack(): void {
    let n = this.cracked;
    for (const s of this.storeys) {
      if (n >= s.panels.length) { n -= s.panels.length; continue; }
      this.cracked++;
      this.cellsOf(s.panels[n]!);
      return;
    }
  }

  private cellsOf(p: Panel): FracturePiece[] {
    if (p.cells) return p.cells;
    const { half } = p.spec, plan = { ...stressPlan(p.spec, half)!, cols: clamp(Math.round(Math.max(half.x, half.z, half.y) * 1.1), 2, 5) }, seed = Math.round(p.at.y * 13 + p.at.x * 7 + p.at.z * 3);
    const hit = new THREE.Vector3((noise(seed, 1) - 0.5) * half.x, (noise(seed, 2) - 0.5) * half.y, (noise(seed, 3) - 0.5) * half.z);
    p.cells = stressFracture(p.spec, half, plan, hit, 'concrete');
    p.skins = this.skin.deal(p.parts, p.cells, half.getComponent(plan.nAxis), 'concrete', true);
    return p.cells;
  }

  /** Puts every storey on the one below it, each a little behind it in the turn. */
  private pose(): void {
    const n = this.storeys.length, wild = this.snapped ? smoothstep(0, 1.6, this.fallen) : 0;
    _at.set(0, 0, 0);
    let y = 0;
    for (const s of this.storeys) {
      // What stood between this floor and the last goes with the bend of the last.
      _v.set(0, s.y - y, 0).applyQuaternion(_q);
      if (s.index) _at.add(_v);
      y = s.y;
      _q.setFromAxisAngle(this.axis, -this.bend * ((s.index + 1) / n) ** 1.5 + s.twist.x * 0.09 * wild);
      if (wild) _q.multiply(_p.setFromAxisAngle(UP, s.twist.y * 0.12 * wild));
      s.mesh.position.copy(_at);
      s.mesh.quaternion.copy(_q);
    }
    _q.identity();
  }

  update(dt: number): void {
    const patch = this.crushes.shift();
    if (patch) this.host.crushProps(patch, REACH * 0.6, 420);
    else for (let i = 0; i < THROWN && this.flights.length; i++) this.flights.shift()!();
    if (!this.up) return;
    this.host.recastShadows(RECAST);
    this.clock += dt;
    if (this.waiting.length) { this.lift(this.waiting.shift()!); this.pose(); this.strain(dt); return; }
    this.crack();
    this.empty();
    if (!this.snapped) {
      this.spin += TOPPLE * Math.sin(this.angle) * dt;
      this.angle += this.spin * dt;
      this.bend = Math.min(BENT * 0.3, this.spin * LAG * 0.4);
      const shake = Math.min(1, this.angle * 9) * 0.03;
      this.root.quaternion.setFromAxisAngle(this.axis, this.angle);
      this.root.position.copy(this.arm).applyQuaternion(this.root.quaternion).add(this.hinge);
      this.root.position.x += Math.sin(this.clock * 41) * shake;
      this.root.position.z += Math.cos(this.clock * 37) * shake;
      this.pose();
      this.strain(dt);
      if (this.angle >= this.snapAt) this.snap();
      return;
    }
    this.release();
    this.fallen += dt;
    // Its foot sinks into what it crushes while the rest of it goes on over, the top last of all.
    this.velocity.y -= GRAVITY * dt;
    this.hinge.addScaledVector(this.velocity, dt);
    this.spin = this.angle < this.lay ? this.spin + TOPPLE * Math.sin(this.angle) * dt : 0;
    this.angle += this.spin * dt;
    this.bend += (Math.min(BENT, this.spin * LAG) - this.bend) * Math.min(1, dt * 2.5);
    this.root.quaternion.setFromAxisAngle(this.axis, this.angle);
    this.root.position.copy(this.arm).applyQuaternion(this.root.quaternion).add(this.hinge);
    this.pose();
    this.root.updateMatrixWorld(true);
    // One storey a frame: whichever reaches something first.
    let deepest: Storey | null = null, most = 0;
    for (const s of this.storeys) {
      if (!s.up) continue;
      this.lowest(s, _at);
      const floor = _at.y < -1 ? 0 : this.frame.floorUnder(_at) ?? 0, d = floor + 0.4 - _at.y;
      if (d > most) { most = d; deepest = s; _w.copy(_at).setY(Math.max(floor, 0)); }
    }
    if (deepest) this.burst(deepest, _w.clone());
  }

  private groan(volume: number): void {
    this.host.ctx.audio?.play?.('metal_groan', { position: this.hinge, volume, pitch: 0.36 + clamp(this.angle / this.snapAt, 0, 1) * 0.16, pitchJitter: 0.08 });
  }

  /**
   * Its rooms are cleared from the foot up as it starts to go, a storey every few frames: the windows burst, the lights go, and what
   * was in them is out in the dust. Nobody sees a desk stay behind.
   */
  private empty(): void {
    const s = this.storeys[this.emptied];
    if (!s || this.clock < 0.35 + this.emptied * 0.09) return;
    this.emptied++;
    const { tower: t, host } = this, y = this.foot.y + s.y;
    host.clearOut(new THREE.Box3(new THREE.Vector3(t.x0 - 1.6, y - 0.3, t.z0 - 1.6), new THREE.Vector3(t.x1 + 1.6, y + s.h - 0.3, t.z1 + 2.8)));
    this.windows(s, 5);
  }

  /** Glass out of one storey, over all four faces of it, with paper after it. */
  private windows(s: Storey, count: number): void {
    const { fx, audio } = this.host.ctx, { half } = this;
    s.mesh.updateWorldMatrix(true, false);
    s.mesh.getWorldQuaternion(_q);
    for (let i = 0; i < count; i++) {
      const u = (noise(s.index, i * 5 + count) - 0.5) * 1.8, side = i % 4;
      _w.set(side < 2 ? 0 : side === 2 ? 1 : -1, 0, side < 2 ? (side ? -1 : 1) : 0);
      _v.set(side < 2 ? u * half.x : _w.x * (half.x + 0.3), s.h * 0.5, side < 2 ? _w.z * (half.z + 0.3) : u * half.z).applyMatrix4(s.mesh.matrixWorld);
      _w.applyQuaternion(_q);
      fx?.glassBreak?.(_v, side < 2 ? _q : _p.copy(_q).multiply(SIDEWAYS), PANE);
      if (i % 2 === 0) fx?.paper?.(_v, _w.multiplyScalar(5 + 3 * noise(s.index, i)), 9, 'sheet', undefined, 1.4);
    }
    audio?.play?.('glass_break', { position: _v, volume: 1, pitch: 0.7 + 0.3 * noise(s.index, 9) });
    _q.identity();
  }

  /** Groans, dust from the foot, cladding that comes off the side it leans to. */
  private strain(dt: number): void {
    const { ctx } = this.host, strain = clamp(this.angle / this.snapAt, 0, 1);
    if ((this.groanIn -= dt) <= 0) {
      this.groanIn = 1.15 - strain * 0.6;
      this.groan(0.8 + strain * 0.5);
      this.shake(0.16 + strain * 0.2, 70);
    }
    if ((this.crackIn -= dt) > 0) return;
    this.crackIn = 0.2 - strain * 0.13;
    const n = Math.floor(this.clock * 31), side = noise(n, 1) < 0.7 ? 1 : -1, along = (noise(n, 2) - 0.5) * 1.8;
    // Along the foot, on the side it goes over.
    _v.set(this.axis.x * along * this.half.x, 0, this.axis.z * along * this.half.z).add(this.hinge);
    ctx.fx?.dust?.(_v, UP, 1.6 + strain * 2);
    if (strain > 0.25) ctx.fx?.smoke?.(_v, 0x9a9184, 3 + strain * 4, 2.4);
    const s = this.storeys[Math.floor(noise(n, 3) * this.storeys.length)];
    if (s && strain > 0.1) {
      _v.set(this.way.x * this.half.x * side * 1.03 + this.axis.x * along * 0.9 * this.half.x, s.h * noise(n, 5), this.way.z * this.half.z * side * 1.03 + this.axis.z * along * 0.9 * this.half.z).applyMatrix4(s.mesh.matrixWorld);
      this.host.splinters.spawnBurst(_v, _w.copy(this.way).multiplyScalar(side), 'concrete', 5, 0x4a5262, 5);
      ctx.fx?.dust?.(_v, this.way, 1.4);
      if (n % 3 === 0) ctx.fx?.paper?.(_v, _w.copy(this.way).multiplyScalar(side * 3), 5, 'sheet', undefined, 0.8);
    }
    if (n % 3 === 0) ctx.audio?.play?.('concrete_crumble', { position: this.hinge, volume: 0.5 + strain * 0.5, pitch: 0.7, pitchJitter: 0.15 });
  }

  /** Its foot goes: from here it falls. */
  private snap(): void {
    this.snapped = true;
    while (this.emptied < this.storeys.length) { this.clock = Infinity; this.empty(); }
    this.clock = 10;
    this.velocity.copy(this.way).setY(-1.5);
    this.host.ctx.audio?.play?.('concrete_destroyed', { position: this.hinge, volume: 1.2, pitch: 0.6 });
    this.shake(0.5, 110);
  }

  /** The floors go from under whoever is still on them, a couple of storeys a frame, the lowest first. */
  private release(): void {
    for (let i = 0; i < FREED && this.freed < this.storeys.length; i++) for (const n of this.storeys[this.freed++]!.nodes) {
      this.host.free(this.cluster, n);
      n.state = 'gone';
    }
  }

  private lowest(s: Storey, out: THREE.Vector3): void {
    out.set(0, Infinity, 0);
    for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [0, s.h]) {
      _v.set(x * this.half.x, y, z * this.half.z).applyMatrix4(s.mesh.matrixWorld);
      if (_v.y < out.y) out.copy(_v);
    }
  }

  private burst(s: Storey, at: THREE.Vector3): void {
    s.up = false;
    const { host, frame, root } = this, { ctx } = host, seed = s.index * 97 + 5;
    let flying = Math.min(FLYING, frame.room - this.flights.length);
    const world = s.mesh.matrixWorld.clone(), turn = s.mesh.getWorldQuaternion(new THREE.Quaternion());
    const middle = _at.set(0, s.h / 2, 0).applyMatrix4(world);
    // What it comes down with: its foot's speed, and its own about the foot.
    const speed = _s.subVectors(middle, this.hinge).cross(this.axis).multiplyScalar(-this.spin).add(this.velocity);
    const count = s.panels.reduce((n, p) => n + this.cellsOf(p).length, 0) || 1, share = flying / count;
    for (const p of s.panels) p.cells!.forEach((cell, k) => {
      if (flying <= 0 || noise(seed + k * 7, p.at.x * 3 + p.at.z + p.at.y) > share * 1.3) return;
      flying--;
      const where = cell.localOffset.clone().add(p.at).applyMatrix4(world), { spin } = this;
      where.y = Math.max(where.y, at.y + 0.6);
      // On with the fall, slowed by what it struck, and out from the middle of the storey.
      _w.set(p.at.x, 0, p.at.z).applyQuaternion(turn).setY(0);
      const l = _w.length() || 1, out = 2.5 + noise(seed, k + 11) * 5;
      const go = { x: speed.x * 0.45 + (_w.x / l) * out, y: Math.max(speed.y * 0.3, -6) + noise(seed, k + 17) * 4, z: speed.z * 0.45 + (_w.z / l) * out };
      this.flights.push(() => {
        const piece = host.loose(this.cluster, p.spec, cell, p.skins[k]!, where, turn.clone());
        piece.setLinvel(go, true);
        piece.setAngvel({ x: (noise(seed, k + 23) - 0.5) * 4 + this.axis.x * spin, y: (noise(seed, k + 29) - 0.5) * 3, z: (noise(seed, k + 31) - 0.5) * 4 + this.axis.z * spin }, true);
      });
    });
    this.windows(s, 4);
    root.remove(s.mesh);
    s.mesh.geometry.dispose();
    // Its foot in the rubble takes some of the speed out of the rest.
    this.velocity.y *= 0.88;
    middle.set((middle.x + at.x) / 2, at.y, (middle.z + at.z) / 2);
    frame.strike(middle, REACH, LANDING, 0);
    frame.heap(middle, HEAP, Math.max(this.half.x, this.half.z) * 0.8);
    frame.hurt(middle, REACH + 1.5, 70);
    for (const side of [-0.6, 0, 0.6]) this.crushes.push(middle.clone().addScaledVector(this.axis, side * REACH));
    const fall = clamp(-speed.y / 16, 0.5, 1.4);
    // A column standing over it, and the front that rolls out from under it (FramedBuilding.cloud).
    for (let i = 0; i < 7; i++) {
      const a = (i / 7 + noise(seed, i) * 0.4) * 6.283, r = 1 + noise(seed, i + 40) * 8;
      _v.set(middle.x + Math.cos(a) * r, middle.y + 1.5 + noise(seed, i + 50) * (4 + fall * 5), middle.z + Math.sin(a) * r);
      ctx.fx?.smoke?.(_v, i % 3 ? 0xa79e90 : 0x857d72, 6 + fall * 3 + noise(seed, i + 65) * 3, 5 + noise(seed, i + 60) * 4);
    }
    frame.cloud(middle, seed);
    ctx.fx?.dust?.(middle, UP, 6);
    ctx.fx?.sparks?.(middle, UP, 16, 0xaadcff);
    host.splinters.spawnBurst(middle, UP, 'concrete', 14, 0xa39c90, 13);
    host.splinters.spawnBurst(middle, UP, 'metal', 6, 0x59616c, 14);
    host.splinters.spawnBurst(middle, UP, 'wood', 6, 0xb98a58, 11);
    ctx.audio?.play?.('concrete_destroyed', { position: middle, volume: 1 + fall * 0.4, pitch: 0.62 + noise(seed, 70) * 0.16 });
    ctx.physics.radialImpulse?.(middle, 9, 16 * fall);
    this.shake(0.55 * fall, 90);
    if (!this.storeys.some(o => o.up)) this.root.removeFromParent();
  }

  private shake(trauma: number, far: number): void {
    const { player, camera } = this.host.ctx;
    if (player?.position instanceof THREE.Vector3) camera?.addTrauma?.(trauma * clamp(1.15 - player.position.distanceTo(this.hinge) / far, 0, 1));
  }

  clear(): void {
    for (const s of this.storeys) if (s.up) s.mesh.geometry.dispose();
    this.storeys.length = this.flights.length = this.crushes.length = this.waiting.length = 0;
    this.root.removeFromParent();
  }
}

const area = (h: THREE.Vector3): number => Math.max(h.x * h.y, h.y * h.z, h.x * h.z);
const PANE = new THREE.Vector3(1.6, 1.35, 0.03);
const SIDEWAYS = new THREE.Quaternion().setFromAxisAngle(UP, Math.PI / 2);
