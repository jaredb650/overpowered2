/**
 * Threat awareness & grudge tracker for TIAMAT (reusable for both ally & future boss modes).
 *
 * Tracks who is actually hurting TIAMAT over a decaying time window:
 *  - Per-attacker (`Enemy` or `Vehicle` / extra jet) weighted score, decaying damage, and weak-spot hit count.
 *  - Fallback compass-sector entries when a hit has only a world origin (`from`) and no resolved entity.
 *  - A fixed-size recent-hit ring buffer used to detect sustained directional fire from one arc (raising the Siege Shield).
 *  - Clean mapping from enemy IDs, vehicle kinds, and damage source strings to `TiamatSubject` voice tags.
 *
 * Zero per-hit heap allocations: all threat slots and recent-hit records are pre-allocated pools.
 */
import * as THREE from 'three';
import { wrapAngle } from '../../core/math';
import type { Enemy } from '../../enemies/Enemy';
import type { Vehicle } from '../../enemies/vehicles/vehicle';
import type { TiamatSubject } from './lines';

export type ThreatEntityKind = 'enemy' | 'vehicle' | 'direction';

export interface ThreatTuning {
  /** Exponential decay time constant (s) for attacker threat scores. */
  readonly decayTau: number;
  /** Minimum threat score required to hold a grudge / override nearest-target selection. */
  readonly grudgeThreshold: number;
  /** Minimum threat score below which an entry is cleared. */
  readonly dropThreshold: number;
  /** Rolling window (s) inspected for directional fire to raise the Siege Shield. */
  readonly shieldWindow: number;
  /** Half-angle (rad) of the directional arc clustered for shield triggers (~55 deg). */
  readonly shieldArcHalfAngle: number;
  /** Weak-spot hit count from one arc within `shieldWindow` that triggers the Siege Shield. */
  readonly shieldWeakspotHits: number;
  /** Total damage from one arc within `shieldWindow` that triggers the Siege Shield. */
  readonly shieldDamageThreshold: number;
  /** Multiplier on damage when a hit struck an exposed furnace/stack weak spot. */
  readonly weakspotDamageWeight: number;
  /** Flat score bonus per weak-spot hit so high-ROF minigunners spike immediately. */
  readonly weakspotHitBonus: number;
  /** Multiplier on non-weakspot / explosive damage. */
  readonly armorDamageWeight: number;
  /** Flat score bonus per non-weakspot hit. */
  readonly armorHitBonus: number;
}

export const DEFAULT_THREAT_TUNING: ThreatTuning = {
  decayTau: 5.8,
  grudgeThreshold: 45,
  dropThreshold: 8,
  shieldWindow: 2.6,
  shieldArcHalfAngle: 0.96, // ~55 deg
  shieldWeakspotHits: 4,
  shieldDamageThreshold: 95,
  weakspotDamageWeight: 2.2,
  weakspotHitBonus: 26,
  armorDamageWeight: 1.15,
  armorHitBonus: 10,
};

export interface ThreatRecord {
  active: boolean;
  kind: ThreatEntityKind;
  enemy: Enemy | null;
  vehicle: Vehicle | null;
  /** Compass sector 0..7 when `kind === 'direction'`. */
  dirBucket: number;
  subject: TiamatSubject | undefined;
  score: number;
  damage: number;
  weakspotHits: number;
  lastHitAt: number;
  readonly lastFrom: THREE.Vector3;
}

export interface ShieldThreatCheck {
  readonly triggered: boolean;
  readonly yaw: number;
  readonly damage: number;
  readonly weakspotHits: number;
  readonly sourcePos: THREE.Vector3;
}

interface RecentHit {
  time: number;
  yaw: number;
  damage: number;
  weakspot: boolean;
  readonly from: THREE.Vector3;
}

const MAX_THREATS = 24;
const MAX_RECENT_HITS = 40;
const TWO_PI = Math.PI * 2;

