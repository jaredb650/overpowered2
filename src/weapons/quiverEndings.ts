/**
 * What a Quiver warhead does where it goes off, and what a right click's salvo makes of it.
 *
 * The six newer warheads burst here (`burstWarhead`: thermobaric, napalm, arc, cryo, gravity, acid; the first four are in
 * quiverRounds.ts). Below them is the table the helix charges end by: every warhead has its own Air burst (`endSky`), Braid
 * (`endBraid`), Cordon (`endRing`) and Procession (`endStep`), so no two of the 44 look or work alike. A salvo is worth the
 * same whatever the pod: `power` is a missile's share (`QuiverRound.share`), 4 for a whole salvo. The SAM's one missile is the
 * jumbo of each: it carries all four shares and `size` goes up with them.
 *
 * Whatever lasts longer than a frame is a field (quiverFields.ts). A watcher's copy (co-op) runs the same code under
 * `Combat.watching`; blasts are drawn there from the shooter's own word (`boom`), everything else by the copy.
 */
import * as THREE from 'three';
import { CG, type Ctx, type DamageType, type ExplosionKind, type RayHit, type TracerKind } from '../core/contracts';
import type { EnemyInstance, ExplosionSpec, MissileTarget, ShotSpec, Team } from '../core/gameplay';
import { clamp, rand, randomInCone } from '../core/math';
import { bombletCarpet, type BombletSpec } from '../frame/bomblets';
import { megaBlast } from '../fx/recipes/megaBlast';
import type { Combat } from './Combat';
import type { Projectile } from './Projectiles';
import type { FieldStep, QuiverField } from './quiverFields';
import { QUIVER_MODS, WARHEAD, type QuiverRound, type WarheadCode } from './quiverMods';

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const ICE = 0x9be4ff;
const SPARK_BLUE = 0x7ff4ff;
const TAU = Math.PI * 2;

/** One warhead going off: what every burst and ending below is told. */
export interface Burst {
  warhead: WarheadCode;
  at: THREE.Vector3;
  /** Unit, the way it was going. */
  dir: THREE.Vector3;
  normal: THREE.Vector3 | undefined;
  /** 1 is a plain missile's worth. */
  power: number;
  /** 1 is a plain missile's reach. */
  size: number;
  charge: number;
  cosmetic: boolean;
  team: Team;
  /** Its place in the salvo, and how many places there are. */
  slot: number;
  count: number;
}

const _burst: Burst = {
  warhead: 0, at: new THREE.Vector3(), dir: new THREE.Vector3(), normal: undefined, power: 1, size: 1, charge: 0, cosmetic: false,
  team: 'player', slot: 0, count: 1,
};
const _normal = new THREE.Vector3();

// Scratch. Each function names its own; none is held across a call that could come back here.
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _ray = new THREE.Vector3();
const _from = new THREE.Vector3();
const _end = new THREE.Vector3();
const _side = new THREE.Vector3();
const _exit = new THREE.Vector3();
const _probe = new THREE.Vector3();
const _back = new THREE.Vector3();
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _far: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _near: EnemyInstance[] = [];
const _hulls: MissileTarget[] = [];
const _picks: MissileTarget[] = [];
const _chained = new Set<number>();
const _blast: ExplosionSpec = { radius: 1, damage: 1, kind: 'rocket', source: 'quiver', team: 'player' };
const _shot: ShotSpec = { damage: 1, source: 'quiver_flechette', team: 'player' };
const _carpet: BombletSpec = { count: 7, length: 7, width: 5.5, ripple: 0.45, blastRadius: 2.4, damage: 48, source: 'quiver_cluster' };

// ---------------------------------------------------------------------------------------------
// Small tools
// ---------------------------------------------------------------------------------------------

function cast(ctx: Ctx, from: THREE.Vector3, dir: THREE.Vector3, max: number, out: RayHit = _hit): RayHit | null {
  const p = ctx.physics;
  if (!p || max <= 0) return null;
  if (typeof p.raycastInto === 'function') return p.raycastInto(from, dir, max, CG.World, out) ? out : null;
  return p.raycast?.(from, dir, max, CG.World) ?? null;
}

/** Drops `at` onto the floor under it, if there is one within `max` m. */
function ground(ctx: Ctx, at: THREE.Vector3, max = 14): boolean {
  _probe.set(at.x, at.y + 0.4, at.z);
  const h = cast(ctx, _probe, DOWN, max + 0.4, _far);
  if (!h) return false;
  at.y = h.point.y + 0.04;
  return true;
}

/** Everyone alive within `radius` of `at` measured along the floor, and no more than `below` m under it, into `_near`. */
function under(ctx: Ctx, at: THREE.Vector3, radius: number, below: number): number {
  const n = ctx.enemies.query(at, Math.hypot(radius, below), _near) || 0;
  let k = 0;
  for (let i = 0; i < n; i++) {
    const e = _near[i]!;
    if (!e.alive || e.center.y > at.y + 2 || e.center.y < at.y - below) continue;
    if (Math.hypot(e.center.x - at.x, e.center.z - at.z) > radius) continue;
    _near[k++] = e;
  }
  _near.length = k;
  return k;
}

function hurt(
  combat: Combat, e: EnemyInstance, at: THREE.Vector3, dir: THREE.Vector3, amount: number, type: DamageType, source: string,
  force = 6, sever = 1, pierces = false,
): void {
  const o = combat.strikeOptions(type, source);
  o.force = force;
  o.severMult = sever;
  o.pierces = pierces;
  o.quiet = true;
  combat.strike(e, at, _back.copy(dir).negate(), dir, undefined, 'chest', amount, o);
}

/**
 * A blast. `bare` keeps its damage and leaves out the game's fireball and bang: for a warhead whose look is not fire (arc,
 * cryo). A bare one is not sent to the other screens either, whose copies draw the warhead themselves.
 */
function blast(
  ctx: Ctx, combat: Combat, b: Pick<Burst, 'cosmetic' | 'team'>, at: THREE.Vector3, kind: ExplosionKind, radius: number, damage: number,
  source: string, scale = 0.6, shake = 0.02, bare = false, cover = false, normal?: THREE.Vector3,
): void {
  if (b.cosmetic) return;
  _blast.radius = radius;
  _blast.damage = damage;
  _blast.kind = kind;
  _blast.source = source;
  _blast.team = b.team;
  _blast.scale = scale;
  _blast.shake = shake;
  _blast.normal = normal;
  _blast.ignoresCover = cover;
  _blast.worldObject = bare || undefined;
  combat.explode(at, _blast);
  if (bare) ctx.world.objects?.damageExplosivesInRadius(at, radius, damage, source);
  _blast.worldObject = undefined;
  _blast.ignoresCover = false;
  _blast.normal = undefined;
}

/** The jumbo's own look on top of the blast: the big missile's dome of air, fireball column and rolling dust, `reach` m of it. */
export function jumboBlast(ctx: Ctx, at: THREE.Vector3, reach: number): void {
  // `megaBlast` at 1 is 70 m of wave. Drawn on every screen by that screen's own copy of the missile, and hurts nothing.
  megaBlast(ctx, at, reach / 70, { source: 'quiver_sam', cosmetic: true, placed: true });
}

/**
 * The jumbo of a warhead that is not fire: the size of it in its own colour, with no fireball to hide what it does. Rings out to
 * `reach` m, dust off the floor under them, a long flash and a low report.
 */
export function jumboShock(ctx: Ctx, at: THREE.Vector3, reach: number, color: number): void {
  const fx = ctx.fx;
  fx?.ring?.(at, UP, 0xffffff, reach * 1.1, 'pressure');
  fx?.ring?.(at, UP, color, reach * 2);
  fx?.ring?.(at, UP, color, reach * 1.25);
  fx?.sparks?.(at, UP, 48, color);
  fx?.heatShimmer?.(at, reach * 0.8, 0.8);
  for (let i = 0; i < 14; i++) {
    const t = (i / 14) * TAU;
    _probe.set(at.x + Math.cos(t) * reach * 0.55, at.y + 0.3, at.z + Math.sin(t) * reach * 0.55);
    fx?.dust?.(_probe, UP, 1.8);
  }
  ctx.render?.lights?.flash?.(at, color, 60, reach * 2.6, 0.5);
  play(ctx, 'tank_cannon', at, 1, 0.55);
  play(ctx, 'explosion_distant', at, 0.9, 0.8);
  const eye = ctx.player?.eye;
  if (eye) ctx.camera?.addTrauma?.(0.45 * clamp(1 - eye.distanceTo(at) / (reach * 4)));
}

/** The jumbo's look by its warhead: fire has the missile's fireball and dome, the rest their own size in their own colour. */
export function jumboLook(ctx: Ctx, at: THREE.Vector3, warhead: WarheadCode, reach: number): void {
  if (warhead === WARHEAD.plain || warhead === WARHEAD.fuse || warhead === WARHEAD.thermo) jumboBlast(ctx, at, reach);
  else jumboShock(ctx, at, reach, BRAID_TINT[warhead] ?? 0xffba58);
}

function play(ctx: Ctx, id: string, position: THREE.Vector3, volume: number, pitch: number, delay = 0): void {
  ctx.audio?.play?.(id, { position, volume, pitch, pitchJitter: 0.05, delay });
}

/** The point just past whatever `at` struck, going on along `line`: the far face of a wall up to 3 m thick, else `at` itself. */
function through(ctx: Ctx, at: THREE.Vector3, line: THREE.Vector3, normal: THREE.Vector3 | undefined, out: THREE.Vector3): THREE.Vector3 {
  if (!normal) return out.copy(at).addScaledVector(line, 0.4);
  _probe.copy(at).addScaledVector(line, 3);
  _back.copy(line).negate();
  const h = cast(ctx, _probe, _back, 3, _far);
  if (!h || h.distance < 1e-3) return out.copy(at).addScaledVector(normal, 0.3);
  return out.copy(at).addScaledVector(line, 3 - h.distance + 0.3);
}

/** What stands under an air burst: hulls first, then men, nearest first. The `slot`-th missile takes the `slot`-th of them. */
export function pickUnder(ctx: Ctx, at: THREE.Vector3, radius: number, slot: number): MissileTarget | null {
  _picks.length = 0;
  const v = ctx.enemies.vehicles;
  if (v && typeof v.paintable === 'function') {
    const m = v.paintable(_hulls);
    for (let i = 0; i < m; i++) {
      const h = _hulls[i]!;
      if (h.alive && h.center.y < at.y + 1.5 && Math.hypot(h.center.x - at.x, h.center.z - at.z) <= radius + (h.paintRadius ?? 0)) _picks.push(h);
    }
    _hulls.length = 0;
  }
  if (_picks.length > 0) {
    const hull = _picks[slot % _picks.length]!;
    _picks.length = 0;
    return hull;
  }
  const n = under(ctx, at, radius, 22);
  // The `slot`-th nearest, by going over the list `slot` times: there are never more than a handful.
  let pick: EnemyInstance | null = null;
  let floor = -1;
  for (let k = slot % Math.max(1, n); k >= 0 && n > 0; k--) {
    let best = Infinity;
    pick = null;
    for (let i = 0; i < n; i++) {
      const d = _near[i]!.center.distanceToSquared(at);
      if (d > floor && d < best) { best = d; pick = _near[i]!; }
    }
    floor = best;
  }
  _near.length = 0;
  return pick;
}

