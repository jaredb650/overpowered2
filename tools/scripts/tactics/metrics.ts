/**
 * Telemetry collector for all Stage 2A tactics metrics (every entry in `TACTICS_TARGETS` plus
 * supplementary breakdown metrics from Section 2.4 of Endless Humans: Overtime).
 *
 * Stage 2B/2C hooks (`overtime:order`, `overtime:scheme`, `overtime:fact`, `outpost.platoon`,
 * `cover.isThin`) are safely observed when present and degrade cleanly to `0` / `null` at round 10.
 */
import * as THREE from 'three';
import type { Ctx } from '../../../src/core/contracts';
import type { KillEvent } from '../../../src/core/gameplay';
import { wrapAngle } from '../../../src/core/math';
import type { Enemy } from '../../../src/enemies/Enemy';
import type { EnemyManager } from '../../../src/enemies/EnemyManager';
import { soldierOf, type Outpost } from '../../../src/enemies/outpost';
import type { CommsLine } from '../../../src/enemies/outpost/events';
import { TACTICS } from '../../../src/enemies/outpost/overtime/plan';
import type { Soldier } from '../../../src/enemies/outpost/soldier';
import type { Door, OutpostSquad } from '../../../src/enemies/outpost/squad';
import type { Player } from '../../../src/player/Player';
import type { World } from '../../../src/world/World';
import type { BotName, TacticsMetrics } from './types';
import {
  findZoneByPlace,
  hasLineOfSight,
  isSpotThinCover,
  probeWallShot,
  roomAt,
  roomExits,
  type ExitDoor,
  type RoomInfo,
} from './world';

const SAMPLE_INTERVAL = 0.25;
const COVER_SPOT_RADIUS = 2.2;
const FLANK_RAD = (TACTICS.flankAngle * Math.PI) / 180;
const FIGHT_GAP_S = 6.0;
const FIGHT_WINDOW_S = 25.0;
const FIGHT_MIN_S = 20.0;
const FIGHT_MOVE_BREAK_M = 22.0;
const EXPOSED_MOVE_COOLDOWN_S = 1.5;
const COVER_FIRE_WINDOW_S = 2.2;
const ENTRY_GROUP_WINDOW_S = 3.5;
const ENTRY_GRENADE_WINDOW_S = 6.0;
const DOORWAY_DEATH_RADIUS_M = 2.8;
const AMBUSH_OPEN_WINDOW_S = 4.0;
const FIXED_RANGE_MIN_M = 10;
const FIXED_RANGE_MAX_M = 30;
const ORDER_WATCH_S = 15.0;
const ORDER_MOVE_THRESHOLD_M = 3.0;

const NON_SOLDIER_BULLET_SOURCES = new Set([
  'mortar',
  'grenade',
  'frag',
  'flashbang',
  'flash',
  'blast',
  'rocket',
  'juggernaut',
  'smoke',
  'mine',
  'tripwire',
  'claymore',
]);

const _eye = new THREE.Vector3();
const _doorEye = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _zoneCenter = new THREE.Vector3();

interface ActiveFight {
  startAt: number;
  lastFireAt: number;
  firstElement: string;
  firstShooterPos: THREE.Vector3;
  anchor: THREE.Vector3;
  flankedWithin25: boolean;
}

interface RoomEntryRecord {
  at: number;
  roomId: string;
  doorIndex: number;
  squadId: number;
  clean: boolean;
}

interface PendingAmbushWatch {
  exitAt: number;
  oldRoomId: string;
  exitDoor: ExitDoor;
  opened: boolean;
}

interface PendingOrderWatch {
  issuedAt: number;
  movesAt: number;
  squadName: string;
  place: string;
  targetZoneCenter: THREE.Vector3;
  startDist: number;
  movedToward: boolean;
  leadOk: boolean;
  resolved: boolean;
}

interface SquadThinkProbe {
  lastThinkMs?: number;
  meanThinkMs?: number;
  ticks?: number;
  leaderDownAt?: number;
  openExit?: number | null;
}

export interface CollectorConfig {
  ctx: Ctx;
  world: World;
  player: Player;
  manager: EnemyManager;
  outpost: Outpost;
  bot: BotName;
  doors: readonly { index: number; door: Door }[];
  duration: number;
  baselineSwordKpm?: number;
  baselineDamagePerManMin?: number;
  measureThinkMs?: boolean;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) * 0.5;
}

export class TacticsCollector {
  private readonly unsubs: (() => void)[] = [];
  private sampleClock = 0;

  // Exposed-move tracking
  private readonly lastExposedMoveAt = new Map<number, number>();
  private exposedMovesCount = 0;
  private coveredMovesCount = 0;

  // Flank fight tracking
  private activeFight: ActiveFight | null = null;
  private fights20s = 0;
  private flankSuccesses = 0;
  private readonly lastSeenFiredAt = new Map<number, number>();

  // Unseen damage & fixed-range damage
  private totalDamageTaken = 0;
  private unseenDamageTaken = 0;
  private soldierBulletDamage = 0;
  private fixedRangeBulletDamage = 0;
  private activeManSeconds = 0;
  private fixedRangeManSeconds = 0;

  // Room contact & exits-shut tracking
  private currentRoom: RoomInfo | null = null;
  private currentRoomExits: ExitDoor[] = [];
  private roomContactAt: number | null = null;
  private roomExitsShutRecorded = false;
  private roomContactsCount = 0;
  private readonly exitsShutTimes: number[] = [];
  private lastExitBlocked = new Map<number, boolean>();

