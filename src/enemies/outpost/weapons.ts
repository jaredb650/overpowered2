/**
 * The soldiers' weapons. All of these are the soldiers' own: the swarm's attacks are built so that speed is armour, and a human has to be
 * able to hit a player who runs. See aim.ts. Telegraphs stay: a muzzle glint on a burst, a pump before a shotgun, a laser before a rocket or
 * a sniper round, a ring under a grenade. What changed is that the warning is now worth heeding.
 */
import { SPOIL } from '../reactions';
import { duelHush } from '../bladework';
import * as THREE from 'three';
import type { MuzzleKind } from '../../core/contracts';
import type { EnemyId } from '../../core/gameplay';
import { clamp, rand, randomUnit } from '../../core/math';
import { hasGun, melee, muzzleOf, muzzleSocket, rocket, sniperShot } from '../attacks';
import type { AttackDef, AttackToken } from '../brain';
import type { Enemy } from '../Enemy';
import type { AiWorld } from '../aiWorld';
import { aimRound, interceptPoint, missRadius } from './aim';
import { AIM_BY_STATE } from './morale';
import { covered, TEAM } from './sniperTeam';
import { wardCast } from './ward';
import { calm, soldierOf, type Soldier } from './soldier';

/** Metres of scatter per metre of range when firing on a position, not a target. */
const SUPPRESS_SCATTER = 0.035;
const BLIND_SCATTER = 0.16;
const GRAVITY = 22;
const FRAG_RADIUS = 6.5;
const FRAG_DAMAGE = 62;
const FLASH_FUSE = 0.7;
/** Metres the aim point wanders per step past steady, for a hurt man with a heavy weapon. */
const WOUND_DRIFT = 0.8;
/** Seconds on a grenade a dying man let go of, and the push it gets from his hand. */
const LAST_FUSE = 1.9;
const LAST_ROLL = 1.6;
/** How much of its own flight a thrown grenade leads a target by. A throw is a guess. */
const THROW_LEAD = 0.6;
/** Rate a marksman's laser closes on where the target is going, in 1/s, for a regular. */
const LASER_RATE = 8;
const SNIPE_DAMAGE = 58;
/** A target that has stood still for this long gets the shot in the head. */
const SNIPE_STILL_SECONDS = 1;
const SNIPE_STILL_DAMAGE = 85;

const _muzzle = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _want = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _target = new THREE.Vector3();
const _rand = new THREE.Vector3();

/** An ally (src/allies) he can see and has turned on instead of the player. The allies' system sets it; nothing here does. */
export const atFoe = (s: Soldier): boolean => !s.blind && s.foe !== null && s.foe.alive;

/** Weapon up, rounds left, nerve holding, and something to shoot at: the player, an ally, or a position the squad wants kept down. */
export const canFire = (e: Enemy): boolean => {
  const s = soldierOf(e);
  return !!s && s.fighting && calm(s) && !s.silent && s.weapon === 'primary' && s.exposed && s.mag > 0 && s.reloadUntil === 0 && hasGun(e) && (s.sees || s.suppressing || s.blind || atFoe(s)) && !heldBack(s);
};

/** Keeps on-foot range identical while unlocking extended AA/AT engagement range against aircraft and vehicles. */
export const withinFootRange = (e: Enemy, footMax: number): boolean => {
  const s = soldierOf(e);
  if (!s) return false;
  if (atFoe(s)) return true;
  const p = s.squad.outpost.w.player;
  return p.airborne || p.mount !== 'foot' || e.dist <= footMax;
};

/** The same, but only on a target he can see. Rockets and sniper rounds are too few to spend on a guess. */
export const canAim = (e: Enemy): boolean => {
  const s = soldierOf(e);
  return !!s && s.fighting && calm(s) && !s.silent && s.weapon === 'primary' && s.exposed && s.sees && s.mag > 0 && s.reloadUntil === 0 && hasGun(e) && !heldBack(s);
};

/** The same, for a shotgun or a rocket, which are spent on an ally he can see as readily as on the player. */
export const canAimFoe = (e: Enemy): boolean => {
  const s = soldierOf(e);
  return !!s && s.fighting && calm(s) && !s.silent && s.weapon === 'primary' && s.exposed && (s.sees || atFoe(s)) && s.mag > 0 && s.reloadUntil === 0 && hasGun(e) && !heldBack(s);
};

