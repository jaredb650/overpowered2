/**
 * TAG brain chip (docs/proposals/implants-v2.md §4 — Vernier Optics).
 *
 * Press T to open a 15 s tagging visor window. Holding the crosshair over an enemy or enemy vehicle
 * fills a lock reticle in 0.5 s (0.2 s with Vernier 2pc); once locked, the target stays tagged until
 * death — visible through walls with live health, armour plates, weak spots, and vitals, shared with
 * teammates in co-op, and paying +50% kill credits when killed.
 */
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { HumanoidBone as B } from '../characters/rig';
import { ENEMIES } from '../enemies/data';
import type { Plate } from '../enemies/armor';
import type { Vehicle } from '../enemies/vehicles/vehicle';
import type { WeakZone } from '../enemies/vehicles/data';
import { activeMakerSets } from '../progression/synergies';
import { paysFor } from './defense/data';
import { CHIPS, type Chips } from './chips';
import { isEnemyDowned } from './sonar';

declare module '../core/contracts' {
  interface GameEvents {
    /** Emitted when the local player tags an enemy or vehicle (co-op shares it to teammates). */
    'tag:applied': { kind: 'enemy' | 'vehicle'; uid: number; shared: boolean };
  }
}

export const TAG_WINDOW = CHIPS.tag.duration; // 15 s
export const TAG_LOCK_SECONDS = 0.5;
export const TAG_LOCK_VERNIER = 0.2;
export const TAG_RANGE = 110;
/** ~3.8° snap cone around crosshair so fast-moving enemies track cleanly. */
export const TAG_CONE_COS = Math.cos((3.8 * Math.PI) / 180);
export const TAG_HIGHLIGHT_COLOR = 0xffc838;
export const TAG_CREDIT_BONUS_RATE = 0.5;
/** Base kill credit estimate used when wallet earn rate isn't supplied directly. */
const TAG_BASE_KILL_CREDITS = 90;
/** At most this many targets stay tagged (spec section 8); a new tag past it lets the oldest go. */
export const TAG_MAX = 32;

export interface WeakspotPoint {
  label: string;
  pos: THREE.Vector3;
  critical: boolean;
}

export interface TaggedEnemyInfo {
  readonly kind: 'enemy';
  readonly uid: number;
  readonly enemy: EnemyInstance;
  readonly name: string;
  readonly health: number;
  readonly maxHealth: number;
  readonly armor: number;
  readonly platesIntact: number;
  readonly platesTotal: number;
  readonly downed: boolean;
  readonly shared: boolean;
  readonly headPos: THREE.Vector3;
  readonly weakspots: readonly WeakspotPoint[];
}

export interface TaggedVehicleInfo {
  readonly kind: 'vehicle';
  readonly uid: number;
  readonly vehicle: Vehicle;
  readonly name: string;
  readonly health: number;
  readonly maxHealth: number;
  readonly armor: number;
  readonly platesIntact: number;
  readonly platesTotal: number;
  readonly downed: false;
  readonly shared: boolean;
  readonly headPos: THREE.Vector3;
  readonly weakspots: readonly WeakspotPoint[];
}

export type TaggedInfo = TaggedEnemyInfo | TaggedVehicleInfo;

export interface TagLockState {
  readonly active: boolean;
  readonly remaining: number;
  readonly duration: number;
  /** 0..1 fill of the circular lock reticle under the crosshair. */
  readonly progress: number;
  readonly targetName: string;
  readonly alreadyTagged: boolean;
}

interface RichEnemy extends EnemyInstance {
  plates?: readonly Plate[];
  tankBlown?: boolean;
  displayName?: string;
}

interface VehicleListHost {
  vehicles?: { readonly live?: readonly Vehicle[] };
}

const _toTarget = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _vPos = new THREE.Vector3();
const _q = new THREE.Quaternion();

