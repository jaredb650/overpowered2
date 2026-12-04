/**
 * The 7 scripted player bots required by Section 2.4 of Endless Humans: Overtime:
 *   1. camp      — holds a strong position/room corner and shoots approaching men.
 *   2. run       — moves continuously between rooms/lanes, flees through the least-blocked exit under pressure.
 *   3. strafe    — peeks, strafes, and repositions mid-fight.
 *   4. sword     — rushes enemies aggressively with the sword (`sword` / slash).
 *   5. flamer    — pushes close with the flamethrower (`kiln` / fire).
 *   6. wallshoot — fires penetrating rounds through cover/thin walls at spotted enemies.
 *   7. snipe     — holds long sightlines and engages at long range.
 */
import * as THREE from 'three';
import type { Ctx, DamageInfo } from '../../../src/core/contracts';
import type { Enemy } from '../../../src/enemies/Enemy';
import type { EnemyManager } from '../../../src/enemies/EnemyManager';
import { soldierOf, type Outpost } from '../../../src/enemies/outpost';
import { Route } from '../../../src/enemies/outpost/routes';
import type { Door } from '../../../src/enemies/outpost/squad';
import type { Player } from '../../../src/player/Player';
import type { World } from '../../../src/world/World';
import type { BenchMap, BotName } from './types';
import {
  MAP_PROFILES,
  THIN_COVER_MAX_COST,
  hasLineOfSight,
  probeWallShot,
  roomAt,
  roomExits,
  snapToNav,
} from './world';

export interface BotContext {
  ctx: Ctx;
  world: World;
  player: Player;
  manager: EnemyManager;
  outpost: Outpost;
  map: BenchMap;
  bot: BotName;
  doors: readonly { index: number; door: Door }[];
  /** Returns true when the bot has taken damage or a near-miss in the last ~2.5 s. */
  isUnderPressure: (now: number) => boolean;
  /** Called whenever the bot lands a hit that passed through thin cover. */
  onThroughThinHit: (enemy: Enemy, now: number) => void;
}

export interface BotWeaponState {
  current: string;
  fitted: Set<string>;
}

const _tmp = new THREE.Vector3();
const _goal = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _eyeTmp = new THREE.Vector3();

/** Weapon id each bot equips on `ctx.weapons.current`. */
export const BOT_WEAPON: Record<BotName, string> = {
  camp: 'smg',
  run: 'smg',
  strafe: 'smg',
  sword: 'sword',
  flamer: 'kiln',
  wallshoot: 'autocannon',
  snipe: 'sabot',
};

export class ScriptedBot {
  readonly weaponState: BotWeaponState;
  private readonly stations: THREE.Vector3[];
  private readonly route = new Route();
  private station = 0;
  private fireClock = 0;
  private turnClock = 0;
  private side = 1;
  private stuck = 0;
  private repathClock = 0;
  private fleeCooldown = 0;
  private repositionClock = 0;
  private sweepYaw = 0;
  private readonly campAnchor = new THREE.Vector3();
  private readonly lastSeenAt = new Map<number, number>();

  constructor(private readonly bc: BotContext) {
    const profile = MAP_PROFILES[bc.map][bc.bot];
    this.stations = profile.stations.map(pt => snapToNav(bc.world, pt, new THREE.Vector3()));
    this.campAnchor.copy(snapToNav(bc.world, profile.spawn, new THREE.Vector3()));
    this.weaponState = {
      current: BOT_WEAPON[bc.bot],
      fitted: new Set<string>(bc.bot === 'sword' ? ['swordEnergy'] : []),
    };
  }

  /** Places the bot at its starting position, snapped to the nav graph. */
  spawn(): void {
    const { player } = this.bc;
    player.teleport(this.campAnchor, 0);
    this.route.clear();
    this.station = 0;
    this.fireClock = 0.25;
    this.turnClock = 0;
    this.side = 1;
    this.stuck = 0;
    this.repathClock = 0;
    this.fleeCooldown = 0;
    this.repositionClock = 24;
    this.sweepYaw = 0;
    this.lastSeenAt.clear();
  }

