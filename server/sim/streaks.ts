/**
 * Streaks and brain chips (docs/proposals/pvp.md sections 3.4 and 5).
 *
 * STREAKS. A player's streak score climbs with what they do in one life (a kill 100, a headshot 25 more, an assist 50, a
 * capture 200, a vehicle 250, a Frame 350) and is back to nothing when they die. With the `pure_killstreaks` mutator only
 * kills count, one each. When the score reaches the price of one of the three streaks in their loadout, that streak is
 * banked: it is theirs to call until they do, death or no death. A kill made by a streak in the air is worth 25, so a
 * gunship does not pay for the next gunship.
 *
 *   recon_drone      a drone over the caller for 12 s: the whole team sees enemies on the radar. 120 HP: shoot it down.
 *   procurement_pod  3 s after the call, a Tier 1 or 2 weapon and 100 armor land on the marker. Anyone may take them.
 *   sentry           a turret for 45 s, 500 HP: fires on enemies in sight within 25 m, and on aircraft within 60 m.
 *   airstrike        2.5 s of warning, then eight bombs along the caller's line. A roof stops a bomb.
 *   warthog          2 s of warning, then a gun run down the lane. Open sky only.
 *   distraint_drop   4 s of warning, then the caller's own Distraint Frame lands on the marker (vehicle maps).
 *   orbital_lance    a pillar of light for 2.5 s, then a beam for 6 s that follows the caller's aim.
 *   ac130            a gunship circles for 35 s and shells whoever it can see. 1,500 HP; three Quiver hits bring it down.
 *   tactical_nuke    a 10 s siren over the whole map, then the match is over and the caller's side has won it.
 *
 * BRAIN CHIPS. Sonar, Thermal, Gun Kata, Signal Jammer. Never Focus: it is slow motion, and PVP has none. The cooldowns
 * are kept here, so a client cannot fire one early. A Signal Jammer hides its wearer from Sonar, sentries, the gunship and
 * missile locks; on the radar (a recon drone, an Uplink sweep) it also covers team mates within
 * `JAMMER_COUNTER_RECON_RADIUS_M` of the wearer.
 *
 * Everything this file does to the world goes through `StreakHost`.
 */
import {
  PVP_BRAIN_CHIPS, PVP_INSTAKILL_DAMAGE, PVP_KATA_HALF_ANGLE, PVP_KATA_MIN_CHARGE, PVP_PICKUP_TIERS, PVP_SCORE, PVP_STRAFE_HEADING_M, PVP_STRAFE_RUNS,
  PVP_STREAKS, PVP_WEAPON_STATS, pvpChipWaitSec, strafeBlastAt, strafeLaneM, strafeRunSec,
} from '../../src/pvp/balance';
import type { FrameLoadout } from '../../src/frame/loadout';
import type { PvpStreakEventKind } from '../../src/net/pvpWire';
import type {
  PvpBrainChipId, PvpDamageSourceId, PvpFacilityKind, PvpMapLayout, PvpPickupWeaponId, PvpStreakId, PvpTeam,
} from '../../src/pvp/types';
import type { HeadlessPhysics } from '../../src/world/kit/nullKit';
import { LID as SANDGLASS_LID } from '../../src/world/map/sandglass/plan';
import { aimDir, EYE_STAND, type Vec3 } from './lagcomp';
import { projectileSpec, type BlastSpec, type ProjectileSpec } from './projectiles';

/** A Signal Jammer also hides team mates this close from a recon sweep. */
export const JAMMER_COUNTER_RECON_RADIUS_M = 12;
/** Metres overhead within which something solid is a roof. Further up is the map's own lid, which is sky to a streak (`openSky`). */
export const ROOF_SEARCH_M = 24;
/** Metres from the caller a sentry may be set down. */
export const SENTRY_PLACE_M = 14;
export const SENTRY = { rangeM: 25, airRangeM: 60, roundsPerSec: 10, damage: 14, airDamage: 30, acquireSec: 0.4 } as const;
/**
 * Where the bombs fall and how fast the gun walks its lane are the shared rows (`PVP_STRAFE_RUNS`, src/pvp/balance.ts), which
 * every client draws its blasts from: what a player sees land is what hurts. What each bomb and round does is the server's.
 */
const BOMB_RUN = PVP_STRAFE_RUNS.airstrike, GUN_RUN = PVP_STRAFE_RUNS.warthog;
/** Metres a second a bomb falls at: it is let go `BOMB_RUN.fallSec` above its mark. */
const BOMB_FALL_MPS = 110;
export const AIRSTRIKE = { bombs: BOMB_RUN.count, spacingM: BOMB_RUN.spacing, everySec: 1 / BOMB_RUN.perSec, radius: BOMB_RUN.radius, damage: 260, direct: 300 } as const;
export const WARTHOG = { laneM: strafeLaneM(GUN_RUN), runSec: strafeRunSec(GUN_RUN), roundsPerSec: 60, radius: 2.6, damage: 95 } as const;
export const ORBITAL_LANCE = { radiusM: 3.2, damagePerSec: 450, vehiclePerSec: 700, steerMps: 5 } as const;
export const AC130 = { small: { everySec: 0.8, radius: 5, damage: 170, direct: 150 }, big: { everySec: 5, radius: 9, damage: 380, direct: 300 } } as const;
export const POD = { armor: 100, lifeSec: 60 } as const;
/** How far the brain chip must be charged (0..1) for Gun Kata to go off. The client's and the Quick Host's number too. */
export const KATA_MIN_CHARGE = PVP_KATA_MIN_CHARGE;
/** Gun Kata reaches enemies inside this half angle of where the wearer looks: the cone the client marks its targets in. */
export const KATA_HALF_ANGLE = PVP_KATA_HALF_ANGLE;

