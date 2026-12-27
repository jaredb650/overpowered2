import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type Ctx } from '../../../core/contracts';
import { recordPanel } from '../../../gore/panelMotion';
import { wetFields } from '../../../gore/wetBindings';
import { KICK_SOURCE_OF } from '../../../weapons/melee/kickData';
import type { Debris } from '../../debris';
import { classifyDamageSource } from '../../destructionMaterials';
import { Burning, type Fuel } from '../../flammable';
import { BRIDGE, LV, INNER, LIFT_WALLS, OUTER } from './plan';
import { DoorFx } from './doorFx';
import { HINGES, noise, THICKNESS, Timber, veneer, type WoodState } from './timber';

const V = THREE.Vector3;
const UP = new V(0, 1, 0);
const kicks = new Set(Object.values(KICK_SOURCE_OF).filter(Boolean));
const point = new V(), half = new V(), local = new V(), matrix = new THREE.Matrix4();
const inverse = new THREE.Quaternion(), colour = new THREE.Color();
const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
const clamp = THREE.MathUtils.clamp;
const STOP = Math.PI / 2, LOOSE = 2;
// The optional last number on a hit row carries the impulse direction in its sign.
const HIT = 1, BLAST = 2, KICK = 3;
const layouts = new Map<string, Timber>();
/** Solid timber: slow to catch, and a big fire once it has (world/flammable.ts). */
const WOOD: Fuel = { ignite: 1.4, seconds: 26, heat: 0.65, flame: 1.15 };

interface Part { x: number; y: number; w: number; h: number; d: number; color: number }

// An intact or missing leaf costs one integer. Otherwise each word carries 32 fibres.
// A broken latch adds both angles and angular velocities in milliradians and milliradians/s.
export type DoorState = [number, number, WoodState, WoodState, ...number[]];
export interface DoorLink {
  guest: boolean;
  remotes: ReadonlyMap<string, { char: { root: THREE.Object3D } }>;
  change(state: DoorState): void;
  request(id: number, side: number, at: THREE.Vector3, damage: number, source: string): void;
  /** Host: this leaf caught fire, or was put out. */
  burn?(slot: number, on: boolean): void;
}

class Leaf {
  readonly pivot: THREE.Vector3;
  readonly rotation = new THREE.Quaternion();
  readonly parts: Part[] = [];
  readonly timber: Timber;
  readonly stain: THREE.Color;
  /** The stain it was given, before any fire. */
  readonly fresh: THREE.Color;
  char = 0;
  readonly slot: number;
  readonly collider: RAPIER.Collider;
  panel?: THREE.Mesh;
  live: Uint8Array;
  count: number;
  angle = 0;
  speed = 0;
  start = 0;
  readonly latch: number;
  /** Metres from its hinges to what it hangs on: in a glass front that is the nearest masonry. */
  hold = 0.3;

  /** A point in the wall beside its hinges. */
  hinges(out: THREE.Vector3): THREE.Vector3 {
    out.copy(this.pivot).addScaledVector(this.door.across, this.side * 0.25).y += 1.25;
    return out;
  }

  constructor(ctx: Ctx, readonly door: Door, readonly side: number) {
    const { width, height, id } = door;
    this.pivot = door.center.clone().addScaledVector(door.across, side * width);
    this.pivot.y -= 1.25;
    this.slot = id * 2 + Number(side > 0);
    this.stain = new THREE.Color(door.color).multiplyScalar(0.92 + 0.13 * noise(this.slot));
    this.fresh = this.stain.clone();
    const key = [width, height, side].join('/');
    if (!layouts.has(key)) layouts.set(key, new Timber(width, height, side > 0 ? 3041 : 1297));
    this.timber = layouts.get(key)!;
    this.latch = this.timber.at(width - 0.078, 1.14);
    this.count = this.timber.fibres.length;
    this.live = new Uint8Array(this.count).fill(1);
    this.collider = ctx.physics.addStaticBox(this.pivot, half.set(width / 2, height / 2, THICKNESS / 2), null, 'grate');
    wetFields.get(ctx.physics)?.bind(this.collider, this.pivot, this.rotation, 0, true);
  }

  readonly solid = (x: number, y: number): boolean => this.whole || !!this.live[this.timber.at(x, y)];
  get p(): THREE.Vector3 { return this.pivot; }
  get q(): THREE.Quaternion { return this.rotation; }
  get whole(): boolean { return this.count === this.live.length; }
  get yaw(): number { return this.door.yaw + this.side * this.angle + (this.side > 0 ? Math.PI : 0); }

