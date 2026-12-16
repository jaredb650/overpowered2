import { clamp } from '../../core/math';
import { isArmRegion, isLegRegion, type GoreRegion } from '../rig';
import type { ContactProfile } from './impact';

const LIMIT = 1.35;

/**
 * A critically damped follower in three channels. Pressure is positive,
 * side and forward carry the direction through reversals independently.
 * A unit velocity kick peaks at one after 1/rate seconds from rest.
 */
class Link {
  pressure = 0;
  side = 0;
  forward = 0;
  private vp = 0;
  private vs = 0;
  private vf = 0;

  constructor(private readonly rate: number) {}

  kick(amount: number, side: number, forward: number): void {
    const k = this.rate * Math.E;
    this.vp = Math.min(this.vp + k * amount, k * (LIMIT - this.pressure));
    this.vs = clamp(this.vs + k * amount * side, -k * (LIMIT + this.side), k * (LIMIT - this.side));
    this.vf = clamp(this.vf + k * amount * forward, -k * (LIMIT + this.forward), k * (LIMIT - this.forward));
  }

  fromBoth(dt: number, a: Link, b: Link, scale = 1): void {
    this.follow(dt, Math.min(LIMIT, a.pressure + b.pressure * scale),
      clamp(a.side + b.side * scale, -LIMIT, LIMIT), clamp(a.forward + b.forward * scale, -LIMIT, LIMIT));
  }

  /** Implicit midpoint, driven by the displacement of the adjacent joint. */
  follow(dt: number, p = 0, s = 0, f = 0): void {
    const r = this.rate, w = r * dt * 0.5;
    const acc = r * w, inv = 1 / ((1 + w) * (1 + w));
    const vp = (this.vp + acc * (p - this.pressure)) * inv;
    const vs = (this.vs + acc * (s - this.side)) * inv;
    const vf = (this.vf + acc * (f - this.forward)) * inv;
    this.pressure += vp * dt;
    this.side += vs * dt;
    this.forward += vf * dt;
    this.vp = 2 * vp - this.vp;
    this.vs = 2 * vs - this.vs;
    this.vf = 2 * vf - this.vf;
    // A direct contact can meet an incoming pulse on the same joint.
    if (this.pressure > LIMIT) { this.pressure = LIMIT; this.vp = 0; }
    if (Math.abs(this.side) > LIMIT) { this.side = Math.sign(this.side) * LIMIT; this.vs = 0; }
    if (Math.abs(this.forward) > LIMIT) { this.forward = Math.sign(this.forward) * LIMIT; this.vf = 0; }
  }

  clear(): void {
    this.pressure = this.side = this.forward = this.vp = this.vs = this.vf = 0;
  }
}

/** One side can still be unfolding while a new contact compresses the
 * other. Only the delayed weight of the trunk reaches the unstruck arm. */
class LimbPath {
  readonly forearm = new Link(44);
  readonly collar = new Link(40);
  readonly knee = new Link(37);
  readonly ribs = new Link(51);
  readonly elbow = new Link(49);
  readonly wrist = new Link(44);
  readonly palm = new Link(35);

  step(dt: number, down: Link, up: Link): void {
    this.knee.follow(dt);
    this.forearm.follow(dt);
    this.collar.follow(dt, this.forearm.pressure, this.forearm.side, this.forearm.forward);
    this.ribs.follow(dt, this.collar.pressure, this.collar.side, this.collar.forward);
    const { collar, elbow, wrist } = this;
    // A fast fold off this shoulder, then a wider catch as the mass
    // arrives from above or below. A new fold can meet an old catch.
    elbow.follow(dt, Math.min(LIMIT, 0.85 * collar.pressure + 0.52 * down.pressure + up.pressure),
      clamp(0.85 * collar.side + 0.52 * down.side + up.side, -LIMIT, LIMIT),
      clamp(0.85 * collar.forward + 0.52 * down.forward + up.forward, -LIMIT, LIMIT));
    wrist.follow(dt, elbow.pressure, elbow.side, elbow.forward);
    this.palm.follow(dt, wrist.pressure, wrist.side, wrist.forward);
  }

  clear(): void {
    this.forearm.clear(); this.collar.clear(); this.knee.clear(); this.ribs.clear();
    this.elbow.clear(); this.wrist.clear(); this.palm.clear();
  }
}

/**
 * One network per reacting animator. A hit only changes a local velocity.
 * The two paths through the trunk are one-way, so the hips can lead or trail
 * the ribs without either feeding its own movement back into the other.
 */
