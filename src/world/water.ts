/**
 * Where water (or an extinguisher's powder) is in the air or on the floor right now: under a running sprinkler, where a holed pipe
 * lands, in the fountain, in a burst water cooler's splash, in the white cloud of an extinguisher. One list, asked by everything
 * that burns: the ground fire (world/fire.ts), the flamethrower's pools (weapons/Flames.ts), burning furniture (world/flammable.ts),
 * parked cars, men on fire (EnemyManager `douse`) and burning bodies (gore/fire.ts). Nothing here pushes: each of them looks at the
 * place it burns, and goes out if it is wet there. White phosphorus and thermite never ask.
 *
 * It is also what wets the player: standing in water that falls washes the blood off hands and gun and leaves wet footprints, as the
 * fountain does (map/office/fountain.ts keeps its own pool, steps and prints).
 */
import * as THREE from 'three';
import { CG, type Ctx } from '../core/contracts';

/** `pool`: stands for good. `rain`: under a sprinkler. `jet`: where a pipe's leak lands. `splash`: thrown once. `foam`: powder, which wets nobody. */
export type WaterKind = 'pool' | 'rain' | 'jet' | 'splash' | 'foam';

export interface WaterSource {
  readonly kind: WaterKind;
  /** Middle of the wet patch on the floor. */
  readonly at: THREE.Vector3;
  /** Height the water comes from. */
  top: number;
  radius: number;
  /** World time it ends (`Infinity` for a pool). */
  until: number;
}

export const WaterTuning = {
  /** Metres round the middle that a sprinkler rains on, and that a pipe's jet soaks where it lands. */
  rain: 2.9,
  jet: 1.5,
  /** How far out a pipe's jet comes down. */
  throw: 1.7,
  /** An extinguisher's cloud: metres, and the seconds it goes on smothering what is in it. */
  cloud: 3.6,
  cloudFor: 6,
  /** Seconds the player drips after stepping out. */
  drip: 14,
  /** Most sources at once. The oldest that is not a pool goes. */
  most: 40,
  /** Seconds between hisses heard, and steam puffs drawn a second at most. */
  hissGap: 0.09,
  puffs: 26,
};

const DOWN = new THREE.Vector3(0, -1, 0);
const _p = new THREE.Vector3();
const _hit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete' as const, collider: null };
const PRINTS = 12;

export class WaterField {
  readonly root = new THREE.Group();
  readonly sources: WaterSource[] = [];
  /** The player stands in falling water now, and how wet that has left them, 0..1. */
  washing = false;
  wetness = 0;
  /** Hisses asked for, for the tests and the probes. */
  readonly stats = { hisses: 0 };
  private time = 0;
  private nextHiss = 0;
  private puffs = WaterTuning.puffs;
  private readonly prints: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly lastStep = new THREE.Vector3(1e6, 0, 0);
  private index = 0;

  constructor(private readonly ctx: Ctx) {
    this.root.name = 'wet prints';
  }

  /** The floor round a point, for where falling water lands: the lowest of a few looks, since a desk may stand in the middle. */
  private floor(x: number, y: number, z: number, radius: number): number {
    let low = Infinity;
    for (let i = 0; i < 5; i++) {
      const a = i * 1.571 + 0.4, r = i ? radius * 0.7 : 0;
      _p.set(x + Math.cos(a) * r, y - 0.15, z + Math.sin(a) * r);
      if (this.ctx.physics?.raycastInto?.(_p, DOWN, 12, CG.World, _hit)) low = Math.min(low, _hit.point.y);
    }
    return low < Infinity ? low : y - 3.5;
  }

  /** Water from `from` (a head, a hole, a tank) wets the floor round `x, z` for `seconds`. */
  add(kind: WaterKind, from: THREE.Vector3, radius: number, seconds: number, x = from.x, z = from.z): WaterSource {
    if (this.sources.length >= WaterTuning.most) {
      const old = this.sources.findIndex(s => s.kind !== 'pool');
      if (old >= 0) this.sources.splice(old, 1);
    }
    const s: WaterSource = { kind, at: new THREE.Vector3(x, this.floor(x, from.y, z, radius), z), top: from.y, radius, until: this.time + seconds };
    this.sources.push(s);
    return s;
  }

  /** A pool that stands on the map: its middle at the floor, and the height of its water. */
  pool(x: number, floor: number, z: number, radius: number, depth: number): WaterSource {
    const s: WaterSource = { kind: 'pool', at: new THREE.Vector3(x, floor, z), top: floor + depth, radius, until: Infinity };
    this.sources.push(s);
    return s;
  }

  /** Runs for `seconds` more from now (a head hit again), or ends it with 0. */
  extend(s: WaterSource, seconds: number): void {
    s.until = this.time + seconds;
  }

  private covers(s: WaterSource, x: number, y: number, z: number): boolean {
    if (s.until <= this.time) return false;
    const dx = x - s.at.x, dz = z - s.at.z;
    if (dx * dx + dz * dz > s.radius * s.radius) return false;
    // A pool reaches a man standing in it to the waist, who throws himself about in it. The rest falls from its top to the floor.
    return y > s.at.y - 0.5 && y < s.top + (s.kind === 'pool' ? 1.1 : s.kind === 'foam' ? 1.4 : 0.3);
  }

