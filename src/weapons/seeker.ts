/**
 * The seeking dart (`sabotFins`): where it will go, and going there.
 *
 * `planRoute` is the one answer to "which heads, in what order": the line drawn in the scope, the shot and the bullet camera all ask it, so
 * what the player is shown is what the dart does. `routePoint` bends one smooth path through them. `SeekerFlight` is a dart on its way: it
 * strikes each head when it gets there, a twentieth of a second apart, or at the camera's own pace when that rides along
 * (player/bulletDirector.ts `guide`).
 */
import * as THREE from 'three';
import { CG, type Ctx } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { finScore, type FinsSpec } from './sabot';

/** The aimed man and three more. */
export const ROUTE_MAX = 6;
/** Seconds between two heads when nobody is riding along: enough to hear them go one by one. */
export const HOP = 0.055;

export interface Route {
  /** Men on it, the aimed one first. */
  count: number;
  readonly men: (EnemyInstance | null)[];
  /** Where it meets each. */
  readonly at: THREE.Vector3[];
  /** The way it was flying when it met the first. */
  readonly dir: THREE.Vector3;
  /** Where it was fired from. */
  readonly from: THREE.Vector3;
}

export const makeRoute = (): Route => ({
  count: 0, men: new Array<EnemyInstance | null>(ROUTE_MAX).fill(null), at: Array.from({ length: ROUTE_MAX }, () => new THREE.Vector3()),
  dir: new THREE.Vector3(), from: new THREE.Vector3(),
});

/** Men looked at for one path, nearest first. */
const NEAR_MAX = 10;
const _rel = new THREE.Vector3();
const _found: EnemyInstance[] = [];
const near: { e: EnemyInstance | null; head: THREE.Vector3; off: number; along: number; used: boolean }[] =
  Array.from({ length: NEAR_MAX }, () => ({ e: null, head: new THREE.Vector3(), off: 0, along: 0, used: false }));
/** 0 not looked yet, 1 open, 2 a wall between: from the first man (row 0) or a near one (row i + 1) to a near one. */
const open = new Uint8Array((NEAR_MAX + 1) * NEAR_MAX);
const ways = Array.from({ length: ROUTE_MAX + 1 }, () => new THREE.Vector3());
const path = new Int8Array(ROUTE_MAX);
const best = { count: 0, score: 0, path: new Int8Array(ROUTE_MAX) };

/** Tries every way on from here, and keeps the one through the most heads; of those, the easiest. */
function search(ctx: Ctx, spec: FinsSpec, from: THREE.Vector3, row: number, depth: number, score: number, n: number): void {
  if (depth > best.count || (depth === best.count && score > best.score)) {
    best.count = depth;
    best.score = score;
    best.path.set(path);
  }
  if (depth >= spec.turns || depth >= ROUTE_MAX - 1) return;
  const to = ways[depth + 1]!;
  for (let i = 0; i < n; i++) {
    const m = near[i]!;
    if (m.used) continue;
    const gap = from.distanceTo(m.head);
    if (gap < 0.2) continue;
    to.subVectors(m.head, from).divideScalar(gap);
    const s = finScore(spec, gap, to.dot(ways[depth]!), m.off, m.along);
    if (s <= 0) continue;
    const k = row * NEAR_MAX + i;
    if (open[k] === 0) open[k] = ctx.physics.raycast(from, to, gap, CG.World) ? 2 : 1;
    if (open[k] === 2) continue;
    m.used = true;
    path[depth] = i;
    search(ctx, spec, m.head, i + 1, depth + 1, score + s, n);
    m.used = false;
  }
}

/** Fills `out` with the men a dart takes that meets `first` at `point`, flying along `dir` from `from`: as many heads as it can thread. */
export function planRoute(
  ctx: Ctx, headOf: (e: EnemyInstance, out: THREE.Vector3) => THREE.Vector3, spec: FinsSpec,
  from: THREE.Vector3, dir: THREE.Vector3, first: EnemyInstance, point: THREE.Vector3, out: Route,
): Route {
  out.men.fill(null);
  out.count = 1;
  out.men[0] = first;
  out.at[0]!.copy(point);
  out.dir.copy(dir).normalize();
  out.from.copy(from);
  const all = ctx.enemies.query(point, spec.gap * spec.turns + 1.5, _found) || 0;
  let n = 0;
  for (let i = 0; i < all && n < NEAR_MAX; i++) {
    const e = _found[i]!;
    if (!e.alive || e.scriptedNpc || e === first) continue;
    const m = near[n]!;
    headOf(e, m.head);
    _rel.subVectors(m.head, from);
    m.along = _rel.dot(out.dir);
    m.off = Math.sqrt(Math.max(0, _rel.lengthSq() - m.along * m.along));
    if (m.off > Math.max(spec.off, m.along * spec.cone)) continue;
    m.e = e;
    m.used = false;
    n++;
  }
  open.fill(0);
  best.count = 0;
  best.score = 0;
  ways[0]!.copy(out.dir);
  search(ctx, spec, out.at[0]!, 0, 0, 0, n);
  for (let i = 0; i < best.count; i++) {
    const m = near[best.path[i]!]!;
    out.men[out.count] = m.e;
    out.at[out.count++]!.copy(m.head);
  }
  for (const m of near) m.e = null;
  _found.length = 0;
  return out;
}

const _t0 = new THREE.Vector3();
const _t1 = new THREE.Vector3();

