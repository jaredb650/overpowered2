/**
 * The satchel's charges (the `satchel*` mods, one `ammo` slot): what the pack is while each is fitted, when it goes off by
 * itself, and what comes out of it. The plain satchel and the demolition charge are ordinary blasts (Projectiles.explode); the
 * other five end here (`fireCharge`).
 *
 *   mine      anti-personnel mine: lies on the ground, goes off under the first man who steps on it, takes his legs
 *   claymore  stands facing the way it was thrown (or out of the wall it is on) and fires a fan of steel balls that way
 *   shaped    sticks anywhere with a trip beam; no big blast, one jet of copper down the beam through men and armour. On a
 *             vehicle or a man the jet goes into what it is stuck to
 *   tankmine  lies on the ground, men may walk over it, goes off under a vehicle or a heavy machine
 *
 *   ied       never thrown but planted by hand, two at most, and set off by a call to it: the biggest blast of them all
 *
 * All of them still answer the clacker (right click), and all are the player's one stock of satchels.
 */
import * as THREE from 'three';
import { HumanoidBone as B } from '../characters/rig';
import { CG, type Ctx } from '../core/contracts';
import type { EnemyInstance, ExplosionSpec, MissileTarget, ShotSpec, StruckList } from '../core/gameplay';
import type { Combat } from './Combat';
import { CHARGES } from './chargeData';
import { jumboBlast } from './quiverEndings';
import { closestSegmentPoints } from './geometry';
import { HOLD_BONE, HOLD_CARRIER, HOLD_ENEMY } from './hold';
import type { Projectile } from './Projectiles';

/** The machines on legs an anti-tank mine is for. Everything else on foot walks over it. */
const HEAVY: ReadonlySet<string> = new Set(['juggernaut', 'titan', 'damaged_titan', 'turned_bailiff']);

const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _aim = new THREE.Vector3(), _right = new THREE.Vector3(), _over = new THREE.Vector3(), _from = new THREE.Vector3(), _end = new THREE.Vector3();
const _near: EnemyInstance[] = [];
const _hulls: MissileTarget[] = [];
const _part = { distance: Infinity, part: null };

/** The face it sits on, outward: a planted charge keeps it as the way of its (all but nothing) velocity. */
const axisOf = (p: Projectile, out: THREE.Vector3): THREE.Vector3 => (p.velocity.lengthSq() > 1e-10 ? out.copy(p.velocity).normalize() : out.copy(UP));

/** Metres from `at` to the nearest enemy vehicle's hull, or Infinity past `reach`. */
export function hullNear(ctx: Ctx, at: THREE.Vector3, reach: number): number {
  const v = ctx.enemies.vehicles;
  if (typeof v?.paintable !== 'function') return Infinity;
  _hulls.length = 0;
  v.paintable(_hulls);
  let best = Infinity;
  for (let i = 0; i < _hulls.length; i++) {
    const h = _hulls[i]!;
    if (!h.alive) continue;
    const exact = h as MissileTarget & { nearest?(point: THREE.Vector3, out: typeof _part): void };
    let d: number;
    if (h.hullDistance) d = h.hullDistance(at);
    else if (exact.nearest) {
      exact.nearest(at, _part);
      d = _part.distance;
    } else {
      const r = h.paintRadius ?? 1.6;
      d = Math.abs(h.center.y - at.y) > r + 1 ? Infinity : Math.hypot(h.center.x - at.x, h.center.z - at.z) - r * 0.75;
    }
    if (d < best) best = d;
  }
  _hulls.length = 0;
  return best <= reach ? best : Infinity;
}

/** Which way a claymore fires: out of a wall or a ceiling it is on, else the way it was thrown, level with the ground under it. */
export function claymoreAim(p: Projectile, out: THREE.Vector3): THREE.Vector3 {
  const axis = axisOf(p, _c);
  if (axis.y < 0.55) return out.copy(axis);
  out.copy(p.tripDir);
  out.addScaledVector(axis, -out.dot(axis));
  return out.lengthSq() < 1e-6 ? out.set(0, 0, -1) : out.normalize();
}