/** What the streaks read of a player. The server's player record fits. */
export interface StreakActor {
  readonly slot: number;
  team: PvpTeam;
  readonly alive: boolean;
  /** The floor under the feet. */
  readonly pos: number[];
  readonly yaw: number;
  readonly pitch: number;
  readonly vehicleSlot: number;
  readonly spawnShieldUntilMs: number;
  readonly loadout: { streaks: readonly PvpStreakId[]; brainChip: PvpBrainChipId; pistol: PvpDamageSourceId; frameLoadout: FrameLoadout };
}

export interface StreakDamage {
  attacker: number;
  source: PvpDamageSourceId;
  /** Done by a streak in the air: worth 25 toward the next one. */
  aerial: boolean;
  point: Vec3;
  dir: Vec3;
}

export interface StreakEvent {
  event: PvpStreakEventKind;
  streak: PvpStreakId;
  owner: number;
  team: PvpTeam;
  id: number;
  pos: Vec3;
  durationMs: number;
}

export interface StreakRules {
  /** False under the `no_streaks` mutator. */
  enabled: boolean;
  pureKillstreaks: boolean;
  /** Free-for-all: everyone else is an enemy. */
  ffa: boolean;
  /** The mode's say: no aerial streaks in a round of one life. */
  allows(id: PvpStreakId): boolean;
  scoreMult(team: PvpTeam): number;
  facilityHeld(team: PvpTeam, kind: PvpFacilityKind): boolean;
}

export interface StreakHost {
  readonly timeMs: number;
  readonly physics: HeadlessPhysics | null;
  readonly layout: PvpMapLayout;
  readonly bounds: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number };
  readonly rules: StreakRules;
  actors(): Iterable<StreakActor>;
  actor(slot: number): StreakActor | null;
  damagePlayer(slot: number, amount: number, info: StreakDamage): void;
  explode(center: readonly number[], blast: BlastSpec): void;
  spawnProjectile(spec: ProjectileSpec, origin: readonly number[], dir: readonly number[], ownerSlot: number, ownerTeam: PvpTeam): void;
  /** Leaves a weapon on the ground (a Procurement Pod's). */
  dropWeapon(weapon: PvpPickupWeaponId, ammo: number, pos: readonly number[], opts: { lifeSec: number; armor: number }): void;
  /** Lands a Distraint Frame. Returns its vehicle id, or -1 if there is no room for one more. */
  spawnFrame(pos: readonly number[], yaw: number, team: PvpTeam, ownerSlot: number, loadout: FrameLoadout): number;
  /** Enemy aircraft a sentry may fire on: their id and where they are. */
  airTargets?(team: PvpTeam, ownerSlot: number): { id: number; pos: readonly number[] }[];
  damageVehicle?(id: number, amount: number, attacker: number, source: PvpDamageSourceId): void;
  /** Vehicles under a beam. */
  vehiclesNear?(center: Vec3, radius: number): { id: number; dist: number }[];
  /** Where a player is looking: the first solid thing along their aim. */
  aimPoint(slot: number): Vec3 | null;
  event(e: StreakEvent): void;
  announce(text: string): void;
  /** One line to one player. */
  notify(slot: number, text: string): void;
  /** The Tactical Nuke: the match is over. */
  endMatch(team: PvpTeam, slot: number): void;
  random(): number;
}

export type StreakScoreKind = 'kill' | 'headshot' | 'assist' | 'capture' | 'vehicleKill' | 'mechKill' | 'aerialKill' | 'objective';

interface PlayerStreaks {
  /** Streak score this life. */
  score: number;
  /** Kills this life. */
  kills: number;
  /** Earned and not yet called. */
  banked: Set<PvpStreakId>;
  /** Already earned once this life: a streak is not earned twice without dying. */
  earned: Set<PvpStreakId>;
  cooldownUntil: Map<PvpStreakId, number>;
  chipReadyAtMs: number;
  jammerUntilMs: number;
  thermalOn: boolean;
}

/** A call-in that is in the world: on its way, running, or a thing that can be shot. */
export interface StreakInstance {
  id: number;
  streak: PvpStreakId;
  owner: number;
  team: PvpTeam;
  pos: Vec3;
  /**
   * Where it was called to, on the ground: what 'called' carries, and where a client draws the ring. For a drone and a
   * gunship `pos` is the thing in the sky that can be shot, which 'active' carries.
   */
  mark: Vec3;
  yaw: number;
  /** The server time its warning ends and it starts to act. */
  startMs: number;
  endMs: number;
  /** 0: it cannot be shot. */
  hp: number;
  maxHp: number;
  /** Metres: how big a target it is. */
  radius: number;
  started: boolean;
  /** Seconds banked toward its next shot, bomb or round. */
  fire: number;
  /** A second timer: the gunship's big gun, the sentry's time on its target. */
  fire2: number;
  /** Bombs dropped, or the slot a sentry is on. */
  count: number;
  /** The gunship's place on its circle, radians. */
  angle: number;
  /** Server time of the last 'active' event that carried a new position. */
  toldMs: number;
}

export interface ChipResult {
  ok: boolean;
  chip: PvpBrainChipId;
  /** Why not, when it did not go off. */
  reason: string;
  /** Sonar: the enemies it showed. */
  pinged: number[];
  /** Gun Kata: the enemies it shot. */
  struck: number[];
}

export interface StreakRequestResult { ok: boolean; reason: string; id: number }

const cost = (id: PvpStreakId, pure: boolean): number => (pure ? PVP_STREAKS[id].killCost : PVP_STREAKS[id].scoreCost);
const SCORE: Readonly<Record<StreakScoreKind, number>> = {
  kill: PVP_SCORE.kill, headshot: PVP_SCORE.headshotBonus, assist: PVP_SCORE.assist, capture: PVP_SCORE.capture,
  vehicleKill: PVP_SCORE.vehicleKill, mechKill: PVP_SCORE.mechKill, aerialKill: PVP_SCORE.aerialStreakKill, objective: 0,
};
/** The streaks whose kills come from the air. */
export const AERIAL_STREAKS: readonly PvpStreakId[] = ['airstrike', 'warthog', 'orbital_lance', 'ac130', 'tactical_nuke'];
export const isAerialStreak = (source: string): boolean => (AERIAL_STREAKS as readonly string[]).includes(source);