/** Maps an `EnemyId` (`src/enemies/data.ts`) to TIAMAT's voice `TiamatSubject`. */
export function subjectForEnemyId(id: string | undefined | null): TiamatSubject | undefined {
  if (!id) return undefined;
  switch (id) {
    case 'trooper':
    case 'riot':
    case 'clone_haywire':
    case 'turned_bailiff':
      return 'rifleman';
    // Watch the naming in src/enemies/data.ts: `brute` is the heavy minigunner, `gunner` is the shotgunner.
    case 'brute':
    case 'burner':
      return 'gunner';
    case 'gunner':
      return 'shotgunner';
    case 'sniper':
      return 'sniper';
    case 'rocketeer':
    case 'spitter':
      return 'rocketeer';
    case 'juggernaut':
    case 'titan':
    case 'damaged_titan':
    case 'misprint':
    case 'remainder':
      return 'juggernaut';
    case 'drone':
    case 'skitter':
      return 'drone';
    default:
      return undefined;
  }
}

/** Maps an enemy vehicle or aircraft kind/label to TIAMAT's voice `TiamatSubject`. */
export function subjectForVehicleKind(kind: string | undefined | null): TiamatSubject | undefined {
  if (!kind) return undefined;
  switch (kind) {
    case 'humvee':
      return 'car';
    case 'truck':
      return 'truck';
    case 'tank':
      return 'tank';
    case 'chopper':
    case 'transport':
    case 'doorGunner':
      return 'heli';
    case 'jet':
    case 'hornet':
    case 'harrier':
    case 'warthog':
    case 'lancer':
    case 'raptor':
      return 'jet';
    default:
      return undefined;
  }
}

/** Maps a wreck's footprint (`halfLength`) to a rough vehicle subject when the original `VehicleDef` is gone. */
export function subjectForWreckSize(halfWidth: number, halfLength: number): TiamatSubject {
  if (halfWidth >= 1.65 && halfLength >= 3.6) return 'tank';
  if (halfLength >= 3.4) return 'truck';
  return 'car';
}

/** Best-effort subject resolution from a free-form damage `source` string (e.g. `'brute'`, `'tank_gun'`, `'player'`). */
export function subjectForDamageSource(source: string | undefined | null): TiamatSubject | undefined {
  if (!source) return undefined;
  if (source === 'player' || source.startsWith('player_')) return 'player';
  const fromEnemy = subjectForEnemyId(source);
  if (fromEnemy) return fromEnemy;
  const fromVeh = subjectForVehicleKind(source);
  if (fromVeh) return fromVeh;
  if (source.includes('tank')) return 'tank';
  if (source.includes('humvee')) return 'car';
  if (source.includes('truck')) return 'truck';
  if (source.includes('gunship') || source.includes('chopper') || source.includes('heli') || source.includes('door_gun')) return 'heli';
  if (source.includes('jet') || source.includes('airstrike')) return 'jet';
  if (source.includes('rocket') || source.includes('rpg')) return 'rocketeer';
  if (source.includes('sniper')) return 'sniper';
  if (source.includes('minigun') || source.includes('mg') || source.includes('brute')) return 'gunner';
  if (source.includes('shotgun')) return 'shotgunner';
  return undefined;
}

function yawToBucket(yaw: number): number {
  const norm = ((yaw % TWO_PI) + TWO_PI) % TWO_PI;
  return Math.floor(((norm + Math.PI / 8) % TWO_PI) / (Math.PI / 4)) & 7;
}

export class TiamatThreatTracker {
  readonly tuning: ThreatTuning;
  private readonly entries: ThreatRecord[] = [];
  private readonly recentHits: RecentHit[] = [];
  private recentHead = 0;

  /** Current locked grudge record (if any) so the controller can detect switches & revenge kills. */
  private grudge: ThreatRecord | null = null;
  private readonly shieldOut: ShieldThreatCheck = {
    triggered: false,
    yaw: 0,
    damage: 0,
    weakspotHits: 0,
    sourcePos: new THREE.Vector3(),
  };