/** Turns him on the ally for the shot. The arm pose follows the same target. */
export function faceFoe(e: Enemy, s: Soldier): void {
  e.face = 'lock';
  e.yaw = Math.atan2(s.foe!.center.x - e.position.x, s.foe!.center.z - e.position.z);
}

/** One hand and a pistol: on his feet with a target, or from the floor if it comes close enough. */
const canFireSidearm = (e: Enemy): boolean => {
  const s = soldierOf(e);
  if (!s || !calm(s) || s.silent || s.weapon !== 'sidearm' || s.mag <= 0 || s.reloadUntil > 0) return false;
  return s.downed ? !e.downed && s.sees : s.fighting && s.exposed && s.sees && !heldBack(s);
};

/** One of his own is in the way. Whether that stops him depends on who he is. */
const heldBack = (s: Soldier): boolean =>
  (duelHush.who.size > 0 && duelHush.who.has(s.e.quarry ?? s.squad.outpost.w.ctx.player)) || s.squad.outpost.captives.stopsFire(s);

/** Everything a shot needs that does not depend on the gun. */
export function nerveOf(s: Soldier, w: AiWorld): number {
  // A hit a moment ago has his aim off as well (`SPOIL` in reactions.ts): up to three times as wide for a third of a second.
  return AIM_BY_STATE[s.state] * s.injuries.aimNow(w.now) * (1 + (SPOIL.wide - 1) * s.e.shaken);
}

export interface GunSpec {
  name: string;
  range: readonly [number, number];
  shots: number;
  gap: number;
  damage: number;
  speed: number;
  windup: number;
  cooldown: readonly [number, number];
  /** Multiplies the miss radius in aim.ts. */
  miss: number;
  sound: string;
  muzzle: MuzzleKind;
  moveMul: number;
  /** Null lets it fire regardless of the director's slots: a base of fire is no use if it has to wait its turn. */
  token: AttackToken;
  pitch?: number;
  /** Who may fire it. Every long gun is `canFire`. */
  requires?: (e: Enemy) => boolean;
  /** What one of its rounds counts for towards heavy fire (suppression.ts), a rifle's being 1. */
  press?: number;
  /** Radians per second a belt-fed gun can swing. Set, the stream walks across the ground, and getting out of the lane is the answer to it. */
  traverse?: number;
}

/** Writes where this man wants his rounds to go, for a gun that has to swing to get there. */
function wanted(e: Enemy, w: AiWorld, s: Soldier, speed: number): void {
  if (atFoe(s)) _want.copy(s.foe!.center);
  else if (s.sees && !s.blind) interceptPoint(w, s.squad.outpost.track, _muzzle, speed, s.rankDef.lead, _want);
  else _want.copy(s.aim);
  _dir.subVectors(_want, _muzzle).normalize();
}

