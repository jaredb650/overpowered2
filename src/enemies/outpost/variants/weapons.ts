/**
 * The subtypes' guns and launchers. Numbers are `VARIANT_GUNS` in plan.ts.
 *
 * Each attack works on a soldier (his squad's rules, magazines and what he can see) and on a body with no squad (the Test Range),
 * and plays on a co-op guest's copy from the host's word like any other (net/world/attacks.ts).
 *
 * Launched rounds are the soldiers' own thrown grenades with more behind them: the same marker on the HUD, the same blast, and they
 * can be batted, shot down or sent back the same way. A live one goes off as it lands. The squad's frag and flash drills find the
 * man with the tube because he is the one carrying them (`Soldier.grenades`, `flashes`); his attack is called `grenade` like
 * everyone's, so what the squad does around a throw it does around a lob.
 */
import * as THREE from 'three';
import type { VariantId } from '../../../characters/variants/looks';
import type { MuzzleKind } from '../../../core/contracts';
import { rand, randomUnit } from '../../../core/math';
import type { AiWorld } from '../../aiWorld';
import { aimAtPlayer, gun, hasGun, muzzleOf, muzzleSocket } from '../../attacks';
import type { AttackDef } from '../../brain';
import type { Enemy } from '../../Enemy';
import { aimRound, interceptPoint } from '../aim';
import { calm, soldierOf, type Soldier } from '../soldier';
import {
  atFoe, backup, buttStroke, canAim, canAimFoe, canFire, faceFoe, grenade, machineGun, marksman, nerveOf, soldierAttacks, soldierGun, withinFootRange, type GunSpec,
} from '../weapons';
import { TUBE_RANGE, VARIANT_GUNS as G } from './plan';

const GRAVITY = 22;
/** Metres a second along the ground, and the least and most a round is in the air. */
const TUBE_SPEED = 25;
const FLIGHT: readonly [number, number] = [0.45, 1.7];

const _muzzle = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _want = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _target = new THREE.Vector3();
const _rand = new THREE.Vector3();

/** The soldier's version of an attack, or the plain one for a body with no squad. The clock (wind-up, shots, gaps) is the soldier's. */
function either(soldier: AttackDef, plain: Pick<AttackDef, 'begin' | 'fire'> & Partial<AttackDef>): AttackDef {
  const of = (e: Enemy) => (soldierOf(e) ? soldier : plain);
  return {
    ...soldier,
    requires: e => (soldierOf(e) ? soldier.requires?.(e) ?? true : hasGun(e) && (plain.requires?.(e) ?? true)),
    begin: (e, w) => of(e).begin(e, w),
    windupTick: (e, w, dt) => of(e).windupTick?.(e, w, dt),
    activeTick: (e, w, dt) => of(e).activeTick?.(e, w, dt),
    fire: (e, w, index) => of(e).fire(e, w, index),
    end: (e, w, cut) => of(e).end?.(e, w, cut),
  };
}

const bullets = (t: GunSpec): AttackDef => either(soldierGun(t), gun({
  name: t.name, range: [t.range[0], 40], shots: t.shots, gap: t.gap, damage: t.damage * 0.7, speed: t.speed, windup: t.windup, cooldown: t.cooldown,
  lead: 0.5, missStill: 0.35, missFast: 4.2, sound: t.sound, muzzle: t.muzzle, pitch: t.pitch, moveMul: t.moveMul,
}));

const heavyRifle = bullets({
  name: 'heavyRifle', range: [1.5, 110], ...G.heavyRifle, miss: 0.86, sound: 'enemy_heavy_rifle', muzzle: 'rifle', moveMul: 0.4, token: 'ranged',
  requires: e => canFire(e) && withinFootRange(e, 70),
});
const spotterRifle = bullets({
  name: 'spotterRifle', range: [1.5, 110], ...G.spotterRifle, miss: 0.9, sound: 'enemy_heavy_rifle', pitch: 1.04, muzzle: 'rifle', moveMul: 0.5, token: 'ranged',
  requires: e => canFire(e) && withinFootRange(e, 70),
});
/** The Brute plants himself and works a lane; this one walks with his squad and stops it moving when it wants to. */
const beltGun = bullets({
  name: 'beltGun', range: [2, 110], ...G.belt, miss: 1.2, sound: 'elite_flail_shot', pitch: 1.05, muzzle: 'enemy', moveMul: 0.5, token: null,
  requires: e => canFire(e) && withinFootRange(e, 70),
});
/** One man with a light submachine gun is no more heavy fire than one rifleman: it takes two or three of them to blur the player. */
export const SMG_PRESS = 0.45;
const runnerSmg = bullets({
  name: 'runnerSmg', range: [1, 44], ...G.runner, press: SMG_PRESS, miss: 1.25, sound: 'enemy_smg', pitch: 1.12, muzzle: 'enemy', moveMul: 0.82, token: 'ranged',
  requires: e => canFire(e) && withinFootRange(e, 30),
});
const flasherSmg = bullets({
  name: 'flasherSmg', range: [1, 48], ...G.flasher, press: SMG_PRESS, miss: 1.2, sound: 'enemy_smg', pitch: 0.96, muzzle: 'enemy', moveMul: 0.72, token: 'ranged',
  requires: e => canFire(e) && withinFootRange(e, 36),
});

