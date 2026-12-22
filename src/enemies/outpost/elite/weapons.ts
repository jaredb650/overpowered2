/**
 * The Elites' guns. Numbers are `ELITE_GUNS` in plan.ts and are what lands: nothing is scaled by the wave.
 *
 * Bullets have no spread: every round of a burst leaves along the line the gun is held on. His error is in where he holds it,
 * picked once for each burst from the same aim model every soldier uses (../aim.ts), and the Heavy Gunner has none: his gun is
 * dead on and slow, so getting out of the lane is the whole answer. Only the shotgun's pellets spread.
 *
 * Each attack works on a soldier (squad rules, magazines, what he can see) and on a body with no soldier (the Test Range),
 * and plays on a co-op guest's copy from the host's word like any other (net/world/attacks.ts).
 */
import * as THREE from 'three';
import type { MuzzleKind } from '../../../core/contracts';
import { clamp, rand, randomUnit } from '../../../core/math';
import type { AiWorld } from '../../aiWorld';
import { flamer, hasGun, melee, muzzleOf, muzzleSocket } from '../../attacks';
import type { AttackDef, AttackToken } from '../../brain';
import type { Enemy } from '../../Enemy';
import { aimRound, interceptPoint, missRadius } from '../aim';
import { soldierOf, type Soldier } from '../soldier';
import { atFoe, backup, buttStroke, canAim, canAimFoe, canFire, faceFoe, grenade, nerveOf, withinFootRange } from '../weapons';
import { quietEliteBody } from './body';
import { ELITE_GUNS, ELITE_RANK, type EliteId } from './plan';
import { SURVIVAL_ATTACKS } from './survivalShots';

const RED = 0xff2414;
/** How fast an ordinary Elite gun follows its target while firing, rad/s. */
const TRACK = 2.4;
const FLAME_SPEED = 22;

const _muzzle = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _target = new THREE.Vector3();
const _rand = new THREE.Vector3();
const _forward = new THREE.Vector3();

/** Where this burst's aim is off by: one error for all of it. */
const errors = new WeakMap<Enemy, THREE.Vector3>();

function errorOf(e: Enemy): THREE.Vector3 {
  let v = errors.get(e);
  if (!v) errors.set(e, v = new THREE.Vector3());
  return v;
}

/**
 * The soldier whose senses his aim goes by. A co-op guest's copy has a soldier but no senses (what he sees and aims at are
 * the host's): it aims at the player the host named, as a body with no soldier does.
 */
const aimerOf = (e: Enemy, w: AiWorld): Soldier | undefined => (w.cosmetic ? undefined : soldierOf(e));

/** Where he wants his rounds to go, before his error. `_muzzle` must be set. */
function wanted(e: Enemy, w: AiWorld, speed: number, out: THREE.Vector3): THREE.Vector3 {
  const s = aimerOf(e, w);
  if (!s) return interceptPoint(w, { velocity: w.player.velocity } as never, _muzzle, speed, ELITE_RANK.lead, out);
  if (atFoe(s)) return out.copy(s.foe!.center);
  if (s.sees) return interceptPoint(w, s.squad.outpost.track, _muzzle, speed, s.rankDef.lead, out);
  return out.copy(s.aim);
}

function pickError(e: Enemy, w: AiWorld, speed: number, gun: number): void {
  const err = errorOf(e).set(0, 0, 0);
  // A guest's copy takes the host's line (each shot brings it): no error of its own.
  if (gun <= 0 || w.cosmetic) return;
  const s = soldierOf(e);
  wanted(e, w, speed, _target);
  const range = Math.max(_muzzle.distanceTo(_target), 1);
  const radius = missRadius(w, range, s?.rankDef ?? ELITE_RANK, s ? nerveOf(s, w) : 1, gun, 1);
  randomUnit(err);
  err.multiplyScalar(radius * Math.sqrt(Math.random()));
}

/** The direction to where he means to shoot, error and all, into `_dir`. */
function line(e: Enemy, w: AiWorld, speed: number): THREE.Vector3 {
  wanted(e, w, speed, _target).add(errorOf(e));
  return _dir.subVectors(_target, _muzzle).normalize();
}

const _axis = new THREE.Vector3();