export class StreakSystem {
  readonly instances: StreakInstance[] = [];
  private readonly bombAt = { x: 0, z: 0 };
  private readonly players = new Map<number, PlayerStreaks>();
  /** Sonar and Uplink sweeps that are still showing: who sees, whom, until when. `slots` null: every enemy. */
  private readonly reveals: { team: PvpTeam; owner: number; slots: Set<number> | null; untilMs: number }[] = [];
  private nextId = 1;

  constructor(private readonly host: StreakHost) {}

  // ---- players ----

  private of(slot: number): PlayerStreaks {
    let s = this.players.get(slot);
    if (!s) {
      s = { score: 0, kills: 0, banked: new Set(), earned: new Set(), cooldownUntil: new Map(), chipReadyAtMs: 0, jammerUntilMs: 0, thermalOn: false };
      this.players.set(slot, s);
    }
    return s;
  }

  /** A slot was given to somebody new, or the match started again. */
  resetPlayer(slot: number): void {
    this.players.delete(slot);
  }

  /** A new match: nobody has anything, nothing is in the air. */
  reset(): void {
    this.players.clear();
    this.instances.length = 0;
    this.reveals.length = 0;
  }

  /** Dying empties the streak score. What was already earned stays to be called. */
  onDeath(slot: number): void {
    const s = this.of(slot);
    s.score = 0;
    s.kills = 0;
    s.earned.clear();
    s.jammerUntilMs = 0;
    s.thermalOn = false;
  }

  /** What a streak is paid with: kills under `pure_killstreaks`, streak score otherwise. */
  progress(slot: number): number {
    const s = this.of(slot);
    return this.host.rules.pureKillstreaks ? s.kills : s.score;
  }

  banked(slot: number): readonly PvpStreakId[] {
    return [...this.of(slot).banked];
  }

  /** Gives a streak outright: an admin's hand, or a test's. */
  grant(slot: number, id: PvpStreakId): void {
    this.of(slot).banked.add(id);
  }

  /**
   * Something that counts toward a streak. `points` is for 'objective' (a mode's own award). Returns the streaks this
   * earned, if any.
   */
  addScore(slot: number, kind: StreakScoreKind, points = 0): PvpStreakId[] {
    const actor = this.host.actor(slot);
    if (!actor || !this.host.rules.enabled) return [];
    const s = this.of(slot);
    // A kill from the air is 25 of score, and no kill at all toward a pure killstreak.
    if (kind === 'kill') s.kills++;
    const base = kind === 'objective' ? points : SCORE[kind];
    s.score += base * this.host.rules.scoreMult(actor.team);
    const pure = this.host.rules.pureKillstreaks;
    const have = pure ? s.kills : s.score;
    const earned: PvpStreakId[] = [];
    for (const id of actor.loadout.streaks) {
      if (s.earned.has(id) || have < cost(id, pure)) continue;
      s.earned.add(id);
      s.banked.add(id);
      earned.push(id);
      this.host.event({ event: 'earned', streak: id, owner: slot, team: actor.team, id: 0, pos: [actor.pos[0]!, actor.pos[1]!, actor.pos[2]!], durationMs: 0 });
    }
    return earned;
  }

  // ---- calling one in ----

  /**
   * Is there nothing but sky over this point? A roof is something solid within `ROOF_SEARCH_M` overhead. Higher than that
   * is not a roof: an arena has an invisible lid far above its walls so a rocket jump stays on the site (Docket 2's is at
   * 29.5 m), and with the lid counted as a roof no air streak could ever be called there.
   */
  openSky(point: readonly number[]): boolean {
    const physics = this.host.physics;
    if (!physics) return true;
    const up = Math.min(ROOF_SEARCH_M, Math.max(4, this.host.bounds.y1 - point[1]! - 1));
    return physics.castRay({ x: point[0]!, y: point[1]! + 0.6, z: point[2]! }, { x: 0, y: 1, z: 0 }, up) === null;
  }

  /**
   * Metres of clear air over a point, up to `most`: how far above it a bomb may be let go, or a gun run may start, and
   * still reach it. Whatever is overhead (a roof, or the map's lid) is the limit: nothing is dropped from above it.
   */
  private clearAbove(point: readonly number[], most: number): number {
    const hit = this.host.physics?.castRay({ x: point[0]!, y: point[1]! + 0.6, z: point[2]! }, { x: 0, y: 1, z: 0 }, most);
    return hit ? Math.max(2, hit.dist - 0.4) : most;
  }

  private ground(point: readonly number[]): Vec3 {
    const y = this.host.physics?.groundHeightAt(point[0]!, point[2]!, point[1]! + 2.5, 40) ?? point[1]!;
    return [point[0]!, y, point[2]!];
  }

  private deny(actor: StreakActor, id: PvpStreakId, reason: string): StreakRequestResult {
    this.host.event({ event: 'denied', streak: id, owner: actor.slot, team: actor.team, id: 0, pos: [actor.pos[0]!, actor.pos[1]!, actor.pos[2]!], durationMs: 0 });
    this.host.notify(actor.slot, `${PVP_STREAKS[id].name} refused: ${reason}`);
    return { ok: false, reason, id: 0 };
  }