/** The medic's: enough to be left alone with. */
const medicSmg = bullets({
  name: 'medicSmg', range: [1, 44], ...G.medic, press: SMG_PRESS, miss: 1.25, sound: 'enemy_smg', pitch: 1.04, muzzle: 'enemy', moveMul: 0.75, token: 'ranged',
  requires: e => canFire(e) && withinFootRange(e, 32),
});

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

function face(e: Enemy, s: Soldier | undefined): void {
  if (s && atFoe(s)) faceFoe(e, s);
  else e.face = s && !s.sees ? 'lock' : 'player';
}

interface PelletSpec {
  readonly name: string;
  readonly shots: number; readonly gap: number; readonly pellets: number; readonly damage: number; readonly speed: number;
  readonly windup: number; readonly cooldown: readonly [number, number]; readonly spread: readonly [number, number]; readonly range: number;
  readonly moveMul: number; readonly sound: string; readonly pitch: number; readonly recover: number;
}

/** A pump, a glint, then every shot it has. Pellets spread; nothing else in the garrison does. */
function pelletGun(t: PelletSpec): AttackDef {
  return {
    name: t.name, range: [0.5, t.range], los: false, token: 'ranged', cooldown: t.cooldown, windup: t.windup, active: t.gap, shots: t.shots, recover: t.recover, moveMul: t.moveMul,
    requires: e => (soldierOf(e) ? canAimFoe(e) && withinFootRange(e, t.range) : hasGun(e) && e.hasLos),
    begin(e, w) {
      face(e, soldierOf(e));
      w.ctx.audio.play('smg_reload', { position: e.center, volume: 0.55, pitch: t.pitch + 0.45 });
      muzzleOf(e, _muzzle);
      w.telegraphs.glint(_muzzle, 0xffa030, 0.85, e.attackWindup);
    },
    fire(e, w, index) {
      if (!spend(e, w, index === 0)) return;
      const s = soldierOf(e);
      muzzleOf(e, _muzzle);
      if (s && atFoe(s)) {
        for (let i = 0; i < t.pellets; i++) s.foe!.shotAt(_muzzle, t.damage * e.damageMul, 2.5 * nerveOf(s, w), e.id);
      } else {
        if (!s) aimAtPlayer(w, _muzzle, _want, t.speed, 0.15, 0.2, 3.6, e);
        else if (s.sees || w.cosmetic) aimRound(w, s.squad.outpost.track, _muzzle, _want, t.speed, s.rankDef, nerveOf(s, w), 0.45, 1);
        else _want.subVectors(s.aim, _muzzle).normalize();
        for (let i = 0; i < t.pellets; i++) {
          _dir.set(_want.x + rand(-t.spread[0], t.spread[0]), _want.y + rand(-t.spread[1], t.spread[1]), _want.z + rand(-t.spread[0], t.spread[0])).normalize();
          _vel.copy(_dir).multiplyScalar(t.speed);
          w.ctx.combat.spawnProjectile({
            origin: _muzzle, velocity: _vel, kind: 'bullet', team: 'enemy', damage: t.damage * e.damageMul, source: e.id, tracer: 'enemy', lifetime: 0.6, shooter: e,
          });
        }
        w.ctx.combat.enemyMuzzle(_muzzle, _want, 'shotgun', muzzleSocket(e));
        s?.squad.outpost.suppression.round(_muzzle, _want);
      }
      w.ctx.audio.play(t.sound, { position: _muzzle, pitch: t.pitch, pitchJitter: 0.06 });
      e.char.anim.play('shoot', 0.9);
    },
  };
}

