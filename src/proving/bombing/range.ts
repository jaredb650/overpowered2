/**
 * The Sandbox's bombing range at run time (docs/notes/proving-ground.md, "Bombing Range"): the Mock Town (built from the game's
 * destructible buildings through `DestructionManager.addCluster`, taken away with `removeCluster`), its garrison (the lab's
 * spawner, AI off or on), parked target vehicles and the convoy (the enemy vehicle system, tagged `bombing:` so their wrecks can
 * be towed), the four air-defence pads (the Crossfire missions' `BaseDefenseSystem`, used as it is) and the damage tally.
 *
 * Everything here is made on request from the Bombing Range terminal and goes again on Remove, Rebuild, Reset or a new run. Hard
 * caps: 32 garrison soldiers, 20 vehicles, 4 pads. Updated once a frame from the terminals' own frame (page.ts), on `ctx.time`.
 */
import * as THREE from 'three';
import { CG, type Ctx } from '../../core/contracts';
import type { KillEvent } from '../../core/gameplay';
import type { Enemy } from '../../enemies/Enemy';
import type { EnemyManager } from '../../enemies/EnemyManager';
import type { VehicleSystem } from '../../enemies/vehicles';
import type { GroundVehicle } from '../../enemies/vehicles/ground';
import {
  BaseDefenseSystem,
  type BaseDefenseKind,
  type BaseDefenseSite,
  type BaseDefenseUpdateContext,
} from '../../campaign/crossfire/baseDefense';
import type { AiMode } from '../../lab/settings';
import type { LabSpawner } from '../../lab/spawn';
import type { DestructionManager, StructuralCluster } from '../../world/destruction';
import { BOMBING_RANGE_SPEC } from '../../world/map/proving/plan';
import { CONVOY_SPEED, planConvoy, Road, ROUTE_STEP } from './convoy';
import { Tally } from './tally';
import { clusterFor, planTown, ringVehicles, type GarrisonSpot, type TargetSpot, type TargetVehicleKind, type TownPlan } from './town';

/** Vehicles the range keeps at once, at most: the 11 parked targets and a full convoy of 8, with a spare. */
export const BOMBING_VEHICLE_CAP = 20;
/** Seconds between looks at the town's buildings (collapsed?) and the roofs under the garrison (still there?). */
const TOWN_LOOK_EVERY = 0.1;

export type PadId = (typeof BOMBING_RANGE_SPEC.airDefensePads)[number]['id'];
export type DefenceMode = 'off' | 'live' | 'hold';

/** Each pad's emplacement. The radar's reach is its buff's: the whole range, so it speeds the SAM on the far side. */
export const PAD_DEFENCES: Readonly<Record<PadId, { kind: BaseDefenseKind; range: number; name: string }>> = {
  sam: { kind: 'sam_battery', range: 650, name: 'SAM battery' },
  flak: { kind: 'flak_tower', range: 620, name: 'Flak tower' },
  mortar: { kind: 'mortar_pit', range: 240, name: 'Mortar pit' },
  radar: { kind: 'radar_dome', range: 1000, name: 'Radar dome' },
};

/** Held fire: nobody is in the air as far as the batteries know, and nobody is on the ground to shell. */
const HOLD: BaseDefenseUpdateContext = { playerAirborne: false, friendlyGroundTargets: [] };

interface Soldier {
  readonly e: Enemy;
  readonly spot: GarrisonSpot;
  /** The building it stands on, or null. */
  readonly tag: string | null;
  /** Its roof went and it was let fall. */
  dropped: boolean;
}

interface Machine {
  readonly v: GroundVehicle;
  readonly tag: string;
  readonly group: 'targets' | 'convoy';
  counted: boolean;
}

const _p = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);

export class BombingRange {
  readonly tally = new Tally();
  readonly plan: TownPlan = planTown(BOMBING_RANGE_SPEC.mockTownLot);
  readonly road = new Road(BOMBING_RANGE_SPEC.convoyCurve);
  /** Times the town has been built this page, for the proofs. */
  builds = 0;
  /** The garrison's AI while it stands, or null with none. */
  garrisonAi: AiMode | null = null;
  defenceMode: DefenceMode = 'off';
  /** The moving convoy's state for the page and the proofs. */
  convoyMoving = false;