// ---------------------------------------------------------------------------------------------
// The copper lance (Tandem's endings)
// ---------------------------------------------------------------------------------------------

export interface LanceSpec {
  reach: number;
  damage: number;
  boss: number;
  vehicle: number;
  bodies: number;
  /** Walls it goes through, and how thick one may be. */
  walls: number;
  thick: number;
  /** Beam width, metres. */
  width: number;
}
const _lance: LanceSpec = { reach: 20, damage: 340, boss: 520, vehicle: 748, bodies: 3, walls: 0, thick: 1.2, width: 0.2 };
const LANCE_BODIES = 14;
const _struck: { e: EnemyInstance | null; at: THREE.Vector3; n: THREE.Vector3; bone: number | undefined; region: Parameters<Combat['strike']>[5] }[] =
  Array.from({ length: LANCE_BODIES }, () => ({ e: null, at: new THREE.Vector3(), n: new THREE.Vector3(), bone: undefined, region: 'chest' as const }));

/**
 * A shaped-charge jet with no missile behind it: from `from` along `dir`, through plates, bodies and `walls` walls, to a hull or
 * to where it stops, where it throws its slag back up. Returns how far it went.
 */
export function copperLance(ctx: Ctx, combat: Combat, from: THREE.Vector3, dir: THREE.Vector3, L: LanceSpec, cosmetic: boolean): number {
  const T = QUIVER_MODS.tandem;
  _from.copy(from);
  _ray.copy(dir).normalize();
  let gone = 0;
  let damage = L.damage;
  let boss = L.boss;
  let bodies = 0;
  let stopped = false;
  for (let w = 0; w <= L.walls; w++) {
    const left = L.reach - gone;
    if (left <= 0.05) break;
    const wall = cast(ctx, _from, _ray, left);
    const run = wall ? wall.distance : left;
    if (!cosmetic && bodies < L.bodies) {
      const hits = ctx.enemies.raycastAll(_from, _ray, run + 0.3, Math.min(LANCE_BODIES, L.bodies - bodies));
      // Copied out first: the list is the enemy system's own scratch, and a strike can come back to it.
      const n = Math.min(LANCE_BODIES, hits?.length ?? 0);
      for (let i = 0; i < n; i++) {
        const h = hits[i]!;
        const s = _struck[i]!;
        s.e = h.enemy;
        s.at.copy(h.point);
        s.n.copy(h.normal);
        s.bone = h.bone;
        s.region = h.region;
      }
      for (let i = 0; i < n && bodies < L.bodies; i++) {
        const s = _struck[i]!;
        const e = s.e;
        s.e = null;
        if (!e || !e.alive) continue;
        const o = combat.strikeOptions('bullet', 'quiver_tandem');
        o.pierces = true;
        o.force = 60;
        o.severMult = 3.2;
        o.gib = false;
        o.bossDamage = boss;
        combat.strike(e, s.at, s.n, _ray, s.bone, s.region, damage, o);
        ctx.fx?.sparks?.(s.at, _ray, 16, '#ffaa38');
        damage *= T.falloff;
        boss *= T.falloff;
        bodies++;
      }
    }
    gone += run;
    _end.copy(_from).addScaledVector(_ray, run);
    if (!wall) break;
    if (!cosmetic && wall.collider) {
      const hull = !!ctx.enemies.vehicles?.direct(wall.collider, _end, L.vehicle, 'rocket', 'quiver_tandem');
      ctx.world.objects?.damageExplosive(wall.collider, L.vehicle * 0.6, 'quiver_tandem', _end);
      if (hull) { stopped = true; break; }
    }
    if (w === L.walls) { stopped = true; break; }
    // On through it, if its far face is near enough.
    _probe.copy(_end).addScaledVector(_ray, L.thick);
    _back.copy(_ray).negate();
    const back = cast(ctx, _probe, _back, L.thick, _far);
    if (!back || back.distance < 1e-3) { stopped = true; break; }
    const thick = L.thick - back.distance;
    _from.copy(_end).addScaledVector(_ray, thick + 0.02);
    gone += thick + 0.02;
    ctx.fx?.sparks?.(_from, _ray, 26, '#ffaa44');
    ctx.fx?.ring?.(_from, _ray, '#ffe0aa', 1.8);
    _end.copy(_from);
  }
  // The jet: white core in a copper sheath, longer-lived than a missile's own, with its slag thrown back off what stopped it.
  const fx = ctx.fx;
  _a.copy(from).addScaledVector(_ray, -0.4);
  fx?.beam?.(_a, _end, 'jet', L.width, 0.26);
  fx?.beam?.(_a, _end, 'jet', L.width * 0.38, 0.16);
  fx?.tracer?.(_a, _end, 'sabot');
  fx?.ring?.(_a, _ray, '#ffb060', 1.6 + L.width * 4);
  ctx.render?.lights?.flash?.(_a, 0xffd8a0, 18, 12, 0.12);
  ctx.render?.lights?.flash?.(_end, 0xffb060, 20, 12, 0.22);
  if (stopped) {
    _back.copy(_ray).negate();
    fx?.sparks?.(_end, _back, 30, '#ffb347');
    fx?.sparks?.(_end, UP, 16, '#fff2d0');
    fx?.dust?.(_end, _back, 1.6);
    fx?.ring?.(_end, _back, '#ff9038', 3 + L.width * 5);
    fx?.embers?.(_end, 8, 0.5);
    ctx.render?.decals?.add?.('scorch', _end, _back, 0.7 + L.width * 2, rand(0, TAU));
  }
  return gone;
}

function lanceSpec(power: number, size: number, reach: number, bodies: number, walls = 0): LanceSpec {
  const T = QUIVER_MODS.tandem;
  _lance.reach = reach;
  _lance.damage = T.damage * power;
  _lance.boss = T.boss * power;
  _lance.vehicle = T.damage * T.vehicle * power;
  _lance.bodies = bodies;
  _lance.walls = walls;
  _lance.thick = walls > 0 ? 2.4 : T.wall;
  _lance.width = 0.2 * size;
  return _lance;
}

// ---------------------------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------------------------

function field(combat: Combat, b: Burst, step: FieldStep, at: THREE.Vector3, dir: THREE.Vector3): QuiverField | null {
  const fields = (combat as { projectiles?: Combat['projectiles'] }).projectiles?.fields;
  if (!fields) return null;
  const f = fields.start(step, at, dir, b.cosmetic, b.team);
  f.power = b.power;
  f.size = b.size;
  f.charge = b.charge;
  return f;
}

/** Steel poured down a cone: `left` darts at `a` a second within `b` rad out to `c` m, `power` the damage of each. Half of them find a man. */
const nails: FieldStep = (ctx, combat, f, dt) => {
  f.tick += f.a * dt;
  let n = Math.min(f.left, Math.floor(f.tick), 24);
  if (n <= 0) return f.left <= 0;
  f.tick -= n;
  f.left -= n;
  const F = QUIVER_MODS.flechette;
  _shot.damage = f.power;
  _shot.source = f.to.x > 0 ? 'quiver_cryo' : 'quiver_flechette';
  _shot.team = f.team;
  _shot.maxDistance = f.c;
  _shot.type = 'pellet';
  _shot.pierce = F.pierce;
  _shot.severMult = 4.2;
  _shot.force = 14;
  _shot.impactScale = 0.9;
  _shot.tracer = (f.to.x > 0 ? 'needle' : 'mattockDart') as TracerKind;
  _shot.armorPiercing = true;
  const cos = Math.cos(f.b + 0.05);
  const men = ctx.enemies.query(f.at, f.c, _near) || 0;
  let k = 0;
  for (let i = 0; i < men; i++) {
    const e = _near[i]!;
    if (!e.alive) continue;
    _a.subVectors(e.center, f.at);
    const d = _a.length();
    if (d < 0.3 || d > f.c || _a.dot(f.dir) < cos * d) continue;
    _near[k++] = e;
  }
  _near.length = k;
  // Fired from a copy of the list's points: a strike may ask the enemy system who is near, but never writes into this one.
  while (n-- > 0) {
    const man = k > 0 && (n & 1) === 0 ? _near[Math.floor(Math.random() * k)]! : null;
    if (man && man.alive) {
      _b.subVectors(man.center, f.at);
      _b.y += rand(-0.55, 0.6);
      _b.x += rand(-0.22, 0.22);
      _b.z += rand(-0.22, 0.22);
      _b.normalize();
    } else randomInCone(f.dir, f.b, _b);
    const hit = combat.fireRay(f.at, _b, _shot);
    if (hit?.hitWorld && f.to.x <= 0) combat.needles?.stick?.(hit.worldPoint, _b);
  }
  _near.length = 0;
  return f.left <= 0;
};

function nailStorm(
  combat: Combat, b: Burst, at: THREE.Vector3, dir: THREE.Vector3, darts: number, seconds: number, cone: number, reach: number, damage: number, wait = 0,
): QuiverField | null {
  const f = field(combat, b, nails, at, dir);
  if (!f) return null;
  f.left = Math.max(1, Math.round(darts));
  f.a = f.left / Math.max(0.02, seconds);
  f.b = cone;
  f.c = reach;
  f.power = damage;
  f.wait = wait;
  return f;
}

/** A round's own steel poured from `at` (the jumbo's Flechette heads). False without a pool to pour it from. */
export function sendNails(
  combat: Combat, p: Projectile, at: THREE.Vector3, dir: THREE.Vector3, darts: number, seconds: number, cone: number, reach: number, damage: number,
): boolean {
  return nailStorm(combat, burstOf(p, dir, undefined), at, dir, darts, seconds, cone, reach, damage) !== null;
}

/** One copper lance, `wait` s from now, at `target` as it stands then or down `dir`. */
const lanceLater: FieldStep = (ctx, combat, f) => {
  if (f.target?.alive) {
    f.dir.copy(f.target.center);
    f.dir.y += f.target.aimLift ?? 0;
    f.dir.sub(f.at).normalize();
  }
  play(ctx, 'sabot_fire', f.at, 0.8, 0.95);
  play(ctx, '30mmshell_explode', f.at, 0.7, 0.8);
  const L = lanceSpec(f.power, f.size, f.c, Math.round(f.a));
  // Down through the top of him, the length of him: what a jet from the front does to one limb this does to the man.
  L.damage *= 1.8;
  copperLance(ctx, combat, f.at, f.dir, L, f.cosmetic);
  return true;
};

/** A blast `wait` s from now. `a` radius, `b` damage, `c` over 0: it reaches through cover. */
const thermoLater: FieldStep = (ctx, combat, f) => {
  thermoBlast(ctx, combat, f, f.at, f.a, f.b, f.size, f.c > 0);
  return true;
};

function thermoBlast(
  ctx: Ctx, combat: Combat, b: Pick<Burst, 'cosmetic' | 'team'>, at: THREE.Vector3, radius: number, damage: number, size: number, cover: boolean,
): void {
  blast(ctx, combat, b, at, 'thermoRocket', radius, damage, 'quiver_thermo', clamp(QUIVER_MODS.thermo.scale * size, 0.4, 1.6),
    QUIVER_MODS.thermo.shake * size, false, cover);
  ctx.fx?.ring?.(at, UP, '#ffb070', radius * 2, 'pressure');
  ctx.fx?.heatShimmer?.(at, radius, 0.7);
  if (size > 1.5) jumboBlast(ctx, at, radius * 1.7);
}