const bothBarrels = pelletGun({ name: 'bothBarrels', ...G.double, moveMul: 0.72, sound: 'enemy_double_barrel', pitch: 1, recover: 0.25 });
/** He does not stop walking for it. */
const drum = pelletGun({ name: 'drum', ...G.drum, moveMul: 0.85, sound: 'enemy_drum_gun', pitch: 1, recover: 0.4 });

/** One round and a long pump. It is no shotgun at 20 m, which is the surprise, and the pump is the warning. */
const slug: AttackDef = {
  name: 'slug', range: [1, 60], los: false, token: 'ranged', cooldown: G.slug.cooldown, windup: G.slug.windup, active: 0.1, recover: 0.5, moveMul: 0.3,
  requires: e => (soldierOf(e) ? canAimFoe(e) && withinFootRange(e, 34) : hasGun(e) && e.hasLos && e.dist < 34),
  begin(e, w) {
    face(e, soldierOf(e));
    w.ctx.audio.play('smg_reload', { position: e.center, volume: 0.65, pitch: 1.1 });
    muzzleOf(e, _muzzle);
    w.telegraphs.glint(_muzzle, 0xffa030, 1, e.attackWindup);
  },
  fire(e, w) {
    if (!spend(e, w, true)) return;
    const s = soldierOf(e);
    muzzleOf(e, _muzzle);
    const damage = G.slug.damage * e.damageMul;
    if (s && atFoe(s)) {
      s.foe!.shotAt(_muzzle, damage, 0.9 * nerveOf(s, w), e.id);
      _dir.subVectors(s.foe!.center, _muzzle).normalize();
    } else {
      if (!s) aimAtPlayer(w, _muzzle, _dir, G.slug.speed, 0.6, 0.2, 2.8, e);
      else if (s.sees || w.cosmetic) aimRound(w, s.squad.outpost.track, _muzzle, _dir, G.slug.speed, s.rankDef, nerveOf(s, w), 0.8, 1);
      else _dir.subVectors(s.aim, _muzzle).normalize();
      _vel.copy(_dir).multiplyScalar(G.slug.speed);
      w.ctx.combat.spawnProjectile({ origin: _muzzle, velocity: _vel, kind: 'bullet', team: 'enemy', damage, source: e.id, tracer: 'heavy', lifetime: 1, shooter: e });
      s?.squad.outpost.suppression.round(_muzzle, _dir);
    }
    w.ctx.combat.enemyMuzzle(_muzzle, _dir, 'shotgun', muzzleSocket(e));
    w.ctx.audio.play('enemy_slug', { position: _muzzle, pitchJitter: 0.05 });
    e.char.anim.play('shoot', 0.65);
  },
};

/** Where he means to put it, on the ground: his order's place, the player with a little lead, or the last place he knows of. */
function spot(e: Enemy, w: AiWorld, flight: number, ordered: boolean): THREE.Vector3 {
  const s = soldierOf(e);
  if (s && ordered) _target.copy(s.throwAt);
  else if (s && atFoe(s)) _target.copy(s.foe!.center);
  else if (!s || s.sees || w.cosmetic) _target.copy(w.player.position);
  else _target.copy(s.squad.threat);
  if (!s || s.sees) {
    const v = s ? s.squad.outpost.track.velocity : w.player.velocity;
    _target.x += v.x * flight * 0.55;
    _target.z += v.z * flight * 0.55;
  }
  return _target;
}

type Load = 'he' | 'flash' | 'smoke';