const WEAK_LABELS: Readonly<Record<string, string>> = {
  roof: 'ROOF', ring: 'TURRET RING', vents: 'ENGINE VENTS', pilot: 'COCKPIT', tailRotor: 'TAIL ROTOR',
};

const TANK_ENEMIES: ReadonlySet<string> = new Set(['bomber', 'burner', 'rocketeer']);
const NO_PLATES: readonly Plate[] = [];
const NO_ZONES: readonly WeakZone[] = [];

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
/** A pooled enemy readout: `spots` holds its three weak-spot points, `weakspots` the ones shown this frame. */
type EnemyInfoSlot = Mutable<TaggedEnemyInfo> & { weakspots: WeakspotPoint[]; readonly spots: WeakspotPoint[] };
type VehicleInfoSlot = Mutable<TaggedVehicleInfo> & { weakspots: WeakspotPoint[]; readonly spots: WeakspotPoint[] };

function newEnemyInfo(enemy: EnemyInstance): EnemyInfoSlot {
  return {
    kind: 'enemy', uid: 0, enemy, name: '', health: 0, maxHealth: 1, armor: 0, platesIntact: 0, platesTotal: 0, downed: false,
    shared: false, headPos: new THREE.Vector3(), weakspots: [],
    spots: [
      { label: 'HEAD', pos: new THREE.Vector3(), critical: true },
      { label: 'VITALS', pos: new THREE.Vector3(), critical: false },
      { label: 'FUEL TANK', pos: new THREE.Vector3(), critical: true },
    ],
  };
}

function newVehicleInfo(vehicle: Vehicle): VehicleInfoSlot {
  return {
    kind: 'vehicle', uid: 0, vehicle, name: '', health: 0, maxHealth: 1, armor: 0, platesIntact: 0, platesTotal: 0, downed: false,
    shared: false, headPos: new THREE.Vector3(), weakspots: [], spots: [],
  };
}

export class TagChip {
  /** Seconds remaining in the active tagging visor window. */
  windowLeft = 0;
  /** Persistent tagged enemies, keyed by EnemyInstance.uid. */
  private readonly enemies = new Map<number, { enemy: EnemyInstance; shared: boolean }>();
  /** Persistent tagged vehicles, keyed by Vehicle.uid. */
  private readonly vehicles = new Map<number, { vehicle: Vehicle; shared: boolean }>();
  /** Current lock-on candidate while visor window is open. */
  private lockKind: 'enemy' | 'vehicle' | null = null;
  private lockUid = -1;
  private lockTargetName = '';
  private lockAlready = false;
  private lockSeconds = 0;
  /** Optional predicates supplied by Scramble so scrambled targets keep their magenta highlight instead of amber. */
  isScrambled: (uid: number) => boolean = () => false;
  isVehicleScrambled: (uid: number) => boolean = () => false;

  private readonly highlightMeshes: THREE.Object3D[] = [];
  private readonly snapshots: TaggedInfo[] = [];
  /** Pooled readouts, written in place each frame (grown once to the tag cap, never past it). */
  private readonly enemyInfos: EnemyInfoSlot[] = [];
  private readonly vehicleInfos: VehicleInfoSlot[] = [];
  private readonly lock: { -readonly [K in keyof TagLockState]: TagLockState[K] } = {
    active: false, remaining: 0, duration: TAG_WINDOW, progress: 0, targetName: '', alreadyTagged: false,
  };
  /** Vernier 2pc, worked out again only when the implants or the brain chips change. */
  private vernier = false;
  private vernierDirty = true;
  private loadoutWatched = false;

