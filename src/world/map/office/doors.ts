import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type Ctx } from '../../../core/contracts';
import { KICK_SOURCE_OF } from '../../../weapons/melee/kickData';
import type { Debris } from '../../debris';
import { BRIDGE, LV, INNER, LIFT_WALLS, OUTER } from './plan';

const V = THREE.Vector3;
const UP = new V(0, 1, 0);
const kicks = new Set(Object.values(KICK_SOURCE_OF).filter(Boolean));
const point = new V(), half = new V(), local = new V(), matrix = new THREE.Matrix4();
const COLS = 4, ROWS = 8, FULL = -1;
const bit = (x: number, y: number) => 1 << (x + y * COLS);
const hinges = bit(0, 1) | bit(0, 6);
const thick = 0.095;
const inverse = new THREE.Quaternion();

// Everything left on a leaf needs a path to at least one hinge.
export function supported(mask: number): number {
  let kept = mask & hinges;
  for (;;) {
    const next = mask & (kept | (kept << 4) | (kept >>> 4) | ((kept & 0x77777777) << 1) | ((kept & 0xeeeeeeee) >>> 1));
    if (next === kept) return kept;
    kept = next;
  }
}

interface Part { x: number; y: number; w: number; h: number; d: number; color: number }
interface Leaf {
  door: Door;
  side: number;
  pivot: THREE.Vector3;
  rotation: THREE.Quaternion;
  mask: number;
  parts: Part[];
  boxes: RAPIER.Collider[];
  solids: number;
  start: number;
}
export type DoorState = [number, number, number, number]; // id, signed swing speed (0 closes), left and right masks
export interface DoorLink {
  guest: boolean;
  change(state: DoorState): void;
  request(id: number, side: number, at: THREE.Vector3, damage: number, source: string): void;
}

class Door {
  readonly leaves: Leaf[] = [];
  readonly center: THREE.Vector3;
  readonly across: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly width: number;
  readonly initial: number;
  target: number;
  swing: number;
  constructor(readonly id: number, x: number, y: number, z: number, readonly yaw: number, w: number, readonly height: number, readonly color: number) {
    this.width = w / 2 - 0.095;
    this.center = new V(x, y + 1.25, z);
    this.across = new V(Math.cos(yaw), 0, -Math.sin(yaw));
    this.normal = new V(-this.across.z, 0, this.across.x);
    this.initial = this.target = this.swing = w === 6 ? 1 : 0;
    for (const side of [-1, 1]) {
      const pivot = new V(x, y, z).addScaledVector(this.across, side * this.width);
      this.leaves.push({ door: this, side, pivot, rotation: new THREE.Quaternion(), mask: FULL, parts: [], boxes: [], solids: 0, start: 0 });
    }
  }

  away(p: THREE.Vector3): number {
    return local.subVectors(p, this.center).dot(this.normal) < 0 ? 1 : -1;
  }

  near(p: THREE.Vector3, reach: number): boolean {
    local.subVectors(p, this.center);
    return Math.abs(local.y) < 1.85 && Math.abs(local.dot(this.across)) < this.width + 0.15 && Math.abs(local.dot(this.normal)) < reach;
  }

  state(): DoorState {
    return [this.id, this.target, this.leaves[0]!.mask, this.leaves[1]!.mask];
  }
}

/** Mounted after nav sampling. Enemies can plan through a shut pair and push it open on approach. */
export class OfficeDoors {
  readonly doors: Door[] = [];
  readonly mesh: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  link: DoorLink | null = null;
  private readonly owners = new Map<number, Leaf>();
  private readonly dirty = new Set<Leaf>();
  private prompt = '';
  private hide?: () => void;