/** Turns `aim` toward `want` (both unit) by at most `most` radians. */
export function swing(aim: THREE.Vector3, want: THREE.Vector3, most: number): void {
  const angle = Math.acos(clamp(aim.dot(want), -1, 1));
  if (angle <= most) {
    aim.copy(want);
    return;
  }
  _axis.crossVectors(aim, want);
  // Dead opposite: round the upright.
  if (_axis.lengthSq() < 1e-8) _axis.set(0, 1, 0);
  aim.applyAxisAngle(_axis.normalize(), most);
}

/** A soldier's rule, or on a body with none just a whole gun arm. */
const may = (e: Enemy, rule: (e: Enemy) => boolean, foot: number): boolean =>
  soldierOf(e) ? rule(e) && withinFootRange(e, foot) : hasGun(e);

function face(e: Enemy, s: Soldier | undefined): void {
  if (s && atFoe(s)) faceFoe(e, s);
  else e.face = s && !s.sees ? 'lock' : 'player';
}

/** Takes a round from his magazine. False: nothing left, nothing leaves the gun. */
function spend(e: Enemy, w: AiWorld, first: boolean): boolean {
  const s = soldierOf(e);
  if (!s) return true;
  if (s.mag <= 0) return false;
  s.mag--;
  s.firedAt = w.now;
  if (first && s.spot && s.squad.outpost.overtimeActive) s.burstsAtSpot++;
  return true;
}

/** One bullet along `e.aimDir` (or at an ally he has turned on), with its flash and the player's flinch. `_muzzle` must be set. */
function bullet(e: Enemy, w: AiWorld, damage: number, speed: number, flash: MuzzleKind | null): void {
  const s = soldierOf(e);
  if (s && atFoe(s)) {
    s.foe!.shotAt(_muzzle, damage * e.damageMul, 0.6 * nerveOf(s, w), e.id);
    _dir.subVectors(s.foe!.center, _muzzle).normalize();
  } else {
    _dir.copy(e.aimDir);
    _vel.copy(_dir).multiplyScalar(speed);
    w.ctx.combat.spawnProjectile({
      origin: _muzzle, velocity: _vel, kind: 'bullet', team: 'enemy', damage: damage * e.damageMul, source: e.id, tracer: 'enemy', lifetime: 1.6, shooter: e,
    });
    s?.squad.outpost.suppression.round(_muzzle, _dir, e.hasLos);
  }
  if (flash) w.ctx.combat.enemyMuzzle(_muzzle, _dir, flash, muzzleSocket(e));
}

interface BurstSpec {
  name: string;
  range: readonly [number, number];
  /** Furthest he opens fire on a man on foot. */
  foot: number;
  shots: number;
  gap: number;
  damage: number;
  speed: number;
  windup: number;
  cooldown: readonly [number, number];
  /** Multiplies his aim error (../aim.ts `missRadius`); 0 is dead on. */
  error: number;
  moveMul: number;
  token: AttackToken;
  sound: string;
  pitch?: number;
  volume?: number;
}

function burst(t: BurstSpec): AttackDef {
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
    requires: e => may(e, canFire, t.foot),
    begin(e, w) {
      face(e, soldierOf(e));
      muzzleOf(e, _muzzle);
      w.telegraphs.glint(_muzzle, RED, 0.55, e.attackWindup);
      pickError(e, w, t.speed, t.error);
      e.aimDir.copy(line(e, w, t.speed));
    },
    activeTick(e, w, dt) {
      muzzleOf(e, _muzzle);
      swing(e.aimDir, line(e, w, t.speed), TRACK * dt);
    },
    fire(e, w, index) {
      if (!spend(e, w, index === 0)) return;
      muzzleOf(e, _muzzle);
      bullet(e, w, t.damage, t.speed, 'enemy');
      w.ctx.audio.play(t.sound, { position: _muzzle, pitch: t.pitch ?? 1, volume: t.volume ?? 1, pitchJitter: 0.06 });
      e.char.anim.play('shoot', 1.4);
    },
  };
}

const G = ELITE_GUNS;