/** One round out of a tube. `wide` metres is how far off a steady regular may put it. Returns its flight in seconds. */
function launch(e: Enemy, w: AiWorld, load: Load, blast: { damage: number; radius: number } | null, wide: number, ordered: boolean): number {
  const s = soldierOf(e);
  muzzleOf(e, _muzzle);
  spot(e, w, 0.7, ordered);
  const reach = Math.hypot(_target.x - _muzzle.x, _target.z - _muzzle.z);
  const flight = Math.min(FLIGHT[1], Math.max(FLIGHT[0], reach / TUBE_SPEED));
  const off = wide * (s ? s.rankDef.aim * nerveOf(s, w) : 1) * Math.sqrt(Math.random());
  randomUnit(_rand);
  _target.x += _rand.x * off;
  _target.z += _rand.z * off;
  _vel.set((_target.x - _muzzle.x) / flight, (_target.y - _muzzle.y) / flight + 0.5 * GRAVITY * flight, (_target.z - _muzzle.z) / flight);
  _dir.copy(_vel).normalize();
  // A live round goes off as it lands. The bang a flash makes comes a beat later, as a thrown one's does: that beat is the time to look away.
  const fuse = flight + (load === 'he' ? 0.08 : load === 'flash' ? 0.42 : 0.3);
  const tag = s && !w.cosmetic && load !== 'smoke' ? s.squad.outpost.comms.talk.thrown(s, _target, fuse, load === 'flash') : 0;
  w.ctx.combat.spawnProjectile({
    origin: _muzzle, velocity: _vel, kind: 'grenade', team: 'enemy', damage: 0, source: load === 'he' ? 'frag' : load === 'flash' ? 'flashbang' : 'smoke',
    gravity: -GRAVITY, fuse, lifetime: fuse + 1, trail: 'smoke', shooter: e, thrower: load === 'smoke' ? undefined : e.uid,
    explosion: blast && load === 'he'
      ? { radius: blast.radius, damage: blast.damage * e.damageMul, kind: 'grenade', selfDamage: 1, throwTag: tag || undefined }
      : { radius: 0.5, damage: 0, kind: 'grenade', scale: load === 'flash' ? 0.4 : 0.2 },
  });
  w.ctx.combat.enemyMuzzle(_muzzle, _dir, 'shotgun', muzzleSocket(e));
  w.ctx.audio.play('enemy_launcher', { position: _muzzle, pitch: load === 'he' ? 1 : load === 'flash' ? 1.22 : 0.86, pitchJitter: 0.05 });
  e.char.anim.play('shoot', 0.7);
  return fuse;
}

/** Room above him and above the mark, so it goes over what the player hides behind and not into the ceiling. */
export function canLob(e: Enemy, w: AiWorld, at: THREE.Vector3): boolean {
  const d = Math.hypot(at.x - e.position.x, at.z - e.position.z);
  if (d < TUBE_RANGE[0] || d > TUBE_RANGE[1]) return false;
  _want.copy(at).y += 1.7;
  _dir.copy(e.position).y += e.def.eyeHeight + 0.35;
  return w.director.clearLine(_dir, _want);
}

/** Any of his own within `r` metres of `at`: he does not drop a live one there. */
export function crowded(s: Soldier, at: THREE.Vector3, r: number): boolean {
  for (const m of s.squad.outpost.soldiers) if (m !== s && m.fighting && m.e.alive && m.e.position.distanceToSquared(at) < r * r) return true;
  return false;
}
const clearToFire = (e: Enemy, r: number): boolean => {
  const s = soldierOf(e);
  return !s || !crowded(s, s.squad.threat, r);
};

/**
 * The lob itself, as the squad's throw: called `grenade`, started by an order (`Soldier.throwKind`) from the squad's frag or flash
 * drill or from his own judgement (index.ts), and announced the way a throw is.
 */
function tube(load: 'he' | 'flash', blast: { damage: number; radius: number } | null, wide: number): AttackDef {
  return {
    ...grenade,
    cooldown: G.lightTube.cooldown,
    windup: G.lightTube.windup,
    recover: 0.45,
    moveMul: 0.35,
    requires: e => {
      const s = soldierOf(e);
      if (!s) return hasGun(e) && e.hasLos && e.dist > TUBE_RANGE[0] && e.dist < 40;
      return s.fighting && calm(s) && !s.silent && s.throwKind !== null && s.weapon === 'primary' && hasGun(e);
    },
    begin(e, w) {
      const s = soldierOf(e);
      face(e, s);
      muzzleOf(e, _muzzle);
      w.telegraphs.glint(_muzzle, load === 'flash' ? 0xffffff : 0xff9030, 0.9, e.attackWindup);
      w.ctx.audio.play('grenade_pin', { position: e.center, volume: 0.5, pitch: 0.8 });
      if (s) s.throwCalled = s.squad.outpost.comms.say(load === 'flash' ? 'flash' : 'frag', s, null, { noQueue: true }) >= 0;
    },
    fire(e, w) {
      const s = soldierOf(e);
      if (s && !s.throwCalled) s.squad.outpost.comms.say(load === 'flash' ? 'flash' : 'frag', s, null, { force: true }, w.now);
      launch(e, w, load, blast, wide, true);
      if (!s) return;
      s.throwCalled = false;
      if (load === 'flash') s.flashes--;
      else s.grenades--;
      s.throwKind = null;
    },
  };
}

