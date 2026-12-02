/**
 * Two small registries that decide who and what enemy fire reaches, shared by the enemy AI, the projectile stepper and
 * the blast code. Both hang off `ctx` (`ctx.decoys`, `ctx.shields`) and are made by the brain chips that fill them
 * (`contracts/chipsTactical.ts`), so a build with no chips has neither and every reader treats `undefined` as "none".
 *
 *  - DecoyRegistry: holograms that stand in for the player. An enemy near one perceives, chases, aims at and shoots IT
 *    instead (EnemyManager reads `pick`), enemy bullets and blasts hurt it (`sweep`, `blast`), and ground vehicles pick
 *    it as their quarry. A co-op job that runs a guest's decoy on the host adds a target here (`DecoyChip.spawnAt`).
 *  - ShieldRegistry: one-way walls that stop enemy shots and projectiles from their front (`clip`). The Bulwark chip adds
 *    itself; a host-side wall for a guest is `BulwarkChip.placeAt`.
 */
import * as THREE from 'three';
import type { PlayerSystem } from './contracts';

declare module './contracts' {
  interface Ctx {
    decoys?: DecoyRegistry;
    shields?: ShieldRegistry;
  }
}

/** What the registry needs of one hologram. The chip owns the rest (mesh, timer, Volatile blast). */
export interface DecoyTarget {
  /** Feet. */
  readonly position: THREE.Vector3;
  /** Where enemies aim and look from. */
  readonly eye: THREE.Vector3;
  /** Metres within which enemies take it for the player. */
  readonly radius: number;
  /** Whoever cast it: a player slot or id; null for the local player. A co-op host tells casters apart by this. */
  readonly owner: string | number | null;
  /** The stand-in an enemy holds as `quarry` / `w.ctx.player`. Its `takeDamage` lands on this hologram. */
  readonly proxy: PlayerSystem;
  readonly alive: boolean;
  /** Takes damage; false once spent. */
  hurt(amount: number, from?: THREE.Vector3): void;
}

/** How wide a hologram is to a bullet (the player's own is PLAYER_RADIUS). */
export const DECOY_HIT_RADIUS = 0.55;

const _near = new THREE.Vector3();

export class DecoyRegistry {
  readonly list: DecoyTarget[] = [];

  get count(): number { return this.list.length; }

  add(t: DecoyTarget): void {
    if (!this.list.includes(t)) this.list.push(t);
  }

  remove(t: DecoyTarget): void {
    const i = this.list.indexOf(t);
    if (i >= 0) this.list.splice(i, 1);
  }

  /** True if `p` is one of this registry's stand-ins. */
  has(p: PlayerSystem | null | undefined): boolean {
    if (!p) return false;
    for (let i = 0; i < this.list.length; i++) if (this.list[i]!.proxy === p) return true;
    return false;
  }

  /** The nearest live hologram whose pull reaches `at` (within its own radius, or `within` if given), else null. */
  pickTarget(at: THREE.Vector3, within?: number): DecoyTarget | null {
    let best: DecoyTarget | null = null;
    let bestD = Infinity;
    for (let i = 0; i < this.list.length; i++) {
      const t = this.list[i]!;
      if (!t.alive) continue;
      const r = within ?? t.radius;
      const d = t.position.distanceToSquared(at);
      if (d <= r * r && d < bestD) { bestD = d; best = t; }
    }
    return best;
  }

  /** The stand-in an enemy at `at` should treat as the player, or null. */
  pick(at: THREE.Vector3, within?: number): PlayerSystem | null {
    return this.pickTarget(at, within)?.proxy ?? null;
  }

  /**
   * First hologram a round travelling `from` -> `to` strikes. Writes the fraction along the segment to `out.s` and returns
   * the target, or null.
   */
  sweep(from: THREE.Vector3, to: THREE.Vector3, out: { s: number }): DecoyTarget | null {
    let hit: DecoyTarget | null = null;
    let bestS = Infinity;
    for (let i = 0; i < this.list.length; i++) {
      const t = this.list[i]!;
      if (!t.alive) continue;
      const r = segmentToSegment(from, to, t.position, t.eye);
      if (r.d2 < DECOY_HIT_RADIUS * DECOY_HIT_RADIUS && r.s < bestS) { bestS = r.s; hit = t; }
    }
    if (hit) out.s = bestS;
    return hit;
  }