  private readonly townTags: string[] = [];
  private readonly collapsedTags = new Set<string>();
  private readonly soldiers: Soldier[] = [];
  private readonly machines: Machine[] = [];
  private vehicleSeq = 0;
  private defence: BaseDefenseSystem | null = null;
  /** Each site's materials as built: a destroyed site swaps its own for charred copies, so these are freed by hand. */
  private readonly siteMaterials = new Map<BaseDefenseSite, THREE.Material[]>();
  private lookIn = 0;
  private spawner: LabSpawner | null = null;
  private spawnerLoading: Promise<LabSpawner> | null = null;
  private readonly offs: (() => void)[] = [];

  constructor(private readonly ctx: Ctx) {
    this.offs.push(
      ctx.events.on('enemy:killed', ev => this.onKill(ev)),
      // A new run starts with an empty range: the world's own reset has already put the town's buildings back up.
      ctx.events.on('run:start', () => this.reset()),
    );
  }

  private get destruction(): DestructionManager | null {
    return (this.ctx.world.objects as unknown as { destruction?: DestructionManager } | undefined)?.destruction ?? null;
  }

  private get enemies(): EnemyManager {
    return this.ctx.enemies as unknown as EnemyManager;
  }

  private get vehicleSystem(): VehicleSystem | null {
    return (this.enemies.vehicles as VehicleSystem | undefined) ?? null;
  }

  private labSpawner(): Promise<LabSpawner> {
    if (this.spawner) return Promise.resolve(this.spawner);
    this.spawnerLoading ??= import('../../lab/spawn').then(m => (this.spawner = new m.LabSpawner(this.ctx)));
    return this.spawnerLoading;
  }

  // --- The town ------------------------------------------------------------------------------------------------------------

  get townBuilt(): boolean {
    return this.townTags.length > 0;
  }

  get townPieces(): number {
    return this.townTags.length;
  }

  /** Buildings of the town still standing (not collapsed). */
  get standing(): number {
    const dest = this.destruction;
    if (!dest) return 0;
    let n = 0;
    for (const tag of this.townTags) {
      const c = dest.getCluster(tag);
      if (c && !c.collapsed) n++;
    }
    return n;
  }

  /** Builds the whole town (taking any old one away first). Returns the buildings put up. */
  buildTown(): number {
    const dest = this.destruction;
    if (!dest) return 0;
    this.takeTownDown();
    for (const p of this.plan.pieces) {
      const tag = `bombing.town.${p.index}`;
      dest.addCluster(clusterFor(p, tag));
      this.townTags.push(tag);
    }
    dest.flushBatches();
    this.builds++;
    return this.townTags.length;
  }

  /** Back to whole: the town down and up again, the garrison back if it stood. Bodies and debris are swept. */
  async rebuildTown(): Promise<number> {
    const ai = this.garrisonAi;
    await this.removeTown();
    const n = this.buildTown();
    if (ai) await this.setGarrison(ai);
    return n;
  }

  /** The town, its garrison and every body and piece of debris on the site go. */
  async removeTown(): Promise<void> {
    this.withdrawGarrison();
    this.takeTownDown();
    (await this.labSpawner()).clearBodies();
  }

  private takeTownDown(): void {
    const dest = this.destruction;
    if (dest) {
      for (const tag of this.townTags) {
        const c: StructuralCluster | undefined = dest.getCluster(tag);
        if (c) dest.removeCluster(c);
      }
    }
    this.townTags.length = 0;
    this.collapsedTags.clear();
  }

  // --- The garrison ------------------------------------------------------------------------------------------------------

  get garrisonCount(): number {
    return this.soldiers.length;
  }

