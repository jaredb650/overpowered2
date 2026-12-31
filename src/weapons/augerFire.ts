/**
 * The AUGER's rules as the game runs them (the numbers and pure rules are weapons/auger.ts):
 *
 * - `Spall`: the fragment cones. While a round with `spall` is traced (`Combat.playerRay`), every place it comes out of
 *   something only notes a cone; `Combat.fireRay` then flushes them, one slot down the ray stack, so the main round's result
 *   is not overwritten. Every screen runs it: a watcher's copy of a friend's round draws the same cones from the same seed.
 * - `augerWave`: the crack beside its path. The shooter alone, or the host (for a guest's round, the host's watcher).
 * - `augerPush`: the shove on the shooter.
 * - `Shells`: the charge in the round (auger.ts `HeSpec`): noted while the round is traced, set off when it is done, or a while later.
 * - `sweepMen`: the tank brake's side blast. `FuzeDirector`: whom the shell would take, for the glass.
 *
 * Nothing here allocates once built: the cone list, the fragment spec, its struck list, the vectors and the seeded random.
 */
import * as THREE from 'three';
import { CG, type Ctx, type PlayerSystem } from '../core/contracts';
import type { EnemyInstance, ExplosionSpec, ShotSpec, StruckList } from '../core/gameplay';
import { SeededRandom, randomInSpread } from '../core/math';
import { HumanoidBone as B } from '../characters/rig';
import { AUGER, augerShove, spallAllowed, waveDazes, type HeSpec, type SpallCone, type SpallSpec, type SweepSpec } from './auger';
import { PENETRATION, type WeaponDef } from './data';
import { inMove, type Mover as HandlingMover } from './handling';
import { wallExit } from './penetration';

/** What a watcher's copies of friends' AUGER rounds drew and threw (weapons/watch.ts reads it; tests and probes too). */
export const AUGER_WATCHED = { spall: 0 };

/** Most cones a round notes, whatever its spec says (the spec's own `cones` is the rule; this is the list's size). */
const MAX_CONES = 4;
/** Hot steel: the sparks out of every exit. */
const SPARK = 0xffe2b0;

type ConeKind = 'body' | 'wall';

interface Noted {
  readonly point: THREE.Vector3;
  readonly dir: THREE.Vector3;
  kind: ConeKind;
  /** The body it came out of: no fragment of its cone strikes him. */
  from: EnemyInstance | null;
}

/** What `Spall` needs of Combat: its ray, and whether this screen is drawing a friend's round. */
export interface SpallHost {
  fireRay(origin: THREE.Vector3, dir: THREE.Vector3, spec: ShotSpec): unknown;
  readonly watching: number;
}

export class Spall {
  private readonly noted: Noted[] = Array.from({ length: MAX_CONES }, () => ({
    point: new THREE.Vector3(), dir: new THREE.Vector3(), kind: 'body' as ConeKind, from: null,
  }));
  private count = 0;
  /** Fragment rays traced this frame, all rounds and all players together, against `perFrame`. */
  private used = 0;
  private frame = -1;
  /** Rays traced and cones thrown by the last flush, for tests and probes. */
  lastRays = 0;
  lastCones = 0;
  private readonly rng = new SeededRandom();
  private readonly dir = new THREE.Vector3();
  private readonly origin = new THREE.Vector3();
  private readonly falloff = { from: 0, to: 5, floor: 0.5 };
  private readonly struck: StruckList = { count: 0, walls: 0, points: [new THREE.Vector3()], enemies: [null] };
  private readonly spec: ShotSpec = {
    damage: 0, source: '', team: 'player', type: 'pellet', tracer: 'augerSpall', maxDistance: 5, penetrate: 0, pierce: 0,
    ricochet: 0, headHops: 0, severMult: 1, force: 20, headshotMult: 1.5, skipCorpses: true, gib: false, killStop: 0,
    impactScale: 0.45, cleave: 0, armorPiercing: false,
  };

  constructor(private readonly ctx: Ctx, private readonly host: SpallHost) {
    this.spec.struck = this.struck;
    this.spec.falloff = this.falloff;
    this.spec.tracerFrom = this.origin;
  }

  /** A new round: no cones yet. */
  begin(): void {
    this.count = 0;
  }

  /** Notes a cone out of `point` along `dir`: out of a body (`from`) or off the far face of a wall. Past `cones`, nothing. */
  note(spall: SpallSpec, kind: ConeKind, point: THREE.Vector3, dir: THREE.Vector3, from: EnemyInstance | null): void {
    if ((kind === 'body' ? spall.body : spall.wall).count <= 0) return;
    if (this.count >= Math.min(spall.cones, MAX_CONES)) return;
    const n = this.noted[this.count++]!;
    n.kind = kind;
    n.from = from;
    n.dir.copy(dir);
    n.point.copy(point).addScaledVector(dir, kind === 'body' ? PENETRATION.bodyDepth : AUGER.wallOut);
  }