  // Herding & ambush-opens tracking
  private pressuredOpenWayExits = 0;
  private herdedExitsCount = 0;
  private ambushOpenedCount = 0;
  private readonly ambushWatches: PendingAmbushWatch[] = [];
  private lastPressureAt = -99;

  // Ambushes set & sprung
  private ambushesSet = 0;
  private ambushesSprung = 0;
  private readonly squadWasAmbushing = new Map<number, boolean>();
  private readonly lastAmbushSetAt = new Map<string, number>();
  private readonly lastAmbushSprungAt = new Map<string, number>();

  // Cover time within 40 m
  private readonly outOfCoverRunS = new Map<number, number>();
  private coverTimeSamples = 0;
  private nearPlayerManSamples = 0;

  // Room entries & doorway deaths
  private readonly soldierPrevInPlayerRoom = new Map<number, boolean>();
  private readonly recentGrenadeRoomAt = new Map<string, number>();
  private readonly recentEntries: RoomEntryRecord[] = [];
  private roomEntriesCount = 0;
  private cleanEntriesCount = 0;
  private doorwayKillsCount = 0;

  // Wall-shooting metrics
  private readonly throughThinTimestamps: number[] = [];
  private wallTriggerAtS: number | null = null;
  private thinCoverInSamples = 0;
  private thinCoverTotalSamples = 0;
  private wallCallLatencyS: number | null = null;
  private firstContactAtS: number | null = null;

  // Sword metrics
  private swordKills = 0;
  private swordLoneKillsCount = 0;

  // Flamer metrics
  private flamerNearSamples = 0;
  private flamerTotalSamples = 0;
  private flamerDoorwayStacks = 0;
  private readonly lastDoorStackAt = new Map<string, number>();

  // Radio honesty (Stage 2C hooks)
  private ordersCount = 0;
  private ordersLeadCount = 0;
  private ordersFalse = 0;
  private leaderlessOrders = 0;
  private platoonLeaderDeaths = 0;
  private platoonLeaderDownAt = -999;
  private readonly orderWatches: PendingOrderWatch[] = [];

  // Diagnostics
  private playerKills = 0;
  private playerDeaths = 0;
  private grenadesThrown = 0;
  private flashesThrown = 0;
  private smokePops = 0;
  private nanMen = 0;
  private nanPlayer = 0;
  private lastSmokeCount = 0;
  private combatS = 0;
  private thinkMsSum = 0;
  private platoonThinkTicks = 0;
  private lastPlatoonTicks = 0;

  constructor(private readonly cfg: CollectorConfig) {
    this.bindEvents();
  }

  private bindEvents(): void {
    const { ctx } = this.cfg;

    this.unsubs.push(
      ctx.events.on('enemy:killed', (ev: KillEvent) => {
        this.onEnemyKilled(ev);
      }),
    );

    this.unsubs.push(
      ctx.events.on('comms:line', (line: CommsLine) => {
        this.onCommsLine(line);
      }),
    );

    this.unsubs.push(
      ctx.events.on('squad:drill', ev => {
        if ((ev.drill === 'lieInWait' || ev.drill === 'setAmbush') && ev.done) {
          this.recordAmbushSprung(ev.squad, this.now());
        }
      }),
    );

    this.unsubs.push(
      ctx.events.on('overtime:order', ev => {
        this.onPlatoonOrder(ev);
      }),
    );

    this.unsubs.push(
      ctx.events.on('overtime:scheme', ev => {
        if (ev.on && ev.scheme === 'lAmbush') {
          this.recordAmbushSet(`scheme:${ev.target ?? 'solo'}`, this.now());
        }
      }),
    );

    this.unsubs.push(
      ctx.events.on('overtime:fact', ev => {
        const t = this.now();
        if (ev.fact === 'wallShooting' && ev.on && this.wallTriggerAtS !== null && this.wallCallLatencyS === null) {
          this.wallCallLatencyS = Math.max(0, t - this.wallTriggerAtS);
        }
        if (ev.fact === 'platoonLeaderDown' && ev.on) {
          this.platoonLeaderDownAt = t;
          this.platoonLeaderDeaths++;
        }
      }),
    );
  }

  dispose(): void {
    for (const u of this.unsubs) u();
    this.unsubs.length = 0;
  }

  private now(): number {
    return this.cfg.ctx.time.elapsed;
  }

  /** Called by runner when an enemy projectile/ray hits the player. */
  recordPlayerDamage(amount: number, source: string, from: THREE.Vector3, now: number): void {
    this.lastPressureAt = now;
    if (this.firstContactAtS === null) this.firstContactAtS = now;

    // Filter out non-soldier weapons (Commander Juggernaut mortar/cannon) from soldier tactics damage.
    const isSoldierWeapon = !NON_SOLDIER_BULLET_SOURCES.has(source);
    if (isSoldierWeapon) {
      this.totalDamageTaken += amount;
      _dir.subVectors(from, this.cfg.player.position).setY(0);
      const len = _dir.length();
      if (len > 1e-4) {
        _dir.multiplyScalar(1 / len);
        if (_dir.dot(this.cfg.player.forward) < 0.3) {
          this.unseenDamageTaken += amount;
        }
      }
      this.soldierBulletDamage += amount;
      const dist = from.distanceTo(this.cfg.player.position);
      if (dist >= FIXED_RANGE_MIN_M && dist <= FIXED_RANGE_MAX_M) {
        this.fixedRangeBulletDamage += amount;
      }
    }
  }

  /** Called by runner on a bullet near-miss (< 3 m). */
  recordNearMiss(now: number): void {
    this.lastPressureAt = now;
  }

  /** Called by runner when the virtual player health pool drops to 0. */
  recordPlayerDeath(): void {
    this.playerDeaths++;
  }