const lightTube = tube('he', G.lightTube, 0.9);
const flashTube = tube('flash', null, 1.1);

/** Three over the top, each aimed afresh, and then he has to stop. Close in he has nothing: it would be his own feet. */
const heavyTube: AttackDef = {
  name: 'heavyTube', range: [TUBE_RANGE[0], TUBE_RANGE[1]], los: false, token: 'ranged', cooldown: G.heavyTube.cooldown, windup: G.heavyTube.windup,
  active: G.heavyTube.gap, shots: G.heavyTube.shots, recover: 0.6, moveMul: 0.25,
  requires: e => (soldierOf(e) ? (canAimFoe(e) || blindLob(e)) && withinFootRange(e, 50) && clearToFire(e, 4.6) : hasGun(e) && e.hasLos),
  begin(e, w) {
    const s = soldierOf(e);
    face(e, s);
    muzzleOf(e, _muzzle);
    w.telegraphs.glint(_muzzle, 0xff9030, 1.1, e.attackWindup);
    w.ctx.audio.play('autocannon_zoom', { position: e.center, volume: 0.6, pitch: 0.9 });
    if (s) s.squad.outpost.comms.say('tubeOut', s);
  },
  fire(e, w, index) {
    if (spend(e, w, index === 0)) launch(e, w, 'he', G.heavyTube, 1.5 + index * 0.35, false);
  },
};

/** He cannot see the player but he knows where that is, and a grenade does not mind a wall in the way. */
function blindLob(e: Enemy): boolean {
  const s = soldierOf(e);
  if (!s || !s.fighting || !calm(s) || s.silent || s.weapon !== 'primary' || s.mag <= 0 || s.reloadUntil > 0 || !hasGun(e)) return false;
  const o = s.squad.outpost;
  return o.w.now - s.squad.seenAt < 5 && canLob(e, o.w, s.squad.threat);
}

/** The Smoke Man's live round: one at a time and seldom. His smoke is `smokeTube`. */
const smokeLive: AttackDef = {
  ...heavyTube, name: 'smokeLive', cooldown: G.smokeTube.cooldown, windup: G.smokeTube.windup, active: 0.1, shots: 1,
  requires: e => (soldierOf(e) ? canAim(e) && withinFootRange(e, 46) && clearToFire(e, 4.4) : hasGun(e) && e.hasLos),
  fire(e, w) {
    if (spend(e, w, true)) launch(e, w, 'he', G.smokeTube, 1.6, false);
  },
};

/** Ordered by index.ts when the squad is about to cross open ground: `Soldier.smokeAt` is where it is wanted. */
const smokeTube: AttackDef = {
  name: 'smokeTube', range: [0, 90], los: false, token: null, cooldown: [2, 3], windup: 0.45, active: 0.1, recover: 0.4, moveMul: 0.4, weight: 10,
  requires: e => {
    const s = soldierOf(e);
    if (!s) return false;
    return s.fighting && calm(s) && !s.silent && s.smokeWanted && s.weapon === 'primary' && s.mag > 0 && s.reloadUntil === 0 && hasGun(e);
  },
  begin(e, w) {
    const s = soldierOf(e);
    e.face = 'lock';
    muzzleOf(e, _muzzle);
    w.telegraphs.glint(_muzzle, 0xd8dcd0, 0.7, e.attackWindup);
    if (s) s.squad.outpost.comms.say('smokeOut', s, null, { noQueue: true });
  },
  fire(e, w) {
    const s = soldierOf(e);
    if (!s || !spend(e, w, false)) return;
    s.throwAt.copy(s.smokeAt);
    const fuse = launch(e, w, 'smoke', null, 0.6, true);
    s.smokeWanted = false;
    if (!w.cosmetic) s.squad.outpost.variants.smokeLands(s.smokeAt, fuse);
  },
};