  state(): WoodState {
    if (!this.count) return 0;
    if (this.whole) return -1;
    const words = new Array<number>(this.live.length / 32).fill(0);
    for (let i = 0; i < this.live.length; i++) words[i >> 5]! |= this.live[i]! << (i & 31);
    return words;
  }

  /** A metre further out on the same leaf gives a larger impulse. A torn leaf has less rotational inertia. */
  impulse(force: number, reach: number): void {
    const mass = Math.max(0.42, this.count / this.live.length);
    this.speed = clamp(this.speed + force * clamp(reach / this.door.width, 0.16, 1) / mass, -22, 22);
  }

  sideOf(p: THREE.Vector3): number {
    return Math.sign(this.side * local.subVectors(p, this.pivot).applyAxisAngle(UP, -this.yaw).z) || 1;
  }
}

class Door {
  readonly leaves: Leaf[];
  readonly center: THREE.Vector3;
  readonly across: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly width: number;
  readonly initial: number;
  target: number;
  swing: number;
  shock = 0;
  syncIn = 0;
  pushed = false;
  moving = false;
  stopCooldown = 0;
  splitCooldown = 0;

  constructor(ctx: Ctx, readonly id: number, x: number, y: number, z: number, readonly yaw: number, w: number, readonly height: number, readonly color: number) {
    this.width = w / 2 - 0.095;
    this.center = new V(x, y + 1.25, z);
    this.across = new V(Math.cos(yaw), 0, -Math.sin(yaw));
    this.normal = new V(-this.across.z, 0, this.across.x);
    this.initial = this.target = this.swing = w === 6 ? 1 : 0;
    this.leaves = [new Leaf(ctx, this, -1), new Leaf(ctx, this, 1)];
  }

  away(p: THREE.Vector3): number {
    return local.subVectors(p, this.center).dot(this.normal) < 0 ? 1 : -1;
  }

  near(p: THREE.Vector3, reach: number): boolean {
    local.subVectors(p, this.center);
    return Math.abs(local.y) < 1.85 && Math.abs(local.dot(this.across)) < this.width + 0.15 && Math.abs(local.dot(this.normal)) < reach;
  }

  state(): DoorState {
    const [a, b] = this.leaves;
    const row: DoorState = [this.id, this.target, a!.state(), b!.state()];
    if (this.target === LOOSE) for (const l of this.leaves) row.push(Math.round(l.angle * 1000), Math.round(l.speed * 1000));
    return row;
  }
}

/** Mounted after nav sampling. Enemies can plan through a shut pair and push it open on approach. */
export class OfficeDoors {
  readonly doors: Door[] = [];
  readonly mesh = new THREE.Group();
  link: DoorLink | null = null;
  private readonly owners = new Map<number, Leaf>();
  private readonly dirty = new Set<Leaf>();
  private readonly hardware: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  private readonly panels: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  private readonly wood = new THREE.MeshStandardMaterial({ map: veneer(), vertexColors: true, roughness: 0.63 });
  private readonly fx: DoorFx;
  readonly fires: Burning<Leaf>;
  private prompt = '';
  private hide?: () => void;