  /** What puts out a fire at `p`: the source there, or null. */
  at(p: { x: number; y: number; z: number }): WaterSource | null {
    for (let i = 0; i < this.sources.length; i++) if (this.covers(this.sources[i]!, p.x, p.y, p.z)) return this.sources[i]!;
    return null;
  }

  /** The nearest water a burning man would run for within `reach` metres on this floor: it must still be there when he arrives. */
  nearest(from: THREE.Vector3, reach: number, speed = 5): WaterSource | null {
    let best: WaterSource | null = null, least = reach;
    for (const s of this.sources) {
      if (s.kind === 'foam' || s.kind === 'splash' || Math.abs(s.at.y - from.y) > 1.6) continue;
      const d = Math.max(0, Math.hypot(s.at.x - from.x, s.at.z - from.z) - s.radius);
      if (d >= least || s.until - this.time < (d * 1.3) / speed + 1) continue;
      least = d;
      best = s;
    }
    return best;
  }

  /** Fire meets water: a hiss and a puff of white steam, thinned when a lot goes out at once. */
  hiss(at: THREE.Vector3, size = 1): void {
    this.stats.hisses++;
    if (this.puffs >= 1) {
      this.puffs -= 1;
      this.ctx.fx?.steam?.(at, size);
    }
    if (this.time < this.nextHiss) return;
    this.nextHiss = this.time + WaterTuning.hissGap;
    this.ctx.audio?.play?.('fire_douse', { position: at, volume: Math.min(1, 0.45 + size * 0.4), pitch: 1.12 - Math.min(0.3, size * 0.14), pitchJitter: 0.1 });
  }

  update(dt: number): void {
    this.time += dt;
    this.puffs = Math.min(WaterTuning.puffs * 0.4, this.puffs + WaterTuning.puffs * dt);
    for (let i = this.sources.length - 1; i >= 0; i--) if (this.sources[i]!.until <= this.time) this.sources.splice(i, 1);
    this.billow(dt);
    this.wash(dt);
  }

  /** An extinguisher's cloud hangs as long as it smothers, thinner towards the end. */
  private billow(dt: number): void {
    for (const s of this.sources) {
      if (s.kind !== 'foam' || s.radius < WaterTuning.cloud || Math.random() > dt * 7 * Math.min(1, (s.until - this.time) / 3)) continue;
      const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * s.radius * 0.7;
      _p.set(s.at.x + Math.cos(a) * r, s.at.y + 0.3 + Math.random() * 1.3, s.at.z + Math.sin(a) * r);
      this.ctx.fx?.smoke?.(_p, 0xe6ebee, 1.9 + Math.random() * 0.8, 2.2);
    }
  }

  private wash(dt: number): void {
    const p = this.ctx.player;
    const here = p?.alive && p.position instanceof THREE.Vector3 ? p.position : null;
    let wet = false;
    if (here) for (const s of this.sources) {
      if (s.kind !== 'pool' && s.kind !== 'foam' && this.covers(s, here.x, here.y + 0.9, here.z)) { wet = true; break; }
    }
    this.washing = wet;
    this.wetness = wet ? 1 : Math.max(0, this.wetness - dt / WaterTuning.drip);
    if (wet) {
      this.ctx.viewmodel?.cleanBlood?.('wash');
      const sheath = this.ctx.weapons?.katanaSheath;
      if (sheath) sheath.bloody = false;
    }
    for (const print of this.prints) if (print.visible) {
      print.material.opacity -= dt * 0.13;
      print.visible = print.material.opacity > 0;
    }
    if (!here || this.wetness <= 0 || !p.grounded || this.lastStep.distanceTo(here) < 1.25) return;
    this.lastStep.copy(here);
    if (wet) this.ctx.audio?.play?.('fountain_step', { position: here, volume: 0.5, pitch: 1.12, pitchJitter: 0.14 });
    else this.step(here, p.yaw);
  }

  private step(at: THREE.Vector3, yaw: number): void {
    let print = this.prints[this.index % PRINTS];
    if (!print) {
      const sole = this.prints[0]?.geometry ?? new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2);
      print = new THREE.Mesh(sole, new THREE.MeshBasicMaterial({ color: 0x1b2a30, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      print.scale.set(0.087, 1, 0.165);
      this.prints.push(print);
      this.root.add(print);
    }
    const side = this.index++ % 2 ? 0.13 : -0.13;
    print.position.set(at.x + side * Math.cos(yaw), at.y + 0.018, at.z - side * Math.sin(yaw));
    print.rotation.y = yaw;
    print.visible = true;
    print.material.opacity = this.wetness * 0.5;
  }

  /** The pools stay: they are the map's. */
  reset(): void {
    for (let i = this.sources.length - 1; i >= 0; i--) if (this.sources[i]!.kind !== 'pool') this.sources.splice(i, 1);
    this.washing = false;
    this.wetness = 0;
    for (const print of this.prints) print.visible = false;
  }

  dispose(): void {
    this.sources.length = 0;
    this.root.removeFromParent();
    this.prints[0]?.geometry.dispose();
    for (const print of this.prints) print.material.dispose();
  }
}