  constructor(private readonly ctx: Ctx, private readonly chips: Chips) {
    const self = this;
    // No `update` here: tags last until death whatever is fitted, and a teammate's shared tags show on a screen without the
    // chip. Contracts.update steps it every frame (contracts/index.ts). Unfitted, the visor closes (`drop`).
    chips.registerHandler('tag', {
      activate: () => this.activate(),
      get activeRemaining() { return self.windowLeft; },
      drop: () => this.closeVisor(),
      reset: () => this.reset(),
    });
    chips.rack.onChange(() => { this.vernierDirty = true; });

    ctx.events.on('enemy:killed', kill => {
      const { enemy, damage } = kill;
      if (!enemy) return;
      const entry = this.enemies.get(enemy.uid);
      if (!entry) return;
      kill.tagged = true;
      this.enemies.delete(enemy.uid);
      // Paid as a kill is: the player's own (a teammate's kill pays on their screen), and nothing an ally or a gift did.
      if (paysFor(damage.source) && !ctx.coop?.world?.notMine(enemy)) this.awardTagBonus(enemy);
    });
  }

  private hasVernier2pc(): boolean {
    const loadout = (this.ctx.progression as unknown as {
      loadout?: { fitted?: ReadonlySet<import('../progression/implants').ImplantId>; onChange?(fn: () => void): void };
    } | undefined)?.loadout;
    if (!loadout?.fitted) return false;
    if (!this.loadoutWatched && loadout.onChange) {
      this.loadoutWatched = true;
      loadout.onChange(() => { this.vernierDirty = true; });
      this.vernierDirty = true;
    }
    if (this.vernierDirty || !this.loadoutWatched) {
      this.vernierDirty = false;
      this.vernier = activeMakerSets(loadout.fitted, this.chips.rack.fitted).some(s => s.maker.id === 'vernier' && s.twoPiece);
    }
    return this.vernier;
  }

  /** Lock duration in seconds: 0.5 s base, 0.2 s with Vernier 2pc. */
  get lockDuration(): number {
    return this.hasVernier2pc() ? TAG_LOCK_VERNIER : TAG_LOCK_SECONDS;
  }

  /** The chip came out of the rack: the visor shuts. Tags already placed stay until their targets die. */
  private closeVisor(): void {
    if (this.windowLeft <= 0 && this.lockUid < 0) return;
    this.windowLeft = 0;
    this.clearLock();
  }

  get active(): boolean {
    return this.windowLeft > 0;
  }

  get taggedCount(): number {
    return this.enemies.size + this.vehicles.size;
  }

  isEnemyTagged(uid: number): boolean {
    return this.enemies.has(uid);
  }

  isVehicleTagged(uid: number): boolean {
    return this.vehicles.has(uid);
  }

  /** Current lock reticle state for `TagHud`. One object, written in place: valid until the next call. */
  lockState(): TagLockState {
    const l = this.lock;
    l.active = this.windowLeft > 0;
    l.remaining = this.windowLeft;
    l.progress = l.active && this.lockUid >= 0 ? Math.min(1, this.lockSeconds / this.lockDuration) : 0;
    l.targetName = this.lockTargetName;
    l.alreadyTagged = this.lockAlready;
    return l;
  }

  /** Activates the 15 s tagging visor window. */
  activate(): boolean {
    if (!this.ctx.player.alive) return false;
    this.windowLeft = TAG_WINDOW;
    this.clearLock();
    this.ctx.audio.play('ui_confirm', { unaffectedByTime: true });
    this.ctx.hud.callout?.('TAG VISOR ONLINE · 15s');
    return true;
  }

  /** Immediately tags an enemy (used by lock completion, Scramble auto-tag, Executioner transfer, and co-op share). */
  tagEnemy(enemy: EnemyInstance, shared = false): boolean {
    if (!enemy || !enemy.alive) return false;
    const isNew = !this.enemies.has(enemy.uid);
    if (isNew) this.makeRoom();
    this.enemies.set(enemy.uid, { enemy, shared });
    if (isNew) {
      if (!shared) this.ctx.audio.play('hit_marker', { unaffectedByTime: true });
      this.ctx.events.emit('tag:applied', { kind: 'enemy', uid: enemy.uid, shared });
    }
    return isNew;
  }