/** Which way a shaped charge fires: into what it is stuck to when that is a man or a machine, else out along its beam. */
function jetAim(p: Projectile, out: THREE.Vector3): THREE.Vector3 {
  axisOf(p, out);
  return p.inward ? out.negate() : out;
}

/** It has just come to rest (or a friend's has, on their screen): it starts to arm, and looks at what it is on. */
export function seatCharge(ctx: Ctx, p: Projectile): void {
  p.tripArmed = false;
  p.chargeClock = 0;
  p.tripLen = 0;
  p.inward = false;
  if (p.charge !== 'shaped') return;
  const k = p.hold.kind;
  p.inward = k === HOLD_BONE || k === HOLD_ENEMY || k === HOLD_CARRIER || hullNear(ctx, p.position, 0.35) < Infinity;
  if (p.inward) return;
  const out = axisOf(p, _a);
  const wall = ctx.physics.raycast(_b.copy(p.position).addScaledVector(out, 0.1), out, CHARGES.shaped.beam, CG.World);
  p.tripLen = wall ? Math.max(0.2, wall.distance + 0.1) : CHARGES.shaped.beam;
}

/** Someone a mine or a beam is meant for: not the dead, not a prisoner who has given up, not one of the story's people. */
const counts = (e: EnemyInstance): boolean => e.alive && !e.scriptedNpc && !e.outOfIt;

/** A planted charge's own watch, once a frame. True: something has set it off. A friend's copy only draws, its owner decides. */
export function watchCharge(ctx: Ctx, p: Projectile, dt: number): boolean {
  const kind = p.charge;
  if (!kind || kind === 'demo') return false;
  if (kind === 'ied') {
    // Only the call sets it off. Its light is a slow one until it rings (Projectiles.ring).
    p.blink = p.beeps > 0 ? (p.age * 9) % 1 < 0.5 ? 1 : 0 : (p.age * 0.5) % 1 < 0.1 ? 1 : 0;
    return false;
  }
  if (p.age < CHARGES.arm) {
    p.blink = (p.age * 10) % 1 < 0.5 ? 1 : 0;
    return false;
  }
  if (!p.tripArmed) {
    p.tripArmed = true;
    ctx.audio.play('stake_beep', { position: p.position, volume: 0.5, pitch: 1.7 });
  }
  p.blink = (p.age * 0.7) % 1 < 0.16 ? 1 : 0;
  if (kind === 'shaped' && !p.inward) {
    axisOf(p, _a);
    p.tripEnd.copy(p.position).addScaledVector(_a, p.tripLen);
    ctx.fx.beam(_b.copy(p.position).addScaledVector(_a, 0.1), p.tripEnd, 'laser', 0.014, Math.max(0.06, dt * 2.2));
  } else if (kind === 'claymore') {
    // Two short beams, the edges of what sets it off: which way it looks is plain from anywhere.
    const C = CHARGES.claymore;
    claymoreAim(p, _aim);
    lens(p, _from);
    for (let s = -1; s <= 1; s += 2) {
      _a.copy(_aim).applyAxisAngle(_aim.y > 0.9 || _aim.y < -0.9 ? _d.set(1, 0, 0) : UP, s * C.across * C.tripShare);
      ctx.fx.beam(_from, _b.copy(_from).addScaledVector(_a, 1.5), 'laser', 0.006, Math.max(0.06, dt * 2.2));
    }
  }
  if (p.cosmetic || p.ghost) return false;
  p.chargeClock -= dt;
  if (p.chargeClock > 0) return false;
  p.chargeClock = CHARGES.look;
  return kind === 'mine' ? steppedOn(ctx, p) : kind === 'claymore' ? inFront(ctx, p) : kind === 'shaped' ? !p.inward && crossed(ctx, p) : drivenOver(ctx, p);
}

function steppedOn(ctx: Ctx, p: Projectile): boolean {
  return manOn(ctx, p, CHARGES.mine.step) !== null;
}

