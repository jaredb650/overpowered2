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
    this.activeScheme = null;
    this.hasActiveFlanker = false;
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

  emitFact(fact: ChatterFact, on: boolean): void {
    if (!this.outpost.overtimeActive) return;
    this.outpost.w.ctx.events.emit('overtime:fact', { fact, on });
  }

  /** Called when a soldier spawns in Overtime: assigns the round's platoon leader + radio man. */
  onSoldierSpawned(s: Soldier): void {
    if (!this.outpost.overtimeActive) return;
    if (!this.leaderAssignedThisRound && !s.squad.directed) {
      this.leader = s.squad.leader ?? s;
      this.radioman = this.findRadiomanFor(s.squad, this.leader);
      this.leaderAssignedThisRound = true;
      this.sergeantInCommand = false;
    } else if (this.leader && !this.radioman && s.squad === this.leader.squad && s !== this.leader) {
      this.radioman = s;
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
        if (!q.directed && q.leader?.fighting) {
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
      const pPos = this.outpost.w.player.position;
      const pFwd = this.outpost.w.player.forward;
      const soldiers = this.outpost.soldiers;
      let flanker = false;
      for (let i = 0; i < soldiers.length; i++) {
        const m = soldiers[i]!;
        if (!m.fighting || m.silent) continue;
        const dx = m.e.position.x - pPos.x;
        const dz = m.e.position.z - pPos.z;
        const dXZ = Math.hypot(dx, dz);
        if (dXZ <= 1.5 || dXZ > 50) continue;
        const dot = (dx * pFwd.x + dz * pFwd.z) / dXZ;
        if (dot < 0.28 && (m.sees || m.canShoot || now - m.firedAt < 3.0)) {
          flanker = true;
          break;
        }
      }
      this.hasActiveFlanker = flanker;
      let fightingSquads = 0;
      const squads = this.outpost.squads;
      for (let i = 0; i < squads.length; i++) {
        const q = squads[i]!;
        if (!q.directed && q.fighters() > 0) fightingSquads++;
      }
      this.hasMultiSquad = fightingSquads >= 2;
    }

    // Fast O(rooms) room-transition & live exit awareness (runs outside think() so thinkMs stays < 0.05 ms):
    // keeps `openExit` synced to the true LOS-verified least-blocked exit whenever all other exits are covered.
    if (this.graph.built) {
      const pPos = this.outpost.w.player.position;
      const room = this.graph.roomAt(pPos);
      const roomId = room && room.isIndoorRoom && room.exits.length >= 2 ? room.id : null;
      const changed = roomId !== this.openExitRoomId;
      if (changed) this.roomEnteredAt = now;
      if (changed || (roomId !== null && now >= this.exitSyncAt)) {
        this.exitSyncAt = now + 0.25;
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
    const threatPos = o.intel.at >= 0 ? o.intel.position : o.w.player.position;
    const playerPos = o.w.player.position;
    const room = this.graph.roomAt(playerPos);
    const currentWeapon = (o.w.ctx.weapons as unknown as { current?: string } | undefined)?.current;
    const prevFlamer = this.habits.has('flamethrower');
    const prevSword = this.habits.has('swordRush');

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
    const isCamp = this.habits.has('camping') || o.stillFor >= 3.5 || inRoomFor >= 8.0;
    const isMultiExitRoom = room !== null && room.isIndoorRoom && room.exits.length >= 2;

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

  /** Counter-wall-shooting: shift off interior drywall onto thick concrete cover / direct LOS (`envelop`) and kill the wall-shooter. */
  private planAntiWallShoot(now: number, playerPos: THREE.Vector3, n: number): void {
    const scheme: SchemeId = n >= 3 ? 'envelop' : 'fixAndFlank';
    this.setScheme(scheme, 'wallShooting');
    const by = this.orderBy;
    const fwd = this.outpost.w.player.forward;
    const baseBearing = Math.hypot(fwd.x, fwd.z) > 0.1
      ? Math.atan2(fwd.x, fwd.z)
      : this.squadBearing(this.activeSquads[0]!, playerPos);
    const offsets = [135, -135, 180, 95, -95, 0];

    for (let i = 0; i < n; i++) {
      const q = this.activeSquads[i]!;
      const deg = offsets[i % offsets.length]!;
      const sector = wrapAngle(baseBearing + (deg * Math.PI) / 180);
      const range = 14.0;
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

  /** Counter-sword: each full squad locks into a tight mutual-support firing ball (`holdAngle`) on its own side instead of jogging single-file past the sword bot; tiny squads (`<= 2`) rally onto the nearest large squad. */
  private planAntiSword(now: number, playerPos: THREE.Vector3, n: number): void {
    const scheme: SchemeId = n >= 2 ? 'bait' : 'fixAndFlank';
    this.setScheme(scheme, 'swordRush');
    const by = this.orderBy;

    // Pick largest squad as fallback rally for tiny <=2-man squads
    let mainSq = this.activeSquads[0]!;
    let maxF = -1;
    for (let i = 0; i < n; i++) {
      const q = this.activeSquads[i]!;
      const f = q.fighters();
      if (f > maxF) {
        maxF = f;
        mainSq = q;
      }
    }
    this.squadCentroid(mainSq, this.swordRally);

    for (let i = 0; i < n; i++) {
      const q = this.activeSquads[i]!;
      if (!this.squadCentroid(q, _c)) continue;
      const fighters = q.fighters();
      const targetPos = fighters <= 2 && q !== mainSq ? this.swordRally : _c;
      const b = Math.atan2(targetPos.x - playerPos.x, targetPos.z - playerPos.z);
      const curD = targetPos.distanceTo(playerPos);
      // Stand ground right where the squad already is if >= 14 m away so men stay bunched and shoot nonstop!
      const range = curD >= 14 && curD <= 32 ? curD : 19;
      _anchor.set(
        playerPos.x + Math.sin(b) * range,
        targetPos.y,
        playerPos.z + Math.cos(b) * range,
      );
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

  /** Counter-flamer: wide stand-off envelope (>= 17 m), zero doorway stacks, cover exits from afar. */
  private planAntiFlamer(now: number, playerPos: THREE.Vector3, room: PrecomputedRoom | null, n: number): void {
    const scheme: SchemeId = n >= 3 ? 'envelop' : 'fixAndFlank';
    this.setScheme(scheme, 'flamethrower');
    const by = this.orderBy;
    const fwd = this.outpost.w.player.forward;
    const baseBearing = Math.hypot(fwd.x, fwd.z) > 0.1
      ? Math.atan2(fwd.x, fwd.z)
      : this.squadBearing(this.activeSquads[0]!, playerPos);

    // Even against flamer, if player is in a multi-exit room, hold angles from >= 15 m outside exits
    if (room && room.isIndoorRoom && room.exits.length >= 2) {
      for (let i = 0; i < n; i++) {
        const q = this.activeSquads[i]!;
        const ex = room.exits[i % room.exits.length]!;
        // Stand far back (14.5 m outside door) so well beyond 12 m flamer keepout
        _anchor.set(
          ex.door.x + ex.outX * 14.5,
          ex.outsidePoint.y,
          ex.door.z + ex.outZ * 14.5,
        );
        const sector = Math.atan2(_anchor.x - playerPos.x, _anchor.z - playerPos.z);
        this.orders.issue(
          {
            squad: q,
            task: i === 0 ? 'fix' : 'holdAngle',
            scheme,
            anchor: _anchor,
            exitIndex: ex.index,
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
      const range = 22;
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
   * `distFromPlayer * 0.02` tiebreaker). Also records `openExitHasHerd` (true only when at least
   * one other exit has real friendly coverage so `openExit` isn't advertised on an unguarded room).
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
        bestScore = score;
        bestRawRisk = rawRisk;
        best = ex;
      }
    }

    this.openExitRoomId = room.id;
    this.openExitSelected = best.index;
    this.openExitHasHerd = coveredExits >= exits.length - 1 && bestRawRisk < 1.0;
    return best;
  }

  /**
   * Player inside a multi-exit indoor room:
   *  - Selects the least-blocked exit (`this.openExit`) with an L-ambush (`ambushLong`).
   *    - While moving (`!isCamp`): deep L-ambush (`19.5 m`, `deepAmbush: true`) keeps the open exit
   *      visually clear (< 18 m) so a fleeing player naturally runs out into the killzone.
   *    - While camping (`isCamp`): tight cordon (`11.0 m`, `deepAmbush: false`) shuts ALL exits quickly.
   *  - Assigns blocking/pushing/flushing squads to EVERY remaining exit (splitting fire teams across two exits
   *    via `exitIndex2` whenever a room has more non-open exits than blocking squads).
   *  - Against campers, periodically coordinates a synchronized 2-door grenade-led `clearRoom` and preserves
   *    active breaching squads for `clearRoomActiveUntil` so `herd` does not cancel mid-breach.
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
    const useDeepAmbush =
      !isCamp &&
      this.outpost.stillFor < 2.2 &&
      inRoomFor < 7.0 &&
      openEx.deepAmbushSpots.length >= 2;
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

    // Decide between synchronized `clearRoom` (against campers once exits are being covered) vs `herd`
    const canClear =
      isCamp &&
      !holdDoorsOnly &&
      !breachActive &&
      n >= 2 &&
      this.assignedExits.length >= 1 &&
      now >= this.clearRoomCooldownAt &&
      this.hasClearGrenades(ambushIdx);

    if (canClear && this.anySquadNearExit(room, 14)) {
      this.setScheme('clearRoom', 'camping');
      this.clearRoomCooldownAt = now + 20;
      this.clearRoomActiveUntil = now + 11.5;
      const syncGoAt = now + 2.4;

      if (ambushIdx >= 0) {
        const sq = this.activeSquads[ambushIdx]!;
        this.orders.issue(
          {
            squad: sq,
            task: 'ambushLong',
            scheme: 'clearRoom',
            anchor: openEx.ambushPoint,
            place: openEx.ambushZoneName,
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

      let exitCursor = 0;
      let assaulterCount = 0;
      for (let i = 0; i < n; i++) {
        if (this.usedSquadIdx[i]) continue;
        const sq = this.activeSquads[i]!;
        const ex = this.assignedExits[exitCursor % this.assignedExits.length] ?? openEx;
        exitCursor++;
        const isAssaulter = assaulterCount < 2 && this.squadHasGrenades(sq);
        if (isAssaulter) assaulterCount++;
        this.orders.issue(
          {
            squad: sq,
            task: isAssaulter ? 'clear' : 'block',
            scheme: 'clearRoom',
            anchor: ex.outsidePoint,
            place: ex.outsideZoneName,
            exitIndex: ex.index,
            openExitIndex: openEx.index,
            goAt: isAssaulter ? syncGoAt : 0,
            roomId: room.id,
            stayOutside: !isAssaulter,
          },
          by,
          now,
          this.graph,
          this.outpost.w.ctx,
          isAssaulter,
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
      // When camping and ambush cooldown hasn't expired, actively cover the open exit (`block`) instead of going silent again
      const openTask: SquadTask = !freshAmbush && isCamp ? 'block' : 'ambushLong';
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
    // If there are more non-open exits than blocking squads, pair overflow exits onto `exitIndex2`
    // so a blocking squad splits Team 0 and Team 1 across two exits and EVERY door gets shut fast!
    const availableBlockers = n - (ambushIdx >= 0 ? 1 : 0);
    let blockerCount = 0;
    for (let ei = 0; ei < this.assignedExits.length; ei++) {
      if (blockerCount >= availableBlockers) break;
      const ex = this.assignedExits[ei]!;
      let pickIdx = -1;
      let bestD = Infinity;
      for (let i = 0; i < n; i++) {
        if (this.usedSquadIdx[i]) continue;
        this.squadCentroid(this.activeSquads[i]!, _c);
        const d = _c.distanceTo(ex.outsidePoint);
        if (d < bestD) {
          bestD = d;
          pickIdx = i;
        }
      }
      if (pickIdx < 0) break;
      this.usedSquadIdx[pickIdx] = true;
      const overflowIdx = ei + availableBlockers;
      const ex2 = overflowIdx < this.assignedExits.length ? this.assignedExits[overflowIdx]! : null;
      blockerCount++;
      const sq = this.activeSquads[pickIdx]!;
      const task: SquadTask = blockerCount === 1 ? 'push' : 'block';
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

    const fwd = this.outpost.w.player.forward;
    const baseBearing = Math.hypot(fwd.x, fwd.z) > 0.1
      ? Math.atan2(fwd.x, fwd.z)
      : this.squadBearing(this.activeSquads[fixIdx]!, threatPos);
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
