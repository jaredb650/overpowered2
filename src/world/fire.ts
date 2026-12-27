/**
 * Systemic Wind- and Slope-Driven World Fire Simulation.
 *
 * Manages a 3D-bucketed sparse fire field (1.4 m XZ × 0.6 m Y cells, hard-capped at 220 active
 * cells) that spreads dynamically by wind, gusts, slope, and drifting embers, respects wall LOS
 * and wet puddles, scorches floors via `ScorchMap`, heats wooden structures/props/barrels, stamps
 * soft avoidance into `NavGraph`, and deals devastating fire DPS to enemies.
 *
 * Player safety guarantee: world fire NEVER damages, slows, flinches, or blinds the player.
 */
import * as THREE from 'three';
import { clamp, rand } from '../core/math';
import { DevFlags } from '../core/devflags';
import {
  CG,
  type Ctx,
  type DamageInfo,
  type FirePhase,
  type FireWindSpec,
  type FuelKind,
  type LoopHandle,
  type RayHit,
  type SurfaceKind,
  type WorldFireSystem,
} from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { samplePuddleWetness } from '../render/materials/worldSurface';
import type { NavGraph } from './nav';
import type { WaterField } from './water';

export const FIRE_CELL_XZ = 1.4;
export const FIRE_CELL_Y = 0.6;
export const FIRE_MAX_CELLS = 220;
const MAX_ASH_HISTORY = 512;
const SIM_DT = 0.2; // 5 Hz fixed simulation tick
const MAX_RAYCASTS_PER_TICK = 8;
const MAX_EMBERS = 24;
const MAX_FIRE_LIGHTS = 4;
const PARTICLE_BUDGET_PER_SEC = 360;
const FIRE_VIS_DIST_SQ = 68 * 68;
const LIGHT_REFRESH_INTERVAL = 0.14;
const CRACKLE_MIN_INTERVAL = 0.45;
/** Seconds of water that put a patch of ground out. */
const DOUSE_SECONDS = 0.35;
const UP = new THREE.Vector3(0, 1, 0);

const NEIGHBOR_DIRS: readonly (readonly [number, number, number])[] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, 0.7071],
  [1, -1, 0.7071],
  [-1, 1, 0.7071],
  [-1, -1, 0.7071],
];

interface FuelSpec {
  readonly baseFuel: number;
  readonly burnRate: number;
  readonly heatOut: number;
  readonly ignThresh: number;
  readonly dps: number;
  readonly spreadMul: number;
  readonly windSens: number;
}

const FUEL_SPECS: Record<FuelKind, FuelSpec> = {
  grass: { baseFuel: 5.5, burnRate: 1.12, heatOut: 0.72, ignThresh: 0.52, dps: 22, spreadMul: 0.74, windSens: 0.85 },
  wood: { baseFuel: 16.0, burnRate: 0.8, heatOut: 1.12, ignThresh: 0.5, dps: 32, spreadMul: 0.82, windSens: 0.7 },
  oil: { baseFuel: 10.5, burnRate: 1.15, heatOut: 1.15, ignThresh: 0.22, dps: 36, spreadMul: 0.8, windSens: 0.6 },
  napalm: { baseFuel: 11.5, burnRate: 1.1, heatOut: 1.4, ignThresh: 0.12, dps: 46, spreadMul: 0.88, windSens: 0.45 },
  fabric: { baseFuel: 8.5, burnRate: 1.08, heatOut: 0.9, ignThresh: 0.35, dps: 26, spreadMul: 0.8, windSens: 0.75 },
  thermite: { baseFuel: 12.5, burnRate: 1.05, heatOut: 1.6, ignThresh: 0.12, dps: 54, spreadMul: 0.5, windSens: 0.2 },
  carpet: { baseFuel: 6.5, burnRate: 1.0, heatOut: 0.6, ignThresh: 0.5, dps: 22, spreadMul: 0.3, windSens: 0.2 },
  concrete: { baseFuel: 1.2, burnRate: 1.5, heatOut: 0.25, ignThresh: 0.95, dps: 16, spreadMul: 0.0, windSens: 0.15 },
};

const PHASE_CODE: Record<FirePhase, number> = {
  unlit: 0,
  preheat: 1,
  igniting: 2,
  raging: 3,
  ember: 4,
  ash: 5,
};

const CODE_TO_PHASE: readonly FirePhase[] = ['unlit', 'preheat', 'igniting', 'raging', 'ember', 'ash'];

const FUEL_CODE: Record<FuelKind, number> = {
  grass: 0,
  wood: 1,
  oil: 2,
  napalm: 3,
  fabric: 4,
  concrete: 5,
  thermite: 6,
  carpet: 7,
};

/** Liquid fuel that clings, burns on anything and is not slowed by a damp floor. */
const clings = (f: FuelKind): boolean => f === 'napalm' || f === 'thermite';

const CODE_TO_FUEL: readonly FuelKind[] = ['grass', 'wood', 'oil', 'napalm', 'fabric', 'concrete', 'thermite', 'carpet'];

export function encodeFirePhase(phase: FirePhase): number {
  return PHASE_CODE[phase];
}

export function decodeFirePhase(code: number): FirePhase {
  return CODE_TO_PHASE[code] ?? 'unlit';
}

export function encodeFuelKind(fuel: FuelKind): number {
  return FUEL_CODE[fuel];
}

export function decodeFuelKind(code: number): FuelKind {
  return CODE_TO_FUEL[code] ?? 'grass';
}

/** Deterministic 53-bit integer key for a 3D fire cell coordinate (supports ±2000 in XZ and ±500 in Y). */
export function fireCellKey(gx: number, gy: number, gz: number): number {
  const x = (gx + 4096) & 0x1fff; // 13 bits
  const z = (gz + 4096) & 0x1fff; // 13 bits
  const y = (gy + 1024) & 0x7ff;  // 11 bits
  return (y * 8192 + z) * 8192 + x;
}

export interface FireCell {
  activeIndex: number;
  active: boolean;
  key: number;
  gx: number;
  gy: number;
  gz: number;
  pos: THREE.Vector3;
  normal: THREE.Vector3;
  phase: FirePhase;
  fuelKind: FuelKind;
  heat: number;
  fuel: number;
  maxFuel: number;
  intensity: number;
  age: number;
  phaseAge: number;
  suppress: number;
  wetness: number;
  /** Seconds it has been under water (world/water.ts). */
  doused: number;
  scorched: boolean;
  ashStamped: boolean;
  navMarked: boolean;
  serial: number;
}

interface FloatingEmber {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  fuelKind: FuelKind;
}

export interface FireCoupling {
  heatStructures?(pos: THREE.Vector3, radius: number, energy: number, source?: string): void;
  heatProps?(pos: THREE.Vector3, radius: number, energy: number): void;
  extinguishWorld?(pos: THREE.Vector3, radius: number): void;
  onSyncCell?(
    gx: number, gy: number, gz: number,
    phase: FirePhase, fuel: FuelKind, intensity: number,
    x: number, y: number, z: number,
  ): void;
  onSyncExtinguish?(x: number, y: number, z: number, radius: number): void;
}