  /** Immediately tags a vehicle (used by lock completion, Scramble auto-tag, and co-op share). */
  tagVehicle(vehicle: Vehicle, shared = false): boolean {
    if (!vehicle || !vehicle.alive) return false;
    const isNew = !this.vehicles.has(vehicle.uid);
    if (isNew) this.makeRoom();
    this.vehicles.set(vehicle.uid, { vehicle, shared });
    if (isNew) {
      if (!shared) this.ctx.audio.play('hit_marker', { unaffectedByTime: true });
      this.ctx.events.emit('tag:applied', { kind: 'vehicle', uid: vehicle.uid, shared });
    }
    return isNew;
  }

  /** At the cap, the oldest tag goes (Maps keep insertion order) so a new one always takes. */
  private makeRoom(): void {
    if (this.enemies.size + this.vehicles.size < TAG_MAX) return;
    const from = this.enemies.size > 0 ? this.enemies : this.vehicles;
    for (const uid of from.keys()) {
      from.delete(uid);
      return;
    }
  }

  /** Co-op receive: applies a teammate's tag by uid if the target exists in this world. */
  shareTag(kind: 'enemy' | 'vehicle', uid: number): boolean {
    if (kind === 'enemy') {
      for (const e of this.ctx.enemies.alive) {
        if (e.uid === uid) return this.tagEnemy(e, true);
      }
      return false;
    }
    const list = (this.ctx.enemies as unknown as VehicleListHost).vehicles?.live ?? [];
    for (const v of list) {
      if (v.uid === uid && v.alive) return this.tagVehicle(v, true);
    }
    return false;
  }

  /** Finds the nearest untagged alive enemy within `radius` of `origin` (for Executioner transfer). */
  nearestUntagged(origin: THREE.Vector3, radius: number, excludeUid = -1): EnemyInstance | null {
    let best: EnemyInstance | null = null;
    let bestD2 = radius * radius;
    for (const e of this.ctx.enemies.alive) {
      if (!e.alive || e.scriptedNpc || e.uid === excludeUid || this.enemies.has(e.uid)) continue;
      const d2 = e.position.distanceToSquared(origin);
      if (d2 < bestD2) {
        bestD2 = d2;
        best = e;
      }
    }
    return best;
  }

  /** Per-frame update: advances visor lock-on and renders persistent through-wall highlights. */
  update(dt: number): void {
    // Prune dead enemies and destroyed vehicles.
    for (const [uid, entry] of this.enemies) {
      if (!entry.enemy.alive) this.enemies.delete(uid);
    }
    for (const [uid, entry] of this.vehicles) {
      if (!entry.vehicle.alive || entry.vehicle.retired) this.vehicles.delete(uid);
    }

    if (this.windowLeft > 0) {
      this.windowLeft = Math.max(0, this.windowLeft - dt);
      if (this.windowLeft > 0 && this.ctx.player.alive) {
        this.stepLock(dt);
      } else {
        this.clearLock();
      }
    } else if (this.lockUid >= 0) {
      this.clearLock();
    }

    // Persistent through-wall amber highlight for all tagged enemies & vehicles.
    this.renderHighlights();
  }

  private clearLock(): void {
    this.lockKind = null;
    this.lockUid = -1;
    this.lockTargetName = '';
    this.lockAlready = false;
    this.lockSeconds = 0;
  }