const carbine = burst({ name: 'eliteCarbine', range: [1.5, 96], foot: 64, ...G.carbine, error: 0.9, moveMul: 0.65, token: 'ranged', sound: 'enemy_rifle', pitch: 0.9 });
const smg = burst({ name: 'eliteSmg', range: [1, 48], foot: 34, ...G.smg, error: 1.15, moveMul: 0.78, token: 'ranged', sound: 'enemy_smg', pitch: 1.18 });
/** A base of fire waits for no turn: the Flail fires over the director's limit, as the belt-fed gun always has. */
const flail = burst({ name: 'eliteFlail', range: [2, 120], foot: 80, ...G.flail, error: 1.2, moveMul: 0.45, token: null, sound: 'elite_flail_shot' });
const sidearm = burst({ name: 'eliteSidearm', range: [2, 34], foot: 30, ...G.sidearm, error: 1.05, moveMul: 0.8, token: 'ranged', sound: 'enemy_pistol', pitch: 0.82 });
const medic = burst({ name: 'eliteMedic', range: [2, 60], foot: 48, ...G.medic, error: 1, moveMul: 0.6, token: 'ranged', sound: 'enemy_smg', pitch: 0.82 });
const advisor = burst({ name: 'eliteAdvisor', range: [1, 70], foot: 55, ...G.advisor, error: 0.75, moveMul: 0.85, token: 'ranged', sound: 'enemy_smg', pitch: 1.35, volume: 0.55 });

// ---------------------------------------------------------------------------------------------------------------------------
// The Heavy Gunner's minigun
// ---------------------------------------------------------------------------------------------------------------------------

/** His body turns with the gun and no faster. */
function bear(e: Enemy): void {
  e.face = 'lock';
  e.yaw = Math.atan2(e.aimDir.x, e.aimDir.z);
}

/** The gun swings toward the target at `rate` rad/s. */
function traverse(e: Enemy, w: AiWorld, rate: number, dt: number): void {
  muzzleOf(e, _muzzle);
  // Swung from his middle, not the muzzle: the muzzle sits a metre out and would wander as he turns.
  _muzzle.x = e.position.x;
  _muzzle.z = e.position.z;
  swing(e.aimDir, line(e, w, G.minigun.speed), rate * dt);
  bear(e);
}

export const minigun: AttackDef = {
  name: 'eliteMinigun',
  range: [2, 72],
  los: false,
  token: null,
  cooldown: G.minigun.cooldown,
  windup: G.minigun.windup,
  active: G.minigun.gap,
  shots: G.minigun.shots,
  recover: 0.5,
  moveMul: G.minigun.moveMul,
  requires: e => may(e, canFire, 70),
  begin(e, w) {
    const s = soldierOf(e);
    // The gun starts where he is facing and has to be brought round.
    e.aimDir.set(Math.sin(e.yaw), 0, Math.cos(e.yaw));
    errorOf(e).set(0, 0, 0);
    bear(e);
    muzzleOf(e, _muzzle);
    w.telegraphs.glint(_muzzle, RED, 1.05, e.attackWindup);
    w.ctx.audio.play('elite_minigun_spinup', { position: e.center });
    const body = e.eliteBody;
    if (body) {
      body.spinWant = 1;
      body.holdAim = true;
      body.hum?.stop(0.1);
      body.hum = w.ctx.audio.startLoop('elite_minigun_spin_loop', { position: e.center });
    }
    w.ctx.events.emit('elite:minigun', { enemy: e, phase: 'spinup' });
    if (s) s.squad.outpost.elite.say(s, 'gapFire');
  },
  windupTick(e, w, dt) {
    traverse(e, w, G.minigun.spinTraverse, dt);
  },
  activeTick(e, w, dt) {
    traverse(e, w, G.minigun.traverse, dt);
  },
  fire(e, w, index) {
    if (!spend(e, w, index === 0)) return;
    if (index === 0) {
      e.attackLoop = w.ctx.audio.startLoop('enemy_minigun_loop', { position: e.center });
      w.ctx.events.emit('elite:minigun', { enemy: e, phase: 'fire' });
    }
    muzzleOf(e, _muzzle);
    // The flash every other round: at 25 a second it reads as one, at half the particles.
    bullet(e, w, G.minigun.damage, G.minigun.speed, index % 2 === 0 ? 'minigun' : null);
    if (index % 4 === 0) e.char.anim.play('shoot', 1.8);
  },
  end(e, w) {
    w.ctx.audio.play('elite_minigun_spindown', { position: e.center });
    quietEliteBody(e.eliteBody);
    w.ctx.events.emit('elite:minigun', { enemy: e, phase: 'spindown' });
  },
};

// ---------------------------------------------------------------------------------------------------------------------------
// Shotgun, rocket, marksman, flame
// ---------------------------------------------------------------------------------------------------------------------------