/** The man whose feet are nearest a mine, within `reach` of it. */
function manOn(ctx: Ctx, p: Projectile, reach: number): EnemyInstance | null {
  let best: EnemyInstance | null = null, far = reach;
  const n = ctx.enemies.query(p.position, reach + 2.5, _near) || 0;
  for (let i = 0; i < n; i++) {
    const e = _near[i]!;
    if (!counts(e) || e.id === 'drone' || Math.abs(e.position.y - p.position.y) > CHARGES.mine.rise) continue;
    const d = Math.hypot(e.position.x - p.position.x, e.position.z - p.position.z) - (HEAVY.has(e.id) ? 0.9 : 0);
    if (d < far) {
      far = d;
      best = e;
    }
  }
  _near.length = 0;
  return best;
}

/** Where a claymore's face is: up on its legs on a floor, on the wall otherwise. */
function lens(p: Projectile, out: THREE.Vector3): THREE.Vector3 {
  axisOf(p, _c);
  return out.copy(p.position).addScaledVector(_c, _c.y >= 0.55 ? CHARGES.claymore.height - 0.055 : 0.07);
}

function inFront(ctx: Ctx, p: Projectile): boolean {
  const C = CHARGES.claymore;
  claymoreAim(p, _aim);
  lens(p, _from);
  const n = ctx.enemies.query(_from, C.trip + 1, _near) || 0;
  let hit = false;
  for (let i = 0; i < n && !hit; i++) {
    const e = _near[i]!;
    if (!counts(e)) continue;
    // The nearest of him to the case's own height, so one on the stairs above does not count and a crouched one does.
    _a.copy(e.position).setY(THREE.MathUtils.clamp(_from.y, e.position.y, e.position.y + 1.8)).sub(_from);
    const d = _a.length();
    if (d > C.trip || d < 1e-3) continue;
    _a.divideScalar(d);
    if (_a.dot(_aim) < Math.cos(C.across * C.tripShare)) continue;
    hit = !ctx.physics.raycast(_from, _a, d, CG.World);
  }
  _near.length = 0;
  return hit;
}

function crossed(ctx: Ctx, p: Projectile): boolean {
  const S = CHARGES.shaped;
  _b.lerpVectors(p.position, p.tripEnd, 0.5);
  const n = ctx.enemies.query(_b, p.tripLen * 0.5 + 2, _near) || 0;
  let hit = false;
  for (let i = 0; i < n && !hit; i++) {
    const e = _near[i]!;
    if (!counts(e)) continue;
    _a.copy(e.position);
    _a.y += Math.max(1.6, e.char?.rig?.height ?? 1.75);
    hit = closestSegmentPoints(p.position, p.tripEnd, e.position, _a).dist2 < (S.trip + (HEAVY.has(e.id) ? 0.8 : 0)) ** 2;
  }
  _near.length = 0;
  if (hit) return true;
  // A vehicle: something new stands in the beam, and it is a hull.
  axisOf(p, _a);
  const wall = ctx.enemies.vehicles ? ctx.physics.raycast(_c.copy(p.position).addScaledVector(_a, 0.1), _a, p.tripLen, CG.World) : null;
  return !!wall && wall.distance < p.tripLen - 0.35 && hullNear(ctx, wall.point, 0.4) < Infinity;
}

function drivenOver(ctx: Ctx, p: Projectile): boolean {
  const T = CHARGES.tankmine;
  const n = ctx.enemies.query(p.position, 4, _near) || 0;
  let hit = false;
  for (let i = 0; i < n && !hit; i++) {
    const e = _near[i]!;
    hit = e.alive && HEAVY.has(e.id) && Math.hypot(e.position.x - p.position.x, e.position.z - p.position.z) < 1.5 && Math.abs(e.position.y - p.position.y) < 1.5;
  }
  _near.length = 0;
  // Under a hull is as good as against one: a tank's belly is half a metre off the ground between its tracks.
  return hit || hullNear(ctx, p.position, T.near) < Infinity || hullNear(ctx, _a.copy(p.position).setY(p.position.y + T.belly), T.near) < Infinity;
}

// ---------------------------------------------------------------------------------------------
// Going off
// ---------------------------------------------------------------------------------------------