/** The way the path runs through its `i`th man: in along the shot, then from the last to the next. */
function tangent(r: Route, i: number, out: THREE.Vector3): THREE.Vector3 {
  if (i <= 0) return out.copy(r.dir);
  const next = Math.min(i + 1, r.count - 1);
  return out.subVectors(r.at[next]!, r.at[i - 1]!).normalize();
}

/** The point `k` (0 to 1) of the way from the path's `i`th man to the next: a smooth bend, straight up to the first. */
export function routePoint(r: Route, i: number, k: number, out: THREE.Vector3, way?: THREE.Vector3): THREE.Vector3 {
  const a = r.at[i]!, b = r.at[Math.min(i + 1, r.count - 1)]!;
  if (i >= r.count - 1) {
    // Past the last it flies on as it was going.
    tangent(r, i, _t0);
    way?.copy(_t0);
    return out.copy(a).addScaledVector(_t0, k);
  }
  const span = a.distanceTo(b);
  tangent(r, i, _t0).multiplyScalar(span);
  tangent(r, i + 1, _t1).multiplyScalar(span);
  const k2 = k * k, k3 = k2 * k;
  if (way) {
    way.copy(a).multiplyScalar(6 * k2 - 6 * k).addScaledVector(_t0, 3 * k2 - 4 * k + 1).addScaledVector(b, -6 * k2 + 6 * k).addScaledVector(_t1, 3 * k2 - 2 * k).normalize();
  }
  return out.copy(a).multiplyScalar(2 * k3 - 3 * k2 + 1).addScaledVector(_t0, k3 - 2 * k2 + k).addScaledVector(b, -2 * k3 + 3 * k2).addScaledVector(_t1, k3 - k2);
}

/** What a flight asks of combat. */
export interface SeekerHost {
  headOf(e: EnemyInstance, out: THREE.Vector3): THREE.Vector3;
  /** The dart meets the route's `i`th man, `share` of its damage left. */
  seekerHit(r: Route, i: number, point: THREE.Vector3, dir: THREE.Vector3, share: number): void;
  /** It has passed the last: on to whatever is behind him. */
  seekerEnd(r: Route, from: THREE.Vector3, dir: THREE.Vector3): void;
  /** One bend of it, drawn. */
  seekerTrace(from: THREE.Vector3, to: THREE.Vector3): void;
}

/** One dart steering through its route. One at a time: a second shot finishes the first at once. */
export class SeekerFlight {
  live = false;
  /** The bullet camera has it: it moves by `fly`, not by the world's clock. */
  guided = false;
  readonly route = makeRoute();
  /** The man it met last; -1 before the first. */
  met = -1;
  readonly at = new THREE.Vector3();
  readonly way = new THREE.Vector3();
  private clock = 0;
  private keep = 1;
  private readonly prev = new THREE.Vector3();

  constructor(private readonly host: SeekerHost) {}

  /** `met` 0 for a dart that has already struck its first man. */
  launch(r: Route, keep: number, met: -1 | 0, guided: boolean): void {
    this.finish();
    const to = this.route;
    to.count = r.count;
    to.dir.copy(r.dir);
    to.from.copy(r.from);
    for (let i = 0; i < r.count; i++) {
      to.men[i] = r.men[i]!;
      to.at[i]!.copy(r.at[i]!);
    }
    this.keep = keep;
    this.met = met;
    this.clock = 0;
    this.guided = guided;
    this.live = true;
    this.at.copy(met < 0 ? to.from : to.at[0]!);
    this.way.copy(to.dir);
  }

  /** The world's clock, when nobody rides along. */
  update(dt: number): void {
    if (!this.live || this.guided || dt <= 0) return;
    this.clock += dt;
    while (this.live && this.clock >= HOP) {
      this.clock -= HOP;
      this.next();
    }
  }

  /** The camera's: on the leg to man `met + 1`, `k` of the way there. At 1 it strikes him. */
  fly(k: number): void {
    if (!this.live) return;
    const r = this.route;
    this.aim(this.met + 1);
    if (this.met < 0) {
      this.at.lerpVectors(r.from, r.at[0]!, k);
      this.way.copy(r.dir);
    } else if (this.met < r.count - 1) routePoint(r, this.met, k, this.at, this.way);
    if (k >= 1) this.next();
  }

  /** Whatever is left of it, at once: the camera was dismissed, or the next dart is away. */
  finish(): void {
    for (let i = 0; this.live && i <= ROUTE_MAX; i++) this.next();
    this.live = false;
  }

  drop(): void {
    this.live = false;
    this.route.men.fill(null);
  }

  /** His head is where it is now, not where it was when the shot was planned. */
  private aim(i: number): void {
    const e = this.route.men[i];
    if (i > 0 && i < this.route.count && e?.alive) this.host.headOf(e, this.route.at[i]!);
  }

  private next(): void {
    const r = this.route;
    const i = this.met + 1;
    if (i >= r.count) {
      this.live = false;
      return;
    }
    this.aim(i);
    if (i > 0 && !this.guided) {
      // The bend itself, in a few straight pieces.
      this.prev.copy(r.at[i - 1]!);
      for (let k = 1; k <= 4; k++) {
        routePoint(r, i - 1, k / 4, this.at);
        this.host.seekerTrace(this.prev, this.at);
        this.prev.copy(this.at);
      }
    }
    if (i > 0) routePoint(r, i - 1, 1, this.at, this.way);
    else { this.at.copy(r.at[0]!); this.way.copy(r.dir); }
    this.met = i;
    this.host.seekerHit(r, i, this.at, this.way, this.keep ** i);
    if (i === r.count - 1) {
      this.host.seekerEnd(r, this.at, this.way);
      if (!this.guided) this.live = false;
    }
  }
}