/** Fuel hung in the air and then lit: `left` s of pale mist sinking over `a` m, then a wall of air. */
const fuelMist: FieldStep = (ctx, combat, f, dt) => {
  f.tick -= dt;
  if (f.tick <= 0) {
    f.tick = 0.045;
    for (let i = 0; i < 3; i++) {
      const r = f.a * Math.sqrt(Math.random()) * clamp(f.age / f.life + 0.25);
      const t = rand(0, TAU);
      _a.set(f.at.x + Math.cos(t) * r, f.at.y - rand(0.4, 3.4) * clamp(f.age / f.life + 0.2), f.at.z + Math.sin(t) * r);
      ctx.fx?.smoke?.(_a, 0xe8d9b8, 1.5 * f.size, 0.75);
    }
  }
  if (f.age < f.life) return false;
  _c.copy(f.at);
  _c.y -= 2.2;
  thermoBlast(ctx, combat, f, _c, f.a, f.b, Math.max(1.2, f.size), true);
  ctx.fx?.embers?.(_c, 26, f.a * 0.5);
  return true;
};

/**
 * The jumbo thermobaric (SAM + Thermobaric heads): the absurd one, on purpose. The case opens and half a second of fuel rolls
 * out over `a` m, then all of it goes: a dome of air you can see from the far end of the map, every man in reach of it struck
 * through his cover, burning fuel raining back down, and a breath later the air falling back in and dragging the dead with it.
 */
const fuelAir: FieldStep = (ctx, combat, f, dt) => {
  const A = QUIVER_MODS.sam.fuelAir;
  if (f.left === 0) {
    f.tick -= dt;
    const t = clamp(f.age / A.mist);
    if (f.tick <= 0) {
      f.tick = 0.03;
      for (let i = 0; i < 5; i++) {
        const g = rand(0, TAU);
        const r = f.a * 0.62 * Math.sqrt(Math.random()) * (0.2 + 0.8 * t);
        _a.set(f.at.x + Math.cos(g) * r, f.at.y + rand(0, 2.6), f.at.z + Math.sin(g) * r);
        ctx.fx?.smoke?.(_a, 0xe8d9b8, 3.2, 0.7);
      }
      ctx.fx?.ring?.(f.at, UP, '#ffe0b0', f.a * 1.2 * t + 2);
    }
    if (t < 1) return false;
    f.left = 1;
    f.age = 0;
    _c.copy(f.at);
    _c.y += 0.8;
    blast(ctx, combat, f, _c, 'thermoRocket', f.a, f.b, 'quiver_thermo', 2.6, 0.5, false, true);
    megaBlast(ctx, _c, A.dome / 70, { source: 'quiver_thermo', cosmetic: true, placed: true });
    play(ctx, 'hellfire_rocket_blast', _c, 1, 0.55);
    play(ctx, 'tank_cannon', _c, 1, 0.5);
    ctx.fx?.ring?.(_c, UP, '#ffd0a0', f.a * 2.6, 'pressure');
    ctx.fx?.heatShimmer?.(_c, f.a, 2.4);
    const eye = ctx.player?.eye;
    if (eye) {
      const near = clamp(1 - eye.distanceTo(_c) / (f.a * 4));
      ctx.camera?.addTrauma?.(0.85 * near);
      ctx.render?.post?.flash?.(0xffc890, 0.7 * near, 0.3);
      ctx.render?.post?.radialBlur?.(0.5 * near, 0.45);
    }
    const rain = combat.projectiles?.fields?.start(fireRain, _side.copy(_c).setY(_c.y + 7), DOWN, f.cosmetic, f.team);
    if (rain) { rain.left = 22; rain.a = f.a * 0.6; rain.b = 0.03; rain.power = 1.2; rain.wait = 0.25; }
    return false;
  }
  if (f.age < A.back) return false;
  ctx.physics?.radialImpulse?.(f.at, f.a * 1.3, -A.pull);
  ctx.fx?.inhale?.(f.at, f.a, 40, '#ffb070');
  play(ctx, 'explosion_distant', f.at, 0.9, 0.6);
  return true;
};

function startFuelAir(combat: Combat, b: Burst, at: THREE.Vector3, share: number, wait = 0): void {
  const A = QUIVER_MODS.sam.fuelAir;
  const f = field(combat, b, fuelAir, at, UP);
  if (!f) return;
  f.a = A.radius * (1 + b.charge * 0.2);
  f.b = A.damage * share * (1 + b.charge * 0.4);
  f.wait = wait;
}

/**
 * Burning fuel falling out of the sky: `left` globs over a disc of `a` m, `b` s apart, from the middle outward. They are
 * spread evenly (a sunflower's seeds, turned at random), because at random spots one man in ten stood in the fire unburnt.
 */
const fireRain: FieldStep = (ctx, combat, f, dt) => {
  if (f.c === 0) {
    f.c = Math.max(1, f.left);
    f.charge = rand(0, TAU);
  }
  f.tick -= dt;
  while (f.tick <= 0 && f.left > 0) {
    f.tick += f.b;
    f.left--;
    const i = f.c - 1 - f.left;
    const r = f.a * Math.sqrt((i + 0.5) / f.c);
    const t = f.charge + i * 2.39996 + rand(-0.12, 0.12);
    _a.set(f.at.x + Math.cos(t) * r, f.at.y - 0.5, f.at.z + Math.sin(t) * r);
    if (!ground(ctx, _a)) continue;
    ctx.fx?.tracer?.(f.at, _a, 'dragon');
    pool(ctx, combat, f, _a, UP, 1.6);
    burnNear(ctx, combat, f, _a, 2.4, 30 * f.power);
  }
  return f.left <= 0;
};

/** A line of fire run out along `dir`: a pool every `a` m, `left` of them, `b` s apart, a tongue of flame at the head. */
const fireLine: FieldStep = (ctx, combat, f, dt) => {
  f.tick -= dt;
  while (f.tick <= 0 && f.left > 0) {
    f.tick += f.b;
    f.left--;
    const wall = cast(ctx, f.at, f.dir, f.a);
    if (wall) f.left = 0;
    f.at.addScaledVector(f.dir, wall ? Math.max(0, wall.distance - 0.3) : f.a);
    if ((f.left & 1) === 0) ctx.fx?.dragonBreath?.(f.at, f.dir);
    _a.copy(f.at);
    if (ground(ctx, _a)) pool(ctx, combat, f, _a, UP, 1.8);
    burnNear(ctx, combat, f, f.at, 2.6 * f.size, 70 * f.power);
  }
  return f.left <= 0;
};

function pool(ctx: Ctx, combat: Combat, b: Pick<Burst, 'cosmetic'>, at: THREE.Vector3, normal: THREE.Vector3, radius: number): void {
  const patch = combat.flames?.feed?.(at, normal, 'quiver_napalm', b.cosmetic);
  if (patch) patch.radius = Math.max(patch.radius, radius);
  ctx.fx?.napalmSplash?.(at, normal);
}

function burnNear(ctx: Ctx, combat: Combat, b: Pick<Burst, 'cosmetic'>, at: THREE.Vector3, radius: number, damage: number): void {
  if (b.cosmetic) return;
  const n = ctx.enemies.query(at, radius, _near) || 0;
  for (let i = 0; i < n; i++) {
    const e = _near[i]!;
    if (!e.alive || e.center.distanceTo(at) > radius + 1) continue;
    ctx.enemies.afflict(e, 'burn', QUIVER_MODS.napalm.burn, 'direct');
    if (damage > 0) hurt(combat, e, e.center, UP, damage, 'fire', 'quiver_napalm', 2);
  }
  _near.length = 0;
}

/** A cloud over their heads that keeps striking: `left` bolts, one every `b` s, at whoever is within `a` m of under it. */
const thunder: FieldStep = (ctx, combat, f, dt) => {
  f.tick -= dt;
  if (f.tick > 0) return f.left <= 0;
  f.tick += f.b;
  f.left--;
  _a.set(f.at.x + rand(-1, 1) * f.a * 0.3, f.at.y + rand(-0.2, 0.4), f.at.z + rand(-1, 1) * f.a * 0.3);
  ctx.fx?.smoke?.(_a, 0x39424f, 2 * f.size, 0.9);
  const n = under(ctx, f.at, f.a, 24);
  const man = n > 0 ? _near[Math.floor(Math.random() * n)]! : null;
  _near.length = 0;
  if (man) _b.copy(man.center);
  else {
    const t = rand(0, TAU);
    const r = f.a * Math.sqrt(Math.random());
    _b.set(f.at.x + Math.cos(t) * r, f.at.y - 0.5, f.at.z + Math.sin(t) * r);
    ground(ctx, _b, 24);
  }
  _c.subVectors(_b, _a);
  const d = _c.length();
  _c.divideScalar(Math.max(1e-3, d));
  // A roof takes the bolt for him.
  const roof = cast(ctx, _a, _c, Math.max(0, d - 0.7));
  if (roof) _b.copy(roof.point);
  ctx.fx?.arc?.(_a, _b, SPARK_BLUE, 0.2, 0.075 * f.size);
  ctx.fx?.arc?.(_a, _b, 0xffffff, 0.09, 0.03);
  ctx.fx?.sparks?.(_b, UP, 12, SPARK_BLUE);
  ctx.fx?.ring?.(_b, UP, SPARK_BLUE, 1.8);
  ctx.render?.lights?.flash?.(_b, SPARK_BLUE, 16, 9, 0.1);
  play(ctx, 'lance_arc', _b, 0.85, rand(0.7, 0.95));
  if (man && !roof && !f.cosmetic) {
    hurt(combat, man, _b, DOWN, f.power, 'shock', 'quiver_arc', 8);
    if (man.alive) ctx.enemies.afflict(man, 'daze', QUIVER_MODS.arc.daze);
  }
  return f.left <= 0;
};

/** A live fence between `at` and `to`: it spits for `life` s and shocks whoever stands on it, every `b` s. */
const fence: FieldStep = (ctx, combat, f, dt) => {
  f.tick -= dt;
  if (f.tick <= 0) {
    f.tick += f.b;
    ctx.fx?.arc?.(f.at, f.to, SPARK_BLUE, f.b * 1.3, 0.05);
    if (Math.random() < 0.5) ctx.fx?.sparks?.(f.at, UP, 5, SPARK_BLUE);
    if (Math.random() < 0.25) play(ctx, 'lance_arc', f.at, 0.5, rand(1, 1.3));
    if (!f.cosmetic) {
      _a.addVectors(f.at, f.to).multiplyScalar(0.5);
      _b.subVectors(f.to, f.at);
      const len2 = Math.max(1e-4, _b.lengthSq());
      const n = ctx.enemies.query(_a, Math.sqrt(len2) * 0.5 + 1.6, _near) || 0;
      for (let i = 0; i < n; i++) {
        const e = _near[i]!;
        if (!e.alive) continue;
        _c.subVectors(e.center, f.at);
        const s = clamp(_c.dot(_b) / len2);
        _d.copy(f.at).addScaledVector(_b, s);
        if (Math.hypot(e.center.x - _d.x, e.center.z - _d.z) > 1.25) continue;
        ctx.fx?.arc?.(_d, e.center, 0xffffff, 0.12, 0.04);
        hurt(combat, e, e.center, UP, f.power, 'shock', 'quiver_arc', 5);
        if (e.alive) ctx.enemies.afflict(e, 'daze', 0.9);
      }
      _near.length = 0;
    }
  }
  return f.age >= f.life;
};