const BLAST: ExplosionSpec = { radius: 0, damage: 0, kind: 'grenade', source: 'satchel_mine', team: 'player' };
const UNDER: ExplosionSpec = { radius: 0, damage: 0, kind: 'barrel', source: 'satchel_tankmine', team: 'player', sparesWorld: true };
/** The middle of the IED: certain death, with no look, push or hole in the map of its own. */
const CORE: ExplosionSpec = {
  radius: CHARGES.ied.kill, damage: CHARGES.ied.blast, kind: 'siege', source: 'satchel_ied', team: 'player', instakill: true, selfDamage: 0, playerPush: 0, worldObject: true, sparesWorld: true,
};
const BALL: ShotSpec = {
  damage: 0, source: 'satchel_claymore', team: 'player', maxDistance: CHARGES.claymore.reach, force: 15, severMult: 2.6, type: 'pellet',
  pierce: CHARGES.claymore.pierce, impactScale: 1.1, falloff: { from: CHARGES.claymore.from, to: CHARGES.claymore.reach, floor: CHARGES.claymore.floor },
};
const _struck: StruckList = {
  count: 0, walls: 0, points: Array.from({ length: CHARGES.shaped.bodies + 2 }, () => new THREE.Vector3()), enemies: new Array(CHARGES.shaped.bodies + 2).fill(null),
};
const JET: ShotSpec = {
  damage: 0, source: 'satchel_shaped', team: 'player', force: 60, severMult: 5, type: 'bullet', armorPiercing: true, armour: 'heavy',
  pierce: CHARGES.shaped.bodies, penetrate: CHARGES.shaped.pierce, penetrateWalls: 1, bodyCost: 0, impactScale: 2.4, struck: _struck,
};

/** For tests: what the last claymore threw. */
export const claymoreFired = { aimed: 0, fan: 0 };

/**
 * The charge goes off. On its owner's screen it kills; a friend's copy runs the same code under `Combat.watching`, so the balls,
 * the jet and the light are drawn there and nothing is hurt (its blast comes by `boom`, as every blast does). `whole`: all of it now,
 * for a host that is only for this moment acting for a guest (Projectiles.popVehicleSticky).
 */
export function fireCharge(ctx: Ctx, combat: Combat, p: Projectile, whole = false): void {
  switch (p.charge) {
    case 'mine': return mineOff(ctx, combat, p);
    case 'claymore': return claymoreOff(ctx, combat, p, whole);
    case 'shaped': return jetOff(ctx, combat, p);
    case 'tankmine': return tankmineOff(ctx, combat, p);
    case 'ied': return iedOff(ctx, combat, p);
  }
}

/** The blast the charge carries, as the shot filled it (perks and implants included). Null on a copy. */
function blastOf(p: Projectile, source: string): ExplosionSpec {
  BLAST.radius = p.blastRadius;
  BLAST.damage = p.blastDamage;
  BLAST.kind = p.blastKind;
  BLAST.source = source;
  BLAST.team = p.team;
  BLAST.selfDamage = p.blastSelf;
  BLAST.playerPush = p.blastPush;
  BLAST.scale = p.blastScale;
  BLAST.shake = p.blastShake;
  return BLAST;
}

/** How much more than its plain self the shot was worth: damage perks and implants. 1 on a copy. */
const worth = (p: Projectile, plain: number): number => (p.cosmetic || !(p.blastDamage > 0) ? 1 : p.blastDamage / plain);

function mineOff(ctx: Ctx, combat: Combat, p: Projectile): void {
  const M = CHARGES.mine;
  const at = _from.copy(p.position).addScaledVector(axisOf(p, _a), 0.1);
  if (!p.cosmetic && p.resting) {
    // Whoever is standing on it: the legs first, then the blast throws what is left.
    const e = manOn(ctx, p, M.stood);
    if (e && !HEAVY.has(e.id)) {
      const k = worth(p, M.blast);
      for (let s = 0; s < 2; s++) {
        const o = combat.strikeOptions('pellet', 'satchel_mine');
        o.severMult = M.sever;
        o.force = 14;
        o.quiet = true;
        _b.copy(e.position).setY(e.position.y + 0.3);
        combat.strike(e, _b, UP, _c.set(0, 1, 0), s ? B.shinR : B.shinL, s ? 'shinR' : 'shinL', M.leg * k, o);
      }
    }
  }
  combat.explode(at, blastOf(p, 'satchel_mine'));
  ctx.fx.ring(at, UP, 0xffc27a, 3.4);
  ctx.fx.sparks(at, UP, 26, 0xffb060);
}