const shotgun: AttackDef = {
  name: 'eliteShotgun',
  range: [0.5, G.shotgun.range],
  los: false,
  token: 'ranged',
  cooldown: G.shotgun.cooldown,
  windup: G.shotgun.windup,
  active: 0.1,
  recover: 0.25,
  moveMul: 0.65,
  requires: e => may(e, canAimFoe, G.shotgun.range),
  begin(e, w) {
    face(e, soldierOf(e));
    w.ctx.audio.play('smg_reload', { position: e.center, volume: 0.55, pitch: 1.35 });
    muzzleOf(e, _muzzle);
    w.telegraphs.glint(_muzzle, 0xff5020, 0.8, e.attackWindup);
  },
  fire(e, w) {
    if (!spend(e, w, true)) return;
    const s = soldierOf(e);
    muzzleOf(e, _muzzle);
    if (s && atFoe(s)) {
      for (let i = 0; i < G.shotgun.pellets; i++) s.foe!.shotAt(_muzzle, G.shotgun.damage * e.damageMul, 2.2 * nerveOf(s, w), e.id);
    } else {
      if (s) aimRound(w, s.squad.outpost.track, _muzzle, _target, G.shotgun.speed, s.rankDef, nerveOf(s, w), 0.4, 1);
      else _target.subVectors(w.player.chest, _muzzle).normalize();
      for (let i = 0; i < G.shotgun.pellets; i++) {
        _dir.copy(_target);
        _dir.x += rand(-G.shotgun.spreadX, G.shotgun.spreadX);
        _dir.y += rand(-G.shotgun.spreadY, G.shotgun.spreadY);
        _dir.z += rand(-G.shotgun.spreadX, G.shotgun.spreadX);
        _vel.copy(_dir.normalize()).multiplyScalar(G.shotgun.speed);
        w.ctx.combat.spawnProjectile({
          origin: _muzzle, velocity: _vel, kind: 'bullet', team: 'enemy', damage: G.shotgun.damage * e.damageMul, source: e.id, tracer: 'enemy', lifetime: 0.6, shooter: e,
        });
      }
      w.ctx.combat.enemyMuzzle(_muzzle, _target, 'shotgun', muzzleSocket(e));
      s?.squad.outpost.suppression.round(_muzzle, _target, e.hasLos);
    }
    w.ctx.audio.play('enemy_shotgun', { position: _muzzle, pitch: 1.08, pitchJitter: 0.08 });
    e.char.anim.play('shoot', 0.8);
  },
};

function releaseLaser(e: Enemy, w: AiWorld): void {
  if (e.laser >= 0) w.telegraphs.releaseLaser(e.laser);
  e.laser = -1;
}

const rocket: AttackDef = {
  name: 'eliteRocket',
  range: [8, 125],
  los: true,
  token: 'ranged',
  cooldown: G.rocket.cooldown,
  windup: G.rocket.windup,
  active: 0.1,
  recover: 0.6,
  moveMul: 0.2,
  requires: e => may(e, canAimFoe, 60),
  begin(e, w) {
    face(e, soldierOf(e));
    e.char.anim.play('throw', 0.7);
    w.ctx.audio.play('autocannon_zoom', { position: e.center, volume: 0.7, pitch: 1.55 });
    e.laser = w.telegraphs.acquireLaser(RED, 0.8);
  },
  windupTick(e, w) {
    muzzleOf(e, _muzzle);
    w.telegraphs.aimLaser(e.laser, _muzzle, w.player.chest);
  },
  fire(e, w) {
    const s = soldierOf(e);
    if (!spend(e, w, true)) return;
    muzzleOf(e, _muzzle);
    const foe = s && atFoe(s) ? s.foe! : null;
    const air = !foe && w.player.airborne;
    const speed = air ? 50 : 36;
    if (foe) _target.copy(foe.center);
    else if (s) interceptPoint(w, s.squad.outpost.track, _muzzle, speed, s.rankDef.lead, _target);
    else _target.copy(w.player.chest);
    // At his feet on foot, centre mass in the air.
    if (!air) _target.y -= 1;
    _dir.subVectors(_target, _muzzle).normalize();
    _vel.copy(_dir).multiplyScalar(speed);
    const damage = G.rocket.damage * e.damageMul;
    w.ctx.combat.spawnProjectile({
      origin: _muzzle, velocity: _vel, kind: 'rocket', team: 'enemy', damage, source: e.id,
      explosion: { radius: G.rocket.radius, damage, kind: 'enemy', selfDamage: 1 }, lifetime: air ? 6.5 : 5, homing: 0, shooter: e,
    });
    foe?.blast(_target, G.rocket.radius, damage, _muzzle.distanceTo(_target) / speed, e.id);
    w.ctx.combat.enemyMuzzle(_muzzle, _dir, 'rocket', muzzleSocket(e));
    w.ctx.audio.play('enemy_rocket_fire', { position: _muzzle, pitchJitter: 0.08 });
  },
  end: releaseLaser,
};