  /** Called by runner when an enemy throws a grenade or flashbang. */
  recordEnemyGrenade(kind: 'frag' | 'flash', targetPos: THREE.Vector3, now: number): void {
    if (kind === 'flash') this.flashesThrown++;
    else this.grenadesThrown++;
    const r = roomAt(this.cfg.world, targetPos);
    if (r) this.recentGrenadeRoomAt.set(r.id, now);
    if (this.currentRoom && targetPos.distanceTo(this.cfg.player.position) < 12) {
      this.recentGrenadeRoomAt.set(this.currentRoom.id, now);
    }
  }

  /** Called by runner when an enemy fires a weapon (ray or projectile) from `from`. */
  recordEnemyShot(from: THREE.Vector3, source: string, now: number): void {
    if (NON_SOLDIER_BULLET_SOURCES.has(source)) return;
    if (this.firstContactAtS === null) this.firstContactAtS = now;

    // Match nearest fighting soldier to `from` to identify element & squad for flank/ambush tracking.
    let shooter: Soldier | null = null;
    let bestD2 = 9; // within 3 m of muzzle
    for (const s of this.cfg.outpost.soldiers) {
      if (!s.fighting) continue;
      const d2 = s.e.position.distanceToSquared(from);
      if (d2 < bestD2) {
        bestD2 = d2;
        shooter = s;
      }
    }
    if (!shooter) return;

    this.onSoldierFired(shooter, now);
  }

  /** Called by the `wallshoot` bot when a shot lands through thin cover. */
  recordThroughThinHit(now: number): void {
    this.throughThinTimestamps.push(now);
    if (this.wallTriggerAtS === null) {
      const windowStart = now - TACTICS.wallWindow;
      let count = 0;
      for (let i = this.throughThinTimestamps.length - 1; i >= 0; i--) {
        if (this.throughThinTimestamps[i]! >= windowStart) count++;
        else break;
      }
      if (count >= TACTICS.wallHits) {
        this.wallTriggerAtS = now;
      }
    }
  }

  isUnderPressure(now: number): boolean {
    return now - this.lastPressureAt <= 3.5;
  }

  recordNanMan(): void {
    this.nanMen++;
  }

  recordNanPlayer(): void {
    this.nanPlayer++;
  }

  /** Per-frame update (dt = fixed step). */
  tick(dt: number, now: number): void {
    const { outpost, player } = this.cfg;

    // Accumulate active soldier-seconds (overall and fixed range 10..30 m) every physics step.
    let fightingCount = 0;
    let fixedRangeCount = 0;
    for (const s of outpost.soldiers) {
      if (!s.fighting) continue;
      fightingCount++;
      const d = s.e.position.distanceTo(player.position);
      if (d >= FIXED_RANGE_MIN_M && d <= FIXED_RANGE_MAX_M) fixedRangeCount++;

      // Catch any soldier shots via `firedAt` advancing (backup in case a shot didn't pass muzzle coords).
      const prevFired = this.lastSeenFiredAt.get(s.e.uid) ?? -99;
      if (s.firedAt > prevFired + 0.01) {
        this.lastSeenFiredAt.set(s.e.uid, s.firedAt);
        this.onSoldierFired(s, now);
      }
    }
    if (fightingCount > 0) this.combatS += dt;
    this.activeManSeconds += fightingCount * dt;
    this.fixedRangeManSeconds += fixedRangeCount * dt;

    // Optional Stage 2C platoon think time hook
    this.pollPlatoonHook();

    // Sample slower spatial metrics every 0.25 s.
    this.sampleClock += dt;
    if (this.sampleClock >= SAMPLE_INTERVAL) {
      const step = this.sampleClock;
      this.sampleClock = 0;
      this.sample(step, now);
    }
  }

  private pollPlatoonHook(): void {
    const ext = this.cfg.outpost as unknown as { platoon?: SquadThinkProbe };
    const p = ext.platoon;
    if (!p) return;
    if (typeof p.leaderDownAt === 'number' && p.leaderDownAt > this.platoonLeaderDownAt) {
      this.platoonLeaderDownAt = p.leaderDownAt;
    }
    if (!this.cfg.measureThinkMs) return;
    if (typeof p.ticks === 'number' && p.ticks > this.lastPlatoonTicks) {
      const delta = p.ticks - this.lastPlatoonTicks;
      this.lastPlatoonTicks = p.ticks;
      if (typeof p.lastThinkMs === 'number' && Number.isFinite(p.lastThinkMs)) {
        this.thinkMsSum += p.lastThinkMs * delta;
        this.platoonThinkTicks += delta;
      }
    }
  }

