/**
 * Nobody stands on nothing. The soldiers' own movement looks for floor only when they take a step, so a man holding still on a tower deck
 * stayed in mid-air when the deck was shot out from under him. This watches everyone up off the ground: no floor twice running and he
 * goes over and falls, and lands as hard as the drop.
 */
import * as THREE from 'three';
import { CG, type Ctx } from '../../core/contracts';
import type { EnemyInstance } from '../../core/gameplay';
import type { Enemy } from '../../enemies/Enemy';

const EVERY = 0.16;
/** Below this he is on the ground, or in a cave under it, where nothing can be shot out from under him. */
const OFF_THE_GROUND = 0.9;
/** How far under his feet still counts as floor: a stair's edge, a deck that has sagged. */
const REACH = 0.55;
/** Damage a metre of drop does. A storey hurts and floors a man; two kill most of them. */
const PER_METRE = 24;
const GRAVITY = 22;
const MAX_FALLS = 12;

interface Fall {
  e: Enemy;
  uid: number;
  at: number;
  damage: number;
}

const _from = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
const _dir = new THREE.Vector3();

export class Footing {
  /** Men dropped this run, for a test. */
  dropped = 0;
  private readonly missed = new Map<number, number>();
  private readonly falls: Fall[] = [];
  private in = 0;
  private clock = 0;

  constructor(private readonly ctx: Ctx) {}

  update(dt: number): void {
    this.clock += dt;
    this.land();
    this.in -= dt;
    if (this.in > 0) return;
    this.in = EVERY;
    const { enemies, physics } = this.ctx;
    if (!enemies?.alive || typeof physics?.raycast !== 'function') return;
    for (const body of enemies.alive as readonly EnemyInstance[]) {
      const e = body as Enemy;
      if (!e.alive || e.position.y < OFF_THE_GROUND || e.machine || e.scriptedNpc || e.airborne || e.downed || e.carried || e.pinned || e.entrance !== 'none') {
        if (this.missed.size) this.missed.delete(e.uid);
        continue;
      }
      _from.copy(e.position).y += 0.45;
      if (physics.raycast(_from, _down, 0.45 + REACH, CG.World)) {
        if (this.missed.size) this.missed.delete(e.uid);
        continue;
      }
      const n = (this.missed.get(e.uid) ?? 0) + 1;
      this.missed.set(e.uid, n);
      if (n >= 2) this.drop(e);
    }
  }

  private drop(e: Enemy): void {
    this.missed.delete(e.uid);
    this.dropped++;
    const floor = this.ctx.physics.raycast(_from.copy(e.position), _down, 30, CG.World);
    const height = floor ? floor.distance : 6;
    _dir.set(Math.sin(e.yaw), 0, Math.cos(e.yaw));
    if (this.ctx.enemies.knockdown?.(e, _dir, 1.6) !== true) {
      e.airborne = true;
      e.verticalSpeed = 0;
    }
    if (this.falls.length < MAX_FALLS) this.falls.push({ e, uid: e.uid, at: this.clock + Math.sqrt((2 * height) / GRAVITY), damage: height * PER_METRE });
  }

  private land(): void {
    for (let i = this.falls.length - 1; i >= 0; i--) {
      const f = this.falls[i]!;
      if (this.clock < f.at) continue;
      this.falls.splice(i, 1);
      if (!f.e.alive || f.e.uid !== f.uid) continue;
      this.ctx.enemies.applyDamage(f.e, { amount: f.damage, type: 'crush', point: f.e.center.clone(), dir: _down.clone(), force: 60, source: 'structural_collapse' });
    }
  }

  clear(): void {
    this.missed.clear();
    this.falls.length = 0;
    this.in = 0;
    this.dropped = 0;
  }
}
