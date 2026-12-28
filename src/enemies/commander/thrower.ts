/**
 * Smoke is thrown by a man (owner, 2026-12-27: "where's the smoke coming from, right?"). He is picked, he pulls the pin, his arm goes
 * back, and only then does the canister leave his hand. Kill him, or knock him off his feet, before that and nothing comes. Red marks
 * ground for the mortars (mortars.ts), grey blinds the high ground or a corner (smoke.ts).
 */
import * as THREE from 'three';
import type { Commander } from './index';
import type { Soldier } from '../outpost/soldier';

/** Seconds from the pin to the canister leaving his hand. */
export const WINDUP = 0.85;
const GRAVITY = 22;
/** Metres a second across the ground, about. */
const SPEED = 13;
/** Seconds after it lands before it is a mark. */
const SETTLE = 0.45;

const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _v = new THREE.Vector3();

export interface Throw {
  s: Soldier;
  readonly at: THREE.Vector3;
  red: boolean;
  /** When it leaves his hand, and then when it is down. */
  goesAt: number;
  landsAt: number;
  gone: boolean;
  landed(at: THREE.Vector3): void;
  failed(): void;
}

export class Thrower {
  readonly throws: Throw[] = [];

  constructor(private readonly c: Commander) {}

  reset(): void {
    this.throws.length = 0;
  }

  /** The nearest ordinary man, between `near` and `far` metres of `at`, with his arms and a clear arc to it. */
  pick(at: THREE.Vector3, near: number, far: number): Soldier | null {
    const { o, w } = this.c;
    let best: Soldier | null = null;
    let bestD = far;
    _to.copy(at);
    _to.y += 1.7;
    for (const s of o.soldiers) {
      const e = s.e;
      if (!s.fighting || !e.alive || s.elite || s.squad.directed || s.state === 'panicked' || s.throwKind || s.patient || s.scramble || s.errand || e.attack || e.downed || e.maim.arms === 0) continue;
      const d = e.position.distanceTo(at);
      if (d < near || d >= bestD) continue;
      _from.copy(e.position);
      _from.y += e.def.eyeHeight + 0.4;
      if (!w.director.clearLine(_from, _to)) continue;
      best = s;
      bestD = d;
    }
    return best;
  }

  start(s: Soldier, at: THREE.Vector3, red: boolean, landed: (at: THREE.Vector3) => void, failed: () => void = () => {}): void {
    const { w } = this.c;
    this.throws.push({ s, at: at.clone(), red, goesAt: w.now + WINDUP, landsAt: 0, gone: false, landed, failed });
    s.e.char.anim.play('throw', 0.62);
    w.ctx.audio.play('grenade_pin', { position: s.e.center, volume: 0.9 });
    if (red) w.telegraphs.glint(s.e.center, 0xff2010, 0.5, WINDUP);
  }

  update(): void {
    const now = this.c.w.now;
    for (let i = this.throws.length - 1; i >= 0; i--) {
      const t = this.throws[i]!;
      if (!t.gone) {
        const { e } = t.s;
        if (!e.alive || !t.s.fighting || e.downed || e.maim.arms === 0) {
          this.throws.splice(i, 1);
          t.failed();
        } else if (now >= t.goesAt) this.release(t, now);
      } else if (now >= t.landsAt) {
        this.throws.splice(i, 1);
        t.landed(t.at);
      }
    }
  }

  private release(t: Throw, now: number): void {
    const { ctx } = this.c.w;
    const { e } = t.s;
    t.gone = true;
    _from.copy(e.center);
    _from.y += 0.55;
    const flight = Math.min(1.7, Math.max(0.6, Math.hypot(t.at.x - _from.x, t.at.z - _from.z) / SPEED));
    _v.set((t.at.x - _from.x) / flight, (t.at.y - _from.y) / flight + 0.5 * GRAVITY * flight, (t.at.z - _from.z) / flight);
    t.landsAt = now + flight + SETTLE;
    const fuse = flight + SETTLE;
    ctx.combat.spawnProjectile({
      origin: _from, velocity: _v, kind: 'grenade', team: 'enemy', damage: 0, source: 'smoke', gravity: -GRAVITY, fuse, lifetime: fuse + 1, trail: t.red ? 'marker' : 'smoke', shooter: e, size: 1.5,
      explosion: { radius: 0.4, damage: 0, kind: 'grenade', scale: 0.2 },
    });
    ctx.audio.play('grenade_throw', { position: e.center, volume: 0.9 });
  }
}