  private onSoldierFired(s: Soldier, now: number): void {
    const { player } = this.cfg;
    const elem = `${s.squad.id}:${s.team}`;

    if (!this.activeFight) {
      this.activeFight = {
        startAt: now,
        lastFireAt: now,
        firstElement: elem,
        firstShooterPos: s.e.position.clone(),
        anchor: player.position.clone(),
        flankedWithin25: false,
      };
    } else {
      const f = this.activeFight;
      if (elem === f.firstElement) {
        f.firstShooterPos.copy(s.e.position);
      } else if (now - f.startAt <= FIGHT_WINDOW_S) {
        const firstBearing = Math.atan2(
          f.firstShooterPos.x - player.position.x,
          f.firstShooterPos.z - player.position.z,
        );
        const secondBearing = Math.atan2(
          s.e.position.x - player.position.x,
          s.e.position.z - player.position.z,
        );
        const diff = Math.abs(wrapAngle(secondBearing - firstBearing));
        if (diff >= FLANK_RAD) f.flankedWithin25 = true;
      }
      f.lastFireAt = now;
    }

    // Check pending ambush watches after herded exits
    for (const w of this.ambushWatches) {
      if (w.opened || now - w.exitAt > AMBUSH_OPEN_WINDOW_S) continue;
      // An enemy waiting outside the old room within 24 m of the exit opening fire
      const dExit = Math.hypot(s.e.position.x - w.exitDoor.door.x, s.e.position.z - w.exitDoor.door.z);
      const shooterRoom = roomAt(this.cfg.world, s.e.position);
      const outsideOldRoom = !shooterRoom || shooterRoom.id !== w.oldRoomId;
      if (outsideOldRoom && dExit <= 24) {
        const side = (s.e.position.x - w.exitDoor.door.x) * w.exitDoor.outX +
          (s.e.position.z - w.exitDoor.door.z) * w.exitDoor.outZ;
        if (side >= -1.5 || s.squad.mode === 'ambush' || s.squad.lastDrill === 'lieInWait') {
          w.opened = true;
          this.ambushOpenedCount++;
        }
      }
    }
  }

  private closeActiveFight(endAt: number): void {
    const f = this.activeFight;
    if (!f) return;
    const dur = endAt - f.startAt;
    if (dur >= FIGHT_MIN_S) {
      this.fights20s++;
      if (f.flankedWithin25) this.flankSuccesses++;
    }
    this.activeFight = null;
  }

  private sample(dt: number, now: number): void {
    const { world, player, outpost, ctx, doors, bot } = this.cfg;
    const soldiers = outpost.soldiers;

    // 1. Smoke pops
    const smokeUp = outpost.commander.smoke.standing.length;
    if (smokeUp > this.lastSmokeCount) {
      this.smokePops += smokeUp - this.lastSmokeCount;
    }
    this.lastSmokeCount = smokeUp;

    // 2. Fight window closing check
    if (this.activeFight) {
      const f = this.activeFight;
      const idle = now - f.lastFireAt >= FIGHT_GAP_S;
      const moved = player.position.distanceTo(f.anchor) >= FIGHT_MOVE_BREAK_M;
      const maxed = now - f.startAt >= FIGHT_WINDOW_S;
      if (idle || moved || maxed) {
        this.closeActiveFight(idle ? f.lastFireAt : now);
      }
    }

    // 3. Exposed moves & cover time & flamer proximity
    for (const s of soldiers) {
      if (!s.fighting) continue;
      const e = s.e;
      const distToPlayer = e.position.distanceTo(player.position);
      const uid = e.uid;

      // Flamer proximity (all fighting men)
      if (bot === 'flamer') {
        this.flamerTotalSamples++;
        if (distToPlayer <= TACTICS.flamerKeep) this.flamerNearSamples++;
      }

      // Cover time within 40 m
      if (distToPlayer <= 40) {
        this.nearPlayerManSamples++;
        const atCover = s.spot !== null && e.position.distanceTo(s.spot.position) <= COVER_SPOT_RADIUS;
        if (atCover) {
          this.outOfCoverRunS.set(uid, 0);
          this.coverTimeSamples++;
        } else {
          const runS = (this.outOfCoverRunS.get(uid) ?? 0) + dt;
          this.outOfCoverRunS.set(uid, runS);
          const isMoving = s.task === 'move' || s.squad.mode === 'rush' || Math.hypot(e.velocity.x, e.velocity.z) > 1.0;
          if (isMoving && runS <= TACTICS.rushMax) {
            this.coverTimeSamples++;
          }
        }
      }

      // Exposed moves across player-visible ground (within 55 m)
      const moving = s.task === 'move' || Math.hypot(e.velocity.x, e.velocity.z) > 1.2;
      if (moving && distToPlayer <= 55 && distToPlayer >= 2) {
        _eye.set(e.position.x, e.position.y + 1.35, e.position.z);
        if (hasLineOfSight(ctx.physics, player.eye, _eye, 55)) {
          const prevExp = this.lastExposedMoveAt.get(uid) ?? -99;
          this.lastExposedMoveAt.set(uid, now);
          if (now - prevExp > EXPOSED_MOVE_COOLDOWN_S) {
            this.exposedMovesCount++;
            const smokeBlocks = outpost.commander.smoke.blocks(player.eye, _eye);
            let otherFiring = false;
            if (!smokeBlocks) {
              for (const o of soldiers) {
                if (!o.fighting || o === s) continue;
                const differentElement = o.squad !== s.squad || o.team !== s.team;
                if (differentElement && now - o.firedAt <= COVER_FIRE_WINDOW_S) {
                  otherFiring = true;
                  break;
                }
              }
            }
            if (smokeBlocks || otherFiring) {
              this.coveredMovesCount++;
            }
          }
        }
      }
    }

    // 4. Room transitions, exits-shut, herding, room entries
    this.sampleRoomsAndEntries(now);

    // 5. Squad ambush state transitions & flamer doorway stacks
    for (const sq of outpost.squads) {
      const ambushing = sq.mode === 'ambush' || sq.drill === 'setAmbush' || sq.drill === 'lieInWait';
      const was = this.squadWasAmbushing.get(sq.id) ?? false;
      if (ambushing && !was) {
        this.recordAmbushSet(sq.name, now);
      } else if (!ambushing && was) {
        // Check if squad transitioned out of ambush by firing on the player nearby
        const fired = sq.members.some(m => m.fighting && now - m.firedAt <= 1.0 && m.e.position.distanceTo(player.position) <= 22);
        if (fired) this.recordAmbushSprung(sq.name, now);
      }
      this.squadWasAmbushing.set(sq.id, ambushing);

      // Flamer doorway stack detection within 14 m
      if (bot === 'flamer' && sq.mode === 'stack') {
        const fighters = sq.members.filter(m => m.fighting);
        if (fighters.length >= 2) {
          let cx = 0;
          let cz = 0;
          for (const m of fighters) {
            cx += m.e.position.x;
            cz += m.e.position.z;
          }
          cx /= fighters.length;
          cz /= fighters.length;
          // Find nearest doorway within 5 m of stack centroid and within 14 m of player
          for (const entry of doors) {
            const dStack = Math.hypot(entry.door.x - cx, entry.door.z - cz);
            const dPlayer = Math.hypot(entry.door.x - player.position.x, entry.door.z - player.position.z);
            if (dStack <= 5.0 && dPlayer <= TACTICS.flamerDoorway) {
              const key = `${sq.id}:${entry.index}`;
              const last = this.lastDoorStackAt.get(key) ?? -99;
              if (now - last > 6.0) {
                this.flamerDoorwayStacks++;
              }
              this.lastDoorStackAt.set(key, now);
              break;
            }
          }
        }
      }
    }

    // 6. Wall-shooting thin-cover occupancy from trigger + 10 s onward
    if (this.wallTriggerAtS !== null && now >= this.wallTriggerAtS + 10.0) {
      for (const s of soldiers) {
        if (!s.fighting || !s.spot) continue;
        if (s.e.position.distanceTo(player.position) > 40) continue;
        if (s.e.position.distanceTo(s.spot.position) > 2.4) continue;
        this.thinCoverTotalSamples++;
        const spotThin = isSpotThinCover(ctx.physics, outpost.cover, s.spot, player.position);
        const wallThin = !spotThin && probeWallShot(ctx.physics, player.eye, s.e.center).isThin;
        if (spotThin || wallThin) {
          this.thinCoverInSamples++;
        }
      }
    }

    // 7. Radio order follow-through check (Stage 2C)
    this.checkOrderWatches(now);

    // Prune expired ambush watches
    for (let i = this.ambushWatches.length - 1; i >= 0; i--) {
      if (now - this.ambushWatches[i]!.exitAt > AMBUSH_OPEN_WINDOW_S + 0.5) {
        this.ambushWatches.splice(i, 1);
      }
    }
  }

