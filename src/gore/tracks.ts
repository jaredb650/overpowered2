/**
 * Blood carried on feet. Whoever steps in wet blood (a pool, a soaked patch, a fresh burst) leaves red prints after it,
 * each fainter than the last, for a dozen steps; a slide through it leaves a long smear. The player's steps come from
 * the stride the footstep sounds use, an enemy's from its animator's foot plants (`Gore.footfall`).
 *
 * A walker has a count of steps and a drying time. A print can give a different walker a few more steps.
 * Every print is one ray out of the blood field's budget and
 * one decal, so a crowd running through a massacre costs a few decals a second.
 */
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import type { BloodField } from './blood';

export const TrackTuning = {
  /** Prints a wet foot leaves before it is dry. */
  steps: 12,
  /** A boot print's quad, m (the sole is 0.9 of it). */
  print: 0.38,
  /** Half the gap between a walker's two feet, m. */
  stance: 0.11,
  /** Metres slid between smears, and the steps of blood each one uses up. */
  slideEvery: 0.7,
  slideCost: 2,
  /** Enemy prints a second, all enemies together. The nearest to the player matter; the rest are noise. */
  perSecond: 14,
  /** An enemy further than this from the player leaves none. */
  reach: 30,
};

/** How faint a print is, 0 (fresh from the pool) to 1 (the last): the share of the blood that is gone. */
export function printFade(left: number, steps = TrackTuning.steps): number {
  return 1 - Math.max(0, Math.min(1, left / steps));
}

interface Walker {
  /** Steps of blood left on the feet. */
  left: number;
  /** Which foot is next: prints alternate. */
  leftFoot: boolean;
  borrowed?: boolean;
  film?: number;
  until?: number;
}

/** What the tracker reads from the player: all of it is on the Player already. */
interface Stepper {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  yaw: number;
  grounded: boolean;
  sliding?: boolean;
  stridePhase?: number;
}

const _at = new THREE.Vector3();
const _dir = new THREE.Vector3();

export class Tracks {
  /** Foot plants disturb loose material even if the boot is dry. */
  onPlant?: (x: number, y: number, z: number) => void;
  private walkers = new WeakMap<object, Walker>();
  private readonly me: Walker = { left: 0, leftFoot: false };
  private lastStride = 0;
  private readonly slideFrom = new THREE.Vector3();
  private readonly wakeFrom = new THREE.Vector3();
  private inWetSlide = false;
  private wasSliding = false;
  /** Enemy prints still allowed this second. */
  private allowance = TrackTuning.perSecond;
  /** Prints and smears laid since the last `clear`. For checks. */
  laid = 0;

  constructor(private readonly ctx: Ctx, private readonly blood: BloodField) {}

  /** Steps of blood left on the player's feet. */
  get playerSteps(): number {
    return this.me.left;
  }

  /** Steps of blood left on a body's feet. */
  stepsOf(who: object): number {
    const walker = this.walkers.get(who);
    if (!walker || (walker.until !== undefined && this.ctx.time.elapsed >= walker.until)) return 0;
    return walker.left;
  }

  private inSpill(x: number, y: number, z: number): boolean {
    return this.blood.wetAt(x, y, z, this.blood.contacts ? 0.08 : undefined);
  }

  private wet(w: Walker, steps: number): void {
    w.left = steps;
    w.borrowed = steps !== TrackTuning.steps;
    if (w.borrowed && this.blood.contacts?.motion) w.film = 0;
    if (this.blood.contacts) w.until = this.ctx.time.elapsed + (w.borrowed ? 4 : 18);
  }

  private soak(w: Walker, who: object, x: number, y: number, z: number): void {
    const wet = this.blood.contacts;
    if (wet?.motion) {
      const held = w.left > 0 && this.ctx.time.elapsed < (w.until ?? 0) ? w.film ?? 0 : 0;
      w.film = wet.sole(who, x, y, z, held);
    }
    this.wet(w, TrackTuning.steps);
  }

  // Emit from the same plant that rippled the surface or left a print.
  // Never test a second point at the centre of the player for the sound.
  private footSound(left: number, inPool: boolean, sliding = false): void {
    if (!Gore4.sound || !this.blood.contacts || left <= 0) return;
    this.ctx.events.emit('player:wetStep', {
      load: left / TrackTuning.steps, left: this.me.leftFoot, inPool, sliding,
    });
  }

