/**
 * What The Sandbox's terminals do (docs/notes/proving-ground.md, "Terminals"): the actions the pages call. It reuses the game's
 * own paths: progression's `grantCallIn`, the drive manager's `spawnCapped`, the lab's spawner for the opposition, the same
 * flags the cheat panel writes for god mode and bottomless magazines. Only built on `proving_ground`, so nothing here runs
 * anywhere else, and none of it needs `?dev=1` or the cheat password.
 */
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import type { CallInId, EnemyId } from '../core/gameplay';
import type { EnemyManager } from '../enemies/EnemyManager';
import type { GroundVehicleKind } from '../enemies/vehicles';
import { MAX_LIVE } from '../enemies/vehicles/data';
import type { AiMode } from '../lab/settings';
import type { LabSpawner } from '../lab/spawn';
import { MOVE } from '../player/tuning';
import { CALLIN_ORDER } from '../progression/data';
import { DRIVE_VEHICLES } from '../vehicles/drive/data';
import type { DriveableManager } from '../vehicles/drive/manager';
import type { DriveVehicleId } from '../vehicles/drive/types';
import { TUNING } from '../weapons/data';
import { PROVING_ENEMY_VEHICLE_SPAWNS } from '../world/map/proving/plan';
import { ParkourTimer } from './parkour/timer';
import { BAY_CLEARANCE, BAY_SPOTS, bayFor, ENEMY_SPOT_CLEARANCE, pickFreeSpot, pickSpot, TERMINAL_VEHICLE_CAP } from './spots';
import type { ProvingTeleportId } from '../world/map/proving/plan';

/** Grenades held at least this many while infinite ammo is on (the lab's floor). */
const GRENADE_FLOOR = 3;
/** Opposition soldiers stand this far at most from one of the driving course's enemy-vehicle spots. */
const SOLDIER_SCATTER = 9;

/** What progression has beyond its interface: the drive manager and the run's held call-ins. */
interface ProgressionReach {
  readonly driveables: DriveableManager;
  readonly callIns: ReadonlySet<CallInId>;
  /** Berserk or Second Heart wants the player invulnerable (progression/index.ts). */
  readonly effectInvulnerable?: boolean;
  grantCallIn(id: CallInId): void;
}

/** Enemy vehicles alive at once from the Opposition page, at most: the enemy director's own limit. */
export const OPPOSITION_VEHICLE_CAP = MAX_LIVE;

const _p = new THREE.Vector3();
const _stop = new THREE.Vector3();

export class SandboxActions {
  readonly parkour = new ParkourTimer();
  /** Player switches (Settings terminal). Held every frame by `hold`, so a restart or a perk ending cannot undo them. */
  god = false;
  infiniteAmmo = false;
  private spawner: LabSpawner | null = null;
  private spawnerLoading: Promise<LabSpawner> | null = null;

  /** Set by the terminals' controller: moves the player to a pad (with the fade). Returns why not, or null. */
  teleporter: (id: ProvingTeleportId) => string | null = () => 'Transit offline';
  teleportToParkourStart: () => string | null = () => 'Transit offline';

  constructor(private readonly ctx: Ctx) {}

  private get progression(): ProgressionReach {
    return this.ctx.progression as unknown as ProgressionReach;
  }

  private get enemies(): EnemyManager {
    return this.ctx.enemies as unknown as EnemyManager;
  }

  /** The player's feet, flat (the Teleport page marks the pad they stand on). */
  get playerX(): number {
    return this.ctx.player.position.x;
  }

  get playerZ(): number {
    return this.ctx.player.position.z;
  }

  // --- Shop ----------------------------------------------------------------------------------------

  /** Procurement over the paused run, as a supply pod opens it elsewhere (free here: contracts/shop/data.ts `SHOP_FREE`). */
  openShop(): void {
    this.ctx.events.emit('shop:open', {});
  }

  // --- Teleport ----------------------------------------------------------------------------------

  teleport(id: ProvingTeleportId): string | null {
    return this.teleporter(id);
  }

  /** The player is in a seat (a vehicle, the Frame, a gun): teleporting is refused. */
  get seated(): boolean {
    return this.ctx.player.parked || this.progression.driveables?.active != null;
  }

  // --- Air support ---------------------------------------------------------------------------------

  /** Every call-in, in the streak ladder's order. */
  readonly callIns: readonly CallInId[] = CALLIN_ORDER;

  held(id: CallInId): boolean {
    return this.progression.callIns?.has(id) === true;
  }

  grantCallIn(id: CallInId): void {
    this.progression.grantCallIn(id);
  }

  grantAllCallIns(): void {
    for (const id of CALLIN_ORDER) this.progression.grantCallIn(id);
  }

