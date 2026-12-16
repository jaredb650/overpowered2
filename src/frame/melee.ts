import type { Ctx } from '../core/contracts';
import { Vector3, type Group } from 'three';
import { StrikePose, ease } from './strike';
import { FRAME } from './data';

const up = new Vector3(0, 1, 0), down = new Vector3(0, -1, 0);
const lateral = new Vector3();
const beats = [
  { contact: 0.132, recovery: 0.46, label: 'LEFT HOOK' },
  { contact: 0.145, recovery: 0.49, label: 'RIGHT CROSS' },
  { contact: 0.215, recovery: FRAME.backhand.every, label: 'HAMMER' },
] as const;
const kickBeat = { contact: 0.16, recovery: 0.65, label: 'BOOST KICK' };
export type MeleeEvent = 'start' | 'impact' | 'kick' | 'kickImpact' | null;

/** A shared visual clock for the pilot and co-op replica. Only the pilot resolves collisions. */
export class FrameMelee {
  index: 0 | 1 | 2 = 0;
  private age = Infinity;
  private queued = false;
  private next: 0 | 1 | 2 = 0;
  private kick = false;
  readonly stance = new StrikePose();
  get kicking(): boolean { return this.kick && this.active; }
  private get beat() { return this.kick ? kickBeat : beats[this.index]; }
  landed = false;

  get heavy(): boolean { return this.index === 2; }
  get side(): number { return this.index === 1 ? 1 : -1; }
  get active(): boolean { return this.age < this.beat.recovery; }
  get label(): string {
    return this.active ? this.beat.label : '';
  }

  reset(): void {
    this.age = Infinity;
    this.next = 0;
    this.queued = this.landed = false;
    this.kick = false;
    this.stance.clear();
  }

  startKick(): void {
    this.reset();
    this.kick = true;
    this.age = 0;
  }

  start(index: number): void {
    this.kick = false;
    this.index = index === 1 || index === 2 ? index : 0;
    this.age = 0;
    this.queued = this.landed = false;
    this.next = this.index === 2 ? 0 : this.index === 0 ? 1 : 2;
  }

  /** Queue at most one deliberate tap. Holding chains until release, without queuing a phantom last hit. */
  step(dt: number, pressed = false, held = false, boosting = false): MeleeEvent {
    this.stance.clear();
    const beat = this.beat;
    const before = this.age;
    this.age += dt;
    if (this.kick && before < beat.contact && this.age >= beat.contact) return 'kickImpact';
    if (pressed && beat.recovery - this.age <= 0.22) this.queued = true;
    if (before < beat.contact && this.age >= beat.contact) return 'impact';
    if (this.active || (!this.queued && !held)) return null;
    if (boosting) {
      if (!pressed && !this.queued) return null;
      this.startKick();
      return 'kick';
    }
    this.start(this.age > beat.recovery + 0.48 ? 0 : this.next);
    return 'start';
  }

  trail(ctx: Ctx, at: Vector3, yaw: number): void {
    lateral.set(Math.cos(yaw) * this.side, 0, -Math.sin(yaw) * this.side);
    const normal = this.heavy ? lateral : this.side === 1 ? up : down;
    ctx.fx.slash(at, normal, this.heavy ? up : lateral, FRAME.backhand.arc, FRAME.backhand.reach, this.heavy ? 'finisher' : 'sweep');
    ctx.audio.play('frame_dive', { position: at, pitch: this.heavy ? 0.93 : 1.07, volume: 0.59 });
  }

  /** Layer over this tick's fresh aim. Never feed the animation into the gun tracking or shot solution. */
  pose(torso: Group, left: Group, right: Group, yaw: number, inside = false): void {
    const pose = this.stance;
    if (!this.active) {
      pose.apply(torso, left, right, yaw, inside);
      return;
    }
    const { contact, recovery } = this.beat;
    const t = this.age;
    const load = ease(t / (contact * 0.54));
    const fire = ease((t / contact - 0.57) / 0.43);
    const after = t - contact;
    if (this.kick) {
      // Catch the recoil with the opposite shoulder. Chamber again before the pad drops.
      const retract = ease((after - (this.landed ? 0.095 : 0.135)) / 0.15);
      const knee = load * (1 - fire) + 0.69 * retract * (1 - ease((after - 0.22) / 0.13));
      const recoil = this.landed ? ease(after / 0.055) * (1 - ease((after - 0.055) / 0.12)) : 0;
      const boot = fire * (1 - retract) * (1 - recoil * 0.12);
      const plant = ease((after - 0.24) / 0.09) * (1 - ease((after - 0.33) / 0.16));
      pose.kick(knee, boot, recoil, plant);
      pose.apply(torso, left, right, yaw);
      left.rotation.x += 0.38 * knee - 0.24 * boot;
      left.rotation.y += -0.39 * knee + 0.84 * boot;
      right.rotation.x += -0.32 * knee + 0.48 * boot;
      right.rotation.y += -0.48 * knee - 0.63 * boot;
      return;
    }
    const heavy = this.heavy, hook = this.index === 0;
    const settle = 1 - ease((after - 0.09) / (recovery - contact - 0.09));
    const cock = load * (1 - fire);
    const drive = fire * settle;
    const through = ease(after / (heavy ? 0.13 : 0.1)) * settle * (this.landed ? 0.2 : 1);
    const sign = this.side;
    pose.punch(sign, heavy, cock, drive, through, ease(t / contact) * settle + cock * 0.42);
    pose.apply(torso, left, right, yaw);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (let side = -1; side <= 1; side += 2) {
      const arm = side < 0 ? left : right;
      const attack = heavy || sign === side;
      const forward = attack ? (hook ? 0.48 : 0.87) * drive - 0.33 * cock : -0.32 * drive;
      const across = attack ? -side * ((heavy ? 0.31 : 0.44) * drive - 0.21 * cock) : 0;
      arm.position.x += c * across - s * forward;
      arm.position.z -= s * across + c * forward;
      if (inside && attack) {
        // Bias the arc over the dash. The gun has already fired from its tracked pose.
        arm.position.y += (heavy ? 0.97 : 0.82) * drive + 0.22 * cock;
        arm.rotation.x += (heavy ? 0.31 : 0.21) * drive;
      }
      if (heavy) {
        arm.position.y += 0.52 * cock - 0.26 * drive;
        arm.rotation.x += 1.04 * cock - 0.53 * drive - 0.32 * through;
        arm.rotation.y += side * (0.23 * drive - 0.19 * cock);
      } else if (attack) {
        arm.rotation.y += side * (hook ? -0.94 * cock + 0.42 * drive + 0.81 * through : -0.22 * cock + 0.23 * drive);
        arm.rotation.x += (hook ? -0.28 : 0.17) * cock - 0.28 * drive + (hook ? 0.41 : -0.09) * through;
      } else {
        arm.rotation.x += 0.28 * cock - 0.31 * drive;
        arm.rotation.y += side * (0.27 * cock - 0.49 * drive);
      }
    }
  }
}