  /** A player calls a streak in on `target`, along `yaw`. Every reason it can be refused is checked here. */
  request(slot: number, id: PvpStreakId, target: readonly number[], yaw: number): StreakRequestResult {
    const host = this.host;
    const actor = host.actor(slot);
    if (!actor) return { ok: false, reason: 'no such player', id: 0 };
    const def = PVP_STREAKS[id];
    const s = this.of(slot);
    if (!host.rules.enabled) return this.deny(actor, id, 'streaks are off on this server.');
    if (!actor.alive) return this.deny(actor, id, 'the dead file nothing.');
    if (!s.banked.has(id)) return this.deny(actor, id, 'it has not been earned.');
    if (!host.rules.allows(id)) return this.deny(actor, id, 'not permitted in this mode.');
    if (def.vehicleMapOnly && !host.layout.vehiclesEnabled) return this.deny(actor, id, 'this site takes no vehicles.');
    if (id === 'distraint_drop' && !host.rules.facilityHeld(actor.team, 'mech_bay')) return this.deny(actor, id, 'your side does not hold the Mech Bay.');
    if (host.timeMs < (s.cooldownUntil.get(id) ?? 0)) return this.deny(actor, id, 'still cooling down.');
    const b = host.bounds;
    const at: Vec3 = [
      Math.min(b.x1, Math.max(b.x0, target[0]!)), Math.min(b.y1, Math.max(b.y0, target[1]!)), Math.min(b.z1, Math.max(b.z0, target[2]!)),
    ];
    const self: Vec3 = [actor.pos[0]!, actor.pos[1]!, actor.pos[2]!];
    let pos: Vec3 = at;
    if (id === 'recon_drone' || id === 'tactical_nuke' || id === 'ac130') pos = self;
    if (id === 'sentry') {
      // Set down by hand: within a few steps of the caller, on the ground.
      const d = Math.hypot(at[0] - self[0], at[2] - self[2]);
      pos = this.ground(d <= SENTRY_PLACE_M ? at : self);
    }
    if (id === 'procurement_pod' || id === 'distraint_drop') pos = this.ground(at);
    if (!def.indoorAllowed && id !== 'ac130' && !this.openSky(pos)) return this.deny(actor, id, 'there is a roof over the marker.');

    s.banked.delete(id);
    const now = host.timeMs;
    const warning = def.warningSec * 1000;
    const inst: StreakInstance = {
      id: this.nextId, streak: id, owner: slot, team: actor.team, pos, mark: [pos[0], pos[1], pos[2]], yaw, startMs: now + warning,
      endMs: now + warning + def.durationSec * 1000, hp: 0, maxHp: 0, radius: 0, started: false, fire: 0, fire2: 0, count: 0, angle: 0, toldMs: 0,
    };
    this.nextId = this.nextId >= 0xfffe ? 1 : this.nextId + 1;
    if (id === 'recon_drone') {
      // It hangs 18 m up, or just under whatever roof is lower than that.
      const roof = host.physics?.castRay({ x: pos[0], y: pos[1] + 2, z: pos[2] }, { x: 0, y: 1, z: 0 }, 16);
      inst.pos = [pos[0], pos[1] + (roof ? Math.max(2.5, roof.dist + 1) : 18), pos[2]];
      inst.hp = inst.maxHp = def.hp;
      inst.radius = 0.8;
    } else if (id === 'sentry') {
      inst.hp = inst.maxHp = def.hp;
      inst.radius = 0.9;
      inst.count = -1;
    } else if (id === 'ac130') {
      const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
      inst.hp = inst.maxHp = def.hp;
      inst.radius = 7;
      inst.angle = host.random() * Math.PI * 2;
      inst.pos = this.gunshipAt(inst.angle, cx, cz);
      // The ring it turns round: the middle of the map, at the caller's height.
      inst.mark = [cx, self[1], cz];
    } else if (id === 'tactical_nuke') {
      host.announce(`NOTICE OF SITE LIQUIDATION. ${Math.round(def.warningSec)} seconds.`);
      inst.endMs = now + warning;
    } else if (id === 'procurement_pod' || id === 'distraint_drop') {
      inst.endMs = now + warning;
    }
    this.instances.push(inst);
    host.event({ event: 'called', streak: id, owner: slot, team: actor.team, id: inst.id, pos: [inst.mark[0], inst.mark[1], inst.mark[2]], durationMs: Math.round(inst.endMs - now) });
    return { ok: true, reason: '', id: inst.id };
  }

  private gunshipAt(angle: number, cx: number, cz: number): Vec3 {
    const b = this.host.bounds;
    const r = Math.min(140, Math.max(30, Math.min(b.x1 - b.x0, b.z1 - b.z0) * 0.4));
    // Keep the whole 7 m hit sphere under Docket 2's containment lid so shells and return fire share a clear path.
    const ceiling = this.host.layout.mapId === 'sandglass' ? SANDGLASS_LID - 8 : b.y1 - 6;
    return [cx + Math.cos(angle) * r, Math.min(ceiling, Math.max(60, b.y0 + 110)), cz + Math.sin(angle) * r];
  }

  // ---- every tick ----

  step(dtMs: number): void {
    const host = this.host;
    const now = host.timeMs;
    const dt = dtMs / 1000;
    for (let i = this.reveals.length - 1; i >= 0; i--) if (now >= this.reveals[i]!.untilMs) this.reveals.splice(i, 1);
    for (const inst of [...this.instances]) {
      if (now < inst.startMs) continue;
      if (!inst.started) {
        inst.started = true;
        this.begin(inst);
        if (!this.instances.includes(inst)) continue;
      }
      this.run(inst, dt);
      if (this.instances.includes(inst) && now >= inst.endMs) this.end(inst, 'ended');
    }
  }

  /**
   * Tells every client about a call-in. What `pos` means is the wire's convention (src/pvp/streaks.ts reads it the same
   * from the Quick Host):
   *   'active', airstrike or warthog   a point `PVP_STRAFE_HEADING_M` further along the run: which way it goes
   *   'active', anything else          where it is now: the Orbital Lance's beam as it is steered, the drone or the
   *                                    gunship in the sky (the thing a player has to hit to bring it down)
   *   'ended', 'destroyed'             where it was
   */
  private tell(inst: StreakInstance, event: PvpStreakEventKind): void {
    let pos = inst.pos;
    if (event === 'active' && (inst.streak === 'airstrike' || inst.streak === 'warthog')) {
      const dir = aimDir(inst.yaw, 0);
      pos = [inst.mark[0] + dir[0] * PVP_STRAFE_HEADING_M, inst.mark[1], inst.mark[2] + dir[2] * PVP_STRAFE_HEADING_M];
    }
    this.host.event({
      event, streak: inst.streak, owner: inst.owner, team: inst.team, id: inst.id, pos: [pos[0], pos[1], pos[2]],
      durationMs: Math.max(0, Math.round(inst.endMs - this.host.timeMs)),
    });
  }