  /** An enemy blast at `center`: every hologram in `radius` takes `damage` with the usual fall-off. */
  blast(center: THREE.Vector3, radius: number, damage: number): void {
    for (let i = 0; i < this.list.length; i++) {
      const t = this.list[i]!;
      if (!t.alive) continue;
      closest(center, t.position, t.eye, _near);
      const d = _near.distanceTo(center);
      if (d > radius) continue;
      t.hurt(damage * (1 - 0.7 * (d / radius)), center);
    }
  }
}

const _ab = new THREE.Vector3();
const _ap = new THREE.Vector3();

/** Closest point on segment a-b to `p`, written to `out`. */
function closest(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  _ab.subVectors(b, a);
  const len2 = _ab.lengthSq();
  const t = len2 < 1e-9 ? 0 : Math.max(0, Math.min(1, _ap.subVectors(p, a).dot(_ab) / len2));
  return out.copy(a).addScaledVector(_ab, t);
}

const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _res = { s: 0, d2: 0 };

/** Squared distance between segment p0-p1 and segment q0-q1, and how far along p the nearest point is (0..1). */
function segmentToSegment(p0: THREE.Vector3, p1: THREE.Vector3, q0: THREE.Vector3, q1: THREE.Vector3): { s: number; d2: number } {
  _u.subVectors(p1, p0);
  _v.subVectors(q1, q0);
  _w.subVectors(p0, q0);
  const a = _u.dot(_u), b = _u.dot(_v), c = _v.dot(_v), d = _u.dot(_w), e = _v.dot(_w);
  const D = a * c - b * b;
  let sN: number, sD = D, tN: number, tD = D;
  if (D < 1e-9) { sN = 0; sD = 1; tN = e; tD = c; }
  else {
    sN = b * e - c * d;
    tN = a * e - b * d;
    if (sN < 0) { sN = 0; tN = e; tD = c; }
    else if (sN > sD) { sN = sD; tN = e + b; tD = c; }
  }
  if (tN < 0) {
    tN = 0;
    if (-d < 0) sN = 0; else if (-d > a) sN = sD; else { sN = -d; sD = a; }
  } else if (tN > tD) {
    tN = tD;
    if (-d + b < 0) sN = 0; else if (-d + b > a) sN = sD; else { sN = -d + b; sD = a; }
  }
  const sc = Math.abs(sN) < 1e-9 ? 0 : sN / sD;
  const tc = Math.abs(tN) < 1e-9 ? 0 : tN / tD;
  const dx = _w.x + sc * _u.x - tc * _v.x;
  const dy = _w.y + sc * _u.y - tc * _v.y;
  const dz = _w.z + sc * _u.z - tc * _v.z;
  _res.s = sc;
  _res.d2 = dx * dx + dy * dy + dz * dz;
  return _res;
}

/** Something that can swallow an enemy shot from its front. */
export interface ShotShield {
  /**
   * If the segment `from` -> `to` crosses this shield from its front, takes `damage` off it, writes the point where the
   * shot stops (just in front of the face, so a blast there is still on the front side) to `out`, and returns true.
   */
  clip(from: THREE.Vector3, to: THREE.Vector3, damage: number, out: THREE.Vector3): boolean;
}

export class ShieldRegistry {
  readonly list: ShotShield[] = [];

  add(s: ShotShield): void {
    if (!this.list.includes(s)) this.list.push(s);
  }

  remove(s: ShotShield): void {
    const i = this.list.indexOf(s);
    if (i >= 0) this.list.splice(i, 1);
  }

  /** True if an enemy shot along `from` -> `to` was stopped; `out` is where. */
  clip(from: THREE.Vector3, to: THREE.Vector3, damage: number, out: THREE.Vector3): boolean {
    for (let i = 0; i < this.list.length; i++) if (this.list[i]!.clip(from, to, damage, out)) return true;
    return false;
  }
}