/** The whole charge down one chain, `left` times over, `b` s apart. */
const chainAgain: FieldStep = (ctx, combat, f, dt) => {
  f.tick -= dt;
  if (f.tick > 0) return false;
  f.tick += f.b;
  f.left--;
  lightning(ctx, combat, f, f.at, f.power, Math.round(f.a), 9 * f.size, f.size);
  return f.left <= 0;
};

/** From `at` to the nearest man, from him to the next, `links` of them no more than `hop` m apart, in plain sight of each other. */
function lightning(
  ctx: Ctx, combat: Combat, b: Pick<Burst, 'cosmetic'>, at: THREE.Vector3, damage: number, links: number, hop: number, size: number,
): number {
  _chained.clear();
  _from.copy(at);
  let dealt = damage;
  let done = 0;
  for (; done < links; done++) {
    const n = ctx.enemies.query(_from, hop, _near) || 0;
    let next: EnemyInstance | null = null;
    let best = hop;
    for (let i = 0; i < n; i++) {
      const e = _near[i]!;
      if (!e.alive || _chained.has(e.uid)) continue;
      const d = e.center.distanceTo(_from);
      if (d >= best) continue;
      _ray.subVectors(e.center, _from);
      if (d > 1.2 && cast(ctx, _from, _ray.divideScalar(d), d - 0.6)) continue;
      best = d;
      next = e;
    }
    _near.length = 0;
    if (!next) break;
    _chained.add(next.uid);
    _end.copy(next.center);
    ctx.fx?.arc?.(_from, _end, SPARK_BLUE, 0.24, 0.06 * size);
    ctx.fx?.arc?.(_from, _end, 0xffffff, 0.1, 0.025 * size);
    ctx.fx?.sparks?.(_end, UP, 8, SPARK_BLUE);
    if (!b.cosmetic) {
      _ray.subVectors(_end, _from);
      if (_ray.lengthSq() < 1e-6) _ray.copy(UP);
      else _ray.normalize();
      _d.copy(_ray);
      hurt(combat, next, _end, _d, dealt, 'shock', 'quiver_arc', 10);
      if (next.alive) ctx.enemies.afflict(next, 'daze', QUIVER_MODS.arc.daze);
    }
    dealt *= QUIVER_MODS.arc.keep;
    _from.copy(_end);
  }
  play(ctx, 'lance_arc', at, 1, rand(0.75, 0.9));
  return done;
}

/** Freezes everyone within `radius`, and draws the cold where it is. */
function freeze(ctx: Ctx, b: Pick<Burst, 'cosmetic'>, at: THREE.Vector3, radius: number, seconds: number, tall = 3): void {
  if (!b.cosmetic) {
    const n = ctx.enemies.query(at, radius, _near) || 0;
    for (let i = 0; i < n; i++) {
      const e = _near[i]!;
      if (!e.alive || Math.abs(e.center.y - at.y) > tall + radius) continue;
      if (Math.hypot(e.center.x - at.x, e.center.z - at.z) > radius) continue;
      ctx.enemies.afflict(e, 'freeze', e.isBoss ? Math.min(0.8, seconds) : seconds);
      ctx.fx?.sparks?.(e.center, UP, 8, ICE);
      ctx.fx?.smoke?.(e.center, 0xd8f2ff, 0.9, 0.7);
    }
    _near.length = 0;
  }
  ctx.fx?.ring?.(at, UP, ICE, radius * 2);
  play(ctx, 'freeze_crackle', at, 0.9, 0.95);
}

/** Cold air rolling along the floor: a ring of pale smoke out to `radius`. */
function chill(ctx: Ctx, at: THREE.Vector3, radius: number, puffs: number): void {
  for (let i = 0; i < puffs; i++) {
    const t = (i / puffs) * TAU + rand(-0.2, 0.2);
    const r = radius * rand(0.35, 1);
    _a.set(at.x + Math.cos(t) * r, at.y + rand(0.05, 0.5), at.z + Math.sin(t) * r);
    ctx.fx?.smoke?.(_a, 0xcfeeff, 1.1, 1.3);
  }
}

/** The second half of the cold: whatever is still standing frozen within `a` m gets a blow of `b`, and comes apart. */
const shatter: FieldStep = (ctx, combat, f) => {
  ctx.fx?.ring?.(f.at, UP, '#ffffff', f.a * 2);
  ctx.fx?.frostShatter?.(f.at, UP, 1.6 * f.size);
  play(ctx, 'frozen_shatter', f.at, 1, 0.85);
  if (f.cosmetic) return true;
  const n = ctx.enemies.query(f.at, f.a, _near) || 0;
  // The list is this module's own and a kill never writes to it, but a strike may ask for its own `query`: take it apart first.
  const men = _near.splice(0, n);
  for (const e of men) {
    if (!e.alive || e.center.distanceTo(f.at) > f.a + 1) continue;
    _d.subVectors(e.center, f.at);
    if (_d.lengthSq() < 1e-6) _d.copy(UP);
    else _d.normalize();
    hurt(combat, e, e.center, _d, f.b, 'explosive', 'quiver_cryo', 30, 2);
  }
  return true;
};

/** Pulled every way at once: whoever is still in the middle, `a` m of it, comes apart along the lines (`c` of them) for `b`. */
const tear: FieldStep = (ctx, combat, f) => {
  for (let i = 0; i < f.c; i++) {
    const t = (i / f.c) * TAU + 0.35;
    _a.set(Math.cos(t), 0.1, Math.sin(t));
    ctx.fx?.sparks?.(f.at, _a, 10, '#ffb050');
    ctx.fx?.arc?.(f.at, _b.copy(f.at).addScaledVector(_a, f.a * 1.1), '#ff9a3c', 0.16, 0.05);
  }
  ctx.fx?.ring?.(f.at, UP, '#ff7a1e', f.a * 2);
  play(ctx, 'body_thud', f.at, 1, 0.55);
  if (f.cosmetic) return true;
  const n = ctx.enemies.query(f.at, f.a, _near) || 0;
  const men = _near.splice(0, n);
  for (const e of men) {
    if (!e.alive || Math.hypot(e.center.x - f.at.x, e.center.z - f.at.z) > f.a) continue;
    const t = rand(0, TAU);
    _d.set(Math.cos(t), 0.2, Math.sin(t)).normalize();
    hurt(combat, e, e.center, _d, f.b, 'crush', 'quiver_gravity', 60, 8, true);
  }
  return true;
};

/** Acid coming down like rain: `left` splashes over a disc of `a` m, `b` s apart. */
const acidRain: FieldStep = (ctx, combat, f, dt) => {
  f.tick -= dt;
  while (f.tick <= 0 && f.left > 0) {
    f.tick += f.b;
    f.left--;
    const r = f.a * Math.sqrt(Math.random());
    const t = rand(0, TAU);
    _a.set(f.at.x + Math.cos(t) * r, f.at.y - 0.4, f.at.z + Math.sin(t) * r);
    if (!ground(ctx, _a)) continue;
    // The streak of it falling: a few green drops down the line.
    for (let i = 0; i < 4; i++) ctx.fx?.smoke?.(_b.lerpVectors(f.at, _a, (i + 0.6) / 4), 0x86ff3c, 0.32, 0.35);
    acidSplash(ctx, combat, f, _a, 2.3 * f.size, 55 * f.power);
  }
  return f.left <= 0;
};

function acidSplash(ctx: Ctx, combat: Combat, b: Pick<Burst, 'cosmetic' | 'team'>, at: THREE.Vector3, radius: number, damage: number): void {
  // An acid blast leaves its own pool, here and (from the `boom`) on the other screens.
  _c.copy(at);
  _c.y += 0.15;
  blast(ctx, combat, b, _c, 'acid', radius, damage * 0.5, 'quiver_acid', 0.7, 0.012);
  ctx.fx?.sparks?.(at, UP, 10, '#a8ff50');
  if (b.cosmetic) return;
  const n = ctx.enemies.query(at, radius, _near) || 0;
  const men = _near.splice(0, n);
  for (const e of men) if (e.alive && e.center.distanceTo(at) <= radius + 1) hurt(combat, e, e.center, UP, damage * 0.7, 'fire', 'quiver_acid', 1, 1.6, true);
}

/**
 * The braided Delayed fuse: the salvo turns in what it struck like a bit, grinding whoever is in the way for `life` s and
 * creeping on along `dir`, and then goes off on the far side.
 */
const drill: FieldStep = (ctx, combat, f, dt) => {
  f.tick -= dt;
  const t = clamp(f.age / f.life);
  // `to` is where it comes out.
  _a.lerpVectors(f.at, f.to, t);
  if (f.tick <= 0) {
    f.tick = 0.05;
    f.a += 1.15;
    _back.copy(f.dir).negate();
    axes(f.dir, _side, _d);
    for (let i = 0; i < 3; i++) {
      const g = f.a + (i / 3) * TAU;
      _b.copy(_side).multiplyScalar(Math.cos(g)).addScaledVector(_d, Math.sin(g)).addScaledVector(_back, 0.7).normalize();
      ctx.fx?.sparks?.(_a, _b, 9, i === 0 ? '#fff2d0' : '#ffa038');
    }
    ctx.fx?.ring?.(_a, f.dir, '#ff8a30', 1.1 + 0.7 * Math.sin(f.a));
    ctx.fx?.dust?.(_a, _back, 0.8);
    ctx.render?.lights?.flash?.(_a, 0xff9a40, 11, 8, 0.07);
    ctx.camera?.addTrauma?.(0.03);
    if (!f.cosmetic) {
      _c.copy(_a);
      const n = ctx.enemies.query(_c, 2.2, _near) || 0;
      const men = _near.splice(0, n);
      for (const e of men) if (e.alive && e.center.distanceTo(_c) < 2.6) hurt(combat, e, e.center, f.dir, 32 * f.power, 'crush', 'quiver_fuse', 22, 3, true);
    }
  }
  if (f.age < f.life) return false;
  blast(ctx, combat, f, f.to, 'howitzer', 8.5 * f.size, f.b, 'quiver_fuse', 1.5 * f.size, 0.09, false, true);
  ctx.fx?.ring?.(f.to, f.dir, '#ff7722', 17 * f.size);
  if (f.size > 1.4) jumboBlast(ctx, f.to, 17 * f.size);
  return true;
};

/** One warhead, `wait` s from now, as `a` says: 0 a plain burst, 1 a Cordon's, 2 a Procession's. The SAM's single missile is all of its salvo. */
const placeLater: FieldStep = (ctx, combat, f) => {
  const b = _later;
  b.warhead = f.left as WarheadCode;
  b.at.copy(f.at);
  b.dir.copy(f.dir);
  b.normal = undefined;
  b.power = f.power;
  b.size = f.size;
  b.charge = f.charge;
  b.cosmetic = f.cosmetic;
  b.team = f.team;
  b.slot = Math.round(f.b);
  b.count = Math.round(f.c);
  _next.copy(f.to);
  if (f.a === 1) endRing(ctx, combat, b, f.life, _next);
  else endStep(ctx, combat, b);
  return true;
};
const _later: Burst = { ..._burst, at: new THREE.Vector3(), dir: new THREE.Vector3() };
const _next = new THREE.Vector3();

function axes(dir: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3): void {
  if (Math.abs(dir.y) > 0.94) right.set(1, 0, 0).cross(dir);
  else right.crossVectors(dir, UP);
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
  else right.normalize();
  up.crossVectors(right, dir).normalize();
}