  /**
   * A foot came down at (x, y, z), its owner facing along (fx, fz). In wet blood it is wet again; out of it, a wet foot
   * leaves a print and is a step drier. Returns true when a print was laid.
   */
  step(walker: Walker, x: number, y: number, z: number, fx: number, fz: number, who: object = walker): boolean {
    walker.leftFoot = !walker.leftFoot;
    if (this.inSpill(x, y, z)) {
      this.soak(walker, who, x, y, z);
      this.ctx.render.decals.disturbPool?.(x, y, z, fx, fz, false);
      if (walker === this.me) this.footSound(walker.left, true);
      return false;
    }
    if (walker.until !== undefined && this.ctx.time.elapsed >= walker.until) walker.left = 0;
    if (walker.left <= 0) {
      const steps = this.blood.contacts?.boot(who, x, y, z, fx, fz);
      if (steps) {
        this.wet(walker, steps);
        if (walker === this.me) this.footSound(steps, false);
      }
      return false;
    }
    const fade = printFade(walker.left);
    if (walker === this.me) this.footSound(walker.left, false);
    walker.left--;
    _at.set(x, y + 0.2, z);
    _dir.set(fx, 0, fz);
    const owner = this.blood.contacts?.id(who) ?? 0;
    const ink = Math.min(walker.film ?? Infinity, 0.34 * (1 - fade));
    if (walker.film !== undefined) walker.film -= ink;
    this.blood.printAt(_at, _dir, TrackTuning.print, walker.leftFoot, fade, walker.borrowed ? -owner : owner, ink);
    this.laid++;
    return true;
  }

  /** An enemy's foot plant, from its animator. `who` is anything that stands for the body (its character), facing along (fx, fz). */
  footfall(who: object, x: number, y: number, z: number, fx: number, fz: number): void {
    this.onPlant?.(x, y, z);
    let w = this.walkers.get(who);
    if (!w) {
      // Most feet are never wet: a walker is only kept once it has stepped in blood.
      if (!this.inSpill(x, y, z)) {
        const steps = this.blood.contacts?.boot(who, x, y, z, fx, fz);
        if (!steps) return;
        w = { left: 0, leftFoot: true };
        this.wet(w, steps);
        this.walkers.set(who, w);
        return;
      }
      w = { left: 0, leftFoot: false };
      this.walkers.set(who, w);
    }
    if (w.until !== undefined && this.ctx.time.elapsed >= w.until) w.left = 0;
    if (w.left > 0 && !this.inSpill(x, y, z)) {
      const p = this.ctx.player.position;
      if (this.allowance < 1 || (p && Math.hypot(p.x - x, p.z - z) > TrackTuning.reach)) {
        // Too many or too far: the step dries the foot all the same.
        w.leftFoot = !w.leftFoot;
        w.left--;
        return;
      }
      this.allowance--;
    }
    this.step(w, x, y, z, fx, fz, who);
  }

  update(dt: number): void {
    const t = TrackTuning;
    this.allowance = Math.min(t.perSecond, this.allowance + t.perSecond * dt);
    const p = this.ctx.player as unknown as Stepper;
    if (!p?.position) return;
    const me = this.me;
    if (me.until !== undefined && this.ctx.time.elapsed >= me.until) me.left = 0;
    if (this.ctx.world?.objects?.water?.washing === true || this.ctx.world?.objects?.wet?.washing === true) {
      me.left = 0;
      this.wasSliding = false;
      this.inWetSlide = false;
      return;
    }
    const sliding = !!p.sliding && p.grounded;
    if (sliding) {
      if (!this.wasSliding) this.slideFrom.copy(p.position);
      // A slide through blood picks it up along the whole body, and lays it back down as a smear.
      const wet = this.inSpill(p.position.x, p.position.y, p.position.z);
      if (wet) {
        this.soak(me, me, p.position.x, p.position.y, p.position.z);
        if (!this.inWetSlide) this.footSound(me.left, true, true);
        // Leave a moving front across the pool. Don't pulse again when stopped.
        if (!this.inWetSlide || this.wakeFrom.distanceToSquared(p.position) >= 0.25 ** 2) {
          this.wakeFrom.copy(p.position);
          this.ctx.render.decals.disturbPool?.(p.position.x, p.position.y, p.position.z, p.velocity.x, p.velocity.z, true);
        }
      }
      this.inWetSlide = wet;
      const moved = Math.hypot(p.position.x - this.slideFrom.x, p.position.z - this.slideFrom.z);
      if (moved >= t.slideEvery) {
        if (me.left > 0 && !wet) {
          _at.copy(this.slideFrom).lerp(p.position, 0.5);
          this.blood.smear(_at, p.position.x - this.slideFrom.x, p.position.z - this.slideFrom.z, Math.min(moved * 1.5, 1.2), printFade(me.left));
          me.left = Math.max(0, me.left - t.slideCost);
          this.laid++;
        }
        this.slideFrom.copy(p.position);
      }
    } else this.inWetSlide = false;
    this.wasSliding = sliding;
    const stride = Math.floor(p.stridePhase ?? 0);
    if (stride === this.lastStride) return;
    this.lastStride = stride;
    if (!p.grounded || sliding) return;
    // The player faces -Z turned by yaw. The foot that just came down is to one side of that line.
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    const side = me.leftFoot ? t.stance : -t.stance;
    const x = p.position.x - fz * side, z = p.position.z + fx * side;
    this.onPlant?.(x, p.position.y, z);
    this.step(me, x, p.position.y, z, fx, fz);
  }

  clear(): void {
    this.walkers = new WeakMap();
    this.me.left = 0;
    this.me.leftFoot = false;
    this.me.until = undefined;
    this.me.borrowed = false;
    this.me.film = undefined;
    this.lastStride = 0;
    this.wasSliding = false;
    this.inWetSlide = false;
    this.allowance = TrackTuning.perSecond;
    this.laid = 0;
  }
}