  /** How many cones are noted and not yet thrown. */
  get pending(): number {
    return this.count;
  }

  /**
   * Throws the noted cones of the round `round` (its `spall`, `source`, `team` and `spallSeed`): each exit drawn, and its
   * fragments traced through `fireRay`, directions drawn in order from the round's seed (or `Math.random` when it has none),
   * until the frame's cap is spent; past it the exit is still drawn.
   */
  flush(round: ShotSpec): void {
    const spall = round.spall;
    const n = this.count;
    this.count = 0;
    this.lastRays = 0;
    this.lastCones = n;
    if (!spall || n === 0) return;
    const c = this.ctx;
    const frame = c.time.frame;
    if (frame !== this.frame) {
      this.frame = frame;
      this.used = 0;
    }
    const random = round.spallSeed ? this.rng.seed(round.spallSeed) : Math.random;
    const s = this.spec;
    s.source = round.source;
    s.team = round.team;
    s.force = spall.force;
    s.headshotMult = spall.headshotMult;
    this.falloff.floor = spall.edge;
    const watching = this.host.watching > 0;
    for (let k = 0; k < n; k++) {
      const cone = this.noted[k]!;
      const spec: SpallCone = cone.kind === 'body' ? spall.body : spall.wall;
      this.draw(cone);
      if (watching) AUGER_WATCHED.spall++;
      const allowed = spallAllowed(this.used, spec.count, spall.perFrame);
      this.used += allowed;
      s.damage = spec.damage;
      s.maxDistance = spec.range;
      s.throughWall = cone.kind === 'wall';
      this.falloff.to = spec.range;
      this.origin.copy(cone.point);
      for (let i = 0; i < spec.count; i++) {
        // Every direction is drawn, traced or not, so a screen past its cap stays in step with the seed.
        randomInSpread(cone.dir, spec.cone, undefined, this.dir, random);
        if (i >= allowed) continue;
        // The body it came out of is never struck by its own cone; the list holds only him (a wall cone: nobody).
        // A wall cone has nobody to pass over, so it takes the cheaper single-hit ray.
        this.struck.count = 1;
        this.struck.walls = 0;
        this.struck.enemies[0] = cone.from;
        s.struck = cone.from ? this.struck : undefined;
        this.host.fireRay(cone.point, this.dir, s);
        this.lastRays++;
      }
      cone.from = null;
    }
  }

  /** The exit itself, on every screen: hot metal and blood out of a man's back; sparks off a wall's far face (exitWall did the rest). */
  private draw(cone: Noted): void {
    const fx = this.ctx.fx;
    if (cone.kind === 'body') {
      fx.bloodHit(cone.point, cone.dir, 2.2);
      fx.bloodMist(cone.point, 1.0);
      fx.sparks(cone.point, cone.dir, 6, SPARK);
    } else fx.sparks(cone.point, cone.dir, 14, SPARK);
  }

  reset(): void {
    this.count = 0;
    this.used = 0;
    this.frame = -1;
    for (const n of this.noted) n.from = null;
    this.struck.enemies[0] = null;
  }
}

/**
 * The crack beside the round's path from `from` to `to` (where it stopped): every living man who is not a boss or a machine,
 * within `AUGER.wave.radius` (level) of the path and not struck by it, staggers `AUGER.wave.daze` s. Never knocked flat, no
 * damage. Alone or the host only: a guest's round is waved by the host's watcher (weapons/watch.ts). Returns how many.
 */
export function augerWave(c: Ctx, from: THREE.Vector3, to: THREE.Vector3, found: EnemyInstance[]): number {
  const mid = _mid.addVectors(from, to).multiplyScalar(0.5);
  const n = c.enemies.query(mid, from.distanceTo(to) * 0.5 + AUGER.wave.radius + 1, found);
  let dazed = 0;
  const vx = to.x - from.x, vz = to.z - from.z;
  const l2 = vx * vx + vz * vz;
  for (let j = 0; j < n; j++) {
    const e = found[j]!;
    if (!e.alive || e.isBoss || e.machine) continue;
    // Level distance to the path and how far along it (mattock.ts `pathDistance`, inline: no object a man).
    const p = e.position;
    const t = l2 > 1e-9 ? Math.min(1, Math.max(0, ((p.x - from.x) * vx + (p.z - from.z) * vz) / l2)) : 0;
    const d = Math.hypot(p.x - (from.x + vx * t), p.z - (from.z + vz * t));
    if (!waveDazes(d, t)) continue;
    c.enemies.afflict(e, 'daze', AUGER.wave.daze);
    dazed++;
  }
  return dazed;
}
const _mid = new THREE.Vector3();
const _flat = new THREE.Vector3();

