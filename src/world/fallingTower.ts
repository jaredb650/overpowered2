/**
 * A tall block over a framed building comes down (docs/notes/world.md, "The Office comes apart"). While it stands it is one member
 * with one collider. When too little is left under it, it leans over its edge with the groans of its frame, its foot is crushed, and
 * it falls: every storey that meets something bursts there into torn pieces of facade and floor, and breaks what it hit.
 *
 * It moves by its own few lines of mechanics, not by the physics engine: a body of fifty metres would push the whole map about.
 */
import * as THREE from 'three';
import { clamp } from '../core/math';
import type { DestructionManager, StructuralCluster, StructuralNode, StructuralNodeSpec } from './destruction';
import type { FramedBuilding } from './framedBuilding';
import { noise, stressFracture, stressPlan, type FracturePiece } from './structuralFracture';
import { plate } from './rubbleSlabs';
import { STOREYS, shifted, type SkinPart, type StructuralSkin } from './structuralSkin';

/** 1/s²: how readily it topples, and the gravity of the fall. */
const TOPPLE = 0.62;
const GRAVITY = 11;
/** Radians it leans before its foot gives way. */
const SNAP = 0.3;
/** Pieces of one storey that fly as bodies. The rest of it goes straight to rubble. */
const FLYING = 15;
/** Of those, made in one frame. The dust hides that the last ones come a moment late. */
const THROWN = 4;
/** Cubic metres of rubble a storey leaves. */
const HEAP = 34;
/** Power and reach of a storey's landing against the building under it. */
const LANDING = 430;
const REACH = 7.5;
/** Seconds between shadow redraws while it moves: its shadow lies over half the map, haze included. */
const RECAST = 0.1;

