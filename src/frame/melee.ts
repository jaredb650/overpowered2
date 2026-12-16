import type { Ctx } from '../core/contracts';
import { Vector3, type Group } from 'three';
import { clamp } from '../core/math';
import { FRAME } from './data';

const up = new Vector3(0, 1, 0), down = new Vector3(0, -1, 0);
const lateral = new Vector3();
const beats = [
  { contact: 0.132, recovery: 0.46, label: 'LEFT HOOK' },
  { contact: 0.145, recovery: 0.49, label: 'RIGHT CROSS' },
  { contact: 0.215, recovery: FRAME.backhand.every, label: 'HAMMER' },
] as const;
const ease = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };

/** A shared visual clock for the pilot and co-op replica. Only the pilot resolves collisions. */
export class FrameMelee {
  index: 0 | 1 | 2 = 0;
  private age = Infinity;
  private queued = false;
  private next: 0 | 1 | 2 = 0;
  private kickLock = 0;
  landed = false;

  get heavy(): boolean { return this.index === 2; }
  get side(): number { return this.index === 1 ? 1 : -1; }
  get active(): boolean { return this.age < beats[this.index].recovery; }
  get label(): string {
    return this.active ? beats[this.index].label : '';
  }

  reset(): void {
    this.age = Infinity;
    this.next = 0;
    this.queued = this.landed = false;
    this.kickLock = 0;
  }

  start(index: number): void {
    this.index = index === 1 || index === 2 ? index : 0;
    this.age = 0;
    this.queued = this.landed = false;
    this.next = this.index === 2 ? 0 : this.index === 0 ? 1 : 2;
  }

  /** Queue at most one deliberate tap. Holding chains until release, without queuing a phantom last hit. */
  step(dt: number, pressed = false, held = false, boosting = false): 'start' | 'impact' | 'kick' | null {
    const beat = beats[this.index];
    const before = this.age;
    this.age += dt;
    this.kickLock = Math.max(0, this.kickLock - dt);
    if (this.kickLock > 0) return null;
    if (pressed && beat.recovery - this.age <= 0.22) this.queued = true;
    if (before < beat.contact && this.age >= beat.contact) return 'impact';
    if (this.active || (!this.queued && !held)) return null;
    if (boosting) {
      if (!pressed && !this.queued) return null;
      this.reset();
      this.kickLock = 0.65;
      return 'kick';
    }
    this.start(this.age > beat.recovery + 0.48 ? 0 : this.next);
    return 'start';
  }

  trail(ctx: Ctx, at: Vector3, yaw: number): void {
    lateral.set(Math.cos(yaw) * this.side, 0, -Math.sin(yaw) * this.side);
    const normal = this.heavy ? lateral : this.side === 1 ? up : down;
    ctx.fx.slash(at, normal, this.heavy ? up : lateral, FRAME.backhand.arc, FRAME.backhand.reach, this.heavy ? 'finisher' : 'sweep');
    ctx.audio.play('enemy_swing', { position: at, pitch: this.heavy ? 0.38 : 0.55, volume: 0.86 });
  }

  /** Layer over this tick's fresh aim. Never feed the animation into the gun tracking or shot solution. */
  pose(torso: Group, left: Group, right: Group, yaw: number): void {
    if (!this.active) return;
    const { contact, recovery } = beats[this.index];
    const t = this.age;
    const load = ease(t / (contact * 0.58));
    const strike = ease((t - contact * 0.57) / (contact * 0.43));
    const through = ease((t - contact) / 0.105) * (this.landed ? 0.26 : 1);
    const settle = 1 - ease((t - contact - 0.085) / (recovery - contact - 0.085));
    const cock = load * (1 - strike);
    const drive = strike * settle;
    const sign = this.side;
    const twist = this.heavy ? 0 : sign * (-0.22 * cock + (0.17 + through * 0.15) * drive);
    torso.rotation.y += twist;
    torso.rotation.x += (this.heavy ? 0.27 : 0.085) * (cock - drive);
    torso.position.y += (this.heavy ? 0.31 : 0.09) * (cock - drive);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const side of [-1, 1]) {
      const arm = side < 0 ? left : right;
      const attack = this.heavy || sign === side;
      const forward = attack ? 0.96 * drive - 0.39 * cock : 0.17 * cock - 0.42 * drive;
      const across = attack ? -side * ((this.heavy ? 0.32 : 0.62) * drive - 0.2 * cock) : 0;
      arm.position.x += c * across - s * forward;
      arm.position.z -= s * across + c * forward;
      arm.position.y += attack ? (this.heavy ? 0.74 : 0.39) * cock + (this.heavy ? -0.16 : 0.22) * drive : 0;
      arm.rotation.y += side * (this.heavy ? 0.15 * drive : attack ? -0.46 * cock + (0.43 + 0.54 * through) * drive : 0.15 * drive);
      arm.rotation.x += attack ? (this.heavy ? 0.83 : 0.16) * cock - (this.heavy ? 0.41 + 0.32 * through : 0.055) * drive : 0.16 * drive;
      arm.rotation.z += side * (attack ? -0.3 * cock + 0.4 * drive : -0.14 * drive);
    }
  }
}