type Mover = HandlingMover & Pick<PlayerSystem, 'forward'>;

/**
 * The shove on the shooter (`augerShove`): back along the level aim on the ground, back along the aim in the air, none in a
 * move or while `braced`. Returns the m/s given.
 */
export function augerPush(p: Mover, braced = false, times = 1): number {
  const speed = augerShove(p.grounded, inMove(p), braced, times);
  if (speed <= 0) return 0;
  const f = p.forward;
  if (p.grounded) {
    const flat = _flat.set(f.x, 0, f.z);
    if (flat.lengthSq() < 1e-6) return 0;
    flat.normalize();
    p.velocity.x -= flat.x * speed;
    p.velocity.z -= flat.z * speed;
  } else p.velocity.addScaledVector(f, -speed);
  return speed;
}

// ---------------------------------------------------------------------------------------------
// The shell
// ---------------------------------------------------------------------------------------------

/** Shells waiting on a late fuze, all together. The oldest goes off early to make room. */
const WAITING = 12;
/** A proximity fuze is not live until it is this far from the gun. */
const ARMED = 4;
const FUZE_LOOK = 260;

/** What the shells need of Combat. */
export interface ShellHost {
  explode(position: THREE.Vector3, spec: ExplosionSpec): void;
  readonly watching: number;
  readonly flames?: { feed?(point: THREE.Vector3, normal: THREE.Vector3, source: string, cosmetic?: boolean): { radius: number } | null | undefined };
}

interface Waiting { live: boolean; left: number; beep: number; he: HeSpec; source: string; damage: number; man: EnemyInstance | null; readonly at: THREE.Vector3; readonly normal: THREE.Vector3 }

/** The charge in the AUGER's round: where it is to go off is noted once a round, and it goes off when the round has been traced. */
export class Shells {
  /** Blasts set off since the last reset, and late ones now waiting: for tests and probes. */
  readonly stats = { blasts: 0, waiting: 0 };
  private noted = false;
  private man: EnemyInstance | null = null;
  private readonly at = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly where = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly found: EnemyInstance[] = [];
  private readonly late: Waiting[] = Array.from({ length: WAITING }, () => ({
    live: false, left: 0, beep: 0, he: { fuze: 'late', radius: 0, damage: 0, scale: 0 }, source: '', damage: 1, man: null, at: new THREE.Vector3(), normal: new THREE.Vector3(),
  }));
  private readonly blast: ExplosionSpec = { radius: 0, damage: 0, kind: 'shell', source: 'auger', team: 'player', selfDamage: 0, playerPush: 4, highExplosive: true };

  constructor(private readonly ctx: Ctx, private readonly host: ShellHost) {}

  reset(): void {
    this.noted = false;
    this.man = null;
    this.stats.blasts = this.stats.waiting = 0;
    for (const w of this.late) { w.live = false; w.man = null; }
  }

  begin(): void {
    this.noted = false;
    this.man = null;
  }

  /** The first thing the round went into, and only that: a man (`man`), or a wall's face (the far one if it went through). */
  note(point: THREE.Vector3, normal: THREE.Vector3, man: EnemyInstance | null): void {
    if (this.noted) return;
    this.noted = true;
    this.man = man;
    this.at.copy(point);
    this.normal.copy(normal);
  }

  /**
   * Where a proximity fuze goes off along the line: metres to the place abreast of the nearest man it passes within `near` of, with
   * nothing between them there; 0 if it meets something square first, or nobody.
   */
  passing(origin: THREE.Vector3, dir: THREE.Vector3, he: HeSpec): number {
    const near = he.near ?? 0;
    if (he.fuze !== 'near' || near <= 0) return 0;
    const c = this.ctx;
    const wall = c.physics.raycast(origin, dir, FUZE_LOOK, CG.World);
    let reach = wall ? wall.distance : FUZE_LOOK;
    const square = c.enemies.raycast(origin, dir, reach);
    if (square) reach = Math.min(reach, square.distance);
    const mid = this.where.copy(origin).addScaledVector(dir, reach / 2);
    const n = c.enemies.query(mid, reach / 2 + near, this.found) || 0;
    let best = 0;
    for (let i = 0; i < n; i++) {
      const e = this.found[i]!;
      if (!e.alive) continue;
      const along = this.to.subVectors(e.center, origin).dot(dir);
      if (along < ARMED || along > reach || (best > 0 && along >= best)) continue;
      this.where.copy(origin).addScaledVector(dir, along);
      const off = this.to.subVectors(e.center, this.where).length();
      if (off > near) continue;
      if (off > 0.05 && c.physics.raycast(this.where, this.to.multiplyScalar(1 / off), Math.max(0.01, off - 0.3), CG.World)) continue;
      best = along;
    }
    this.found.length = 0;
    return best;
  }