  // --- Player switches -----------------------------------------------------------------------------

  /**
   * Off gives the flag back to whoever else holds it (Berserk, Second Heart: perks.ts only writes it when its own wish changes),
   * so turning god mode off never strips an effect's protection.
   */
  setGod(on: boolean): void {
    this.god = on;
    this.ctx.player.modifiers.invulnerable = on || this.progression.effectInvulnerable === true;
  }

  setInfiniteAmmo(on: boolean): void {
    this.infiniteAmmo = on;
    if (!on) this.ctx.weapons.modifiers.bottomlessMag = false;
  }

  /** Every frame, after progression has written the modifiers for the frame: the switches win, as the cheat panel's do. */
  hold(): void {
    const mapId = (this.ctx.world as { def?: { id?: string } } | undefined)?.def?.id;
    if (mapId && mapId !== 'proving_ground') return;
    const { player, weapons } = this.ctx;
    if (this.god) player.modifiers.invulnerable = true;
    if (this.infiniteAmmo) {
      weapons.modifiers.bottomlessMag = true;
      if (weapons.grenades < GRENADE_FLOOR) weapons.addGrenades(GRENADE_FLOOR - weapons.grenades);
    }
  }

  /** Restores player and weapon modifiers to their non-sandbox defaults on teardown or map leave. */
  dispose(): void {
    this.setGod(false);
    this.setInfiniteAmmo(false);
    this.parkour.resetAttempt();
  }

  /** Restores destructible Driving Course barrels & barricades without disturbing Mock Town. */
  resetDrivingProps(): void {
    const objs = this.ctx.world?.objects as { resetProps?(): void; reset?(): void } | undefined;
    if (objs?.resetProps) objs.resetProps();
    else objs?.reset?.();
  }

  /** Health and armour to full, every reserve to full, grenades to the most. */
  refill(): void {
    const { player, weapons } = this.ctx;
    player.heal(player.maxHealth - player.health);
    player.addArmor(MOVE.maxArmor - player.armor);
    weapons.addAmmo(1);
    weapons.addGrenades(TUNING.grenade.max);
  }

  /** Every enemy on the map dies (enemy vehicles too). Returns how many there were. */
  clearEnemies(): number {
    const n = this.enemies.alive.length + (this.enemies.vehicles?.live.length ?? 0);
    this.enemies.killAll('lab');
    // A vehicle's crew bails out as it dies, after the first pass.
    this.enemies.killAll('lab');
    return n;
  }

  /**
   * Silently removes every living enemy and enemy vehicle without firing kill events, combos, Blood Thirst,
   * killstreak rewards, or radio chatter (used by Scenario Presets and Full Sandbox Reset).
   */
  withdrawEnemies(): number {
    const v = this.enemies.vehicles;
    const vCount = v ? v.live.length + v.wrecks.length : 0;
    v?.reset();
    const snap = [...this.enemies.alive];
    let eCount = 0;
    for (const e of snap) {
      if (!e.alive) continue;
      this.enemies.withdraw(e);
      eCount++;
    }
    return eCount + vCount;
  }

  /** Every player vehicle nobody is in, every enemy vehicle and every wreck. Returns how many went. */
  clearVehicles(): number {
    const own = this.progression.driveables?.clearUnoccupied() ?? 0;
    const v = this.enemies.vehicles;
    const theirs = v ? v.live.length + v.wrecks.length : 0;
    v?.reset();
    return own + theirs;
  }

  /** Corpses, limbs, blood and debris (the lab's "clear bodies"). */
  async clearBodies(): Promise<void> {
    (await this.labSpawner()).clearBodies();
  }

  // --- Vehicles ------------------------------------------------------------------------------------

  /** How many terminal vehicles stand, and the most. */
  get vehicleCount(): number {
    return this.progression.driveables?.cappedCount ?? 0;
  }

  readonly vehicleCap = TERMINAL_VEHICLE_CAP;

  /**
   * `id` at its bay's first free spot (Motor Pool, runway, helipad), boarded with `board` when the player is free to get in.
   * Returns the line for the status bar.
   */
  spawnVehicle(id: DriveVehicleId, board: boolean): { text: string; ok: boolean } {
    const drive = this.progression.driveables;
    if (!drive) return { text: 'Motor pool offline', ok: false };
    const def = DRIVE_VEHICLES[id];
    const bay = bayFor(def.category);
    const taken: { x: number; z: number }[] = [];
    for (const v of drive.vehicles) taken.push({ x: v.position.x, z: v.position.z });
    for (const v of this.enemies.vehicles?.live ?? []) taken.push({ x: v.position.x, z: v.position.z });
    const s = pickSpot(BAY_SPOTS[bay], BAY_CLEARANCE[bay], taken);
    _p.set(s.x, s.y, s.z);
    const gy = this.ctx.world.nav?.groundHeight?.(_p.x, _p.y + 3, _p.z);
    if (typeof gy === 'number' && Number.isFinite(gy)) _p.y = gy;
    const wantsBoard = board && !this.seated && this.ctx.player.alive;
    const v = drive.spawnCapped(id, _p.clone(), s.yaw, TERMINAL_VEHICLE_CAP, wantsBoard);
    const where = bay === 'hangar' ? 'the runway' : bay === 'helipad' ? 'the helipad' : 'the motor pool';
    if (board && !v.occupied) return { text: `${def.name} issued at ${where}. Boarding refused: you are already seated.`, ok: false };
    return { text: board ? `${def.name} issued. Signed for on your behalf.` : `${def.name} issued at ${where}.`, ok: true };
  }