/** Slow, loud, and it takes the wall with it. He says so first, and there are over half a second between them. */
const cannon: AttackDef = {
  name: 'cannon', range: [6, 130], los: false, token: null, cooldown: G.cannon.cooldown, windup: G.cannon.windup, active: G.cannon.gap, shots: G.cannon.shots, recover: 0.7, moveMul: 0.1,
  requires: e => (soldierOf(e) ? canAimFoe(e) && withinFootRange(e, 62) && clearToFire(e, 3.2) : hasGun(e) && e.hasLos),
  begin(e, w) {
    const s = soldierOf(e);
    face(e, s);
    muzzleOf(e, _muzzle);
    w.telegraphs.glint(_muzzle, 0xff3010, 1.3, e.attackWindup);
    w.ctx.audio.play('autocannon_zoom', { position: e.center, volume: 0.85, pitch: 0.55 });
    if (s) s.squad.outpost.comms.say('cannonOut', s);
  },
  fire(e, w, index) {
    if (!spend(e, w, index === 0)) return;
    const s = soldierOf(e);
    muzzleOf(e, _muzzle);
    const foe = s && atFoe(s) ? s.foe! : null;
    const { speed, radius } = G.cannon;
    const damage = G.cannon.damage * e.damageMul;
    if (foe) _target.copy(foe.center);
    else if (!s) _target.copy(w.player.chest).addScaledVector(w.player.velocity, (_muzzle.distanceTo(w.player.chest) / speed) * 0.6);
    else if (s.sees || w.cosmetic) interceptPoint(w, s.squad.outpost.track, _muzzle, speed, s.rankDef.lead, _target);
    else _target.copy(s.aim);
    // Off by a man's width or two, and at his feet: what hurts is the burst.
    randomUnit(_rand);
    _target.addScaledVector(_rand, 0.9 * (s ? s.rankDef.aim * nerveOf(s, w) : 1) * Math.sqrt(Math.random()));
    if (!w.player.airborne) _target.y -= 0.7;
    _dir.subVectors(_target, _muzzle).normalize();
    _vel.copy(_dir).multiplyScalar(speed);
    w.ctx.combat.spawnProjectile({
      origin: _muzzle, velocity: _vel, kind: 'shell', team: 'enemy', damage: damage * 0.5, source: e.id, lifetime: 4, trail: 'smoke', shooter: e,
      explosion: { radius, damage, kind: 'enemy', scale: 0.7, selfDamage: 1 },
    });
    foe?.blast(_target, radius, damage, _muzzle.distanceTo(_target) / speed, e.id);
    w.ctx.combat.enemyMuzzle(_muzzle, _dir, 'autocannon' satisfies MuzzleKind, muzzleSocket(e));
    s?.squad.outpost.suppression.round(_muzzle, _dir);
    w.ctx.audio.play('enemy_cannon', { position: _muzzle, pitchJitter: 0.05 });
    e.char.anim.play('shoot', 0.6);
  },
};

/** The ordinary men's own list, and with no squad what the swarm's version of him does. */
const OWN: Partial<Record<VariantId, readonly AttackDef[]>> = {
  heavyRifleman: [heavyRifle, buttStroke, grenade],
  machineGunner: [beltGun, buttStroke],
  lightGrenadier: [either(soldierAttacks('trooper')[0]!, gun({
    name: 'rifle', range: [1.5, 34], shots: 3, gap: 0.1, damage: 5, speed: 60, windup: 0.4, cooldown: [1.4, 2.2], lead: 0.5, missStill: 0.35, missFast: 4.4,
    sound: 'enemy_rifle', muzzle: 'enemy',
  })), buttStroke, lightTube],
  runner: [runnerSmg, buttStroke],
  doubleBarrel: [bothBarrels, buttStroke],
  slugGunner: [slug, buttStroke],
  drumGunner: [drum, buttStroke],
  gunShieldBrute: [machineGun, buttStroke],
  cannonBrute: [cannon, buttStroke],
  heavyGrenadier: [heavyTube, buttStroke],
  smokeMan: [smokeTube, smokeLive, buttStroke],
  flasher: [flasherSmg, buttStroke, flashTube],
  combatMedic: [medicSmg, buttStroke],
  sniperSpotter: [spotterRifle, buttStroke],
  deadeye: [marksman({ ...G.deadeye, pitch: 1.16 })],
  heavySniper: [marksman({ ...G.bigRifle, pitch: 0.8 })],
  ultraGrenadier: [heavyTube, buttStroke],
  ultraCannon: [cannon, buttStroke],
};

const lists = new Map<VariantId, AttackDef[]>();
/** One shared list a subtype: attacks hold no per-enemy state. Null for the four ordinary men. */
export function variantAttacks(id: VariantId): AttackDef[] | null {
  const own = OWN[id];
  if (!own) return null;
  let list = lists.get(id);
  if (!list) lists.set(id, (list = [...own, backup]));
  return list;
}
