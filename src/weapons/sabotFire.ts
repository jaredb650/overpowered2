/** What the Sabot's mods do in the world: the accelerator's wake and the wall reader. The numbers are weapons/sabot.ts. */
import * as THREE from 'three';
import { CG, type Ctx } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import type { WeaponDef } from './data';
import { loadBudget, makeBudget, passWall } from './penetration';
import { SABOT_READER, besidePath, type DartWake } from './sabot';

const _mid = new THREE.Vector3();
const _on = new THREE.Vector3();
const _way = new THREE.Vector3();
const _side = { t: 0, d: 0 };

/**
 * The air beside an accelerated dart's path from `from` to `to`: every living man within `w.radius` of it, whom it did not strike and who
 * has nothing between him and it, goes down away from it; one who cannot be put down is dazed. Alone or the host only: a guest's is given
 * by the host's watcher (weapons/watch.ts). Returns how many.
 */
export function dartWake(c: Ctx, from: THREE.Vector3, to: THREE.Vector3, w: DartWake, found: EnemyInstance[]): number {
  const length = from.distanceTo(to);
  if (length < 1) return 0;
  const n = c.enemies.query(_mid.addVectors(from, to).multiplyScalar(0.5), length * 0.5 + w.radius + 1, found) || 0;
  let hit = 0;
  for (let i = 0; i < n; i++) {
    const e = found[i]!;
    if (!e.alive || e.isBoss || e.machine || e.scriptedNpc) continue;
    besidePath(from.x, from.y, from.z, to.x, to.y, to.z, e.center.x, e.center.y, e.center.z, _side);
    if (_side.t <= 0 || _side.t >= 1 || _side.d > w.radius || _side.d < w.struck) continue;
    _on.lerpVectors(from, to, _side.t);
    _way.subVectors(e.center, _on);
    const d = _way.length();
    if (d < 1e-3) continue;
    _way.multiplyScalar(1 / d);
    if (c.physics.raycast(_on, _way, d, CG.World)) continue;
    // Away from the path, and along it a little: he is dragged after the dart as he goes over.
    _way.y = 0;
    _way.addScaledVector(_mid.subVectors(to, from).setY(0).normalize(), 0.45).normalize();
    if (!c.enemies.knockdown?.(e, _way, w.speed)) c.enemies.afflict(e, 'daze', w.daze);
    hit++;
  }
  return hit;
}

/** What the wall reader says about whatever is under the crosshair. */
export interface ReaderView {
  /** Nothing there, a man in the open, a man the dart reaches through cover, a man it does not. */
  state: 'none' | 'open' | 'through' | 'stops';
  /** Metres of wall in the way. */
  cover: number;
  /** Men lit behind cover now. */
  lit: number;
}

const LIT = '#ffab45';
const SAFE = '#5b7f93';

/** The wall reader (`WeaponDef.reader`): while its glass is up, men are drawn through the walls, amber if a dart gets to them, slate if not. */
export class WallReader {
  readonly view: ReaderView = { state: 'none', cover: 0, lit: 0 };
  private readonly budget = makeBudget();
  private readonly found: EnemyInstance[] = [];
  private readonly reach: THREE.Object3D[] = [];
  private readonly stop: THREE.Object3D[] = [];
  private readonly at = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly exit = new THREE.Vector3();
  private wait = 0;
  private cover = 0;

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
    // One rendered frame each, so they are asked for every frame.
    if (this.reach.length > 0) c.render.highlight(this.reach, LIT, 0.62, 0.18);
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
      const through = this.gets(def, this.to, d);
      if (this.cover === 0) continue;
      (through ? this.reach : this.stop).push(e.char.mesh);
      if (through) v.lit++;
    }
    const was = v.state;
    const hit = c.enemies.raycast(eye, forward, SABOT_READER.range);
    if (!hit) {
      v.state = 'none';
      v.cover = 0;
    } else {
      const through = this.gets(def, forward, hit.distance);
      v.cover = this.cover;
      v.state = this.cover === 0 ? 'open' : through ? 'through' : 'stops';
    }
    if (v.state === 'through' && was !== 'through') c.audio.play('sabot_reader');
  }

  /** Whether a dart from the eye along `dir` still flies `d` metres on, and in `cover` the wall it went through to get there. */
  private gets(def: WeaponDef, dir: THREE.Vector3, d: number): boolean {
    const c = this.ctx;
    const b = loadBudget(this.budget, def.penetration, def.bodyCost);
    this.at.copy(c.player.eye);
    this.cover = 0;
    let left = d - 0.35;
    for (let i = 0; i < 10 && left > 0; i++) {
      const wall = c.physics.raycast(this.at, dir, left, CG.World);
      if (!wall) return true;
      if (!passWall(c.physics, b, wall, dir, this.exit)) {
        this.cover = Math.max(this.cover, 0.01);
        return false;
      }
      const thick = this.exit.distanceTo(wall.point);
      this.cover += thick;
      left -= wall.distance + thick + 0.02;
      this.at.copy(this.exit).addScaledVector(dir, 0.02);
    }
    return true;
  }
}