  /**
   * Stands the garrison on the town's roofs, decks, floors, doorways and streets (`ai` 'off': they stand and take it; 'on': they
   * fight), or takes it away (null). Needs the town. Returns how many stand.
   */
  async setGarrison(ai: AiMode | null): Promise<number> {
    this.withdrawGarrison();
    if (!ai || !this.townBuilt) return 0;
    const spawner = await this.labSpawner();
    // The town may have gone while the spawner loaded.
    if (!this.townBuilt) return 0;
    for (const spot of this.plan.garrison) {
      // On a roof, deck or floor: its top. On the ground: the nav floor (a ray from above would find the roof).
      const floor = this.ctx.world.nav?.groundHeight?.(spot.x, 1.5, spot.z);
      _p.set(spot.x, spot.y > 0.5 ? spot.y + 0.02 : typeof floor === 'number' && Number.isFinite(floor) ? floor : 0, spot.z);
      const e = spawner.place(spot.enemy, _p.clone(), ai);
      if (!e) continue;
      e.yaw = spot.yaw;
      this.soldiers.push({ e, spot, tag: spot.piece >= 0 ? `bombing.town.${spot.piece}` : null, dropped: false });
    }
    this.garrisonAi = this.soldiers.length > 0 ? ai : null;
    return this.soldiers.length;
  }

  private withdrawGarrison(): void {
    for (const s of this.soldiers) if (s.e.alive) this.enemies.withdraw(s.e);
    this.soldiers.length = 0;
    this.garrisonAi = null;
  }

  private onKill(ev: KillEvent): void {
    for (let i = 0; i < this.soldiers.length; i++) {
      if (this.soldiers[i]!.e !== ev.enemy) continue;
      this.soldiers.splice(i, 1);
      // Cleared from the Settings terminal: not a kill.
      if (ev.damage.source !== 'lab') this.tally.add('soldiers');
      if (this.soldiers.length === 0) this.garrisonAi = null;
      return;
    }
  }

  // --- Target vehicles and the convoy ------------------------------------------------------------------------------------

  get targetCount(): number {
    return this.countGroup('targets');
  }

  get convoyCount(): number {
    return this.countGroup('convoy');
  }

  private countGroup(group: Machine['group']): number {
    let n = 0;
    for (const m of this.machines) if (m.group === group && m.v.alive) n++;
    return n;
  }

  /** Parks the targets: three on each bullseye and five in the town's streets. Returns how many were placed. */
  placeTargets(): number {
    this.clearGroup('targets');
    const spots: TargetSpot[] = [...ringVehicles(BOMBING_RANGE_SPEC.targetRings), ...this.plan.vehicles];
    let n = 0;
    for (const s of spots) if (this.parkVehicle(s.kind, s.x, s.z, s.yaw, 'targets')) n++;
    return n;
  }

  /**
   * A convoy of `count` (3 to 8) on the convoy road. Parked: a column nose to tail in the road's middle. Moving: from the west end
   * east to the far end at the tank's pace, where it stops in column. Returns how many were placed.
   */
  spawnConvoy(count: number, moving: boolean): number {
    this.clearGroup('convoy');
    const sys = this.vehicleSystem;
    if (!sys) return 0;
    let n = 0;
    for (const slot of planConvoy(this.road, count, moving)) {
      const at = this.road.at(slot.start);
      if (!moving) {
        if (this.parkVehicle(slot.kind, at.x, at.z, at.yaw, 'convoy')) n++;
        continue;
      }
      if (this.machines.length >= BOMBING_VEHICLE_CAP) break;
      const route = this.road.route(slot.start, slot.stop, ROUTE_STEP).slice(1).map(p => ({ x: p.x, z: p.z, hold: 0 }));
      const tag = this.nextTag();
      const v = sys.spawnGround(slot.kind, {
        x: at.x, y: this.groundAt(at.x, at.z, 0), z: at.z, route, tag, crew: [], crewTag: null, holds: false, holdYaw: NaN, parked: false,
      });
      // One pace for the column, the tank's: the faster ones would close up and queue behind it.
      v.drive.limit = Math.min(1, CONVOY_SPEED / v.def.drive.top);
      this.machines.push({ v, tag, group: 'convoy', counted: false });
      n++;
    }
    this.convoyMoving = moving && n > 0;
    return n;
  }

  private parkVehicle(kind: TargetVehicleKind, x: number, z: number, yaw: number, group: Machine['group']): boolean {
    const sys = this.vehicleSystem;
    if (!sys || this.machines.length >= BOMBING_VEHICLE_CAP) return false;
    const tag = this.nextTag();
    // A parked vehicle faces its route's first point.
    const route = [{ x: x + Math.sin(yaw) * 6, z: z + Math.cos(yaw) * 6, hold: 0 }];
    const v = sys.spawnGround(kind, {
      x, y: this.groundAt(x, z, 0), z, route, tag, crew: [], crewTag: null, holds: false, holdYaw: NaN, parked: true,
    });
    this.machines.push({ v, tag, group, counted: false });
    return true;
  }