  private end(inst: StreakInstance, event: 'ended' | 'destroyed'): void {
    const i = this.instances.indexOf(inst);
    if (i < 0) return;
    this.instances.splice(i, 1);
    this.of(inst.owner).cooldownUntil.set(inst.streak, this.host.timeMs + PVP_STREAKS[inst.streak].cooldownSec * 1000);
    this.tell(inst, event);
  }

  /** Its warning is over. */
  private begin(inst: StreakInstance): void {
    const host = this.host;
    switch (inst.streak) {
      case 'procurement_pod': {
        const pool = [...PVP_PICKUP_TIERS[1].weapons, ...PVP_PICKUP_TIERS[2].weapons];
        const weapon = pool[Math.floor(host.random() * pool.length) % pool.length]!;
        host.dropWeapon(weapon, PVP_WEAPON_STATS[weapon].pvpPickupAmmo, inst.pos, { lifeSec: POD.lifeSec, armor: POD.armor });
        this.tell(inst, 'active');
        break;
      }
      case 'distraint_drop': {
        const owner = host.actor(inst.owner);
        const id = owner ? host.spawnFrame(inst.pos, inst.yaw, inst.team, inst.owner, owner.loadout.frameLoadout) : -1;
        if (id < 0) {
          // No room for another vehicle: the streak goes back in the bank.
          this.of(inst.owner).banked.add('distraint_drop');
          host.notify(inst.owner, 'Distraint Frame Drop refused: no room on the manifest. It is yours to call again.');
        } else this.tell(inst, 'active');
        break;
      }
      case 'tactical_nuke': {
        this.tell(inst, 'active');
        for (const a of [...host.actors()]) {
          if (!a.alive || a.slot === inst.owner || (!host.rules.ffa && a.team === inst.team)) continue;
          host.damagePlayer(a.slot, PVP_INSTAKILL_DAMAGE, { attacker: inst.owner, source: 'tactical_nuke', aerial: true, point: [a.pos[0]!, a.pos[1]!, a.pos[2]!], dir: [0, 1, 0] });
        }
        host.endMatch(inst.team, inst.owner);
        break;
      }
      default:
        this.tell(inst, 'active');
    }
  }

  private run(inst: StreakInstance, dt: number): void {
    switch (inst.streak) {
      case 'sentry': return this.runSentry(inst, dt);
      case 'airstrike': return this.runAirstrike(inst, dt);
      case 'warthog': return this.runWarthog(inst, dt);
      case 'orbital_lance': return this.runLance(inst, dt);
      case 'ac130': return this.runGunship(inst, dt);
      default: return;
    }
  }

  private hostile(inst: { owner: number; team: PvpTeam }, a: StreakActor): boolean {
    if (a.slot === inst.owner) return false;
    return this.host.rules.ffa || inst.team === 0 || a.team !== inst.team;
  }