function claymoreOff(ctx: Ctx, combat: Combat, p: Projectile, whole: boolean): void {
  const C = CHARGES.claymore;
  const { fx, audio, render } = ctx;
  claymoreAim(p, _aim);
  lens(p, _from);
  // The blast stands behind the plate, so its cover test does not start inside the wall it is on.
  combat.explode(_end.copy(_from).addScaledVector(_aim, 0.05), blastOf(p, 'satchel_claymore'));
  fx.muzzleFlash(_from, _aim, 'autocannon');
  fx.ring(_from, _aim, 0xffb45a, 4.4);
  fx.sparks(_from, _aim, 60, 0xffc070);
  render.lights.flash(_from, 0xffb060, 34, 18, 0.12);
  audio.play('shotgun_fire', { position: _from, volume: 1, pitch: 0.52 });
  audio.play('mgl_detonate', { position: _from, volume: 0.8, pitch: 0.8 });

  claymoreFired.aimed = claymoreFired.fan = 0;
  const v = volleys.find(q => q.left === 0) ?? (volleys.push({ from: new THREE.Vector3(), aim: new THREE.Vector3(), damage: 0, team: 'player', watched: false, left: 0 }), volleys[volleys.length - 1]!);
  v.from.copy(_from);
  v.aim.copy(_aim);
  v.damage = C.damage * worth(p, C.blast);
  v.team = p.team;
  v.watched = p.cosmetic;
  v.left = C.frames;
  // Every ball in one frame, with half a dozen men torn up by them, held the game for a tenth of a second: they go over a few.
  do throwBalls(ctx, combat, v); while (whole && v.left > 0);
}

interface Volley { from: THREE.Vector3; aim: THREE.Vector3; damage: number; team: ExplosionSpec['team']; watched: boolean; left: number }
/** Claymores whose balls are still leaving. Reused, and never more than have gone off within a few frames of each other. */
const volleys: Volley[] = [];

/** The rest of every claymore's balls, once a frame (Projectiles.update). */
export function stepVolleys(ctx: Ctx, combat: Combat): void {
  for (let i = 0; i < volleys.length; i++) {
    const v = volleys[i]!;
    if (v.left === 0) continue;
    if (v.watched) combat.watching++;
    try {
      throwBalls(ctx, combat, v);
    } finally {
      if (v.watched) combat.watching--;
    }
  }
}

/** A new run: nothing of the last one is still in the air. */
export function clearVolleys(): void {
  for (const v of volleys) v.left = 0;
}