interface LightCluster {
  x: number;
  y: number;
  z: number;
  weight: number;
  maxIntensity: number;
  count: number;
  /** The share of `weight` that is napalm, for which loop it is heard as. */
  napalm: number;
}

/** A place a cluster of fire is heard from, kept from one clustering to the next so its loop stays its own. */
interface BedAnchor {
  readonly pos: THREE.Vector3;
  live: boolean;
  taken: boolean;
}

const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _rayHit: RayHit = {
  point: new THREE.Vector3(),
  normal: new THREE.Vector3(0, 1, 0),
  distance: 0,
  surface: 'concrete',
  collider: null,
};
const _wind = new THREE.Vector3();
const _tmp = new THREE.Vector3();
const _tmp2 = new THREE.Vector3();
const _dmg: DamageInfo = {
  amount: 0,
  type: 'fire',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(0, 1, 0),
  force: 0,
  source: 'world_fire',
};

export class FireSim implements WorldFireSystem {
  private readonly pool: FireCell[] = [];
  private readonly activeList: FireCell[] = [];
  private readonly tickCells = new Array<FireCell>(FIRE_MAX_CELLS);
  private readonly byKey = new Map<number, FireCell>();
  private readonly ashHistory = new Map<number, number>();
  private readonly embers: FloatingEmber[] = [];
  private readonly clusters: LightCluster[] = Array.from({ length: MAX_FIRE_LIGHTS }, () => ({
    x: 0, y: 0, z: 0, weight: 0, maxIntensity: 0, count: 0, napalm: 0,
  }));
  private readonly bedAnchors: BedAnchor[] = Array.from({ length: MAX_FIRE_LIGHTS }, () => ({ pos: new THREE.Vector3(), live: false, taken: false }));
  private readonly damagedThisTick = new Set<EnemyInstance>();
  private readonly enemyQuery: EnemyInstance[] = [];
  private readonly roarLoops: (LoopHandle | null)[] = [null, null];
  private readonly roarPos = [new THREE.Vector3(), new THREE.Vector3()];

  private nav: NavGraph | null = null;
  private windSpec: FireWindSpec;
  private simAccum = 0;
  private clock = 0;
  private lightTimer = 0;
  private crackleCooldown = 0;
  private particleTokens = 0;
  private nextSerial = 1;
  private spreadCursor = 0;
  private _activeCount = 0;
  /** When true, remote co-op guests run visuals/audio without running authoritative spread/enemy damage. */
  remoteControlled = false;
  /** The map laid carpet here (`MapSpec.floors`). */
  carpeted: ((at: THREE.Vector3) => boolean) | null = null;