  /** The round is traced: its charge goes off at what was noted, or in the air at `air`, or starts its wait. */
  finish(shot: ShotSpec, dir: THREE.Vector3, air: THREE.Vector3 | null): void {
    const he = shot.he!;
    if (!this.noted) {
      if (!air) return;
      this.at.copy(air);
      this.normal.copy(dir).negate();
      this.man = null;
    }
    const m = this.ctx.weapons?.modifiers;
    const damage = m?.damage ?? 1;
    if (he.fuze === 'late') this.wait(he, shot.source, damage);
    else this.goOff(he, this.at, this.noted && !this.man ? this.normal : undefined, shot.source, damage);
    this.man = null;
  }

  private wait(he: HeSpec, source: string, damage: number): void {
    // The shell sits in him on the shooter's screen alone. Its blast is told to everyone like any other.
    if (this.host.watching > 0) return;
    let slot = this.late[0]!;
    for (const w of this.late) {
      if (!w.live) { slot = w; break; }
      if (w.left < slot.left) slot = w;
    }
    if (slot.live) this.now(slot);
    slot.live = true;
    slot.he = he;
    slot.source = source;
    slot.damage = damage;
    slot.left = he.delay ?? 1;
    slot.beep = 0;
    slot.man = this.man;
    slot.at.copy(this.at);
    slot.normal.copy(this.normal);
    this.stats.waiting++;
  }

  private now(w: Waiting): void {
    w.live = false;
    this.stats.waiting--;
    this.goOff(w.he, w.at, w.man ? undefined : w.normal, w.source, w.damage);
    w.man = null;
  }

  /** The late ones: each rides the chest of the man it is in, alive or dead, ticking faster as it runs down. */
  update(dt: number): void {
    if (this.stats.waiting === 0) return;
    const c = this.ctx;
    for (const w of this.late) {
      if (!w.live) continue;
      const chest = w.man?.char?.bones?.[B.chest];
      if (chest) chest.getWorldPosition(w.at);
      else if (w.man?.alive) w.at.copy(w.man.center);
      w.left -= dt;
      w.beep -= dt;
      if (w.left <= 0) { this.now(w); continue; }
      if (w.beep > 0) continue;
      w.beep = 0.06 + w.left * 0.2;
      c.render.lights?.flash(w.at, 0xff3a14, 5, 4, 0.06);
      c.fx.sparks(w.at, UP, 3, 0xff8a3a);
      c.audio.play('fire_select', { position: w.at, pitch: 1.9 - w.left * 0.4, volume: 0.7 });
    }
  }

  private goOff(he: HeSpec, at: THREE.Vector3, normal: THREE.Vector3 | undefined, source: string, damage: number): void {
    const c = this.ctx;
    this.stats.blasts++;
    const from = this.where.copy(at);
    if (normal) from.addScaledVector(normal, 0.12);
    if (he.fire) this.burn(he, from, normal);
    const b = this.blast;
    b.radius = he.radius * (c.weapons?.modifiers.blastRadius ?? 1);
    b.damage = he.damage * damage;
    b.source = source;
    b.scale = he.scale;
    b.shake = 0.03 + he.scale * 0.03;
    b.normal = normal;
    // PvP is the server's to judge: there the blast is only seen.
    b.cosmetic = c.pvp?.active === true;
    // On the far face of a wall, in a round the camera is about to follow: the film sets it off again as the shell comes out.
    const film = this.host.watching > 0 ? undefined : c.bulletCam;
    film?.wallBlast(at, he.scale);
    this.host.explode(from, b);
    film?.wallDone();
  }