// ---------------------------------------------------------------------------------------------
// One warhead going off by itself
// ---------------------------------------------------------------------------------------------

/** The size of a round's own burst: how hard, and how far, against a plain missile's. */
export function roundPower(r: QuiverRound): number {
  return (r.micro ? (r.child ? 0.22 : 0.42) : r.sam ? (r.child ? 0.85 : 4) : r.child ? 0.55 : 1) * (1 + r.charge * 0.6);
}
export function roundSize(r: QuiverRound): number {
  return (r.micro ? (r.child ? 0.42 : 0.6) : r.sam ? (r.child ? 0.95 : 2.3) : r.child ? 0.72 : 1) * (1 + r.charge * 0.3);
}

/** What a missile carries, as one burst at its own size. The shared record: read it at once. */
export function burstOf(p: Projectile, dir: THREE.Vector3, normal: THREE.Vector3 | undefined): Burst {
  const r = p.quiver.round;
  const b = _burst;
  b.warhead = r.warhead;
  b.at.copy(p.position);
  b.dir.copy(dir).normalize();
  b.normal = normal ? _normal.copy(normal) : undefined;
  b.power = roundPower(r);
  b.size = roundSize(r);
  b.charge = r.charge;
  b.cosmetic = p.cosmetic;
  b.team = p.team;
  b.slot = 0;
  b.count = 1;
  return b;
}

/** Thermobaric, napalm, arc, cryo, gravity or acid, where it is. The jumbo's `size` is over 2. */
export function burstWarhead(ctx: Ctx, combat: Combat, b: Burst): void {
  const fx = ctx.fx;
  const jumbo = b.size > 1.8;
  const at = _c.copy(b.at);
  if (b.normal) at.addScaledVector(b.normal, 0.25);
  switch (b.warhead) {
    case WARHEAD.thermo: {
      const T = QUIVER_MODS.thermo;
      const at2 = _d.copy(at);
      if (jumbo) {
        play(ctx, 'steam_burst', at2, 1, 0.6);
        startFuelAir(combat, b, at2, 1);
        break;
      }
      if (b.size < T.waveFrom + 0.15) {
        blast(ctx, combat, b, at2, 'shell', T.radius * b.size, T.damage * b.power, 'quiver_thermo', 0.4, 0.008);
        fx?.ring?.(at2, UP, '#ffb070', T.radius * b.size * 2, 'pressure');
        break;
      }
      for (let i = 0; i < 4; i++) {
        _a.set(at2.x + rand(-1, 1) * b.size, at2.y + rand(0, 0.8), at2.z + rand(-1, 1) * b.size);
        fx?.smoke?.(_a, 0xe8d9b8, 0.9 * b.size, 0.4);
      }
      thermoBlast(ctx, combat, b, at2, T.radius * Math.min(b.size, 2.6), T.damage * b.power, b.size, false);
      break;
    }
    case WARHEAD.napalm: {
      const N = QUIVER_MODS.napalm;
      const at2 = _d.copy(at);
      blast(ctx, combat, b, at2, b.size < 0.7 ? 'hellfireBullet' : 'rocket', N.radius * b.size, N.damage * b.power, 'quiver_napalm', 0.55 * b.size, 0.015 * b.size, false, false, b.normal);
      if (jumbo) {
        // A field of it, not a puddle.
        const f = field(combat, b, fireRain, _side.copy(at2).setY(at2.y + 3.4), DOWN);
        if (f) { f.left = 20; f.a = 9; f.b = 0.022; f.power = 1.6; }
        fx?.dragonBreath?.(at2, UP);
        for (let i = 0; i < 6; i++) fx?.dragonBreath?.(at2, _a.set(Math.cos((i / 6) * TAU), 0.55, Math.sin((i / 6) * TAU)).normalize());
        play(ctx, 'flame_ignite', at2, 1, 0.6);
        jumboLook(ctx, at2, b.warhead, 16);
      }
      const pools = b.size < 0.7 ? 1 : Math.round(N.pools * Math.min(b.size, 1.6));
      for (let i = 0; i < pools; i++) {
        const t = (i / pools) * TAU + rand(-0.4, 0.4);
        const r = i === 0 ? 0 : N.spread * b.size * rand(0.6, 1);
        _a.set(at2.x + Math.cos(t) * r, at2.y + 0.2, at2.z + Math.sin(t) * r);
        if (ground(ctx, _a, 5)) pool(ctx, combat, b, _a, UP, 1.1 * Math.min(1.6, b.size));
      }
      if (b.normal && Math.abs(b.normal.y) < 0.5) pool(ctx, combat, b, _a.copy(b.at).addScaledVector(b.normal, 0.05), b.normal, 1);
      burnNear(ctx, combat, b, at2, N.coat * Math.min(2, b.size), 0);
      play(ctx, 'flame_splash', at2, b.size < 0.7 ? 0.4 : 0.85, b.size < 0.7 ? 1.4 : 0.95);
      break;
    }
    case WARHEAD.arc: {
      const A = QUIVER_MODS.arc;
      const at2 = _d.copy(at);
      blast(ctx, combat, b, at2, 'shell', A.radius * b.size, A.damage * b.power, 'quiver_arc', 0.4, 0.015 * b.size, true);
      fx?.ring?.(at2, UP, SPARK_BLUE, A.radius * b.size * 2.4);
      fx?.ring?.(at2, b.dir, 0xffffff, A.radius * b.size * 1.4);
      fx?.sparks?.(at2, UP, Math.round(26 * Math.min(2, b.size)), SPARK_BLUE);
      ctx.render?.lights?.flash?.(at2, SPARK_BLUE, 24 * b.size, 12 * b.size, 0.16);
      play(ctx, '30mmshell_explode', at2, 0.5, 1.5);
      if (jumbo) {
        storm(ctx, combat, b, _side.copy(at2).setY(at2.y + 7), 13, 44, 0.06, 120);
        // And straight out of the case, along the floor, every way at once.
        for (let i = 0; i < 16; i++) {
          const t = (i / 16) * TAU + rand(-0.15, 0.15);
          const r = 13 * rand(0.65, 1);
          _a.set(at2.x + Math.cos(t) * r, at2.y + rand(-0.4, 2.2), at2.z + Math.sin(t) * r);
          fx?.arc?.(at2, _a, i % 3 ? SPARK_BLUE : 0xffffff, rand(0.3, 0.6), 0.12);
        }
        jumboLook(ctx, at2, b.warhead, 14);
      }
      _a.copy(at2);
      lightning(ctx, combat, b, _a, A.bolt * b.power, b.size < 0.7 ? 2 : Math.round(A.chain * Math.max(1, b.size)), A.hop * Math.min(1.5, Math.max(0.7, b.size)), Math.max(0.6, b.size));
      break;
    }
    case WARHEAD.cryo: {
      const C = QUIVER_MODS.cryo;
      const at2 = _d.copy(at);
      const radius = C.radius * Math.min(b.size, 2.4);
      blast(ctx, combat, b, at2, 'shell', radius * 0.75, C.damage * b.power, 'quiver_cryo', 0.4, 0.012 * b.size, true);
      fx?.frostShatter?.(at2, b.normal ?? UP, clamp(0.55 * b.size, 0.25, 1.5));
      chill(ctx, at2, radius, b.size < 0.7 ? 3 : Math.round(8 * b.size));
      freeze(ctx, b, at2, radius, C.seconds * (b.size < 0.7 ? 0.6 : jumbo ? 1.6 : 1));
      if (!jumbo) break;
      play(ctx, 'frost_nova_blast', at2, 1, 0.75);
      jumboLook(ctx, at2, b.warhead, 16);
      // A glacier's worth: ice up out of the floor all round, and the cold standing over it.
      for (let i = 0; i < 9; i++) {
        const t = (i / 9) * TAU;
        const r = radius * (i % 2 ? 0.8 : 0.42);
        _side.set(at2.x + Math.cos(t) * r, at2.y, at2.z + Math.sin(t) * r);
        ground(ctx, _side, 5);
        fx?.frostShatter?.(_side, UP, 1.3);
        fx?.smoke?.(_side.setY(_side.y + 1.6), 0xdff5ff, 3, 2);
      }
      const f = field(combat, b, shatter, at2, UP);
      if (f) { f.wait = 1.1; f.a = radius; f.b = 160; f.size = 1.6; }
      break;
    }
    case WARHEAD.gravity: {
      const G = QUIVER_MODS.gravity;
      const at2 = _d.copy(at);
      vortex(ctx, combat, b, at2, G.radius * Math.min(b.size, 2.2), G.pull * (jumbo ? 2 : b.size < 0.7 ? 0.7 : 1), G.pop * b.power, G.popRadius * Math.min(b.size, 2.4));
      if (jumbo) jumboLook(ctx, at2, b.warhead, 14);
      break;
    }
    case WARHEAD.acid: {
      const A = QUIVER_MODS.acid;
      const at2 = _d.copy(at);
      acidSplash(ctx, combat, b, _side.copy(at2), A.radius * b.size, A.damage * b.power);
      fx?.ring?.(at2, UP, '#8dff3a', A.radius * b.size * 2);
      play(ctx, 'gore_splat', at2, 0.8, 0.8);
      if (jumbo) {
        const f = field(combat, b, acidRain, _side.copy(b.at).setY(b.at.y + 3), DOWN);
        if (f) { f.left = 14; f.a = 9; f.b = 0.03; f.power = 1.5; f.size = 1.3; }
        jumboLook(ctx, b.at, b.warhead, 14);
      }
      break;
    }
    default:
      break;
  }
}

function vortex(
  ctx: Ctx, combat: Combat, b: Burst, at: THREE.Vector3, radius: number, seconds: number, pop: number, popRadius: number, lift = 0.7, speed = 1, fling = 1,
): void {
  const G = QUIVER_MODS.gravity;
  (combat as { projectiles?: Combat['projectiles'] }).projectiles?.implosions?.spawnEx(at, UP, {
    pullTime: seconds, pullRadius: radius, enemySpeed: G.speed * speed, bodyWake: -70, bodyPull: -46,
    popRadius, popDamage: pop, popImpulse: 60 * fling, lift: b.size > 1.4 ? Math.max(lift, 2.6) : lift, cosmetic: b.cosmetic,
    source: 'quiver_gravity', warm: true, orb: b.size > 1.4 ? 2.4 : 1.15, fxScale: clamp(0.5 * (popRadius / 4), 0.35, 1.7), noSelfBlast: false,
  });
}

function storm(ctx: Ctx, combat: Combat, b: Burst, cloud: THREE.Vector3, radius: number, bolts: number, every: number, damage: number): void {
  const f = field(combat, b, thunder, cloud, DOWN);
  if (!f) return;
  f.left = bolts;
  f.a = radius;
  f.b = every;
  f.power = damage;
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * TAU;
    _a.set(cloud.x + Math.cos(t) * radius * 0.4, cloud.y + rand(-0.2, 0.5), cloud.z + Math.sin(t) * radius * 0.4);
    ctx.fx?.smoke?.(_a, 0x2f3743, 3 * b.size, 0.7 + bolts * every);
  }
}

/** A plain charge, for the endings whose warhead slot is empty. */
function plainBurst(ctx: Ctx, combat: Combat, b: Burst, source: string, damage: number, radius: number): void {
  const at = _d.copy(b.at);
  if (b.normal) at.addScaledVector(b.normal, 0.2);
  blast(ctx, combat, b, at, 'rocket', radius * b.size, damage * b.power, source, 0.65 * b.size, 0.022 * b.size, false, false, b.normal);
  if (b.size > 1.4) jumboBlast(ctx, at, radius * b.size * 2);
}

