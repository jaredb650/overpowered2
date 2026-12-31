/** What the Sabot's sights know: the wall reader, the analyser and the seeker's line. The numbers are weapons/sabot.ts. */
import * as THREE from 'three';
import { CG, type Ctx, type RayHit } from '../core/contracts';
import type { EnemyInstance, VehicleReading, WeakPoint } from '../core/gameplay';
import type { WeaponDef } from './data';
import { PENETRATION } from './data';
import { loadBudget, makeBudget, passWall } from './penetration';
import { SABOT_READER } from './sabot';
import { makeRoute, planRoute, type Route } from './seeker';

const _budget = makeBudget();
const _at = new THREE.Vector3();
const _exit = new THREE.Vector3();
/** Metres of wall `reaches` went through last. */
let through = 0;

/** Whether a dart of `def` from `from` along `dir` still flies `d` metres on, through whatever walls stand there. */
export function reaches(c: Ctx, def: Pick<WeaponDef, 'penetration' | 'bodyCost'>, from: THREE.Vector3, dir: THREE.Vector3, d: number): boolean {
  const b = loadBudget(_budget, def.penetration, def.bodyCost);
  _at.copy(from);
  through = 0;
  let left = d - 0.35;
  for (let i = 0; i < 10 && left > 0; i++) {
    const wall = c.physics.raycast(_at, dir, left, CG.World);
    if (!wall) return true;
    if (!passWall(c.physics, b, wall, dir, _exit)) {
      through = Math.max(through, 0.01);
      return false;
    }
    const thick = _exit.distanceTo(wall.point);
    through += thick;
    left -= wall.distance + thick + 0.02;
    _at.copy(_exit).addScaledVector(dir, 0.02);
  }
  return true;
}

/** What the wall reader says about whatever is under the crosshair. */
export interface ReaderView {
  /** Nothing there, a man in the open, a man the dart reaches through cover, a man it does not. */
  state: 'none' | 'open' | 'through' | 'stops';
  /** Metres of wall in the way. */
  cover: number;
  /** Men lit now, behind cover or not. */
  lit: number;
}

const LIT = '#ffab45';
const SAFE = '#5b7f93';

/**
 * The wall reader (`WeaponDef.reader`): while its glass is up, every man near the crosshair is lit, in the open or not: amber if a dart
 * gets to him, slate if there is too much wall. (Owner, 2026-12-31: it used to leave the men in plain sight dark, "it's annoying".)
 */
export class WallReader {
  readonly view: ReaderView = { state: 'none', cover: 0, lit: 0 };
  private readonly found: EnemyInstance[] = [];
  private readonly reach: THREE.Object3D[] = [];
  private readonly stop: THREE.Object3D[] = [];
  private readonly to = new THREE.Vector3();
  private wait = 0;

  constructor(private readonly ctx: Ctx) {}

  update(on: boolean, def: WeaponDef, dt: number): void {
    const v = this.view;
    if (!on) {
      if (v.state !== 'none' || this.reach.length + this.stop.length > 0) this.clear();
      return;
    }
    const c = this.ctx;
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = SABOT_READER.every;
      this.look(def);
    }
    // One rendered frame each, so they are asked for every frame. The fill is what lights a man in plain sight.
    if (this.reach.length > 0) c.render.highlight(this.reach, LIT, 0.62, 0.5);
    if (this.stop.length > 0) c.render.highlight(this.stop, SAFE, 0.42, 0);
  }

  clear(): void {
    this.view.state = 'none';
    this.view.cover = this.view.lit = 0;
    this.reach.length = this.stop.length = this.found.length = 0;
    this.wait = 0;
  }

  private look(def: WeaponDef): void {
    const c = this.ctx;
    const { eye, forward } = c.player;
    this.reach.length = this.stop.length = 0;
    const v = this.view;
    v.lit = 0;
    const n = c.enemies.query(eye, SABOT_READER.range, this.found) || 0;
    for (let i = 0, looked = 0; i < n && looked < SABOT_READER.most; i++) {
      const e = this.found[i]!;
      if (!e.alive) continue;
      this.to.subVectors(e.center, eye);
      const d = this.to.length();
      if (d < 0.5 || this.to.multiplyScalar(1 / d).dot(forward) < SABOT_READER.view) continue;
      looked++;
      const gets = reaches(c, def, eye, this.to, d);
      (gets ? this.reach : this.stop).push(e.char.mesh);
      if (gets) v.lit++;
    }
    const was = v.state;
    const hit = c.enemies.raycast(eye, forward, SABOT_READER.range);
    if (!hit) {
      v.state = 'none';
      v.cover = 0;
    } else {
      const gets = reaches(c, def, eye, forward, hit.distance);
      v.cover = through;
      v.state = v.cover === 0 ? 'open' : gets ? 'through' : 'stops';
    }
    if (v.state === 'through' && was !== 'through') c.audio.play('sabot_reader');
  }
}

/** Most men the analyser follows down one line. */
export const LINE_MAX = 8;
/** Most weak points of machines it marks at once. */
export const WEAK_MAX = 8;