  // --- Opposition (Motor Pool) ---------------------------------------------------------------------

  /** The lab's spawner, built the first time the opposition is asked for (it brings the zombie models with it). */
  private labSpawner(): Promise<LabSpawner> {
    if (this.spawner) return Promise.resolve(this.spawner);
    this.spawnerLoading ??= import('../lab/spawn').then(m => (this.spawner = new m.LabSpawner(this.ctx)));
    return this.spawnerLoading;
  }

  /**
   * An enemy `kind` at a random free driving-course spot. AI off: parked and empty. On: crewed, it drives to another spot. Refused
   * (with the line for the status bar) at the enemy director's limit (`MAX_LIVE`, 8 live enemy vehicles) or with every spot
   * taken; null when placed.
   */
  async spawnEnemyVehicle(kind: GroundVehicleKind, ai: AiMode): Promise<string | null> {
    const spawner = await this.labSpawner();
    const vehicles = this.enemies.vehicles;
    if (!vehicles) return 'Opposition motor pool offline.';
    if (vehicles.live.length >= OPPOSITION_VEHICLE_CAP) {
      return `Requisition refused: ${OPPOSITION_VEHICLE_CAP} hostile vehicles is the site limit. Destroy or clear some first.`;
    }
    const spots = PROVING_ENEMY_VEHICLE_SPAWNS;
    const taken: { x: number; z: number }[] = [];
    for (const v of vehicles.live) taken.push({ x: v.position.x, z: v.position.z });
    for (const w of vehicles.wrecks) taken.push({ x: w.root.position.x, z: w.root.position.z });
    for (const v of this.progression.driveables?.vehicles ?? []) taken.push({ x: v.position.x, z: v.position.z });
    const from = pickFreeSpot(spots, ENEMY_SPOT_CLEARANCE, taken, Math.random());
    if (from < 0) return 'Requisition refused: every course spot is occupied. Clear the course first.';
    const to = (from + 1 + Math.floor(Math.random() * (spots.length - 1))) % spots.length;
    const a = spots[from]!.at;
    const b = spots[to]!.at;
    _p.set(a[0], a[1], a[2]);
    const gy = this.ctx.world.nav?.groundHeight?.(_p.x, _p.y + 3, _p.z);
    if (typeof gy === 'number' && Number.isFinite(gy)) _p.y = gy;
    _stop.set(b[0], b[1], b[2]);
    spawner.groundAt(kind, _p, ai, _stop);
    return null;
  }

  /** `count` of `id` scattered round random driving-course spots, with the lab's AI modes (off, walking, on). Returns how many stood. */
  async spawnSoldiers(id: EnemyId, ai: AiMode, count: number): Promise<number> {
    const spawner = await this.labSpawner();
    const nav = this.ctx.world.nav;
    let placed = 0;
    for (let i = 0; i < count; i++) {
      const base = PROVING_ENEMY_VEHICLE_SPAWNS[Math.floor(Math.random() * PROVING_ENEMY_VEHICLE_SPAWNS.length)]!.at;
      const a = Math.random() * Math.PI * 2;
      const r = 2 + Math.random() * SOLDIER_SCATTER;
      _p.set(base[0] + Math.cos(a) * r, base[1], base[2] + Math.sin(a) * r);
      const gy = nav?.groundHeight?.(_p.x, _p.y + 3, _p.z);
      if (typeof gy !== 'number' || !Number.isFinite(gy)) continue;
      _p.y = gy;
      if (spawner.place(id, _p.clone(), ai)) placed++;
    }
    return placed;
  }

  /** Every enemy and enemy vehicle goes, with the bodies and wrecks. */
  async clearOpposition(): Promise<void> {
    this.enemies.killAll('lab');
    this.enemies.vehicles?.reset();
    // A vehicle's crew bails out as it dies, after the first pass.
    this.enemies.killAll('lab');
    (await this.labSpawner()).clearBodies();
  }
}