  /** Runs one fixed simulation step (`dt` seconds): movement steering + weapon firing. */
  tick(dt: number, now: number): void {
    this.updateSpottedMemory(now);
    this.drive(dt, now);
    this.engage(dt, now);
  }

  private steer(to: THREE.Vector3): void {
    const p = this.bc.player;
    const dx = to.x - p.position.x;
    const dz = to.z - p.position.z;
    if (dx * dx + dz * dz < 1e-6) return;
    p.yaw = Math.atan2(-dx, -dz);
  }

  private clearMoveInputs(): void {
    const inp = this.bc.ctx.input;
    inp.simulate('forward', false);
    inp.simulate('back', false);
    inp.simulate('left', false);
    inp.simulate('right', false);
    inp.simulate('dash', false);
  }

  private followRoute(): boolean {
    const { player, ctx } = this.bc;
    if (this.route.count === 0 || this.route.done) {
      ctx.input.simulate('forward', false);
      return false;
    }
    const nx = this.route.x[this.route.next]!;
    const nz = this.route.z[this.route.next]!;
    if (Math.hypot(nx - player.position.x, nz - player.position.z) < 1.65) {
      this.route.next++;
    }
    if (this.route.done) {
      ctx.input.simulate('forward', false);
      return false;
    }
    this.steer(_tmp.set(this.route.x[this.route.next]!, player.position.y, this.route.z[this.route.next]!));
    ctx.input.simulate('forward', true);
    ctx.input.simulate('left', false);
    ctx.input.simulate('right', false);
    return true;
  }

  private routeTo(dest: THREE.Vector3): boolean {
    const { player, outpost } = this.bc;
    this.route.clear();
    const ok = outpost.routes.find(player.position, dest, this.route, null);
    this.route.next = 0;
    return ok && this.route.count > 0;
  }

  private fightingSoldiers(): Enemy[] {
    const out: Enemy[] = [];
    for (const e of this.bc.manager.alive) {
      if (e.pinned) continue;
      const s = soldierOf(e);
      if (!s || !s.fighting) continue;
      out.push(e);
    }
    return out;
  }

  private nearestVisibleSoldier(maxDist: number, preferFarthest = false): Enemy | null {
    const { player, ctx } = this.bc;
    let best: Enemy | null = null;
    let bestScore = preferFarthest ? -1 : maxDist;
    for (const e of this.fightingSoldiers()) {
      const d = e.position.distanceTo(player.position);
      if (d > maxDist) continue;
      const s = soldierOf(e)!;
      if (s.surrendered) continue;
      _eyeTmp.set(e.position.x, e.position.y + 1.35, e.position.z);
      if (!hasLineOfSight(ctx.physics, player.eye, _eyeTmp, maxDist)) continue;
      if (preferFarthest) {
        if (d > bestScore) {
          bestScore = d;
          best = e;
        }
      } else if (d < bestScore) {
        bestScore = d;
        best = e;
      }
    }
    return best;
  }