  constructor(private ctx: Ctx, private debris: Debris) {
    for (const w of [...INNER, ...OUTER, ...LIFT_WALLS]) for (const h of w.holes) {
      const y = h.y0 ?? w.y0;
      if (h.kind !== 'door' || h.y1 - y < 2) continue; // open parapet at the fire escape
      const along = w.axis === 'x';
      const exterior = OUTER.includes(w) || LIFT_WALLS.includes(w);
      const color = w.glass ? 0x327377 : exterior ? 0x245063 : y ? 0x955136 : 0x286062;
      this.doors.push(new Door(this.doors.length, along ? h.at : w.at, y, along ? w.at : h.at,
        along ? 0 : -Math.PI / 2, h.w, h.y1 - y - 0.11, color));
    }
    // The garage end of the skybridge is framed separately from the building shell.
    this.doors.push(new Door(this.doors.length, BRIDGE.x1, LV.f2, (BRIDGE.z0 + BRIDGE.z1) / 2, -Math.PI / 2, BRIDGE.z1 - BRIDGE.z0, 2.86, 0x245063));
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.2 }), this.doors.length * 2 * 64);
    ctx.render.materials?.patch?.(this.mesh.material);
    this.mesh.name = 'Office • swing doors';
    this.mesh.castShadow = this.mesh.receiveShadow = this.mesh.userData.dynamicShadow = true;
    this.mesh.frustumCulled = false;
    this.reset();
  }

  /** Coalesce intact cells into solid rectangles. An intact door has just two colliders. */
  private build(l: Leaf): void {
    const { door: d, side, mask, parts, boxes } = l;
    const dx = d.width / COLS, dy = d.height / ROWS;
    parts.length = 0;
    const add = (x: number, y: number, w: number, h: number, depth: number, color: number) =>
      parts.push({ x: -side * x, y, w, h, d: depth, color });
    let left = mask;
    while (left) {
      const i = 31 - Math.clz32(left), x = i % COLS, y = i >> 2;
      let x0 = x, y0 = y, row = bit(x, y);
      while (x0 && (left & bit(x0 - 1, y))) row |= bit(--x0, y);
      left &= ~row;
      while (y0 && (left & (row >>> 4)) === (row >>> 4)) {
        row >>>= 4;
        left &= ~row;
        y0--;
      }
      add((x0 + x + 1) * dx / 2, (y0 + y + 1) * dy / 2, (x - x0 + 1) * dx, (y - y0 + 1) * dy, thick, d.color);
    }
    l.solids = parts.length;
    for (let i = 0; i < Math.max(l.solids, boxes.length); i++) {
      if (i >= l.solids) { boxes[i]!.setEnabled(false); continue; }
      const p = parts[i]!;
      half.set(p.w / 2 + 0.001, p.h / 2, thick / 2);
      let box = boxes[i];
      if (!box) {
        box = this.ctx.physics.addStaticBox(l.pivot, half, null, 'grate');
        boxes.push(box);
        this.owners.set(box.handle, l);
      } else { box.setEnabled(true); box.setHalfExtents(half); }
    }
    // Satin kick plates, brass hinge straps, edge mouldings, inset stripe and two-sided pull.
    for (let x = 0; x < COLS; x++) if (mask & bit(x, 0)) add((x + 0.5) * dx, 0.13, dx - 0.002, 0.21, 0.104, 0x77848a);
    for (let y = 0; y < ROWS; y++) {
      const cy = (y + 0.5) * dy;
      if (mask & bit(0, y)) {
        add(0.035, cy, 0.07, dy, 0.106, 0x20363b);
        if (y === 1 || y === 6) add(0.061, cy, 0.15, 0.16, 0.138, 0xe2b46c);
      }
      if (mask & bit(3, y)) {
        add(d.width - 0.028, cy, 0.056, dy, 0.108, 0x20363b);
        if (y > 0 && y < 7) add(d.width - 0.19, cy, 0.019, dy, 0.102, 0xe4bf87);
        if (y === 3) {
          add(d.width - 0.118, cy, 0.092, 0.285, 0.119, 0x18262c);
          add(d.width - 0.118, cy, 0.034, 0.195, 0.216, 0xe0bd83);
        }
      }
    }
    for (const x of [1, 2]) if (mask & bit(x, 5)) {
      for (let i = -2; i <= 2; i++) add((x + 0.5) * dx, 5.5 * dy + i * 0.045, dx - 0.015, 0.022, 0.11, 0x132327);
    }
  }

  private place(l: Leaf): void {
    const { door: d, rotation, pivot } = l;
    rotation.setFromAxisAngle(UP, d.yaw + l.side * d.swing * Math.PI / 2);
    for (let i = 0; i < l.parts.length; i++) {
      const p = l.parts[i]!;
      point.set(p.x, p.y, 0).applyQuaternion(rotation).add(pivot);
      matrix.compose(point, rotation, half.set(p.w, p.h, p.d));
      this.mesh.setMatrixAt(l.start + i, matrix);
      if (i < l.solids) {
        l.boxes[i]!.setTranslation(point);
        l.boxes[i]!.setRotation(rotation);
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  private repack(): void {
    const color = new THREE.Color();
    let i = 0;
    for (const d of this.doors) for (const l of d.leaves) {
      if (this.dirty.has(l)) this.build(l);
      l.start = i;
      this.place(l);
      for (const p of l.parts) this.mesh.setColorAt(i++, color.setHex(p.color));
    }
    this.mesh.count = i;
    this.mesh.instanceColor!.needsUpdate = true;
    this.dirty.clear();
  }

  private swing(d: Door, target: number): void {
    if (d.target === target) return;
    d.target = target;
    this.ctx.audio?.play?.('machine_clang', { position: d.center, pitch: target ? 1.35 : 0.86, volume: Math.abs(target) > 1 ? 0.6 : 0.24 });
    if (!this.link?.guest) this.link?.change(d.state());
  }

  private cut(l: Leaf, mask: number, from: THREE.Vector3, silent = false): void {
    if (mask === l.mask) return;
    const lost = l.mask & ~mask;
    const { width, height, center } = l.door;
    l.mask = mask;
    this.dirty.add(l);
    if (!lost || silent) return;
    const velocity = new V().subVectors(center, from).normalize().multiplyScalar(5);
    velocity.y = 1.6;
    this.ctx.audio?.play?.(mask ? 'wood_crunch' : 'wood_destroyed', { position: center, volume: 0.58, pitchJitter: 0.1 });
    // A whole leaf torn from the hinges tumbles as one panel. Smaller chips use the same bounded debris pool.
    const toss = (x: number, y: number, w: number, h: number) => {
      point.set(-l.side * x, y, 0).applyQuaternion(l.rotation).add(l.pivot);
      this.debris.throw('plywood', point, l.rotation, half.set(w / 2, h / 2, 0.045), velocity, mask ? 12 : 4);
    };
    if (!mask) {
      // Reuse the pre-impact rectangles so a torn panel keeps its previous holes.
      for (let i = 0; i < l.solids; i++) {
        const p = l.parts[i]!;
        toss(-l.side * p.x, p.y, p.w, p.h);
      }
    } else for (let i = 0; i < 32; i++) if (lost & (1 << i)) toss((i % 4 + 0.5) * width / 4, ((i >> 2) + 0.5) * height / 8, width / 4, height / 8);
    if (!this.link?.guest) this.link?.change(l.door.state());
  }

  private strike(l: Leaf, at: THREE.Vector3, from: THREE.Vector3, amount: number, source: string): void {
    const d = l.door;
    if (kicks.has(source)) {
      this.swing(d, 3 * (Math.sign(d.swing) || d.away(from)));
      return;
    }
    const x = -l.side * local.subVectors(at, l.pivot).applyQuaternion(inverse.copy(l.rotation).invert()).x;
    const col = THREE.MathUtils.clamp(Math.floor(x * 4 / d.width), 0, 3);
    const row = THREE.MathUtils.clamp(Math.floor(local.y * 8 / d.height), 0, 7);
    let mask = l.mask;
    const radius = amount >= 150 ? 2.2 : amount >= 55 ? 1.1 : 0;
    for (let i = 0; i < 32; i++) if (Math.hypot(col - i % 4, row - (i >> 2)) <= radius) mask &= ~(1 << i);
    this.cut(l, supported(mask), from);
  }

  hit(c: RAPIER.Collider, amount: number, source: string, at?: THREE.Vector3): boolean {
    const l = this.owners.get(c.handle);
    if (!l) return false;
    if (amount <= 0 || !l.mask) return true;
    const hit = at ?? point.copy(c.translation());
    if (this.link?.guest) this.link.request(l.door.id, l.side, hit, amount, source);
    else this.strike(l, hit, this.ctx.player?.position ?? l.pivot, amount, source);
    return true;
  }

  blast(at: THREE.Vector3, radius: number, amount: number): void {
    if (this.link?.guest || amount <= 0) return;
    for (const d of this.doors) {
      if (d.center.distanceTo(at) > radius + 4) continue;
      for (const l of d.leaves) {
        let mask = l.mask;
        for (let i = 0; i < 32; i++) if (mask & (1 << i)) {
          point.set(-l.side * (i % 4 + 0.5) * d.width / 4, ((i >> 2) + 0.5) * d.height / 8, 0).applyQuaternion(l.rotation).add(l.pivot);
          if (point.distanceTo(at) < radius * Math.min(1, amount / 180)) mask &= ~(1 << i);
        }
        this.cut(l, supported(mask), at);
      }
    }
  }

  hostRequest(id: number, side: number, at: THREE.Vector3, body: THREE.Vector3, amount: number, source: string): void {
    const d = this.doors[id];
    if (!d || !d.leaves.some(l => l.mask)) return;
    if (side === 0) {
      if (d.near(body, 3.5)) this.toggle(d, body);
      return;
    }
    const l = d.leaves.find(p => p.side === side);
    if (!l?.mask || at.distanceTo(body) > (kicks.has(source) ? 5 : 450)) return;
    local.subVectors(at, l.pivot).applyQuaternion(inverse.copy(l.rotation).invert());
    if (Math.abs(local.z) < 0.45 && Math.abs(-side * local.x - d.width / 2) < d.width / 2 + 0.1 && local.y >= 0 && local.y <= d.height) {
      this.strike(l, at, body, amount, source);
    }
  }

  adopt([id, target, a, b]: DoorState, initial = false): void {
    const d = this.doors[id];
    if (!d || ![0, 1, -1, 3, -3].includes(target)) return;
    if (initial) { d.swing = Math.sign(target); d.target = target; }
    else this.swing(d, target);
    this.cut(d.leaves[0]!, a, d.center, initial);
    this.cut(d.leaves[1]!, b, d.center, initial);
    if (initial) for (const l of d.leaves) this.dirty.add(l);
  }

  private toggle(d: Door, from: THREE.Vector3): void {
    if (this.link?.guest) this.link.request(d.id, 0, d.center, 1, 'use');
    else this.swing(d, d.target ? 0 : Math.sign(d.swing) || d.away(from));
  }

  private interact(): void {
    const { player: p, input, hud, physics } = this.ctx;
    let focus: Door | undefined;
    if (p?.alive && p.eye instanceof THREE.Vector3 && p.forward instanceof THREE.Vector3 && typeof input?.pressed === 'function') {
      // Aiming through the empty opening also closes an open pair from either side.
      const hit = physics.raycast(p.eye, p.forward, 2.6, CG.World);
      if (hit?.collider) focus = this.owners.get(hit.collider.handle)?.door;
      if (!focus) for (const d of this.doors) {
        if (!d.target || !d.near(p.position, 2.5)) continue;
        const facing = d.normal.dot(p.forward);
        if (Math.abs(facing) < 0.4) continue;
        const t = local.subVectors(d.center, p.eye).dot(d.normal) / facing;
        if (t < 0 || t > (hit?.distance ?? 2.6)) continue;
        local.copy(p.eye).addScaledVector(p.forward, t).sub(d.center);
        if (Math.abs(local.dot(d.across)) <= d.width && Math.abs(local.y) < 1.25) { focus = d; break; }
      }
    }
    if (!focus?.leaves.some(l => l.mask)) focus = undefined;
    if (focus && input.pressed('interact')) this.toggle(focus, p.position);
    const key = focus ? focus.id + '/' + focus.target : '';
    if (key === this.prompt) return;
    this.hide?.();
    this.prompt = key;
    this.hide = focus ? hud?.follow?.(focus.center, '[' + (input.labelFor?.('interact') ?? 'E') + '] ' +
      (focus.target ? 'Close' : 'Open   [' + (input.labelFor?.('melee') ?? 'F') + '] Kick'), '#ffda99') : undefined;
  }

  /** Wait if a closing panel would sweep through the local capsule, including near a wide door's tip. */
  private inSweep(d: Door, next: number): boolean {
    const p = this.ctx.player;
    if (!p?.alive || !d.near(p.position, d.width + 0.5)) return false;
    for (const l of d.leaves) {
      if (!l.mask) continue;
      const angle = d.yaw + l.side * next * Math.PI / 2;
      local.subVectors(p.position, l.pivot).applyAxisAngle(UP, -angle);
      const x = -l.side * local.x;
      if (Math.hypot(x - THREE.MathUtils.clamp(x, 0, d.width), local.z) < 0.43) return true;
    }
    return false;
  }

  update(dt: number): void {
    this.interact();
    // Defer reshaping until the hit's penetration and exit queries have finished.
    if (this.dirty.size) this.repack();
    for (const d of this.doors) {
      if (!d.leaves[0]!.mask && !d.leaves[1]!.mask) continue;
      if (!d.target && !this.link?.guest) {
        const enemies = this.ctx.enemies?.alive;
        for (let i = 0; enemies && i < enemies.length; i++) {
          const e = enemies[i]!;
          if (!d.near(e.position, 1.32)) continue;
          this.swing(d, Math.sign(d.swing) || d.away(e.position));
          break;
        }
      }
      const goal = Math.sign(d.target);
      if (goal === d.swing) continue;
      if (!goal && this.ctx.player?.alive && d.near(this.ctx.player.position, 0.55)) continue;
      const step = dt * (Math.abs(d.target) === 3 ? 12 : 4);
      const next = d.swing + THREE.MathUtils.clamp(goal - d.swing, -step, step);
      if (!goal && this.inSweep(d, next)) continue;
      d.swing = next;
      if (Math.abs(goal - d.swing) < 0.01) d.swing = goal;
      for (const l of d.leaves) this.place(l);
    }
  }

  reset(): void {
    this.hide?.();
    this.hide = undefined;
    this.prompt = '';
    for (const d of this.doors) {
      d.swing = d.target = d.initial;
      for (const l of d.leaves) { l.mask = FULL; this.dirty.add(l); }
    }
    this.repack();
  }

  dispose(): void {
    this.hide?.();
    for (const d of this.doors) for (const l of d.leaves) for (const c of l.boxes) this.ctx.physics.world.removeCollider(c, false);
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