  private sampleRoomsAndEntries(now: number): void {
    const { world, player, outpost, ctx, doors } = this.cfg;
    const room = roomAt(world, player.position);
    const prevRoom = this.currentRoom;

    // Detect player leaving an indoor room -> check herding metric & record censored unshut contacts
    if (prevRoom && prevRoom.isIndoorRoom && (!room || room.id !== prevRoom.id)) {
      if (this.currentRoomExits.length >= 2) {
        // Right-censored containment failure: stayed >= 15 s under contact and exits never all shut.
        if (this.roomContactAt !== null && !this.roomExitsShutRecorded && now - this.roomContactAt >= 15.0) {
          this.exitsShutTimes.push(this.cfg.duration);
        }

        if (this.isUnderPressure(now)) {
          const platoonExt = outpost as unknown as { platoon?: SquadThinkProbe };
          const explicitOpen =
            typeof platoonExt.platoon?.openExit === 'number' ? platoonExt.platoon.openExit : null;

          let blockedCount = 0;
          let openCount = 0;
          let soleOpenExit: ExitDoor | null = null;
          for (const ex of this.currentRoomExits) {
            const b = this.lastExitBlocked.get(ex.index) ?? false;
            if (b) blockedCount++;
            else {
              openCount++;
              soleOpenExit = ex;
            }
          }

          // Herding opportunity: Stage 2C explicitly designated an open exit, OR all-but-one exits
          // are blocked/under fire (matching Section 2.4: "blocks all but one", ~33% baseline chance).
          const targetOpenIndex =
            explicitOpen !== null ? explicitOpen : blockedCount >= 1 && openCount === 1 ? soleOpenExit!.index : null;

          if (targetOpenIndex !== null) {
            let bestEx: ExitDoor | null = null;
            let bestD = Infinity;
            for (const ex of this.currentRoomExits) {
              const d = Math.hypot(ex.door.x - player.position.x, ex.door.z - player.position.z);
              if (d < bestD) {
                bestD = d;
                bestEx = ex;
              }
            }
            if (bestEx && bestD <= 9.0) {
              this.pressuredOpenWayExits++;
              if (bestEx.index === targetOpenIndex) {
                this.herdedExitsCount++;
                this.ambushWatches.push({
                  exitAt: now,
                  oldRoomId: prevRoom.id,
                  exitDoor: bestEx,
                  opened: false,
                });
              }
            }
          }
        }
      }

      // Reset room tracking for the new room
      this.roomContactAt = null;
      this.roomExitsShutRecorded = false;
      this.lastExitBlocked.clear();
      this.soldierPrevInPlayerRoom.clear();
    }

    if (!prevRoom || !room || prevRoom.id !== room.id) {
      this.currentRoom = room;
      this.currentRoomExits = room && room.isIndoorRoom ? roomExits(room, doors) : [];
    }

    if (!this.currentRoom || !this.currentRoom.isIndoorRoom) return;

    const r = this.currentRoom;
    const exits = this.currentRoomExits;
    const soldiers = outpost.soldiers;

    // Check first contact in this room (only track exits-shut on multi-exit indoor rooms)
    if (this.roomContactAt === null) {
      for (const s of soldiers) {
        if (!s.fighting) continue;
        if (s.sees || now - s.firedAt <= 1.0) {
          this.roomContactAt = now;
          if (exits.length >= 2) this.roomContactsCount++;
          if (this.firstContactAtS === null) this.firstContactAtS = now;
          break;
        }
      }
    }

    // Evaluate exit coverage (blocked or under fire) for multi-exit rooms
    if (exits.length >= 2) {
      let allBlocked = true;
      for (const ex of exits) {
        const blocked = this.isExitBlockedOrUnderFire(ex, soldiers, now);
        this.lastExitBlocked.set(ex.index, blocked);
        if (!blocked) allBlocked = false;
      }
      if (this.roomContactAt !== null && !this.roomExitsShutRecorded && allBlocked) {
        this.roomExitsShutRecorded = true;
        this.exitsShutTimes.push(Math.max(0, now - this.roomContactAt));
      }
    }

    // Detect enemy room entries into the player's current room
    for (const s of soldiers) {
      if (!s.fighting) continue;
      const inRoom = r.bounds.containsPoint(s.e.position);
      const wasIn = this.soldierPrevInPlayerRoom.get(s.e.uid);
      this.soldierPrevInPlayerRoom.set(s.e.uid, inRoom);
      if (wasIn === false && inRoom && exits.length > 0) {
        // Find which doorway he entered through
        let bestDoor = exits[0]!;
        let bestD = Infinity;
        for (const ex of exits) {
          const d = Math.hypot(ex.door.x - s.e.position.x, ex.door.z - s.e.position.z);
          if (d < bestD) {
            bestD = d;
            bestDoor = ex;
          }
        }
        if (bestD <= 5.5) {
          this.recordRoomEntry(r.id, bestDoor.index, s.squad.id, now);
        }
      }
    }

    // Prune old entries
    while (this.recentEntries.length > 0 && now - this.recentEntries[0]!.at > 10) {
      this.recentEntries.shift();
    }
    void ctx;
  }

