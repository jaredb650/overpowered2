/**
 * Player habit detector for Overtime platoon tactics (section 2.4).
 *
 * Reads all nine `HABIT_READS` purely from observable combat events and soldier perceptions
 * (never inspecting bot identities), emits `overtime:fact` on state changes, and maintains
 * immediate counter-drill triggers (e.g. `wallShooting` emitted on the exact 3rd through-wall
 * hit with 0.0 s latency, `sonar` 5 m lateral shift trigger).
 */
import * as THREE from 'three';
import type { DamageInfo } from '../../../core/contracts';
import type { WeaponId } from '../../../core/gameplay';
import { isMelee } from '../../../weapons/melee/data';
import { HABIT_FACT, TACTICS, type ChatterFact, type HabitRead } from '../overtime/plan';
import type { PrecomputedRoom, RoomGraph } from './exits';

const MAX_WALL_TIMESTAMPS = 16;

export interface HabitEmitter {
  emitFact(fact: ChatterFact, on: boolean): void;
}

export class HabitTracker {
  private readonly active = new Set<HabitRead>();
  private readonly emittedFacts = new Set<ChatterFact>();

  // Wall-shooting ring buffer (zero alloc)
  private readonly wallHits = new Float64Array(MAX_WALL_TIMESTAMPS);
  private wallHitCount = 0;
  private wallHitHead = 0;
  wallShiftAt = -999;

  // Room / camping / route tracking
  private lastRoomId: string | null = null;
  private roomEnteredAt = 0;
  private roomTransitions = 0;
  private readonly exitUseCounts = new Map<number, number>();
  favouriteExit: number | null = null;

  // Range tracking (exponential moving average of engagement distance)
  private avgRange = 20;
  private rangeSamples = 0;

  // Sonar ping tracking
  sonarPingAt = -999;
  readonly sonarOrigin = new THREE.Vector3();

  // Explosives count
  private explosiveHits = 0;

  // Last observed player weapon/event timestamps
  private swordSeenAt = -999;
  private flamerSeenAt = -999;

  reset(): void {
    this.active.clear();
    this.emittedFacts.clear();
    this.wallHitCount = 0;
    this.wallHitHead = 0;
    this.wallShiftAt = -999;
    this.lastRoomId = null;
    this.roomEnteredAt = 0;
    this.roomTransitions = 0;
    this.exitUseCounts.clear();
    this.favouriteExit = null;
    this.avgRange = 20;
    this.rangeSamples = 0;
    this.sonarPingAt = -999;
    this.sonarOrigin.set(0, 0, 0);
    this.explosiveHits = 0;
    this.swordSeenAt = -999;
    this.flamerSeenAt = -999;
  }

  has(habit: HabitRead): boolean {
    return this.active.has(habit);
  }

  /** Highest-priority active habit for `overtime:scheme` reporting. */
  primaryHabit(): HabitRead | null {
    if (this.active.has('wallShooting')) return 'wallShooting';
    if (this.active.has('flamethrower')) return 'flamethrower';
    if (this.active.has('swordRush')) return 'swordRush';
    if (this.active.has('camping')) return 'camping';
    if (this.active.has('routes')) return 'routes';
    if (this.active.has('rangeLong')) return 'rangeLong';
    if (this.active.has('rangeClose')) return 'rangeClose';
    if (this.active.has('sonar')) return 'sonar';
    if (this.active.has('explosives')) return 'explosives';
    return null;
  }

  private setHabit(habit: HabitRead, on: boolean, emitter: HabitEmitter): void {
    const had = this.active.has(habit);
    if (had === on) return;
    if (on) this.active.add(habit);
    else this.active.delete(habit);
    const fact = HABIT_FACT[habit];
    if (fact) {
      const factOn = this.emittedFacts.has(fact);
      if (factOn !== on) {
        if (on) this.emittedFacts.add(fact);
        else this.emittedFacts.delete(fact);
        emitter.emitFact(fact, on);
      }
    }
  }

  /** Called immediately on `enemy:hit` and `enemy:killed` in Overtime. */
  onDamage(d: DamageInfo, shooterDist: number, now: number, emitter: HabitEmitter): void {
    if (Number.isFinite(shooterDist) && shooterDist > 0.5 && shooterDist < 180) {
      this.recordRange(shooterDist, emitter);
    }

    if (d.throughWall) {
      this.recordWallHit(now, emitter);
    }

    if (d.type === 'slash' || isMelee(d.source as WeaponId)) {
      this.swordSeenAt = now;
      this.setHabit('swordRush', true, emitter);
    }

    if (d.type === 'fire' || d.source === 'kiln' || d.source === 'flamethrower') {
      this.flamerSeenAt = now;
      this.setHabit('flamethrower', true, emitter);
    }

    if (d.type === 'explosive' || d.source === 'rocket' || d.source === 'launcher' || d.source === 'grenade') {
      this.explosiveHits++;
      if (this.explosiveHits >= 2) this.setHabit('explosives', true, emitter);
    }
  }

