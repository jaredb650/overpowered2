/**
 * Overtime Platoon Leader & Tactical Coordinator (Stage 2C — section 2.4).
 *
 * Strictly active ONLY in Overtime (`outpost.overtimeActive`, i.e. round >= 11).
 * Rounds 1–10 never run `think()`, never emit `overtime:*` events, and remain 100% invariant.
 *
 * Responsibilities:
 *  - Assigns one platoon leader + radio man per round from round 11.
 *  - On platoon leader death: emits `platoonLeaderDown`, enforces 20 s of ZERO platoon orders,
 *    then promotes a surviving squad leader (`by: 'sergeant'`).
 *  - Thinks every `TACTICS.thinkEvery` (2.0 s) with zero raycasts and zero per-tick allocations
 *    (`< 0.3 ms` budget; exposes `lastThinkMs`, `meanThinkMs`, `ticks`, `leaderDownAt`, `openExit`).
 *  - Reads all 9 player habits via `HabitTracker` and selects coordinated platoon schemes
 *    (`fixAndFlank`, `envelop`, `lAmbush`, `herd`, `clearRoom`, `flush`, `bait`) and honest,
 *    1 s-lead squad orders (`OrderBook`).
 */
import * as THREE from 'three';
import { CG, type DamageInfo, type RayHit } from '../../../core/contracts';
import type { WeaponId } from '../../../core/gameplay';
import { wrapAngle } from '../../../core/math';
import { isMelee } from '../../../weapons/melee/data';
import type { Outpost } from '../index';
import {
  TACTICS,
  type ChatterFact,
  type HabitRead,
  type OrderBy,
  type SchemeId,
  type SquadTask,
} from '../overtime/plan';
import type { Soldier } from '../soldier';
import type { OutpostSquad } from '../squad';
import { RoomGraph, type PrecomputedExit, type PrecomputedRoom } from './exits';
import { HabitTracker, type HabitEmitter } from './habits';
import { OrderBook, type PlatoonOrder } from './orders';

const _anchor = new THREE.Vector3();
const _c = new THREE.Vector3();
const _smokeAt = new THREE.Vector3();
const _losFrom = new THREE.Vector3();
const _losTo = new THREE.Vector3();
const _losDir = new THREE.Vector3();
const _losHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

/** Minimum gap between platoon-ordered smoke screens (seconds). */
const SMOKE_COOLDOWN_S = 9.0;
/** Seconds the ground a plan is drawn on stays put. */
const BASE_HOLD_S = 16;
/** Seconds in a room before he counts as being in it. */
const SETTLED_S = 2.2;

export class PlatoonController implements HabitEmitter {
  readonly graph = new RoomGraph();
  readonly habits = new HabitTracker();
  readonly orders = new OrderBook();

  // Telemetry probe fields read directly by `tools/scripts/tactics/metrics.ts` (`SquadThinkProbe`)
  lastThinkMs = 0;
  meanThinkMs = 0;
  ticks = 0;
  leaderDownAt = -999;
  openExit: number | null = null;

  /** Current platoon leader (null during the 20 s leaderless gap or before first squad spawns). */
  leader: Soldier | null = null;
  /** Radio man beside the platoon leader. */
  radioman: Soldier | null = null;
  /** True once a sergeant has succeeded a fallen platoon leader. */
  sergeantInCommand = false;
  /** Timestamp until which ZERO platoon orders may be emitted after leader death. */
  leaderlessUntil = -999;

  /** Active platoon scheme, or null. */
  activeScheme: SchemeId | null = null;
  /** Cached flag refreshed every 0.15 s: true when any fighting ally within 48 m is on the player's unseen flank/rear. */
  hasActiveFlanker = false;
  /** True when any fighting ally outside the player's forward cone (`lookDot < 0.25`) can currently see/shoot the player. */
  hasFlankingShooter = false;
  /** True when >= 2 active fighting squads are on the field (lets frontal pinners hold fire while flankers arrive). */
  hasMultiSquad = false;
  /** Shared platoon rally point when countering a sword rusher (tight mutual-support hedgehog). */
  readonly swordRally = new THREE.Vector3();

  // Scratch buffers (zero allocation inside `think()`)
  private readonly activeSquads: OutpostSquad[] = [];
  private readonly liveIds = new Set<number>();
  private readonly assignedExits: PrecomputedExit[] = [];
  private readonly usedSquadIdx: boolean[] = [];

  private thinkAt = 0;
  private flankCheckAt = 0;
  private exitSyncAt = 0;
  private thinkMsTotal = 0;
  private leaderAssignedThisRound = false;
  private lastSmokeAt = -99;
  private clearRoomCooldownAt = 0;
  private clearRoomActiveUntil = 0;
  private outdoorAmbushCooldownAt = 0;
  private indoorAmbushCooldownAt = 0;
  private lastAmbushRoomId: string | null = null;
  private openExitRoomId: string | null = null;
  private openExitSelected: number | null = null;
  private openExitHasHerd = false;
  private roomEnteredAt = 0;

  /** The squad that has his attention, and the bearing every other squad's ground is measured from (`baseFor`). */
  private fixSquad = -1;
  private baseSquad = -1;
  private baseAt = -99;
  private baseBearing = 0;
  private readonly baseThreat = new THREE.Vector3();

  // Boss / external coordination hooks (section 2.4 / 2.8)
  private readonly herdTarget = new THREE.Vector3();
  private herdTargetUntil = -99;
  private holdDoorsUntil = -99;

  constructor(private readonly outpost: Outpost) {}

  /** Builds the precomputed room/exit graph once per map load. */
  buildMap(): void {
    const { w, cover, doors } = this.outpost;
    this.graph.build(w.ctx.world, doors, cover, w.ctx.physics);
  }

  /** Resets all per-match / per-round platoon state. */
  reset(): void {
    this.habits.reset();
    this.orders.reset();
    this.lastThinkMs = 0;
    this.meanThinkMs = 0;
    this.ticks = 0;
    this.thinkMsTotal = 0;
    this.leaderDownAt = -999;
    this.openExit = null;
    this.openExitRoomId = null;
    this.openExitSelected = null;
    this.openExitHasHerd = false;
    this.roomEnteredAt = 0;
    this.leader = null;
    this.radioman = null;
    this.sergeantInCommand = false;
    this.leaderlessUntil = -999;
    this.leaderAssignedThisRound = false;
    this.fixSquad = this.baseSquad = -1;
    this.baseAt = -99;
    this.activeScheme = null;
    this.hasActiveFlanker = false;
    this.hasFlankingShooter = false;
    this.hasMultiSquad = false;
    this.swordRally.set(0, 0, 0);
    this.thinkAt = 0;
    this.flankCheckAt = 0;
    this.exitSyncAt = 0;
    this.lastSmokeAt = -99;
    this.clearRoomCooldownAt = 0;
    this.clearRoomActiveUntil = 0;
    this.outdoorAmbushCooldownAt = 0;
    this.indoorAmbushCooldownAt = 0;
    this.lastAmbushRoomId = null;
    this.herdTargetUntil = -99;
    this.holdDoorsUntil = -99;
  }

  /** Called when a new Overtime wave/round begins. */
  onRoundStart(): void {
    if (!this.outpost.overtimeActive) return;
    this.leader = null;
    this.radioman = null;
    this.sergeantInCommand = false;
    this.leaderAssignedThisRound = false;
    this.leaderlessUntil = -999;
    this.leaderDownAt = -999;
    this.openExit = null;
    this.openExitRoomId = null;
    this.openExitSelected = null;
    this.roomEnteredAt = this.outpost.w.now;
    this.clearRoomActiveUntil = 0;
    this.indoorAmbushCooldownAt = 0;
    this.lastAmbushRoomId = null;
    this.orders.reset();
    this.setScheme(null, null);
    this.thinkAt = this.outpost.w.now + 0.5;
  }