  private stepLock(dt: number): void {
    const { player, enemies } = this.ctx;
    const eye = player.eye;
    _fwd.copy(player.forward).normalize();

    let bestKind: 'enemy' | 'vehicle' | null = null;
    let bestEnemy: EnemyInstance | null = null;
    let bestVehicle: Vehicle | null = null;
    let bestDot = TAG_CONE_COS;
    const maxD2 = TAG_RANGE * TAG_RANGE;

    for (const e of enemies.alive) {
      if (!e.alive) continue;
      _toTarget.copy(e.center).sub(eye);
      const d2 = _toTarget.lengthSq();
      if (d2 < 0.01 || d2 > maxD2) continue;
      _toTarget.multiplyScalar(1 / Math.sqrt(d2));
      const dot = _toTarget.dot(_fwd);
      if (dot > bestDot) {
        bestDot = dot;
        bestKind = 'enemy';
        bestEnemy = e;
        bestVehicle = null;
      }
    }

    const vehList = (enemies as unknown as VehicleListHost).vehicles?.live ?? [];
    for (const v of vehList) {
      if (!v.alive || v.retired) continue;
      _vPos.copy(v.center);
      _vPos.y += v.aimLift;
      _toTarget.copy(_vPos).sub(eye);
      const d2 = _toTarget.lengthSq();
      if (d2 < 0.01 || d2 > maxD2) continue;
      _toTarget.multiplyScalar(1 / Math.sqrt(d2));
      const dot = _toTarget.dot(_fwd);
      if (dot > bestDot) {
        bestDot = dot;
        bestKind = 'vehicle';
        bestEnemy = null;
        bestVehicle = v;
      }
    }

    if (!bestKind) {
      this.clearLock();
      return;
    }

    const uid = bestKind === 'enemy' ? bestEnemy!.uid : bestVehicle!.uid;
    const already = bestKind === 'enemy' ? this.enemies.has(uid) : this.vehicles.has(uid);
    const name = bestKind === 'enemy'
      ? ((bestEnemy as RichEnemy).displayName ?? ENEMIES[bestEnemy!.id]?.name ?? bestEnemy!.id.toUpperCase())
      : bestVehicle!.def.name.toUpperCase();

    if (uid !== this.lockUid || bestKind !== this.lockKind) {
      this.lockKind = bestKind;
      this.lockUid = uid;
      this.lockSeconds = 0;
    }
    this.lockTargetName = name;
    this.lockAlready = already;

    if (already) {
      this.lockSeconds = this.lockDuration;
      return;
    }

    this.lockSeconds += dt;
    if (this.lockSeconds >= this.lockDuration) {
      if (bestKind === 'enemy' && bestEnemy) this.tagEnemy(bestEnemy, false);
      else if (bestVehicle) this.tagVehicle(bestVehicle, false);
      this.lockAlready = true;
    }
  }

  private renderHighlights(): void {
    const meshes = this.highlightMeshes;
    meshes.length = 0;
    for (const [uid, entry] of this.enemies) {
      if (!entry.enemy.alive || this.isScrambled(uid)) continue;
      if (entry.enemy.char?.mesh) meshes.push(entry.enemy.char.mesh);
    }
    for (const [uid, entry] of this.vehicles) {
      if (!entry.vehicle.alive || this.isVehicleScrambled(uid)) continue;
      for (const m of entry.vehicle.meshes) meshes.push(m);
    }
    if (meshes.length > 0) {
      this.ctx.render.highlight(meshes, TAG_HIGHLIGHT_COLOR, 0.78, 0.08);
    }
  }

  private awardTagBonus(enemy: EnemyInstance): void {
    const contracts = this.ctx.contracts as unknown as {
      wallet?: { earn?: (amount: number) => void };
      shop?: { earn?: (amount: number) => void };
    };
    const wallet = contracts?.wallet ?? contracts?.shop;
    const base = Math.max(40, Math.round((enemy.score > 0 ? enemy.score * 0.5 : TAG_BASE_KILL_CREDITS)));
    const bonus = Math.round(base * TAG_CREDIT_BONUS_RATE);
    if (wallet?.earn && bonus > 0) {
      wallet.earn(bonus);
      this.ctx.hud.floatText?.(enemy.center, `+${bonus} TAG`, '#ffc838');
    }
  }