  private runSentry(inst: StreakInstance, dt: number): void {
    const host = this.host;
    const muzzle = { x: inst.pos[0], y: inst.pos[1] + 1.2, z: inst.pos[2] };
    // Keep the target it has while it can still see it; otherwise the nearest it can.
    let target: StreakActor | null = null, best: number = SENTRY.rangeM;
    for (const a of host.actors()) {
      // A sentry is fooled by a jammer on the one it is looking at, not by one a few steps away.
      if (!a.alive || !this.hostile(inst, a) || a.vehicleSlot >= 0 || this.jammerOn(a.slot) || host.timeMs < a.spawnShieldUntilMs) continue;
      const d = Math.hypot(a.pos[0]! - inst.pos[0], a.pos[1]! - inst.pos[1], a.pos[2]! - inst.pos[2]);
      if (d > SENTRY.rangeM) continue;
      if (host.physics && !host.physics.hasLineOfSight(muzzle, { x: a.pos[0]!, y: a.pos[1]! + 1.0, z: a.pos[2]! })) continue;
      if (a.slot === inst.count) { target = a; best = -1; break; }
      if (d < best) { best = d; target = a; }
    }
    if (!target) {
      inst.count = -1;
      inst.fire2 = 0;
      // Nobody on the ground to shoot: an aircraft in reach will do.
      const air = host.airTargets?.(inst.team, inst.owner) ?? [];
      for (const v of air) {
        const d = Math.hypot(v.pos[0]! - inst.pos[0], v.pos[1]! - inst.pos[1], v.pos[2]! - inst.pos[2]);
        if (d > SENTRY.airRangeM) continue;
        if (host.physics && !host.physics.hasLineOfSight(muzzle, { x: v.pos[0]!, y: v.pos[1]!, z: v.pos[2]! })) continue;
        inst.fire += dt * SENTRY.roundsPerSec;
        while (inst.fire >= 1) { inst.fire -= 1; host.damageVehicle?.(v.id, SENTRY.airDamage, inst.owner, 'sentry'); }
        return;
      }
      inst.fire = 0;
      return;
    }
    if (target.slot !== inst.count) { inst.count = target.slot; inst.fire2 = 0; inst.fire = 0; }
    // It takes a moment to come round on a new target: time to get back behind the corner.
    inst.fire2 += dt;
    if (inst.fire2 < SENTRY.acquireSec) return;
    inst.fire += dt * SENTRY.roundsPerSec;
    const dx = target.pos[0]! - inst.pos[0], dy = target.pos[1]! + 1 - muzzle.y, dz = target.pos[2]! - inst.pos[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    while (inst.fire >= 1 && target.alive) {
      inst.fire -= 1;
      host.damagePlayer(target.slot, SENTRY.damage, {
        attacker: inst.owner, source: 'sentry', aerial: false, point: [target.pos[0]!, target.pos[1]! + 1, target.pos[2]!], dir: [dx / len, dy / len, dz / len],
      });
    }
  }

  private runAirstrike(inst: StreakInstance, dt: number): void {
    const host = this.host;
    inst.fire += dt;
    while (inst.count < AIRSTRIKE.bombs && inst.fire >= 0) {
      inst.fire -= AIRSTRIKE.everySec;
      // Along the caller's line, the marker in the middle of it: the shared row, bomb for bomb, so each lands on the blast
      // a client draws for it, `BOMB_RUN.fallSec` after it is let go.
      const dir = aimDir(inst.yaw, 0);
      strafeBlastAt(BOMB_RUN, inst.count, inst.pos[0], inst.pos[2], dir[0], dir[2], this.bombAt);
      // Let go under whatever is overhead, and timed to land when the row says: a lower drop falls slower.
      const drop = this.clearAbove([this.bombAt.x, inst.pos[1], this.bombAt.z], BOMB_FALL_MPS * BOMB_RUN.fallSec);
      const top = Math.min(host.bounds.y1 - 1, inst.pos[1] + drop);
      const spec = projectileSpec('bomb', 'airstrike', PVP_WEAPON_STATS.vehicle_bomb, {
        damage: AIRSTRIKE.direct, splashRadius: AIRSTRIKE.radius, splashDamage: AIRSTRIKE.damage, speed: Math.max(12, (top - inst.pos[1]) / BOMB_RUN.fallSec), gravity: 0,
        aerial: true, vehicleMult: 1.2,
      });
      host.spawnProjectile(spec, [this.bombAt.x, top, this.bombAt.z], [0, -1, 0], inst.owner, inst.team);
      inst.count++;
    }
    if (inst.count >= AIRSTRIKE.bombs && host.timeMs >= inst.startMs + AIRSTRIKE.bombs * AIRSTRIKE.everySec * 1000 + 1500) inst.endMs = Math.min(inst.endMs, host.timeMs);
  }

  private runWarthog(inst: StreakInstance, dt: number): void {
    const host = this.host;
    const ran = (host.timeMs - inst.startMs) / 1000;
    if (ran > WARTHOG.runSec) { inst.endMs = Math.min(inst.endMs, host.timeMs); return; }
    const dir = aimDir(inst.yaw, 0);
    inst.fire += dt * WARTHOG.roundsPerSec;
    while (inst.fire >= 1) {
      inst.fire -= 1;
      // Each round lands a little further down the lane, a little to one side.
      const along = (Math.min(1, ran / WARTHOG.runSec) - 0.5) * WARTHOG.laneM + (host.random() - 0.5) * 6;
      const side = (host.random() - 0.5) * 4;
      const tx = inst.pos[0] + dir[0] * along - dir[2] * side, tz = inst.pos[2] + dir[2] * along + dir[0] * side;
      // The run comes in under whatever is overhead of where it lands (a lid over the arena is not shot through).
      const high = this.clearAbove([tx, inst.pos[1], tz], 70);
      const lead = Math.min(24, high * 0.4);
      const from = { x: tx - dir[0] * lead, y: Math.min(host.bounds.y1 - 1, inst.pos[1] + high), z: tz - dir[2] * lead };
      const to = { x: tx - from.x, y: inst.pos[1] - 2 - from.y, z: tz - from.z };
      const len = Math.hypot(to.x, to.y, to.z) || 1;
      const hit = host.physics?.castRay(from, to, len + 30);
      const d = hit ? Math.max(0, hit.dist - 0.15) : len;
      host.explode([from.x + to.x / len * d, from.y + to.y / len * d, from.z + to.z / len * d], {
        radius: WARTHOG.radius, damage: WARTHOG.damage, source: 'warthog', ownerSlot: inst.owner, ownerTeam: inst.team, vehicleMult: 2.5, aerial: true,
      });
    }
  }

  private runLance(inst: StreakInstance, dt: number): void {
    const host = this.host;
    // The beam follows where its caller looks, at a walking pace: it can be outrun.
    const owner = host.actor(inst.owner);
    const aim = owner && owner.alive ? host.aimPoint(inst.owner) : null;
    if (aim) {
      const dx = aim[0] - inst.pos[0], dz = aim[2] - inst.pos[2];
      const d = Math.hypot(dx, dz);
      const step = Math.min(d, ORBITAL_LANCE.steerMps * dt);
      if (d > 1e-3) { inst.pos[0] += dx / d * step; inst.pos[2] += dz / d * step; inst.pos[1] += (aim[1] - inst.pos[1]) * Math.min(1, dt * 4); }
    }
    for (const a of [...host.actors()]) {
      if (!a.alive || (a.slot !== inst.owner && !this.hostile(inst, a))) continue;
      if (Math.hypot(a.pos[0]! - inst.pos[0], a.pos[2]! - inst.pos[2]) > ORBITAL_LANCE.radiusM) continue;
      // It comes straight down: a roof over the head is shelter.
      if (!this.openSky([a.pos[0]!, a.pos[1]! + 1.2, a.pos[2]!])) continue;
      host.damagePlayer(a.slot, ORBITAL_LANCE.damagePerSec * dt * (a.slot === inst.owner ? 0.5 : 1), {
        attacker: inst.owner, source: 'orbital_lance', aerial: true, point: [a.pos[0]!, a.pos[1]! + 1, a.pos[2]!], dir: [0, -1, 0],
      });
    }
    for (const v of host.vehiclesNear?.(inst.pos, ORBITAL_LANCE.radiusM + 2) ?? []) host.damageVehicle?.(v.id, ORBITAL_LANCE.vehiclePerSec * dt, inst.owner, 'orbital_lance');
    if (host.timeMs - inst.toldMs >= 250) { inst.toldMs = host.timeMs; this.tell(inst, 'active'); }
  }

  private runGunship(inst: StreakInstance, dt: number): void {
    const host = this.host;
    const b = host.bounds;
    inst.angle += 0.18 * dt;
    inst.pos = this.gunshipAt(inst.angle, (b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2);
    // Where it is, four times a second: a client draws it there, so the ship a player aims at is the ship that can be hit.
    if (host.timeMs - inst.toldMs >= 250) { inst.toldMs = host.timeMs; this.tell(inst, 'active'); }
    inst.fire += dt;
    inst.fire2 += dt;
    const big = inst.fire2 >= AC130.big.everySec;
    if (inst.fire < AC130.small.everySec && !big) return;
    // Whoever it can see from up there, the one nearest to where its caller is looking first.
    const from = { x: inst.pos[0], y: inst.pos[1], z: inst.pos[2] };
    const owner = host.actor(inst.owner);
    const aim = owner && owner.alive ? host.aimPoint(inst.owner) : null;
    let target: StreakActor | null = null, best = Infinity;
    for (const a of host.actors()) {
      if (!a.alive || !this.hostile(inst, a) || this.jammerOn(a.slot) || host.timeMs < a.spawnShieldUntilMs) continue;
      if (host.physics && !host.physics.hasLineOfSight(from, { x: a.pos[0]!, y: a.pos[1]! + 1.2, z: a.pos[2]! })) continue;
      const d = aim ? Math.hypot(a.pos[0]! - aim[0], a.pos[2]! - aim[2]) : host.random() * 100;
      if (d < best) { best = d; target = a; }
    }
    if (big) inst.fire2 = 0; else inst.fire = 0;
    if (!target) return;
    const gun = big ? AC130.big : AC130.small;
    // A shell is not a sniper round: it lands within a couple of metres of who it was meant for.
    const tx = target.pos[0]! + (host.random() - 0.5) * 4, ty = target.pos[1]! + 0.4, tz = target.pos[2]! + (host.random() - 0.5) * 4;
    const spec = projectileSpec('shell', 'ac130', PVP_WEAPON_STATS.vehicle_cannon, {
      damage: gun.direct, splashRadius: gun.radius, splashDamage: gun.damage, speed: 240, gravity: 0, aerial: true, lifeSec: 4, armorPiercing: false,
    });
    host.spawnProjectile(spec, inst.pos, [tx - inst.pos[0], ty - inst.pos[1], tz - inst.pos[2]], inst.owner, inst.team);
  }

  // ---- things that can be shot ----

  /** The first drone, sentry or gunship hostile to `shooter` along a ray, or null. */
  raycast(origin: readonly number[], dir: readonly number[], range: number, shooter: { slot: number; team: PvpTeam }): { id: number; dist: number } | null {
    let bestId = -1, bestDist = range;
    for (const inst of this.instances) {
      if (inst.hp <= 0 || !inst.started && inst.streak !== 'recon_drone' && inst.streak !== 'sentry') continue;
      if (inst.owner === shooter.slot || (!this.host.rules.ffa && shooter.team !== 0 && inst.team === shooter.team)) continue;
      const cy = inst.pos[1] + (inst.streak === 'sentry' ? 0.8 : 0);
      const mx = origin[0]! - inst.pos[0], my = origin[1]! - cy, mz = origin[2]! - inst.pos[2];
      const bq = mx * dir[0]! + my * dir[1]! + mz * dir[2]!;
      const c = mx * mx + my * my + mz * mz - inst.radius * inst.radius;
      if (c > 0 && bq > 0) continue;
      const disc = bq * bq - c;
      if (disc < 0) continue;
      const t = Math.max(0, -bq - Math.sqrt(disc));
      if (t < bestDist) { bestDist = t; bestId = inst.id; }
    }
    return bestId < 0 ? null : { id: bestId, dist: bestDist };
  }

  /** Hurts a drone, a sentry or the gunship. A Quiver missile takes a third of the gunship each. Returns true if it fell. */
  damageInstance(id: number, amount: number, source: PvpDamageSourceId): boolean {
    const inst = this.instances.find(i => i.id === id);
    if (!inst || inst.hp <= 0) return false;
    const dealt = inst.streak === 'ac130' && source === 'quiver' ? Math.max(amount, inst.maxHp / 3 + 1) : amount;
    inst.hp -= dealt;
    if (inst.hp > 0) return false;
    inst.hp = 0;
    this.end(inst, 'destroyed');
    return true;
  }

  /** A player left: what they called stays, but belongs to nobody who can be paid for it. Their sentry and drone go. */
  ownerGone(slot: number): void {
    for (const inst of [...this.instances]) if (inst.owner === slot && (inst.streak === 'sentry' || inst.streak === 'recon_drone')) this.end(inst, 'ended');
  }

  // ---- radar: who can see whom ----

  /** Is a recon drone of this team up, or one of its Uplink sweeps still showing? */
  reconActive(team: PvpTeam, viewerSlot = -1): boolean {
    const ffa = this.host.rules.ffa;
    for (const inst of this.instances) {
      if (inst.streak === 'recon_drone' && inst.started && (ffa ? inst.owner === viewerSlot : inst.team === team)) return true;
    }
    return this.reveals.some(r => r.slots === null && (ffa ? r.owner === viewerSlot : r.team === team));
  }

  /** A radar sweep for a whole team that needs no drone: a held Uplink's. */
  pulse(team: PvpTeam, seconds: number): void {
    this.reveals.push({ team, owner: -1, slots: null, untilMs: this.host.timeMs + seconds * 1000 });
    this.host.event({ event: 'active', streak: 'recon_drone', owner: 255, team, id: 0, pos: [0, 0, 0], durationMs: Math.round(seconds * 1000) });
  }

  /**
   * Hidden from electronics: wearing a live Signal Jammer, or standing within `JAMMER_COUNTER_RECON_RADIUS_M` of a team
   * mate who is.
   */
  isJammed(slot: number): boolean {
    const now = this.host.timeMs;
    if (now < (this.players.get(slot)?.jammerUntilMs ?? 0)) return true;
    const me = this.host.actor(slot);
    if (!me || me.team === 0) return false;
    for (const [other, s] of this.players) {
      if (other === slot || now >= s.jammerUntilMs) continue;
      const mate = this.host.actor(other);
      if (!mate || !mate.alive || mate.team !== me.team) continue;
      if (Math.hypot(mate.pos[0]! - me.pos[0]!, mate.pos[1]! - me.pos[1]!, mate.pos[2]! - me.pos[2]!) <= JAMMER_COUNTER_RECON_RADIUS_M) return true;
    }
    return false;
  }

  /** Only the wearer's own jammer: what breaks a missile lock and fools a sentry. */
  jammerOn(slot: number): boolean {
    return this.host.timeMs < (this.players.get(slot)?.jammerUntilMs ?? 0);
  }

  /** Does `viewer` have `target` on the radar? */
  isRevealed(viewer: { slot: number; team: PvpTeam }, targetSlot: number): boolean {
    const target = this.host.actor(targetSlot);
    if (!target || !target.alive || target.slot === viewer.slot) return false;
    if (!this.host.rules.ffa && viewer.team !== 0 && target.team === viewer.team) return false;
    if (this.isJammed(targetSlot)) return false;
    if (this.reconActive(viewer.team, viewer.slot)) return true;
    const ffa = this.host.rules.ffa;
    return this.reveals.some(r => r.slots?.has(targetSlot) === true && (ffa ? r.owner === viewer.slot : r.team === viewer.team));
  }

  // ---- brain chips ----

  chipReadyInMs(slot: number): number {
    return Math.max(0, this.of(slot).chipReadyAtMs - this.host.timeMs);
  }

  thermalOn(slot: number): boolean {
    return this.players.get(slot)?.thermalOn ?? false;
  }

  /**
   * The player pressed T. `charge` is how far they held it (0..1): Gun Kata needs it nearly full. The cooldown is the
   * server's, so the same press a second too soon does nothing.
   */
  activateChip(slot: number, charge = 1): ChipResult {
    const host = this.host;
    const actor = host.actor(slot);
    const res: ChipResult = { ok: false, chip: actor?.loadout.brainChip ?? 'sonar', reason: '', pinged: [], struck: [] };
    if (!actor || !actor.alive) { res.reason = 'dead'; return res; }
    const chip = actor.loadout.brainChip;
    const def = PVP_BRAIN_CHIPS[chip];
    const s = this.of(slot);
    const now = host.timeMs;
    if (chip === 'thermal') {
      // A pair of goggles: on, off, no wait.
      s.thermalOn = !s.thermalOn;
      res.ok = true;
      return res;
    }
    if (now < s.chipReadyAtMs) { res.reason = 'cooldown'; return res; }
    if (chip === 'sonar') {
      const seen = new Set<number>();
      for (const a of host.actors()) {
        if (!a.alive || a.slot === slot || (!host.rules.ffa && a.team === actor.team)) continue;
        if (Math.hypot(a.pos[0]! - actor.pos[0]!, a.pos[1]! - actor.pos[1]!, a.pos[2]! - actor.pos[2]!) > def.radiusM) continue;
        if (this.jammerOn(a.slot)) continue;
        seen.add(a.slot);
        host.notify(a.slot, 'SONAR PINGED');
      }
      this.reveals.push({ team: actor.team, owner: slot, slots: seen, untilMs: now + def.durationSec * 1000 });
      s.chipReadyAtMs = now + pvpChipWaitSec(chip) * 1000;
      res.pinged = [...seen];
      res.ok = true;
      return res;
    }
    if (chip === 'jammer') {
      s.jammerUntilMs = now + def.durationSec * 1000;
      // The wait starts when the jammer stops (`pvpChipWaitSec`: the client's clock for the key reads the same number).
      s.chipReadyAtMs = now + pvpChipWaitSec(chip) * 1000;
      res.ok = true;
      return res;
    }
    // Gun Kata: a burst at everyone in sight in front of the wearer.
    if (charge < KATA_MIN_CHARGE) { res.reason = 'not charged'; return res; }
    if (actor.vehicleSlot >= 0) { res.reason = 'in a vehicle'; return res; }
    const look = aimDir(actor.yaw, actor.pitch);
    const eye = { x: actor.pos[0]!, y: actor.pos[1]! + EYE_STAND, z: actor.pos[2]! };
    const minDot = Math.cos(KATA_HALF_ANGLE);
    for (const a of [...host.actors()]) {
      if (!a.alive || a.slot === slot || (!host.rules.ffa && a.team === actor.team) || a.vehicleSlot >= 0) continue;
      if (now < a.spawnShieldUntilMs) continue;
      const dx = a.pos[0]! - eye.x, dy = a.pos[1]! + 1 - eye.y, dz = a.pos[2]! - eye.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > def.radiusM || d < 1e-3) continue;
      if ((dx * look[0] + dy * look[1] + dz * look[2]) / d < minDot) continue;
      if (host.physics && !host.physics.hasLineOfSight(eye, { x: a.pos[0]!, y: a.pos[1]! + 1, z: a.pos[2]! })) continue;
      res.struck.push(a.slot);
      host.damagePlayer(a.slot, def.damage, { attacker: slot, source: actor.loadout.pistol, aerial: false, point: [a.pos[0]!, a.pos[1]! + 1, a.pos[2]!], dir: [dx / d, dy / d, dz / d] });
    }
    s.chipReadyAtMs = now + pvpChipWaitSec(chip) * 1000;
    res.ok = true;
    return res;
  }
}
