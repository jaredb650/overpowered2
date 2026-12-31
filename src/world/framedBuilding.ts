/**
 * How a framed building comes down (docs/notes/world.md, "The Office comes apart"). DestructionManager owns the pieces, their
 * bodies and their fracture; this decides which of them go, in what order and how many in one frame:
 *
 *   blast()  a burst becomes a list of members by distance. The nearest break at once, the rest over the next frames.
 *   solve()  structuralFrame.ts says what still stands. What does not waits its turn, sags, then falls.
 *   landed() a falling piece hurts the floor it hits, breaks up or lies there, and leaves rubble that can be walked over.
 *
 * Every limit is a count per frame, never a clock, so the same strikes break the same pieces on every machine.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, PRESSURE_WAVE } from '../core/contracts';
import { type CrashHit, spares } from '../core/gameplay';
import { clamp } from '../core/math';
import { groups } from '../physics/Physics';
import type { DestructionManager, NukeSweepState, StructuralCluster, StructuralNode } from './destruction';
import { classifyDamageSource, damageMultiplierForMaterial, isSmallBoreSource, type DamageClass } from './destructionMaterials';
import { FallingTower } from './fallingTower';
import { brokenMasonry } from './fractureSurface';
import { asBuilt, findHolds, linkFrame, ofTower, solveFrame, towerBreak, towerFootings } from './structuralFrame';
import { noise } from './structuralFracture';
import { slabAt, slabStock, type Slab } from './rubbleSlabs';
import type { Placed, SkinPart, StructuralSkin } from './structuralSkin';

/** Share of a blast's radius within which masonry feels it. */
export const BLAST_REACH = 0.55;
/** Broken at once when a burst goes off, and per frame after that. A member costs CUT when it has to be divided first. */
const AT_ONCE = 4;
const PER_FRAME = 4;
const CUT = 2;
/** Overloaded walls that give way together, and the seconds between them. */
const BUCKLE = 5;
const BUCKLE_EVERY = 0.22;
/**
 * This many members lost at once come down as one: BEAT seconds of groaning, then a wave outwards from the blast at WAVE metres a
 * second, in slabs of up to RAFT metres with whatever stands on them. One by one it took a car park a quarter of a minute.
 */
const BIG = 30;
const BEAT = 0.8;
const WAVE = 24;
const RAFT = 9;
/** Metres from such a slab within which it takes steel along. */
const BESIDE = 0.8;
/** Metres a storey is cleared of its furniture by, whatever its true height. */
const STOREY = 4.4;
/** How long the dust of a heavy landing keeps rolling outwards, how far, the seconds between its puffs, and how many roll at once. */
const ROLL = 1.7;
const ROLL_OUT = 17;
const ROLL_EVERY = 0.07;
const CLOUDS = 10;
/** Seconds the dust then hangs over the wreck. */
const HANG = 7;
/** Bodies in the air at once, sagging pieces included. The rest wait with a groan. */
const AIRBORNE = 84;
/** A nuke: members it takes in one frame at most, how many of them all fly off as slabs, and the metres between banks of dust. */
const FLATTEN = 150, HURLED = 80, BANK = 7;
/** Share of a flattened building that is still there as rubble, and the piles that may grow in one frame then. */
const LEFT = 0.4, HEAPS = 4;
/** Pieces left lying where they fell. After that they break up into the rubble. */
const LYING = 170;
/** Rubble piles, one per bay and storey. */
const PILES = 170;
const BAY = 4;
/** Cubic metres in a pile at which it grows, and its size then. */
const PILE = [[0.35, 1.5, 0.3], [1.6, 2.2, 0.46], [4.5, 2.9, 0.66], [11, 3.7, 1.05], [24, 4.7, 1.6]] as const;
const TOP = PILE.length - 1;
/** Broken slabs that stand up out of a pile of each size, at most; and all told. */
const SLABS = [0, 0, 0, 1, 3] as const;
const SLABS_ALL = 60;
/** The most a collapse takes off the player, and how much of that is forgotten a second. */
const CRUSH = 60, CRUSH_FADES = 6;
const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);

const POWER: Partial<Record<DamageClass, number>> = {
  light_explosive: 55, heavy_explosive: 100, armor_ordnance: 160, siege_ordnance: 250, nuke: 100_000,
};
/** A burst this many metres across is a bomb, whatever dropped it: it goes through a roof and the floor under it. */
const BOMB = 17, BOMB_POWER = 400;
/** The Frame's Guided Heavy Missile, and the satchel's IED, kill out to 26 m and more; the building feels an 18 m bomb, as it does from the AC-130's, or two would take a fifth of it. */
const MISSILE_MOST = 18;
/** Grenade-sized rounds of the Frame and the howitzer, by the same rule as grenades: twin launcher, bomblets, and white phosphorus, which burns. */
const FRAME_SMALL = /^(frame_(twin_(he|napalm)|(mortar_)?cluster|mortar_wp)|howitzer_cluster)$/;

/**
 * An aircraft's hull, by size: strength at 20 m/s, metres round it, and how many times more it strikes, that much farther on along its
 * way and that much weaker each time. One of them wounds the building; the numbers are held by office-crash.test.ts.
 */
const HULL = {
  chopper: { power: 500, reach: 4.9, more: 0, step: 0, fade: 1 },
  plane: { power: 340, reach: 5.5, more: 2, step: 5, fade: 0.8 },
};
/** Seconds after the player's own aircraft has come down in which its rubble does them no harm. */
const SPARED = 6;

/** Metres a server rack, copier, vending machine or cooler bursts (breakables.ts). A gas line's 7 and a generator's 9 are explosions. */
const POP = 5;

/** The satchel's own charges but the demolition one (`planted`): the plain pack holes a wall, the mines are grenades to a building. */
const SATCHELS: Readonly<Record<string, number>> = { satchel_light: 45, satchel_mine: 0, satchel_claymore: 0, satchel_shaped: 0, satchel_tankmine: 30, satchel_ied: 150 };

/**
 * Strength of a burst at its centre, in hundredths of a rocket. Grenades and small bullets' bursts do nothing (owner's rules), nor
 * does an appliance: a magazine into the server room set off 24 racks, and took the walls down with them.
 */
export function blastPower(source: string, radius: number): number {
  if (source === PRESSURE_WAVE || FRAME_SMALL.test(source) || /grenade|frag|flash|^mgl|^drone$/.test(source) || isSmallBoreSource(source) || (source === 'barrel' && radius <= POP)) return 0;
  const base = SATCHELS[source] ?? (planted(source) ? 170 : source.startsWith('quiver') ? 60 : spares(source) ? 35 : POWER[classifyDamageSource(source)] ?? 35);
  return radius > BOMB ? Math.max(base, BOMB_POWER) * (radius / 8) : base * clamp(radius / 8, 0.3, 2.2);
}

/** A charge breaks the member it is stuck to outright, whatever that is worth, and is a big blast to everything round it. */
const planted = (source: string) => source === 'satchel' || source === 'c4';
/** Metres from a charge to what it is stuck to. */
const STUCK = 0.4;

/** What one hit of a gun or a blade takes off a member. 0 leaves the wall to its bullet marks. */
export function hitPower(node: StructuralNode, amount: number, source: string): number {
  const kind = classifyDamageSource(source);
  if (kind === 'armor_ordnance' || kind === 'siege_ordnance') return POWER[kind]! * 0.4;
  if (kind !== 'heavy_mg' && kind !== 'autocannon' && kind !== 'melee_breach') return 0;
  return amount * damageMultiplierForMaterial(node.structuralMaterial, source) * 0.35;
}

/** One division of a member: enough, with its id, to cut it the same way anywhere. */
export type Cut = [id: string, x: number, y: number, z: number, cells: number];
/** Everything a fresh map needs to stand as broken as this one. */
export interface StructuralBreaks {
  cuts: Cut[];
  gone: string[];
  rubble: [x: number, y: number, z: number, cubic: number][];
  /** Steel decks, posts and lengths of ramp that lie whole, and how: they can be walked on. */
  wrecks: [id: string, x: number, y: number, z: number, qx: number, qy: number, qz: number, qw: number][];
}