export interface AnalyserView {
  /** The first man under the point, or null. */
  man: EnemyInstance | null;
  /** Metres to whatever is there, 0 for nothing. */
  range: number;
  /** Metres of wall before him. */
  cover: number;
  /** m/s he moves at. */
  speed: number;
  /** Darts to put him down, to the head and to the body, and whether the point is on his head. */
  head: number;
  body: number;
  onHead: boolean;
  /** Men one dart takes along this line, nearest first. */
  line: number;
  readonly men: (EnemyInstance | null)[];
  /** A machine under the point, or null. */
  machine: VehicleReading | null;
  /** The weak points of every armoured machine out there. */
  weak: number;
  readonly points: WeakPoint[];
}

/** Darts to put `health` down at one place. Plates do not count: the dart ignores them. */
export function dartsFor(health: number, def: Pick<WeaponDef, 'damage' | 'headshotMult' | 'bossDamage'>, head: boolean, boss: boolean, mult = 1): number {
  const one = (boss && def.bossDamage ? def.bossDamage : def.damage) * (head ? def.headshotMult : 1) * mult;
  return Math.max(1, Math.ceil(health / Math.max(one, 1)));
}

/**
 * The analyser (`sabotLong`): reads the line of the shot. Who is there, what he can take, and how many men stand on it for one dart to go
 * through; and on a machine, where it is weak and how many darts that takes.
 */
export class Analyser {
  readonly view: AnalyserView = {
    man: null, range: 0, cover: 0, speed: 0, head: 1, body: 1, onHead: false, line: 0, men: new Array<EnemyInstance | null>(LINE_MAX).fill(null),
    machine: null, weak: 0, points: Array.from({ length: WEAK_MAX }, () => ({ position: new THREE.Vector3(), darts: 1, label: '' })),
  };
  private wait = 0;

  constructor(private readonly ctx: Ctx) {}

  update(on: boolean, def: WeaponDef, mult: number, dt: number): void {
    if (!on) {
      this.wait = 0;
      const v = this.view;
      v.man = v.machine = null;
      v.line = v.weak = v.range = 0;
      return;
    }
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 0.08;
    this.look(def, mult);
  }

  private look(def: WeaponDef, mult: number): void {
    const c = this.ctx;
    const v = this.view;
    const { eye, forward } = c.player;
    const wall: RayHit | null = c.physics.raycast(eye, forward, 800, CG.World);
    const hits = c.enemies.raycastAll(eye, forward, 800, LINE_MAX, true, true) ?? [];
    v.man = null;
    v.line = 0;
    v.cover = 0;
    v.range = wall ? wall.distance : 0;
    // Each body costs the dart a little of what it has, as each wall does.
    let spent = 0;
    for (const h of hits) {
      if (v.line >= LINE_MAX) break;
      if (!reaches(c, { penetration: def.penetration - spent, bodyCost: def.bodyCost }, eye, forward, h.distance)) break;
      if (v.line === 0) {
        v.man = h.enemy;
        v.range = h.distance;
        v.cover = through;
        v.speed = Math.hypot(h.enemy.velocity.x, h.enemy.velocity.z);
        v.onHead = h.region === 'head';
        v.head = dartsFor(h.enemy.health, def, true, h.enemy.isBoss, mult);
        v.body = dartsFor(h.enemy.health, def, false, h.enemy.isBoss, mult);
      }
      v.men[v.line++] = h.enemy;
      spent += def.bodyCost ?? PENETRATION.body;
      if (spent >= def.penetration) break;
    }
    const machines = c.enemies.vehicles;
    v.machine = !v.man && wall ? machines?.reading?.(wall.collider) ?? null : null;
    v.weak = machines?.weakPoints?.(v.points) ?? 0;
  }
}

/** Where a seeking dart would go now, for the line drawn in the glass (`sabotFins`; ui/hud/sabotScope.ts `SeekLine`). */
export class SeekPreview {
  readonly route: Route = makeRoute();
  private wait = 0;

  constructor(private readonly ctx: Ctx, private readonly headOf: (e: EnemyInstance, out: THREE.Vector3) => THREE.Vector3) {
    this.route.count = 0;
  }

  update(on: boolean, def: WeaponDef, dt: number): void {
    const r = this.route;
    if (!on || !def.fins) {
      r.count = 0;
      this.wait = 0;
      return;
    }
    this.wait -= dt;
    if (this.wait > 0) {
      // Between looks the men still walk: the line stays on their heads.
      for (let i = 1; i < r.count; i++) if (r.men[i]?.alive) this.headOf(r.men[i]!, r.at[i]!);
      return;
    }
    this.wait = 0.05;
    const c = this.ctx;
    const { eye, forward } = c.player;
    const h = c.enemies.raycast(eye, forward, 250, true, true);
    if (!h || !h.enemy.alive || !reaches(c, def, eye, forward, h.distance)) {
      r.count = 0;
      return;
    }
    planRoute(c, this.headOf, def.fins, eye, forward, h.enemy, h.point, r);
  }
}
