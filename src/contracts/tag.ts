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
import { activeMakerSets } from '../progression/synergies';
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
  /** Optional predicate supplied by Scramble so scrambled enemies keep their magenta highlight instead of amber. */
  isScrambled: (uid: number) => boolean = () => false;

  private readonly highlightMeshes: THREE.Object3D[] = [];
  private readonly snapshots: TaggedInfo[] = [];

  constructor(private readonly ctx: Ctx, private readonly chips: Chips) {
    const self = this;
    chips.registerHandler('tag', {
      activate: () => this.activate(),
      get activeRemaining() { return self.windowLeft; },
      update: dt => this.update(dt),
      reset: () => this.reset(),
    });

    ctx.events.on('enemy:killed', ({ enemy }) => {
      if (!enemy) return;
      const entry = this.enemies.get(enemy.uid);
      if (!entry) return;
      this.enemies.delete(enemy.uid);
      this.awardTagBonus(enemy);
    });
  }

  private hasVernier2pc(): boolean {
    const loadout = (this.ctx.progression as unknown as { loadout?: { fitted?: ReadonlySet<import('../progression/implants').ImplantId> } }).loadout;
    if (!loadout?.fitted) return false;
    return activeMakerSets(loadout.fitted, this.chips.rack.fitted).some(s => s.maker.id === 'vernier' && s.twoPiece);
  }

  /** Lock duration in seconds: 0.5 s base, 0.2 s with Vernier 2pc. */
  get lockDuration(): number {
    return this.hasVernier2pc() ? TAG_LOCK_VERNIER : TAG_LOCK_SECONDS;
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

  /** Current lock reticle state for `TagHud`. */
  lockState(): TagLockState {
    const dur = this.lockDuration;
    return {
      active: this.windowLeft > 0,
      remaining: this.windowLeft,
      duration: TAG_WINDOW,
      progress: this.lockUid >= 0 ? Math.min(1, this.lockSeconds / dur) : 0,
      targetName: this.lockTargetName,
      alreadyTagged: this.lockAlready,
    };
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
    this.vehicles.set(vehicle.uid, { vehicle, shared });
    if (isNew) {
      if (!shared) this.ctx.audio.play('hit_marker', { unaffectedByTime: true });
      this.ctx.events.emit('tag:applied', { kind: 'vehicle', uid: vehicle.uid, shared });
    }
    return isNew;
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
      if (!e.alive || e.uid === excludeUid || this.enemies.has(e.uid)) continue;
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
      if (!entry.vehicle.alive || this.isScrambled(uid)) continue;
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

  /** Builds live tactical readouts for every tagged enemy and vehicle (consumed by `TagHud`). */
  readTagged(): readonly TaggedInfo[] {
    const out = this.snapshots;
    out.length = 0;

    for (const { enemy, shared } of this.enemies.values()) {
      if (!enemy.alive) continue;
      const rich = enemy as RichEnemy;
      const plates = rich.plates ?? [];
      let intact = 0;
      for (const p of plates) if (!p.broken) intact++;

      const headPos = new THREE.Vector3();
      const headBone = enemy.char?.bones?.[B.head];
      if (headBone) headBone.getWorldPosition(headPos);
      else headPos.copy(enemy.center).add(new THREE.Vector3(0, 0.65, 0));

      const weakspots: WeakspotPoint[] = [];
      weakspots.push({ label: 'HEAD', pos: headPos.clone(), critical: true });

      const chestBone = enemy.char?.bones?.[B.upperChest] ?? enemy.char?.bones?.[B.chest];
      const chestPos = new THREE.Vector3();
      if (chestBone) chestBone.getWorldPosition(chestPos);
      else chestPos.copy(enemy.center);
      weakspots.push({ label: 'VITALS', pos: chestPos, critical: false });

      if (TANK_ENEMIES.has(enemy.id) && !rich.tankBlown) {
        // Back fuel/ordnance tank sits just behind upper spine.
        const backPos = chestPos.clone();
        backPos.x -= Math.sin(enemy.yaw) * 0.35;
        backPos.z -= Math.cos(enemy.yaw) * 0.35;
        weakspots.push({ label: 'FUEL TANK', pos: backPos, critical: true });
      }

      out.push({
        kind: 'enemy',
        uid: enemy.uid,
        enemy,
        name: rich.displayName ?? ENEMIES[enemy.id]?.name ?? enemy.id.toUpperCase(),
        health: Math.max(0, Math.ceil(enemy.health)),
        maxHealth: Math.max(1, Math.ceil(enemy.maxHealth)),
        armor: Math.max(0, Math.ceil(enemy.armor)),
        platesIntact: intact,
        platesTotal: plates.length,
        downed: isEnemyDowned(this.ctx, enemy),
        shared,
        headPos,
        weakspots,
      });
    }

    for (const { vehicle, shared } of this.vehicles.values()) {
      if (!vehicle.alive || vehicle.retired) continue;
      let intact = 0;
      for (const p of vehicle.parts) if (!p.broken) intact++;
      const headPos = vehicle.center.clone();
      headPos.y += vehicle.def.roof + 0.6;

      const weakspots: WeakspotPoint[] = [];
      _q.copy(vehicle.quaternion);
      for (const wz of vehicle.def.weak) {
        const pos = new THREE.Vector3(wz.at[0], wz.at[1], wz.at[2]).applyQuaternion(_q).add(vehicle.position);
        weakspots.push({ label: WEAK_LABELS[wz.id] ?? wz.id.toUpperCase(), pos, critical: true });
      }

      out.push({
        kind: 'vehicle',
        uid: vehicle.uid,
        vehicle,
        name: vehicle.def.name.toUpperCase(),
        health: Math.max(0, Math.ceil(vehicle.health)),
        maxHealth: Math.max(1, Math.ceil(vehicle.def.health)),
        armor: 0,
        platesIntact: intact,
        platesTotal: vehicle.parts.length,
        downed: false,
        shared,
        headPos,
        weakspots,
      });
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