export function soldierGun(t: GunSpec): AttackDef {
  return {
    name: t.name,
    range: t.range,
    los: false,
    token: t.token,
    cooldown: t.cooldown,
    windup: t.windup,
    active: t.gap,
    shots: t.shots,
    recover: 0.2,
    moveMul: t.moveMul,
    requires: t.requires ?? canFire,
    begin(e, w) {
      const s = soldierOf(e)!;
      if (atFoe(s)) faceFoe(e, s);
      else e.face = s.sees && !s.blind ? 'player' : 'lock';
      muzzleOf(e, _muzzle);
      w.telegraphs.glint(_muzzle, 0xff5030, 0.5, e.attackWindup);
      if (t.traverse) {
        wanted(e, w, s, t.speed);
        e.aimDir.copy(_dir);
      }
    },
    activeTick: t.traverse ? (e, w, dt) => {
      const s = soldierOf(e);
      if (!s) return;
      muzzleOf(e, _muzzle);
      wanted(e, w, s, t.speed);
      const angle = Math.acos(clamp(e.aimDir.dot(_dir), -1, 1));
      const swing = t.traverse! * dt / s.rankDef.aim;
      if (angle > 1e-3) e.aimDir.lerp(_dir, Math.min(1, swing / angle)).normalize();
    } : undefined,
    fire(e, w, index) {
      const s = soldierOf(e);
      if (!s || s.mag <= 0) return;
      s.mag--;
      s.firedAt = w.now;
      if (index === 0 && s.spot && s.squad.outpost.overtimeActive) s.burstsAtSpot++;
      muzzleOf(e, _muzzle);
      const o = s.squad.outpost;
      const nerve = nerveOf(s, w);
      if (atFoe(s)) {
        s.foe!.shotAt(_muzzle, t.damage * e.damageMul, t.miss * nerve, e.id);
        _dir.subVectors(s.foe!.center, _muzzle).normalize();
        w.ctx.combat.enemyMuzzle(_muzzle, _dir, t.muzzle, muzzleSocket(e));
        w.ctx.audio.play(t.sound, { position: _muzzle, pitch: t.pitch ?? 1, pitchJitter: 0.08 });
        e.char.anim.play('shoot', 1.4);
        return;
      }
      if (t.traverse) {
        const range = Math.max(_muzzle.distanceTo(s.sees && !s.blind ? w.player.chest : s.aim), 1);
        randomUnit(_rand);
        _dir.copy(e.aimDir).addScaledVector(_rand, (missRadius(w, range, s.rankDef, nerve, t.miss, 1) / range) * Math.sqrt(Math.random())).normalize();
      } else if (s.sees && !s.blind) aimRound(w, o.track, _muzzle, _dir, t.speed, s.rankDef, nerve, t.miss, index);
      else {
        randomUnit(_rand);
        const scatter = (s.blind ? BLIND_SCATTER : SUPPRESS_SCATTER) * _muzzle.distanceTo(s.aim) * nerve;
        _target.copy(s.aim).addScaledVector(_rand, scatter);
        _dir.subVectors(_target, _muzzle).normalize();
      }
      _vel.copy(_dir).multiplyScalar(t.speed);
      w.ctx.combat.spawnProjectile({
        origin: _muzzle, velocity: _vel, kind: 'bullet', team: 'enemy', damage: t.damage * e.damageMul, source: e.id, tracer: 'enemy', lifetime: 1.6, shooter: e,
      });
      w.ctx.combat.enemyMuzzle(_muzzle, _dir, t.muzzle, muzzleSocket(e));
      o.suppression.round(_muzzle, _dir, t.press);
      w.ctx.audio.play(t.sound, { position: _muzzle, pitch: t.pitch ?? 1, pitchJitter: 0.08 });
      e.char.anim.play('shoot', 1.4);
    },
  };
}

const rifle = soldierGun({
  name: 'rifle', range: [1.5, 96], shots: 3, gap: 0.1, damage: 7, speed: 88, windup: 0.26, cooldown: [0.5, 1.05], miss: 1,
  sound: 'enemy_rifle', muzzle: 'enemy', moveMul: 0.65, token: 'ranged', requires: e => canFire(e) && withinFootRange(e, 64),
});

/**
 * The lane. A belt on a bipod fires for three seconds at a time and has to swing to follow, so at range it owns a line across the map. It
 * does not stop when the player breaks sight: the squad's `laneAt` keeps it working the ground, and that is what denies the space.
 */
export const machineGun = soldierGun({
  name: 'machinegun', range: [2, 132], shots: 34, gap: 0.085, damage: 4.2, speed: 96, windup: 0.55, cooldown: [0.6, 1.2], miss: 1.15,
  sound: 'elite_flail_shot', muzzle: 'minigun', moveMul: 0.12, token: null, traverse: 1.15,
  requires: e => canFire(e) && withinFootRange(e, 84),
});

const sidearm = soldierGun({
  name: 'pistol', range: [2, 30], shots: 2, gap: 0.2, damage: 7, speed: 70, windup: 0.32, cooldown: [0.9, 1.6], miss: 1.15,
  sound: 'enemy_pistol', muzzle: 'enemy', moveMul: 0.8, token: 'ranged',
});

/** The backup. Slow to come up, single shots, and a good hand's worth of wandering on top of whatever is wrong with him. */
export const backup = soldierGun({
  name: 'backup', range: [1.5, 24], shots: 1, gap: 0.2, damage: 6, speed: 66, windup: 0.5, cooldown: [0.8, 1.5], miss: 1.6,
  sound: 'enemy_pistol', muzzle: 'enemy', moveMul: 0.5, token: null, requires: canFireSidearm,
});