function carpet(ctx: Ctx, b: Burst, at: THREE.Vector3, dir: THREE.Vector3, count: number, length: number, width: number, circular: boolean, ripple = 0.45): void {
  const C = QUIVER_MODS.cluster;
  _carpet.count = Math.max(2, Math.round(count));
  _carpet.length = length;
  _carpet.width = width;
  _carpet.ripple = ripple;
  _carpet.blastRadius = C.radius * Math.min(1.5, Math.max(0.8, b.size));
  _carpet.damage = C.damage * (b.size > 1.4 ? 1.4 : 1);
  _carpet.circular = circular;
  _carpet.cosmetic = b.cosmetic;
  bombletCarpet(ctx, at, dir, _carpet);
}

// ---------------------------------------------------------------------------------------------
// Air burst: over their heads
// ---------------------------------------------------------------------------------------------

/**
 * One missile of an Air burst salvo at its height. `first`: the first of the salvo to get there, which is the one that makes
 * what a salvo makes one of (a mist, a storm, a snow, a pull), at the whole salvo's worth `total`. `low`: a Ground runner's,
 * waist high, so it goes out where the others go down. Plain and Delayed fuse are quiverRounds.ts's own.
 */
export function endSky(ctx: Ctx, combat: Combat, b: Burst, first: boolean, total: number, low: boolean): void {
  const fx = ctx.fx;
  const at = b.at;
  switch (b.warhead) {
    case WARHEAD.cluster: {
      // An umbrella of bomblets over the whole place, where a missile's own carpet is a strip.
      fx?.ring?.(at, UP, '#ffb038', 6.5 * b.size);
      fx?.sparks?.(at, DOWN, 26, '#ffd478');
      fx?.smoke?.(at, 0xd4d8de, 2.4 * b.size, 1.4);
      play(ctx, '30mmshell_explode', at, 0.9, 0.85);
      // `circular` is aimed from 18 m up, so from 7 it needs asking for half as much again.
      carpet(ctx, b, at, b.dir, 11 * b.power, 0, 19 * b.size, true, 0.6);
      break;
    }
    case WARHEAD.tandem: {
      // The top-attack missile's trick: it never touches them. Each looks down, takes the hull or the man under it, and
      // fires its jet straight through the roof of him, one after another.
      const f = field(combat, b, lanceLater, at, DOWN);
      if (!f) break;
      f.target = pickUnder(ctx, at, low ? 12 : 8 * b.size, b.slot);
      if (!f.target) {
        const t = (b.slot / b.count) * TAU + 0.6;
        f.dir.set(Math.cos(t) * 0.24, low ? -0.35 : -1, Math.sin(t) * 0.24).normalize();
      }
      f.wait = 0.05 + b.slot * 0.075;
      f.a = 4;
      f.c = 26;
      f.size = 1.5 * b.size;
      // The jet is formed a hand under the case: a hard flat flash first, so the eye goes up before it goes down.
      fx?.ring?.(at, UP, '#ffd8a0', 3.4 * b.size);
      fx?.sparks?.(at, UP, 14, '#ffe0b0');
      fx?.smoke?.(at, 0x4a4038, 1.2 * b.size, 0.9);
      ctx.render?.lights?.flash?.(at, 0xffd8a0, 20, 14, 0.1);
      break;
    }
    case WARHEAD.flechette: {
      fx?.ring?.(at, UP, '#e8f0ff', 4.6 * b.size);
      fx?.sparks?.(at, DOWN, 30, '#ffd088');
      fx?.smoke?.(at, 0xccd2da, 1.6 * b.size, 0.8);
      play(ctx, 'shotgun_fire', at, 1, 0.7);
      _a.copy(DOWN);
      nailStorm(combat, b, at, _a, 46 * b.power, 0.38, low ? 1.25 : 0.5 * Math.min(1.35, b.size), 20 * Math.min(1.3, b.size), QUIVER_MODS.flechette.damage, b.slot * 0.03);
      break;
    }
    case WARHEAD.thermo: {
      fx?.smoke?.(at, 0xe8d9b8, 2.4 * b.size, 0.7);
      play(ctx, 'steam_burst', at, 0.5, 1.2);
      if (!first) break;
      if (b.size > 1.4) {
        _d.copy(at);
        ground(ctx, _d, 24);
        startFuelAir(combat, b, _d, 1);
        break;
      }
      const f = field(combat, b, fuelMist, at, DOWN);
      if (!f) break;
      f.life = 0.42;
      f.a = 10 * b.size;
      f.b = 118 * total;
      f.size = b.size;
      break;
    }
    case WARHEAD.napalm: {
      fx?.dragonBreath?.(at, DOWN);
      play(ctx, 'flame_ignite', at, 0.9, 0.8);
      if (first) slap(ctx, combat, b, at, 6 * b.size, 34 * total, 'quiver_napalm');
      const f = field(combat, b, fireRain, at, DOWN);
      if (!f) break;
      f.left = Math.max(2, Math.round(6 * b.power));
      f.a = (low ? 5 : 6.5) * b.size;
      f.b = 0.055;
      f.power = 1;
      break;
    }
    case WARHEAD.arc: {
      fx?.ring?.(at, UP, SPARK_BLUE, 5 * b.size);
      ctx.render?.lights?.flash?.(at, SPARK_BLUE, 22, 18, 0.14);
      if (!first) break;
      slap(ctx, combat, b, at, 6 * b.size, 34 * total, 'quiver_arc');
      storm(ctx, combat, b, at, 8.5 * b.size, Math.round(5 * total), 0.09, 92);
      break;
    }
    case WARHEAD.cryo: {
      fx?.smoke?.(at, 0xdff5ff, 2.6 * b.size, 1.4);
      fx?.ring?.(at, UP, ICE, 5 * b.size);
      if (!first) break;
      // Cold first, then hail: what it froze comes apart under it.
      _d.copy(at);
      ground(ctx, _d, 24);
      const radius = 7.5 * b.size;
      chill(ctx, _d, radius, 16);
      play(ctx, 'frost_nova_blast', _d, 0.9, 0.9);
      slap(ctx, combat, b, at, radius * 0.8, 22 * total, 'quiver_cryo');
      freeze(ctx, b, _side.copy(_d), radius, 4, 8);
      const hail = nailStorm(combat, b, at, _a.copy(DOWN), 16 * total, 0.7, low ? 1.2 : 0.75, 20, 24, 0.55);
      if (hail) hail.to.x = 1;
      break;
    }
    case WARHEAD.gravity: {
      fx?.sparks?.(at, UP, 16, '#ffc860');
      if (!first) break;
      // Hung over them: it has everyone off the floor and into it before it lets go.
      _d.copy(at);
      const floor = ground(ctx, _d, 24) ? _d.y : at.y - 6;
      _d.set(at.x, floor + (low ? 1.2 : 3.4), at.z);
      hoist(ctx, b, _d, 7.5 * b.size, 7.5);
      vortex(ctx, combat, b, _d, 9.5 * b.size, 1.15, 125 * total, 6 * b.size, 0, 0.8, 1.6);
      break;
    }
    case WARHEAD.acid: {
      fx?.smoke?.(at, 0x86ff3c, 2.2 * b.size, 1.1);
      fx?.ring?.(at, UP, '#8dff3a', 5 * b.size);
      play(ctx, 'gore_splat', at, 0.8, 0.6);
      const f = field(combat, b, acidRain, at, DOWN);
      if (!f) break;
      f.left = Math.max(2, Math.round(4 * b.power));
      f.a = 6 * b.size;
      f.b = 0.09;
      f.power = 1;
      break;
    }
    default:
      break;
  }
}

/** The one plain blow in an overhead ending that is otherwise all weather: on the floor under `at`, for the hulls down there. */
function slap(ctx: Ctx, combat: Combat, b: Burst, at: THREE.Vector3, radius: number, damage: number, source: string): void {
  _exit.copy(at);
  if (!ground(ctx, _exit, 24)) return;
  _exit.y += 0.9;
  blast(ctx, combat, b, _exit, 'shell', radius, damage, source, 0.5, 0.02, true, true);
}

/** Lifts every ordinary man within `radius` off his feet, up and toward `to`. */
function hoist(ctx: Ctx, b: Pick<Burst, 'cosmetic'>, to: THREE.Vector3, radius: number, speed: number): void {
  if (b.cosmetic) return;
  const n = ctx.enemies.query(to, radius, _near) || 0;
  const men = _near.splice(0, n);
  for (const e of men) {
    if (!e.alive || e.isBoss || !e.char) continue;
    _a.subVectors(to, e.center).setY(0).multiplyScalar(0.9);
    _a.y = speed;
    ctx.gore?.knockdown?.(e.char, { velocity: _a, maxThrow: speed + 2, lie: 1.6, hurt: 0.8 });
  }
}

// ---------------------------------------------------------------------------------------------
// Braid charge: the whole salvo as one
// ---------------------------------------------------------------------------------------------

/** The colour each braided warhead opens in. */
const BRAID_TINT: Readonly<Partial<Record<WarheadCode, number>>> = {
  1: 0xffb038, 2: 0xffc070, 3: 0xff8a30, 4: 0xe8f0ff, 5: 0xffe0b0, 6: 0xff5a18, 7: 0x7ff4ff, 8: 0x9be4ff, 9: 0xff7a1e, 10: 0x8dff3a,
};

/**
 * The braid's one ending, at the salvo's whole worth `b.power` (4 for a full one). `b.normal`: the face it struck. Plain is
 * quiverRounds.ts's own two blasts.
 */