interface Cloud { x: number; y: number; z: number; t: number; seed: number }
interface Hit { node: StructuralNode; d: number }
interface Strike { at: THREE.Vector3; reach: number; power: number; hits: Hit[]; next: number; held?: string }
/** A nuke's pressure wave on its way through: the members by distance, the rubble they leave by bay, the rooms still to empty. */
interface Front {
  wave: NukeSweepState; hits: Hit[]; next: number; every: number; slabs: number; bank: number;
  heaps: Map<string, { at: THREE.Vector3; cubic: number }>; rooms: { box: THREE.Box3; d: number }[];
}
interface Pile {
  x: number; y: number; z: number; cubic: number; size: number; seed: number;
  placed: Placed | null; collider: RAPIER.Collider | null; under: StructuralNode | null;
  /** Slabs standing out of it, and what stops a body walking through them. */
  slabs: { slab: Slab; at: THREE.Vector3; turn: THREE.Quaternion; collider: RAPIER.Collider | null }[];
}
interface Lying {
  placed: Placed; under: StructuralNode | null; at: THREE.Vector3; cubic: number;
  /** Set for a whole part that lies there solid. `up` is how near it what holds it off the floor must be: 0 when it lies flat. */
  wreck?: { id: string; turn: THREE.Quaternion; collider: RAPIER.Collider; up: number };
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion();
const FLAT = new THREE.Quaternion();

export class FramedBuilding {
  private readonly built = asBuilt();
  private readonly strikes: Strike[] = [];
  private waiting: { node: StructuralNode; x: number; z: number }[] = [];
  private readonly piles = new Map<string, Pile>();
  private readonly growing = new Set<Pile>();
  private readonly lying: Lying[] = [];
  private readonly origin = new THREE.Vector3();
  private readonly cuts: Cut[] = [];
  private swept: NukeSweepState | null = null;
  private front: Front | null = null;
  private tower: FallingTower | null = null;
  /** The tower, or what was above one of its storeys, has come down since the map was whole. */
  toppled = false;
  private readonly stock: Slab[];
  private standing = 0;
  /** What carried each storey under and in the tower, as built. */
  private readonly footings: ReturnType<typeof towerFootings>;
  private dirty = false;
  /** Seconds since a big loss began to fall, below 0 while it still groans. Null when nothing big is coming down. */
  private wave: number | null = null;
  private groanIn = 0;
  /** Heights a storey's floor lies at. */
  private readonly levels: number[];
  private rafts = 0;
  /** Steel decks on tubes of their own, and how far down those reach: a blow at the feet is a blow to the deck. */
  private readonly legs = new Map<string, number>();
  private readonly clouds: Cloud[] = [];
  private puffIn = 0;
  private buckling = false;
  private solved = 0;
  private quiet = 0;
  private sounds = 0;
  private puffs = 0;
  /** Breaking a room's furniture is dear, so one landing a frame does it. */
  private crushes = 0;
  private hurtPlayerAt = -10;
  /** Until when falling pieces do the player no harm. */
  private spared = -1;
  /** What falling pieces have lately taken off the player: one collapse costs CRUSH at most, only the tower kills outright. */
  private crushed = 0;
  private time = 0;
  /** Set when walkable surfaces changed; the owner rebuilds the nav graph and clears it. */
  navStale = false;

  constructor(private readonly host: DestructionManager, readonly cluster: StructuralCluster, readonly skin: StructuralSkin) {
    this.stock = slabStock(skin);
    linkFrame(cluster);
    this.levels = [...new Set(cluster.nodes.filter(n => deck(n) && n.half.x * n.half.z > 4).map(n => Math.round((n.basePos.y + n.half.y) * 10) / 10))].sort((a, b) => a - b);
    findHolds(cluster, this.built, host);
    for (const n of cluster.nodes) if (whole(n) && n.kind === 'catwalk' && !n.piece) { const y = skin.footOf(n.id); if (y < n.basePos.y - 1.5) this.legs.set(n.id, y); }
    solveFrame(cluster, this.built, host);
    this.footings = cluster.spec.tower ? towerFootings(cluster, cluster.spec.tower) : [];
    const { detached } = solveFrame(cluster, this.built, host);
    if (detached.length) console.warn('structure: not carried as built', detached.slice(0, 12).map(d => d.nodeId), detached.length);
  }

  /** Seconds since a piece last came loose. */
  get stillFor(): number { return this.quiet; }

  /** A collider of what is left of the building, or of its rubble. */
  holds(c: RAPIER.Collider): boolean { return this.pileColliders.has(c.handle) || this.host.nodeOf(c) !== null; }

  /** Takes the blockers off floors that a new nav graph no longer has. */
  reopen(floors: readonly StructuralNode[]): void { for (const n of floors) this.host.reopen(n); }

  /** Nothing left to break, drop or pile up. */
  get idle(): boolean {
    return !this.front && !this.strikes.length && !this.waiting.length && !this.dirty && !this.buckling && !this.growing.size && !this.tower?.up;
  }

  // ---- hits ----------------------------------------------------------------------------------------------------

  blast(at: THREE.Vector3, radius: number, source: string): void {
    if (source === 'wireBomb' || source === 'satchel_ied') radius = Math.min(radius, MISSILE_MOST);
    const power = blastPower(source, radius);
    if (power > 0 && !this.host.glassLink?.guest) this.strike(at, radius * BLAST_REACH, power, AT_ONCE, planted(source));
  }

  /** A blow of this power at its middle, whatever it came from. `now` is how much of it breaks in this very frame. */
  strike(at: THREE.Vector3, reach: number, power: number, now = AT_ONCE, charge = false): void {
    const hits: Hit[] = [];
    // A wreck in the way can be blown out of it.
    for (let i = this.lying.length - 1; i >= 0; i--) {
      const c = this.lying[i]!.wreck?.collider, p = c?.projectPoint(at, true)?.point;
      if (p && Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z) < reach * 0.4) this.breakUp(i);
    }
    for (const node of this.cluster.nodes) {
      if (node.state !== 'intact' && node.state !== 'tilting') continue;
      const p = node.basePos, r = node.half.length() + reach + (this.legs.has(node.id) ? p.y - this.legs.get(node.id)! : 0);
      if (Math.abs(p.x - at.x) > r || Math.abs(p.y - at.y) > r || Math.abs(p.z - at.z) > r) continue;
      const d = this.away(node, at);
      if (d < reach) hits.push({ node, d });
    }
    if (!hits.length) return;
    hits.sort((a, b) => a.d - b.d || (a.node.id < b.node.id ? -1 : 1));
    this.origin.copy(at);
    const held = charge ? hits.find(h => h.d < STUCK && this.host.distanceTo(h.node, at) < STUCK)?.node.origId : undefined;
    this.strikes.push({ at: at.clone(), reach, power, hits, next: 0, held });
    this.work(now);
    this.host.refresh();
  }

  /** An aircraft comes down here. `harmless`: it is the player's own, and what it brings down does not hurt them. */
  crash(hit: CrashHit, harmless = false): void {
    if (this.host.glassLink?.guest) return;
    const { power, reach, more, step, fade } = HULL[hit.size], speed = hit.velocity.length();
    if (harmless) this.spared = this.time + SPARED;
    const dealt = power * hit.force * clamp(speed / 20, 0.5, 1.3), flat = Math.hypot(hit.velocity.x, hit.velocity.z) || 1;
    // The nose goes in where it struck and the rest of a long hull falls ahead of it, over the way it was going.
    for (let i = 0; i <= more; i++) {
      _b.set((hit.velocity.x / flat) * step, -0.8, (hit.velocity.z / flat) * step).multiplyScalar(i).add(hit.point);
      this.strike(_b, reach, dealt * fade ** i, i ? 0 : AT_ONCE);
    }
  }