/** One frame's share of a claymore: every so-many-th man in front, and every so-many-th ball of the fan. */
function throwBalls(ctx: Ctx, combat: Combat, v: Volley): void {
  const C = CHARGES.claymore;
  const turn = --v.left;
  _from.copy(v.from);
  _aim.copy(v.aim);
  _right.crossVectors(_aim, Math.abs(_aim.y) > 0.9 ? _d.set(1, 0, 0) : UP).normalize();
  _over.crossVectors(_right, _aim).normalize();
  BALL.damage = v.damage;
  BALL.team = v.team;
  const cosAcross = Math.cos(C.across), n = Math.min(ctx.enemies.query(_from, C.reach, _near) || 0, 96);
  for (let i = 0; i < n && claymoreFired.aimed < C.aimed; i++) {
    const e = _near[i]!;
    if (!e.alive || e.uid % C.frames !== turn) continue;
    _a.subVectors(e.center, _from);
    const d = _a.length();
    if (d < 1e-3 || d > C.reach) continue;
    const up = Math.abs(_a.dot(_over)) / d;
    _b.copy(_a).addScaledVector(_over, -_a.dot(_over)).normalize();
    // In the fan, give or take half a body.
    if (_b.dot(_aim) < cosAcross || up > Math.sin(C.tall) + 0.9 / d) continue;
    const balls = C.each + Math.round(C.close * Math.max(0, 1 - d / C.far));
    for (let k = 0; k < balls; k++) {
      _end.copy(e.center);
      _end.y += (Math.random() - 0.45) * 1.1;
      _end.addScaledVector(_right, (Math.random() - 0.5) * 0.3);
      BALL.tracer = k % 3 === 0 ? 'heavy' : undefined;
      combat.fireRay(_from, _b.subVectors(_end, _from).normalize(), BALL);
      claymoreFired.aimed++;
    }
  }
  _near.length = 0;
  for (let i = turn; i < C.balls; i += C.frames) {
    // One to each slice of the fan, so it has no holes a man could stand in.
    const x = Math.tan((((i + Math.random()) / C.balls) * 2 - 1) * C.across), y = Math.tan((Math.random() * 2 - 1) * C.tall);
    _b.copy(_aim).addScaledVector(_right, x).addScaledVector(_over, y).normalize();
    BALL.tracer = i % 3 === 0 ? 'heavy' : undefined;
    combat.fireRay(_from, _b, BALL);
    claymoreFired.fan++;
  }
}

function jetOff(ctx: Ctx, combat: Combat, p: Projectile): void {
  const S = CHARGES.shaped;
  const { fx, audio, render, physics } = ctx;
  jetAim(p, _aim);
  _from.copy(p.position).addScaledVector(_aim, p.inward ? -0.02 : 0.1);
  const k = worth(p, S.blast);

  // The armour first, while its hit box still stands there.
  const wall = physics.raycast(_from, _aim, S.reach, CG.World);
  let hull = false;
  if (!p.cosmetic && wall?.collider) {
    hull = ctx.enemies.vehicles?.direct(wall.collider, wall.point, S.vehicle * k, 'rocket', 'satchel_shaped') === true;
    if (!hull) ctx.world.objects?.damageExplosive(wall.collider, S.wall * k, 'satchel_shaped', wall.point);
  }
  // The line itself: every body on it, the dead too, and through one thin wall.
  _struck.count = 0;
  JET.damage = S.damage * k;
  JET.bossDamage = S.boss * k;
  JET.maxDistance = S.reach;
  JET.team = p.team;
  const shot = combat.fireRay(_from, _aim, JET);
  const length = hull ? wall!.distance + 3 : Math.max(0.6, shot.end.distanceTo(_from));
  _end.copy(_from).addScaledVector(_aim, length);
  // It is as thick as a wrist: whoever it passes this near is hit as well, the crew behind the plate among them.
  if (!p.cosmetic) {
    _b.lerpVectors(_from, _end, 0.5);
    const n = ctx.enemies.query(_b, length / 2 + 2, _near) || 0;
    for (let i = 0; i < n; i++) {
      const e = _near[i]!;
      if (!e.alive || already(e)) continue;
      const tall = Math.max(1.5, e.char?.rig?.height ?? 1.75);
      _a.copy(e.position).setY(e.position.y + tall);
      const hit = closestSegmentPoints(_from, _end, e.position, _a);
      if (hit.dist2 > (S.width + 0.22) ** 2) continue;
      _c.lerpVectors(_from, _end, hit.s);
      const up = (_c.y - e.position.y) / tall;
      const o = combat.strikeOptions('bullet', 'satchel_shaped');
      o.pierces = true;
      o.armour = 'heavy';
      o.force = JET.force!;
      o.severMult = JET.severMult!;
      o.bossDamage = S.boss * k;
      combat.strike(e, _c, _d.copy(_aim).negate(), _aim, undefined, up > 0.86 ? 'head' : up > 0.62 ? 'chest' : up > 0.48 ? 'abdomen' : i % 2 ? 'legL' : 'legR', S.damage * k, o);
    }
    _near.length = 0;
  }
  for (let i = 0; i < _struck.count; i++) _struck.enemies[i] = null;

  // Next to no fireball: a crack, a thick bright line that hangs a moment, copper thrown off both ends.
  combat.explode(_a.copy(_from).addScaledVector(_aim, p.inward ? -0.15 : 0), blastOf(p, 'satchel_shaped'));
  _b.copy(_from).addScaledVector(_aim, -0.15);
  fx.beam(_b, _end, 'jet', 0.34, 0.2);
  fx.beam(_b, _end, 'jet', 0.12, 0.3);
  fx.tracer(_b, _end, 'sabot');
  fx.ring(_from, _aim, 0xff9038, 2.6);
  fx.sparks(_from, _aim, 40, 0xffaa45);
  fx.sparks(_end, _aim, 34, 0xffaa38);
  fx.sparks(_end, _d.copy(_aim).negate(), 24, 0xfff2d0);
  for (let d = 3; d < length; d += 6) fx.ring(_c.copy(_from).addScaledVector(_aim, d), _aim, 0xffc070, 1.1 + d * 0.02);
  render.lights.flash(_from, 0xffd8a0, 30, 16, 0.14);
  render.lights.flash(_end, 0xffb060, 22, 12, 0.18);
  audio.play('sabot_fire', { position: _from, volume: 0.9, pitch: 0.82 });
  audio.play('30mmshell_explode', { position: _from, volume: 1, pitch: 0.8 });
  audio.play('tank_cannon', { position: _from, volume: 0.55, pitch: 1.35 });
}