/** The Warden's projector turned on the player: one slow bright bolt at a time. */
const wardBolt = soldierGun({
  name: 'wardBolt', range: [2, 40], shots: 1, gap: 0.1, damage: 12, speed: 46, windup: 0.5, cooldown: [1.7, 2.6], miss: 1.1,
  sound: 'enemy_pistol', pitch: 0.6, muzzle: 'plasma', moveMul: 0.6, token: 'ranged',
});

/** Pump, pause, boom. Close in it is the worst thing in the building, and the pause is the only way out of it. */
const shotgunBlast: AttackDef = {
  name: 'blast',
  range: [0.5, 16],
  los: false,
  token: 'ranged',
  cooldown: [1.1, 1.7],
  windup: 0.42,
  active: 0.1,
  recover: 0.35,
  moveMul: 0.55,
  requires: canAimFoe,
  begin(e, w) {
    const s = soldierOf(e);
    if (s && atFoe(s)) faceFoe(e, s);
    else e.face = 'player';
    w.ctx.audio.play('smg_reload', { position: e.center, volume: 0.55, pitch: 1.5 });
    muzzleOf(e, _muzzle);
    w.telegraphs.glint(_muzzle, 0xffa030, 0.8, e.attackWindup);
  },
  fire(e, w) {
    const s = soldierOf(e);
    if (!s) return;
    s.mag--;
    s.firedAt = w.now;
    if (s.spot && s.squad.outpost.overtimeActive) s.burstsAtSpot++;
    muzzleOf(e, _muzzle);
    if (atFoe(s)) {
      for (let i = 0; i < 8; i++) s.foe!.shotAt(_muzzle, 5.5 * e.damageMul, 2.5 * nerveOf(s, w), e.id);
      w.ctx.audio.play('enemy_shotgun', { position: _muzzle, pitchJitter: 0.08 });
      e.char.anim.play('shoot', 0.8);
      return;
    }
    if (s.sees || w.cosmetic) aimRound(w, s.squad.outpost.track, _muzzle, _want, 80, s.rankDef, nerveOf(s, w), 0.45, 1);
    else _want.subVectors(s.aim, _muzzle).normalize();
    for (let i = 0; i < 8; i++) {
      _dir.copy(_want);
      _dir.x += rand(-0.055, 0.055);
      _dir.y += rand(-0.04, 0.04);
      _dir.z += rand(-0.055, 0.055);
      _dir.normalize();
      _vel.copy(_dir).multiplyScalar(80);
      w.ctx.combat.spawnProjectile({ origin: _muzzle, velocity: _vel, kind: 'bullet', team: 'enemy', damage: 5.5 * e.damageMul, source: e.id, tracer: 'enemy', lifetime: 0.6, shooter: e });
    }
    w.ctx.combat.enemyMuzzle(_muzzle, _want, 'shotgun', muzzleSocket(e));
    s.squad.outpost.suppression.round(_muzzle, _want);
    w.ctx.audio.play('enemy_shotgun', { position: _muzzle, pitchJitter: 0.08 });
    e.char.anim.play('shoot', 0.8);
  },
};

const launcher = rocket({ name: 'rocket', range: [8, 125], damage: 44, radius: 5, speed: 34, windup: 0.85, cooldown: [3, 4.4] });