  /** Builds live tactical readouts for every tagged enemy and vehicle (consumed by `TagHud`). Pooled: valid until the next call. */
  readTagged(): readonly TaggedInfo[] {
    const out = this.snapshots;
    out.length = 0;
    let ei = 0;
    let vi = 0;

    for (const { enemy, shared } of this.enemies.values()) {
      if (!enemy.alive) continue;
      const rich = enemy as RichEnemy;
      const plates = rich.plates ?? NO_PLATES;
      let intact = 0;
      for (const p of plates) if (p.hp > 0) intact++;

      const info = this.enemyInfos[ei] ?? (this.enemyInfos[ei] = newEnemyInfo(enemy));
      ei++;
      const headPos = info.headPos;
      const headBone = enemy.char?.bones?.[B.head];
      if (headBone) headBone.getWorldPosition(headPos);
      else {
        headPos.copy(enemy.center);
        headPos.y += 0.65;
      }
      const spots = info.weakspots;
      spots.length = 0;
      const head = info.spots[0]!;
      head.pos.copy(headPos);
      spots.push(head);

      const vitals = info.spots[1]!;
      const chestBone = enemy.char?.bones?.[B.chest];
      if (chestBone) chestBone.getWorldPosition(vitals.pos);
      else vitals.pos.copy(enemy.center);
      spots.push(vitals);

      if (TANK_ENEMIES.has(enemy.id) && !rich.tankBlown) {
        // Back fuel/ordnance tank sits just behind upper spine.
        const tank = info.spots[2]!;
        tank.pos.copy(vitals.pos);
        tank.pos.x -= Math.sin(enemy.yaw) * 0.35;
        tank.pos.z -= Math.cos(enemy.yaw) * 0.35;
        spots.push(tank);
      }

      info.uid = enemy.uid;
      info.enemy = enemy;
      info.name = rich.displayName ?? ENEMIES[enemy.id]?.name ?? enemy.id.toUpperCase();
      info.health = Math.max(0, Math.ceil(enemy.health));
      info.maxHealth = Math.max(1, Math.ceil(enemy.maxHealth));
      info.armor = Math.max(0, Math.ceil(enemy.armor));
      info.platesIntact = intact;
      info.platesTotal = plates.length;
      info.downed = isEnemyDowned(this.ctx, enemy);
      info.shared = shared;
      out.push(info);
    }

    for (const { vehicle, shared } of this.vehicles.values()) {
      if (!vehicle.alive || vehicle.retired) continue;
      let intact = 0;
      for (const p of vehicle.parts) if (!p.broken) intact++;
      const info = this.vehicleInfos[vi] ?? (this.vehicleInfos[vi] = newVehicleInfo(vehicle));
      vi++;
      info.headPos.copy(vehicle.center);
      info.headPos.y += vehicle.def.roof + 0.6;

      const spots = info.weakspots;
      spots.length = 0;
      _q.copy(vehicle.quaternion);
      const zones = vehicle.def.weak ?? NO_ZONES;
      for (let z = 0; z < zones.length; z++) {
        const wz = zones[z]!;
        if (!wz.at) continue;
        const spot = info.spots[spots.length] ?? (info.spots[spots.length] = { label: '', pos: new THREE.Vector3(), critical: true });
        spot.label = WEAK_LABELS[wz.id] ?? wz.id.toUpperCase();
        spot.pos.set(wz.at[0], wz.at[1], wz.at[2]).applyQuaternion(_q).add(vehicle.position);
        spots.push(spot);
      }

      info.uid = vehicle.uid;
      info.vehicle = vehicle;
      info.name = vehicle.def.name.toUpperCase();
      info.health = Math.max(0, Math.ceil(vehicle.health));
      info.maxHealth = Math.max(1, Math.ceil(vehicle.def.health));
      info.platesIntact = intact;
      info.platesTotal = vehicle.parts.length;
      info.shared = shared;
      out.push(info);
    }

    return out;
  }

  reset(): void {
    this.windowLeft = 0;
    this.clearLock();
    this.enemies.clear();
    this.vehicles.clear();
    this.snapshots.length = 0;
  }
}