/** Seconds the player must have stood still for the heavier round. */
const STILL = 1;
const LASER_RATE = 9;

const marksman: AttackDef = {
  name: 'eliteMarksman',
  range: [10, 150],
  los: true,
  token: 'ranged',
  cooldown: G.marksman.cooldown,
  windup: G.marksman.windup,
  active: 0.1,
  recover: 0.8,
  moveMul: 0,
  weight: 2,
  requires: e => may(e, canAim, 90),
  begin(e, w) {
    e.face = 'player';
    e.laser = w.telegraphs.acquireLaser(RED, 0.3);
    e.aimPoint.copy(w.player.chest);
    w.ctx.audio.play('sniper_charge', { position: e.center });
    e.attackLoop = w.ctx.audio.startLoop('sniper_laser_loop', { position: e.center });
  },
  windupTick(e, w, dt) {
    const s = aimerOf(e, w);
    const left = e.attackWindup - e.attackClock;
    muzzleOf(e, _muzzle);
    if (left > G.marksman.lock) {
      if (s) interceptPoint(w, s.squad.outpost.track, _muzzle, _muzzle.distanceTo(w.player.chest) / Math.max(left, G.marksman.lock), s.rankDef.lead, _target);
      else _target.copy(w.player.chest);
      e.aimPoint.lerp(_target, 1 - Math.exp(-(LASER_RATE / (s?.rankDef.aim ?? ELITE_RANK.aim)) * dt * 0.55));
    } else if (e.attackStage === 0) {
      e.attackStage = 1;
      w.telegraphs.setLaserStrength(e.laser, 1.6);
      w.ctx.audio.play('menu_select', { position: e.center, volume: 0.9, pitch: 2 });
    }
    w.telegraphs.aimLaser(e.laser, _muzzle, e.aimPoint);
  },
  fire(e, w) {
    const s = soldierOf(e);
    if (!spend(e, w, true)) return;
    muzzleOf(e, _muzzle);
    _dir.subVectors(e.aimPoint, _muzzle).normalize();
    const still = s ? s.squad.outpost.stillFor >= STILL : false;
    w.ctx.combat.fireRay(_muzzle, _dir, {
      damage: (still ? G.marksman.still : G.marksman.damage) * e.damageMul, source: e.id, team: 'enemy', maxDistance: 240, tracer: 'snipe', whizz: 'sniper_crack', shooter: e,
    });
    w.ctx.combat.enemyMuzzle(_muzzle, _dir, 'snipe', muzzleSocket(e));
    s?.squad.outpost.suppression.round(_muzzle, _dir, e.hasLos);
    w.ctx.audio.play('sniper_fire', { position: _muzzle, pitchJitter: 0.05 });
    e.char.anim.play('shoot', 0.8);
    e.shotsFired++;
  },
  end: releaseLaser,
};

const FLAME_BASE = flamer({ name: 'eliteFlame', range: [0.5, G.flamer.reach], damage: G.flamer.damage, duration: G.flamer.duration, windup: G.flamer.windup, cooldown: G.flamer.cooldown });

function flameAt(e: Enemy, w: AiWorld, out: THREE.Vector3): THREE.Vector3 {
  const s = aimerOf(e, w);
  if (s && atFoe(s)) return out.copy(s.foe!.center);
  if (s && !s.sees) return out.copy(s.aim);
  return out.copy(w.player.chest);
}