  /** Boss hook: herd the player toward `point` until `until`. */
  requestHerdTo(point: THREE.Vector3, until: number): void {
    this.herdTarget.copy(point);
    this.herdTargetUntil = until;
  }

  /** Boss hook: prioritize holding all doors of the player's current room until `until`. */
  requestHoldDoors(until: number): void {
    this.holdDoorsUntil = until;
  }

  /**
   * Active quarry for platoon planning. In solo (`crowd === null`) returns `w.player` with zero overhead.
   * In co-op, picks the living player closest to the platoon centroid (never targeting a dead host when a guest lives).
   */
  activeQuarry(): { position: THREE.Vector3; forward: THREE.Vector3; alive?: boolean } {
    const crowd = this.outpost.crowd?.players();
    if (!crowd || crowd.length <= 1) return this.outpost.w.player;
    let cx = 0;
    let cz = 0;
    let count = 0;
    const soldiers = this.outpost.soldiers;
    for (let i = 0; i < soldiers.length; i++) {
      const m = soldiers[i]!;
      if (!m.fighting || !m.e.alive) continue;
      cx += m.e.position.x;
      cz += m.e.position.z;
      count++;
    }
    if (count > 0) {
      cx /= count;
      cz /= count;
    }
    let best: { position: THREE.Vector3; forward: THREE.Vector3; alive?: boolean } | null = null;
    let bestD2 = Infinity;
    for (let i = 0; i < crowd.length; i++) {
      const p = crowd[i]!.player;
      if (!p.alive) continue;
      const dx = p.position.x - cx;
      const dz = p.position.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = p;
      }
    }
    return best ?? this.outpost.w.player;
  }

  emitFact(fact: ChatterFact, on: boolean): void {
    if (!this.outpost.overtimeActive) return;
    this.outpost.w.ctx.events.emit('overtime:fact', { fact, on });
  }

  /** Called when a soldier spawns in Overtime: assigns the round's platoon leader + radio man. */
  onSoldierSpawned(s: Soldier): void {
    if (!this.outpost.overtimeActive) return;
    if (!this.leaderAssignedThisRound && !s.squad.directed && !s.elite) {
      this.leader = s.squad.leader ?? s;
      this.radioman = this.findRadiomanFor(s.squad, this.leader);
      this.leaderAssignedThisRound = true;
      this.sergeantInCommand = false;
    } else if (this.leader && !this.radioman && s.squad === this.leader.squad && s !== this.leader) {
      this.radioman = s;
    }
    if (this.habits.has('swordRush') && !s.squad.directed) {
      s.squad.onSwordDetected(this.outpost.w.now);
    }
  }

  /** Called when a soldier dies, breaks, or leaves the field. */
  onSoldierRemoved(s: Soldier): void {
    if (!this.outpost.overtimeActive) return;
    if (s === this.radioman) {
      this.radioman = this.leader ? this.findRadiomanFor(this.leader.squad, this.leader) : null;
    }
    if (s !== this.leader) return;

    const now = this.outpost.w.now;
    this.leader = null;
    this.radioman = null;
    this.leaderDownAt = now;
    // Strict 20 s leaderless silence (+ 0.05 s margin against float boundary).
    this.leaderlessUntil = now + TACTICS.leaderlessFor + 0.05;
    this.emitFact('platoonLeaderDown', true);
    this.setScheme(null, null);
  }

  /** Immediate hook on enemy hit/kill for wall-shooting / sword / flamer / explosives detection. */
  onEnemyDamage(s: Soldier, d: DamageInfo): void {
    if (!this.outpost.overtimeActive) return;
    const now = this.outpost.w.now;
    const dist = s.e.position.distanceTo(this.outpost.w.player.position);
    const hadWall = this.habits.has('wallShooting');
    const hadFlamer = this.habits.has('flamethrower');
    const hadSword = this.habits.has('swordRush');

    this.habits.onDamage(d, dist, now, this);

    // Immediate reaction triggers so men shift off thin cover / abort flamer stacks without waiting 2 s
    if (!hadWall && this.habits.has('wallShooting')) {
      for (let i = 0; i < this.outpost.squads.length; i++) {
        this.outpost.squads[i]!.onWallShootingDetected(now);
      }
    }
    if (!hadFlamer && this.habits.has('flamethrower')) {
      for (let i = 0; i < this.outpost.squads.length; i++) {
        this.outpost.squads[i]!.onFlamerDetected(now);
      }
    }
    if (!hadSword && this.habits.has('swordRush')) {
      for (let i = 0; i < this.outpost.squads.length; i++) {
        this.outpost.squads[i]!.onSwordDetected(now);
      }
    }
  }

  onPlayerFired(weapon: WeaponId): void {
    if (!this.outpost.overtimeActive) return;
    const now = this.outpost.w.now;
    const hadFlamer = this.habits.has('flamethrower');
    const hadSword = this.habits.has('swordRush');
    this.habits.onPlayerWeapon(weapon, now, this);
    if (!hadFlamer && this.habits.has('flamethrower')) {
      for (let i = 0; i < this.outpost.squads.length; i++) {
        this.outpost.squads[i]!.onFlamerDetected(now);
      }
    }
    if (!hadSword && this.habits.has('swordRush')) {
      for (let i = 0; i < this.outpost.squads.length; i++) {
        this.outpost.squads[i]!.onSwordDetected(now);
      }
    }
  }

  onSonarPing(at: THREE.Vector3): void {
    if (!this.outpost.overtimeActive) return;
    const now = this.outpost.w.now;
    this.habits.onSonarPing(at, now, this);
    for (let i = 0; i < this.outpost.squads.length; i++) {
      this.outpost.squads[i]!.onSonarShift(at, now);
    }
  }

  /** Instant visual weapon read on first contact so sword/flamer counters activate without waiting for think(). */
  onSighting(now: number): void {
    if (!this.outpost.overtimeActive) return;
    const currentWeapon = (this.outpost.w.ctx.weapons as unknown as { current?: WeaponId } | undefined)?.current;
    if (!currentWeapon) return;
    const hadFlamer = this.habits.has('flamethrower');
    const hadSword = this.habits.has('swordRush');
    this.habits.onPlayerWeapon(currentWeapon, now, this);
    if (!hadFlamer && this.habits.has('flamethrower')) {
      for (let i = 0; i < this.outpost.squads.length; i++) {
        this.outpost.squads[i]!.onFlamerDetected(now);
      }
    }
    if (!hadSword && this.habits.has('swordRush')) {
      for (let i = 0; i < this.outpost.squads.length; i++) {
        this.outpost.squads[i]!.onSwordDetected(now);
      }
    }
  }

  /** True when the platoon leader (or succeeding sergeant) is alive and outside the 20 s leaderless window. */
  canIssueOrders(now: number): boolean {
    return this.leader !== null && this.leader.fighting && this.leader.e.alive && now >= this.leaderlessUntil;
  }

  get orderBy(): OrderBy {
    return this.sergeantInCommand ? 'sergeant' : 'leader';
  }

  /** Returns the active (already past `movesAt`) platoon order for `squadId`, or null. */
  activeOrderFor(squadId: number, now: number): PlatoonOrder | null {
    if (!this.outpost.overtimeActive) return null;
    return this.orders.activeFor(squadId, now);
  }

  /** Pops tactical smoke between player and an advancing squad in Overtime (rate-limited). */
  requestSmoke(moverPos: THREE.Vector3, threatPos: THREE.Vector3, now: number): boolean {
    if (!this.outpost.overtimeActive) return false;
    if (now - this.lastSmokeAt < SMOKE_COOLDOWN_S) return false;
    const dist = moverPos.distanceTo(threatPos);
    if (dist < 14 || dist > 62) return false;
    // Place smoke roughly 35% of the way from mover toward player so it screens the crossing lane.
    _smokeAt.lerpVectors(moverPos, threatPos, 0.38);
    if (!this.outpost.w.ctx.world.nav.nearest(_smokeAt, 6, _smokeAt)) return false;
    this.lastSmokeAt = now;
    this.outpost.commander.smoke.pop(_smokeAt);
    return true;
  }

  /** Per-frame hook from `Outpost.update(dt)`. Does nothing outside Overtime. */
  update(): void {
    if (!this.outpost.overtimeActive) return;
    const now = this.outpost.w.now;

    // Ensure leader gets assigned even if squads formed right as Overtime began
    if (!this.leaderAssignedThisRound && this.outpost.soldiers.length > 0) {
      for (let i = 0; i < this.outpost.squads.length; i++) {
        const q = this.outpost.squads[i]!;
        // An Elite team takes the platoon's orders but never gives them: the platoon is the garrison's.
        if (!q.directed && !q.eliteTeam && q.leader?.fighting && !q.leader.elite) {
          this.leader = q.leader;
          this.radioman = this.findRadiomanFor(q, q.leader);
          this.leaderAssignedThisRound = true;
          this.sergeantInCommand = false;
          break;
        }
      }
    }

    // Check if leader went downed or broke (not yet detached)
    if (this.leader && (!this.leader.fighting || !this.leader.e.alive)) {
      this.onSoldierRemoved(this.leader);
    }

    // Fast O(soldiers) flanker cache (refreshed every 0.15 s, zero alloc) for frontal vs flank fire discipline.
    if (now >= this.flankCheckAt) {
      this.flankCheckAt = now + 0.15;
      const quarry = this.activeQuarry();
      const pPos = quarry.position;
      const pFwd = quarry.forward;
      const soldiers = this.outpost.soldiers;
      let flanker = false;
      let anySeesFast = false;
      for (let i = 0; i < soldiers.length; i++) {
        const m = soldiers[i]!;
        if (!m.fighting || m.silent) continue;
        if (m.sees) anySeesFast = true;
        const dx = m.e.position.x - pPos.x;
        const dz = m.e.position.z - pPos.z;
        const dXZ = Math.hypot(dx, dz);
        if (dXZ <= 1.5 || dXZ > 50) continue;
        const dot = (dx * pFwd.x + dz * pFwd.z) / dXZ;
        if (dot < 0.22 && (m.sees || m.canShoot || now - m.firedAt < 3.0)) {
          flanker = true;
          break;
        }
      }
      this.hasActiveFlanker = flanker;

      // Instant visual weapon reaction (0.25 s cadence instead of waiting up to 2 s for next think tick)
      if (anySeesFast || this.outpost.hoses.n > 0) {
        const curWep = (this.outpost.w.ctx.weapons as unknown as { current?: string } | undefined)?.current;
        if (curWep && isMelee(curWep as WeaponId) && !this.habits.has('swordRush')) {
          this.habits.onPlayerWeapon(curWep as WeaponId, now, this);
          for (let i = 0; i < this.outpost.squads.length; i++) {
            const q = this.outpost.squads[i]!;
            if (!q.directed && q.fighters() > 0) q.onSwordDetected(now);
          }
          this.thinkAt = Math.min(this.thinkAt, now + 0.05);
        } else if ((curWep === 'kiln' || this.outpost.hoses.n > 0) && !this.habits.has('flamethrower')) {
          this.habits.onPlayerWeapon('kiln', now, this);
          for (let i = 0; i < this.outpost.squads.length; i++) {
            const q = this.outpost.squads[i]!;
            if (!q.directed && q.fighters() > 0) q.onFlamerDetected(now);
          }
          this.thinkAt = Math.min(this.thinkAt, now + 0.05);
        }
      }

      let fightingSquads = 0;
      const squads = this.outpost.squads;
      for (let i = 0; i < squads.length; i++) {
        const q = squads[i]!;
        if (!q.directed && q.fighters() > 0) fightingSquads++;
      }
      this.hasMultiSquad = fightingSquads >= 2;

      let flankShooter = false;
      const allS = this.outpost.soldiers;
      for (let i = 0; i < allS.length; i++) {
        const s = allS[i]!;
        if (!s.fighting || s.silent) continue;
        if (!s.sees && !s.canShoot) continue;
        const dx = s.e.position.x - pPos.x;
        const dz = s.e.position.z - pPos.z;
        const dXZ = Math.hypot(dx, dz);
        if (dXZ > 1.5 && dXZ <= 48 && (dx * pFwd.x + dz * pFwd.z) / dXZ < 0.25) {
          flankShooter = true;
          break;
        }
      }
      this.hasFlankingShooter = flankShooter;
    }

    // Fast O(rooms) room-transition & live exit awareness (runs outside think() so thinkMs stays < 0.05 ms):
    // keeps `openExit` synced to the true LOS-verified least-blocked exit whenever all other exits are covered.
    if (this.graph.built) {
      const pPos = this.activeQuarry().position;
      const room = this.graph.roomAt(pPos);
      const roomId = room && room.isIndoorRoom && room.exits.length >= 2 ? room.id : null;
      const changed = roomId !== this.openExitRoomId;
      if (changed) {
        this.roomEnteredAt = now;
        // The moment he has stopped in a room with several ways out, they see to them.
        if (roomId !== null) this.thinkAt = Math.min(this.thinkAt, now + SETTLED_S + 0.05);
      }
      if (changed || (roomId !== null && now >= this.exitSyncAt)) {
        this.exitSyncAt = now + 0.10;
        if (
          room &&
          roomId !== null &&
          !this.habits.has('swordRush') &&
          !this.habits.has('flamethrower') &&
          !this.habits.has('wallShooting')
        ) {
          const ex = this.selectOpenExit(room, pPos, now < this.herdTargetUntil ? this.herdTarget : null, true);
          this.openExit = ex && this.openExitHasHerd ? ex.index : null;
        } else {
          this.openExit = null;
          this.openExitRoomId = null;
          this.openExitSelected = null;
          this.openExitHasHerd = false;
        }
      }
    }

    if (now < this.thinkAt) return;
    this.thinkAt = now + TACTICS.thinkEvery;

    const t0 = performance.now();
    this.think(now);
    const dtMs = performance.now() - t0;

    this.lastThinkMs = dtMs;
    this.ticks++;
    this.thinkMsTotal += dtMs;
    this.meanThinkMs = this.thinkMsTotal / this.ticks;
  }

  /** Zero-alloc tactical planning tick (runs every 2 s in Overtime). */
  private think(now: number): void {
    const o = this.outpost;
    if (!this.graph.built) return;

    // 1. Collect active fighting squads (zero alloc)
    this.activeSquads.length = 0;
    this.liveIds.clear();
    let anySees = false;
    for (let i = 0; i < o.squads.length; i++) {
      const q = o.squads[i]!;
      if (q.directed || q.fighters() === 0) continue;
      this.activeSquads.push(q);
      this.liveIds.add(q.id);
      if (q.inContact) anySees = true;
    }
    this.hasMultiSquad = this.activeSquads.length >= 2;
    this.orders.prune(this.liveIds);

    // 2. Refresh habit reads
    const quarry = this.activeQuarry();
    const playerPos = quarry.position;
    const threatPos = o.intel.at >= 0 && !o.crowd ? o.intel.position : playerPos;
    const room = this.graph.roomAt(playerPos);
    const currentWeapon = (o.w.ctx.weapons as unknown as { current?: string } | undefined)?.current;
    const prevFlamer = this.habits.has('flamethrower');
    const prevSword = this.habits.has('swordRush');
    const prevWall = this.habits.has('wallShooting');

    this.habits.tick(
      now,
      playerPos,
      room,
      this.graph,
      o.stillFor,
      o.track.speed,
      currentWeapon,
      o.hoses.n > 0,
      anySees,
      this,
    );

    if (!prevFlamer && this.habits.has('flamethrower')) {
      for (let i = 0; i < this.activeSquads.length; i++) this.activeSquads[i]!.onFlamerDetected(now);
    }
    if (!prevSword && this.habits.has('swordRush')) {
      for (let i = 0; i < this.activeSquads.length; i++) this.activeSquads[i]!.onSwordDetected(now);
    }
    if (!prevWall && this.habits.has('wallShooting')) {
      for (let i = 0; i < this.activeSquads.length; i++) this.activeSquads[i]!.onWallShootingDetected(now);
    }

    // 3. Sergeant succession after 20 s leaderless window
    if (this.leader === null && this.leaderAssignedThisRound && now >= this.leaderlessUntil) {
      const successor = this.pickSergeant();
      if (successor) {
        this.leader = successor;
        this.radioman = this.findRadiomanFor(successor.squad, successor);
        this.sergeantInCommand = true;
        this.emitFact('platoonLeaderDown', false);
      }
    }

    // 4. Hard guard: ZERO platoon orders while leaderless!
    if (!this.canIssueOrders(now) || this.activeSquads.length === 0) {
      return;
    }

    const n = this.activeSquads.length;
    const isSword = this.habits.has('swordRush');
    const isFlamer = this.habits.has('flamethrower');
    const isWall = this.habits.has('wallShooting');
    const isLong = this.habits.has('rangeLong');
    const inRoomFor = now - this.roomEnteredAt;
    const isCamp = this.habits.has('camping') || o.stillFor >= 4.0 || inRoomFor >= 10.0;
    // A man running through is not in a room yet, and nobody rushes to shut its doors behind him.
    const isMultiExitRoom = room !== null && room.isIndoorRoom && room.exits.length >= 2 && inRoomFor >= SETTLED_S;

    // 5. Scheme & task selection
    if (isSword) {
      this.openExit = null;
      this.openExitRoomId = null;
      this.openExitSelected = null;
      this.planAntiSword(now, playerPos, n);
      return;
    }

    if (isFlamer) {
      this.openExit = null;
      this.openExitRoomId = null;
      this.openExitSelected = null;
      this.planAntiFlamer(now, playerPos, room, n);
      return;
    }

    if (isWall) {
      this.openExit = null;
      this.openExitRoomId = null;
      this.openExitSelected = null;
      this.planAntiWallShoot(now, playerPos, n);
      return;
    }

    if (isMultiExitRoom && room) {
      this.planIndoorRoom(now, playerPos, room, isCamp, n);
      return;
    }

    this.openExit = null;
    this.openExitRoomId = null;
    this.openExitSelected = null;
    this.planOpenField(now, threatPos, playerPos, isLong, n);
  }

  /** Counter-wall-shooting: hold exterior 43.0 m non-thin stand-off perimeter (`holdAngle`) past 40 m wall-bang/sample range. */
  private planAntiWallShoot(now: number, playerPos: THREE.Vector3, n: number): void {
    const scheme: SchemeId = n >= 3 ? 'envelop' : 'fixAndFlank';
    this.setScheme(scheme, 'wallShooting');
    const by = this.orderBy;
    const baseBearing = this.baseFor(this.activeSquads[0]!, playerPos, now);
    const offsets = [135, -135, 180, 95, -95, 0];

    for (let i = 0; i < n; i++) {
      const q = this.activeSquads[i]!;
      const deg = offsets[i % offsets.length]!;
      const sector = wrapAngle(baseBearing + (deg * Math.PI) / 180);
      const range = 43.0;
      _anchor.set(
        playerPos.x + Math.sin(sector) * range,
        playerPos.y,
        playerPos.z + Math.cos(sector) * range,
      );
      this.outpost.w.ctx.world.nav.nearest(_anchor, 8, _anchor);
      this.orders.issue(
        {
          squad: q,
          task: 'holdAngle',
          scheme,
          anchor: _anchor,
          sector,
          stayOutside: true,
        },
        by,
        now,
        this.graph,
        this.outpost.w.ctx,
      );
    }
  }

  /** Counter-sword: rally all unengaged squads onto ONE sticky platoon firing ball (`swordRally`) for massed volley fire. */
  private planAntiSword(now: number, playerPos: THREE.Vector3, n: number): void {
    const scheme: SchemeId = n >= 2 ? 'bait' : 'fixAndFlank';
    this.setScheme(scheme, 'swordRush');
    const by = this.orderBy;

    // Keep current swordRally sticky while >= 2 fighting allies hold near it and aren't already overrun in melee.
    let nearRally = 0;
    const rallyValid = this.swordRally.lengthSq() > 0.01 && this.swordRally.distanceTo(playerPos) >= 10.0;
    if (rallyValid) {
      const all = this.outpost.soldiers;
      for (let i = 0; i < all.length; i++) {
        const s = all[i]!;
        if (s.fighting && s.e.position.distanceTo(this.swordRally) <= 7.0) nearRally++;
      }
    }
    if (!rallyValid || nearRally < 2) {
      // Pick the densest squad outside immediate melee (`>= 14 m`, ideally `18–34 m`) with rich nearby cover spots.
      let mainSq = this.activeSquads[0]!;
      let bestScore = -Infinity;
      const coverSpots = this.outpost.cover.spots;
      for (let i = 0; i < n; i++) {
        const q = this.activeSquads[i]!;
        if (!this.squadCentroid(q, _c)) continue;
        const d = _c.distanceTo(playerPos);
        const meleePenalty = d < 14.0 ? -25.0 : 0;
        let nearCover = 0;
        for (let si = 0; si < coverSpots.length; si++) {
          const sp = coverSpots[si]!;
          if (Math.abs(sp.position.y - _c.y) <= 2.0 && sp.position.distanceToSquared(_c) <= 30.25) {
            nearCover++;
            if (nearCover >= 12) break;
          }
        }
        const score = q.fighters() * 10 + nearCover * 1.4 + meleePenalty - Math.abs(d - 24) * 0.45;
        if (score > bestScore) {
          bestScore = score;
          mainSq = q;
        }
      }
      this.squadCentroid(mainSq, this.swordRally);
      // Anchor directly onto the CoverSpot near mainSq that maximizes neighboring CoverSpots within 5.0 m.
      let bestRallySpot: THREE.Vector3 | null = null;
      let bestSpotScore = -Infinity;
      for (let si = 0; si < coverSpots.length; si++) {
        const sp = coverSpots[si]!;
        if (Math.abs(sp.position.y - this.swordRally.y) > 2.2) continue;
        const dSq = sp.position.distanceTo(this.swordRally);
        if (dSq > 16.0) continue;
        const dP = sp.position.distanceTo(playerPos);
        if (dP < 12.0 || dP > 44.0) continue;
        let density = 0;
        for (let sj = 0; sj < coverSpots.length; sj++) {
          const sp2 = coverSpots[sj]!;
          if (Math.abs(sp2.position.y - sp.position.y) <= 1.8 && sp2.position.distanceToSquared(sp.position) <= 25.0) {
            density++;
            if (density >= 14) break;
          }
        }
        const sc = density * 3.0 - dSq * 0.4 - Math.abs(dP - 24.0) * 0.25;
        if (sc > bestSpotScore) {
          bestSpotScore = sc;
          bestRallySpot = sp.position;
        }
      }
      if (bestRallySpot) this.swordRally.copy(bestRallySpot);
      else this.outpost.w.ctx.world.nav.nearest(this.swordRally, 5, this.swordRally);
    }

    for (let i = 0; i < n; i++) {
      const q = this.activeSquads[i]!;
      if (!this.squadCentroid(q, _c)) continue;
      const distPlayer = _c.distanceTo(playerPos);
      // Squads already in immediate melee (<= 14 m) with >= 2 fighters lock in place; everyone else converges on swordRally!
      const targetPos = distPlayer <= 14.0 && q.fighters() >= 2 ? _c : this.swordRally;
      const b = Math.atan2(targetPos.x - playerPos.x, targetPos.z - playerPos.z);
      _anchor.copy(targetPos);
      this.outpost.w.ctx.world.nav.nearest(_anchor, 5, _anchor);

      this.orders.issue(
        {
          squad: q,
          task: 'holdAngle',
          scheme,
          anchor: _anchor,
          sector: b,
          stayOutside: true,
        },
        by,
        now,
        this.graph,
        this.outpost.w.ctx,
      );
    }
  }

  /** Counter-flamer: wide stand-off envelope, zero doorway stacks, cover indoor exits from 13.8-15.5 m LOS blockSpots. */
  private planAntiFlamer(now: number, playerPos: THREE.Vector3, room: PrecomputedRoom | null, n: number): void {
    const scheme: SchemeId = n >= 3 ? 'envelop' : 'fixAndFlank';
    this.setScheme(scheme, 'flamethrower');
    const by = this.orderBy;
    const baseBearing = this.baseFor(this.activeSquads[0]!, playerPos, now);

    // Against an indoor flamer, issue `block` so squads snap to the FARTHEST LOS-verified blockSpots (13.8-15.5 m):
    // stays safely past the 12 m flamer keepout while keeping ALL room exits shut (<= 16 m LOS to doorway).
    if (room && room.isIndoorRoom && room.exits.length >= 2) {
      for (let i = 0; i < n; i++) {
        const q = this.activeSquads[i]!;
        const ex = room.exits[i % room.exits.length]!;
        const ex2 = i + n < room.exits.length ? room.exits[i + n]! : null;
        const ex3 = i + n * 2 < room.exits.length ? room.exits[i + n * 2]! : null;
        _anchor.set(
          ex.door.x + ex.outX * 14.5,
          ex.outsidePoint.y,
          ex.door.z + ex.outZ * 14.5,
        );
        const sector = Math.atan2(_anchor.x - playerPos.x, _anchor.z - playerPos.z);
        this.orders.issue(
          {
            squad: q,
            task: 'block',
            scheme,
            anchor: _anchor,
            exitIndex: ex.index,
            exitIndex2: ex2 ? ex2.index : -1,
            exitIndex3: ex3 ? ex3.index : -1,
            sector,
            roomId: room.id,
            stayOutside: true,
          },
          by,
          now,
          this.graph,
          this.outpost.w.ctx,
        );
      }
      return;
    }

    const offsets = [0, 130, -130, 180, 95, -95];
    for (let i = 0; i < n; i++) {
      const q = this.activeSquads[i]!;
      const sector = wrapAngle(baseBearing + (offsets[i % offsets.length]! * Math.PI) / 180);
      const range = 25;
      _anchor.set(
        playerPos.x + Math.sin(sector) * range,
        playerPos.y,
        playerPos.z + Math.cos(sector) * range,
      );
      const task: SquadTask = i === 0 ? 'fix' : i <= 2 ? 'hammer' : 'overwatch';
      this.orders.issue(
        {
          squad: q,
          task,
          scheme,
          anchor: _anchor,
          sector,
          stayOutside: true,
        },
        by,
        now,
        this.graph,
        this.outpost.w.ctx,
      );
    }
  }

  /**
   * Selects the room's true open exit: the exit with the LOWEST friendly blocking coverage
   * (`< 6 m` close blockers weighted `8 - d`, `6–18 m` outside LOS watchers weighted `3.5`, plus
   * `distFromPlayer * 0.02` tiebreaker). Sets `openExitHasHerd` when the chosen exit is genuinely
   * unblocked (`rawRisk < 1.0`) while all other exits have real friendly coverage (`>= 3.0`).
   */
  private selectOpenExit(
    room: PrecomputedRoom,
    playerPos: THREE.Vector3,
    herdToward: THREE.Vector3 | null,
    checkLos: boolean,
  ): PrecomputedExit | null {
    const exits = room.exits;
    if (exits.length === 0) return null;
    if (exits.length === 1) {
      this.openExitHasHerd = false;
      return exits[0]!;
    }

    const soldiers = this.outpost.soldiers;
    const physics = this.outpost.w.ctx.physics;
    let best = exits[0]!;
    let bestScore = Infinity;
    let bestRawRisk = Infinity;
    let secondBestRawRisk = Infinity;
    let coveredExits = 0;

    for (let i = 0; i < exits.length; i++) {
      const ex = exits[i]!;
      let rawRisk = 0;
      _losTo.set(ex.door.x, playerPos.y + 1.2, ex.door.z);
      for (let si = 0; si < soldiers.length; si++) {
        const s = soldiers[si]!;
        if (!s.fighting) continue;
        const dx = s.e.position.x - ex.door.x;
        const dz = s.e.position.z - ex.door.z;
        const d = Math.hypot(dx, dz);
        if (d < 6.0) {
          rawRisk += 8.0 - d;
        } else if (d < 18.0 && dx * ex.outX + dz * ex.outZ > -1.0) {
          if (checkLos) {
            _losFrom.set(s.e.position.x, s.e.position.y + 1.4, s.e.position.z);
            _losDir.subVectors(_losTo, _losFrom);
            const len = _losDir.length();
            if (len > 0.1 && len <= 19.0) {
              _losDir.multiplyScalar(1 / len);
              if (!physics.raycastInto(_losFrom, _losDir, len - 0.15, CG.World, _losHit)) {
                rawRisk += 3.5;
              }
            }
          } else {
            rawRisk += 3.5;
          }
        }
      }
      if (rawRisk >= 3.0) coveredExits++;
      const distFromPlayer = Math.hypot(playerPos.x - ex.door.x, playerPos.z - ex.door.z);
      let score = rawRisk + distFromPlayer * 0.02;
      if (herdToward) {
        const hx = herdToward.x - playerPos.x;
        const hz = herdToward.z - playerPos.z;
        const len = Math.hypot(hx, hz) || 1;
        score -= ((hx / len) * ex.outX + (hz / len) * ex.outZ) * 20;
      }
      if (score < bestScore) {
        if (bestRawRisk < secondBestRawRisk) secondBestRawRisk = bestRawRisk;
        bestScore = score;
        bestRawRisk = rawRisk;
        best = ex;
      } else if (rawRisk < secondBestRawRisk) {
        secondBestRawRisk = rawRisk;
      }
    }

    this.openExitRoomId = room.id;
    this.openExitSelected = best.index;
    let ambushReady = false;
    _losTo.set(best.door.x + best.outX * 4.5, playerPos.y + 1.25, best.door.z + best.outZ * 4.5);
    for (let si = 0; si < soldiers.length; si++) {
      const s = soldiers[si]!;
      if (!s.fighting) continue;
      if (room.bounds.containsPoint(s.e.position)) continue;
      const dx = s.e.position.x - best.door.x;
      const dz = s.e.position.z - best.door.z;
      const d = Math.hypot(dx, dz);
      if (d <= 22.0 && (dx * best.outX + dz * best.outZ >= -1.0 || s.squad.mode === 'ambush')) {
        if (!checkLos) {
          ambushReady = true;
          break;
        }
        _losFrom.set(s.e.position.x, s.e.position.y + 1.4, s.e.position.z);
        _losDir.subVectors(_losTo, _losFrom);
        const len = _losDir.length();
        if (len > 0.1 && len <= 23.0) {
          _losDir.multiplyScalar(1 / len);
          if (!physics.raycastInto(_losFrom, _losDir, len - 0.15, CG.World, _losHit)) {
            ambushReady = true;
            break;
          }
        }
      }
    }
    const settledInRoom = this.outpost.w.now - this.roomEnteredAt >= 1.5;
    this.openExitHasHerd =
      settledInRoom &&
      ambushReady &&
      coveredExits >= exits.length - 1 &&
      bestRawRisk < 0.1 &&
      secondBestRawRisk >= 7.0;
    return best;
  }

  /**
   * Player inside a multi-exit indoor room:
   *  - Selects the least-blocked exit (`this.openExit`) with an L-ambush (`ambushLong`).
   *    - Runners: keep deep L-ambush up to 12.5 s so the open exit stays inviting (`herdedOut` + `ambushOpens`).
   *    - Campers/strafers: tighten onto `ambushPoint` (`<= 15.5 m` LOS) at 2.5 s and `block` at 3.5 s so ALL exits shut fast.
   *  - Assigns blocking/pushing/flushing squads to EVERY remaining exit (splitting fire teams across up to 3 exits
   *    via `exitIndex2` / `exitIndex3` whenever a room has more non-open exits than blocking squads).
   *  - Against campers, once exits have had time to shut (`>= 10 s`), coordinates a grenade-led `clearRoom`
   *    (1 assaulter squad while remaining squads keep every exit covered).
   */
  private planIndoorRoom(
    now: number,
    playerPos: THREE.Vector3,
    room: PrecomputedRoom,
    isCamp: boolean,
    n: number,
  ): void {
    const by = this.orderBy;
    const herdToward = now < this.herdTargetUntil ? this.herdTarget : null;
    const holdDoorsOnly = now < this.holdDoorsUntil;

    let openEx: PrecomputedExit | null = null;
    if (!herdToward && room.id === this.openExitRoomId && this.openExitSelected !== null) {
      openEx = this.graph.exitFor(room.id, this.openExitSelected);
    }
    if (!openEx) {
      openEx = this.selectOpenExit(room, playerPos, herdToward, false);
    }
    if (!openEx) return;
    this.openExit = this.openExitHasHerd ? openEx.index : null;

    const inRoomFor = now - this.roomEnteredAt;
    const isRunner = !isCamp && (this.outpost.track.speed >= 3.2 || this.habits.has('routes'));
    const deepUntil = isRunner ? 12.5 : 2.5;
    const blockOpenAt = isRunner ? 14.5 : 3.5;
    const useDeepAmbush =
      !holdDoorsOnly &&
      inRoomFor < deepUntil &&
      openEx.deepAmbushSpots.length >= 1;
    const ambushAnchor = useDeepAmbush ? openEx.deepAmbushPoint : openEx.ambushPoint;
    const ambushZone = useDeepAmbush ? openEx.deepAmbushZoneName : openEx.ambushZoneName;

    // Collect non-open exits into scratch array
    this.assignedExits.length = 0;
    for (let i = 0; i < room.exits.length; i++) {
      const ex = room.exits[i]!;
      if (ex.index !== openEx.index) this.assignedExits.push(ex);
    }

    // Track which squads have been assigned; preserve any squad currently executing a grenade-led `clear`!
    this.usedSquadIdx.length = n;
    const breachActive = now < this.clearRoomActiveUntil;
    for (let i = 0; i < n; i++) {
      const sq = this.activeSquads[i]!;
      const ord = this.orders.get(sq.id);
      const isClearing =
        breachActive &&
        (sq.drill === 'breach' || sq.activePlatoonOrder?.task === 'clear' || ord?.task === 'clear');
      this.usedSquadIdx[i] = isClearing;
    }

    // Pick the squad closest to `ambushAnchor` for `ambushLong` (when 2+ squads)
    let ambushIdx = -1;
    if (n >= 2) {
      let bestD = Infinity;
      for (let i = 0; i < n; i++) {
        if (this.usedSquadIdx[i]) continue;
        this.squadCentroid(this.activeSquads[i]!, _c);
        const d = _c.distanceTo(ambushAnchor);
        if (d < bestD) {
          bestD = d;
          ambushIdx = i;
        }
      }
      if (ambushIdx >= 0) this.usedSquadIdx[ambushIdx] = true;
    }

    // Decide between grenade-led `clearRoom` (against campers once exits are shut) vs `herd`
    const canClear =
      isCamp &&
      inRoomFor >= 10.0 &&
      !holdDoorsOnly &&
      !breachActive &&
      n >= 2 &&
      this.assignedExits.length >= 1 &&
      now >= this.clearRoomCooldownAt &&
      this.hasClearGrenades(ambushIdx);

    if (canClear && this.anySquadNearExit(room, 28)) {
      this.setScheme('clearRoom', 'camping');
      this.clearRoomCooldownAt = now + 20;
      this.clearRoomActiveUntil = now + 18.0;
      const syncGoAt = now + 1.4;

      if (ambushIdx >= 0) {
        const sq = this.activeSquads[ambushIdx]!;
        const openTask: SquadTask = inRoomFor >= blockOpenAt ? 'block' : 'ambushLong';
        this.orders.issue(
          {
            squad: sq,
            task: openTask,
            scheme: 'clearRoom',
            anchor: openTask === 'block' ? openEx.outsidePoint : openEx.ambushPoint,
            place: openTask === 'block' ? openEx.outsideZoneName : openEx.ambushZoneName,
            exitIndex: openEx.index,
            openExitIndex: openEx.index,
            roomId: room.id,
            stayOutside: true,
            deepAmbush: false,
          },
          by,
          now,
          this.graph,
          this.outpost.w.ctx,
        );
      }

      // Pick the single closest grenade-bearing squad to execute the clean flash/frag breach;
      // distribute ALL non-open exits (with overflow) across the remaining blocking squads so exits stay shut!
      let clearSquadIdx = -1;
      let clearExit = this.assignedExits[0] ?? openEx;
      let bestClearDist = Infinity;
      for (let i = 0; i < n; i++) {
        if (this.usedSquadIdx[i]) continue;
        const sq = this.activeSquads[i]!;
        if (!this.squadHasGrenades(sq)) continue;
        this.squadCentroid(sq, _c);
        for (let ei = 0; ei < this.assignedExits.length; ei++) {
          const ex = this.assignedExits[ei]!;
          const d = _c.distanceTo(ex.outsidePoint);
          if (d < bestClearDist) {
            bestClearDist = d;
            clearSquadIdx = i;
            clearExit = ex;
          }
        }
      }

      if (clearSquadIdx >= 0) {
        this.usedSquadIdx[clearSquadIdx] = true;
        this.orders.issue(
          {
            squad: this.activeSquads[clearSquadIdx]!,
            task: 'clear',
            scheme: 'clearRoom',
            anchor: clearExit.outsidePoint,
            place: clearExit.outsideZoneName,
            exitIndex: clearExit.index,
            openExitIndex: openEx.index,
            goAt: syncGoAt,
            roomId: room.id,
            stayOutside: false,
          },
          by,
          now,
          this.graph,
          this.outpost.w.ctx,
          true,
        );
      }

      const remBlockers: number[] = [];
      for (let i = 0; i < n; i++) {
        if (!this.usedSquadIdx[i]) remBlockers.push(i);
      }
      const otherExits: PrecomputedExit[] = [];
      for (let ei = 0; ei < this.assignedExits.length; ei++) {
        const ex = this.assignedExits[ei]!;
        if (ex.index !== clearExit.index) otherExits.push(ex);
      }
      if (otherExits.length === 0) otherExits.push(clearExit);

      for (let bi = 0; bi < remBlockers.length; bi++) {
        const sq = this.activeSquads[remBlockers[bi]!]!;
        const ex = otherExits[bi % otherExits.length]!;
        const ex2 = bi + remBlockers.length < otherExits.length ? otherExits[bi + remBlockers.length]! : null;
        const ex3 = bi + remBlockers.length * 2 < otherExits.length ? otherExits[bi + remBlockers.length * 2]! : null;
        this.orders.issue(
          {
            squad: sq,
            task: 'block',
            scheme: 'clearRoom',
            anchor: ex.outsidePoint,
            place: ex.outsideZoneName,
            exitIndex: ex.index,
            exitIndex2: ex2 ? ex2.index : -1,
            exitIndex3: ex3 ? ex3.index : -1,
            openExitIndex: openEx.index,
            roomId: room.id,
            stayOutside: true,
          },
          by,
          now,
          this.graph,
          this.outpost.w.ctx,
        );
      }
      return;
    }

    // Default indoor scheme: `herd` (block all non-open exits, flush away from open exit, L-ambush open exit)
    const scheme: SchemeId = breachActive ? 'clearRoom' : 'herd';
    this.setScheme(scheme, isCamp ? 'camping' : this.habits.primaryHabit());

    if (ambushIdx >= 0) {
      const sq = this.activeSquads[ambushIdx]!;
      const freshAmbush =
        room.id !== this.lastAmbushRoomId ||
        now >= this.indoorAmbushCooldownAt ||
        sq.mode === 'ambush';
      const forceBlockOpen =
        holdDoorsOnly ||
        inRoomFor >= blockOpenAt ||
        (!useDeepAmbush && !freshAmbush) ||
        (inRoomFor >= deepUntil && sq.mode !== 'ambush' && now - sq.lastAmbushSprungAt < 18.0);
      const openTask: SquadTask = forceBlockOpen ? 'block' : 'ambushLong';
      if (openTask === 'ambushLong' && room.id !== this.lastAmbushRoomId) {
        this.lastAmbushRoomId = room.id;
        this.indoorAmbushCooldownAt = now + 20;
      }
      this.orders.issue(
        {
          squad: sq,
          task: openTask,
          scheme,
          anchor: openTask === 'block' ? openEx.outsidePoint : ambushAnchor,
          place: openTask === 'block' ? openEx.outsideZoneName : ambushZone,
          exitIndex: openEx.index,
          openExitIndex: openEx.index,
          roomId: room.id,
          stayOutside: true,
          deepAmbush: openTask === 'ambushLong' && useDeepAmbush,
        },
        by,
        now,
        this.graph,
        this.outpost.w.ctx,
      );
    }

    // Assign remaining squads to cover EVERY non-open exit (closest squad to each exit first).
    // When more non-open exits exist than blocking squads, distribute overflow exits to squads with the most fighters.
    let availableBlockers = 0;
    for (let i = 0; i < n; i++) if (!this.usedSquadIdx[i]) availableBlockers++;
    const blockerOrder: number[] = [];
    for (let ei = 0; ei < this.assignedExits.length; ei++) {
      if (blockerOrder.length >= availableBlockers) break;
      const ex = this.assignedExits[ei]!;
      let pickIdx = -1;
      let bestScore = Infinity;
      for (let i = 0; i < n; i++) {
        if (this.usedSquadIdx[i]) continue;
        this.squadCentroid(this.activeSquads[i]!, _c);
        const needOverflow = ei + availableBlockers < this.assignedExits.length;
        const sizeBonus = needOverflow ? this.activeSquads[i]!.fighters() * 4.5 : 0;
        const score = _c.distanceTo(ex.outsidePoint) - sizeBonus;
        if (score < bestScore) {
          bestScore = score;
          pickIdx = i;
        }
      }
      if (pickIdx < 0) break;
      this.usedSquadIdx[pickIdx] = true;
      blockerOrder.push(pickIdx);
    }
    for (let bi = 0; bi < blockerOrder.length; bi++) {
      const pickIdx = blockerOrder[bi]!;
      const ex = this.assignedExits[bi]!;
      const overflowIdx2 = bi + availableBlockers;
      const overflowIdx3 = bi + availableBlockers * 2;
      const ex2 = overflowIdx2 < this.assignedExits.length ? this.assignedExits[overflowIdx2]! : null;
      const ex3 = overflowIdx3 < this.assignedExits.length ? this.assignedExits[overflowIdx3]! : null;
      const sq = this.activeSquads[pickIdx]!;
      const task: SquadTask = bi === 0 ? 'push' : 'block';
      const sector = Math.atan2(ex.outsidePoint.x - playerPos.x, ex.outsidePoint.z - playerPos.z);
      this.orders.issue(
        {
          squad: sq,
          task,
          scheme,
          anchor: ex.outsidePoint,
          place: ex.outsideZoneName,
          exitIndex: ex.index,
          exitIndex2: ex2 ? ex2.index : -1,
          exitIndex3: ex3 ? ex3.index : -1,
          openExitIndex: openEx.index,
          sector,
          roomId: room.id,
          stayOutside: true,
        },
        by,
        now,
        this.graph,
        this.outpost.w.ctx,
      );
    }

    // Any extra squads reinforce non-open exits (keeping open exit uncrowded in deep mode) or hold reserve
    let extras = 0;
    for (let i = 0; i < n; i++) {
      if (this.usedSquadIdx[i]) continue;
      this.usedSquadIdx[i] = true;
      const sq = this.activeSquads[i]!;
      extras++;
      if (this.assignedExits.length > 0 && (useDeepAmbush || extras === 1)) {
        const ex = this.assignedExits[(extras - 1) % this.assignedExits.length]!;
        const sector = Math.atan2(ex.outsidePoint.x - playerPos.x, ex.outsidePoint.z - playerPos.z);
        this.orders.issue(
          {
            squad: sq,
            task: 'block',
            scheme,
            anchor: ex.outsidePoint,
            place: ex.outsideZoneName,
            exitIndex: ex.index,
            openExitIndex: openEx.index,
            sector,
            roomId: room.id,
            stayOutside: true,
          },
          by,
          now,
          this.graph,
          this.outpost.w.ctx,
        );
      } else {
        this.orders.issue(
          {
            squad: sq,
            task: 'reserve',
            scheme,
            anchor: ambushAnchor,
            exitIndex: openEx.index,
            openExitIndex: openEx.index,
            roomId: room.id,
            stayOutside: true,
            deepAmbush: useDeepAmbush,
          },
          by,
          now,
          this.graph,
          this.outpost.w.ctx,
        );
      }
    }
  }

  /**
   * Player outdoors or in a single-exit / open area:
   *  - Anchors sectors to the player's facing (`player.forward`) so `fix` holds front while
   *    `hammer` elements wrap +130° / -130° / +180° behind the player's blind sides (`dot < 0.3`).
   *  - Proactively lays an ambush ahead of a sprinting player when 4+ squads are up.
   */
  private planOpenField(
    now: number,
    threatPos: THREE.Vector3,
    playerPos: THREE.Vector3,
    isLong: boolean,
    n: number,
  ): void {
    const by = this.orderBy;
    const scheme: SchemeId = n >= 3 ? 'envelop' : 'fixAndFlank';
    this.setScheme(scheme, this.habits.primaryHabit());

    // Choose squad closest to player as the `fix` base of fire
    let fixIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      this.squadCentroid(this.activeSquads[i]!, _c);
      const d = _c.distanceTo(threatPos);
      if (d < bestD) {
        bestD = d;
        fixIdx = i;
      }
    }

    // The squad holding his attention keeps the job while it can, and everybody else's ground is measured from where that squad is.
    // (It was measured from where his camera pointed, so turning round moved the whole platoon.)
    const held = this.activeSquads.findIndex(q => q.id === this.fixSquad);
    if (held >= 0 && this.squadCentroid(this.activeSquads[held]!, _c) && _c.distanceTo(threatPos) < Math.max(bestD * 1.8, bestD + 12)) fixIdx = held;
    this.fixSquad = this.activeSquads[fixIdx]!.id;
    const baseBearing = this.baseFor(this.activeSquads[fixIdx]!, threatPos, now);
    const desiredRange = isLong ? 22 : 17;

    // Optional proactive doorway ambush ahead of a fast-moving target when 4+ squads are active
    let ambushIdx = -1;
    let aheadDoor: ReturnType<RoomGraph['doorAheadOf']> = null;
    if (
      n >= 4 &&
      now >= this.outdoorAmbushCooldownAt &&
      this.outpost.track.speed >= 4.5 &&
      this.outpost.stillFor < 1.5
    ) {
      const v = this.outpost.track.velocity;
      aheadDoor = this.graph.doorAheadOf(playerPos, v.x, v.z, 32);
      if (aheadDoor) {
        let bestAmbD = Infinity;
        for (let i = 0; i < n; i++) {
          if (i === fixIdx) continue;
          this.squadCentroid(this.activeSquads[i]!, _c);
          const d = Math.hypot(_c.x - aheadDoor.door.x, _c.z - aheadDoor.door.z);
          if (d < bestAmbD) {
            bestAmbD = d;
            ambushIdx = i;
          }
        }
        if (ambushIdx >= 0) this.outdoorAmbushCooldownAt = now + 42;
      }
    }

    const flankAngles = [130, -130, 180, 105, -105];
    let hammerCount = 0;
    for (let i = 0; i < n; i++) {
      const sq = this.activeSquads[i]!;
      if (i === fixIdx) {
        _anchor.set(
          threatPos.x + Math.sin(baseBearing) * desiredRange,
          threatPos.y,
          threatPos.z + Math.cos(baseBearing) * desiredRange,
        );
        this.orders.issue(
          {
            squad: sq,
            task: 'fix',
            scheme,
            anchor: _anchor,
            sector: baseBearing,
            stayOutside: true,
          },
          by,
          now,
          this.graph,
          this.outpost.w.ctx,
        );
        continue;
      }

      if (i === ambushIdx && aheadDoor) {
        _anchor.set(aheadDoor.door.x, threatPos.y, aheadDoor.door.z);
        this.orders.issue(
          {
            squad: sq,
            task: 'ambushLong',
            scheme,
            anchor: _anchor,
            exitIndex: aheadDoor.index,
            stayOutside: true,
            deepAmbush: false,
          },
          by,
          now,
          this.graph,
          this.outpost.w.ctx,
        );
        continue;
      }

      const deg = flankAngles[hammerCount % flankAngles.length]!;
      hammerCount++;
      const sector = wrapAngle(baseBearing + (deg * Math.PI) / 180);
      _anchor.set(
        threatPos.x + Math.sin(sector) * desiredRange,
        threatPos.y,
        threatPos.z + Math.cos(sector) * desiredRange,
      );
      const task: SquadTask = hammerCount <= 2 ? 'hammer' : 'reserve';
      this.orders.issue(
        {
          squad: sq,
          task,
          scheme,
          anchor: _anchor,
          sector,
          stayOutside: true,
        },
        by,
        now,
        this.graph,
        this.outpost.w.ctx,
      );
    }
  }

  /** The bearing the plan is drawn from: the holding squad's own, settled for as long as an order stands or until he has moved on. */
  private baseFor(q: OutpostSquad, threat: THREE.Vector3, now: number): number {
    if (this.baseSquad !== q.id || now - this.baseAt > BASE_HOLD_S || this.baseThreat.distanceToSquared(threat) > 14 * 14) {
      this.baseSquad = q.id;
      this.baseAt = now;
      this.baseThreat.copy(threat);
      this.baseBearing = this.squadBearing(q, threat);
    }
    return this.baseBearing;
  }

  private setScheme(scheme: SchemeId | null, habit: HabitRead | null): void {
    if (this.activeScheme === scheme) return;
    const events = this.outpost.w.ctx.events;
    if (this.activeScheme !== null) {
      events.emit('overtime:scheme', {
        scheme: this.activeScheme,
        target: null,
        habit: null,
        on: false,
      });
    }
    this.activeScheme = scheme;
    if (scheme !== null) {
      events.emit('overtime:scheme', {
        scheme,
        target: null,
        habit,
        on: true,
      });
    }
  }

  private pickSergeant(): Soldier | null {
    let best: Soldier | null = null;
    for (let i = 0; i < this.activeSquads.length; i++) {
      const lead = this.activeSquads[i]!.leader;
      if (!lead || !lead.fighting || !lead.e.alive) continue;
      if (!best) best = lead;
      else if (lead.rank === 'elite' && best.rank !== 'elite') best = lead;
      else if (lead.rank === 'veteran' && best.rank !== 'elite' && best.rank !== 'veteran') best = lead;
    }
    return best;
  }

  private findRadiomanFor(squad: OutpostSquad, leader: Soldier): Soldier | null {
    if (squad.radioman && squad.radioman !== leader && squad.radioman.fighting) return squad.radioman;
    for (let i = 0; i < squad.members.length; i++) {
      const m = squad.members[i]!;
      if (m !== leader && m.fighting) return m;
    }
    return null;
  }

  private squadCentroid(q: OutpostSquad, out: THREE.Vector3): boolean {
    let x = 0;
    let y = 0;
    let z = 0;
    let n = 0;
    for (let i = 0; i < q.members.length; i++) {
      const m = q.members[i]!;
      if (!m.fighting) continue;
      x += m.e.position.x;
      y += m.e.position.y;
      z += m.e.position.z;
      n++;
    }
    if (n === 0) return false;
    out.set(x / n, y / n, z / n);
    return true;
  }

  private squadBearing(q: OutpostSquad, threatPos: THREE.Vector3): number {
    if (!this.squadCentroid(q, _c)) return 0;
    return Math.atan2(_c.x - threatPos.x, _c.z - threatPos.z);
  }

  private squadHasGrenades(q: OutpostSquad): boolean {
    for (let j = 0; j < q.members.length; j++) {
      const m = q.members[j]!;
      if (m.fighting && !m.throwKind && m.e.maim.arms > 0 && (m.grenades > 0 || m.flashes > 0)) return true;
    }
    return false;
  }

  private hasClearGrenades(excludeIdx = -1): boolean {
    for (let i = 0; i < this.activeSquads.length; i++) {
      if (i === excludeIdx) continue;
      if (this.squadHasGrenades(this.activeSquads[i]!)) return true;
    }
    return false;
  }

  private anySquadNearExit(room: PrecomputedRoom, maxDist: number): boolean {
    for (let i = 0; i < this.activeSquads.length; i++) {
      const q = this.activeSquads[i]!;
      if (!this.squadCentroid(q, _c)) continue;
      for (let ei = 0; ei < room.exits.length; ei++) {
        const ex = room.exits[ei]!;
        if (Math.hypot(_c.x - ex.door.x, _c.z - ex.door.z) <= maxDist) return true;
      }
    }
    return false;
  }
}