/** The laser telegraph is the swarm's. The round goes where the target will be and not where it was, and it lands at its feet (or center mass for aircraft). */
const rocketShot: AttackDef = {
  ...launcher,
  requires: e => canAimFoe(e) && withinFootRange(e, 54),
  // He announces every shot, so the player can dodge and the men behind him can move.
  begin(e, w) {
    launcher.begin?.(e, w);
    const s = soldierOf(e);
    if (s) {
      const airTarget = w.player.airborne;
      const armorTarget = !airTarget && w.player.heavyArmor;
      s.squad.outpost.comms.say('rocketOut', s, null, airTarget || armorTarget ? { flags: { airTarget, armorTarget } } : null);
    }
  },
  fire(e, w) {
    const s = soldierOf(e);
    if (!s) return;
    s.mag--;
    s.firedAt = w.now;
    muzzleOf(e, _muzzle);
    const foe = atFoe(s) ? s.foe! : null;
    const isAir = !foe && w.player.airborne;
    const speed = isAir ? 48 : 34;
    if (foe) {
      faceFoe(e, s);
      _target.copy(foe.center);
    } else if (s.sees || w.cosmetic) interceptPoint(w, s.squad.outpost.track, _muzzle, speed, s.rankDef.lead, _target);
    else _target.copy(s.aim);
    if (!isAir) _target.y -= 1;
    wander(s, w);
    _dir.subVectors(_target, _muzzle).normalize();
    _vel.copy(_dir).multiplyScalar(speed);
    w.ctx.combat.spawnProjectile({
      origin: _muzzle, velocity: _vel, kind: 'rocket', team: 'enemy', damage: 44 * e.damageMul, source: e.id, explosion: { radius: 5, damage: 44 * e.damageMul, kind: 'enemy', selfDamage: 1 }, lifetime: isAir ? 6.5 : 5, homing: 0, shooter: e,
    });
    // The real rocket hurts the player if he is near where it lands. Its burst on allies goes through the ally.
    foe?.blast(_target, 5, 44 * e.damageMul, _muzzle.distanceTo(_target) / speed, e.id);
    w.ctx.combat.enemyMuzzle(_muzzle, _dir, 'rocket', muzzleSocket(e));
    w.ctx.audio.play('enemy_rocket_fire', { position: _muzzle, pitchJitter: 0.08 });
  },
};

/** A shaking hand is a target that is not quite there. */
function wander(s: Soldier, w: AiWorld, target: THREE.Vector3 = _target): void {
  const shake = (s.injuries.aimNow(w.now) - 1) * WOUND_DRIFT;
  if (shake <= 0) return;
  randomUnit(_rand);
  target.addScaledVector(_rand, shake);
}

/** What a sniper's rifle does (variants/plan.ts has the two of the round modes). */
export interface MarksmanGun {
  readonly damage: number; readonly still: number; readonly aim: number; readonly lock: number; readonly cooldown: readonly [number, number];
  /** Of the report and the charge: under 1 for a bigger gun. */
  readonly pitch?: number;
}

/**
 * The laser walks onto where the target is going. Running in a straight line no longer dodges it, because the dot is ahead of you. What
 * dodges it is a change of direction inside the last third of a second, after the dot turns solid. Stand still and it is a head shot.
 *
 * With his Spotter beside him he does not need the beam to find his mark: it comes on half a second before the shot, and until then
 * the glint of his scope is what gives him away (scopeGlint.ts).
 */
