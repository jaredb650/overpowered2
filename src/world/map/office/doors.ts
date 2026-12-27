import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type Ctx } from '../../../core/contracts';
import { recordPanel } from '../../../gore/panelMotion';
import { wetFields } from '../../../gore/wetBindings';
import { KICK_SOURCE_OF } from '../../../weapons/melee/kickData';
import type { Debris } from '../../debris';
import { classifyDamageSource } from '../../destructionMaterials';
import { Burning, type Fuel } from '../../flammable';
import { BRIDGE, DOOR_WALLS, type DoorMake, HATCHES, LV, OUTER } from './plan';
import { ROOF_DOOR } from './towerPlan';
import { Cells, HINGES, type LeafState, noise } from './cells';
import { fittings, frame, type Part } from './doorFittings';
import { DoorFx } from './doorFx';
import { addDent, type Dent, dentOf, enamel, pock, Sheet, SHEET } from './sheetmetal';
import { type Craze, crazing, dice, dimmed, FRAME, GLASS, PANE } from './tempered';
import { THICKNESS, Timber, veneer } from './timber';

const V = THREE.Vector3;
const UP = new V(0, 1, 0);
const kicks = new Set(Object.values(KICK_SOURCE_OF).filter(Boolean));
const point = new V(), half = new V(), local = new V(), matrix = new THREE.Matrix4();
const inverse = new THREE.Quaternion(), turn = new THREE.Quaternion(), colour = new THREE.Color();
const OUT = new V(0, 0, 1), BACK = new THREE.Quaternion().setFromAxisAngle(new V(0, 1, 0), Math.PI);
const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
const clamp = THREE.MathUtils.clamp;
const STOP = Math.PI / 2, LOOSE = 2;
// The optional last number on a hit row carries the impulse direction in its sign.
const HIT = 1, BLAST = 2, KICK = 3;
const layouts = new Map<string, Cells>();
/** Steel: what a spot takes before it is torn out, and what shakes the catch free (a kick is 1). */
const TOUGH = 92, CATCH = 1.75;
/** Radians a hatch may swing: from shut, up past its balance, to lying on the car's roof. And what throws it over, rad/s. */
const HATCH_STOP = 2.7, OVER = 7.4;
/** Marks of single rounds kept on all the steel there is. */
const POCKS = 420;
/** The one cell of a glass leaf's 32 that stands for its pane. */
const LIGHT = 11;
/** The leaf itself, not what is fixed to it, metres. */
const THICK: Record<DoorMake, number> = { wood: THICKNESS, steel: SHEET, lift: SHEET, hatch: SHEET, glass: FRAME.depth };
/** Dents, tears and never burns. */
const plate = (m: DoorMake) => m === 'steel' || m === 'lift' || m === 'hatch';
/** The last number of a hit row: its kind in the units, a hit on steel or glass has its force above that, the sign is the way it went. */
const pack = (direction: number, kind: number, force: number) => direction * (kind + 10 * Math.min(2100, Math.round(force)));
/** Solid timber: slow to catch, and a big fire once it has (world/flammable.ts). */
const WOOD: Fuel = { ignite: 1.4, seconds: 26, heat: 0.65, flame: 1.15 };

// An intact or missing leaf costs one integer. Otherwise each word carries 32 fibres.
// A broken latch adds both angles and angular velocities in milliradians and milliradians/s.
export type DoorState = [number, number, LeafState, LeafState, ...number[]];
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
  /** Turns a hatch's leaf flat; a door's own is none. The leaf's hinge line is its local y. */
  readonly base = new THREE.Quaternion();
  /** Where it hangs when shut. A lift door's panel moves along from there. */
  readonly home: THREE.Vector3;
  readonly parts: Part[] = [];
  readonly timber: Cells;
  /** Steel: hollows, what each spot has taken, and which way each missing one went. */
  readonly dents: Dent[] = [];
  readonly wear: Float32Array;
  readonly lips: Int8Array;
  /** Glass: hits the pane has taken. */
  readonly crazes: Craze[] = [];
  /** Its row among the leaves of the same make. */
  row = 0;
  /** Its collider is no longer the plain box; it has rounds' marks on it. */
  cutShape = false;
  marked = false;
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
    if (this.door.make === 'hatch') return out.copy(this.home).addScaledVector(this.door.across, -0.2);
    out.copy(this.home).addScaledVector(this.door.across, this.side * 0.25).y += 1.25;
    return out;
  }

  constructor(ctx: Ctx, readonly door: Door, readonly side: number) {
    const { width, height, id, make } = door;
    this.pivot = door.center.clone();
    if (make === 'hatch') {
      this.pivot.addScaledVector(door.across, -width / 2).addScaledVector(door.normal, -height / 2);
      // Local x runs from the hinge to the catch, y along the hinge, z down out of the ceiling.
      this.base.setFromRotationMatrix(matrix.makeBasis(door.across, door.normal, new V().crossVectors(door.across, door.normal)));
    } else {
      this.pivot.addScaledVector(door.across, side * width);
      this.pivot.y -= 1.25;
    }
    this.home = this.pivot.clone();
    this.slot = id * 2 + Number(side > 0);
    this.stain = new THREE.Color(door.color).multiplyScalar(0.92 + 0.13 * noise(this.slot));
    this.fresh = this.stain.clone();
    const key = [make, width, height, side].join('/'), seed = side > 0 ? 3041 : 1297;
    if (!layouts.has(key)) layouts.set(key, make === 'wood' ? new Timber(width, height, seed) : make === 'glass' ? new Cells(width, height, seed, 8, 4)
      : new Sheet(width, height, seed, make === 'lift' ? [0.97, 0.03] : HINGES));
    this.timber = layouts.get(key)!;
    this.latch = this.timber.at(width - 0.078, make === 'hatch' ? height / 2 : 1.14);
    this.count = this.timber.fibres.length;
    this.live = new Uint8Array(this.count).fill(1);
    this.wear = new Float32Array(this.count);
    this.lips = new Int8Array(this.count);
    this.collider = ctx.physics.addStaticBox(this.pivot, half.set(width / 2, height / 2, THICK[make] / 2), null, make === 'wood' ? 'grate' : make === 'glass' ? 'glass' : 'metal');
    wetFields.get(ctx.physics)?.bind(this.collider, this.pivot, this.rotation, 0, true);
  }

  readonly solid = (x: number, y: number): boolean => this.whole || !!this.live[this.timber.at(x, y)];
  get p(): THREE.Vector3 { return this.pivot; }
  get q(): THREE.Quaternion { return this.rotation; }
  get whole(): boolean { return this.count === this.live.length; }
  get yaw(): number { return this.door.make === 'hatch' ? this.angle : this.door.make === 'lift' ? this.door.yaw + (this.side > 0 ? Math.PI : 0) : this.door.yaw + this.side * this.angle + (this.side > 0 ? Math.PI : 0); }

  /** Glass: the pane is still in. */
  get glazed(): boolean { return this.live[LIGHT] === 1; }

  state(): LeafState {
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
    return Math.sign(this.side * local.subVectors(p, this.pivot).applyQuaternion(inverse.copy(this.rotation).invert()).z) || 1;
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
  /** In an outside wall; and which side of it, along `normal`, is inside. */
  exterior = false;
  inside = 1;
  stopCooldown = 0;
  splitCooldown = 0;

  constructor(ctx: Ctx, readonly id: number, x: number, y: number, z: number, readonly yaw: number, w: number, readonly height: number, readonly color: number,
    readonly make: DoorMake = 'wood', open = false) {
    this.width = make === 'hatch' ? w : w / 2 - (make === 'lift' ? 0.006 : 0.095);
    this.center = new V(x, make === 'hatch' ? y : y + 1.25, z);
    this.across = new V(Math.cos(yaw), 0, -Math.sin(yaw));
    this.normal = new V(-this.across.z, 0, this.across.x);
    this.initial = this.target = this.swing = open ? 1 : 0;
    this.leaves = make === 'hatch' ? [new Leaf(ctx, this, 1)] : [new Leaf(ctx, this, -1), new Leaf(ctx, this, 1)];
  }

  /** Height of the floor it stands on, or that lies under a hatch. */
  get floor(): number { return this.make === 'hatch' ? this.center.y - 2.5 : this.center.y - 1.25; }

  /** The farthest a leaf turns. */
  get stop(): number { return this.make === 'hatch' ? HATCH_STOP : STOP; }

  /** Puts a leaf that is not swinging free where `swing` has it. */
  pose(l: Leaf): void {
    if (this.make === 'lift') l.pivot.copy(l.home).addScaledVector(this.across, l.side * Math.abs(this.swing) * (this.width - 0.05));
    else l.angle = this.swing * this.stop;
  }

  away(p: THREE.Vector3): number {
    return local.subVectors(p, this.center).dot(this.normal) < 0 ? 1 : -1;
  }

  near(p: THREE.Vector3, reach: number): boolean {
    local.subVectors(p, this.center);
    // A hatch is over whoever stands under it, or at their feet.
    if (this.make === 'hatch') return Math.abs(local.y) < 3 && Math.hypot(local.x, local.z) < reach;
    return Math.abs(local.y) < 1.85 && Math.abs(local.dot(this.across)) < this.width + 0.15 && Math.abs(local.dot(this.normal)) < reach;
  }

  state(): DoorState {
    const [a, b] = this.leaves;
    const row: DoorState = [this.id, this.target, a!.state(), b?.state() ?? 0];
    if (this.target === LOOSE) for (const l of this.leaves) row.push(Math.round(l.angle * 1000), Math.round(l.speed * 1000));
    return row;
  }
}