  private nextTag(): string {
    return `bombing:${++this.vehicleSeq}`;
  }

  /** Takes a group's vehicles away (live ones removed, wrecks towed). Not counted. */
  clearGroup(group: Machine['group']): void {
    const sys = this.vehicleSystem;
    for (let i = this.machines.length - 1; i >= 0; i--) {
      const m = this.machines[i]!;
      if (m.group !== group) continue;
      if (!m.v.retired) m.v.remove();
      if (sys) towWreck(sys, m.tag);
      this.machines.splice(i, 1);
    }
    if (group === 'convoy') this.convoyMoving = false;
  }

  /** Every vehicle in a convoy where it is now, for the proofs. */
  convoyPositions(): { x: number; z: number; s: number; alive: boolean }[] {
    const out: { x: number; z: number; s: number; alive: boolean }[] = [];
    for (const m of this.machines) {
      if (m.group !== 'convoy') continue;
      out.push({ x: m.v.position.x, z: m.v.position.z, s: this.alongRoad(m.v.position.x, m.v.position.z), alive: m.v.alive });
    }
    return out;
  }

  /** Metres along the road of the nearest road point to (x, z). */
  alongRoad(x: number, z: number): number {
    let best = 0;
    let bestD = Infinity;
    for (let s = 0; s <= this.road.length; s += 2) {
      const p = this.road.at(s);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }

  // --- Air defences --------------------------------------------------------------------------------------------------------

  /** The pads with something on them, and whether it is still up. */
  defenceState(): { id: PadId; up: boolean; hp: number; maxHp: number }[] {
    const out: { id: PadId; up: boolean; hp: number; maxHp: number }[] = [];
    for (const s of this.defence?.sites ?? []) out.push({ id: s.id as PadId, up: s.alive, hp: Math.max(0, Math.round(s.health)), maxHp: s.maxHealth });
    return out;
  }

  get defenceSites(): readonly BaseDefenseSite[] {
    return this.defence?.sites ?? [];
  }

  /** All four pads up (built if missing) and `mode`: live (they engage aircraft, the mortar shells the ground) or hold (targets only). */
  setDefences(mode: 'live' | 'hold'): void {
    const wasLive = this.defenceMode === 'live';
    if (!this.defence) this.buildDefences();
    else for (const pad of BOMBING_RANGE_SPEC.airDefensePads) if (!this.defence.getSite(pad.id)) this.addSite(pad.id);
    this.defenceMode = mode;
    if (mode === 'live' && !wasLive) this.ctx.audio?.play?.('proving_air_raid');
  }

  /** One pad back to whole (the rest as they are). */
  rebuildPad(id: PadId): void {
    if (!this.defence) {
      this.setDefences('hold');
      return;
    }
    const old = this.defence.getSite(id);
    if (old) this.disposeSite(old);
    this.addSite(id);
  }

  /** All four back to whole, held. */
  resetDefences(): void {
    this.removeDefences();
    this.setDefences('hold');
  }

  /** The emplacements go; the pads are empty again. */
  removeDefences(): void {
    const d = this.defence;
    if (!d) return;
    for (const s of [...d.sites]) this.disposeSite(s);
    d.dispose();
    this.defence = null;
    this.defenceMode = 'off';
  }

  private buildDefences(): void {
    this.defence = new BaseDefenseSystem(this.ctx, {
      onDestroyed: () => this.tally.add('defences'),
    });
    for (const pad of BOMBING_RANGE_SPEC.airDefensePads) this.addSite(pad.id);
  }

  private addSite(id: PadId): void {
    const d = this.defence;
    const pad = BOMBING_RANGE_SPEC.airDefensePads.find(p => p.id === id);
    if (!d || !pad) return;
    const def = PAD_DEFENCES[id];
    const y = this.groundAt(pad.at[0], pad.at[2], pad.at[1]);
    // Faced at the town, across the range.
    const yaw = Math.atan2(this.plan.center.x - pad.at[0], this.plan.center.z - pad.at[2]);
    const site = d.addSite({ id, kind: def.kind, position: [pad.at[0], y, pad.at[2]], yaw, range: def.range });
    const mats = new Set<THREE.Material>();
    for (const m of site.rig.meshes) if (!Array.isArray(m.material)) mats.add(m.material);
    this.siteMaterials.set(site, [...mats]);
  }

  private disposeSite(site: BaseDefenseSite): void {
    const d = this.defence;
    site.dispose();
    for (const m of this.siteMaterials.get(site) ?? []) m.dispose();
    this.siteMaterials.delete(site);
    if (d) {
      const i = d.sites.indexOf(site);
      if (i >= 0) d.sites.splice(i, 1);
    }
  }

  // --- Frame ----------------------------------------------------------------------------------------------------------------

  /** Once a frame. Allocates nothing. */
  update(): void {
    const dt = this.ctx.time.dt;
    const d = this.defence;
    if (d) {
      if (this.defenceMode === 'hold') {
        // Held: no gun counts down to a shot and no SAM builds a lock. What is already in the air flies on.
        for (const s of d.sites) {
          if (s.fireCooldown < 1) s.fireCooldown = 1;
          s.lockProgress = 0;
        }
        d.update(dt, HOLD);
      } else d.update(dt);
    }
    for (const m of this.machines) {
      if (m.counted || m.v.alive) continue;
      m.counted = true;
      // Destroyed, not removed: towing (Settings) leaves its health, and clearing from Settings is not a kill.
      if (m.v.health <= 0 && m.v.source !== 'lab') this.tally.add('vehicles');
    }
    this.lookIn -= dt;
    if (this.lookIn > 0) return;
    this.lookIn = TOWN_LOOK_EVERY;
    this.lookAtTown();
  }

  private lookAtTown(): void {
    const dest = this.destruction;
    if (!dest || this.townTags.length === 0) return;
    for (const tag of this.townTags) {
      if (this.collapsedTags.has(tag)) continue;
      const c = dest.getCluster(tag);
      if (c?.collapsed) {
        this.collapsedTags.add(tag);
        this.tally.add('buildings');
      }
    }
    // A soldier whose roof, deck or floor has gone falls.
    for (let i = this.soldiers.length - 1; i >= 0; i--) {
      const s = this.soldiers[i]!;
      if (!s.e.alive) {
        this.soldiers.splice(i, 1);
        continue;
      }
      if (s.dropped || !s.tag || !s.spot.node) continue;
      const c = dest.getCluster(s.tag);
      const under = c?.getNodes(s.spot.node);
      let whole = !!under && under.length > 0;
      if (under) for (let k = 0; k < under.length; k++) if (under[k]!.state !== 'intact') whole = false;
      if (whole) continue;
      s.dropped = true;
      s.e.airborne = true;
      s.e.verticalSpeed = 0;
    }
    if (this.soldiers.length === 0) this.garrisonAi = null;
  }

  // --- Everything -----------------------------------------------------------------------------------------------------------

  /** The whole range back to empty, the tally to zero (a new run, or the page's Clear everything). */
  reset(): void {
    this.withdrawGarrison();
    this.takeTownDown();
    this.clearGroup('targets');
    this.clearGroup('convoy');
    this.removeDefences();
    this.tally.reset();
  }

  dispose(): void {
    this.reset();
    for (const off of this.offs) off();
    this.offs.length = 0;
  }

  /** Ground under (x, z): the physics floor, else the nav floor, else `fallback`. */
  private groundAt(x: number, z: number, fallback: number): number {
    _p.set(x, 40, z);
    const hit = this.ctx.physics.raycast?.(_p, _down, 80, CG.World);
    if (hit && Number.isFinite(hit.point.y)) return hit.point.y;
    const gy = this.ctx.world.nav?.groundHeight?.(x, 3, z);
    return typeof gy === 'number' && Number.isFinite(gy) ? gy : fallback;
  }
}

/** The wreck a tagged vehicle left, if any, towed away. */
function towWreck(sys: VehicleSystem, tag: string): void {
  for (let i = sys.wrecks.length - 1; i >= 0; i--) {
    const w = sys.wrecks[i]!;
    if (w.tag !== tag) continue;
    w.dispose();
    sys.wrecks.splice(i, 1);
  }
}