interface Panel { spec: StructuralNodeSpec & { pos: THREE.Vector3; half: THREE.Vector3 }; parts: SkinPart[]; cells: FracturePiece[] | null; skins: SkinPart[][] }
interface Storey { index: number; y0: number; y1: number; panels: Panel[]; mesh: THREE.Mesh; up: boolean }

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _at = new THREE.Vector3(), _s = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class FallingTower {
  private readonly root = new THREE.Group();
  private readonly storeys: Storey[] = [];
  private readonly centre = new THREE.Vector3();
  private readonly half = new THREE.Vector3();
  /** The way it goes, the edge it goes over, and the axis it turns about. */
  private readonly way = new THREE.Vector3();
  private readonly hinge = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  /** From that edge to its middle, as it stood. */
  private readonly arm = new THREE.Vector3();
  /** Of its foot, and how far over it may lie: its top stays inside the map. */
  private readonly velocity = new THREE.Vector3();
  private lay = 1.45;
  private angle = 0.004;
  private spin = 0.012;
  private snapped = false;
  private snapAt = SNAP;
  private clock = 0;
  private groanIn = 0;
  private crackIn = 0;
  private cracked = 0;
  private readonly flights: (() => void)[] = [];
  /** Furniture under a landing, a patch a frame: breaking it is the dearest thing here. */
  private readonly crushes: THREE.Vector3[] = [];

  /** `away` is the side with the least left under it; `push` is what a blast adds, rad/s. */
  constructor(
    private readonly host: DestructionManager, private readonly frame: FramedBuilding, private readonly cluster: StructuralCluster,
    private readonly skin: StructuralSkin, private readonly node: StructuralNode, away: { x: number; z: number }, push: number,
  ) {
    this.centre.copy(node.basePos);
    this.half.copy(node.half);
    this.way.set(away.x, 0, away.z);
    if (this.way.lengthSq() < 1e-4) this.way.set(0, 0, 1);
    this.way.normalize();
    const { way, half } = this, out = half.x * Math.abs(way.x) + half.z * Math.abs(way.z);
    this.hinge.copy(this.centre).addScaledVector(way, out).setY(this.centre.y - half.y);
    this.axis.set(way.z, 0, -way.x);
    this.arm.subVectors(this.centre, this.hinge);
    this.spin += push;
    // Near the edge of the map it goes down more upright, so its top comes to earth inside.
    const bounds = host.ctx.world?.bounds, tall = half.y * 2;
    let room = 60;
    if (bounds) {
      if (Math.abs(way.x) > 0.05) room = Math.min(room, ((way.x > 0 ? bounds.max.x : bounds.min.x) - this.hinge.x) / way.x);
      if (Math.abs(way.z) > 0.05) room = Math.min(room, ((way.z > 0 ? bounds.max.z : bounds.min.z) - this.hinge.z) / way.z);
    }
    this.snapAt = Math.min(SNAP, Math.asin(clamp((room * 0.5) / tall, 0.08, 1)));
    this.lay = Math.min(1.45, Math.asin(clamp((room * 0.92) / tall, 0.12, 1)));
    this.divide(skin.take(node.id));
    this.root.matrixAutoUpdate = true;
    this.root.position.copy(this.centre);
    host.root.add(this.root);
  }

  /** Off the ground still. */
  get up(): boolean { return this.flights.length > 0 || this.crushes.length > 0 || this.storeys.some(s => s.up); }

  /** The block's own surface dealt out to storeys and their four sides, with the floors inside that nobody had seen. */
  private divide(parts: readonly SkinPart[]): void {
    const { half: h } = this, cuts = storeysOf(this.centre.y, h.y).map(y => y - this.centre.y);
    for (let i = 0; i + 1 < cuts.length; i++) {
      const y0 = cuts[i]!, y1 = cuts[i + 1]!, mid = (y0 + y1) / 2, hy = (y1 - y0) / 2, T = 0.16;
      const panel = (name: string, kind: 'wall' | 'slab', at: THREE.Vector3, size: THREE.Vector3): Panel => ({
        spec: {
          id: `${this.node.id}/${i}${name}`, pos: at, half: size, kind, mat: 'concrete', color: [0.6, 0.6, 0.62], hp: 60, tier: 2,
          structuralMaterial: 'masonry', supportRole: 'infill', materialClass: 'concrete', anchored: false,
        },
        parts: [], cells: null, skins: [],
      });
      const sides = [
        panel('s', 'wall', new THREE.Vector3(0, mid, h.z - T), new THREE.Vector3(h.x, hy, T)),
        panel('n', 'wall', new THREE.Vector3(0, mid, T - h.z), new THREE.Vector3(h.x, hy, T)),
        panel('e', 'wall', new THREE.Vector3(h.x - T, mid, 0), new THREE.Vector3(T, hy, h.z)),
        panel('w', 'wall', new THREE.Vector3(T - h.x, mid, 0), new THREE.Vector3(T, hy, h.z)),
      ];
      const floors = [y0 + 0.17, (y0 + y1) / 2].map((y, k) =>
        panel(`f${k}`, 'slab', new THREE.Vector3(0, y, 0), new THREE.Vector3(h.x - 0.4, 0.16, h.z - 0.4)));
      // Which side a triangle belongs to: the face its middle is nearest.
      for (const p of parts) {
        const lists: number[][] = [[], [], [], []];
        for (let t = 0; t < p.idx.length; t += 3) {
          const a = p.idx[t]! * 3, b = p.idx[t + 1]! * 3, c = p.idx[t + 2]! * 3;
          const y = (p.p[a + 1]! + p.p[b + 1]! + p.p[c + 1]!) / 3;
          if ((y < y0 && i > 0) || (y >= y1 && i + 2 < cuts.length)) continue;
          const x = (p.p[a]! + p.p[b]! + p.p[c]!) / 3, z = (p.p[a + 2]! + p.p[b + 2]! + p.p[c + 2]!) / 3;
          const d = [Math.abs(h.z - z), Math.abs(h.z + z), Math.abs(h.x - x), Math.abs(h.x + x)];
          lists[d.indexOf(Math.min(...d))]!.push(p.idx[t]!, p.idx[t + 1]!, p.idx[t + 2]!);
        }
        lists.forEach((idx, k) => { if (idx.length) sides[k]!.parts.push(pick(p, idx, sides[k]!.spec.pos)); });
      }
      for (const s of sides) {
        const n = s.spec.half.x === T ? 0 : 2;
        s.parts.push(plate(s.spec.half, n, -Math.sign(s.spec.pos.getComponent(n)), 'concrete', 118));
      }
      for (const f of floors) f.parts.push(plate(f.spec.half, 1, 1, 'concrete', 104), plate(f.spec.half, 1, -1, 'concrete', 84));
      const panels = [...sides, ...floors];
      const mesh = this.skin.body(panels.flatMap(p => p.parts.map(q => shifted(q, p.spec.pos))), 6);
      mesh.castShadow = mesh.receiveShadow = mesh.userData.staticShadow = true;
      mesh.frustumCulled = false;
      this.root.add(mesh);
      this.storeys.push({ index: i, y0, y1, panels, mesh, up: true });
    }
  }

  /** Cracks one panel ahead of time. False when there is none left to do. */
  private crack(): boolean {
    let n = this.cracked;
    for (const s of this.storeys) {
      if (n >= s.panels.length) { n -= s.panels.length; continue; }
      this.cracked++;
      this.cellsOf(s.panels[n]!);
      return true;
    }
    return false;
  }

  private cellsOf(p: Panel): FracturePiece[] {
    if (p.cells) return p.cells;
    const { half } = p.spec, plan = { ...stressPlan(p.spec, half)!, cols: clamp(Math.round(Math.max(half.x, half.z) * 0.95), 5, 10) }, seed = Math.round(p.spec.pos.y * 13 + p.spec.pos.x * 7 + p.spec.pos.z * 3);
    const hit = new THREE.Vector3((noise(seed, 1) - 0.5) * half.x, (noise(seed, 2) - 0.5) * half.y, (noise(seed, 3) - 0.5) * half.z);
    p.cells = stressFracture(p.spec, half, plan, hit, 'concrete');
    p.skins = this.skin.deal(p.parts, p.cells, half.getComponent(plan.nAxis), 'concrete', true);
    return p.cells;
  }

  update(dt: number): void {
    const patch = this.crushes.shift();
    if (patch) this.host.crushProps(patch, REACH * 0.6, 420);
    else for (let i = 0; i < THROWN && this.flights.length; i++) this.flights.shift()!();
    if (!this.up) return;
    this.host.recastShadows(RECAST);
    this.clock += dt;
    this.crack();
    if (!this.snapped) {
      this.spin += TOPPLE * Math.sin(this.angle) * dt;
      this.angle += this.spin * dt;
      const shake = Math.min(1, this.angle * 9) * 0.03;
      _q.setFromAxisAngle(this.axis, this.angle);
      this.root.quaternion.copy(_q);
      this.root.position.copy(this.arm).applyQuaternion(_q).add(this.hinge);
      this.root.position.x += Math.sin(this.clock * 41) * shake;
      this.root.position.z += Math.cos(this.clock * 37) * shake;
      this.strain(dt);
      if (this.angle >= this.snapAt) this.snap();
      return;
    }
    // Its foot sinks into what it crushes while the rest of it goes on over, the top fastest.
    this.velocity.y -= GRAVITY * dt;
    this.hinge.addScaledVector(this.velocity, dt);
    this.spin = this.angle < this.lay ? this.spin + TOPPLE * Math.sin(this.angle) * dt : 0;
    this.angle += this.spin * dt;
    this.root.quaternion.setFromAxisAngle(this.axis, this.angle);
    this.root.position.copy(this.arm).applyQuaternion(this.root.quaternion).add(this.hinge);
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

  /** Groans, dust from the foot, windows that go one by one. */
  private strain(dt: number): void {
    const { ctx } = this.host, strain = clamp(this.angle / this.snapAt, 0, 1);
    if ((this.groanIn -= dt) <= 0) {
      this.groanIn = 1.15 - strain * 0.6;
      ctx.audio?.play?.('metal_groan', { position: this.hinge, volume: 0.8 + strain * 0.5, pitch: 0.36 + strain * 0.16, pitchJitter: 0.08 });
      this.shake(0.16 + strain * 0.2, 70);
    }
    if ((this.crackIn -= dt) > 0) return;
    this.crackIn = 0.2 - strain * 0.13;
    const n = Math.floor(this.clock * 31), side = noise(n, 1) < 0.6 ? 1 : -1, along = (noise(n, 2) - 0.5) * 1.8;
    // Along the foot, on the side it goes over.
    _v.set(this.axis.x * along * this.half.z, 0, this.axis.z * along * this.half.x).add(this.hinge);
    ctx.fx?.dust?.(_v, UP, 1.6 + strain * 2);
    if (strain > 0.25) ctx.fx?.smoke?.(_v, 0x9a9184, 3 + strain * 4, 2.4);
    // A pane somewhere up the face, on the side it leans to more often than not.
    _v.set(this.way.x * this.half.x * side * 1.01, (noise(n, 3) - 0.5) * 1.7 * this.half.y, this.way.z * this.half.z * side * 1.01);
    _v.x += this.way.z * along * 0.5 * this.half.x; _v.z += this.way.x * along * 0.5 * this.half.z;
    _v.applyQuaternion(this.root.quaternion).add(this.root.position);
    ctx.fx?.glassBreak?.(_v, this.root.quaternion, PANE);
    if (n % 3 === 0) ctx.audio?.play?.('concrete_crumble', { position: this.hinge, volume: 0.5 + strain * 0.5, pitch: 0.7, pitchJitter: 0.15 });
  }

  /** Its foot goes: from here it falls. */
  private snap(): void {
    this.snapped = true;
    this.host.free(this.cluster, this.node);
    this.host.vanish(this.node);
    this.velocity.copy(this.way).setY(-1.5);
    this.host.ctx.audio?.play?.('concrete_destroyed', { position: this.hinge, volume: 1.2, pitch: 0.6 });
    this.shake(0.5, 110);
  }

  private lowest(s: Storey, out: THREE.Vector3): void {
    out.set(0, Infinity, 0);
    for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [s.y0, s.y1]) {
      _v.set(x * this.half.x, y, z * this.half.z).applyMatrix4(this.root.matrixWorld);
      if (_v.y < out.y) out.copy(_v);
    }
  }

  private burst(s: Storey, at: THREE.Vector3): void {
    s.up = false;
    this.root.remove(s.mesh);
    s.mesh.geometry.dispose();
    const { host, frame, root } = this, { ctx } = host, seed = s.index * 97 + 5;
    let flying = Math.min(FLYING, frame.room - this.flights.length);
    const middle = _at.set(0, (s.y0 + s.y1) / 2, 0).applyMatrix4(root.matrixWorld);
    // What it comes down with: its foot's speed, and its own about the foot.
    const speed = _s.subVectors(middle, this.hinge).cross(this.axis).multiplyScalar(-this.spin).add(this.velocity);
    const count = s.panels.reduce((n, p) => n + this.cellsOf(p).length, 0), share = flying / count;
    for (const p of s.panels) p.cells!.forEach((cell, k) => {
      if (flying <= 0 || noise(seed + k * 7, p.spec.half.x * 31 + p.spec.pos.x * 3 + p.spec.pos.z) > share * 1.3) return;
      flying--;
      const where = cell.localOffset.clone().add(p.spec.pos).applyMatrix4(root.matrixWorld), turn = root.quaternion.clone(), { spin } = this;
      where.y = Math.max(where.y, at.y + 0.6);
      // On with the fall, slowed by what it struck, and out from the middle of the storey.
      _w.set(p.spec.pos.x, 0, p.spec.pos.z).applyQuaternion(turn).setY(0);
      const l = _w.length() || 1, out = 2.5 + noise(seed, k + 11) * 4;
      const go = { x: speed.x * 0.45 + (_w.x / l) * out, y: Math.max(speed.y * 0.3, -6) + noise(seed, k + 17) * 3, z: speed.z * 0.45 + (_w.z / l) * out };
      this.flights.push(() => {
        const piece = host.loose(this.cluster, p.spec, cell, p.skins[k]!, where, turn);
        piece.setLinvel(go, true);
        piece.setAngvel({ x: (noise(seed, k + 23) - 0.5) * 3 + this.axis.x * spin, y: (noise(seed, k + 29) - 0.5) * 2, z: (noise(seed, k + 31) - 0.5) * 3 + this.axis.z * spin }, true);
      });
    });
    // Its foot in the rubble takes some of the speed out of the rest.
    this.velocity.y *= 0.84;
    middle.set((middle.x + at.x) / 2, at.y, (middle.z + at.z) / 2);
    frame.strike(middle, REACH, LANDING, 0);
    frame.heap(middle, HEAP, Math.max(this.half.x, this.half.z) * 0.9);
    frame.hurt(middle, REACH + 1.5, 70);
    for (const side of [-0.6, 0, 0.6]) this.crushes.push(middle.clone().addScaledVector(this.axis, side * REACH));
    const fall = clamp(-speed.y / 16, 0.5, 1.4);
    // A column standing over it, and the front that rolls out from under it (FramedBuilding.cloud).
    for (let i = 0; i < 9; i++) {
      const a = (i / 9 + noise(seed, i) * 0.4) * 6.283, r = 1 + noise(seed, i + 40) * 7;
      _v.set(middle.x + Math.cos(a) * r, middle.y + 1.5 + noise(seed, i + 50) * (4 + fall * 5), middle.z + Math.sin(a) * r);
      ctx.fx?.smoke?.(_v, i % 3 ? 0xa79e90 : 0x857d72, 6 + fall * 3 + noise(seed, i + 65) * 3, 5 + noise(seed, i + 60) * 4);
    }
    frame.cloud(middle, seed);
    ctx.fx?.dust?.(middle, UP, 6);
    host.splinters.spawnBurst(middle, UP, 'concrete', 12, 0xa39c90, 13);
    ctx.audio?.play?.('concrete_destroyed', { position: middle, volume: 1 + fall * 0.4, pitch: 0.62 + noise(seed, 70) * 0.16 });
    ctx.physics.radialImpulse?.(middle, 9, 16 * fall);
    this.shake(0.55 * fall, 90);
    if (!this.up) this.root.removeFromParent();
  }

  private shake(trauma: number, far: number): void {
    const { player, camera } = this.host.ctx;
    if (player?.position instanceof THREE.Vector3) camera?.addTrauma?.(trauma * clamp(1.15 - player.position.distanceTo(this.hinge) / far, 0, 1));
  }

  clear(): void {
    for (const s of this.storeys) if (s.up) s.mesh.geometry.dispose();
    this.storeys.length = this.flights.length = this.crushes.length = 0;
    this.root.removeFromParent();
  }
}