const flame: AttackDef = {
  ...FLAME_BASE,
  los: false,
  requires: e => may(e, canFire, G.flamer.reach + 0.5),
  begin(e, w) {
    face(e, soldierOf(e));
    muzzleOf(e, _muzzle);
    w.telegraphs.glint(_muzzle, 0xff5010, 1.4, e.attackWindup);
    w.ctx.audio.play('burner_flame_loop', { position: e.center, volume: 0.25, pitch: 2 });
    e.aimDir.copy(flameAt(e, w, _target).sub(_muzzle).normalize());
  },
  activeTick(e, w, dt) {
    muzzleOf(e, _muzzle);
    e.aimDir.lerp(_forward.copy(flameAt(e, w, _target)).sub(_muzzle).normalize(), 1 - Math.exp(-3 * dt)).normalize();
  },
  fire(e, w, index) {
    if (index === 0) e.attackLoop = w.ctx.audio.startLoop('burner_flame_loop', { position: e.center });
    const s = soldierOf(e);
    if (s) s.firedAt = w.now;
    muzzleOf(e, _muzzle);
    randomUnit(_rand);
    _dir.copy(e.aimDir).addScaledVector(_rand, 0.08).normalize();
    _vel.copy(_dir).multiplyScalar(FLAME_SPEED).addScaledVector(e.velocity, 0.5);
    w.ctx.combat.spawnProjectile({
      origin: _muzzle, velocity: _vel, kind: 'flame', team: 'enemy', damage: index % 3 === 0 ? G.flamer.damage * e.damageMul : 0, source: e.id,
      lifetime: G.flamer.reach / FLAME_SPEED + 0.05, gravity: 2,
    });
    // Burning fuel on the floor where the stream lands: a door he has hosed stays shut a few seconds.
    if (index % 6 !== 0 || w.cosmetic) return;
    const fire = w.ctx.world.objects?.fire;
    if (!fire?.spillFuel) return;
    _target.copy(_muzzle).addScaledVector(_dir, Math.min(G.flamer.reach * 0.7, Math.max(2.5, e.dist * 0.85)));
    const ground = w.ctx.world.nav?.groundHeight(_target.x, _target.y + 1.5, _target.z);
    if (ground === undefined || Number.isNaN(ground)) return;
    _target.y = ground;
    fire.spillFuel(_target, _forward.set(0, 1, 0), 1.4, 'napalm', 0.45);
  },
};

// ---------------------------------------------------------------------------------------------------------------------------
// Hands
// ---------------------------------------------------------------------------------------------------------------------------

const bash = melee({
  name: 'eliteBash', reach: G.bash.reach, damage: G.bash.damage, windup: G.bash.windup, knock: 12, anim: 'attackHeavy', cooldown: [1.5, 2.3],
  requires: e => e.shield && e.shieldBroken <= 0 && e.maim.legs > 0 && (soldierOf(e) ? !!soldierOf(e)!.fighting && !soldierOf(e)!.silent : true),
});

const smash = melee({
  name: 'eliteSmash', reach: 3, damage: 26, windup: 0.6, knock: 11, anim: 'attackHeavy', cooldown: [2, 3],
  requires: e => e.maim.legs > 0 && e.maim.arms > 0 && (soldierOf(e) ? !!soldierOf(e)!.fighting && !soldierOf(e)!.silent : true),
});

const LOADOUT: Readonly<Record<EliteId, readonly AttackDef[]>> = {
  elite_trooper: [carbine, buttStroke, grenade, backup],
  elite_gunner: [shotgun, buttStroke, grenade, backup],
  elite_smg: [smg, buttStroke, grenade, backup],
  elite_lmg: [flail, buttStroke],
  elite_brute: [minigun, smash],
  elite_rocketeer: [rocket, buttStroke, grenade, backup],
  elite_sniper: [marksman, grenade, backup],
  elite_riot: [sidearm, bash, grenade],
  elite_warden: [medic, buttStroke, grenade, backup],
  elite_flamer: [flame, buttStroke],
  elite_advisor: [advisor, buttStroke, grenade, backup],
};

const WHOLE = Object.fromEntries(Object.entries(LOADOUT).map(([id, list]) => [id, [...list, ...SURVIVAL_ATTACKS]])) as unknown as Record<EliteId, readonly AttackDef[]>;

/**
 * One shared list a unit: attacks hold no per-enemy state of their own. The survival side's mercy shot and execution are on
 * every list so a co-op guest can show them; the AI never picks them (survivalShots.ts).
 */
export const eliteAttacks = (id: EliteId): readonly AttackDef[] => WHOLE[id];