export function endBraid(ctx: Ctx, combat: Combat, b: Burst): void {
  const B = QUIVER_MODS.braid;
  const fx = ctx.fx;
  const line = _side.copy(b.dir);
  const at = _d.copy(b.at);
  if (b.normal) at.addScaledVector(b.normal, 0.2);
  const out = through(ctx, b.at, line, b.normal, _exit);
  const tint = BRAID_TINT[b.warhead] ?? 0xff7722;
  fx?.ring?.(at, line, tint, B.radius * 1.6 * b.size);
  ctx.render?.lights?.flash?.(at, tint, 30, 30, 0.2);
  if (!b.cosmetic) ctx.world.objects?.damageExplosivesInRadius(at, B.radius * 0.8 * b.size, B.wreck * (b.size > 1.4 ? 1.5 : 1), 'quiver');
  if (b.size > 1.4 && b.warhead !== WARHEAD.fuse) jumboLook(ctx, at, b.warhead, 16 * b.size);
  switch (b.warhead) {
    case WARHEAD.cluster: {
      // The door, and then a bag of bomblets thrown through it.
      blast(ctx, combat, b, at, 'howitzer', 5 * b.size, 62 * b.power, 'quiver_braid', 1, 0.05, false, true, b.normal);
      carpet(ctx, b, out, line, 7 * b.power, 17 * b.size, 9 * b.size, false, 0.7);
      break;
    }
    case WARHEAD.tandem: {
      // All the copper in one jet: thirty-odd metres, through walls, ranks and hulls.
      blast(ctx, combat, b, at, 'shell', 3 * b.size, 40 * b.power, 'quiver_tandem', 0.8, 0.05);
      const from = _exit.copy(b.at).addScaledVector(line, -0.4);
      if (b.normal) from.copy(b.at).addScaledVector(b.normal, 0.3);
      const L = lanceSpec(b.power * 0.85, 3.2 * b.size, 36, 12, 4);
      L.boss = Math.min(1700, L.boss);
      _b.copy(line);
      const went = copperLance(ctx, combat, from, _b, L, b.cosmetic);
      for (let d = 2; d < went; d += 4.5) fx?.ring?.(_a.copy(b.at).addScaledVector(b.dir, d), b.dir, '#ffc070', 2.6 + d * 0.06);
      play(ctx, 'sabot_fire', b.at, 1, 0.6);
      play(ctx, 'tank_cannon', b.at, 0.9, 0.95);
      break;
    }
    case WARHEAD.fuse: {
      const f = field(combat, b, drill, at, line);
      if (!f) break;
      f.life = 0.95 + b.charge * 0.5;
      f.to.copy(out);
      f.b = 165 * b.power;
      f.power = Math.min(4, b.power);
      play(ctx, 'quiver_fire', at, 0.9, 0.7);
      play(ctx, 'mgl_stick', at, 1, 0.6);
      break;
    }
    case WARHEAD.flechette: {
      // Through the hole, all of it, at chest height.
      blast(ctx, combat, b, at, 'shell', 3.4 * b.size, 40 * b.power, 'quiver_braid', 0.8, 0.04, false, true, b.normal);
      play(ctx, 'shotgun_fire', at, 1, 0.6);
      nailStorm(combat, b, out, line, 38 * b.power, 0.45, 0.24, 36, QUIVER_MODS.flechette.damage);
      fx?.sparks?.(out, line, 40, '#ffd088');
      break;
    }
    case WARHEAD.thermo: {
      // Open it, then blow the air out of the room behind.
      blast(ctx, combat, b, at, 'howitzer', 4.5 * b.size, 45 * b.power, 'quiver_braid', 0.9, 0.05, false, true, b.normal);
      if (b.size > 1.4) {
        startFuelAir(combat, b, out, 1.15);
        break;
      }
      const f = field(combat, b, thermoLater, out, line);
      if (!f) break;
      f.wait = 0.16;
      f.a = 13 * b.size;
      f.b = 135 * b.power;
      f.c = 1;
      f.size = 1.4 * b.size;
      for (let i = 0; i < 6; i++) fx?.smoke?.(_a.copy(out).addScaledVector(line, i * 0.9), 0xe8d9b8, 1.6, 0.4);
      break;
    }
    case WARHEAD.napalm: {
      // A tongue of fire down the corridor.
      blast(ctx, combat, b, at, 'rocket', 4 * b.size, 45 * b.power, 'quiver_napalm', 0.9, 0.04, false, true, b.normal);
      const f = field(combat, b, fireLine, out, line);
      play(ctx, 'flame_ignite', at, 1, 0.65);
      if (!f) break;
      f.left = Math.round(10 * Math.min(1.5, b.size));
      f.a = 1.9;
      f.b = 0.04;
      f.power = b.power * 0.4;
      break;
    }
    case WARHEAD.arc: {
      blast(ctx, combat, b, at, 'shell', 3.6 * b.size, 45 * b.power, 'quiver_arc', 0.8, 0.04, true, true);
      fx?.ring?.(at, UP, SPARK_BLUE, 9 * b.size);
      const f = field(combat, b, chainAgain, out, line);
      if (!f) break;
      f.left = 3;
      f.a = 12;
      f.b = 0.22;
      f.power = 42 * b.power;
      f.size = 1.4 * b.size;
      break;
    }
    case WARHEAD.cryo: {
      const radius = 9 * b.size;
      blast(ctx, combat, b, at, 'shell', 4 * b.size, 30 * b.power, 'quiver_cryo', 0.6, 0.03, true, true);
      fx?.frostShatter?.(at, b.normal ?? UP, 1.5);
      play(ctx, 'frost_nova_blast', at, 1, 0.85);
      chill(ctx, at, radius, 18);
      _a.copy(out);
      freeze(ctx, b, _a, radius, 5);
      const f = field(combat, b, shatter, out, line);
      if (f) { f.wait = 0.75; f.a = radius; f.b = 32 * b.power; f.size = 1.4; }
      break;
    }
    case WARHEAD.gravity: {
      // Everything within a room's width into one knot, and then that knot all over the walls.
      vortex(ctx, combat, b, out, 12.5 * b.size, 1.35, 160 * b.power, 7.5 * b.size, 0.4, 1.35, 3);
      break;
    }
    case WARHEAD.acid: {
      _a.copy(at);
      acidSplash(ctx, combat, b, _a, 5.5 * b.size, 60 * b.power);
      _a.copy(out).addScaledVector(b.dir, 2.5);
      acidSplash(ctx, combat, b, _a, 4.6 * b.size, 45 * b.power);
      fx?.ring?.(at, line, '#8dff3a', 11 * b.size);
      play(ctx, 'gore_splat', at, 1, 0.55);
      break;
    }
    default:
      break;
  }
}

// ---------------------------------------------------------------------------------------------
// Cordon: from all round, inward
// ---------------------------------------------------------------------------------------------

/** Turns `out`, the way to the middle, onto a man inside the ring: a different one for each place while there are enough. */
function inward(ctx: Ctx, b: Burst, at: THREE.Vector3, radius: number, out: THREE.Vector3): void {
  const man = pickUnder(ctx, _exit.copy(at).addScaledVector(b.dir, radius).setY(at.y + 1.5), radius, b.slot);
  if (man) out.subVectors(man.center, at).normalize();
}

/**
 * One place on the ring going off. `b.at` is the place, `b.dir` the way to the middle, `radius` how far that is and `next` the
 * next place round. Delayed fuse is quiverRounds.ts's own (the missile itself is thrown in).
 */