  /** How far a burst is from a member, from its legs where it stands on some. */
  private away(node: StructuralNode, at: THREE.Vector3): number {
    const foot = this.legs.get(node.id), { basePos: p, half: h } = node;
    if (foot === undefined || at.y > p.y) return this.host.distanceTo(node, at);
    return Math.hypot(Math.max(0, Math.abs(at.x - p.x) - h.x), Math.max(0, foot - at.y), Math.max(0, Math.abs(at.z - p.z) - h.z));
  }

  /** A pressure front travelling out from a nuke takes everything it passes, the moment it passes it. */
  sweep(wave: NukeSweepState): void {
    if (this.swept === wave || this.host.glassLink?.guest) return;
    this.swept = wave;
    // What the player called in themselves does not bury them.
    this.spared = this.time + SPARED;
    this.origin.copy(wave.epicenter);
    // Nothing is left to groan and sag: the wave has it first.
    this.strikes.length = this.waiting.length = 0;
    this.wave = null;
    this.buckling = false;
    this.front = this.muster(wave);
  }

  private muster(wave: NukeSweepState): Front {
    const hits: Hit[] = [], rooms = new Map<string, Front['rooms'][number]>(), from = wave.epicenter;
    let slabs = 0;
    for (const node of this.cluster.nodes) {
      const p = node.basePos, d = p.distanceTo(from);
      if (node.state !== 'intact' || d >= wave.maxRadius) continue;
      hits.push({ node, d });
      if (slab(node)) slabs++;
      // The rooms this member stands in, a bay and a storey each.
      const x0 = Math.floor((p.x - node.half.x) / RAFT), x1 = Math.floor((p.x + node.half.x) / RAFT), z0 = Math.floor((p.z - node.half.z) / RAFT), z1 = Math.floor((p.z + node.half.z) / RAFT);
      const y = Math.floor(p.y / STOREY);
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        const key = `${x}:${z}:${y}`;
        if (rooms.has(key)) continue;
        const box = new THREE.Box3(new THREE.Vector3(x * RAFT, y * STOREY - 0.2, z * RAFT), new THREE.Vector3((x + 1) * RAFT, (y + 1) * STOREY - 0.2, (z + 1) * RAFT));
        rooms.set(key, { box, d: box.getCenter(_a).distanceTo(from) });
      }
    }
    hits.sort((a, b) => a.d - b.d || (a.node.id < b.node.id ? -1 : 1));
    return { wave, hits, next: 0, every: Math.max(1, Math.round(slabs / HURLED)), slabs: 0, bank: 0, heaps: new Map(), rooms: [...rooms.values()].sort((a, b) => a.d - b.d) };
  }

  /**
   * The wave goes through: what it has passed is blown out and away from it in the same frame, some of it as whole slabs and the
   * rest as dust, and what stood in the rooms with it. No support is worked out until it has gone by.
   */
  private flatten(f: Front): void {
    const { hits, wave: { radius, epicenter } } = f;
    for (let n = 0; n < FLATTEN && f.next < hits.length && hits[f.next]!.d <= radius; f.next++) {
      const { node, d } = hits[f.next]!;
      if (node.state === 'tilting') { this.host.letGo(this.cluster, node, epicenter); n++; continue; }
      if (node.state !== 'intact') continue;
      n++;
      const at = node.basePos, stone = cubic(node);
      if (stone) {
        const key = `${Math.floor(at.x / BAY)}:${Math.floor(at.z / BAY)}`, heap = f.heaps.get(key);
        if (!heap) f.heaps.set(key, { at: at.clone(), cubic: stone });
        else { heap.cubic += stone; if (at.y < heap.at.y) heap.at.copy(at); }
      }
      this.host.free(this.cluster, node);
      if (slab(node) && f.slabs++ % f.every === 0 && this.host.airborne < AIRBORNE + 8) this.host.launch(this.cluster, node, epicenter, false, true);
      else this.host.vanish(node);
      _b.subVectors(at, epicenter).normalize();
      if (n % 9 === 1) this.host.chip(node, at, _b, 5, 16);
      if (n % 5 === 1) this.puff(at, 3.4);
      if (d >= f.bank) {
        f.bank = d + BANK;
        const { fx } = this.host.ctx;
        if (fx?.collapse) fx.collapse(at, 1.2, _b.setY(0).multiplyScalar(16), at.y > 6);
        this.sound('concrete_destroyed', at, 1.1);
        this.shake(at, 0.7, 180);
      }
    }
    while (f.rooms.length && f.rooms[0]!.d <= radius) this.host.clearOut(f.rooms.shift()!.box);
    if (f.next < hits.length && radius < f.wave.maxRadius) return;
    if (f.next < hits.length) return;
    // A wall shot to pieces while the wave was on its way: its cells were not counted.
    const late = this.muster(f.wave);
    if (late.hits.length) { late.heaps = f.heaps; late.rooms.length = 0; this.front = late; return; }
    this.front = null;
    for (const { at, cubic: amount } of f.heaps.values()) this.pile(at.setY(at.y + 0.5), amount * LEFT);
    this.toppled = !!this.cluster.spec.tower;
    this.dirty = this.navStale = true;
  }

  /** A round, a pellet or a blade. False when it does nothing to the building. */
  hit(node: StructuralNode, amount: number, source: string, at: THREE.Vector3): boolean {
    if (this.host.glassLink?.guest) return false;
    if (node.state !== 'intact') {
      // The rest of a shotgun's pellets: the wall they were aimed at has just come apart into cells.
      const cell = this.nearest(node.origId, at);
      if (!cell) return false;
      node = cell;
    }
    const dealt = hitPower(node, amount, source);
    if (dealt <= 0) return false;
    this.origin.copy(at);
    if (node.lazyFracture && !node.isFractureCell) {
      this.divide(node, at);
      node = this.nearest(node.origId, at) ?? node;
    }
    this.wear(node, dealt, at);
    this.host.refresh();
    return true;
  }

  /** A vehicle's bumper: everything of the wall within `width` that it can go through. */
  ram(at: THREE.Vector3, from: THREE.Vector3, width: number): void {
    if (this.host.glassLink?.guest) return;
    this.origin.copy(from);
    for (const node of [...this.cluster.nodes]) {
      if (node.state !== 'intact' || node.kind !== 'wall' || Math.abs(node.basePos.y - at.y) > node.half.y + 1) continue;
      if (this.host.distanceTo(node, at) > width) continue;
      if (node.lazyFracture && !node.isFractureCell) {
        for (const cell of this.divide(node, at)) if (this.host.distanceTo(cell, at) <= width) this.knock(cell, from);
      } else this.knock(node, from);
    }
    this.host.refresh();
  }

  /** Something heavy goes through this member here, from above: a hole `width` metres from its middle, and no more. */
  bore(node: StructuralNode, at: THREE.Vector3, width: number): void {
    if (this.host.glassLink?.guest || node.kind === 'column') return;
    this.origin.copy(at);
    if (node.state === 'intact' && node.lazyFracture && !node.isFractureCell) this.divide(node, at);
    const cells = this.cluster.cellGroups.get(node.origId);
    // Out through the far side, away from a point over it.
    const from = at.clone().setY(at.y + 1);
    for (const cell of cells?.length ? [...cells] : [node]) {
      if (cell.state === 'intact' && this.host.distanceTo(cell, at) <= width) this.knock(cell, from);
    }
    this.host.refresh();
  }

  private nearest(origId: string, at: THREE.Vector3): StructuralNode | null {
    let best: StructuralNode | null = null, d = 0.12;
    for (const n of this.cluster.cellGroups.get(origId) ?? []) {
      if (n.state !== 'intact') continue;
      const e = this.host.distanceTo(n, at);
      if (e < d) { d = e; best = n; }
    }
    return best;
  }

  private divide(node: StructuralNode, at: THREE.Vector3, cells?: number): StructuralNode[] {
    const { made, cut } = this.host.divide(this.cluster, node, at, cells);
    if (cut) this.cuts.push(cut);
    this.dirty = true;
    return made;
  }

  /** Works through the strikes. Returns what is left of the budget. */
  private work(budget: number): number {
    while (budget > 0 && this.strikes.length) {
      const s = this.strikes[0]!, h = s.hits[s.next];
      if (!h) { this.strikes.shift(); continue; }
      s.next++;
      const { node } = h;
      // What is going over in one piece goes on doing so. Let go halfway it would drop back onto its feet.
      if (node.state === 'tilting') { if (!whole(node)) { this.host.letGo(this.cluster, node, s.at); budget--; } continue; }
      if (node.state !== 'intact') {
        // Cut up by another burst since this one went off: its pieces take the blow.
        if (!node.isFractureCell) for (const cell of this.cluster.cellGroups.get(node.origId) ?? []) {
          if (!cell.isFractureCell || cell.state !== 'intact') continue;
          const d = this.host.distanceTo(cell, s.at);
          if (d < s.reach) s.hits.splice(s.next, 0, { node: cell, d });
        }
        continue;
      }
      const dealt = node.origId === s.held ? Infinity : s.power * (1 - h.d / s.reach) ** 2;
      if (dealt < node.maxHp * 0.08) continue;
      if (!node.lazyFracture || node.isFractureCell || dealt < node.maxHp * 0.22) { this.wear(node, dealt, s.at); budget -= 0.25; continue; }
      budget -= CUT;
      const cells = this.divide(node, s.at);
      for (const cell of cells) {
        const d = this.host.distanceTo(cell, s.at);
        if (dealt === Infinity) this.knock(cell, s.at);
        else if (d < s.reach) this.wear(cell, s.power * (1 - d / s.reach) ** 2, s.at);
      }
      // A stump under a hole is a kerb nobody can step over, so it goes with the hole.
      if (node.kind === 'wall') for (const cell of cells) {
        const p = cell.piece;
        if (!p || cell.state !== 'intact' || !p.touchesFoot || cell.half.y > 0.55) continue;
        const above = p.edges.filter(e => e.peer >= 0);
        if (above.filter(e => cells[e.peer]!.state !== 'intact').length * 2 >= above.length) this.knock(cell, s.at);
      }
    }
    return budget;
  }

  private wear(node: StructuralNode, dealt: number, from: THREE.Vector3): void {
    node.hp -= dealt;
    if (node.hp <= 0) return this.knock(node, from);
    const at = this.host.surface(node, from, _a);
    if (node.materialClass === 'concrete') this.host.ctx.fx?.chips?.(at, 0x8f8a80, 6);
    else this.host.chip(node, at, UP, 2, 5);
    this.puff(at, 0.9);
  }

  /** Out of the wall and away from the blow. */
  private knock(node: StructuralNode, from: THREE.Vector3): void {
    if (node.state !== 'intact') return;
    this.dirty = true;
    if (whole(node)) return this.tip(node, from);
    this.host.free(this.cluster, node);
    this.puff(node.basePos, node.materialClass === 'concrete' ? 1.9 : 1);
    this.sound(this.host.soundOf(node), node.basePos, 0.85);
    const area = node.piece?.area ?? 1;
    this.host.chip(node, node.basePos, _b.subVectors(node.basePos, from).normalize(), area > 0.6 ? 6 : 4, 8);
    if (this.host.airborne >= AIRBORNE + 8 || area < 0.22) this.crumble(node, node.basePos);
    else this.host.launch(this.cluster, node, from, false);
  }

  /** A frame of steel goes over on its feet, away from the blow. */
  private tip(node: StructuralNode, from: THREE.Vector3): void {
    let x = node.basePos.x - from.x, z = node.basePos.z - from.z;
    const l = Math.hypot(x, z) || 1;
    x /= l; z /= l;
    this.sound(this.host.soundOf(node), node.basePos, 0.95);
    this.host.chip(node, this.host.surface(node, from, _b), UP, 6, 8);
    const stands = this.stands(node), w = stands ? 1 : -1, way = _b.set(x, 0, z), angle = stands ? this.over(node, way) : 0.2;
    ({ x, z } = way);
    const run = Math.abs(x) * node.half.x + Math.abs(z) * node.half.z;
    // What stands goes over on its far feet. A deck swings down round its far edge.
    const hinge = _b.set(node.basePos.x + x * run * 0.8, stands ? this.host.footOf(this.cluster, node) : node.basePos.y, node.basePos.z + z * run * 0.8).clone();
    this.host.sag(this.cluster, node, x * w, z * w, hinge, 0.4 + angle * 0.25, angle, from);
  }

  /** The way something on its feet goes over, put right in `way`, and how far: past its balance, or it would rock and sit down again where it was. */
  private over(node: StructuralNode, way: THREE.Vector3): number {
    const { half, basePos: p } = node, foot = this.host.footOf(this.cluster, node), legs = foot < p.y - 1.5;
    // Over its narrow side, a container never up on its end; and what stands on legs against a wall away from the wall.
    if (Math.abs(half.x - half.z) > 0.1) {
      const k = half.x < half.z ? 'x' : 'z', s = Math.sign(legs ? p[k] - this.cluster.center[k] : way[k]) || 1;
      way.set(0, 0, 0)[k] = s;
    }
    return Math.max(0.2, Math.atan((Math.abs(way.x) * half.x + Math.abs(way.z) * half.z) / Math.max(half.y, (p.y - foot) / 2)) + 0.12);
  }

  /** On legs, or a box or a post: it has feet to go over on. */
  private stands(node: StructuralNode): boolean {
    return node.half.y * 2 > Math.min(node.half.x, node.half.z) || this.host.footOf(this.cluster, node) < node.basePos.y - 1.5;
  }

  // ---- falling -------------------------------------------------------------------------------------------------

  private solve(): void {
    this.dirty = false;
    this.solved = 0;
    this.host.weaken(this.cluster);
    const { detached, overloaded } = solveFrame(this.cluster, this.built, this.host);
    const before = this.waiting.length, key = (n: StructuralNode) => this.order(n);
    this.topple(new Set(detached.map(d => d.nodeId)));
    this.waiting = detached.map(d => ({ node: this.cluster.byId.get(d.nodeId)!, x: d.tipDirX, z: d.tipDirZ })).filter(w => w.node.state === 'intact');
    // Walls that carry too much give way a few at a time, so there is a moment to hear it and run. More of them, more at a time.
    if (this.waiting.length < (this.wave === null ? 1 : BIG)) for (const node of overloaded.map(id => this.cluster.byId.get(id)!).sort((a, b) => key(a) - key(b)).slice(0, Math.max(BUCKLE, overloaded.length >> 2))) this.waiting.push({ node, x: 0, z: 0 });
    this.buckling = overloaded.length > 0;
    this.waiting.sort((a, b) => key(b.node) - key(a.node));
    if (this.wave === null && this.waiting.length >= BIG) {
      this.wave = -BEAT;
      this.groanIn = 0;
    } else if (this.waiting.length > before + 2) {
      const at = this.waiting[this.waiting.length - 1]!.node.basePos;
      this.host.ctx.audio?.play?.('metal_groan', { position: at, volume: clamp(0.5 + this.waiting.length * 0.02, 0.5, 1), pitch: 0.62, pitchJitter: 0.1 });
    }
    this.host.checkClusterCollapse(this.cluster);
  }

  /** From the break outwards, and what is lower first, so the storeys fold into each other. */
  private order(n: StructuralNode): number {
    return Math.hypot(n.basePos.x - this.origin.x, n.basePos.z - this.origin.z) + n.basePos.y * 0.6;
  }

  /** What falls with a member as one slab in a big loss: the floor of a patch of its storey and what stands on it. */
  private patch(n: StructuralNode): string | null {
    if (whole(n) || Math.abs(n.baseQuat.w) < 0.9999) return null;
    const y = (deck(n) ? n.basePos.y + n.half.y : n.basePos.y - n.half.y) + 0.3;
    let level = -1;
    while (level + 1 < this.levels.length && this.levels[level + 1]! <= y) level++;
    return level < 0 ? null : `${Math.floor(n.basePos.x / RAFT)}:${Math.floor(n.basePos.z / RAFT)}:${level}`;
  }

  /** The slab a waiting member belongs to starts to sag. False when there is no floor in it. */
  private raft(w: { node: StructuralNode; x: number; z: number }): boolean {
    const patch = this.patch(w.node);
    if (!patch) return false;
    const members = [w, ...this.waiting].filter(o => o.node.state === 'intact' && this.patch(o.node) === patch).map(o => o.node), floors = members.filter(deck);
    if (!floors.length) return false;
    const box = new THREE.Box3();
    for (const f of floors) box.expandByPoint(_a.copy(f.basePos).sub(f.half)).expandByPoint(_a.copy(f.basePos).add(f.half));
    const at = box.getCenter(new THREE.Vector3()), half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5), id = `raft-${this.rafts++}`;
    const seed = Math.round(at.x * 53 + at.z * 97 + at.y * 11);
    // The side nearest the blast goes first.
    let x = this.origin.x - at.x, z = this.origin.z - at.z;
    const l = Math.hypot(x, z), a = noise(seed, 1) * 6.283;
    x = l > 1 ? x / l + 0.4 * Math.cos(a) : Math.cos(a); z = l > 1 ? z / l + 0.4 * Math.sin(a) : Math.sin(a);
    const hinge = _b.set(at.x - x * half.x * 0.9, at.y, at.z - z * half.z * 0.9);
    this.host.raft(this.cluster, {
      id, pos: at, half, kind: 'slab', mat: 'concrete', color: [0.6, 0.6, 0.62], hp: 1, tier: 1,
      structuralMaterial: 'reinforced_concrete', supportRole: 'infill', materialClass: 'concrete', anchored: false,
    }, members, at, half, x, z, hinge, 0.3 + noise(seed, 5) * 0.25, 0.07 + noise(seed, 6) * 0.09, this.origin);
    this.dirty = true;
    this.puff(hinge, 3);
    return true;
  }

  /** The groans before a big loss falls, and the dust it shakes out of its joints. */
  private strain(dt: number): void {
    if ((this.groanIn -= dt) > 0 || !this.waiting.length) return;
    this.groanIn = 0.11;
    const k = Math.round(this.time * 60), { ctx } = this.host;
    for (let i = 0; i < 3; i++) {
      const n = this.waiting[Math.floor(noise(k, i) * this.waiting.length)]!.node;
      this.puff(_b.copy(n.basePos).setY(n.basePos.y - n.half.y), 1.6);
    }
    const { basePos: at } = this.waiting[this.waiting.length - 1]!.node;
    if (k % 3 === 0) ctx.audio?.play?.('metal_groan', { position: at, volume: 1.1, pitch: 0.4 + noise(k, 7) * 0.2, pitchJitter: 0.08 });
    this.shake(at, 0.13, 80);
  }

  private shake(at: THREE.Vector3, trauma: number, far: number): void {
    const { player, camera } = this.host.ctx;
    if (player?.position instanceof THREE.Vector3) camera?.addTrauma?.(trauma * clamp(1.15 - player.position.distanceTo(at) / far, 0, 1));
  }

  /** One waiting member starts to sag. Costs more when it is cracked into pieces first. */
  private drop(w: { node: StructuralNode; x: number; z: number }): number {
    const { node } = w;
    if (node.state !== 'intact') return 0;
    if (this.wave !== null && this.raft(w)) return CUT;
    const crowd = this.waiting.length;
    if (crowd > 70 && node.structuralMaterial === 'drywall') { this.shed(node, null); return 1; }
    if (this.wave !== null && !whole(node) && this.host.airborne > AIRBORNE * 0.7) { this.shed(node, null); return 1; }
    const cells = this.wave !== null ? 0 : crowd > 14 ? 3 : 5;
    const seed = Math.round(node.basePos.x * 53 + node.basePos.z * 97 + node.basePos.y * 11);
    const parts = cells && node.lazyFracture && !node.isFractureCell ? this.divide(node, this.host.surface(node, this.origin, _b).clone(), cells) : [node];
    const upright = node.kind === 'wall' || node.kind === 'column';
    // The whole bay swings as one round its last hold; a wall goes over on its foot.
    if (upright && !node.isFractureCell) {
      const thin = node.half.x < node.half.z, away = thin ? node.basePos.x - this.origin.x : node.basePos.z - this.origin.z;
      const s = Math.abs(away) > 1 ? -Math.sign(away) : noise(seed, 3) < 0.5 ? -1 : 1;
      w.x = thin ? s : 0; w.z = thin ? 0 : s;
    } else if (!w.x && !w.z) { const a = noise(seed, 1) * 6.283; w.x = Math.cos(a); w.z = Math.sin(a); }
    const frame = whole(node) && this.stands(node) ? 1 : -1, past = frame > 0 ? this.over(node, _a.set(w.x, 0, w.z)) : 0;
    if (frame > 0) { w.x = _a.x; w.z = _a.z; }
    const run = Math.abs(w.x) * node.half.x + Math.abs(w.z) * node.half.z;
    // A frame on legs goes over on the far ones, a bay swings down round its last hold.
    const hinge = _b.set(node.basePos.x + frame * w.x * run * 0.9, frame > 0 ? this.host.footOf(this.cluster, node) : upright ? node.basePos.y - node.half.y : node.basePos.y, node.basePos.z + frame * w.z * run * 0.9).clone();
    const seconds = (upright ? 0.4 : 0.55) + noise(seed, 5) * 0.35, angle = Math.max(past, (upright ? 0.3 : 0.2) + noise(seed, 6) * 0.14);
    for (const p of parts) this.host.sag(this.cluster, p, w.x, w.z, hinge, seconds, angle, this.origin);
    this.dirty = true;
    this.puff(hinge, 1.6);
    return parts.length > 1 ? CUT : 1;
  }

  /** Gone in a cloud, without a body of its own: for the hundredth wall in the same second. */
  private shed(node: StructuralNode, from: THREE.Vector3 | null): void {
    this.dirty = true;
    this.host.free(this.cluster, node);
    if (from && this.host.airborne < AIRBORNE && noise(Math.round(node.basePos.x * 53 + node.basePos.z * 97), 8) < 0.4) {
      this.host.launch(this.cluster, node, from, false);
      return;
    }
    this.crumble(node, node.basePos);
  }

  /**
   * The tower goes, if one of its storeys, or of those under it, no longer carries what stands on it: everything above that, to the
   * side with the least left, over its long edge sooner than its short one. `loose` are the members nothing holds any more.
   */
  private topple(loose: ReadonlySet<string>): void {
    const { tower: t } = this.cluster.spec;
    if (!t || this.tower) return;
    const cut = towerBreak(t, this.footings, towerFootings(this.cluster, t, n => !loose.has(n.id)));
    if (!cut) return;
    const level = Math.max(cut.level, t.base);
    // Its top floor or its roof alone is no tower: it falls in as any floor does.
    if (level > t.levels.length - 2 || !this.cluster.nodes.some(n => n.state === 'intact' && n.supportRole === 'load_bearing' && ofTower(t, n, level))) return;
    const x = (t.x0 + t.x1) / 2, z = (t.z0 + t.z1) / 2, c = this.cluster.center;
    // Where there is room it goes more readily: across the building, not over the near edge of the map. A blow adds a little.
    const way = _b.set(c.x - x, 0, c.z - z).normalize().multiplyScalar(0.35);
    way.x += cut.x * 3; way.z += cut.z * 3;
    way.addScaledVector(_a.set(x - this.origin.x, 0, z - this.origin.z).normalize(), 0.12);
    this.toppled = true;
    this.tower = new FallingTower(this.host, this, this.cluster, this.skin, t, level, { x: way.x / (t.x1 - t.x0), z: way.z / (t.z1 - t.z0) }, 0.05);
  }

  /** Bodies there is still room for in the air. */
  get room(): number { return Math.max(0, AIRBORNE + 6 - this.host.airborne); }

  /** Height of the ground or the floor bay under a point. */
  floorUnder(at: THREE.Vector3): number | null { return this.floorAt(at, 70)?.y ?? null; }

  /** Rubble spread over a patch, more of it in the middle. */
  heap(at: THREE.Vector3, amount: number, spread: number): void {
    const seed = Math.round(at.x * 17 + at.z * 29);
    for (let i = 0; i < 7; i++) {
      const a = (i + noise(seed, i)) * 0.8976, r = i === 0 ? 0 : spread * (0.55 + 0.6 * noise(seed, i + 9));
      this.pile(new THREE.Vector3(at.x + Math.cos(a) * r, at.y + 0.5, at.z + Math.sin(a) * r), amount * (i === 0 ? 0.34 : 0.11));
    }
  }

  /** The player under something far too large to dodge: less the farther out. */
  hurt(at: THREE.Vector3, reach: number, amount: number): void {
    const { player } = this.host.ctx;
    if (!(player?.position instanceof THREE.Vector3) || !player.alive || this.time - this.hurtPlayerAt < 0.55 || this.time < this.spared) return;
    const d = player.position.distanceTo(at);
    if (d > reach) return;
    this.hurtPlayerAt = this.time;
    player.takeDamage({ amount: clamp(amount * (1.2 - d / reach), 8, amount), from: at.clone(), type: 'crush', source: 'structural_collapse' });
  }

  /** A piece ends as rubble below `at`. */
  crumble(node: StructuralNode, at: THREE.Vector3): void {
    this.host.vanish(node);
    this.puff(at, node.materialClass === 'concrete' ? 2.2 : 1.2);
    this.host.chip(node, at, UP, 3, 5);
    if (!node.carries) return this.pile(at, cubic(node));
    for (const m of node.carries) if (cubic(m)) this.pile(new THREE.Vector3().subVectors(m.basePos, node.basePos).add(at).setY(at.y), cubic(m));
  }

  // ---- landing -------------------------------------------------------------------------------------------------

  /** What a piece hit on its way down. */
  landed(node: StructuralNode, at: THREE.Vector3, speed: number): void {
    const { ctx } = this.host, weight = volume(node), force = clamp((speed / 9) * Math.sqrt(weight), 0.2, 2.2);
    const stone = node.materialClass === 'concrete';
    this.puff(at, stone ? 2 + force : 1.4);
    this.sound(!stone ? this.host.soundOf(node) : force > 0.9 ? 'concrete_destroyed' : 'concrete_crumble', at, 0.6 + force * 0.18);
    if (!stone) this.host.chip(node, at, UP, 3, 5);
    ctx.physics.radialImpulse?.(at, 2.5 + force, 5 * force);
    const player = ctx.player;
    if (player?.position instanceof THREE.Vector3) ctx.camera?.addTrauma?.(clamp(1 - player.position.distanceTo(at) / 26, 0, 1) * 0.3 * force);
    if (node.carries) {
      this.shake(at, 0.4, 90);
      this.cloud(at, Math.round(at.x * 17 + at.z * 29));
      // It takes the steel along that stood against it: a ticket office, a scaffold, a flight of the fire escape.
      const { basePos: p, half: h } = node;
      for (const n of [...this.cluster.nodes]) {
        if (n.state !== 'intact' || !whole(n) || n.materialClass !== 'metal' || n.basePos.y > p.y + 3) continue;
        if (Math.abs(n.basePos.x - p.x) - h.x - n.half.x < BESIDE && Math.abs(n.basePos.z - p.z) - h.z - n.half.z < BESIDE) this.knock(n, p);
      }
    }
    if (this.crushes++ === 0) this.host.crushProps(at, 1.4 + force * 0.8, 90 * force);
    const under = this.floorAt(at);
    if (under?.node && under.node.state === 'intact') {
      // A storey coming down on the next one: the floor wears, and often enough goes too.
      under.node.hp -= clamp(weight * speed * 2.6, 0, 70);
      if (under.node.hp <= 0) { if (this.wave === null) this.origin.copy(at); this.knock(under.node, _b.copy(at).add(UP)); }
    }
  }

  /** Whether a piece that has hit something breaks up there. The rest stay whole and lie where they come to rest. */
  shatters(node: StructuralNode): boolean {
    if (whole(node)) return false;
    if (!node.piece || this.lying.length >= LYING) return true;
    // A slab of the tower may lie whole: there is nothing smaller to see it by.
    return (node.piece.area > 3.4 && !node.origId.endsWith('/f')) || noise(node.piece.seed, 700 + node.piece.cellIndex) < 0.42;
  }

  /** At rest: into the still scenery, or into the rubble when it has nothing under it or there is no more room. */
  rest(node: StructuralNode, parts: readonly SkinPart[], at: THREE.Vector3, turn: THREE.Quaternion, still = true): void {
    if (whole(node)) {
      const you = this.host.ctx.player?.position;
      // It lies there solid, so never in the air or on top of the player.
      if (!still || !this.floorAt(at) || (you instanceof THREE.Vector3 && you.distanceTo(at) < node.half.length() + 1.2)) return this.crumble(node, at);
      this.host.vanish(node, 'settled');
      return this.wreck(node, parts, at.clone(), turn.clone());
    }
    const under = this.floorAt(at, node.half.length() + 0.6);
    // Nothing lies here that would have to be climbed: it has no collider.
    if (node.piece && node.piece.area > 1.2 && Math.abs(_a.set(0, 0, 0).setComponent(node.piece.plan.nAxis, 1).applyQuaternion(turn).y) < 0.82) return this.crumble(node, at);
    if (!under || this.lying.length >= LYING) return this.crumble(node, at);
    this.host.vanish(node, 'settled');
    this.lying.push({ placed: this.skin.place(parts, at, turn), under: under.node, at: at.clone(), cubic: cubic(node) });
    this.pile(at, cubic(node) * 0.5);
  }

  private wreck(node: StructuralNode, parts: readonly SkinPart[], at: THREE.Vector3, turn: THREE.Quaternion): void {
    const floor = this.floorAt(at);
    const collider = this.host.ctx.physics.addStaticBox(at, node.half, turn, node.materialClass === 'metal' ? 'metal' : 'concrete');
    this.pileColliders.add(collider.handle);
    this.lying.push({ placed: this.skin.place(parts, at, turn), under: floor?.node ?? null, at, cubic: cubic(node), wreck: { id: node.id, turn, collider, up: at.y - (floor?.y ?? 0) > 1 ? node.half.length() + 0.5 : 0 } });
    this.navStale = true;
    // A length of ramp has torn out of the concrete at both its ends.
    if (node.materialClass !== 'concrete') return;
    const long = Math.abs(_a.set(1, 0, 0).applyQuaternion(node.baseQuat).y) > Math.abs(_b.set(0, 0, 1).applyQuaternion(node.baseQuat).y) ? 0 : 2;
    for (const s of [-1, 1]) this.pile(new THREE.Vector3().setComponent(long, s * (node.half.getComponent(long) + 0.4)).applyQuaternion(turn).add(at), cubic(node) * 0.12);
  }

  private clearWreck(l: Lying): void {
    if (!l.wreck) return;
    this.pileColliders.delete(l.wreck.collider.handle);
    this.host.ctx.physics.world.removeCollider(l.wreck.collider, false);
  }

  /** The ground or the floor bay below: never a wall, which the ray may well start inside. */
  private floorAt(at: THREE.Vector3, deep = 9): { y: number; node: StructuralNode | null; collider: RAPIER.Collider } | null {
    const { physics } = this.host.ctx;
    const hit = physics.world.castRay(new physics.R.Ray({ x: at.x, y: at.y + 0.5, z: at.z }, DOWN), deep + 0.5, true,
      physics.R.QueryFilterFlags.EXCLUDE_DYNAMIC, groups(0xffff, CG.World), undefined, undefined, c => {
        // Nor one that is on its way down itself: what it carried would stay in the air.
        const node = this.host.nodeOf(c);
        return node ? node.navWalkable && node.state === 'intact' : !this.isPile(c) && this.host.ground?.has(c.handle) !== false;
      });
    if (!hit) return null;
    return { y: at.y + 0.5 - hit.timeOfImpact, node: this.host.nodeOf(hit.collider), collider: hit.collider };
  }

  private readonly pileColliders = new Set<number>();
  private isPile(c: RAPIER.Collider): boolean { return this.pileColliders.has(c.handle); }

  private pile(at: THREE.Vector3, amount: number): void {
    if (amount <= 0) return;
    const bx = Math.floor(at.x / BAY), bz = Math.floor(at.z / BAY), seed = Math.imul(bx + 91, 7919) ^ Math.imul(bz + 57, 104729);
    _a.set((bx + 0.3 + 0.4 * noise(seed, 1)) * BAY, at.y, (bz + 0.3 + 0.4 * noise(seed, 2)) * BAY);
    let floor = this.floorAt(_a, 24);
    if (!floor) { _a.set(at.x, at.y, at.z); floor = this.floorAt(_a, 24); }
    if (!floor) return;
    const key = `${bx}:${bz}:${Math.round(floor.y)}`;
    let p = this.piles.get(key);
    if (!p) {
      if (this.piles.size >= PILES) return;
      this.piles.set(key, (p = { x: _a.x, y: floor.y, z: _a.z, cubic: 0, size: -1, seed: seed ^ Math.round(floor.y * 7), placed: null, collider: null, under: floor.node, slabs: [] }));
    }
    p.cubic += amount;
    if (p.size < TOP && p.cubic >= PILE[p.size + 1]![0]) this.growing.add(p);
  }

  private grow(p: Pile): void {
    while (p.size < TOP && p.cubic >= PILE[p.size + 1]![0]) p.size++;
    const [, r, h] = PILE[p.size]!;
    if (p.placed) this.skin.remove(p.placed);
    const g = brokenMasonry(r, h, p.seed), n = g.getAttribute('position').count, idx = new Uint32Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    const a = (k: string) => g.getAttribute(k).array;
    p.placed = this.skin.place([{ mat: 'concrete', p: a('position') as Float32Array, n: a('normal') as Float32Array, uv: a('uv') as Float32Array, c: a('color') as Uint8Array, idx }], _a.set(p.x, p.y, p.z), FLAT);
    g.dispose();
    while (p.slabs.length < SLABS[p.size]! && this.standing < SLABS_ALL) {
      const i = p.slabs.length, slab = this.stock[Math.floor(noise(p.seed, 31 + i) * this.stock.length)]!, s = { slab, at: new THREE.Vector3(), turn: new THREE.Quaternion(), collider: null };
      slabAt(slab, p.seed, i, r, h, s.at, s.turn);
      s.at.add(_a);
      p.slabs.push(s);
      this.standing++;
    }
    for (const s of p.slabs) p.placed.push(...this.skin.place(s.slab.parts, s.at, s.turn));
    this.solid(p, r, h);
  }

  /** A low cone. False while the player stands in it: it waits, so nobody is ever shut into rubble. */
  private solid(p: Pile, r: number, h: number): boolean {
    const { physics } = this.host.ctx, you = this.host.ctx.player?.position;
    if (you instanceof THREE.Vector3 && Math.hypot(you.x - p.x, you.z - p.z) < r + 0.5 && you.y > p.y - 1.9 && you.y < p.y + h) return false;
    this.growing.delete(p);
    if (p.collider) { this.pileColliders.delete(p.collider.handle); physics.world.removeCollider(p.collider, false); }
    const points = new Float32Array(51);
    // A blunt point, not a flat top: the nav takes flat ground at the building's own levels only.
    points[49] = h * 0.85;
    for (let i = 0; i < 8; i++) {
      const c = Math.cos(i * 0.7854), s = Math.sin(i * 0.7854);
      points.set([c * r * 0.92, 0, s * r * 0.92, c * r * 0.42, h * 0.7, s * r * 0.42], i * 6);
    }
    p.collider = physics.addStaticBox(_a.set(p.x, p.y, p.z), _b.set(r, h, r), null, 'concrete');
    p.collider.setShape(new physics.R.ConvexPolyhedron(points));
    this.pileColliders.add(p.collider.handle);
    for (const s of p.slabs) if (!s.collider) this.pileColliders.add((s.collider = physics.addStaticBox(s.at, _b.copy(s.slab.half).multiplyScalar(0.86).setY(s.slab.half.y), s.turn, 'concrete')).handle);
    return (this.navStale = true);
  }

  private removePile(key: string, p: Pile): void {
    if (p.placed) this.skin.remove(p.placed);
    if (p.collider) { this.pileColliders.delete(p.collider.handle); this.host.ctx.physics.world.removeCollider(p.collider, false); }
    for (const s of p.slabs) if (s.collider) { this.pileColliders.delete(s.collider.handle); this.host.ctx.physics.world.removeCollider(s.collider, false); }
    this.standing -= p.slabs.length;
    this.piles.delete(key);
    this.growing.delete(p);
  }

  /** What lay on a floor that has gone goes with it, and ends one storey down. */
  released(node: StructuralNode): void {
    this.navStale = true;
    this.quiet = 0;
    for (const [key, p] of this.piles) {
      if (!p.under || (p.under !== node && !(p.under.origId === node.origId && this.host.distanceTo(node, _a.set(p.x, p.y, p.z)) < 0.4))) continue;
      this.removePile(key, p);
      this.puff(_a.set(p.x, p.y, p.z), 3);
      this.pile(_a.clone().setY(p.y - 1), p.cubic);
    }
    for (let i = this.lying.length - 1; i >= 0; i--) {
      const l = this.lying[i]!, { under } = l;
      if ((under && (under === node || (under.origId === node.origId && this.host.distanceTo(node, l.at) < 1))) ||
        (l.wreck?.up && this.host.distanceTo(node, l.at) < l.wreck.up)) this.breakUp(i);
    }
  }

  /** What it lay on has moved from under it (a car): it comes down the rest of the way. */
  undercut(box: THREE.Box3): void {
    for (let i = this.lying.length - 1; i >= 0; i--) if (box.distanceToPoint(this.lying[i]!.at) < 0.5) this.breakUp(i);
  }

  private breakUp(i: number): void {
    const [l] = this.lying.splice(i, 1);
    this.skin.remove(l!.placed);
    this.clearWreck(l!);
    this.puff(l!.at, 1.6);
    this.pile(l!.at.setY(l!.at.y - 1), l!.cubic);
  }

  // ---- frame ---------------------------------------------------------------------------------------------------

  update(dt: number): void {
    this.time += dt;
    this.crushed = Math.max(0, this.crushed - dt * CRUSH_FADES);
    this.sounds = this.puffs = this.crushes = 0;
    if (this.clouds.length) this.roll(dt);
    this.tower?.update(dt);
    if (this.tower && !this.tower.up) { this.tower = null; this.dirty = true; }
    if (this.idle && this.quiet > 2) return;
    this.quiet += dt;
    if (this.front) {
      this.flatten(this.front);
      this.host.refresh();
      return;
    }
    let budget = this.work(PER_FRAME);
    this.solved += dt;
    if (this.buckling && this.solved > BUCKLE_EVERY) this.dirty = true;
    if (this.dirty && ((!this.strikes.length && this.wave === null) || this.solved > 0.12)) { this.solve(); budget -= 2; }
    if (this.wave !== null) {
      if (this.waiting.length) this.wave += dt; else if (!this.dirty) this.wave = null;
      if (this.wave !== null && this.wave < 0) this.strain(dt);
    }
    while (budget > 0 && this.waiting.length && this.host.airborne < AIRBORNE) {
      if (this.wave !== null && this.order(this.waiting[this.waiting.length - 1]!.node) > this.wave * WAVE) break;
      budget -= this.drop(this.waiting.pop()!);
    }
    let heaps = this.swept ? HEAPS : 1;
    if (budget > 0) for (const p of this.growing) {
      if (!p.placed || (p.size < TOP && p.cubic >= PILE[p.size + 1]![0])) this.grow(p);
      else if (!this.solid(p, PILE[p.size]![1], PILE[p.size]![2])) continue;
      if (--heaps <= 0) break;
    }
    if (!this.idle || budget < PER_FRAME) this.host.refresh();
  }

  /** Masonry on the player's head: once in a while, and never the whole house at once. */
  crushPlayer(node: StructuralNode, at: THREE.Vector3, turn: THREE.Quaternion, speed: number): void {
    const { player } = this.host.ctx;
    if (!(player?.position instanceof THREE.Vector3) || !player.alive || this.time - this.hurtPlayerAt < 0.55 || speed < 4.5 || this.time < this.spared) return;
    if (at.y < player.position.y + 0.4) return;
    _a.copy(player.position).y += 1.4;
    _a.sub(at).applyQuaternion(_q.copy(turn).invert());
    const h = node.half;
    if (Math.hypot(Math.max(0, Math.abs(_a.x) - h.x), Math.max(0, Math.abs(_a.y) - h.y), Math.max(0, Math.abs(_a.z) - h.z)) > 0.45) return;
    const amount = Math.min(clamp(12 + volume(node) * speed * 3.2, 14, 55), CRUSH - this.crushed);
    if (amount < 4) return;
    this.hurtPlayerAt = this.time;
    this.crushed += amount;
    player.takeDamage({ amount, from: at.clone(), type: 'crush', source: 'structural_collapse' });
  }

  /** Dust that rolls out along the ground from something heavy that came down here, and then hangs over it. */
  cloud(at: THREE.Vector3, seed: number): void {
    if (this.clouds.filter(c => c.t < ROLL).length < CLOUDS) this.clouds.push({ x: at.x, y: at.y, z: at.z, t: 0, seed });
  }

  private roll(dt: number): void {
    const { fx } = this.host.ctx;
    if ((this.puffIn -= dt) > 0) for (const c of this.clouds) c.t += dt;
    else {
      this.puffIn = ROLL_EVERY;
      for (const c of this.clouds) {
        c.t += dt;
        const k = Math.round(c.t * 60);
        if (c.t > ROLL) {
          // Then it hangs there, thinner and thinner.
          if (noise(c.seed, k) > 0.24 * (1 - c.t / HANG)) continue;
          const a = noise(c.seed, k + 1) * 6.283, r = noise(c.seed, k + 2) * 12;
          fx?.smoke?.(_a.set(c.x + Math.cos(a) * r, c.y + 1 + noise(c.seed, k + 3) * 5, c.z + Math.sin(a) * r), 0x9a9388, 8 + noise(c.seed, k + 4) * 4, 6 + noise(c.seed, k + 5) * 3);
          continue;
        }
        const r = 3 + ROLL_OUT * (1 - Math.exp(-2 * c.t / ROLL)), a = noise(c.seed, k) * 6.283;
        for (let i = 0; i < 2; i++) {
          _a.set(c.x + Math.cos(a + i * 3.1) * r, c.y + 0.6 + noise(c.seed, k + i + 90) * 1.8, c.z + Math.sin(a + i * 3.1) * r);
          fx?.smoke?.(_a, i ? 0xa79e90 : 0x958c80, 3.4 + r * 0.22, 3.5 + noise(c.seed, k + i + 130) * 2.5);
        }
      }
    }
    while (this.clouds.length && this.clouds[0]!.t > HANG) this.clouds.shift();
  }

  private puff(at: THREE.Vector3, size: number): void {
    if (this.puffs++ >= 7) return;
    this.host.ctx.fx?.dust?.(at, UP, size);
    if (size > 1.5) this.host.ctx.fx?.smoke?.(at, 0x9a9184, size * 1.5, 1.8 + size * 0.4);
  }

  private sound(id: string, at: THREE.Vector3, volume: number): void {
    if (this.sounds++ >= 2) return;
    this.host.ctx.audio?.play?.(id, { position: at, volume, pitch: id === 'wood_crunch' ? 1.1 : 0.9, pitchJitter: 0.12 });
  }

  // ---- co-op ---------------------------------------------------------------------------------------------------

  breaks(): StructuralBreaks {
    return {
      cuts: this.cuts.map(c => [...c] as Cut),
      gone: this.cluster.nodes.filter(n => n.state !== 'intact').map(n => n.id),
      rubble: [...this.piles.values()].map(p => [round(p.x), round(p.y), round(p.z), round(p.cubic)]),
      wrecks: this.lying.flatMap(({ at, wreck: w }) => (w ? [[w.id, at.x, at.y, at.z, w.turn.x, w.turn.y, w.turn.z, w.turn.w] as StructuralBreaks['wrecks'][number]] : [])),
    };
  }

  /** Brings a fresh building to that state without a sound. Cuts already made here are kept. */
  apply(b: StructuralBreaks): void {
    for (const [id, x, y, z, cells] of b.cuts) {
      const node = this.cluster.byId.get(id);
      if (!node || node.isFractureCell || node.state !== 'intact') continue;
      this.divide(node, _b.set(x, y, z).applyQuaternion(node.baseQuat).add(node.basePos).clone(), cells);
    }
    const wrecks = b.wrecks.map(w => ({ w, node: this.cluster.byId.get(w[0])!, parts: this.skin.take(w[0]) }));
    for (const id of b.gone) {
      const node = this.cluster.byId.get(id);
      if (node?.state !== 'intact') continue;
      this.host.free(this.cluster, node);
      this.host.vanish(node);
    }
    for (const { w: [, x, y, z, qx, qy, qz, qw], node, parts } of wrecks) {
      this.wreck(node, parts, new THREE.Vector3(x, y, z), new THREE.Quaternion(qx, qy, qz, qw));
    }
    for (const [x, y, z, amount] of b.rubble) this.pile(_b.set(x, y + 0.2, z), amount);
    for (const p of [...this.growing]) this.grow(p);
    this.dirty = false;
    this.host.refresh();
  }

  /** For tests and the lab. */
  census(): { waiting: number; lying: number; piles: number; strikes: number } {
    return { waiting: this.waiting.length, lying: this.lying.length, piles: this.piles.size, strikes: this.strikes.length };
  }

  clear(): void {
    for (const l of this.lying) this.clearWreck(l);
    this.tower?.clear();
    this.tower = null;
    this.toppled = false;
    for (const p of this.piles.values()) for (const c of [p.collider, ...p.slabs.map(s => s.collider)]) if (c) this.host.ctx.physics.world.removeCollider(c, false);
    this.standing = 0;
    this.piles.clear();
    this.pileColliders.clear();
    this.growing.clear();
    this.wave = null;
    this.clouds.length = this.lying.length = this.strikes.length = this.waiting.length = this.cuts.length = 0;
    this.dirty = this.buckling = false;
    this.swept = this.front = null;
  }
}

const round = (v: number) => Math.round(v * 100) / 100;
/** Thin parts that fall and lie in one piece: steel decks and posts, lengths of ramp. */
const whole = (n: StructuralNode) => !n.piece && !n.lazyFracture && (n.materialClass === 'metal' || (n.kind === 'catwalk' && Math.min(n.half.x, n.half.y, n.half.z) < 0.3));
/** Big enough to be worth seeing fly. */
const slab = (n: StructuralNode) => n.materialClass === 'concrete' && n.half.length() > 1.3;
const deck = (n: StructuralNode) => (n.kind === 'slab' || n.kind === 'roof') && n.materialClass === 'concrete';
/** Cubic metres of rubble in a part. Steel and timber leave none. */
const cubic = (n: StructuralNode) => (n.materialClass === 'concrete' ? volume(n) : 0);
const volume = (n: StructuralNode) => {
  const h = n.piece ? n.spec.half as THREE.Vector3 : n.half;
  return h.x * h.y * h.z * 8 * (n.piece?.fraction ?? 1);
};