export function marksman(t: MarksmanGun): AttackDef {
  const snipe = sniperShot({ name: 'snipe', range: [10, 150], damage: t.damage, windup: t.aim, lock: t.lock, cooldown: t.cooldown });
  return {
    ...snipe,
    requires: e => canAim(e) && withinFootRange(e, 90),
    begin(e, w) {
      snipe.begin(e, w);
      if (!covered(e)) return;
      const s = soldierOf(e)!;
      const spotter = s.squad.members.find(m => m !== s && m.fighting && (s.squad.sniperTeam || m.variant?.id === 'sniperSpotter'));
      if (spotter) s.squad.outpost.comms.say('spotCall', spotter);
      w.telegraphs.releaseLaser(e.laser);
      e.laser = -1;
    },
    windupTick(e, w, dt) {
      const s = soldierOf(e);
      if (!s) return;
      const left = e.attackWindup - e.attackClock;
      if (e.laser < 0 && (left <= TEAM.beam || !covered(e))) e.laser = w.telegraphs.acquireLaser(0xff1040, left <= TEAM.beam ? 0.7 : 0.35);
      muzzleOf(e, _muzzle);
      if (left > t.lock && (s.sees || w.cosmetic)) {
        interceptPoint(w, s.squad.outpost.track, _muzzle, _muzzle.distanceTo(w.player.chest) / Math.max(left, t.lock), s.rankDef.lead, _target);
        e.aimPoint.lerp(_target, 1 - Math.exp(-(LASER_RATE / s.rankDef.aim) * dt));
      } else if (left <= t.lock && e.attackStage === 0) {
        e.attackStage = 1;
        w.telegraphs.setLaserStrength(e.laser, 1.6);
        w.ctx.audio.play('menu_select', { position: e.center, volume: 0.8, pitch: 1.8 });
      }
      if (e.laser >= 0) w.telegraphs.aimLaser(e.laser, _muzzle, e.aimPoint);
    },
    fire(e, w) {
      const s = soldierOf(e);
      if (!s) return;
      s.mag--;
      s.firedAt = w.now;
      muzzleOf(e, _muzzle);
      _target.copy(e.aimPoint);
      wander(s, w);
      _dir.subVectors(_target, _muzzle).normalize();
      const still = s.squad.outpost.stillFor >= SNIPE_STILL_SECONDS;
      w.ctx.combat.fireRay(_muzzle, _dir, { damage: (still ? t.still : t.damage) * e.damageMul, source: e.id, team: 'enemy', maxDistance: 240, tracer: 'snipe', whizz: 'sniper_crack', shooter: e });
      w.ctx.combat.enemyMuzzle(_muzzle, _dir, 'snipe', muzzleSocket(e));
      s.squad.outpost.suppression.round(_muzzle, _dir);
      w.ctx.audio.play('sniper_fire', { position: _muzzle, pitch: t.pitch ?? 1, pitchJitter: 0.05 });
      e.char.anim.play('shoot', 0.8);
      e.shotsFired++;
    },
  };
}
const marksmanShot = marksman({ damage: SNIPE_DAMAGE, still: SNIPE_STILL_DAMAGE, aim: 1.45, lock: 0.28, cooldown: [2, 3] });

/** Lands on the point, with a fuse that runs out shortly after. A good man holds it first, so there is less time to leave. */
function lob(e: Enemy, w: AiWorld, flash: boolean): void {
  const s = soldierOf(e)!;
  muzzleOf(e, _muzzle);
  _muzzle.y += 0.25;
  const o = s.squad.outpost;
  _target.copy(s.throwAt);
  const reach = Math.hypot(_target.x - _muzzle.x, _target.z - _muzzle.z);
  const flight = Math.min(1.5, Math.max(0.55, reach / 13));
  if (s.sees) {
    _target.x += o.track.velocity.x * flight * THROW_LEAD;
    _target.z += o.track.velocity.z * flight * THROW_LEAD;
  }
  const dx = _target.x - _muzzle.x, dy = _target.y - _muzzle.y, dz = _target.z - _muzzle.z;
  _vel.set(dx / flight, dy / flight + 0.5 * GRAVITY * flight, dz / flight);
  const fuse = flight + (flash ? FLASH_FUSE : s.rankDef.cook);
  // Who threw it, where and when, for own goals and friendly fire (chatter/conversations.ts): its tag rides the grenade to the
  // blast, so a death is put down to this throw and no other.
  const tag = o.comms.talk.thrown(s, _target, fuse, flash);
  w.ctx.combat.spawnProjectile({
    origin: _muzzle, velocity: _vel, kind: 'grenade', team: 'enemy', damage: 0, source: flash ? 'flashbang' : 'frag', gravity: -GRAVITY, fuse, lifetime: fuse + 1, trail: 'none', shooter: e, thrower: e.uid,
    explosion: flash ? { radius: 0.5, damage: 0, kind: 'grenade', scale: 0.4 } : { radius: FRAG_RADIUS, damage: FRAG_DAMAGE * e.damageMul, kind: 'grenade', selfDamage: 1, throwTag: tag || undefined },
  });
  w.ctx.audio.play('grenade_throw', { position: e.center, volume: 0.7 });
  // No ground ring for a frag (owner, 2026-12-04): it outlived a grenade thrown back. The HUD grenade marker (ui/hud/grenadeWarn.ts)
  // and the shouted call are the warning. A flash's light goes off where the grenade itself does (Projectiles.explode ->
  // `flashbang:bang` -> OutpostSystem.bang), so one kicked or thrown back goes off over there, not at the player's feet.
}

