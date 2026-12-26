/**
 * What a Quiver warhead leaves going after the missile is gone: a rain of nails, a storm cloud, a SAM's backdraft, a
 * drill turning in a wall. One fixed pool stepped with the projectiles; a field is a plain function and a handful of numbers,
 * so nothing is allocated once the pool is made. A watcher's fields (co-op) run under `Combat.watching`: seen, heard, harmless.
 */
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import type { MissileTarget, Team } from '../core/gameplay';
import type { Combat } from './Combat';

/** Fields at once, everyone's together. Cut short the oldest field first, keeping scheduled blasts ahead of lingering effects. */
export const MAX_FIELDS = 64;

/** One step of a field. True once it is over. */
export type FieldStep = (ctx: Ctx, combat: Combat, f: QuiverField, dt: number) => boolean;

export interface QuiverField {
  step: FieldStep | null;
  serial: number;
  /** A live SAM charge waiting for its place in a Cordon or Procession. */
  pendingBlast: boolean;
  /** Seconds before the first step. */
  wait: number;
  age: number;
  /** Seconds it lasts, for the ones that last. */
  life: number;
  /** Seconds to its next tick. */
  tick: number;
  /** What is left to do: darts, bolts, puddles. */
  left: number;
  cosmetic: boolean;
  team: Team;
  /** Share of a plain four-tube salvo's worth, and how much wider than a plain missile's it reaches. */
  power: number;
  size: number;
  charge: number;
  /** Free numbers, named by the step that reads them. */
  a: number;
  b: number;
  c: number;
  at: THREE.Vector3;
  dir: THREE.Vector3;
  to: THREE.Vector3;
  target: MissileTarget | null;
}

function makeField(): QuiverField {
  return {
    step: null, serial: 0, pendingBlast: false, wait: 0, age: 0, life: 0, tick: 0, left: 0, cosmetic: false, team: 'player', power: 1, size: 1, charge: 0,
    a: 0, b: 0, c: 0, at: new THREE.Vector3(), dir: new THREE.Vector3(), to: new THREE.Vector3(), target: null,
  };
}

export class QuiverFields {
  private readonly pool: QuiverField[] = Array.from({ length: MAX_FIELDS }, makeField);
  private serial = 0;
  /** Fields going now. */
  active = 0;

  constructor(private readonly ctx: Ctx, private readonly combat: Combat) {}

  start(step: FieldStep, at: THREE.Vector3, dir: THREE.Vector3, cosmetic: boolean, team: Team): QuiverField {
    let f: QuiverField | null = null;
    let oldest = this.pool[0]!;
    for (let i = 0; i < MAX_FIELDS; i++) {
      const s = this.pool[i]!;
      if (!s.step) { f = s; break; }
      if (s.pendingBlast !== oldest.pendingBlast ? !s.pendingBlast : s.serial < oldest.serial) oldest = s;
    }
    if (f) this.active++;
    else f = oldest;
    f.step = step;
    f.pendingBlast = false;
    f.serial = ++this.serial;
    f.wait = f.age = f.life = f.tick = f.left = f.charge = f.a = f.b = f.c = 0;
    f.power = f.size = 1;
    f.cosmetic = cosmetic;
    f.team = team;
    f.at.copy(at);
    f.dir.copy(dir);
    f.to.set(0, 0, 0);
    f.target = null;
    return f;
  }

  update(dt: number): void {
    if (this.active === 0 || dt <= 0) return;
    // A field started by another's last step waits for the next frame.
    const last = this.serial;
    for (let i = 0; i < MAX_FIELDS; i++) {
      const f = this.pool[i]!;
      if (!f.step || f.serial > last) continue;
      if (f.wait > 0) {
        f.wait -= dt;
        if (f.wait > 0) continue;
      }
      f.age += dt;
      const serial = f.serial;
      if (f.cosmetic) this.combat.watching++;
      let over = false;
      try {
        over = f.step(this.ctx, this.combat, f, dt);
      } finally {
        if (f.cosmetic) this.combat.watching--;
      }
      // Its own step may have started others and, with the pool full, taken this very slot for one.
      if (over && f.serial === serial) this.end(f);
    }
  }

  private end(f: QuiverField): void {
    f.step = null;
    f.target = null;
    this.active--;
  }

  clear(): void {
    for (const f of this.pool) {
      f.step = null;
      f.target = null;
    }
    this.active = 0;
  }
}