  private isExitBlockedOrUnderFire(ex: ExitDoor, soldiers: readonly Soldier[], now: number): boolean {
    const { physics } = this.cfg.ctx;
    const dx = ex.door.x;
    const dz = ex.door.z;
    _doorEye.set(dx, this.cfg.player.position.y + 1.2, dz);

    for (const s of soldiers) {
      if (!s.fighting) continue;
      const dist = Math.hypot(s.e.position.x - dx, s.e.position.z - dz);
      // Physically blocking the doorway threshold
      if (dist <= 3.0) return true;
      // Holding/firing on the exit from outside the room
      if (dist <= 16.0) {
        const outsideDot = (s.e.position.x - dx) * ex.outX + (s.e.position.z - dz) * ex.outZ;
        if (outsideDot >= 0.25) {
          const covering =
            now - s.firedAt <= 2.5 || s.suppressing || s.squad.mode === 'ambush' || s.squad.mode === 'stack';
          if (covering) {
            _eye.set(s.e.position.x, s.e.position.y + 1.4, s.e.position.z);
            if (hasLineOfSight(physics, _eye, _doorEye, 17.0)) return true;
          }
        }
      }
    }
    return false;
  }

  private recordRoomEntry(roomId: string, doorIndex: number, squadId: number, now: number): void {
    // Group men of the same squad entering the same door within 3.5 s into a single entry event.
    for (let i = this.recentEntries.length - 1; i >= 0; i--) {
      const prev = this.recentEntries[i]!;
      if (prev.roomId === roomId && prev.doorIndex === doorIndex && prev.squadId === squadId && now - prev.at <= ENTRY_GROUP_WINDOW_S) {
        return;
      }
    }

    const grenadeRecent = now - (this.recentGrenadeRoomAt.get(roomId) ?? -99) <= ENTRY_GRENADE_WINDOW_S;
    let twoDoor = false;
    for (let i = this.recentEntries.length - 1; i >= 0; i--) {
      const prev = this.recentEntries[i]!;
      if (prev.roomId === roomId && prev.doorIndex !== doorIndex && now - prev.at <= TACTICS.twoDoorWindow) {
        twoDoor = true;
        if (!prev.clean) {
          prev.clean = true;
          this.cleanEntriesCount++;
        }
      }
    }

    const clean = grenadeRecent || twoDoor;
    this.recentEntries.push({ at: now, roomId, doorIndex, squadId, clean });
    this.roomEntriesCount++;
    if (clean) this.cleanEntriesCount++;
  }

  private onEnemyKilled(ev: KillEvent): void {
    const enemy = ev.enemy as Enemy;
    const s = soldierOf(enemy);
    if (!s) return;
    this.playerKills++;

    // Doorway death check: killed near any exit door of the player's current room
    if (this.currentRoom && this.currentRoom.isIndoorRoom && this.currentRoomExits.length > 0) {
      for (const ex of this.currentRoomExits) {
        const d = Math.hypot(enemy.position.x - ex.door.x, enemy.position.z - ex.door.z);
        if (d <= DOORWAY_DEATH_RADIUS_M) {
          this.doorwayKillsCount++;
          break;
        }
      }
    }

    // Sword lone-kill check
    if (this.cfg.bot === 'sword' || ev.damage.source === 'sword' || ev.damage.type === 'slash') {
      this.swordKills++;
      let hasAllyNearby = false;
      for (const other of this.cfg.outpost.soldiers) {
        if (other === s || !other.fighting) continue;
        if (other.e.position.distanceTo(enemy.position) <= TACTICS.swordPairWithin) {
          hasAllyNearby = true;
          break;
        }
      }
      if (!hasAllyNearby) this.swordLoneKillsCount++;
    }
  }