  private nearestFightingSoldier(maxDist = Infinity): Enemy | null {
    const { player } = this.bc;
    let best: Enemy | null = null;
    let bestD = maxDist;
    for (const e of this.fightingSoldiers()) {
      const d = e.position.distanceTo(player.position);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  /** Tracks recently seen enemies so `wallshoot` knows where enemies ducked behind cover. */
  private updateSpottedMemory(now: number): void {
    const { player, ctx } = this.bc;
    for (const e of this.fightingSoldiers()) {
      const d = e.position.distanceTo(player.position);
      if (d > 48) continue;
      _eyeTmp.set(e.position.x, e.position.y + 1.35, e.position.z);
      if (hasLineOfSight(ctx.physics, player.eye, _eyeTmp, 48)) {
        this.lastSeenAt.set(e.uid, now);
      }
    }
  }

  /**
   * Evaluates exits of the bot's current room and picks the safest (least enemy-covered) exit
   * for the `run` bot to flee through when under pressure.
   */
  private pickSafestExit(): THREE.Vector3 | null {
    const { world, player, doors, ctx } = this.bc;
    const room = roomAt(world, player.position);
    if (!room || !room.isIndoorRoom) return null;
    const exits = roomExits(room, doors);
    if (exits.length < 2) return null;

    const soldiers = this.fightingSoldiers();
    let bestDoor: (typeof exits)[number] | null = null;
    let bestRisk = Infinity;

    for (const ex of exits) {
      let risk = 0;
      const dx = ex.door.x;
      const dz = ex.door.z;
      const doorEye = _eyeTmp.set(dx, player.position.y + 1.2, dz);
      for (const e of soldiers) {
        const distToDoor = Math.hypot(e.position.x - dx, e.position.z - dz);
        if (distToDoor < 6) risk += 8 - distToDoor;
        else if (distToDoor < 18) {
          // Check if this enemy is watching / covering the exit door from outside.
          const side = (e.position.x - dx) * ex.outX + (e.position.z - dz) * ex.outZ;
          if (side > -1) {
            _tmp.set(e.position.x, e.position.y + 1.4, e.position.z);
            if (hasLineOfSight(ctx.physics, _tmp, doorEye, 19)) {
              risk += 3.5;
            }
          }
        }
      }
      // Small deterministic tie-breaker away from where the bot already is so it actually crosses the room out.
      const distFromPlayer = Math.hypot(player.position.x - dx, player.position.z - dz);
      risk += distFromPlayer * 0.02;
      if (risk < bestRisk) {
        bestRisk = risk;
        bestDoor = ex;
      }
    }

    if (!bestDoor) return null;
    // Target 7 m outside the chosen exit so the bot commits cleanly through the doorway.
    _goal.set(
      bestDoor.door.x + bestDoor.outX * 7,
      player.position.y,
      bestDoor.door.z + bestDoor.outZ * 7,
    );
    return snapToNav(world, [_goal.x, _goal.y, _goal.z], new THREE.Vector3(), 6);
  }

  private drive(dt: number, now: number): void {
    const { bot, player, ctx } = this.bc;
    this.turnClock -= dt;
    this.repathClock -= dt;
    this.fleeCooldown -= dt;
    this.repositionClock -= dt;

    if (bot === 'camp') {
      // Holds strong corner position; returns if pushed > 1.5 m off anchor.
      this.clearMoveInputs();
      const off = Math.hypot(player.position.x - this.campAnchor.x, player.position.z - this.campAnchor.z);
      if (off > 1.5) {
        this.steer(this.campAnchor);
        ctx.input.simulate('forward', true);
      } else {
        const vis = this.nearestVisibleSoldier(42);
        if (vis) this.steer(vis.position);
        else {
          this.sweepYaw += dt * 0.45;
          player.yaw = Math.sin(this.sweepYaw) * 0.9;
        }
      }
      return;
    }

    if (bot === 'run') {
      // Continuously moves between rooms; under heavy pressure actively chooses the safest (open) exit.
      const pressured = this.bc.isUnderPressure(now);
      if (pressured && this.fleeCooldown <= 0) {
        const safeOut = this.pickSafestExit();
        if (safeOut && this.routeTo(safeOut)) {
          this.fleeCooldown = 3.2;
          this.stuck = 0;
        }
      }

      this.stuck = player.speed < 2.2 ? this.stuck + dt : 0;
      if (this.route.count === 0 || this.route.done || this.stuck > 0.7) {
        this.stuck = 0;
        this.station = (this.station + 1) % this.stations.length;
        this.routeTo(this.stations[this.station]!);
      }
      this.followRoute();
      return;
    }

    if (bot === 'strafe') {
      const near = this.nearestFightingSoldier(55);
      const nearD = near ? near.position.distanceTo(player.position) : 99;
      const moving = this.route.count > 0 && !this.route.done;

      if (!moving && (nearD < 5.0 || this.repositionClock <= 0)) {
        this.repositionClock = 35 + Math.random() * 10;
        this.station = (this.station + 1) % this.stations.length;
        this.routeTo(this.stations[this.station]!);
      }
      if (this.route.count > 0 && !this.route.done) {
        this.stuck = player.speed < 1.8 ? this.stuck + dt : 0;
        if (this.stuck > 0.8) {
          this.route.clear();
          this.stuck = 0;
        } else if (this.followRoute()) {
          return;
        }
      }
      ctx.input.simulate('forward', false);
      if (this.turnClock <= 0) {
        this.turnClock = 0.65 + Math.random() * 0.65;
        this.side = -this.side;
        ctx.input.simulate('left', this.side < 0);
        ctx.input.simulate('right', this.side > 0);
      }
      const vis = this.nearestVisibleSoldier(48) ?? near;
      if (vis) this.steer(vis.position);
      return;
    }

    if (bot === 'sword') {
      // Aggressively rushes the nearest fighting soldier to melee range.
      const target = this.nearestFightingSoldier(90);
      this.stuck = player.speed < 2.0 ? this.stuck + dt : 0;
      if (target) {
        const d = target.position.distanceTo(player.position);
        if (d < 4.5) {
          this.route.clear();
          this.steer(target.position);
          ctx.input.simulate('forward', d > 1.7);
          ctx.input.simulate('left', false);
          ctx.input.simulate('right', false);
          ctx.input.simulate('dash', false);
          return;
        }
        if (this.repathClock <= 0 || this.route.done || this.stuck > 0.6) {
          this.repathClock = 0.7;
          this.stuck = 0;
          this.routeTo(target.position);
        }
        if (this.followRoute()) {
          ctx.input.simulate('dash', d > 5.5 && d < 12 && Math.random() < 0.08);
          return;
        }
      }
      if (this.route.count === 0 || this.route.done || this.stuck > 0.7) {
        this.stuck = 0;
        this.station = (this.station + 1) % this.stations.length;
        this.routeTo(this.stations[this.station]!);
      }
      this.followRoute();
      return;
    }

    if (bot === 'flamer') {
      // Pushes into close quarters (<= 8 m) against the nearest enemy / cluster.
      const target = this.nearestFightingSoldier(80);
      this.stuck = player.speed < 1.8 ? this.stuck + dt : 0;
      if (target) {
        const d = target.position.distanceTo(player.position);
        if (d < 8.5 && hasLineOfSight(ctx.physics, player.eye, _eyeTmp.set(target.position.x, target.position.y + 1.3, target.position.z), 12)) {
          this.route.clear();
          this.steer(target.position);
          ctx.input.simulate('forward', d > 4.2);
          if (this.turnClock <= 0) {
            this.turnClock = 0.8 + Math.random() * 0.5;
            this.side = -this.side;
          }
          ctx.input.simulate('left', this.side < 0);
          ctx.input.simulate('right', this.side > 0);
          return;
        }
        if (this.repathClock <= 0 || this.route.done || this.stuck > 0.7) {
          this.repathClock = 1.0;
          this.stuck = 0;
          this.routeTo(target.position);
        }
        if (this.followRoute()) return;
      }
      if (this.route.count === 0 || this.route.done || this.stuck > 0.8) {
        this.stuck = 0;
        this.station = (this.station + 1) % this.stations.length;
        this.routeTo(this.stations[this.station]!);
      }
      this.followRoute();
      return;
    }

    if (bot === 'wallshoot') {
      // Moves between rooms rich in thin cover; pauses to strafe & fire when enemies are nearby.
      const near = this.nearestFightingSoldier(32);
      const moving = this.route.count > 0 && !this.route.done;
      this.stuck = player.speed < 1.8 ? this.stuck + dt : 0;
      if (!moving && (!near || this.repositionClock <= 0)) {
        this.repositionClock = 18 + Math.random() * 6;
        this.station = (this.station + 1) % this.stations.length;
        this.routeTo(this.stations[this.station]!);
      }
      if (this.route.count > 0 && !this.route.done) {
        if (this.stuck > 0.8) {
          this.route.clear();
          this.stuck = 0;
        } else if (this.followRoute()) {
          return;
        }
      }
      ctx.input.simulate('forward', false);
      if (this.turnClock <= 0) {
        this.turnClock = 0.9 + Math.random() * 0.7;
        this.side = -this.side;
        ctx.input.simulate('left', this.side < 0);
        ctx.input.simulate('right', this.side > 0);
      }
      if (near) this.steer(near.position);
      return;
    }

    if (bot === 'snipe') {
      // Holds long sightlines; repositions if an enemy closes inside 12 m or no LOS target for a while.
      const near = this.nearestFightingSoldier(65);
      const nearD = near ? near.position.distanceTo(player.position) : 99;
      const moving = this.route.count > 0 && !this.route.done;
      this.stuck = player.speed < 1.8 ? this.stuck + dt : 0;
      if (!moving && (nearD < 12 || this.repositionClock <= 0)) {
        this.repositionClock = 26 + Math.random() * 8;
        this.station = (this.station + 1) % this.stations.length;
        this.routeTo(this.stations[this.station]!);
      }
      if (this.route.count > 0 && !this.route.done) {
        if (this.stuck > 0.9) {
          this.route.clear();
          this.stuck = 0;
        } else if (this.followRoute()) {
          return;
        }
      }
      this.clearMoveInputs();
      const target = this.nearestVisibleSoldier(68, true) ?? near;
      if (target) this.steer(target.position);
    }
  }

  private dealDamage(
    target: Enemy,
    amount: number,
    type: DamageInfo['type'],
    source: string,
    extra: Partial<DamageInfo> & { throughWall?: boolean; throughCover?: boolean } = {},
  ): void {
    const { player, manager } = this.bc;
    _dir.subVectors(target.center, player.eye);
    const len = _dir.length();
    if (len > 1e-4) _dir.multiplyScalar(1 / len);
    else _dir.set(0, 0, -1);

    const payload: DamageInfo & { throughWall?: boolean; throughCover?: boolean } = {
      amount,
      type,
      point: target.center.clone(),
      dir: _dir.clone(),
      force: 0,
      source,
      region: 'chest',
      ...extra,
    };
    manager.applyDamage(target, payload);
  }

  private engage(dt: number, now: number): void {
    this.fireClock -= dt;
    if (this.fireClock > 0) return;

    const { bot, player, ctx } = this.bc;

    if (bot === 'sword') {
      let best: Enemy | null = null;
      let bestD = 3.7;
      for (const e of this.fightingSoldiers()) {
        const d = e.position.distanceTo(player.position);
        if (d < bestD) {
          bestD = d;
          best = e;
        }
      }
      if (!best) return;
      this.fireClock = 0.42;
      this.steer(best.position);
      ctx.events.emit('weapon:fired', {
        weapon: 'sword',
        origin: player.eye.clone(),
        dir: best.center.clone().sub(player.eye).normalize(),
      });
      this.dealDamage(best, 110, 'slash', 'sword', { severMult: 1.5 });
      return;
    }

    if (bot === 'flamer') {
      const target = this.nearestVisibleSoldier(11.5);
      if (!target) return;
      this.fireClock = 0.18;
      this.steer(target.position);
      ctx.events.emit('weapon:fired', {
        weapon: 'kiln',
        origin: player.eye.clone(),
        dir: target.center.clone().sub(player.eye).normalize(),
      });
      // Flame stream hits primary target and nearby men within 2.2 m of the flame cone.
      for (const e of this.fightingSoldiers()) {
        const d = e.position.distanceTo(player.position);
        if (d > 11.5) continue;
        if (e !== target && e.position.distanceTo(target.position) > 2.2) continue;
        this.dealDamage(e, 19, 'fire', 'kiln');
      }
      return;
    }

    if (bot === 'wallshoot') {
      // First look for any enemy behind thin cover (spotted recently or within 34 m) and shoot through it!
      let wallTarget: Enemy | null = null;
      let wallDist = 36;
      for (const e of this.fightingSoldiers()) {
        const d = e.position.distanceTo(player.position);
        if (d >= wallDist || d < 2.0) continue;
        const s = soldierOf(e)!;
        // Target enemies taking cover / recently spotted / within thin-wall sensing range.
        const seenRecently = now - (this.lastSeenAt.get(e.uid) ?? -99) < 12;
        if (!seenRecently && !s.spot && d > 22) continue;
        const probe = probeWallShot(ctx.physics, player.eye, e.center, THIN_COVER_MAX_COST);
        if (probe.canPenetrate && probe.isThin) {
          wallTarget = e;
          wallDist = d;
        }
      }

      if (wallTarget) {
        this.fireClock = 0.34;
        this.steer(wallTarget.position);
        ctx.events.emit('weapon:fired', {
          weapon: 'autocannon',
          origin: player.eye.clone(),
          dir: wallTarget.center.clone().sub(player.eye).normalize(),
        });
        if (Math.random() < 0.72) {
          this.bc.onThroughThinHit(wallTarget, now);
          this.dealDamage(wallTarget, 30, 'bullet', 'autocannon', {
            load: 'ap',
            armorPiercing: true,
            throughWall: true,
            throughCover: true,
          });
        }
        return;
      }

      // Fallback: shoot exposed targets to keep pressure up and drive squads into cover.
      const vis = this.nearestVisibleSoldier(38);
      if (!vis) return;
      this.fireClock = 0.36;
      this.steer(vis.position);
      ctx.events.emit('weapon:fired', {
        weapon: 'autocannon',
        origin: player.eye.clone(),
        dir: vis.center.clone().sub(player.eye).normalize(),
      });
      if (Math.random() < 0.5) {
        this.dealDamage(vis, 24, 'bullet', 'autocannon', { load: 'ap', armorPiercing: true });
      }
      return;
    }

    if (bot === 'snipe') {
      const target = this.nearestVisibleSoldier(68, true);
      if (!target) return;
      this.fireClock = 1.05;
      this.steer(target.position);
      ctx.events.emit('weapon:fired', {
        weapon: 'sabot',
        origin: player.eye.clone(),
        dir: target.center.clone().sub(player.eye).normalize(),
      });
      if (Math.random() < 0.72) {
        this.dealDamage(target, 75, 'bullet', 'sabot', { armorPiercing: true });
      }
      return;
    }

    // camp, run, strafe: standard rifle/SMG engagement
    const maxRange = bot === 'camp' ? 40 : bot === 'strafe' ? 42 : 34;
    const vis = this.nearestVisibleSoldier(maxRange);
    if (!vis) return;
    this.fireClock = bot === 'camp' ? 0.28 : bot === 'strafe' ? 0.3 : 0.45;
    if (bot !== 'run') this.steer(vis.position);
    ctx.events.emit('weapon:fired', {
      weapon: 'smg',
      origin: player.eye.clone(),
      dir: vis.center.clone().sub(player.eye).normalize(),
    });
    const hitChance = bot === 'camp' ? 0.55 : bot === 'strafe' ? 0.5 : 0.35;
    const dmg = bot === 'camp' ? 24 : bot === 'strafe' ? 22 : 18;
    if (Math.random() < hitChance) {
      this.dealDamage(vis, dmg, 'bullet', 'smg');
    }
  }
}