/** One draw for every whole leaf of a make: a box each. */
interface Stock { mesh: THREE.InstancedMesh<THREE.BoxGeometry, THREE.Material>; depth: number; n: number }
/** A round's mark on steel, in its leaf's own frame. */
interface Pock { leaf: Leaf; x: number; y: number; side: number; size: number; turn: number }

/** Mounted after nav sampling. Enemies can plan through a shut pair and push it open on approach. */
export class OfficeDoors {
  readonly doors: Door[] = [];
  readonly mesh = new THREE.Group();
  link: DoorLink | null = null;
  private readonly owners = new Map<number, Leaf>();
  private readonly dirty = new Set<Leaf>();
  private readonly hardware: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  private readonly stocks: Record<'wood' | 'plate' | 'glass', Stock>;
  private readonly pocks: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  private readonly marks: (Pock | null)[] = new Array(POCKS).fill(null);
  private nextMark = 0;
  private readonly wood = new THREE.MeshStandardMaterial({ map: veneer(), vertexColors: true, roughness: 0.63 });
  private readonly steel = new THREE.MeshStandardMaterial({ map: enamel(), vertexColors: true, roughness: 0.46, metalness: 0.42, side: THREE.DoubleSide });
  private readonly crazed = dimmed(new THREE.MeshStandardMaterial({ map: dice(), vertexColors: true, roughness: 0.35, transparent: true, depthWrite: false, side: THREE.DoubleSide }), 1.5);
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
    for (const w of DOOR_WALLS) for (const h of w.holes) {
      const y = h.y0 ?? w.y0;
      if (h.kind !== 'door' || h.y1 - y < 2) continue; // open parapet at the fire escape
      const along = w.axis === 'x', make = h.make ?? 'wood', exterior = OUTER.includes(w) || w === ROOF_DOOR;
      const color = h.paint ?? (make === 'wood' ? (w.glass ? 0xb08c6c : y ? 0xcda680 : 0xa67f5f) : make === 'lift' ? 0x7f868c : make === 'glass' ? 0xffffff : 0x5d6d70);
      const d = new Door(ctx, this.doors.length, along ? h.at : w.at, y, along ? w.at : h.at, along ? 0 : -Math.PI / 2, h.w, h.y1 - y - (make === 'lift' ? 0.09 : 0.11), color, make, h.open);
      d.exterior = exterior;
      // The bar is on the inside of an outside door, and on the side of the stairs' own door people come from.
      d.inside = (along ? -1 : 1) * (Math.sign(w.at) || 1) * (h.bar ?? 1);
      this.doors.push(d);
    }
    // The garage end of the skybridge is framed separately from the building shell.
    const bridge = new Door(ctx, this.doors.length, BRIDGE.x1, LV.f2, (BRIDGE.z0 + BRIDGE.z1) / 2, -Math.PI / 2, BRIDGE.z1 - BRIDGE.z0, 2.86, 0x5d6d70, 'steel');
    bridge.exterior = true;
    this.doors.push(bridge);
    for (const h of HATCHES) this.doors.push(new Door(ctx, this.doors.length, h.x, h.y, h.z, h.yaw, h.w, h.d, 0xb39a55, 'hatch'));
    const leaves = this.doors.flatMap(d => d.leaves), count = Math.max(...leaves.map(l => l.slot)) + 1;
    this.hardware = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.62 }), count * 20);
    const stock = (makes: readonly DoorMake[], material: THREE.Material, depth: number): Stock => {
      let n = 0;
      for (const l of leaves) if (makes.includes(l.door.make)) l.row = n++;
      return { mesh: new THREE.InstancedMesh(new THREE.BoxGeometry(), material, Math.max(1, n)), depth, n };
    };
    this.stocks = {
      wood: stock(['wood'], new THREE.MeshStandardMaterial({ map: this.wood.map, roughness: 0.63 }), THICKNESS),
      plate: stock(['steel', 'lift', 'hatch'], new THREE.MeshStandardMaterial({ map: this.steel.map, roughness: 0.46, metalness: 0.42 }), SHEET),
      glass: stock(['glass'], dimmed(new THREE.MeshStandardMaterial({ color: 0x9fc0c4, roughness: 0.05, transparent: true, opacity: 0.2, depthWrite: false }), 0.5), GLASS),
    };
    const { map, normal } = pock();
    this.pocks = new THREE.InstancedMesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial({
      map, normalMap: normal, roughness: 0.36, metalness: 0.75, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }), POCKS);
    this.mesh.name = 'Office • swing doors';
    const { wood, plate: sheet, glass } = this.stocks;
    this.mesh.add(this.hardware, wood.mesh, sheet.mesh, glass.mesh, this.pocks);
    for (const m of [this.hardware, wood.mesh, sheet.mesh, glass.mesh, this.pocks]) {
      m.material.defines!.OP_WORLD = ''; // scenery: the walls' least light, not the people's
      ctx.render.materials?.patch?.(m.material as THREE.MeshStandardMaterial);
      const clear = m === glass.mesh || m === this.pocks;
      m.castShadow = m.receiveShadow = m.userData.dynamicShadow = !clear;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    for (const m of [this.wood, this.steel, this.crazed]) { m.defines!.OP_WORLD = ''; ctx.render.materials?.patch?.(m); }
    // Crazed glass exists only after a hit: compile its look with the rest.
    const warm = new THREE.Mesh(crazing(0.1, 0.1, []), this.crazed);
    warm.visible = false;
    this.mesh.add(warm);
    this.warm = warm;
    this.fx = new DoorFx(ctx, this.mesh, this.wood, this.steel);
    for (const l of leaves) {
      this.owners.set(l.collider.handle, l);
      this.stockOf(l).mesh.setColorAt(l.row, l.stain);
    }
    for (let i = 0; i < POCKS; i++) this.pocks.setMatrixAt(i, hidden);
    this.reset();
  }

  private readonly warm: THREE.Mesh;

  private stockOf(l: Leaf): Stock {
    const { make } = l.door;
    return this.stocks[make === 'wood' || make === 'glass' ? make : 'plate'];
  }

  owns(c: RAPIER.Collider): boolean { return this.owners.has(c.handle); }

  private blacken(l: Leaf, k: number): void {
    l.char = k;
    l.stain.copy(l.fresh).multiplyScalar(1 - k * 0.93);
    const { mesh } = this.stockOf(l);
    mesh.setColorAt(l.row, l.stain);
    mesh.instanceColor!.needsUpdate = true;
    // A torn leaf carries its colour in its own mesh.
    if (l.panel) this.dirty.add(l);
  }

  /** Heat from a fire near a leaf (world/flammable.ts). Only timber takes it. */
  heat(center: THREE.Vector3, radius: number, energy: number): void {
    if (this.link?.guest) return;
    for (const d of this.doors) {
      if (d.make !== 'wood' || d.center.distanceToSquared(center) > (radius + d.width + 1.6) ** 2) continue;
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
    if (!l || l.door.make !== 'wood') return;
    if (on) this.fires.ignite(l, WOOD, l.char); else this.fires.out(l, true);
  }

  /** The leaf's own mesh, once it is not a plain box any more: torn timber, dented plate, crazed glass. */
  private shape(l: Leaf): THREE.BufferGeometry | null {
    const { timber, door: d } = l;
    if (timber instanceof Timber) return l.whole ? null : timber.geometry(l.live, l.stain);
    if (timber instanceof Sheet) return l.whole && !l.dents.length ? null : timber.geometry(l.live, l.stain, l.dents, l.lips);
    if (!l.glazed || !l.crazes.length) return null;
    const F = FRAME, g = crazing(d.width - 2 * F.side, d.height - F.foot - F.top, l.crazes.map(c => ({ ...c, x: c.x - F.side, y: c.y - F.foot })));
    g.translate(F.side, F.foot, GLASS / 2 + 0.002);
    return g;
  }

  /** Keep the same collider handle for a leaf's lifetime. Only what is solid stops a ray, never a fine splinter or a torn lip. */
  private build(l: Leaf): void {
    const { door: d, parts, collider, timber } = l;
    const { R } = this.ctx.physics;
    const w = d.width, h = d.height, glass = d.make === 'glass';
    l.panel?.removeFromParent();
    l.panel?.geometry.dispose();
    l.panel = undefined;
    parts.length = 0;
    if (collider.isEnabled() !== !!l.count) collider.setEnabled(!!l.count);
    const g = l.count ? this.shape(l) : null, { mesh } = this.stockOf(l);
    if (!l.count || (glass ? !l.glazed : g)) mesh.setMatrixAt(l.row, hidden);
    if (g) {
      l.panel = new THREE.Mesh(g, glass ? this.crazed : plate(d.make) ? this.steel : this.wood);
      l.panel.castShadow = l.panel.receiveShadow = l.panel.userData.dynamicShadow = !glass;
      if (glass) l.panel.renderOrder = 1;
      this.mesh.add(l.panel);
    }
    if (l.count) {
      const torn = (x: number, y: number) => l.whole || !!l.live[timber.at(x, y)];
      const out = (x: number, y: number) => (timber instanceof Sheet && l.dents.length ? timber.bend(l.dents, x, y, 1) : 0);
      const face = l.side < 0 ? d.inside : -d.inside;
      for (const p of fittings(d.make, w, h, d.exterior, !!l.live[l.latch], l.whole, torn, out)) parts.push(d.make === 'steel' && face < 0 ? { ...p, z: -p.z } : p);
    }
    // The box again once it is whole, else the pieces that are left.
    const boxed = !l.count || l.whole;
    if (boxed && l.cutShape) collider.setShape(new R.Cuboid(w / 2, h / 2, THICK[d.make] / 2));
    if (!boxed) {
      let points: Float32Array, faces: Uint32Array;
      if (timber instanceof Timber) ({ points, faces } = { points: g!.getAttribute('position').array as Float32Array, faces: new Uint32Array(g!.index!.array.subarray(0, g!.userData.solidIndices)) });
      else if (timber instanceof Sheet) ({ points, faces } = timber.solid(l.live));
      else ({ points, faces } = boxes(parts.slice(0, 4)));
      collider.setShape(new R.TriMesh(points, faces, R.TriMeshFlags.MERGE_DUPLICATE_VERTICES | R.TriMeshFlags.DELETE_DEGENERATE_TRIANGLES));
    }
    l.cutShape = !boxed;
    this.dropMarks(l);
  }

  private place(l: Leaf): void {
    if (!l.count) return;
    const { door: d, rotation, pivot } = l, { mesh, depth } = this.stockOf(l), glass = d.make === 'glass';
    rotation.setFromAxisAngle(UP, l.yaw).premultiply(l.base);
    point.set(d.width / 2, d.height / 2, 0).applyQuaternion(rotation).add(pivot);
    l.collider.setTranslation(l.cutShape ? pivot : point);
    l.collider.setRotation(rotation);
    if (l.panel) { l.panel.position.copy(pivot); l.panel.quaternion.copy(rotation); }
    if (glass ? l.glazed : !l.panel) {
      const F = FRAME;
      if (glass) point.set(d.width / 2, (d.height + F.foot - F.top) / 2, 0).applyQuaternion(rotation).add(pivot);
      mesh.setMatrixAt(l.row, matrix.compose(point, rotation, glass ? half.set(d.width - 2 * F.side, d.height - F.foot - F.top, depth) : half.set(d.width, d.height, depth)));
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.placeHardware(l);
    if (l.marked) for (let i = 0; i < POCKS; i++) if (this.marks[i]?.leaf === l) this.placeMark(i);
  }

  private placeHardware(l: Leaf): void {
    const { rotation, pivot } = l;
    for (let i = 0; i < l.parts.length; i++) {
      const p = l.parts[i]!;
      point.set(p.x, p.y, p.z).applyQuaternion(rotation).add(pivot);
      this.hardware.setMatrixAt(l.start + i, matrix.compose(point, rotation, half.set(p.w, p.h, p.d)));
    }
    this.hardware.instanceMatrix.needsUpdate = true;
  }

  // ---- a round's mark on steel ------------------------------------------------------------------------------------

  private mark(l: Leaf, x: number, y: number, side: number, force: number): void {
    const i = this.nextMark, size = clamp(0.028 + force * 0.0011, 0.034, 0.12);
    this.nextMark = (i + 1) % POCKS;
    this.marks[i] = { leaf: l, x: clamp(x, 0.02, l.door.width - 0.02), y: clamp(y, 0.02, l.door.height - 0.02), side, size, turn: noise(i * 7 + Math.round(x * 900)) * 6.28 };
    l.marked = true;
    this.placeMark(i);
  }

  private placeMark(i: number): void {
    const m = this.marks[i]!, { leaf: l } = m, bent = l.timber instanceof Sheet ? l.timber.bend(l.dents, m.x, m.y, m.side) : 0;
    point.set(m.x, m.y, bent + m.side * (SHEET / 2 + 0.0015)).applyQuaternion(l.rotation).add(l.pivot);
    turn.setFromAxisAngle(OUT, m.turn);
    if (m.side < 0) turn.premultiply(BACK);
    this.pocks.setMatrixAt(i, matrix.compose(point, turn.premultiply(l.rotation), half.setScalar(m.size)));
    this.pocks.instanceMatrix.needsUpdate = true;
  }

  /** Marks go with the metal they are on. */
  private dropMarks(l: Leaf): void {
    if (!l.marked) return;
    for (let i = 0; i < POCKS; i++) {
      const m = this.marks[i];
      if (m?.leaf !== l || (l.count && l.live[l.timber.at(m.x, m.y)])) continue;
      this.marks[i] = null;
      this.pocks.setMatrixAt(i, hidden);
    }
    this.pocks.instanceMatrix.needsUpdate = true;
  }

  // -----------------------------------------------------------------------------------------------------------------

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
    for (const { mesh } of Object.values(this.stocks)) mesh.instanceMatrix.needsUpdate = true;
    this.hardware.count = i;
    if (this.hardware.instanceColor) this.hardware.instanceColor.needsUpdate = true;
    this.dirty.clear();
  }

  private sound(l: Leaf, id: string, position: THREE.Vector3, over: { volume?: number; pitch?: number } = {}): void {
    this.ctx.audio?.play?.(l.door.make === 'wood' ? id : `${plate(l.door.make) ? 'steel' : 'tempered'}_${id}`, { position, ...over });
  }

  private swing(d: Door, target: number): void {
    if (d.target === target || d.target === LOOSE) return;
    d.target = target;
    if (d.make === 'lift') this.ctx.audio?.play?.(target ? 'lift_open' : 'lift_close', { position: d.center });
    else if (target && !d.swing) this.sound(d.leaves[0]!, 'door_open', d.center);
    if (d.make === 'hatch') { d.target = LOOSE; d.moving = false; d.leaves[0]!.speed = OVER; }
    if (!this.link?.guest) this.link?.change(d.state());
  }

  /** Somebody puts his shoulder to it: it flies open away from him (a stack going in, outpost/scenes.ts). Host. */
  force(d: Door, from: THREE.Vector3): void {
    if (d.target || !d.leaves.some(l => l.count) || d.make === 'lift' || d.make === 'hatch') return;
    this.sound(d.leaves[0]!, 'door_kick', d.center);
    this.swing(d, Math.sign(d.swing) || d.away(from));
    // Most of the way already: it was not opened, it was hit.
    d.swing = d.target * 0.35;
  }

  /** Somebody pulls it to behind him (outpost/scenes.ts). Host. */
  shut(d: Door): void {
    if (d.target === 0 || d.target === LOOSE || d.make === 'lift' || d.make === 'hatch') return;
    this.swing(d, 0);
  }

  /** Apply the same fracture on the host and on guests, including which cut made a whole section drop. */
  private cut(l: Leaf, next: Uint8Array, x: number, y: number, strike: number, released: boolean): void {
    const before = l.live, { door: d } = l;
    const kind = Math.abs(strike) % 10, force = Math.floor(Math.abs(strike) / 10), direction = Math.sign(strike), blast = kind === BLAST;
    // A second kick can still push a door whose latch is already gone.
    if (kind === KICK) this.sound(l, 'door_kick', d.make === 'hatch' ? l.pivot : d.center);
    const same = before.every((v, i) => v === next[i]);
    if (strike && plate(d.make)) this.batter(l, x, y, direction, kind, force, same);
    else if (strike && d.make === 'glass' && l.glazed && next[LIGHT]) this.star(l, x, y, force);
    if (same) return;
    l.live = next;
    l.count = next.reduce((n, v) => n + v, 0);
    this.dirty.add(l);
    if (!strike) return;
    const at = new V(x, y, 0).applyQuaternion(l.rotation).add(l.pivot);
    const impulse = new V(0, 0, -l.side * direction).applyQuaternion(l.rotation);
    const lost = before.map((v, i) => v && !next[i] ? 1 : 0);
    const n = lost.reduce((sum, v) => sum + v, 0);
    if (!n) return;
    if (d.make === 'glass') return this.shattered(l, before, next, at, impulse, blast);
    const size = plate(d.make) ? clamp(Math.sqrt(n / 2), 0.8, 2.2) : clamp(Math.sqrt(n / 6), 0.85, 2.2);
    this.fx.burst(at, impulse, d.floor, size, blast, plate(d.make) ? 'steel' : 'wood');
    if (kind !== KICK) {
      if (blast || !l.count || n > (plate(d.make) ? 9 : 24)) {
        // One blast can tear off both leaves, even across two network updates.
        if (d.splitCooldown <= 0) this.sound(l, 'door_split', at);
        d.splitCooldown = 0.075;
      } else this.sound(l, released ? 'door_latch' : 'door_hit', at);
    }
    if (plate(d.make)) lost.forEach((v, i) => { if (v) l.lips[i] = l.side < 0 ? direction : -direction; });
    if (lost[l.latch] && d.make !== 'lift') {
      const grip = new V(d.width - 0.116, d.make === 'hatch' ? d.height / 2 : 1.15, 0).applyQuaternion(l.rotation).add(l.pivot);
      this.debris.throw('steelDark', grip, l.rotation, half.set(0.022, 0.165, 0.023), impulse.clone().multiplyScalar(4), 18);
    }
    const { timber } = l;
    if (timber instanceof Timber) { if (n >= 5) this.fx.fall(timber, lost, piece => timber.geometry(piece, l.stain), l.pivot, l.rotation, impulse, at, blast, 'wood'); }
    else if (timber instanceof Sheet) this.fx.fall(timber, lost, piece => timber.geometry(piece, l.stain, l.dents, l.lips), l.pivot, l.rotation, impulse, at, blast, 'steel');
  }

  /** Steel takes a hit: a hollow, a pock, sparks off it and the note it gives. */
  private batter(l: Leaf, x: number, y: number, direction: number, kind: number, force: number, held: boolean): void {
    // The face it was struck on, in the leaf's own frame.
    const face = l.side * direction, broad = kind !== HIT;
    addDent(l.dents, dentOf(x, y, face, force, broad));
    this.dirty.add(l);
    const at = new V(x, y, face * SHEET / 2).applyQuaternion(l.rotation).add(l.pivot), out = new V(0, 0, face).applyQuaternion(l.rotation);
    if (!broad) {
      this.mark(l, x, y, face, force);
      this.ctx.fx?.sparks?.(at, out, 4 + Math.min(8, Math.round(force * 0.1)), 0xffc47a);
      if (held) this.sound(l, 'door_hit', at, { volume: clamp(0.5 + force * 0.008, 0.5, 1) });
    } else if (kind === KICK) this.ctx.fx?.sparks?.(at, out, 3, 0xffc47a);
  }

  /** Toughened glass takes a hit and holds: it crazes round it. */
  private star(l: Leaf, x: number, y: number, force: number): void {
    l.crazes.push({ x, y, k: clamp(force / PANE, 0.12, 0.8) });
    if (l.crazes.length > 6) l.crazes.shift();
    this.dirty.add(l);
    const at = new V(x, y, 0).applyQuaternion(l.rotation).add(l.pivot);
    this.sound(l, 'door_hit', at);
    this.fx.burst(at, new V(0, 0, 1).applyQuaternion(l.rotation), l.door.floor, 0.5, false, 'glass');
  }

  /** The pane goes, all at once, in dice from top to bottom; with a hard enough blow its frame as well. */
  private shattered(l: Leaf, before: Uint8Array, next: Uint8Array, at: THREE.Vector3, impulse: THREE.Vector3, blast: boolean): void {
    const { door: d } = l, F = FRAME;
    if (before[LIGHT] && !next[LIGHT]) {
      l.crazes.length = 0;
      point.set(d.width / 2, (d.height + F.foot - F.top) / 2, 0).applyQuaternion(l.rotation).add(l.pivot);
      this.ctx.events?.emit?.('world:glassBreak', { position: at });
      this.sound(l, 'door_split', at);
      // No shards: thousands of blunt dice, from its head to its foot, that drop more than they fly.
      for (let i = 0; i < 9; i++) this.fx.burst(new V(d.width * (0.15 + 0.7 * noise(i * 3 + l.slot)), F.foot + (i + 0.5) / 9 * (d.height - F.foot - F.top), 0).applyQuaternion(l.rotation).add(l.pivot), impulse, d.floor, blast ? 1.8 : 1.4, false, 'glass');
      this.ctx.fx?.haze?.(point, impulse, 1.1);
    }
    if (l.count) return;
    for (const p of frame(d.width, d.height).slice(0, 4)) {
      point.set(p.x, p.y, 0).applyQuaternion(l.rotation).add(l.pivot);
      this.debris.throw('steelDark', point, l.rotation, half.set(p.w / 2, p.h / 2, p.d / 2), impulse.clone().multiplyScalar(4 + 3 * noise(p.x * 90 + l.slot)), 9);
    }
  }

  /** What a hit does to a leaf of this make, and then everybody is told. */
  private damage(l: Leaf, x: number, y: number, direction: number, radius: number, blast: boolean, kick = false, force = radius * 200): void {
    const d = l.door, kind = kick ? KICK : blast ? BLAST : HIT;
    if (d.make === 'glass') return this.chip(l, x, y, direction, radius, kind, force);
    if (plate(d.make)) return this.beat(l, x, y, direction, radius, kind, force);
    const timber = l.timber;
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
    // A kick drives both halves apart. A hit farther from the hinge carries more torque.
    if (breach) this.free(l, x, direction, kick ? 17 : blast ? 9 + Math.min(12, radius * 7) : Math.min(15, 5.6 + radius * 23), kick);
    else if (wasLoose) l.impulse(direction * (1.2 + radius * 8), x);
    this.finish(l, supported, x, y, direction * kind, breach && !wasLoose);
  }

  /** The catch is gone: both halves swing, the one that was struck the harder. */
  private free(l: Leaf, x: number, direction: number, force: number, kick: boolean): void {
    const d = l.door, was = d.target === LOOSE;
    d.target = LOOSE;
    l.impulse(direction * force, kick ? d.width : x);
    const other = d.leaves[l.side < 0 ? 1 : 0];
    if (!was && other?.count) other.impulse(direction * force * (kick ? 0.77 : 0.26), d.width);
  }

  private finish(l: Leaf, next: Uint8Array, x: number, y: number, strike: number, released: boolean): void {
    this.cut(l, next, x, y, strike, released);
    if (!l.count) l.speed = 0;
    if (!this.link) return;
    const row = l.door.state();
    row.push(l.side, Math.round(x * 1000), Math.round(y * 1000), strike);
    this.link.change(row);
  }

  /** Steel: a round hollows it, and the spot that has had enough is torn out. A kick bends it and shakes the catch; a big blast takes the leaf. */
  private beat(l: Leaf, x: number, y: number, direction: number, radius: number, kind: number, force: number): void {
    const d = l.door, { timber } = l, next = l.live.slice(), was = d.target === LOOSE;
    if (kind === BLAST) {
      // Close to something big nothing holds; farther off it is torn open, and past that only stove in.
      const hole = radius > 2.1 ? Infinity : radius * 0.5 - 0.22;
      for (let i = 0; i < next.length; i++) if (next[i]) {
        const f = timber.fibres[i]!, dist = Math.hypot(f.x - x, f.y - y);
        if (dist < hole * (0.75 + 0.5 * noise(i * 3 + l.slot))) next[i] = 0;
      }
      force = 60 + radius * 150;
    } else {
      const wide = kind === KICK ? 0 : 0.06 + force * 0.0009;
      for (let i = 0; i < next.length; i++) if (next[i] && wide) {
        const f = timber.fibres[i]!, k = i === timber.at(x, y) ? 1 : clamp(1.35 - Math.hypot(f.x - x, f.y - y) / wide, 0, 1) * 0.7;
        if (k > 0 && (l.wear[i] = l.wear[i]! + force * k) > TOUGH * (0.8 + 0.4 * noise(i + l.slot * 31))) next[i] = 0;
      }
    }
    const supported = timber.connected(next, timber.anchors), left = supported.reduce((n, v) => n + v, 0);
    // Too little of it to hang there: the rest goes too.
    if (left < supported.length * (d.make === 'lift' ? 0.5 : 0.3)) supported.fill(0);
    const strike = pack(direction, kind, force);
    if (d.make === 'lift') return this.finish(l, supported, x, y, strike, false);
    // A hatch is small and light, and lies on its catch: a round anywhere on it jolts that. On a door it has to land near it.
    if (!was) d.shock += kind === KICK ? 1.05 : kind === BLAST ? radius * 2.4 : (force / 60) * clamp(1.1 - Math.hypot(x - d.width, y - (d.make === 'hatch' ? d.height / 2 : 1.12)) / 0.42, d.make === 'hatch' ? 0.35 : 0, 1);
    const breach = !supported[l.latch] || d.shock >= (d.make === 'hatch' ? CATCH * 0.45 : CATCH);
    if (breach && !was) supported[l.latch] = 0;
    // Shot off its catch from below a hatch goes right over.
    if (breach && !was && d.make === 'hatch' && direction > 0) l.speed = OVER;
    else if (breach) this.free(l, x, direction, kind === KICK ? 13 : kind === BLAST ? 7 + Math.min(12, radius * 5) : Math.min(9, 1.5 + force * 0.03), kind === KICK);
    else if (was) l.impulse(direction * (0.7 + force * (d.make === 'hatch' ? 0.07 : 0.02)), x);
    if (breach) d.target = LOOSE;
    this.finish(l, supported, x, y, strike, breach && !was);
  }

  /** Glass: three rounds or two kicks to a pane, one blast. The frame is left on its hinges by anything short of a big one. */
  private chip(l: Leaf, x: number, y: number, direction: number, radius: number, kind: number, force: number): void {
    const d = l.door, next = l.live.slice();
    if (kind === BLAST) { if (radius > 1.5) next.fill(0); else next[LIGHT] = 0; force = 200; }
    else if (l.glazed) {
      // Even a needle of a round is felt by the whole pane, and no single one of a rifle's goes through it at once.
      l.wear[LIGHT] = l.wear[LIGHT]! + clamp(force, 9, PANE * (kind === KICK ? 0.6 : 0.8));
      if (l.wear[LIGHT]! >= PANE) next[LIGHT] = 0;
    }
    const was = d.target === LOOSE;
    if (!was) d.shock += kind === KICK ? 1 : kind === BLAST ? radius * 3 : 0;
    const breach = !was && d.shock >= 1;
    if (breach || was) this.free(l, kind === KICK ? d.width : x, direction, kind === KICK ? 12 : kind === BLAST ? 8 + radius * 5 : 1.2, kind === KICK);
    this.finish(l, next, x, y, pack(direction, kind, force), breach);
  }

  private strike(l: Leaf, at: THREE.Vector3, from: THREE.Vector3, amount: number, source: string): void {
    const d = l.door;
    // A flame lights it. It does not chop it up.
    if (classifyDamageSource(source) === 'fire') { if (d.make === 'wood') this.fires.heat(l, WOOD, amount * 0.05); return; }
    local.subVectors(at, l.pivot).applyQuaternion(inverse.copy(l.rotation).invert());
    const x = clamp(local.x, 0, d.width), y = clamp(local.y, 0, d.height);
    const direction = Math.abs(local.z) >= THICK[d.make] / 2 - 0.002 ? Math.sign(l.side * local.z) : l.sideOf(from);
    if (kicks.has(source)) {
      // Steel and glass take the boot where it lands; a wooden pair gives at the catch.
      const soft = d.make === 'wood';
      this.damage(l, soft ? d.width - 0.06 : x, soft ? 1.15 : y, direction, 0.075, false, true, Math.max(45, amount));
    } else {
      const radius = clamp(0.045 + amount * 0.0015, 0.05, 0.48);
      this.damage(l, x, y, direction, radius, false, false, amount);
    }
  }

  hit(c: RAPIER.Collider, amount: number, source: string, at?: THREE.Vector3): boolean {
    const l = this.owners.get(c.handle);
    if (!l) return false;
    if (amount <= 0 || !l.count) return true;
    const hit = at ?? point.set(l.door.width * 0.5, Math.min(1.35, l.door.height / 2), 0).applyQuaternion(l.rotation).add(l.pivot);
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
        point.copy(l.home).addScaledVector(d.across, l.side * -0.4).y -= 0.2;
        if (d.make === 'hatch' || far(point) > 0.3) continue;
      }
      this.unhung.add(l);
    }
  }

  /** Every leaf in this box is gone, with no sound and no pieces. */
  clearOut(box: THREE.Box3): void {
    if (this.link?.guest) return;
    for (const d of this.doors) if (box.containsPoint(d.center)) for (const l of d.leaves) {
      if (!l.count) continue;
      l.live.fill(0);
      l.count = l.speed = 0;
      this.fires.forget(l);
      this.unhung.delete(l);
      this.dirty.add(l);
      this.link?.change(d.state());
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
    if (Math.abs(local.z) < 0.45 && Math.abs(local.x - d.width / 2) < d.width / 2 + 0.1 && local.y >= -0.02 && local.y <= d.height + 0.02) {
      this.strike(l, at, body, amount, source);
    }
  }

  adopt(row: DoorState, initial = false): void {
    if (!Array.isArray(row) || row.length < 4 || row.length > 12 || !Number.isInteger(row[0])) return;
    const [id, target, a, b, ...motion] = row;
    const d = this.doors[id], loose = target === LOOSE;
    if (!d) return;
    const offset = loose ? d.leaves.length * 2 : 0;
    if (![0, 1, -1, LOOSE].includes(target) || (motion.length !== offset && motion.length !== offset + 4)) return;
    const valid = (s: LeafState, n: number) => s === -1 || s === 0 ||
      (Array.isArray(s) && s.length === n / 32 && s.every(v => (v | 0) === v));
    if (!valid(a, d.leaves[0]!.live.length) || (d.leaves[1] ? !valid(b, d.leaves[1].live.length) : b !== 0)) return;
    if (!motion.every(n => Number.isInteger(n) && Math.abs(n) <= 22000)) return;
    const released = loose && d.target !== LOOSE;
    if (initial) d.moving = loose;
    if (initial || loose) {
      if (released && !initial && d.make === 'hatch') this.sound(d.leaves[0]!, 'door_open', d.center);
      d.target = target;
      if (!loose) d.swing = target;
    } else this.swing(d, target);
    for (let i = 0; i < d.leaves.length; i++) {
      const l = d.leaves[i]!, state = i ? b : a;
      if (loose || initial) {
        if (loose) l.angle = clamp(motion[i * 2]! / 1000, -d.stop, d.stop); else d.pose(l);
        l.speed = loose ? motion[i * 2 + 1]! / 1000 : 0;
        this.place(l);
      }
      const strike = !initial && motion[offset] === l.side ? motion[offset + 3]! : 0;
      if (((state === -1 && l.whole) || (state === 0 && !l.count)) && !(strike && l.count && d.make !== 'wood')) continue;
      const next = new Uint8Array(l.live.length);
      if (typeof state === 'number') next.fill(state === -1 ? 1 : 0);
      else for (let j = 0; j < next.length; j++) next[j] = (state[j >> 5]! >>> (j & 31)) & 1;
      this.cut(l, next, (motion[offset + 1] ?? 0) / 1000, (motion[offset + 2] ?? 0) / 1000,
        strike, released);
    }
  }

  private toggle(d: Door, from: THREE.Vector3): void {
    if (this.link?.guest) this.link.request(d.id, 0, d.center, 1, 'use');
    else if (d.target === LOOSE) {
      for (const l of d.leaves) if (l.count) {
        if (d.make === 'hatch') { l.speed = l.angle > STOP ? -OVER : OVER; continue; }
        const push = Math.abs(l.angle) > 0.8 ? -Math.sign(l.angle) : d.away(from);
        l.impulse(push * 5.5, d.width);
      }
      this.link?.change(d.state());
    } else this.swing(d, d.target ? 0 : d.make === 'lift' ? 1 : Math.sign(d.swing) || d.away(from));
  }

  private interact(): void {
    const { player: p, input, hud, physics } = this.ctx;
    let focus: Door | undefined;
    if (p?.alive && p.eye instanceof THREE.Vector3 && p.forward instanceof THREE.Vector3 && typeof input?.pressed === 'function') {
      // Aiming through the empty opening also closes an open pair from either side.
      const hit = physics.raycast(p.eye, p.forward, 2.6, CG.World);
      if (hit?.collider) focus = this.owners.get(hit.collider.handle)?.door;
      if (!focus) for (const d of this.doors) {
        if (!d.target || d.make === 'hatch' || !d.near(p.position, 2.5)) continue;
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
    this.hide = focus ? hud?.follow?.(focus.center, '[' + (input.labelFor?.('interact') ?? 'E') + '] ' + this.says(focus), '#ffda99') : undefined;
  }

  private says(d: Door): string {
    if (d.make === 'hatch') return d.target === LOOSE && d.leaves[0]!.angle > STOP ? 'Shut the hatch' : 'Open the hatch';
    if (d.make === 'lift') return d.target ? 'Close' : 'Open the lift';
    return d.target === LOOSE ? 'Push' : d.target ? 'Close' : 'Open   [' + (this.ctx.input.labelFor?.('melee') ?? 'F') + '] Kick';
  }

  /** Wait if a closing panel would sweep through the local capsule, including near a wide door's tip. */
  private inSweep(d: Door, next: number): boolean {
    const p = this.ctx.player;
    if (!p?.alive || !d.near(p.position, d.width + 0.5)) return false;
    // A lift door shuts across the opening: whoever stands in it keeps it open.
    if (d.make === 'lift') return d.near(p.position, 0.6);
    for (const l of d.leaves) {
      if (!l.count) continue;
      const angle = d.yaw + l.side * next * Math.PI / 2;
      local.subVectors(p.position, l.pivot).applyAxisAngle(UP, -angle);
      const x = -l.side * local.x;
      if (Math.hypot(x - THREE.MathUtils.clamp(x, 0, d.width), local.z) < 0.43) return true;
    }
    return false;
  }

  /** A body presses on a free door only where there is something of it. A player can arrest a rebound or walk it back the other way. */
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
    // Steel is heavier to shift than a wooden leaf.
    const velocity = Math.min(13, ((reach - gap) * 48 + approaching * 0.72) / Math.max(0.4, r)) * (d.make === 'steel' ? 0.8 : 1);
    if (l.speed * side >= velocity || side * l.angle >= STOP - 0.002) return;
    l.speed = side * Math.max(velocity, -l.speed * side * 0.22);
    d.pushed = true;
  }

  /** Whoever comes up under a flap that nothing holds shut lifts it on their head. */
  private brush(l: Leaf, feet: THREE.Vector3, height: number): void {
    const { door: d } = l;
    for (const up of [0.3, height * 0.55, height - 0.2]) {
      local.copy(feet); local.y += up;
      local.sub(l.pivot).applyQuaternion(inverse.copy(l.rotation).invert());
      if (local.x < 0.05 || local.x > d.width + 0.25 || local.y < -0.3 || local.y > d.height + 0.3 || Math.abs(local.z) > 0.46) continue;
      // Away from the body: up off a head under it, down under a foot on it.
      const push = Math.sign(local.z) || 1, speed = 1.5 + (0.5 - Math.abs(local.z)) * 14;
      if (l.speed * push < speed) { l.speed = push * speed; d.pushed = true; }
      return;
    }
  }

  /** A flap on a level hinge: thrown up past its balance it falls over onto the car's roof, short of that it drops shut again, and catches if it can. */
  private hatch(d: Door, l: Leaf, dt: number): boolean {
    const guest = this.link?.guest, p = this.ctx.player;
    if (!guest && p?.alive && Math.abs(p.position.y - d.center.y) < 3.2 && Math.hypot(p.position.x - d.center.x, p.position.z - d.center.z) < d.width + 0.7) this.brush(l, p.position, 1.8);
    // At rest shut, or lying open.
    if (Math.abs(l.speed) < 0.15 && (l.angle <= 0 || l.angle >= HATCH_STOP)) { l.speed = 0; return false; }
    for (let t = dt; t > 0; t -= 1 / 120) {
      const step = Math.min(1 / 120, t);
      l.speed -= (Math.cos(l.angle) * 13.5 + l.speed * 0.5) * step;
      l.angle += l.speed * step;
      if (l.angle <= 0) {
        l.angle = 0;
        // Shut, if there is a catch to hold it.
        if (l.live[l.latch] && l.speed < -0.6 && !guest) { l.speed = 0; d.target = d.swing = 0; this.sound(l, 'door_close', d.center); this.link?.change(d.state()); return false; }
        if (d.stopCooldown <= 0 && l.speed < -1.5) { this.sound(l, 'door_stop', l.pivot, { volume: 0.7 }); d.stopCooldown = 0.1; }
        l.speed *= l.speed > -0.8 ? 0 : -0.25;
      } else if (l.angle > HATCH_STOP) {
        l.angle = HATCH_STOP;
        if (d.stopCooldown <= 0 && l.speed > 1.5) { this.sound(l, 'door_stop', l.pivot, { volume: Math.min(1, l.speed / 7) }); d.stopCooldown = 0.1; }
        l.speed *= l.speed < 0.8 ? 0 : -0.28;
      }
    }
    if (Math.abs(l.speed) > 1.6 && !d.moving) this.sound(l, 'door_hinge', l.pivot);
    return Math.abs(l.speed) > 0.5;
  }

  /** One rotational degree of freedom per vertical hinge. No motor or closing spring after the latch breaks. */
  private freeSwing(d: Door, dt: number): void {
    const guest = this.link?.guest;
    d.stopCooldown -= dt;
    let moving = false;
    for (const l of d.leaves) {
      if (!l.count) continue;
      if (d.make === 'hatch') {
        const was = l.angle;
        moving = this.hatch(d, l, dt);
        if (l.angle !== was) this.place(l);
        continue;
      }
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
        if (!d.moving && !moving) this.sound(l, 'door_hinge', l.pivot, { volume: 0.8 });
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
            this.sound(l, 'door_stop', l.pivot, { volume: weight * Math.min(1, Math.abs(l.speed) / 10) });
            d.stopCooldown = 0.095;
          }
          l.speed *= -0.218;
        }
      }
      this.place(l);
      recordPanel(this.ctx, l.collider, l.pivot, before, l.yaw, d.width, d.height, THICK[d.make], l.solid);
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
      if (!d.leaves.some(l => l.count)) continue;
      if (d.splitCooldown > 0) d.splitCooldown -= dt;
      if (d.target === LOOSE) { this.freeSwing(d, dt); continue; }
      if (d.shock) d.shock = Math.max(0, d.shock - dt * 0.11);
      if (!d.target && d.make !== 'hatch' && !this.link?.guest) {
        const enemies = this.ctx.enemies?.alive;
        for (let i = 0; enemies && i < enemies.length; i++) {
          const e = enemies[i]!;
          if (!d.near(e.position, 1.32)) continue;
          this.swing(d, d.make === 'lift' ? 1 : Math.sign(d.swing) || d.away(e.position));
          break;
        }
      }
      if (d.target === d.swing) continue;
      if (!d.target && this.ctx.player?.alive && d.near(this.ctx.player.position, 0.55)) continue;
      const rate = d.make === 'lift' ? 1.15 : d.make === 'wood' ? 4 : 3.2;
      const next = d.swing + clamp(d.target - d.swing, -dt * rate, dt * rate);
      if (!d.target && this.inSweep(d, next)) continue;
      if (!d.moving && d.make !== 'lift') this.sound(d.leaves[0]!, 'door_hinge', d.center, { pitch: d.target ? 1.25 : 1.12 });
      d.swing = Math.abs(d.target - next) < 0.01 ? d.target : next;
      d.moving = d.swing !== d.target;
      if (!d.swing && d.make !== 'lift') this.sound(d.leaves[0]!, 'door_close', d.center);
      for (const l of d.leaves) {
        const before = l.yaw;
        d.pose(l);
        this.place(l);
        if (l.count && d.make !== 'lift') recordPanel(this.ctx, l.collider, l.pivot, before, l.yaw, d.width, d.height, THICK[d.make], l.solid);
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
    for (let i = 0; i < POCKS; i++) if (this.marks[i]) { this.marks[i] = null; this.pocks.setMatrixAt(i, hidden); }
    this.pocks.instanceMatrix.needsUpdate = true;
    for (const d of this.doors) {
      d.swing = d.target = d.initial;
      d.shock = 0;
      d.moving = false;
      d.stopCooldown = 0;
      d.splitCooldown = 0;
      d.syncIn = 0;
      d.pushed = false;
      for (const l of d.leaves) {
        l.angle = 0;
        l.pivot.copy(l.home);
        d.pose(l);
        l.speed = 0;
        if (l.char) this.blacken(l, 0);
        l.live.fill(1);
        l.wear.fill(0);
        l.lips.fill(0);
        l.dents.length = l.crazes.length = 0;
        l.marked = false;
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
    this.warm.geometry.dispose();
    for (const m of [this.wood, this.steel, this.crazed]) { m.map!.dispose(); m.dispose(); }
    this.pocks.material.normalMap!.dispose();
    this.pocks.material.map!.dispose();
    for (const m of [this.hardware, this.pocks, ...Object.values(this.stocks).map(s => s.mesh)]) { m.dispose(); m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
  }
}

/** Boxes as triangles, for the physics: a glass leaf's frame once its pane has gone. */
function boxes(parts: readonly Part[]): { points: Float32Array; faces: Uint32Array } {
  const points: number[] = [], faces: number[] = [];
  for (const p of parts) {
    const b = points.length / 3;
    for (let i = 0; i < 8; i++) points.push(p.x + (i & 1 ? 0.5 : -0.5) * p.w, p.y + (i & 2 ? 0.5 : -0.5) * p.h, p.z + (i & 4 ? 0.5 : -0.5) * p.d);
    for (const [a, c, d, e] of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]] as const) faces.push(b + a, b + c, b + d, b + a, b + d, b + e);
  }
  return { points: new Float32Array(points), faces: new Uint32Array(faces) };
}