  private onCommsLine(line: CommsLine): void {
    const t = this.now();
    if (line.kind === 'ambushSet') {
      this.recordAmbushSet(line.squad, t);
    } else if (line.kind === 'spring') {
      this.recordAmbushSprung(line.squad, t);
    }
    if (this.wallTriggerAtS !== null && this.wallCallLatencyS === null && line.why) {
      const w = line.why.toLowerCase();
      if (w.includes('wallshoot') || w.includes('wall_shoot') || w.includes('thincover')) {
        this.wallCallLatencyS = Math.max(0, t - this.wallTriggerAtS);
      }
    }
  }

  private recordAmbushSet(key: string, now: number): void {
    const last = this.lastAmbushSetAt.get(key) ?? -99;
    if (now - last < 15.0) return;
    this.lastAmbushSetAt.set(key, now);
    this.ambushesSet++;
  }

  private recordAmbushSprung(key: string, now: number): void {
    const last = this.lastAmbushSprungAt.get(key) ?? -99;
    if (now - last < 15.0) return;
    this.lastAmbushSprungAt.set(key, now);
    this.ambushesSprung++;
  }

  private onPlatoonOrder(ev: {
    squad: string;
    task: string;
    scheme: string;
    place: string | null;
    target: string | null;
    by: string;
    movesAt: number;
  }): void {
    const now = this.now();
    this.ordersCount++;
    const leadOk = ev.movesAt - now >= TACTICS.orderLead - 1e-3;
    if (leadOk) this.ordersLeadCount++;

    if (now - this.platoonLeaderDownAt < TACTICS.leaderlessFor) {
      this.leaderlessOrders++;
    }

    if (ev.task === 'ambushLong') {
      this.recordAmbushSet(ev.squad, now);
    }

    // Supersede any unresolved watch on the same squad
    for (const w of this.orderWatches) {
      if (!w.resolved && w.squadName === ev.squad) {
        w.resolved = true;
      }
    }

    if (ev.place) {
      const zone = findZoneByPlace(this.cfg.world.zones, ev.place);
      const sq = this.findSquad(ev.squad);
      if (zone && sq) {
        const center = zone.bounds.getCenter(new THREE.Vector3());
        const centroid = this.squadCentroid(sq);
        if (centroid) {
          const startDist = centroid.distanceTo(center);
          this.orderWatches.push({
            issuedAt: now,
            movesAt: ev.movesAt,
            squadName: ev.squad,
            place: ev.place,
            targetZoneCenter: center,
            startDist,
            movedToward: startDist < 8.0,
            leadOk,
            resolved: false,
          });
        }
      }
    }
  }

  private findSquad(name: string): OutpostSquad | null {
    for (const sq of this.cfg.outpost.squads) {
      if (sq.name === name) return sq;
    }
    return null;
  }

  private squadCentroid(sq: OutpostSquad): THREE.Vector3 | null {
    let x = 0;
    let y = 0;
    let z = 0;
    let n = 0;
    for (const m of sq.members) {
      if (!m.fighting) continue;
      x += m.e.position.x;
      y += m.e.position.y;
      z += m.e.position.z;
      n++;
    }
    if (n === 0) return null;
    return _zoneCenter.set(x / n, y / n, z / n).clone();
  }

  private checkOrderWatches(now: number): void {
    for (const w of this.orderWatches) {
      if (w.resolved) continue;
      const sq = this.findSquad(w.squadName);
      if (!sq) {
        w.resolved = true;
        continue;
      }
      const c = this.squadCentroid(sq);
      if (!c) {
        // Squad wiped before executing — not a phantom order.
        w.resolved = true;
        continue;
      }
      const d = c.distanceTo(w.targetZoneCenter);
      if (d <= w.startDist - ORDER_MOVE_THRESHOLD_M || d < 8.0) {
        w.movedToward = true;
        w.resolved = true;
      } else if (now - w.issuedAt >= ORDER_WATCH_S) {
        if (!w.movedToward) this.ordersFalse++;
        w.resolved = true;
      }
    }
  }