  /** Called on `weapon:fired` in Overtime. */
  onPlayerWeapon(weapon: WeaponId, now: number, emitter: HabitEmitter): void {
    if (isMelee(weapon)) {
      this.swordSeenAt = now;
      this.setHabit('swordRush', true, emitter);
    } else if (weapon === 'kiln') {
      this.flamerSeenAt = now;
      this.setHabit('flamethrower', true, emitter);
    } else if (weapon === 'sabot' || weapon === 'lance' || weapon === 'bodkin') {
      this.recordRange(38, emitter);
    } else if (weapon === 'shotgun' || weapon === 'deuce' || weapon === 'judge') {
      this.recordRange(10, emitter);
    }
  }

  /** Called when player activates sonar (`sonar:ping` / perk). */
  onSonarPing(at: THREE.Vector3, now: number, emitter: HabitEmitter): void {
    this.sonarPingAt = now;
    this.sonarOrigin.copy(at);
    this.setHabit('sonar', true, emitter);
  }

  /** True while soldiers should execute the immediate 5 m shift after a sonar ping. */
  sonarShiftActive(now: number): boolean {
    return now - this.sonarPingAt <= TACTICS.sonarShiftWithin;
  }

  private recordWallHit(now: number, emitter: HabitEmitter): void {
    this.wallHits[this.wallHitHead] = now;
    this.wallHitHead = (this.wallHitHead + 1) % MAX_WALL_TIMESTAMPS;
    if (this.wallHitCount < MAX_WALL_TIMESTAMPS) this.wallHitCount++;

    const cutoff = now - TACTICS.wallWindow;
    let recent = 0;
    for (let i = 0; i < this.wallHitCount; i++) {
      if (this.wallHits[i]! >= cutoff) recent++;
    }
    if (recent >= TACTICS.wallHits) {
      if (!this.active.has('wallShooting')) {
        this.wallShiftAt = now;
      }
      this.setHabit('wallShooting', true, emitter);
    }
  }

  private recordRange(dist: number, emitter: HabitEmitter): void {
    this.rangeSamples++;
    const alpha = this.rangeSamples <= 4 ? 0.45 : 0.2;
    this.avgRange += (dist - this.avgRange) * alpha;
    if (this.rangeSamples >= 3) {
      if (this.avgRange >= 27) {
        this.setHabit('rangeLong', true, emitter);
        this.setHabit('rangeClose', false, emitter);
      } else if (this.avgRange <= 13) {
        this.setHabit('rangeClose', true, emitter);
        this.setHabit('rangeLong', false, emitter);
      }
    }
  }

  /** Periodic zero-alloc update called from `platoon.think()` (every 2 s). */
  tick(
    now: number,
    playerPos: THREE.Vector3,
    room: PrecomputedRoom | null,
    graph: RoomGraph,
    stillFor: number,
    playerSpeed: number,
    currentWeapon: string | undefined,
    hasActiveHose: boolean,
    anySoldierSees: boolean,
    emitter: HabitEmitter,
  ): void {
    // Direct visual detection of sword or flamethrower when any soldier sees the player or hose is up
    if (hasActiveHose || currentWeapon === 'kiln') {
      if (hasActiveHose || anySoldierSees) {
        this.flamerSeenAt = now;
        this.setHabit('flamethrower', true, emitter);
      }
    }
    if (currentWeapon && isMelee(currentWeapon as WeaponId) && anySoldierSees) {
      this.swordSeenAt = now;
      this.setHabit('swordRush', true, emitter);
    }

    // Room transitions & favourite exit tracking
    const roomId = room?.id ?? null;
    if (roomId !== this.lastRoomId) {
      if (this.lastRoomId !== null) {
        this.roomTransitions++;
        // Find which exit of the previous room the player just stepped through
        for (let i = 0; i < graph.rooms.length; i++) {
          const prev = graph.rooms[i]!;
          if (prev.id !== this.lastRoomId || !prev.isIndoorRoom) continue;
          const ex = graph.nearestExitOf(prev, playerPos, 10.0);
          if (ex) {
            const count = (this.exitUseCounts.get(ex.index) ?? 0) + 1;
            this.exitUseCounts.set(ex.index, count);
            if (count >= 2) {
              this.favouriteExit = ex.index;
              this.setHabit('routes', true, emitter);
            }
          }
          break;
        }
      }
      this.lastRoomId = roomId;
      this.roomEnteredAt = now;
    }

    const inRoomFor = now - this.roomEnteredAt;
    if (stillFor >= 7 || (room?.isIndoorRoom && inRoomFor >= 14 && playerSpeed < 2.2)) {
      this.setHabit('camping', true, emitter);
      this.setHabit('routes', false, emitter);
    } else if (playerSpeed >= 5.0 || this.roomTransitions >= 2) {
      this.setHabit('routes', true, emitter);
      if (stillFor < 2) this.setHabit('camping', false, emitter);
    }

    // Decay stale melee/flamer reads only if weapon completely switched for > 45 s
    if (this.active.has('swordRush') && now - this.swordSeenAt > 45 && currentWeapon && !isMelee(currentWeapon as WeaponId)) {
      this.setHabit('swordRush', false, emitter);
    }
    if (this.active.has('flamethrower') && !hasActiveHose && now - this.flamerSeenAt > 45 && currentWeapon !== 'kiln') {
      this.setHabit('flamethrower', false, emitter);
    }
  }
}