  constructor(
    private readonly ctx: Ctx,
    wind?: FireWindSpec,
    private coupling: FireCoupling = {},
  ) {
    this.windSpec = wind ?? { dirX: 0.707, dirZ: 0.707, speed: 4.5, gust: 2.5, dryness: 1.0, wetness: 0.3 };
    for (let i = 0; i < FIRE_MAX_CELLS; i++) {
      this.pool.push({
        activeIndex: -1, active: false,
        key: 0,
        gx: 0,
        gy: 0,
        gz: 0,
        pos: new THREE.Vector3(),
        normal: new THREE.Vector3(0, 1, 0),
        phase: 'unlit',
        fuelKind: 'grass',
        heat: 0,
        fuel: 0,
        maxFuel: 1,
        intensity: 0,
        age: 0,
        phaseAge: 0,
        suppress: 0,
        wetness: 0,
        doused: 0,
        scorched: false,
        ashStamped: false,
        navMarked: false,
        serial: 0,
      });
    }
    for (let i = 0; i < MAX_EMBERS; i++) {
      this.embers.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        fuelKind: 'grass',
      });
    }
  }

  private get wet(): WaterField | undefined {
    return (this.ctx.world?.objects as { wet?: WaterField } | undefined)?.wet;
  }

  get activeCount(): number {
    return this._activeCount;
  }

  setWind(spec: FireWindSpec): void {
    this.windSpec = spec;
  }

  setCoupling(coupling: FireCoupling): void {
    this.coupling = { ...this.coupling, ...coupling };
  }

  attachNav(nav: NavGraph): void {
    this.nav = nav;
  }

  windAt(out: THREE.Vector3): THREE.Vector3 {
    const w = this.windSpec;
    if (w.speed <= 0.01 && w.gust <= 0.01) return out.set(0, 0, 0);
    const sway = Math.sin(this.clock * 0.17) * 0.2; // ±11.5 deg gentle wind shift
    const c = Math.cos(sway);
    const s = Math.sin(sway);
    const dx = w.dirX * c - w.dirZ * s;
    const dz = w.dirX * s + w.dirZ * c;
    const gustWave = 0.5 + 0.5 * Math.sin(this.clock * 0.43 + Math.sin(this.clock * 0.19) * 1.4);
    const spd = Math.max(0, w.speed + w.gust * gustWave);
    return out.set(dx * spd, 0, dz * spd);
  }

  /** Continuous 0..1 normalized fire heat at `pos` (nearest burning cells within 2.5 m). */
  heatAt(pos: THREE.Vector3): number {
    if (this._activeCount === 0) return 0;
    const cgx = Math.round(pos.x / FIRE_CELL_XZ);
    const cgy = Math.round(pos.y / FIRE_CELL_Y);
    const cgz = Math.round(pos.z / FIRE_CELL_XZ);
    let maxH = 0;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        for (let dy = -2; dy <= 2; dy++) {
          const cell = this.byKey.get(fireCellKey(cgx + dx, cgy + dy, cgz + dz));
          if (!cell || !cell.active || cell.intensity <= 0.01) continue;
          const distSq = cell.pos.distanceToSquared(pos);
          if (distSq > 6.25) continue; // 2.5 m
          const falloff = 1 - Math.sqrt(distSq) / 2.5;
          const h = cell.intensity * falloff;
          if (h > maxH) maxH = h;
        }
      }
    }
    return clamp(maxH, 0, 1);
  }

  /** Injects thermal heat (and ignition energy) into the fire field and nearby structures/props. */
  addHeat(pos: THREE.Vector3, radius: number, energy: number, source = 'fire'): void {
    if (energy <= 0 || radius <= 0) return;
    if (!this.remoteControlled) {
      this.coupling.heatStructures?.(pos, radius, energy, source);
      this.coupling.heatProps?.(pos, radius, energy);
    }

    const rCells = Math.max(0, Math.min(3, Math.ceil(radius / FIRE_CELL_XZ)));
    const cgx = Math.round(pos.x / FIRE_CELL_XZ);
    const cgz = Math.round(pos.z / FIRE_CELL_XZ);

    for (let dx = -rCells; dx <= rCells; dx++) {
      for (let dz = -rCells; dz <= rCells; dz++) {
        const wx = (cgx + dx) * FIRE_CELL_XZ;
        const wz = (cgz + dz) * FIRE_CELL_XZ;
        const d2 = (wx - pos.x) * (wx - pos.x) + (wz - pos.z) * (wz - pos.z);
        if (d2 > radius * radius && (dx !== 0 || dz !== 0)) continue;
        const falloff = 1 - Math.sqrt(d2) / Math.max(radius, FIRE_CELL_XZ);
        const e = energy * Math.max(0.25, falloff);
        this.probeAndHeatCell(wx, pos.y, wz, e, null, false);
      }
    }
  }

  /** Spills liquid accelerant (napalm or barrel oil) that burns furiously even on concrete/metal. */
  spillFuel(
    pos: THREE.Vector3,
    normal: THREE.Vector3,
    radius: number,
    fuel: 'napalm' | 'oil' | 'thermite',
    amount = 1.0,
  ): void {
    const r = Math.max(0.7, Math.min(radius, 6.0));
    const rCells = Math.max(0, Math.min(3, Math.ceil(r / FIRE_CELL_XZ)));
    const cgx = Math.round(pos.x / FIRE_CELL_XZ);
    const cgz = Math.round(pos.z / FIRE_CELL_XZ);
    const spec = FUEL_SPECS[fuel];

    for (let dx = -rCells; dx <= rCells; dx++) {
      for (let dz = -rCells; dz <= rCells; dz++) {
        const wx = (cgx + dx) * FIRE_CELL_XZ;
        const wz = (cgz + dz) * FIRE_CELL_XZ;
        const dist = Math.hypot(wx - pos.x, wz - pos.z);
        if (dist > r && (dx !== 0 || dz !== 0)) continue;
        const falloff = clamp(1 - dist / (r + 0.35), 0.3, 1);
        const cell = this.probeAndHeatCell(wx, pos.y, wz, spec.ignThresh + 0.65 * amount * falloff, fuel, true, normal);
        if (cell) {
          // Plain fuel poured on burning thermite does not make it any easier to put out.
          if (cell.fuelKind !== 'thermite') cell.fuelKind = fuel;
          cell.maxFuel = Math.max(cell.maxFuel, spec.baseFuel * amount);
          cell.fuel = Math.min(spec.baseFuel * 1.6, cell.fuel + spec.baseFuel * amount * falloff);
          if (cell.phase === 'unlit' || cell.phase === 'preheat' || cell.phase === 'ash') {
            this.transitionPhase(cell, 'igniting');
          } else if (cell.phase === 'ember') {
            this.transitionPhase(cell, 'raging');
          }
          cell.intensity = Math.max(cell.intensity, 0.72 * falloff);
        }
      }
    }

    if (!this.remoteControlled) {
      this.coupling.heatStructures?.(pos, r + 0.9, 0.95 * amount, fuel);
      this.coupling.heatProps?.(pos, r + 0.9, 0.95 * amount);
    }
  }

  /** Snuffs active fire cells in a hiss of steam and cools nearby structures/props. Thermite burns on. */
  extinguishRadius(pos: THREE.Vector3, radius: number): void {
    const rSq = radius * radius;
    for (let i = this.activeList.length - 1; i >= 0; i--) {
      const c = this.activeList[i]!;
      if (c.pos.distanceToSquared(pos) > rSq) continue;
      if (c.fuelKind === 'thermite') continue;
      if (c.phase !== 'preheat') this.wet?.hiss(c.pos, 0.8);
      c.heat = 0;
      c.intensity = 0;
      this.ctx.fx.smokeWisp?.(c.pos, 1.4, 0.55);
      if (c.phase === 'raging' || c.phase === 'igniting' || c.phase === 'ember') {
        this.transitionPhase(c, 'ash');
      }
      this.recycleCell(c);
    }
    this.coupling.extinguishWorld?.(pos, radius);
    if (!this.remoteControlled) {
      this.coupling.onSyncExtinguish?.(pos.x, pos.y, pos.z, radius);
    }
  }

  /**
   * High-explosive shockwave: snuffs low-fuel weak flames in the inner overpressure core and flings
   * burning embers outward (or ignites a ring of spot fires if `incendiary` is true).
   */
  blastDisrupt(pos: THREE.Vector3, radius: number, incendiary = false): void {
    const coreSq = (radius * 0.65) * (radius * 0.65);
    const outerSq = (radius * 1.15) * (radius * 1.15);
    let flung = 0;

    for (let i = this.activeList.length - 1; i >= 0; i--) {
      const c = this.activeList[i]!;
      const dSq = c.pos.distanceToSquared(pos);
      if (dSq > outerSq) continue;
      if (!incendiary && dSq <= coreSq && !clings(c.fuelKind)) {
        this.ctx.fx.smokeWisp?.(c.pos, 1.3, 0.45);
        this.recycleCell(c);
        continue;
      }
      if (flung < 6 && (c.phase === 'raging' || c.phase === 'igniting')) {
        _tmp.subVectors(c.pos, pos).setY(0);
        if (_tmp.lengthSq() < 0.01) _tmp.set(rand(-1, 1), 0, rand(-1, 1));
        _tmp.normalize();
        this.spawnEmber(c.pos, _tmp.x * rand(5, 11), rand(4.5, 8.5), _tmp.z * rand(5, 11), c.fuelKind);
        flung++;
      }
    }

    if (incendiary) {
      this.spillFuel(pos, UP, Math.min(radius * 0.38, 2.8), 'oil', 0.7);
      const count = Math.min(4, Math.max(2, Math.round(radius * 0.3)));
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + rand(-0.25, 0.25);
        const spd = rand(3.0, 6.0);
        this.spawnEmber(pos, Math.cos(a) * spd, rand(3.2, 5.5), Math.sin(a) * spd, 'oil');
      }
    }
  }

  /** Applies an authoritative cell update received from the co-op host. */
  applyRemoteCell(
    gx: number, gy: number, gz: number,
    phase: FirePhase, fuel: FuelKind, intensity: number,
    x: number, y: number, z: number,
  ): void {
    const key = fireCellKey(gx, gy, gz);
    if (phase === 'unlit' || phase === 'ash') {
      const existing = this.byKey.get(key);
      if (existing) {
        if (phase === 'ash') this.stampFloor(existing, true);
        this.recycleCell(existing);
      }
      return;
    }
    let cell: FireCell | null | undefined = this.byKey.get(key);
    if (!cell) {
      cell = this.allocCell(key, gx, gy, gz, x, y, z, UP, fuel);
      if (!cell) return;
    }
    cell.pos.set(x, y, z);
    cell.fuelKind = fuel;
    cell.intensity = clamp(intensity, 0, 1.2);
    cell.phase = phase;
    if ((phase === 'raging' || phase === 'ember') && !cell.scorched) {
      this.stampFloor(cell, false);
    }
  }

  /** Serializes all active burning cells for late-joining co-op guests. */
  snapshotCells(out: { gx: number; gy: number; gz: number; phase: FirePhase; fuel: FuelKind; intensity: number; x: number; y: number; z: number }[]): void {
    out.length = 0;
    for (let i = 0; i < this.activeList.length; i++) {
      const c = this.activeList[i]!;
      if (!c.active || c.phase === 'unlit' || c.phase === 'ash') continue;
      out.push({
        gx: c.gx,
        gy: c.gy,
        gz: c.gz,
        phase: c.phase,
        fuel: c.fuelKind,
        intensity: c.intensity,
        x: c.pos.x,
        y: c.pos.y,
        z: c.pos.z,
      });
    }
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const clampedDt = Math.min(dt, 0.1);
    this.clock += clampedDt;
    this.crackleCooldown = Math.max(0, this.crackleCooldown - clampedDt);

    if (!this.remoteControlled) {
      this.updateEmbers(clampedDt);
      this.simAccum += clampedDt;
      while (this.simAccum >= SIM_DT) {
        this.simAccum -= SIM_DT;
        this.stepSimulation(SIM_DT);
      }
    }

    this.updateRender(clampedDt);
    this.updateAudio(clampedDt);
  }

  reset(): void {
    for (let i = this.activeList.length - 1; i >= 0; i--) {
      this.recycleCell(this.activeList[i]!, true);
    }
    this.activeList.length = 0;
    this.byKey.clear();
    this.ashHistory.clear();
    for (let i = 0; i < this.embers.length; i++) this.embers[i]!.active = false;
    for (let i = 0; i < this.roarLoops.length; i++) {
      this.roarLoops[i]?.stop(0.25);
      this.roarLoops[i] = null;
    }
    this._activeCount = 0;
    this.simAccum = 0;
    this.lightTimer = 0;
    this.particleTokens = 0;
  }

  dispose(): void {
    this.reset();
  }

  // ---------------------------------------------------------------------------
  // Simulation step (5 Hz)
  // ---------------------------------------------------------------------------

  private stepSimulation(dt: number): void {
    if (this.activeList.length === 0) return;
    const wind = this.windAt(_wind);
    const windSpeed = Math.hypot(wind.x, wind.z);
    const windNx = windSpeed > 0.01 ? wind.x / windSpeed : 0;
    const windNz = windSpeed > 0.01 ? wind.z / windSpeed : 0;
    const dryness = clamp(this.windSpec.dryness, 0.2, 2.0);
    let rayBudget = MAX_RAYCASTS_PER_TICK;

    this.damagedThisTick.clear();

    // Heating a prop can synchronously remove a whole patch and reuse its pool slots.
    // Keep the starting order and ignore any slot whose current occupant arrived this tick.
    const count = this.activeList.length;
    const cutoff = this.nextSerial;
    for (let i = 0; i < count; i++) this.tickCells[i] = this.activeList[i]!;
    for (let i = count - 1; i >= 0; i--) {
      const c = this.tickCells[i]!;
      if (!c.active || c.serial >= cutoff) continue;
      c.age += dt;
      c.phaseAge += dt;

      if (c.suppress > 0) {
        c.suppress = Math.max(0, c.suppress - dt);
        c.heat = Math.max(0, c.heat - dt * 1.4);
        if (c.heat <= 0.01 && c.phase === 'preheat') this.recycleCell(c);
        continue;
      }

      // Under a sprinkler, a jet or an extinguisher's cloud: a moment, and it is out.
      if (c.fuelKind !== 'thermite' && this.wet?.at(c.pos)) {
        c.doused += dt;
        if (c.phase === 'preheat' || c.doused >= DOUSE_SECONDS + (c.serial % 4) * 0.12) {
          if (c.phase !== 'preheat') this.wet.hiss(c.pos, 0.55 + c.intensity * 0.5);
          this.recycleCell(c);
        }
        continue;
      }

      const spec = FUEL_SPECS[c.fuelKind];
      const wet = clings(c.fuelKind) ? 0 : c.wetness;

      if (c.phase === 'preheat') {
        c.heat -= dt * (0.28 + wet * 0.8);
        if (c.heat >= spec.ignThresh * (1 + wet * 0.9) / dryness) {
          this.transitionPhase(c, 'igniting');
        } else if (c.heat <= 0.02) {
          this.recycleCell(c);
        }
        continue;
      }

      if (c.phase === 'igniting') {
        const ignDur = clings(c.fuelKind) ? 0.35 : 0.75;
        c.intensity = clamp(0.32 + (c.phaseAge / ignDur) * 0.68, 0.3, 1.0);
        c.fuel -= dt * spec.burnRate * 0.55;
        if (c.phaseAge >= ignDur) {
          this.transitionPhase(c, 'raging');
        }
        continue;
      }

      if (c.phase === 'raging') {
        const windBoost = 1 + Math.min(windSpeed, 12) * 0.03 * spec.windSens;
        c.fuel -= dt * spec.burnRate * windBoost + wet * dt * 3.8;
        const fuelFrac = clamp(c.fuel / Math.max(c.maxFuel, 0.1), 0, 1);
        c.intensity = clamp(0.65 + fuelFrac * 0.45, 0.45, 1.1);

        if (!c.scorched && c.phaseAge >= 0.2) {
          this.stampFloor(c, false);
        }

        // Radiate heat to nearby structures, wooden shacks, breakables & explosive barrels.
        if ((i & 1) === (Math.floor(this.clock * 5) & 1)) {
          this.coupling.heatStructures?.(c.pos, 2.3, spec.heatOut * dt * 1.35, 'world_fire');
          if (!c.active || c.serial >= cutoff) continue;
          this.coupling.heatProps?.(c.pos, 2.3, spec.heatOut * dt * 1.25);
          if (!c.active || c.serial >= cutoff) continue;
        }

        // Devastating enemy fire damage (ZERO player damage!).
        this.damageEnemiesNear(c, dt);
        if (!c.active || c.serial >= cutoff) continue;

        // Launch wind-borne floating embers rarely from intense fuel fires (never from bare dirt/grass).
        if (
          windSpeed > 4.5
          && c.fuelKind !== 'grass'
          && spec.spreadMul > 0.5
          && dryness > 0.45
          && Math.random() < 0.012 * dryness * Math.min(windSpeed / 8, 1.4)
        ) {
          this.spawnEmber(
            c.pos,
            wind.x * rand(0.5, 0.85) + rand(-0.9, 0.9),
            rand(2.6, 4.8),
            wind.z * rand(0.5, 0.85) + rand(-0.9, 0.9),
            clings(c.fuelKind) ? 'oil' : c.fuelKind,
          );
        }

        if (c.fuel <= c.maxFuel * 0.18 || (wet > 0.72 && !clings(c.fuelKind))) {
          this.transitionPhase(c, 'ember');
        }
        continue;
      }

      if (c.phase === 'ember') {
        c.fuel -= dt * spec.burnRate * 0.55;
        const emberFrac = clamp(c.fuel / Math.max(c.maxFuel * 0.18, 0.1), 0, 1);
        c.intensity = emberFrac * 0.45;
        if (!c.ashStamped && c.phaseAge >= 0.8) {
          this.stampFloor(c, true);
        }
        if (c.fuel <= 0 || c.phaseAge >= 4.5) {
          this.transitionPhase(c, 'ash');
          this.recordAsh(c.key);
          this.recycleCell(c);
        }
        continue;
      }

      this.recycleCell(c);
    }

    // Round-robin spread pass so every raging cell gets a fair turn at the per-tick raycast budget.
    const spreadCount = this.activeList.length;
    if (spreadCount > 0) {
      const startIdx = this.spreadCursor % spreadCount;
      for (let k = 0; k < spreadCount; k++) {
        const c = this.activeList[(startIdx + k) % spreadCount]!;
        if (!c.active || c.serial >= cutoff || c.phase !== 'raging') continue;
        const spec = FUEL_SPECS[c.fuelKind];
        const wet = clings(c.fuelKind) ? 0 : c.wetness;
        if (spec.spreadMul > 0 && wet < 0.65) {
          rayBudget = this.spreadFromCell(c, spec, dt, windSpeed, windNx, windNz, dryness, rayBudget);
        }
      }
      this.spreadCursor = (startIdx + 1) % Math.max(1, this.activeList.length);
    }
  }

  private spreadFromCell(
    c: FireCell,
    spec: FuelSpec,
    dt: number,
    windSpeed: number,
    windNx: number,
    windNz: number,
    dryness: number,
    rayBudget: number,
  ): number {
    // Rotate starting neighbor index by clock+serial so all 8 directions get fair share under ray budget.
    const start = (c.serial + Math.floor(this.clock * 5)) & 7;
    for (let n = 0; n < 8; n++) {
      const dir = NEIGHBOR_DIRS[(start + n) & 7]!;
      const nx = c.gx + dir[0];
      const nz = c.gz + dir[1];
      const invLen = dir[2];
      const dxNorm = dir[0] * invLen;
      const dzNorm = dir[1] * invLen;

      // Wind multiplier: clear downwind bias without turning normal breezes into runaway firestorms.
      const windDot = dxNorm * windNx + dzNorm * windNz;
      const windFactor = windDot >= 0
        ? 1 + windDot * windSpeed * 0.16 * spec.windSens
        : Math.max(0.28, 1 + windDot * windSpeed * 0.08);

      const wx = nx * FIRE_CELL_XZ;
      const wz = nz * FIRE_CELL_XZ;

      // Fast path: neighbor already exists at same or adjacent Y slice.
      let neighbor: FireCell | undefined;
      for (let dy = -1; dy <= 1; dy++) {
        const cand = this.byKey.get(fireCellKey(nx, c.gy + dy, nz));
        if (cand && cand.active) {
          neighbor = cand;
          break;
        }
      }

      if (neighbor) {
        if (neighbor.phase === 'preheat' && neighbor.suppress <= 0) {
          const dy = neighbor.pos.y - c.pos.y;
          const slopeFactor = dy > 0.05
            ? 1 + Math.min(dy * 2.5, 2.5)
            : dy < -0.05
              ? Math.max(0.22, 1 + dy * 1.4)
              : 1;
          neighbor.heat += dt * spec.heatOut * spec.spreadMul * windFactor * slopeFactor * dryness * 0.3;
        }
        continue;
      }

      // Skip already-burned ash cells for natural spread so wildfires move as a crisp front.
      if (this.ashHistory.has(fireCellKey(nx, c.gy, nz))) continue;

      // Stochastic gate scaled by wind & dryness so we don't waste raycasts on unlikely upwind cells.
      const chance = clamp(0.085 * spec.spreadMul * windFactor * dryness, 0.015, 0.55);
      if (Math.random() > chance) continue;

      // LOS check between source cell and candidate cell (never bypass wall occlusion when rayBudget is exhausted).
      if (this.ctx.physics?.raycastInto) {
        if (rayBudget <= 0) continue;
        rayBudget--;
        _rayOrigin.set(c.pos.x, c.pos.y + 0.65, c.pos.z);
        _rayDir.set(wx - c.pos.x, 0, wz - c.pos.z);
        const dist = _rayDir.length();
        if (dist > 0.1) {
          _rayDir.divideScalar(dist);
          if (this.ctx.physics.raycastInto(_rayOrigin, _rayDir, dist - 0.15, CG.World, _rayHit)) {
            continue; // Blocked by solid wall
          }
        }
      }

      const baseHeat = dt * spec.heatOut * spec.spreadMul * windFactor * dryness * 0.32;
      this.probeAndHeatCell(wx, c.pos.y, wz, baseHeat, null, false, undefined, c.pos.y);
    }
    return rayBudget;
  }

  private damageEnemiesNear(c: FireCell, dt: number): void {
    const enemies = this.ctx.enemies;
    if (!enemies?.query) return;
    const spec = FUEL_SPECS[c.fuelKind];
    const count = enemies.query(c.pos, 1.85, this.enemyQuery) || 0;
    for (let i = 0; i < count; i++) {
      const e = this.enemyQuery[i]!;
      if (!e.alive || this.damagedThisTick.has(e)) continue;
      if (Math.abs(e.position.y - c.pos.y) > 2.2) continue;
      this.damagedThisTick.add(e);
      _dmg.amount = spec.dps * clamp(c.intensity, 0.5, 1.15) * dt;
      _dmg.point.copy(e.position).setY(e.position.y + 0.9);
      _dmg.dir.set(0, 1, 0);
      _dmg.source = clings(c.fuelKind) ? 'napalm' : 'world_fire';
      enemies.applyDamage(e, _dmg);
      enemies.afflict?.(e, 'burn', 4.2, clings(c.fuelKind) ? 'sticky' : undefined);
    }
  }

  private updateEmbers(dt: number): void {
    const wind = this.windAt(_wind);
    for (let i = 0; i < this.embers.length; i++) {
      const e = this.embers[i]!;
      if (!e.active) continue;
      e.life -= dt;
      if (e.life <= 0) {
        e.active = false;
        continue;
      }
      // Buoyant drift carried downwind, slowly descending.
      e.vel.x += (wind.x - e.vel.x) * Math.min(1, dt * 1.8);
      e.vel.z += (wind.z - e.vel.z) * Math.min(1, dt * 1.8);
      e.vel.y -= 4.8 * dt;
      const stepX = e.vel.x * dt;
      const stepY = e.vel.y * dt;
      const stepZ = e.vel.z * dt;
      const dist = Math.hypot(stepX, stepY, stepZ);

      if (dist > 0.01 && this.ctx.physics?.raycastInto) {
        _rayOrigin.copy(e.pos);
        _rayDir.set(stepX / dist, stepY / dist, stepZ / dist);
        if (this.ctx.physics.raycastInto(_rayOrigin, _rayDir, dist, CG.World, _rayHit)) {
          // Offset slightly back along impact normal so wall hits stay on the impact side of walls.
          const hitX = _rayHit.point.x + _rayHit.normal.x * 0.35;
          const hitY = _rayHit.point.y + _rayHit.normal.y * 0.05;
          const hitZ = _rayHit.point.z + _rayHit.normal.z * 0.35;
          this.probeAndHeatCell(hitX, hitY, hitZ, 0.28, null, false, _rayHit.normal);
          this.coupling.heatStructures?.(_rayHit.point, 1.3, 0.28, 'ember');
          e.active = false;
          continue;
        }
      }
      e.pos.x += stepX;
      e.pos.y += stepY;
      e.pos.z += stepZ;
    }
  }

  private spawnEmber(from: THREE.Vector3, vx: number, vy: number, vz: number, fuelKind: FuelKind): void {
    for (let i = 0; i < this.embers.length; i++) {
      const e = this.embers[i]!;
      if (!e.active) {
        e.active = true;
        e.pos.set(from.x + rand(-0.4, 0.4), from.y + 0.35, from.z + rand(-0.4, 0.4));
        e.vel.set(vx, vy, vz);
        e.life = rand(1.1, 2.3);
        e.fuelKind = fuelKind;
        return;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Cell probing & pool management
  // ---------------------------------------------------------------------------

  private surfaceToFuel(surface: SurfaceKind): FuelKind {
    if (surface === 'dirt') return 'grass';
    if (surface === 'lava') return 'oil';
    return 'concrete';
  }

  private probeAndHeatCell(
    wx: number,
    refY: number,
    wz: number,
    energy: number,
    forcedFuel: FuelKind | null,
    overrideAsh: boolean,
    hintNormal?: THREE.Vector3,
    slopeOriginY?: number,
  ): FireCell | null {
    let gyPos = refY;
    let nx = hintNormal?.x ?? 0;
    let ny = hintNormal?.y ?? 1;
    let nz = hintNormal?.z ?? 0;
    let detectedFuel: FuelKind = forcedFuel ?? 'grass';

    if (this.ctx.physics?.raycastInto) {
      _rayOrigin.set(wx, refY + 1.4, wz);
      _rayDir.set(0, -1, 0);
      if (this.ctx.physics.raycastInto(_rayOrigin, _rayDir, 3.2, CG.World, _rayHit)) {
        gyPos = _rayHit.point.y;
        nx = _rayHit.normal.x;
        ny = _rayHit.normal.y;
        nz = _rayHit.normal.z;
        if (!forcedFuel) detectedFuel = this.carpeted?.(_rayHit.point) ? 'carpet' : this.surfaceToFuel(_rayHit.surface);
      } else if (this.nav) {
        const nh = this.nav.groundHeight(wx, refY + 1.0, wz);
        if (Number.isFinite(nh)) gyPos = nh;
        else if (!forcedFuel) return null; // Mid-air empty void; don't float fire in empty space
      }
    }

    // Apply convective slope preheating multiplier before cell creation & ignition check.
    let effectiveEnergy = energy;
    if (slopeOriginY !== undefined) {
      const dy = gyPos - slopeOriginY;
      if (dy > 0.05) {
        effectiveEnergy *= 1 + Math.min(dy * 2.5, 2.5);
      } else if (dy < -0.05) {
        effectiveEnergy *= Math.max(0.22, 1 + dy * 1.4);
      }
    }

    const gx = Math.round(wx / FIRE_CELL_XZ);
    const gy = Math.round(gyPos / FIRE_CELL_Y);
    const gz = Math.round(wz / FIRE_CELL_XZ);
    const key = fireCellKey(gx, gy, gz);

    let cell: FireCell | null | undefined = this.byKey.get(key);
    if (!cell) {
      if (!overrideAsh && this.ashHistory.has(key)) return null;
      // Non-accelerant concrete surfaces do not spontaneously ignite from low ambient heat.
      if (!forcedFuel && detectedFuel === 'concrete' && effectiveEnergy < 0.75) return null;
      // Barren sand/rock floors (dryness <= 0.45, e.g. Desert Raid / Badlands) do not spontaneously carry grass wildfires.
      if (!forcedFuel && detectedFuel === 'grass' && this.windSpec.dryness <= 0.45 && effectiveEnergy < 0.75) return null;
      const wetness = samplePuddleWetness(wx, wz, this.windSpec.wetness ?? 0.3);
      if (!forcedFuel && wetness > 0.72 && effectiveEnergy < 0.8) return null;

      _tmp2.set(nx, ny, nz);
      cell = this.allocCell(key, gx, gy, gz, wx, gyPos, wz, _tmp2, detectedFuel);
      if (!cell) return null;
      cell.wetness = wetness;
    }

    if (cell.suppress > 0 && !forcedFuel) return cell;

    cell.heat += effectiveEnergy;
    const spec = FUEL_SPECS[cell.fuelKind];
    if (cell.phase === 'preheat' && cell.heat >= spec.ignThresh / clamp(this.windSpec.dryness, 0.25, 2.0)) {
      this.transitionPhase(cell, 'igniting');
    } else if (cell.phase === 'ember' && effectiveEnergy >= 0.45) {
      cell.fuel = Math.min(cell.maxFuel, cell.fuel + spec.baseFuel * 0.4);
      this.transitionPhase(cell, 'raging');
    }
    return cell;
  }

  private allocCell(
    key: number,
    gx: number,
    gy: number,
    gz: number,
    x: number,
    y: number,
    z: number,
    normal: THREE.Vector3,
    fuelKind: FuelKind,
  ): FireCell | null {
    let slot: FireCell | null = null;
    if (this._activeCount < FIRE_MAX_CELLS) {
      for (let i = 0; i < this.pool.length; i++) {
        if (!this.pool[i]!.active) {
          slot = this.pool[i]!;
          break;
        }
      }
    } else {
      // Evict the oldest ember or preheat cell first; otherwise oldest distant cell.
      let victim: FireCell | null = null;
      let victimScore = Infinity;
      const cam = this.ctx.render?.camera?.position;
      for (let i = 0; i < this.activeList.length; i++) {
        const c = this.activeList[i]!;
        const phaseBias = c.phase === 'ember' ? -1000 : c.phase === 'preheat' ? -500 : 0;
        const distBias = cam ? -c.pos.distanceToSquared(cam) * 0.05 : 0;
        const score = phaseBias + distBias + c.serial * 0.01;
        if (score < victimScore) {
          victimScore = score;
          victim = c;
        }
      }
      if (victim) {
        this.recycleCell(victim);
        slot = victim;
      }
    }
    if (!slot) return null;

    const spec = FUEL_SPECS[fuelKind];
    slot.active = true;
    slot.key = key;
    slot.gx = gx;
    slot.gy = gy;
    slot.gz = gz;
    slot.pos.set(x, y, z);
    slot.normal.copy(normal).normalize();
    slot.phase = 'preheat';
    slot.fuelKind = fuelKind;
    slot.heat = 0;
    slot.maxFuel = spec.baseFuel * rand(0.85, 1.15);
    slot.fuel = slot.maxFuel;
    slot.intensity = 0;
    slot.age = 0;
    slot.phaseAge = 0;
    slot.suppress = 0;
    slot.wetness = samplePuddleWetness(x, z, this.windSpec.wetness ?? 0.3);
    slot.doused = 0;
    slot.scorched = false;
    slot.ashStamped = false;
    slot.navMarked = false;
    slot.serial = this.nextSerial++;

    this.byKey.set(key, slot);
    slot.activeIndex = this.activeList.length;
    this.activeList.push(slot);
    this._activeCount = this.activeList.length;
    return slot;
  }

  private transitionPhase(cell: FireCell, next: FirePhase): void {
    if (cell.phase === next) return;
    cell.phase = next;
    cell.phaseAge = 0;

    if (next === 'igniting') {
      cell.intensity = Math.max(cell.intensity, 0.35);
      if (this.crackleCooldown <= 0 && this.ctx.audio?.has?.('fire_crackle')) {
        this.ctx.audio.play('fire_crackle', { position: cell.pos, volume: 0.7 });
        this.crackleCooldown = CRACKLE_MIN_INTERVAL;
      }
    } else if (next === 'raging') {
      cell.intensity = Math.max(cell.intensity, 0.85);
      if (!cell.navMarked && this.nav) {
        this.nav.setHazard(cell.pos.x, cell.pos.z, cell.pos.y, 1.6, 1);
        cell.navMarked = true;
      }
    } else if (next === 'ember') {
      cell.intensity = Math.min(cell.intensity, 0.45);
      if (cell.navMarked && this.nav) {
        this.nav.setHazard(cell.pos.x, cell.pos.z, cell.pos.y, 1.6, -1);
        cell.navMarked = false;
      }
    }

    if (!this.remoteControlled) {
      this.coupling.onSyncCell?.(
        cell.gx, cell.gy, cell.gz,
        cell.phase, cell.fuelKind, cell.intensity,
        cell.pos.x, cell.pos.y, cell.pos.z,
      );
    }
  }

  private recycleCell(cell: FireCell, silent = false): void {
    if (!cell.active) return;
    if (cell.navMarked && this.nav) {
      this.nav.setHazard(cell.pos.x, cell.pos.z, cell.pos.y, 1.6, -1);
      cell.navMarked = false;
    }
    if (!silent && !this.remoteControlled && (cell.phase === 'igniting' || cell.phase === 'raging' || cell.phase === 'ember')) {
      this.coupling.onSyncCell?.(
        cell.gx, cell.gy, cell.gz,
        'ash', cell.fuelKind, 0,
        cell.pos.x, cell.pos.y, cell.pos.z,
      );
    }
    cell.active = false;
    cell.phase = 'unlit';
    cell.intensity = 0;
    this.byKey.delete(cell.key);
    const idx = cell.activeIndex;
    cell.activeIndex = -1;
    const last = this.activeList.pop()!;
    if (idx < this.activeList.length) {
      this.activeList[idx] = last;
      last.activeIndex = idx;
    }
    this._activeCount = this.activeList.length;
  }

  private recordAsh(key: number): void {
    if (this.ashHistory.size >= MAX_ASH_HISTORY) {
      const firstKey = this.ashHistory.keys().next().value;
      if (firstKey !== undefined) this.ashHistory.delete(firstKey);
    }
    this.ashHistory.set(key, this.clock);
  }

  private stampFloor(cell: FireCell, ash: boolean): void {
    const decals = this.ctx.render?.decals;
    if (!decals) return;
    if (ash) {
      if (cell.ashStamped) return;
      cell.ashStamped = true;
    } else {
      if (cell.scorched) return;
      cell.scorched = true;
    }
    const radius = clings(cell.fuelKind) || cell.fuelKind === 'oil' ? 1.55 : 1.25;
    if (decals.stampScorchFloor && cell.normal.y > 0.7) {
      decals.stampScorchFloor(cell.pos.x, cell.pos.y, cell.pos.z, radius, ash ? 0.6 : 0.85, ash);
    } else if (!ash) {
      decals.add('soot', cell.pos, cell.normal, radius * 1.4, rand(0, Math.PI * 2));
    }
  }

  // ---------------------------------------------------------------------------
  // Rendering: active-front particles + greedy light clustering + audio
  // ---------------------------------------------------------------------------

  private updateRender(dt: number): void {
    if (this.activeList.length === 0) return;
    const fx = this.ctx.fx;
    const cam = this.ctx.render?.camera?.position;
    const wind = this.windAt(_wind);

    // Replenish per-second global world-fire particle token bucket.
    this.particleTokens = Math.min(this.particleTokens + PARTICLE_BUDGET_PER_SEC * dt, 48);

    const n = this.activeList.length;
    const startIdx = Math.floor(this.clock * 60) % n;

    for (let step = 0; step < n && this.particleTokens >= 1; step++) {
      const c = this.activeList[(startIdx + step) % n]!;
      if (!c.active || c.phase === 'preheat' || c.phase === 'ash') continue;
      if (cam && c.pos.distanceToSquared(cam) > FIRE_VIS_DIST_SQ) continue;

      const rate = c.phase === 'raging' ? 8.5 : c.phase === 'igniting' ? 6.0 : 2.6;
      if (Math.random() > rate * dt) continue;

      const ox = rand(-0.45, 0.45) + wind.x * 0.04;
      const oz = rand(-0.45, 0.45) + wind.z * 0.04;
      _tmp.set(c.pos.x + ox, c.pos.y + 0.14, c.pos.z + oz);

      if (c.phase === 'raging' || c.phase === 'igniting') {
        const size = (clings(c.fuelKind) || c.fuelKind === 'oil' ? 1.15 : 0.9) * clamp(c.intensity, 0.4, 1.15);
        fx.flameLick?.(_tmp, size, c.intensity);
        this.particleTokens -= 1;

        if (this.particleTokens >= 1 && Math.random() < 0.35) {
          fx.fireGlow?.(c.pos, size * 1.65, c.intensity * 0.65);
          this.particleTokens -= 0.5;
        }
        if (this.particleTokens >= 1 && Math.random() < 0.24) {
          fx.fireSpit?.(_tmp, c.pos.y);
          this.particleTokens -= 0.5;
        }
        if (this.particleTokens >= 1 && Math.random() < 0.18) {
          _tmp.y += 0.65;
          fx.smokeWisp?.(_tmp, size * 1.1, 0.32);
          this.particleTokens -= 0.5;
        }
      } else if (c.phase === 'ember') {
        if (Math.random() < 0.55) {
          fx.fireSpit?.(_tmp, c.pos.y);
        } else {
          fx.smokeWisp?.(_tmp, 0.9, 0.25);
        }
        this.particleTokens -= 0.75;
      }
    }

    // Floating wind-borne ember streaks.
    for (let i = 0; i < this.embers.length; i++) {
      const e = this.embers[i]!;
      if (!e.active || this.particleTokens < 0.5) continue;
      if (Math.random() < 12 * dt) {
        fx.embers?.(e.pos, 1, 0.2);
        this.particleTokens -= 0.5;
      }
    }

    // Greedy clustered dynamic lights (max 4 live clusters).
    this.lightTimer -= dt;
    if (this.lightTimer <= 0) {
      this.lightTimer = LIGHT_REFRESH_INTERVAL;
      this.emitClusterLights();
    }
  }

  private emitClusterLights(): void {
    const lights = this.ctx.render?.lights;
    if (!lights?.flash) return;

    let used = 0;
    for (let i = 0; i < MAX_FIRE_LIGHTS; i++) {
      const cl = this.clusters[i]!;
      cl.x = 0; cl.y = 0; cl.z = 0; cl.weight = 0; cl.maxIntensity = 0; cl.count = 0; cl.napalm = 0;
    }

    const cam = this.ctx.render?.camera?.position;
    for (let i = 0; i < this.activeList.length; i++) {
      const c = this.activeList[i]!;
      if (!c.active || (c.phase !== 'raging' && c.phase !== 'igniting')) continue;
      if (cam && c.pos.distanceToSquared(cam) > 55 * 55) continue;

      let assigned = false;
      for (let j = 0; j < used; j++) {
        const cl = this.clusters[j]!;
        const cx = cl.x / cl.weight;
        const cz = cl.z / cl.weight;
        const dx = c.pos.x - cx;
        const dz = c.pos.z - cz;
        if (dx * dx + dz * dz <= 36) { // 6 m cluster radius
          const w = c.intensity;
          cl.x += c.pos.x * w;
          cl.y += c.pos.y * w;
          cl.z += c.pos.z * w;
          cl.weight += w;
          if (clings(c.fuelKind)) cl.napalm += w;
          cl.count++;
          if (c.intensity > cl.maxIntensity) cl.maxIntensity = c.intensity;
          assigned = true;
          break;
        }
      }
      if (!assigned && used < MAX_FIRE_LIGHTS) {
        const cl = this.clusters[used++]!;
        const w = Math.max(0.1, c.intensity);
        cl.x = c.pos.x * w;
        cl.y = c.pos.y * w;
        cl.z = c.pos.z * w;
        cl.weight = w;
        cl.napalm = clings(c.fuelKind) ? w : 0;
        cl.count = 1;
        cl.maxIntensity = c.intensity;
      }
    }

    const flicker = 0.88 + 0.16 * Math.sin(this.clock * 19.3) * Math.cos(this.clock * 11.7);
    for (let j = 0; j < used; j++) {
      const cl = this.clusters[j]!;
      _tmp.set(cl.x / cl.weight, cl.y / cl.weight + 0.85, cl.z / cl.weight);
      const radius = clamp(6.5 + Math.sqrt(cl.count) * 2.6, 6.5, 16);
      const intensity = clamp((3.8 + Math.sqrt(cl.count) * 1.4) * cl.maxIntensity * flicker, 2, 11);
      lights.flash(_tmp, 0xff6e22, intensity, radius, LIGHT_REFRESH_INTERVAL * 1.65);
    }
  }

  /**
   * The owner's recorded loops (gore overhaul 2, stage 3e): each cluster of burning ground is heard as napalm when it is
   * mostly napalm and as ordinary fire otherwise, and audio keeps the nearest few (audio/fireBeds.ts). They replace the
   * synth roar; `?burnaudio=0` brings it back.
   */
  private reportBeds(): void {
    const audio = this.ctx.audio;
    if (!audio?.fireBed) return;
    const anchors = this.bedAnchors;
    for (const a of anchors) a.taken = false;
    for (let i = 0; i < MAX_FIRE_LIGHTS; i++) {
      const cl = this.clusters[i]!;
      if (cl.count === 0 || cl.weight <= 0.1) continue;
      _tmp.set(cl.x / cl.weight, cl.y / cl.weight + 0.6, cl.z / cl.weight);
      // The anchor this cluster was last time (nearest within 8 m), or a free one.
      let pick: BedAnchor | null = null;
      let best = 64;
      for (const a of anchors) {
        if (a.taken || !a.live) continue;
        const d = a.pos.distanceToSquared(_tmp);
        if (d < best) {
          best = d;
          pick = a;
        }
      }
      if (!pick) for (const a of anchors) if (!a.taken && !a.live) { pick = a; break; }
      if (!pick) for (const a of anchors) if (!a.taken) { pick = a; break; }
      if (!pick) continue;
      pick.taken = true;
      pick.live = true;
      pick.pos.copy(_tmp);
      const level = clamp((0.35 + Math.sqrt(cl.count) * 0.16) * (0.5 + 0.5 * cl.maxIntensity), 0.2, 1);
      audio.fireBed(cl.napalm > cl.weight * 0.5 ? 'napalm' : 'fire', pick, pick.pos, level);
    }
    for (const a of anchors) if (!a.taken) a.live = false;
  }

  private updateAudio(dt: number): void {
    if (DevFlags.burnAudio) {
      this.reportBeds();
      for (let slot = 0; slot < 2; slot++) {
        this.roarLoops[slot]?.stop(0.35);
        this.roarLoops[slot] = null;
      }
      return;
    }
    const audio = this.ctx.audio;
    if (!audio?.startLoop || !audio.has?.('fire_roar_loop')) return;

    // Track up to 2 loudest fire clusters for spatial roar loops.
    const cam = this.ctx.render?.camera?.position;
    let best0 = -1, best1 = -1;
    let score0 = 0, score1 = 0;

    for (let i = 0; i < MAX_FIRE_LIGHTS; i++) {
      const cl = this.clusters[i]!;
      if (cl.count === 0 || cl.weight <= 0.1) continue;
      const px = cl.x / cl.weight;
      const py = cl.y / cl.weight;
      const pz = cl.z / cl.weight;
      const dist = cam ? Math.hypot(px - cam.x, py - cam.y, pz - cam.z) : 10;
      const score = cl.weight / Math.max(4, dist);
      if (score > score0) {
        score1 = score0; best1 = best0;
        score0 = score; best0 = i;
      } else if (score > score1) {
        score1 = score; best1 = i;
      }
    }

    const picks = [best0, best1];
    for (let slot = 0; slot < 2; slot++) {
      const idx = picks[slot]!;
      const handle = this.roarLoops[slot];
      if (idx === -1) {
        if (handle) {
          handle.stop(0.35);
          this.roarLoops[slot] = null;
        }
        continue;
      }
      const cl = this.clusters[idx]!;
      const targetPos = this.roarPos[slot]!;
      targetPos.set(cl.x / cl.weight, cl.y / cl.weight + 0.6, cl.z / cl.weight);
      const vol = clamp(0.22 + Math.sqrt(cl.count) * 0.16, 0.2, 0.95);
      const pitch = clamp(1.12 - Math.min(cl.count, 16) * 0.018, 0.78, 1.15);

      if (!handle || !handle.alive) {
        this.roarLoops[slot] = audio.startLoop('fire_roar_loop', { position: targetPos, volume: vol, pitch, fadeIn: 0.35 });
      } else {
        handle.setPosition(targetPos);
        handle.setVolume(vol, Math.max(dt, 0.15));
        handle.setPitch(pitch, Math.max(dt, 0.2));
      }
    }
  }
}