  /** Burning metal where it went off, down on the floor when that is near, and on whoever is in the blast. */
  private burn(he: HeSpec, at: THREE.Vector3, normal: THREE.Vector3 | undefined): void {
    const c = this.ctx;
    const fire = he.fire!;
    const watching = this.host.watching > 0;
    let on: THREE.Vector3 = at, face = normal ?? UP;
    const floor = c.physics.raycast(at, DOWN, 2.6, CG.World);
    if (floor) { on = floor.point; face = floor.normal; }
    if (floor || normal) {
      const patch = this.host.flames?.feed?.(on, face, 'auger_fire', watching);
      if (patch) patch.radius = Math.max(patch.radius, fire.radius);
      c.fx.napalmSplash?.(on, face);
    }
    c.fx.sparks(at, UP, 40, 0xfff0c8);
    c.fx.embers(at, 18, 0.8);
    if (watching) return;
    c.world.objects?.fire?.addHeat(at, 1.8, 0.8, 'auger_fire');
    const n = c.enemies.query(at, he.radius, this.found) || 0;
    for (let i = 0; i < n; i++) if (this.found[i]!.alive) c.enemies.afflict(this.found[i]!, 'burn', fire.burn, 'direct');
    this.found.length = 0;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const _way = new THREE.Vector3();

/** The tank brake's gas out of both sides: men near the muzzle and not behind it go down. The host's to do, or the player's alone. Returns how many. */
export function sweepMen(c: Ctx, eye: THREE.Vector3, dir: THREE.Vector3, spec: SweepSpec, found: EnemyInstance[]): number {
  const n = c.enemies.query(eye, spec.reach + 1, found) || 0;
  let down = 0;
  for (let i = 0; i < n; i++) {
    const e = found[i]!;
    if (!e.alive || e.isBoss || e.machine) continue;
    _way.subVectors(e.center, eye);
    const d = _way.length();
    if (d > spec.reach || d < 0.05 || _way.multiplyScalar(1 / d).dot(dir) < spec.cos) continue;
    if (c.physics.raycast(eye, _way, Math.max(0.01, d - 0.3), CG.World)) continue;
    _way.y = 0;
    if (_way.lengthSq() < 1e-4) continue;
    if (c.enemies.knockdown?.(e, _way.normalize(), spec.speed)) down++;
  }
  found.length = 0;
  return down;
}

/** What the director's glass says: men the blast would take where the point is, and how far off that is. */
export interface DirectorView { on: boolean; men: number; range: number }

/** The fuze director (`WeaponDef.director`): while its glass is up, whoever the next shell's blast would take is lit. */
export class FuzeDirector {
  readonly view: DirectorView = { on: false, men: 0, range: 0 };
  private readonly found: EnemyInstance[] = [];
  private readonly lit: THREE.Object3D[] = [];
  private readonly at = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private wait = 0;

  constructor(private readonly ctx: Ctx, private readonly shells: Shells) {}

  clear(): void {
    this.view.on = false;
    this.view.men = this.view.range = 0;
    this.lit.length = 0;
    this.wait = 0;
  }

  update(on: boolean, def: WeaponDef, dt: number): void {
    if (!on || !def.he) {
      if (this.view.on) this.clear();
      return;
    }
    this.view.on = true;
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = 0.08;
      this.look(def, def.he);
    }
    if (this.lit.length > 0) this.ctx.render.highlight(this.lit, '#ffab45', 0.62, 0.5);
  }

  private look(def: WeaponDef, he: HeSpec): void {
    const c = this.ctx;
    const { eye, forward } = c.player;
    this.lit.length = 0;
    const v = this.view;
    v.men = v.range = 0;
    const wall = c.physics.raycast(eye, forward, 600, CG.World);
    const man = c.enemies.raycast(eye, forward, wall ? wall.distance : 600);
    const passing = man ? 0 : this.shells.passing(eye, forward, he);
    let d = passing || man?.distance || wall?.distance || 0;
    if (d <= 0) return;
    v.range = d;
    if (!passing && !man && wall && def.penetration > 0) {
      const out = wallExit(c.physics, wall.point, forward, def.penetration, this.at, this.to);
      if (out >= 0) d = eye.distanceTo(this.at) + 0.15;
    }
    const from = this.at.copy(eye).addScaledVector(forward, d - (man || !wall ? 0.05 : 0));
    const radius = he.radius * (c.weapons?.modifiers.blastRadius ?? 1);
    const n = c.enemies.query(from, radius + 0.4, this.found) || 0;
    for (let i = 0; i < n; i++) {
      const e = this.found[i]!;
      if (!e.alive) continue;
      const off = this.to.subVectors(e.center, from).length();
      if (e !== man?.enemy && off > 0.4 && c.physics.raycast(from, this.to.multiplyScalar(1 / off), off - 0.3, CG.World)) continue;
      this.lit.push(e.char.mesh);
      v.men++;
    }
    this.found.length = 0;
  }
}