const PANE = new THREE.Vector3(0.7, 1.4, 0.03);

/** The heights a tall block is divided at, from its foot to its top. */
export function storeysOf(centre: number, half: number): number[] {
  const out: number[] = [];
  for (let y = centre - half; y < centre + half - STOREYS * 0.6; y += STOREYS) out.push(y);
  out.push(centre + half);
  return out;
}

/** Some of a part's triangles, about another point. */
function pick(p: SkinPart, idx: readonly number[], about: THREE.Vector3): SkinPart {
  const seen = new Map<number, number>(), out = new Uint32Array(idx.length);
  idx.forEach((v, i) => { let n = seen.get(v); if (n === undefined) seen.set(v, (n = seen.size)); out[i] = n; });
  const n = seen.size, r: SkinPart = { mat: p.mat, p: new Float32Array(n * 3), n: new Float32Array(n * 3), uv: new Float32Array(n * 2), c: new Uint8Array(n * 4), idx: out };
  for (const [from, to] of seen) {
    for (let k = 0; k < 3; k++) { r.p[to * 3 + k] = p.p[from * 3 + k]! - about.getComponent(k); r.n[to * 3 + k] = p.n[from * 3 + k]!; }
    for (let k = 0; k < 2; k++) r.uv[to * 2 + k] = p.uv[from * 2 + k]!;
    for (let k = 0; k < 4; k++) r.c[to * 4 + k] = p.c[from * 4 + k]!;
  }
  return r;
}