  /** Finalizes any open windows and returns the full `TacticsMetrics` snapshot. */
  finalize(elapsedS: number): TacticsMetrics {
    this.closeActiveFight(elapsedS);
    if (
      this.currentRoom &&
      this.currentRoom.isIndoorRoom &&
      this.currentRoomExits.length >= 2 &&
      this.roomContactAt !== null &&
      !this.roomExitsShutRecorded &&
      elapsedS - this.roomContactAt >= 15.0
    ) {
      this.exitsShutTimes.push(this.cfg.duration);
    }

    const { bot, baselineSwordKpm, baselineDamagePerManMin } = this.cfg;

    const coveredMoves = this.exposedMovesCount > 0 ? this.coveredMovesCount / this.exposedMovesCount : null;
    const flankRate = this.fights20s > 0 ? this.flankSuccesses / this.fights20s : null;
    const flankStrafer = bot === 'strafe' ? flankRate : null;
    const flankCamper = bot === 'camp' ? flankRate : null;
    const unseenDamage = this.totalDamageTaken > 0 ? this.unseenDamageTaken / this.totalDamageTaken : null;
    const exitsShutMedianS = median(this.exitsShutTimes);
    const herdedOut = this.pressuredOpenWayExits > 0 ? this.herdedExitsCount / this.pressuredOpenWayExits : null;
    const ambushOpens = this.herdedExitsCount > 0 ? this.ambushOpenedCount / this.herdedExitsCount : null;
    const ambushSprungShare = this.ambushesSet > 0 ? Math.min(1, this.ambushesSprung / this.ambushesSet) : null;
    const coverTime = this.nearPlayerManSamples > 0 ? this.coverTimeSamples / this.nearPlayerManSamples : null;
    const cleanEntries = this.roomEntriesCount > 0 ? this.cleanEntriesCount / this.roomEntriesCount : null;
    const doorwayDeaths = this.roomEntriesCount > 0 ? this.doorwayKillsCount / this.roomEntriesCount : null;

    // Wall-shooting pre vs post hit rate drop
    const thinCoverAfter =
      this.thinCoverTotalSamples > 0 ? this.thinCoverInSamples / this.thinCoverTotalSamples : null;
    let preWallHitsPerMin: number | null = null;
    let postWallHitsPerMin: number | null = null;
    let throughCoverDrop: number | null = null;
    if (this.wallTriggerAtS !== null && this.throughThinTimestamps.length > 0) {
      const preStart = this.throughThinTimestamps[0]!;
      const preEnd = this.wallTriggerAtS + 2.0;
      const preDur = Math.max(8, preEnd - preStart);
      const postStart = this.wallTriggerAtS + 10.0;
      const postDur = elapsedS - postStart;
      let preHits = 0;
      let postHits = 0;
      for (const ts of this.throughThinTimestamps) {
        if (ts <= preEnd) preHits++;
        else if (ts >= postStart) postHits++;
      }
      preWallHitsPerMin = preHits / (preDur / 60);
      if (postDur >= 10.0) {
        postWallHitsPerMin = postHits / (postDur / 60);
        if (preWallHitsPerMin > 0) {
          throughCoverDrop = (preWallHitsPerMin - postWallHitsPerMin) / preWallHitsPerMin;
        }
      }
    }

    const swordLoneKills = this.swordKills > 0 ? this.swordLoneKillsCount / this.swordKills : null;
    const swordKillsPerMin = bot === 'sword' && this.combatS > 0 ? this.swordKills / (this.combatS / 60) : null;
    const swordKillDrop =
      baselineSwordKpm !== undefined && baselineSwordKpm > 0 && swordKillsPerMin !== null
        ? (baselineSwordKpm - swordKillsPerMin) / baselineSwordKpm
        : null;

    const flamerNear = this.flamerTotalSamples > 0 ? this.flamerNearSamples / this.flamerTotalSamples : null;

    const ordersLead = this.ordersCount > 0 ? this.ordersLeadCount / this.ordersCount : null;

    const damagePerManPerMin = this.activeManSeconds > 0 ? this.soldierBulletDamage / (this.activeManSeconds / 60) : 0;
    const damagePerManPerMinFixedRange =
      this.fixedRangeManSeconds > 0 ? this.fixedRangeBulletDamage / (this.fixedRangeManSeconds / 60) : 0;
    const damageSame =
      baselineDamagePerManMin !== undefined && baselineDamagePerManMin > 0
        ? Math.abs(damagePerManPerMinFixedRange - baselineDamagePerManMin) / baselineDamagePerManMin
        : null;

    const thinkMs = this.platoonThinkTicks > 0 ? this.thinkMsSum / this.platoonThinkTicks : 0;

    return {
      coveredMoves,
      coveredMovesCount: this.coveredMovesCount,
      exposedMovesCount: this.exposedMovesCount,

      flankRate,
      flankSuccesses: this.flankSuccesses,
      fights20s: this.fights20s,
      flankStrafer,
      flankCamper,

      unseenDamage,
      totalDamageTaken: Math.round(this.totalDamageTaken * 100) / 100,
      unseenDamageTaken: Math.round(this.unseenDamageTaken * 100) / 100,

      exitsShutMedianS,
      exitsShutCount: this.exitsShutTimes.length,
      roomContactsCount: this.roomContactsCount,

      herdedOut,
      herdedExitsCount: this.herdedExitsCount,
      pressuredOpenWayExits: this.pressuredOpenWayExits,

      ambushOpens,
      ambushOpenedCount: this.ambushOpenedCount,

      ambushesSet: this.ambushesSet,
      ambushesSprung: this.ambushesSprung,
      ambushSprungShare,

      coverTime,
      coverTimeSamples: this.coverTimeSamples,
      nearPlayerManSamples: this.nearPlayerManSamples,

      cleanEntries,
      cleanEntriesCount: this.cleanEntriesCount,
      roomEntriesCount: this.roomEntriesCount,

      doorwayDeaths,
      doorwayKillsCount: this.doorwayKillsCount,

      throughThinHits: this.throughThinTimestamps.length,
      wallTriggerAtS: this.wallTriggerAtS,
      thinCoverAfter,
      wallCallLatencyS: this.wallCallLatencyS,
      throughCoverDrop,
      preWallHitsPerMin,
      postWallHitsPerMin,

      swordKills: this.swordKills,
      swordLoneKillsCount: this.swordLoneKillsCount,
      swordLoneKills,
      swordKillsPerMin,
      swordKillDrop,

      flamerNear,
      flamerNearSamples: this.flamerNearSamples,
      flamerTotalSamples: this.flamerTotalSamples,
      flamerDoorwayStacks: this.flamerDoorwayStacks,

      ordersCount: this.ordersCount,
      ordersLead,
      ordersFalse: this.ordersFalse,
      leaderlessOrders: this.leaderlessOrders,
      platoonLeaderDeaths: this.platoonLeaderDeaths,

      damagePerManPerMin,
      damagePerManPerMinFixedRange,
      damageSame,

      thinkMs,
      platoonThinkTicks: this.platoonThinkTicks,

      elapsedS,
      combatS: this.combatS,
      playerKills: this.playerKills,
      playerDeaths: this.playerDeaths,
      grenadesThrown: this.grenadesThrown,
      flashesThrown: this.flashesThrown,
      smokePops: this.smokePops,
      nanMen: this.nanMen,
      nanPlayer: this.nanPlayer,
    };
  }
}