export function endRing(ctx: Ctx, combat: Combat, b: Burst, radius: number, next: THREE.Vector3): void {
  const R = QUIVER_MODS.ring;
  const fx = ctx.fx;
  const at = _d.copy(b.at);
  if (b.slot === 0 && (b.warhead === WARHEAD.napalm || b.warhead === WARHEAD.arc || b.warhead === WARHEAD.cryo)) {
    slap(ctx, combat, b, _a.copy(at).addScaledVector(b.dir, radius), radius * 1.1, 26 * b.count * b.power,
      b.warhead === WARHEAD.napalm ? 'quiver_napalm' : b.warhead === WARHEAD.arc ? 'quiver_arc' : 'quiver_cryo');
  }
  switch (b.warhead) {
    case WARHEAD.cluster:
      fx?.ring?.(at, b.dir, '#ffb038', 2.6 * b.size);
      play(ctx, '30mmshell_explode', at, 0.8, 1);
      carpet(ctx, b, at, b.dir, 7 * b.power, radius * 1.3, 4 * b.size, false, 0.35);
      break;
    case WARHEAD.tandem: {
      // The jets cross in the middle, each through a man of its own if there are any to go round.
      play(ctx, 'sabot_fire', at, 0.8, 1.05);
      _b.copy(b.dir);
      inward(ctx, b, at, radius, _b);
      copperLance(ctx, combat, _exit.copy(at), _b, lanceSpec(b.power, 1.3 * b.size, radius * 2 + 3, 4), b.cosmetic);
      break;
    }
    case WARHEAD.flechette:
      fx?.ring?.(at, b.dir, '#e8f0ff', 2.6 * b.size);
      fx?.sparks?.(at, b.dir, 20, '#ffd088');
      play(ctx, 'shotgun_fire', at, 0.9, 0.85);
      inward(ctx, b, at, radius, _b.copy(b.dir));
      nailStorm(combat, b, at, _b, 30 * b.power, 0.22, 0.42, radius * 2 + 4, QUIVER_MODS.flechette.damage);
      break;
    case WARHEAD.thermo:
      // The walls of air meet over the middle.
      thermoBlast(ctx, combat, b, at, 6.4 * b.size, 80 * b.power, b.size > 1.4 ? 1.3 : 0.9, false);
      break;
    case WARHEAD.napalm: {
      // A wall of fire from here to the next: nobody walks out of it.
      fx?.dragonBreath?.(at, b.dir);
      burnNear(ctx, combat, b, _a.copy(at).addScaledVector(b.dir, 2), 2.6 * b.size, 60 * b.power);
      const pools = Math.max(2, Math.round(at.distanceTo(next) / 2.2));
      for (let i = 0; i < pools; i++) {
        _exit.lerpVectors(b.at, next, i / pools);
        if (ground(ctx, _exit, 6)) pool(ctx, combat, b, _exit, UP, 1.5);
      }
      play(ctx, 'flame_ignite', at, 0.8, 0.9);
      break;
    }
    case WARHEAD.arc: {
      const f = field(combat, b, fence, at, b.dir);
      fx?.ring?.(at, UP, SPARK_BLUE, 2.4 * b.size);
      lightning(ctx, combat, b, _a.copy(at), 45 * b.power, 2, radius * 1.4, 1);
      if (!f) break;
      f.to.copy(next);
      f.life = 2.6;
      f.b = 0.14;
      f.power = 34;
      break;
    }
    case WARHEAD.cryo: {
      fx?.frostShatter?.(at, b.dir, 0.9 * b.size);
      chill(ctx, at, 2.6, 6);
      _exit.copy(at).addScaledVector(b.dir, radius * 0.55);
      freeze(ctx, b, _exit, radius * 0.75, 4);
      if (b.slot !== 0) break;
      // The cold meets in the middle, and what it caught there breaks.
      const f = field(combat, b, shatter, _side.copy(b.at).addScaledVector(b.dir, radius), UP);
      if (f) { f.wait = 0.6; f.a = radius; f.b = 105; f.size = 1.2 * b.size; }
      break;
    }
    case WARHEAD.gravity:
      // Every place pulls its own way: whoever is in the middle is wanted in all of them.
      vortex(ctx, combat, b, at, radius * 1.15, 0.85 + b.slot * 0.04, 95 * b.power, 3.6 * b.size, 0.3, 1.1, 1.3);
      if (b.slot === 0) {
        const f = field(combat, b, tear, _side.copy(b.at).addScaledVector(b.dir, radius), UP);
        if (f) { f.wait = 0.72; f.a = radius * 0.85; f.b = 48 * b.count * b.power; f.c = b.count; }
      }
      break;
    case WARHEAD.acid:
      _a.copy(at);
      if (ground(ctx, _a, 6)) acidSplash(ctx, combat, b, _a, 3 * b.size, 70 * b.power);
      _a.lerpVectors(at, next, 0.5);
      if (ground(ctx, _a, 6)) acidSplash(ctx, combat, b, _a, 2.4 * b.size, 40 * b.power);
      if (b.slot === 0) {
        // The moat, and one in the middle for whoever stayed there.
        _a.copy(b.at).addScaledVector(b.dir, radius);
        if (ground(ctx, _a, 6)) acidSplash(ctx, combat, b, _a, 3.4 * b.size, 90 * b.power);
      }
      break;
    default: {
      plainBurst(ctx, combat, b, 'quiver_ring', R.blast, R.blastRadius);
      if (b.slot === 0) fx?.ring?.(_a.copy(b.at).addScaledVector(b.dir, radius), UP, '#ff9038', radius * 2.6, 'pressure');
      break;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Procession: one after another, on past the point
// ---------------------------------------------------------------------------------------------

/** One step of the walk going off at `b.at`, `b.dir` the way it was walking. Delayed fuse is quiverRounds.ts's own (it stands in the floor). */
export function endStep(ctx: Ctx, combat: Combat, b: Burst): void {
  const S = QUIVER_MODS.line;
  const fx = ctx.fx;
  const at = _d.copy(b.at);
  _side.crossVectors(b.dir, UP);
  if (_side.lengthSq() < 1e-6) _side.set(1, 0, 0);
  else _side.normalize();
  switch (b.warhead) {
    case WARHEAD.cluster:
      // A strip across the way it walks.
      play(ctx, '30mmshell_explode', at, 0.8, 1 + b.slot * 0.06);
      _exit.copy(at).addScaledVector(_side, -4 * b.size);
      _b.copy(_side);
      carpet(ctx, b, _exit, _b, 8 * b.power, 8 * b.size, 2.4, false, 0.22);
      break;
    case WARHEAD.tandem: {
      // Stitching: down into the floor and forward, each a step on.
      play(ctx, 'sabot_fire', at, 0.8, 1.05 + b.slot * 0.05);
      _b.copy(b.dir).multiplyScalar(0.75).addScaledVector(UP, -0.35).normalize();
      const man = pickUnder(ctx, _exit.copy(at).setY(at.y + 1), 3.4, 0);
      if (man) _b.subVectors(man.center, at).normalize();
      copperLance(ctx, combat, _exit.copy(at), _b, lanceSpec(b.power * 1.5, 1.4 * b.size, 12, 3), b.cosmetic);
      break;
    }
    case WARHEAD.flechette:
      // The first straight ahead, into whoever it was aimed at; then broadsides, half to each side of the way it walks.
      play(ctx, 'shotgun_fire', at, 0.9, 0.9);
      fx?.ring?.(at, b.dir, '#e8f0ff', 3 * b.size);
      if (b.slot === 0) {
        const man = pickUnder(ctx, _exit.copy(at).setY(at.y + 1.5), 5, 0);
        if (man) _b.subVectors(man.center, at).normalize();
        else _b.copy(b.dir);
        nailStorm(combat, b, at, _b, 32 * b.power, 0.14, 0.36, 18, QUIVER_MODS.flechette.damage);
        break;
      }
      _b.copy(_side);
      nailStorm(combat, b, at, _b, 16 * b.power, 0.12, 0.42, 16, QUIVER_MODS.flechette.damage);
      _b.negate();
      nailStorm(combat, b, at, _b, 16 * b.power, 0.12, 0.42, 16, QUIVER_MODS.flechette.damage);
      break;
    case WARHEAD.thermo:
      thermoBlast(ctx, combat, b, at, 6 * b.size, 88 * b.power, b.size > 1.4 ? 1.3 : 0.95, false);
      break;
    case WARHEAD.napalm:
      // The strip behind it is already lit (`walkTrail`); this is the end of each stretch.
      blast(ctx, combat, b, at, 'rocket', 3 * b.size, 50 * b.power, 'quiver_napalm', 0.7, 0.02);
      burnNear(ctx, combat, b, _a.copy(at), 3 * b.size, 0);
      _a.copy(at);
      if (ground(ctx, _a, 6)) pool(ctx, combat, b, _a, UP, 1.8);
      play(ctx, 'flame_splash', at, 0.7, 1);
      break;
    case WARHEAD.arc: {
      // A pylon at every step, and the line strung back to the last one.
      const f = field(combat, b, fence, _exit.copy(at), b.dir);
      fx?.ring?.(at, UP, SPARK_BLUE, 2.6 * b.size);
      if (f) {
        f.to.copy(at).addScaledVector(b.dir, -S.step);
        f.life = 1.8;
        f.b = 0.13;
        f.power = 34;
      }
      blast(ctx, combat, b, at, 'shell', 3 * b.size, 34 * b.power, 'quiver_arc', 0.4, 0.012, true);
      lightning(ctx, combat, b, _a.copy(at), 60 * b.power, 3, 6.5 * b.size, 1);
      break;
    }
    case WARHEAD.cryo:
      // Ice up out of the floor, a step at a time.
      blast(ctx, combat, b, at, 'shell', 2.6 * b.size, 34 * b.power, 'quiver_cryo', 0.4, 0.012, true);
      _a.copy(at);
      ground(ctx, _a, 6);
      _exit.copy(_a);
      fx?.frostShatter?.(_exit, b.dir, 1.15 * b.size);
      fx?.dust?.(_exit, UP, 1.2);
      freeze(ctx, b, _exit, 3.8 * b.size, 4);
      {
        // And broken in the same order it froze.
        const f = field(combat, b, shatter, _exit, UP);
        if (f) { f.wait = 0.75; f.a = 3.4 * b.size; f.b = 62 * b.power; f.size = 0.8 * b.size; }
      }
      break;
    case WARHEAD.gravity:
      // Each lets go a little after the last, so what it caught is handed on down the line.
      vortex(ctx, combat, b, at, 5.8 * b.size, 0.45 + b.slot * 0.22, 100 * b.power, 3.6 * b.size, 0.2, 1.2, 1.1);
      break;
    case WARHEAD.acid:
      _a.copy(at);
      if (ground(ctx, _a, 6)) acidSplash(ctx, combat, b, _a, 3 * b.size, 72 * b.power);
      break;
    default:
      plainBurst(ctx, combat, b, 'quiver_line', S.blast, S.blastRadius);
      break;
  }
}

/** What a walking missile leaves behind it between steps: napalm lights the ground, acid drips, the rest kick up dust. */
export function walkTrail(ctx: Ctx, combat: Combat, p: Projectile): void {
  const w = p.quiver.round.warhead;
  _a.copy(p.position);
  if (!ground(ctx, _a, 4)) return;
  if (w === WARHEAD.napalm) pool(ctx, combat, p, _a, UP, 1.3);
  else if (w === WARHEAD.acid) ctx.fx?.smoke?.(_a, 0x86ff3c, 0.5, 0.6);
  else if (w === WARHEAD.cryo) ctx.fx?.smoke?.(_a, 0xcfeeff, 0.8, 0.8);
  else ctx.fx?.dust?.(_a, UP, 0.5);
}

/**
 * The SAM's one missile as a whole Cordon or Procession: `count` places of its own, each at `size`, a beat after the case opens.
 * `into`: a Cordon (`radius` m round `at`); else a Procession along `flat`.
 */
export function jumboPlaces(
  ctx: Ctx, combat: Combat, b: Burst, into: boolean, count: number, radius: number, flat: THREE.Vector3, each: number, size: number,
): void {
  const fx = ctx.fx;
  fx?.ring?.(b.at, UP, '#ffba58', radius * 1.6);
  fx?.sparks?.(b.at, UP, 36, '#ffe088');
  play(ctx, 'tank_cannon', b.at, 0.8, 0.8);
  const from = _hub.copy(b.at);
  const way = _way.copy(flat);
  if (b.warhead === WARHEAD.thermo) {
    // The places only drive them in, or along: the last word is the big one's.
    _a.copy(from);
    if (!into) _a.addScaledVector(way, clearRun(ctx, from, way, count * QUIVER_MODS.line.step * 1.5));
    startFuelAir(combat, b, _a, 0.8, into ? 0.45 : count * 0.13);
  }
  for (let i = 0; i < count; i++) {
    const f = field(combat, b, placeLater, from, way);
    if (!f) return;
    if (into) {
      const t = (i / count) * TAU + 0.35;
      const t2 = ((i + 1) / count) * TAU + 0.35;
      const reach = clearRun(ctx, from, _a.set(Math.cos(t), 0, Math.sin(t)), radius);
      f.at.copy(from).addScaledVector(_a, reach);
      f.to.set(from.x + Math.cos(t2) * radius, from.y, from.z + Math.sin(t2) * radius);
      f.dir.copy(_a).negate();
      f.life = Math.max(1, reach);
      f.wait = 0.24;
      f.a = 1;
    } else {
      f.at.copy(from).addScaledVector(way, clearRun(ctx, from, way, i * QUIVER_MODS.line.step * 1.5));
      f.wait = 0.02 + i * 0.13;
      f.a = 2;
    }
    fx?.tracer?.(from, f.at, 'sabot');
    f.left = b.warhead;
    f.power = each;
    f.size = size;
    f.b = i;
    f.c = count;
  }
}
const _hub = new THREE.Vector3();
const _way = new THREE.Vector3();

/** How far along `dir` a missile can go before a wall, up to `want` m, a little short of it. */
export function clearRun(ctx: Ctx, from: THREE.Vector3, dir: THREE.Vector3, want: number): number {
  if (want <= 0) return 0;
  const h = cast(ctx, from, dir, want + 0.5, _far);
  return h ? Math.max(0, Math.min(want, h.distance - 0.5)) : want;
}

/** The Ground runner's part in any ending: it came in under them, so it goes off upward. */
export function upthrust(ctx: Ctx, at: THREE.Vector3, size: number): void {
  _a.copy(at);
  _a.y -= 1.1;
  ctx.physics?.radialImpulse?.(_a, 5.5 * size, 70 * size);
  ctx.fx?.dust?.(at, UP, 2 * size);
  ctx.fx?.ring?.(at, UP, '#ffb060', 6 * size);
  for (let i = 0; i < 3; i++) ctx.fx?.smoke?.(_b.set(at.x, at.y + 0.5 + i * 0.8, at.z), 0xb8a68c, 1.4 * size, 0.9);
}

/**
 * The scorch vent: `reach` m of fire out of the back of the launcher. `damage` 0 (a watcher's copy) burns nobody. Drawn from
 * behind the shoulder at `eye`, straight back along the aim but never into the floor.
 */
export function ventFlame(ctx: Ctx, combat: Combat, eye: THREE.Vector3, forward: THREE.Vector3, damage: number): void {
  const V = QUIVER_MODS.vent.scorch;
  _ray.copy(forward).negate();
  _ray.y = Math.max(-0.1, _ray.y);
  _ray.normalize();
  _from.copy(eye).addScaledVector(_ray, 0.9);
  ctx.fx?.dragonBreath?.(_from, _ray);
  ctx.fx?.smoke?.(_from, 0x6b6258, 1.4, 1.2);
  play(ctx, 'flame_ignite', _from, 0.5, 1.15);
  if (damage <= 0) return;
  const cos = Math.cos(V.cone);
  const n = ctx.enemies.query(eye, V.reach, _near) || 0;
  const men = _near.splice(0, n);
  for (const e of men) {
    if (!e.alive) continue;
    _a.subVectors(e.center, eye);
    const d = _a.length();
    if (d > V.reach + 0.6 || d < 0.05 || _a.dot(_ray) < cos * d) continue;
    _a.divideScalar(d);
    if (cast(ctx, eye, _a, d - 0.5)) continue;
    ctx.enemies.afflict(e, 'burn', V.burn, 'direct');
    hurt(combat, e, e.center, _a, damage, 'fire', 'quiver_vent', 26);
  }
}

/** The Ram motor going through a man: the noise and the mess of it. */
export function ramThrough(ctx: Ctx, at: THREE.Vector3, dir: THREE.Vector3): void {
  ctx.fx?.ring?.(at, dir, '#ffdcb0', 1.6);
  ctx.fx?.sparks?.(at, dir, 8, '#ffb060');
  ctx.fx?.bloodHit?.(at, dir, 1.2);
  play(ctx, 'body_thud', at, 1, 0.65);
}