export class ImpactChain {
  readonly collar = new Link(40);
  readonly chin = new Link(46);
  readonly forearm = new Link(44);
  readonly knee = new Link(37);
  readonly belly = new Link(33);
  readonly ribs = new Link(51);
  readonly hips = new Link(48);
  readonly down = new Link(43);
  readonly up = new Link(43);
  readonly elbow = new Link(49);
  readonly wrist = new Link(44);
  readonly prop = new Link(35);
  readonly left?: LimbPath;
  readonly right?: LimbPath;
  private life = 0;

  constructor(bilateral = true) {
    if (bilateral) {
      this.left = new LimbPath();
      this.right = new LimbPath();
    }
  }

  /** Opposing fore-aft loads on opposite shoulders turn the ribs in
   * the same direction even when their net translation is zero. */
  get ribTurn(): number {
    const { left, right, ribs } = this;
    if (!left || !right) return (0.058 - 0.16 * ribs.forward) * ribs.side;
    return 0.058 * ribs.side + 0.11 * clamp(right.ribs.forward - left.ribs.forward, -LIMIT, LIMIT);
  }

  /** A glancing contact can twist the other way without changing knees. */
  kneeLoad(side: number): number {
    const path = side > 0 ? this.left : this.right;
    return path ? path.knee.pressure : 0.5 * (this.knee.pressure + side * this.knee.side);
  }

  /** The part of the load pushed sideways across the stance. Keep each
   * knee's contribution before the shared pressure hits its ceiling. */
  get kneeTransfer(): number {
    const { left, right } = this;
    if (!left || !right) return 0;
    return 0.5 * ((left.knee.side - left.knee.pressure) + (right.knee.side + right.knee.pressure));
  }

  get active(): boolean { return this.life > 0; }

  push(region: GoreRegion, size: number, side: number, dx: number, dz: number, kind?: ContactProfile['kind']): void {
    const arm = isArmRegion(region), leg = isLegRegion(region);
    const direct = arm || leg ? (region.endsWith('L') ? 1 : -1) : side;
    const scale = kind === 'plate' ? 0.5 : kind === 'crush' || kind === 'explosive' || kind === 'melee' ? 1.22 : 1;
    const amount = Math.min(1.3, scale * size);
    if (!(amount > 0)) return;
    // The side of contact still leads on a glancing blow. A broadside
    // transfers more of its actual direction across the body.
    const across = clamp(direct * (1 - 0.4 * Math.abs(dx)) + dx * 0.55, -1, 1);
    // The mass of the whole body still takes one bounded resultant. Record
    // the load locally too, before saturation or cancellation in the trunk.
    const source = leg ? 'knee' : region === 'abdomen' ? 'belly' : region === 'head' ? 'chin'
      : arm && !region.startsWith('arm') ? 'forearm' : 'collar';
    this[source].kick(amount, across, dz);
    this.life = 0.8;
    if (!this.left || !this.right || source === 'chin' || source === 'belly') return;
    if (arm || leg) {
      const path = direct > 0 ? this.left : this.right;
      path[source].kick(amount, across, dz);
    } else {
      const fraction = clamp(0.5 * (1 + direct));
      if (fraction > 0) this.left.collar.kick(amount * fraction, across, dz);
      if (fraction < 1) this.right.collar.kick(amount * (1 - fraction), across, dz);
    }
  }

  step(dt: number): void {
    if (!this.active || dt <= 0) return;
    if (dt >= this.life) return this.clear();
    this.life -= dt;
    const n = Math.ceil(180 * dt);
    const h = dt / n;
    const { collar, chin, knee, belly, forearm, ribs, hips, down, up, elbow, wrist, prop, left, right } = this;
    for (let i = 0; i < n; i++) {
      chin.follow(h);
      forearm.follow(h);
      knee.follow(h);
      belly.follow(h);
      collar.follow(h, forearm.pressure, forearm.side, forearm.forward);
      ribs.fromBoth(h, collar, chin, 0.55);
      hips.fromBoth(h, belly, knee);
      down.follow(h, ribs.pressure, ribs.side, ribs.forward);
      up.follow(h, hips.pressure, hips.side, hips.forward);
      left?.step(h, down, up);
      right?.step(h, down, up);
      elbow.fromBoth(h, down, up);
      wrist.follow(h, elbow.pressure, elbow.side, elbow.forward);
      prop.follow(h, wrist.pressure, wrist.side, wrist.forward);
    }
  }

  clear(): void {
    this.life = 0;
    this.left?.clear(); this.right?.clear();
    this.collar.clear(); this.chin.clear(); this.forearm.clear();
    this.knee.clear(); this.belly.clear();
    this.ribs.clear(); this.hips.clear(); this.down.clear(); this.up.clear();
    this.elbow.clear(); this.wrist.clear(); this.prop.clear();
  }
}