  constructor(private ctx: Ctx, private debris: Debris) {
    this.fires = new Burning<Leaf>(ctx, {
      box: (l, at, size) => {
        size.set(l.door.width / 2, l.door.height / 2, THICKNESS / 2);
        at.set(size.x, size.y, 0).applyQuaternion(l.rotation).add(l.pivot);
        return l.count > 0;
      },
      char: (l, k) => this.blacken(l, k),
      lit: (l, on) => { if (!this.link?.guest) this.link?.burn?.(l.slot, on); },
      // Nothing holds it any more: all of it comes down at once.
      spent: l => { this.blacken(l, 1); this.damage(l, l.door.width / 2, l.door.height / 2, l.angle < 0 ? -1 : 1, l.door.height * 2, true); },
    });
    for (const w of [...INNER, ...OUTER, ...LIFT_WALLS]) for (const h of w.holes) {
      const y = h.y0 ?? w.y0;
      if (h.kind !== 'door' || h.y1 - y < 2) continue; // open parapet at the fire escape
      const along = w.axis === 'x';
      const exterior = OUTER.includes(w) || LIFT_WALLS.includes(w);
      const color = w.glass ? 0xb08c6c : exterior ? 0x8f6b52 : y ? 0xcda680 : 0xa67f5f;
      this.doors.push(new Door(ctx, this.doors.length, along ? h.at : w.at, y, along ? w.at : h.at,
        along ? 0 : -Math.PI / 2, h.w, h.y1 - y - 0.11, color));
    }
    // The garage end of the skybridge is framed separately from the building shell.
    this.doors.push(new Door(ctx, this.doors.length, BRIDGE.x1, LV.f2, (BRIDGE.z0 + BRIDGE.z1) / 2, -Math.PI / 2, BRIDGE.z1 - BRIDGE.z0, 2.86, 0xa4715a));
    const count = this.doors.length * 2;
    this.hardware = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.62 }), count * 20);
    this.panels = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: this.wood.map, roughness: 0.63 }), count);
    this.mesh.name = 'Office • swing doors';
    this.mesh.add(this.hardware, this.panels);
    for (const m of [this.hardware, this.panels]) {
      m.material.defines!.OP_WORLD = ''; // scenery: the walls' least light, not the people's
      ctx.render.materials?.patch?.(m.material);
      m.castShadow = m.receiveShadow = m.userData.dynamicShadow = true;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    this.wood.defines!.OP_WORLD = '';
    ctx.render.materials?.patch?.(this.wood);
    this.fx = new DoorFx(ctx, this.mesh, this.wood);
    for (const d of this.doors) for (const l of d.leaves) {
      this.owners.set(l.collider.handle, l);
      this.panels.setColorAt(l.slot, l.stain);
    }
    this.reset();
  }

  owns(c: RAPIER.Collider): boolean { return this.owners.has(c.handle); }

  private blacken(l: Leaf, k: number): void {
    l.char = k;
    l.stain.copy(l.fresh).multiplyScalar(1 - k * 0.93);
    this.panels.setColorAt(l.slot, l.stain);
    this.panels.instanceColor!.needsUpdate = true;
    // A torn leaf carries its colour in its own mesh.
    if (l.panel) this.dirty.add(l);
  }

  /** Heat from a fire near a leaf (world/flammable.ts). */
  heat(center: THREE.Vector3, radius: number, energy: number): void {
    if (this.link?.guest) return;
    for (const d of this.doors) {
      if (d.center.distanceToSquared(center) > (radius + d.width + 1.6) ** 2) continue;
      for (const l of d.leaves) {
        if (!l.count || l.char >= 1) continue;
        local.subVectors(center, l.pivot).applyQuaternion(inverse.copy(l.rotation).invert());
        const far = Math.hypot(local.x - clamp(local.x, 0, d.width), local.y - clamp(local.y, 0, d.height), local.z);
        if (far < radius) this.fires.heat(l, WOOD, energy * (1 - far / radius) ** 2);
      }
    }
  }

  /** Guest: the host says leaf `slot` burns, or was put out. */
  burnById(slot: number, on: boolean): void {
    const l = this.doors[slot >> 1]?.leaves[slot & 1];
    if (!l) return;
    if (on) this.fires.ignite(l, WOOD, l.char); else this.fires.out(l, true);
  }

  /** Keep the same collider handle for a leaf's lifetime. Only the solid wood stops a ray, never a fine surface fibre. */
  private build(l: Leaf): void {
    const { door: d, parts, collider, timber } = l;
    const { R } = this.ctx.physics;
    const w = d.width, h = d.height;
    const hadDamage = !!l.panel;
    l.panel?.removeFromParent();
    l.panel?.geometry.dispose();
    l.panel = undefined;
    parts.length = 0;
    if (collider.isEnabled() !== !!l.count) collider.setEnabled(!!l.count);
    if (!l.whole) this.panels.setMatrixAt(l.slot, hidden);
    if (!l.count) {
      collider.setShape(new R.Cuboid(w / 2, h / 2, THICKNESS / 2));
      return;
    }
    if (!l.whole) {
      const g = timber.geometry(l.live, l.stain);
      l.panel = new THREE.Mesh(g, this.wood);
      l.panel.castShadow = l.panel.receiveShadow = l.panel.userData.dynamicShadow = true;
      this.mesh.add(l.panel);
      const faces = new Uint32Array(g.index!.array.subarray(0, g.userData.solidIndices));
      collider.setShape(new R.TriMesh(g.getAttribute('position').array as Float32Array, faces,
        R.TriMeshFlags.MERGE_DUPLICATE_VERTICES | R.TriMeshFlags.DELETE_DEGENERATE_TRIANGLES));
    } else if (hadDamage) collider.setShape(new R.Cuboid(w / 2, h / 2, THICKNESS / 2));

    const add = (x: number, y: number, w: number, h: number, depth: number, color: number) => parts.push({ x, y, w, h, d: depth, color });
    const brass = 0xe8bb76, bronze = 0x50382a, black = 0x241e1b;
    for (let i = 0; i < HINGES.length; i++) if (l.live[timber.anchors[i]!]) {
      const y = h * HINGES[i]!;
      add(0.06, y, 0.126, 0.15, 0.097, bronze);
      add(0.061, y, 0.113, 0.128, 0.103, brass);
      add(0.01, y, 0.04, 0.21, 0.125, bronze);
      for (const dy of [-0.04, 0.04]) add(0.09, y + dy, 0.012, 0.012, 0.11, black);
    }
    if (l.live[l.latch] && l.live[timber.at(w - 0.116, 1.29)] && l.live[timber.at(w - 0.116, 1.01)]) {
      add(w - 0.116, 1.15, 0.117, 0.435, 0.091, black);
      add(w - 0.116, 1.15, 0.095, 0.41, 0.098, bronze);
      for (const y of [1.01, 1.29]) add(w - 0.116, y, 0.047, 0.045, 0.187, brass);
      add(w - 0.116, 1.15, 0.033, 0.324, 0.199, brass);
    }
    // The kick plate comes off if wood underneath it breaks away.
    if (l.whole || !timber.fibres.some((f, i) => f.y < 0.29 && !l.live[i])) {
      add(w / 2, 0.155, w - 0.08, 0.21, 0.09, bronze);
      add(w / 2, 0.25, w - 0.08, 0.012, 0.096, brass);
    }
  }

  private place(l: Leaf): void {
    if (!l.count) return;
    const { door: d, rotation, pivot } = l;
    rotation.setFromAxisAngle(UP, l.yaw);
    if (l.panel) {
      l.panel.position.copy(pivot);
      l.panel.quaternion.copy(rotation);
      l.collider.setTranslation(pivot);
    } else {
      point.set(d.width / 2, d.height / 2, 0).applyQuaternion(rotation).add(pivot);
      this.panels.setMatrixAt(l.slot, matrix.compose(point, rotation, half.set(d.width, d.height, THICKNESS)));
      this.panels.instanceMatrix.needsUpdate = true;
      l.collider.setTranslation(point);
    }
    l.collider.setRotation(rotation);
    this.placeHardware(l);
  }

  private placeHardware(l: Leaf): void {
    const { rotation, pivot } = l;
    for (let i = 0; i < l.parts.length; i++) {
      const p = l.parts[i]!;
      point.set(p.x, p.y, 0).applyQuaternion(rotation).add(pivot);
      this.hardware.setMatrixAt(l.start + i, matrix.compose(point, rotation, half.set(p.w, p.h, p.d)));
    }
    this.hardware.instanceMatrix.needsUpdate = true;
  }

  private repack(): void {
    let i = 0;
    for (const d of this.doors) for (const l of d.leaves) {
      const rebuild = this.dirty.has(l);
      if (!rebuild && i === l.start) { i += l.parts.length; continue; }
      l.start = i;
      if (rebuild) { this.build(l); this.place(l); }
      else this.placeHardware(l);
      for (const p of l.parts) this.hardware.setColorAt(i++, colour.setHex(p.color));
    }
    this.panels.instanceMatrix.needsUpdate = true;
    this.hardware.count = i;
    this.hardware.instanceColor!.needsUpdate = true;
    this.dirty.clear();
  }

  private swing(d: Door, target: number): void {
    if (d.target === target || d.target === LOOSE) return;
    d.target = target;
    if (target && !d.swing) this.ctx.audio?.play?.('door_open', { position: d.center });
    if (!this.link?.guest) this.link?.change(d.state());
  }

  /** Apply the same fracture on the host and on guests, including which cut made a whole section drop. */
  private cut(l: Leaf, next: Uint8Array, x: number, y: number, strike: number, released: boolean): void {
    const before = l.live;
    const kind = Math.abs(strike), blast = kind === BLAST;
    // A second kick can still push a door whose latch is already gone.
    if (kind === KICK) this.ctx.audio?.play?.('door_kick', { position: l.door.center });
    if (before.every((v, i) => v === next[i])) return;
    l.live = next;
    l.count = next.reduce((n, v) => n + v, 0);
    this.dirty.add(l);
    if (!strike) return;
    const at = new V(x, y, 0).applyQuaternion(l.rotation).add(l.pivot);
    const impulse = new V(0, 0, -l.side * Math.sign(strike)).applyQuaternion(l.rotation);
    const lost = before.map((v, i) => v && !next[i] ? 1 : 0);
    const n = lost.reduce((sum, v) => sum + v, 0);
    if (!n) return;
    this.fx.burst(at, impulse, l.pivot.y, clamp(Math.sqrt(n / 6), 0.85, 2.2), blast);
    if (kind !== KICK) {
      if (blast || !l.count || n > 24) {
        // One blast can tear off both leaves, even across two network updates.
        if (l.door.splitCooldown <= 0) this.ctx.audio?.play?.('door_split', { position: at });
        l.door.splitCooldown = 0.075;
      } else this.ctx.audio?.play?.(released ? 'door_latch' : 'door_hit', { position: at });
    }
    if (lost[l.latch]) {
      const grip = new V(l.door.width - 0.116, 1.15, 0).applyQuaternion(l.rotation).add(l.pivot);
      this.debris.throw('steelDark', grip, l.rotation, half.set(0.022, 0.165, 0.023), impulse.clone().multiplyScalar(4), 18);
    }
    if (n >= 5) this.fx.fall(l.timber, lost, l.stain, l.pivot, l.rotation, impulse, at, blast);
  }

  private damage(l: Leaf, x: number, y: number, direction: number, radius: number, blast: boolean, kick = false): void {
    const d = l.door, timber = l.timber;
    const next = l.live.slice();
    // A panel splits along the fibres. A blast tears a wider, less elongated opening.
    const centre = timber.at(x, y);
    const seed = centre * 797 + l.slot * 23;
    for (let i = 0; i < next.length; i++) if (next[i]) {
      const f = timber.fibres[i]!;
      const dist = Math.hypot(f.x - x, (f.y - y) * (blast ? 0.91 : 0.53));
      if (i === centre || dist < radius * (0.76 + 0.54 * noise(i + seed))) next[i] = 0;
    }
    for (let i = 0; i < HINGES.length; i++) {
      if (x < 0.15 && Math.abs(y - HINGES[i]! * d.height) < 0.12) next[timber.anchors[i]!] = 0;
    }
    if (kick || (x > d.width - 0.19 && Math.abs(y - 1.15) < 0.22)) next[l.latch] = 0;
    const supported = timber.connected(next, timber.anchors);
    const wasLoose = d.target === LOOSE;
    // A glancing hit can leave the catch intact. Several impacts in quick succession shake it free.
    if (!wasLoose) d.shock += Math.max(0, radius - 0.045) * (0.55 + x / d.width);
    const breach = kick || blast || !supported[l.latch] || radius > 0.145 || d.shock >= 0.16;
    if (breach) {
      d.target = LOOSE;
      // A kick drives both halves apart. A hit farther from the hinge carries more torque.
      const force = kick ? 17 : blast ? 9 + Math.min(12, radius * 7) : Math.min(15, 5.6 + radius * 23);
      l.impulse(direction * force, kick ? d.width : x);
      const other = d.leaves[l.side < 0 ? 1 : 0]!;
      if (!wasLoose && other.count) other.impulse(direction * force * (kick ? 0.77 : 0.26), d.width);
    } else if (wasLoose) l.impulse(direction * (1.2 + radius * 8), x);
    const strike = direction * (kick ? KICK : blast ? BLAST : HIT);
    this.cut(l, supported, x, y, strike, breach && !wasLoose);
    if (!l.count) l.speed = 0;
    if (this.link) {
      const row = d.state();
      row.push(l.side, Math.round(x * 1000), Math.round(y * 1000), strike);
      this.link.change(row);
    }
  }

  private strike(l: Leaf, at: THREE.Vector3, from: THREE.Vector3, amount: number, source: string): void {
    const d = l.door;
    // A flame lights it. It does not chop it up.
    if (classifyDamageSource(source) === 'fire') { this.fires.heat(l, WOOD, amount * 0.05); return; }
    local.subVectors(at, l.pivot).applyQuaternion(inverse.copy(l.rotation).invert());
    const x = clamp(local.x, 0, d.width), y = clamp(local.y, 0, d.height);
    const direction = Math.abs(local.z) >= THICKNESS / 2 - 0.002 ? Math.sign(l.side * local.z) : l.sideOf(from);
    if (kicks.has(source)) {
      this.damage(l, d.width - 0.06, 1.15, direction, 0.075, false, true);
    } else {
      const radius = clamp(0.045 + amount * 0.0015, 0.05, 0.48);
      this.damage(l, x, y, direction, radius, false);
    }
  }

  hit(c: RAPIER.Collider, amount: number, source: string, at?: THREE.Vector3): boolean {
    const l = this.owners.get(c.handle);
    if (!l) return false;
    if (amount <= 0 || !l.count) return true;
    const hit = at ?? point.set(l.door.width * 0.5, 1.35, 0).applyQuaternion(l.rotation).add(l.pivot);
    if (this.link?.guest) this.link.request(l.door.id, l.side, hit, amount, source);
    else this.strike(l, hit, this.ctx.player?.position ?? l.pivot, amount, source);
    return true;
  }

  blast(at: THREE.Vector3, radius: number, amount: number): void {
    if (this.link?.guest || amount <= 0) return;
    const reach = radius * Math.min(1, amount / 180);
    let first: Door | null = null;
    for (const d of this.doors) {
      if (d.center.distanceTo(at) > reach + 5) continue;
      for (const l of d.leaves) {
        if (!l.count) continue;
        local.subVectors(at, l.pivot).applyQuaternion(inverse.copy(l.rotation).invert());
        const x = clamp(local.x, 0, d.width), y = clamp(local.y, 0, d.height);
        const r2 = reach * reach - local.z ** 2 - (x - local.x) ** 2 - (y - local.y) ** 2;
        if (r2 <= 0) continue;
        const side = l.sideOf(at), r = Math.sqrt(r2);
        if ((first ??= d) === d) this.damage(l, x, y, side, r, true);
        else this.torn.push(() => { if (l.count) this.damage(l, x, y, side, r, true); });
      }
    }
  }

  /** Finds what each leaf hangs on. `near` is the distance from a point to the nearest part of the building. */
  hang(near: (p: THREE.Vector3) => number): void {
    for (const d of this.doors) for (const l of d.leaves) l.hold = Math.max(0.3, near(l.hinges(point)) + 0.05);
  }

  /** Leaves whose wall has gone, and those of the second door and on that one blast tears. Splitting one is dear, so they go one a frame. */
  private readonly unhung = new Set<Leaf>();
  private readonly torn: (() => void)[] = [];

  /** The wall a leaf hangs on, or the floor under it, has gone (`far` is the distance from a point to what went): it splits and falls. */
  unhang(far: (p: THREE.Vector3) => number): void {
    if (this.link?.guest) return;
    for (const d of this.doors) for (const l of d.leaves) {
      if (!l.count) continue;
      if (far(l.hinges(point)) > l.hold) {
        point.copy(l.pivot).addScaledVector(d.across, l.side * -0.4).y -= 0.2;
        if (far(point) > 0.3) continue;
      }
      this.unhung.add(l);
    }
  }

  private letGo(): void {
    if (this.torn.length) return this.torn.shift()!();
    for (const l of this.unhung) {
      this.unhung.delete(l);
      if (!l.count) continue;
      const { door: d } = l;
      return this.damage(l, d.width / 2, d.height / 2, l.angle < 0 ? -1 : 1, d.height * 2, true);
    }
  }

  hostRequest(id: number, side: number, at: THREE.Vector3, body: THREE.Vector3, amount: number, source: string): void {
    const d = this.doors[id];
    if (!d || !d.leaves.some(l => l.count)) return;
    if (side === 0) {
      if (d.near(body, 3.5)) this.toggle(d, body);
      return;
    }
    const l = d.leaves.find(p => p.side === side);
    if (!l?.count || at.distanceTo(body) > (kicks.has(source) ? 5 : 450)) return;
    local.subVectors(at, l.pivot).applyQuaternion(inverse.copy(l.rotation).invert());
    if (Math.abs(local.z) < 0.45 && Math.abs(local.x - d.width / 2) < d.width / 2 + 0.1 && local.y >= 0 && local.y <= d.height) {
      this.strike(l, at, body, amount, source);
    }
  }

  adopt(row: DoorState, initial = false): void {
    if (!Array.isArray(row) || row.length < 4 || row.length > 12 || !Number.isInteger(row[0])) return;
    const [id, target, a, b, ...motion] = row;
    const d = this.doors[id], loose = target === LOOSE;
    const offset = loose ? 4 : 0;
    if (!d || ![0, 1, -1, LOOSE].includes(target) || (motion.length !== offset && motion.length !== offset + 4)) return;
    const valid = (s: WoodState, n: number) => s === -1 || s === 0 ||
      (Array.isArray(s) && s.length === n / 32 && s.every(v => (v | 0) === v));
    if (!valid(a, d.leaves[0]!.live.length) || !valid(b, d.leaves[1]!.live.length)) return;
    if (!motion.every(n => Number.isInteger(n) && Math.abs(n) <= 22000)) return;
    const released = loose && d.target !== LOOSE;
    if (initial) d.moving = loose;
    if (initial || loose) {
      d.target = target;
      if (!loose) d.swing = target;
    } else this.swing(d, target);
    for (let i = 0; i < 2; i++) {
      const l = d.leaves[i]!, state = i ? b : a;
      if (loose || initial) {
        l.angle = loose ? clamp(motion[i * 2]! / 1000, -STOP, STOP) : d.swing * STOP;
        l.speed = loose ? motion[i * 2 + 1]! / 1000 : 0;
        this.place(l);
      }
      if ((state === -1 && l.whole) || (state === 0 && !l.count)) continue;
      const next = new Uint8Array(l.live.length);
      if (typeof state === 'number') next.fill(state === -1 ? 1 : 0);
      else for (let j = 0; j < next.length; j++) next[j] = (state[j >> 5]! >>> (j & 31)) & 1;
      const strike = !initial && motion[offset] === l.side ? motion[offset + 3]! : 0;
      this.cut(l, next, (motion[offset + 1] ?? 0) / 1000, (motion[offset + 2] ?? 0) / 1000,
        strike, released);
    }
  }

  private toggle(d: Door, from: THREE.Vector3): void {
    if (this.link?.guest) this.link.request(d.id, 0, d.center, 1, 'use');
    else if (d.target === LOOSE) {
      for (const l of d.leaves) if (l.count) {
        const push = Math.abs(l.angle) > 0.8 ? -Math.sign(l.angle) : d.away(from);
        l.impulse(push * 5.5, d.width);
      }
      this.link?.change(d.state());
    } else this.swing(d, d.target ? 0 : Math.sign(d.swing) || d.away(from));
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
    if (!focus?.leaves.some(l => l.count)) focus = undefined;
    if (focus && input.pressed('interact')) this.toggle(focus, p.position);
    const key = focus ? focus.id + '/' + focus.target : '';
    if (key === this.prompt) return;
    this.hide?.();
    this.prompt = key;
    this.hide = focus ? hud?.follow?.(focus.center, '[' + (input.labelFor?.('interact') ?? 'E') + '] ' +
      (focus.target === LOOSE ? 'Push' : focus.target ? 'Close' : 'Open   [' + (input.labelFor?.('melee') ?? 'F') + '] Kick'), '#ffda99') : undefined;
  }

  /** Wait if a closing panel would sweep through the local capsule, including near a wide door's tip. */
  private inSweep(d: Door, next: number): boolean {
    const p = this.ctx.player;
    if (!p?.alive || !d.near(p.position, d.width + 0.5)) return false;
    for (const l of d.leaves) {
      if (!l.count) continue;
      const angle = d.yaw + l.side * next * Math.PI / 2;
      local.subVectors(p.position, l.pivot).applyAxisAngle(UP, -angle);
      const x = -l.side * local.x;
      if (Math.hypot(x - THREE.MathUtils.clamp(x, 0, d.width), local.z) < 0.43) return true;
    }
    return false;
  }

  /** A body presses on a free door only where there is wood. A player can arrest a rebound or walk it back the other way. */
  private push(l: Leaf, p: THREE.Vector3, reach: number, motion?: THREE.Vector3): void {
    const d = l.door;
    local.subVectors(p, l.pivot).applyAxisAngle(UP, -l.yaw);
    const r = clamp(local.x, 0, d.width), gap = Math.hypot(local.x - r, local.z);
    if (gap >= reach + 0.22 || r < 0.08) return;
    // Transfer a runner's momentum before the character controller clips it against the wood.
    const approaching = motion ? Math.max(0, -Math.sign(local.z) * (motion.x * Math.sin(l.yaw) + motion.z * Math.cos(l.yaw))) : 0;
    reach += Math.min(0.22, approaching / 45);
    if (gap >= reach) return;
    if (!l.whole && !l.live[l.timber.at(r, local.y + 1.25)] && !l.live[l.timber.at(r, local.y + 0.65)]) return;
    const side = Math.sign(l.side * local.z) || d.away(p);
    const velocity = Math.min(13, ((reach - gap) * 48 + approaching * 0.72) / Math.max(0.4, r));
    if (l.speed * side >= velocity || side * l.angle >= STOP - 0.002) return;
    l.speed = side * Math.max(velocity, -l.speed * side * 0.22);
    d.pushed = true;
  }

  /** One rotational degree of freedom per vertical hinge. No motor or closing spring after the latch breaks. */
  private freeSwing(d: Door, dt: number): void {
    const guest = this.link?.guest;
    d.stopCooldown -= dt;
    let moving = false;
    for (const l of d.leaves) {
      if (!l.count) continue;
      if (!guest) {
        const p = this.ctx.player;
        if (p?.alive && d.near(p.position, d.width + 0.6)) this.push(l, p.position, 0.54, p.velocity);
        if (this.link) for (const remote of this.link.remotes.values()) {
          const body = remote.char.root;
          if (body.visible && d.near(body.position, d.width + 0.6)) this.push(l, body.position, 0.54);
        }
        const enemies = this.ctx.enemies?.alive;
        for (let i = 0; enemies && i < enemies.length; i++) {
          const body = enemies[i]!.position;
          if (d.near(body, d.width + 0.8)) this.push(l, body, 0.78);
        }
      }
      if (!l.speed) continue;
      if (Math.abs(l.speed) > (d.moving ? 0.35 : 1.2)) {
        if (!d.moving && !moving) this.ctx.audio?.play?.('door_hinge', { position: l.pivot, volume: 0.8 });
        moving = true;
      }
      const before = l.yaw;
      for (let t = dt; t > 0; t -= 1 / 120) {
        const step = Math.min(1 / 120, t);
        l.angle += step * l.speed;
        l.speed = Math.sign(l.speed) * Math.max(0, Math.abs(l.speed) * Math.exp(-2.15 * step) - step * 0.48);
        if (Math.abs(l.angle) >= STOP) {
          l.angle = Math.sign(l.angle) * STOP;
          if (d.stopCooldown <= 0 && Math.abs(l.speed) > 2.5) {
            // Both halves often hit the frame a few milliseconds apart.
            const weight = Math.sqrt(l.count / l.live.length);
            this.ctx.audio?.play?.('door_stop', { position: l.pivot, volume: weight * Math.min(1, Math.abs(l.speed) / 10) });
            d.stopCooldown = 0.095;
          }
          l.speed *= -0.218;
        }
      }
      this.place(l);
      recordPanel(this.ctx, l.collider, l.pivot, before, l.yaw, d.width, d.height, THICKNESS, l.solid);
    }
    d.moving = moving;
    // Both screens integrate between impulses. Only contact with an actor needs a correction.
    d.syncIn -= dt;
    if (this.link && !guest && d.pushed && d.syncIn <= 0) {
      this.link.change(d.state());
      d.pushed = false;
      d.syncIn = 0.1;
    }
  }

  update(dt: number): void {
    this.interact();
    this.letGo();
    this.fx.update(dt);
    this.fires.remote = !!this.link?.guest;
    this.fires.update(dt);
    // Defer reshaping until the hit's penetration and exit queries have finished.
    if (this.dirty.size) this.repack();
    for (const d of this.doors) {
      if (!d.leaves[0]!.count && !d.leaves[1]!.count) continue;
      if (d.splitCooldown > 0) d.splitCooldown -= dt;
      if (d.target === LOOSE) { this.freeSwing(d, dt); continue; }
      d.shock = Math.max(0, d.shock - dt * 0.11);
      if (!d.target && !this.link?.guest) {
        const enemies = this.ctx.enemies?.alive;
        for (let i = 0; enemies && i < enemies.length; i++) {
          const e = enemies[i]!;
          if (!d.near(e.position, 1.32)) continue;
          this.swing(d, Math.sign(d.swing) || d.away(e.position));
          break;
        }
      }
      if (d.target === d.swing) continue;
      if (!d.target && this.ctx.player?.alive && d.near(this.ctx.player.position, 0.55)) continue;
      const next = d.swing + clamp(d.target - d.swing, -dt * 4, dt * 4);
      if (!d.target && this.inSweep(d, next)) continue;
      if (!d.moving) this.ctx.audio?.play?.('door_hinge', { position: d.center, pitch: d.target ? 1.25 : 1.12 });
      d.swing = Math.abs(d.target - next) < 0.01 ? d.target : next;
      d.moving = d.swing !== d.target;
      if (!d.swing) this.ctx.audio?.play?.('door_close', { position: d.center });
      for (const l of d.leaves) {
        const before = l.yaw;
        l.angle = d.swing * STOP;
        this.place(l);
        if (l.count) recordPanel(this.ctx, l.collider, l.pivot, before, l.yaw, d.width, d.height, THICKNESS, l.solid);
      }
    }
  }

  reset(): void {
    this.hide?.();
    this.hide = undefined;
    this.prompt = '';
    this.unhung.clear();
    this.torn.length = 0;
    this.fires.reset();
    this.fx.reset();
    for (const d of this.doors) {
      d.swing = d.target = d.initial;
      d.shock = 0;
      d.moving = false;
      d.stopCooldown = 0;
      d.splitCooldown = 0;
      d.syncIn = 0;
      d.pushed = false;
      for (const l of d.leaves) {
        l.angle = d.swing * STOP;
        l.speed = 0;
        if (l.char) this.blacken(l, 0);
        l.live.fill(1);
        l.count = l.live.length;
        this.dirty.add(l);
      }
    }
    this.repack();
  }

  dispose(): void {
    this.hide?.();
    this.fx.dispose();
    for (const l of this.owners.values()) {
      l.panel?.geometry.dispose();
      this.ctx.physics.world.removeCollider(l.collider, false);
    }
    this.mesh.removeFromParent();
    this.wood.map!.dispose();
    this.wood.dispose();
    for (const m of [this.hardware, this.panels]) { m.dispose(); m.geometry.dispose(); m.material.dispose(); }
  }
}