export const grenade: AttackDef = {
  name: 'grenade',
  range: [0, 80],
  los: false,
  token: null,
  cooldown: [1, 2],
  windup: 0.6,
  active: 0.1,
  recover: 0.4,
  moveMul: 0.2,
  weight: 10,
  requires: e => {
    const s = soldierOf(e);
    return !!s && s.fighting && calm(s) && !s.silent && s.throwKind !== null && e.maim.arms > 0;
  },
  begin(e, w) {
    const s = soldierOf(e)!;
    e.char.anim.play('throw', 0.9);
    w.ctx.audio.play('grenade_pin', { position: e.center, volume: 0.6 });
    s.throwCalled = s.squad.outpost.comms.say(s.throwKind === 'flash' ? 'flash' : 'frag', s, null, { noQueue: true }) >= 0;
  },
  fire(e, w) {
    const s = soldierOf(e)!;
    const flash = s.throwKind === 'flash';
    // A live grenade never leaves his hand unannounced: if the call was lost at the pin (his squad's turn, the kind's gap), it
    // is said now, as it goes. A dazed or shaken man says the plain call too (chatter/condition.ts `throw`).
    if (!s.throwCalled) s.squad.outpost.comms.say(flash ? 'flash' : 'frag', s, null, { force: true }, w.now);
    s.throwCalled = false;
    lob(e, w, flash);
    if (flash) s.flashes--;
    else s.grenades--;
    s.throwKind = null;
  },
};

/** It rolls free of his hand. Everyone near has about two seconds, him included. */
export function dropGrenade(e: Enemy, w: AiWorld, left = LAST_FUSE): void {
  randomUnit(_rand);
  _muzzle.copy(e.center);
  _vel.set(_rand.x * LAST_ROLL, 1, _rand.z * LAST_ROLL);
  // Dropped on purpose: his own death by it is no joke, but a friend's is still on him. Its tag rides it to the blast.
  const s = soldierOf(e);
  const tag = s ? s.squad.outpost.comms.talk.thrown(s, _muzzle, left, false, true) : 0;
  w.ctx.combat.spawnProjectile({
    origin: _muzzle, velocity: _vel, kind: 'grenade', team: 'enemy', damage: 0, source: 'frag', gravity: -GRAVITY, fuse: left, lifetime: left + 1, trail: 'none', shooter: e, thrower: e.uid,
    explosion: { radius: FRAG_RADIUS, damage: FRAG_DAMAGE * e.damageMul, kind: 'grenade', selfDamage: 1, throwTag: tag || undefined },
  });
  w.ctx.audio.play('grenade_pin', { position: e.center, volume: 0.8 });
}

const canStrike = (e: Enemy): boolean => {
  const s = soldierOf(e);
  return !!s && s.fighting && calm(s) && !s.silent;
};

/** Riot officers still bash. It is the one melee a soldier does on purpose, and it needs the shield. */
const shieldBash = melee({
  name: 'bash', reach: 2.7, damage: 16, windup: 0.45, knock: 11, anim: 'attackHeavy', cooldown: [1.6, 2.4],
  requires: e => e.shield && e.shieldBroken <= 0 && e.maim.legs > 0 && canStrike(e),
});

/** Get inside a rifle's reach and it comes round at your jaw. Closing on these men is not free. */
export const buttStroke = melee({
  name: 'butt', reach: 2.6, damage: 20, windup: 0.45, anim: 'attackHeavy', knock: 9, cooldown: [1.8, 2.8], requires: e => e.maim.legs > 0 && e.maim.arms > 0 && canStrike(e),
});

const LOADOUT: Partial<Record<EnemyId, readonly AttackDef[]>> = {
  trooper: [rifle, buttStroke],
  gunner: [shotgunBlast, buttStroke],
  brute: [machineGun, buttStroke],
  rocketeer: [rocketShot],
  sniper: [marksmanShot],
  riot: [sidearm, shieldBash],
  warden: [wardCast, wardBolt, buttStroke],
};

/** One shared list per type: attacks hold no per-enemy state. */
const lists = new Map<EnemyId, AttackDef[]>();

export function soldierAttacks(id: EnemyId): AttackDef[] {
  let list = lists.get(id);
  if (!list) {
    list = [...(LOADOUT[id] ?? []), grenade, backup];
    lists.set(id, list);
  }
  return list;
}