function already(e: EnemyInstance): boolean {
  for (let i = 0; i < _struck.count; i++) if (_struck.enemies[i] === e) return true;
  return false;
}

function tankmineOff(ctx: Ctx, combat: Combat, p: Projectile): void {
  const T = CHARGES.tankmine;
  const at = _from.copy(p.position).addScaledVector(axisOf(p, _a), 0.12);
  if (!p.cosmetic) {
    const k = worth(p, T.blast);
    UNDER.radius = T.under;
    UNDER.damage = T.vehicle * k;
    UNDER.team = p.team;
    ctx.enemies.vehicles?.blast(at, UNDER);
    const n = ctx.enemies.query(at, T.under + 2, _near) || 0;
    for (let i = 0; i < n; i++) {
      const e = _near[i]!;
      if (!e.alive || !HEAVY.has(e.id) || Math.hypot(e.position.x - at.x, e.position.z - at.z) > T.under) continue;
      const o = combat.strikeOptions('explosive', 'satchel_tankmine');
      o.pierces = true;
      o.force = 40;
      o.bossDamage = T.heavy * k;
      combat.strike(e, at, UP, _c.set(0, 1, 0), undefined, i % 2 ? 'shinL' : 'shinR', T.heavy * k, o);
    }
    _near.length = 0;
  }
  combat.explode(at, blastOf(p, 'satchel_tankmine'));
  // Most of it goes up into the belly.
  ctx.fx.beam(at, _end.copy(at).addScaledVector(_a.copy(UP), 3.4), 'jet', 0.4, 0.16);
  ctx.fx.sparks(at, UP, 60, 0xffb050);
  ctx.fx.ring(at, UP, 0xffa050, 7);
  ctx.audio.play('tank_cannon', { position: at, volume: 0.8, pitch: 0.7 });
}

/** Artillery shells in a heap: everything near is gone, and the street with it. */
function iedOff(ctx: Ctx, combat: Combat, p: Projectile): void {
  const I = CHARGES.ied;
  const at = _from.copy(p.position).addScaledVector(axisOf(p, _a), 0.25);
  if (!p.cosmetic) {
    // Nobody near it is thrown and gets up again, as the edge of a blast lets a man (enemies/blast.ts): that is for the ring outside.
    CORE.team = p.team;
    combat.explode(at, CORE);
  }
  combat.explode(at, blastOf(p, 'satchel_ied'));
  // The wall of dust and the dome, by every screen's own copy.
  jumboBlast(ctx, at, I.dome);
  ctx.fx.ring(at, UP, 0xffb060, I.radius * 1.6, 'pressure');
  ctx.audio.play('explosion_distant', { position: at, volume: 1, pitch: 0.7 });
}