  constructor(tuning: ThreatTuning = DEFAULT_THREAT_TUNING) {
    this.tuning = tuning;
    for (let i = 0; i < MAX_THREATS; i++) {
      this.entries.push({
        active: false,
        kind: 'direction',
        enemy: null,
        vehicle: null,
        dirBucket: 0,
        subject: undefined,
        score: 0,
        damage: 0,
        weakspotHits: 0,
        lastHitAt: -999,
        lastFrom: new THREE.Vector3(),
      });
    }
    for (let i = 0; i < MAX_RECENT_HITS; i++) {
      this.recentHits.push({
        time: -999,
        yaw: 0,
        damage: 0,
        weakspot: false,
        from: new THREE.Vector3(),
      });
    }
  }

  reset(): void {
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i]!;
      e.active = false;
      e.enemy = null;
      e.vehicle = null;
      e.score = 0;
      e.damage = 0;
      e.weakspotHits = 0;
      e.lastHitAt = -999;
      e.subject = undefined;
    }
    for (let i = 0; i < this.recentHits.length; i++) {
      this.recentHits[i]!.time = -999;
      this.recentHits[i]!.damage = 0;
      this.recentHits[i]!.weakspot = false;
    }
    this.recentHead = 0;
    this.grudge = null;
  }

  /**
   * Records an incoming hit on TIAMAT (weak-spot bullet, armor hit, rocket, or vehicle cannon).
   * Updates both the per-attacker decaying threat table and the directional fire ring buffer.
   */
  recordHit(params: {
    now: number;
    tiamatPos: THREE.Vector3;
    from: THREE.Vector3 | null | undefined;
    damage: number;
    weakspot: boolean;
    enemy?: Enemy | null;
    vehicle?: Vehicle | null;
    subject?: TiamatSubject;
    /** Optional raw source string used as subject fallback if `subject` wasn't passed. */
    source?: string;
  }): ThreatRecord | null {
    const { now, tiamatPos, from, damage, weakspot, enemy, vehicle } = params;
    const dmg = Math.max(0, damage);
    const subject =
      params.subject ??
      (enemy ? subjectForEnemyId(enemy.def.id) : undefined) ??
      (vehicle ? subjectForVehicleKind(vehicle.def.kind) : undefined) ??
      subjectForDamageSource(params.source);

    let yaw = 0;
    let hasDir = false;
    if (from) {
      const dx = from.x - tiamatPos.x;
      const dz = from.z - tiamatPos.z;
      if (dx * dx + dz * dz > 1e-4) {
        yaw = Math.atan2(dx, dz);
        hasDir = true;
      }
    } else if (enemy) {
      const dx = enemy.position.x - tiamatPos.x;
      const dz = enemy.position.z - tiamatPos.z;
      if (dx * dx + dz * dz > 1e-4) {
        yaw = Math.atan2(dx, dz);
        hasDir = true;
      }
    } else if (vehicle) {
      const dx = vehicle.center.x - tiamatPos.x;
      const dz = vehicle.center.z - tiamatPos.z;
      if (dx * dx + dz * dz > 1e-4) {
        yaw = Math.atan2(dx, dz);
        hasDir = true;
      }
    }

    // 1. Push into directional recent-hit ring buffer (for shield deployment detection)
    if (hasDir) {
      const slot = this.recentHits[this.recentHead]!;
      this.recentHead = (this.recentHead + 1) % MAX_RECENT_HITS;
      slot.time = now;
      slot.yaw = yaw;
      slot.damage = dmg;
      slot.weakspot = weakspot;
      if (from) slot.from.copy(from);
      else if (enemy) slot.from.copy(enemy.position);
      else if (vehicle) slot.from.copy(vehicle.center);
    }

    // 2. Find or allocate matching entry in the threat table
    let record: ThreatRecord | null = null;
    if (enemy && enemy.alive) {
      record = this.findOrAlloc('enemy', enemy, null, 0);
    } else if (vehicle && vehicle.alive && !vehicle.retired) {
      record = this.findOrAlloc('vehicle', null, vehicle, 0);
    } else if (hasDir) {
      record = this.findOrAlloc('direction', null, null, yawToBucket(yaw));
    }
    if (!record) return null;

    const deltaScore = weakspot
      ? dmg * this.tuning.weakspotDamageWeight + this.tuning.weakspotHitBonus
      : dmg * this.tuning.armorDamageWeight + this.tuning.armorHitBonus;

    record.score += deltaScore;
    record.damage += dmg;
    if (weakspot) record.weakspotHits += 1;
    record.lastHitAt = now;
    if (subject) record.subject = subject;
    if (from) record.lastFrom.copy(from);
    else if (enemy) record.lastFrom.copy(enemy.position);
    else if (vehicle) record.lastFrom.copy(vehicle.center);

    return record;
  }

  /**
   * Decays all threat entries over `dt` and prunes dead/expired attackers.
   * Returns the subject of a grudge target that just died (so caller can bark `'revenge'`), or `null`.
   */
  update(dt: number, now: number): { revengeSubject: TiamatSubject | undefined; revengeTriggered: boolean } {
    let revengeTriggered = false;
    let revengeSubject: TiamatSubject | undefined = undefined;
    const decay = dt > 0 ? Math.exp(-dt / Math.max(0.5, this.tuning.decayTau)) : 1;

    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i]!;
      if (!e.active) continue;

      // Check whether a tracked entity just died
      const deadEntity =
        (e.kind === 'enemy' && (!e.enemy || !e.enemy.alive)) ||
        (e.kind === 'vehicle' && (!e.vehicle || !e.vehicle.alive || e.vehicle.retired));
      if (deadEntity) {
        if (this.grudge === e) {
          revengeTriggered = true;
          revengeSubject = e.subject;
          this.grudge = null;
        }
        e.active = false;
        e.enemy = null;
        e.vehicle = null;
        e.score = 0;
        continue;
      }

      e.score *= decay;
      e.damage *= decay;
      e.weakspotHits *= decay;

      const stale = now - e.lastHitAt > this.tuning.decayTau * 2.4;
      if (e.score < this.tuning.dropThreshold || stale) {
        if (this.grudge === e) this.grudge = null;
        e.active = false;
        e.enemy = null;
        e.vehicle = null;
        e.score = 0;
      }
    }

    return { revengeTriggered, revengeSubject };
  }

  /**
   * Returns the highest-scoring active threat above `grudgeThreshold` (or `null` if none).
   * If a new grudge is locked (different entity/bucket from previous), `switched` is true.
   */
  evaluateTopThreat(): { record: ThreatRecord | null; switched: boolean } {
    let best: ThreatRecord | null = null;
    let bestScore = this.tuning.grudgeThreshold;

    // Small hysteresis (15%) on current grudge so two equal gunners don't ping-pong every frame
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i]!;
      if (!e.active) continue;
      if (e.kind === 'enemy' && (!e.enemy || !e.enemy.alive)) continue;
      if (e.kind === 'vehicle' && (!e.vehicle || !e.vehicle.alive || e.vehicle.retired)) continue;
      const effective = e === this.grudge ? e.score * 1.15 : e.score;
      if (effective > bestScore) {
        bestScore = effective;
        best = e;
      }
    }

    const switched = best !== null && best !== this.grudge;
    if (best !== null) {
      this.grudge = best;
    }
    return { record: best, switched };
  }

  /** Returns the current top threat record (even if below grudgeThreshold) for UI/diagnostics/tests. */
  getCurrentGrudge(): ThreatRecord | null {
    if (!this.grudge || !this.grudge.active) return null;
    return this.grudge;
  }

  /**
   * Evaluates whether sustained directional fire from a single arc within `shieldWindow`
   * warrants raising the Siege Shield. Clusters recent hits within `±shieldArcHalfAngle`
   * around each recent hit's bearing and returns the densest threat arc.
   */
  evaluateDirectionalFire(now: number): ShieldThreatCheck {
    const cutoff = now - this.tuning.shieldWindow;
    const halfArc = this.tuning.shieldArcHalfAngle;
    let bestWeight = 0;
    let bestDamage = 0;
    let bestWeakHits = 0;
    let bestSin = 0;
    let bestCos = 0;
    let bestPosX = 0;
    let bestPosY = 0;
    let bestPosZ = 0;
    let bestPosWeight = 0;

    for (let i = 0; i < MAX_RECENT_HITS; i++) {
      const seed = this.recentHits[i]!;
      if (seed.time < cutoff) continue;

      let dmg = 0;
      let weak = 0;
      let s = 0;
      let c = 0;
      let px = 0;
      let py = 0;
      let pz = 0;
      let pw = 0;

      for (let j = 0; j < MAX_RECENT_HITS; j++) {
        const h = this.recentHits[j]!;
        if (h.time < cutoff) continue;
        if (Math.abs(wrapAngle(h.yaw - seed.yaw)) > halfArc) continue;
        dmg += h.damage;
        if (h.weakspot) weak += 1;
        const w = Math.max(1, h.damage) * (h.weakspot ? 1.8 : 1.0);
        s += Math.sin(h.yaw) * w;
        c += Math.cos(h.yaw) * w;
        px += h.from.x * w;
        py += h.from.y * w;
        pz += h.from.z * w;
        pw += w;
      }

      const rank = weak * 30 + dmg;
      if (rank > bestWeight) {
        bestWeight = rank;
        bestDamage = dmg;
        bestWeakHits = weak;
        bestSin = s;
        bestCos = c;
        bestPosX = px;
        bestPosY = py;
        bestPosZ = pz;
        bestPosWeight = pw;
      }
    }

    const out = this.shieldOut as {
      triggered: boolean;
      yaw: number;
      damage: number;
      weakspotHits: number;
      sourcePos: THREE.Vector3;
    };
    const triggered =
      bestWeakHits >= this.tuning.shieldWeakspotHits ||
      bestDamage >= this.tuning.shieldDamageThreshold;

    out.triggered = triggered;
    out.damage = bestDamage;
    out.weakspotHits = bestWeakHits;
    out.yaw = bestWeight > 0 ? Math.atan2(bestSin, bestCos) : 0;
    if (bestPosWeight > 0) {
      out.sourcePos.set(bestPosX / bestPosWeight, bestPosY / bestPosWeight, bestPosZ / bestPosWeight);
    } else {
      out.sourcePos.set(0, 0, 0);
    }
    return out;
  }

  /** Clears recent directional hits (e.g., when shield goes down on cooldown so it doesn't immediately re-trigger). */
  clearDirectionalWindow(): void {
    for (let i = 0; i < MAX_RECENT_HITS; i++) {
      this.recentHits[i]!.time = -999;
    }
  }

  private findOrAlloc(
    kind: ThreatEntityKind,
    enemy: Enemy | null,
    vehicle: Vehicle | null,
    dirBucket: number,
  ): ThreatRecord {
    let free: ThreatRecord | null = null;
    let lowest: ThreatRecord = this.entries[0]!;
    for (let i = 0; i < this.entries.length; i++) {
      const e = this.entries[i]!;
      if (e.active) {
        if (
          e.kind === kind &&
          ((kind === 'enemy' && e.enemy === enemy) ||
            (kind === 'vehicle' && e.vehicle === vehicle) ||
            (kind === 'direction' && e.dirBucket === dirBucket))
        ) {
          return e;
        }
        if (e.score < lowest.score) lowest = e;
      } else if (!free) {
        free = e;
      }
    }
    const target = free ?? lowest;
    if (this.grudge === target) this.grudge = null;
    target.active = true;
    target.kind = kind;
    target.enemy = enemy;
    target.vehicle = vehicle;
    target.dirBucket = dirBucket;
    target.subject = undefined;
    target.score = 0;
    target.damage = 0;
    target.weakspotHits = 0;
    target.lastHitAt = -999;
    return target;
  }
}
