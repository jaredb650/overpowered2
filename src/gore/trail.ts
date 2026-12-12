/**
 * The blood a piece of a body trails while it flies (the gore update's G2), so a trunk piece, a limb, a slab or an organ
 * thrown out of a fireball draws a red arc the eye can follow. Two kinds, one budget each:
 *
 *  - a **ribbon** for the bigger pieces: a chain of globs left in the piece's path that keep a share of its speed and fall,
 *    drawn as one wet rope by the arterial spurts' own layer (`fx.bloodHose`, appended to their chain: `SpurtField.tail`).
 *    The rope runs from the piece back along where it has been.
 *  - a **strand** for the small ones (`fx.gibTrail`): a short streak, a few a frame over everything in flight.
 *
 * Fixed pools. A ribbon belongs to whoever opened it last (`owner`): past `TrailTuning.max` the oldest is taken, and the
 * piece that had it just stops trailing.
 */
import * as THREE from 'three';
import { CG, type Ctx, type RayHit } from '../core/contracts';
import { BLOOD_STRIDE } from '../fx/layers/hose';

export const TrailTuning = {
  /** Ribbons at once, and globs in each. Two bodies burst at once is about forty. */
  max: 48,
  globs: 7,
  /** Seconds between a ribbon's globs, how long one lasts, and the share of the piece's speed it keeps. */
  every: 0.05,
  life: 0.4,
  keep: 0.3,
  gravity: 11,
  /** Seconds after it is thrown that a piece trails, and the speed under which it has landed or is rolling: no trail. */
  seconds: 1.3,
  minSpeed: 2.2,
  /** Strands a frame, over every small piece in flight, and the seconds between one piece's. */
  perFrame: 5,
  strandEvery: 0.09,
  /** Globs further apart than this are two strands, so frame spikes or teleports do not stretch a ribbon across the map. */
  gap: 1.8,
};

export const FastTrailTuning = {
  /** Ring capacity for fast-moving Knee Flurry ribbons so near globs stay visible for >= 1 s without overwrite. */
  globs: 40,
  /** Glob drop cadence (s) for fast-moving pieces (~150 m/s): 40 * 0.024 s = 0.96 s span (~144 m). */
  every: 0.024,
  /** Seconds each hanging blood glob stays visible in the air behind a fast piece (fading out over 1.05..1.70 s). */
  life: 1.70,
  /** Minimal forward drift so the near end of the crimson lanes hangs right in front of the player instead of running off downrange. */
  keep: 0.015,
  /** Soft slipstream gravity on fast ribbon spray so aerial lanes hang vividly for >= 1 s before landing and staining the floor. */
  gravity: 2.4,
  /** Wider segment gap guard (m) so 150 m/s cadence spacing (3.6 m at 24 ms, 8 m on slow frames) never breaks the ribbon. */
  gap: 12.0,
};

/** x y z vx vy vz age alive floor-at-release. */
const G = 9;
/** Maximum globs allocated per ribbon (supports both standard 7-glob trails and 40-glob fast Knee Flurry trails). */
const MAX_GLOBS = Math.max(TrailTuning.globs, FastTrailTuning.globs);
/** One point of the blood hose's chain: x y z age serial break push. */
const STRIDE = BLOOD_STRIDE;

const _o = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

export class Ribbon {
  owner: object | null = null;
  serial = 0;
  readonly globs = new Float32Array(MAX_GLOBS * G);
  head = 0;
  fired = 0;
  acc = 0;
  /** Where the piece is and how fast, as last fed, and the frame it was. */
  x = 0; y = 0; z = 0;
  px = 0; py = 0; pz = 0;
  vx = 0; vy = 0; vz = 0;
  fedAt = -1;
  floor = -1e4;
  nextGround = 0;
  /** High-speed flight mode (Knee Flurry chunks at ~150 m/s): 40 globs, 1.7 s fade life, floor stain stamping, wider gap guard. */
  fast = false;
  live = false;
}

export class GibTrail {
  private readonly ribbons: Ribbon[] = Array.from({ length: TrailTuning.max }, () => new Ribbon());
  private serial = 0;
  private frame = -1;
  private used = 0;
  /** Strands and ribbons started since the start, for checks. */
  left = 0;
  opened = 0;

  /** Chain points this can add to the hose's chain (headroom for up to 24 concurrent 40-glob fast ribbons). */
  readonly points = Math.max(TrailTuning.max * (TrailTuning.globs + 1), 24 * (FastTrailTuning.globs + 1));

  constructor(private readonly ctx: Ctx) {}

  /** A ribbon for `owner`, a piece just thrown. The oldest in the world is taken when none is free. */
  open(owner: object, fast = false): Ribbon {
    let r = this.ribbons.find(o => !o.live);
    if (!r) {
      r = this.ribbons[0]!;
      for (const o of this.ribbons) if (o.serial < r.serial) r = o;
    }
    r.owner = owner;
    r.serial = ++this.serial;
    r.live = true;
    r.fast = fast;
    r.head = 0;
    r.fired = 0;
    r.acc = 0;
    r.fedAt = -1;
    r.floor = -1e4;
    r.nextGround = 0;
    r.globs.fill(0);
    this.opened++;
    return r;
  }

  /** `owner`'s piece is at `p` moving at `v` this frame, and still trailing. Nothing if the ribbon has gone to another. */
  feed(r: Ribbon | null, owner: object, p: THREE.Vector3, v: THREE.Vector3): void {
    if (!r || r.owner !== owner || !r.live) return;
    if (r.fedAt !== this.ctx.time.elapsed) {
      r.px = r.x; r.py = r.y; r.pz = r.z;
    }
    r.x = p.x; r.y = p.y; r.z = p.z;
    r.vx = v.x; r.vy = v.y; r.vz = v.z;
    r.fedAt = this.ctx.time.elapsed;
  }

  /**
   * One strand behind a small piece at `p` moving at `v`; `size` 1 is a big lump's. False when this frame's are spent:
   * the caller asks again next frame.
   */
  leave(p: THREE.Vector3, v: THREE.Vector3, size: number): boolean {
    const { time, fx } = this.ctx;
    const frame = time.frame;
    if (this.frame !== frame) {
      this.frame = frame;
      this.used = 0;
    }
    if (this.used >= TrailTuning.perFrame) return false;
    this.used++;
    this.left++;
    fx.gibTrail?.(p, v, size);
    return true;
  }

  /** Ribbons with anything still in the air. */
  get live(): number {
    let n = 0;
    for (const r of this.ribbons) if (r.live) n++;
    return n;
  }

  /** Moves every ribbon's globs on. After the pieces have fed theirs this frame. */
  update(dt: number): void {
    if (dt <= 0) return;
    const t = TrailTuning;
    const now = this.ctx.time.elapsed;
    let groundRays = 24;
    const physics = this.ctx.physics;
    for (const r of this.ribbons) {
      if (!r.live) continue;
      const cap = r.fast ? FastTrailTuning.globs : t.globs;
      const every = r.fast ? FastTrailTuning.every : t.every;
      const life = r.fast ? FastTrailTuning.life : t.life;
      const keep = r.fast ? FastTrailTuning.keep : t.keep;
      const gravity = r.fast ? FastTrailTuning.gravity : t.gravity;
      const fed = r.fedAt === now;
      if (fed) {
        if (now >= r.nextGround && groundRays > 0 && physics?.raycastInto) {
          groundRays--;
          r.nextGround = now + 0.35;
          _o.set(r.x, r.y + 0.3, r.z);
          r.floor = physics.raycastInto(_o, _down, 12, CG.World, _hit) ? _hit.point.y : -1e4;
        }
        // Sample the travelled segment at a fixed cadence. A slow frame can contain
        // several releases, each with only its own fraction of the frame to fall.
        const dx = r.x - r.px, dy = r.y - r.py, dz = r.z - r.pz;
        const gap = (r.fast ? FastTrailTuning.gap : t.gap) * Math.max(1, dt / every);
        const restart = !r.fired || dx * dx + dy * dy + dz * dz > gap * gap;
        r.acc = restart ? every : Math.min(every * cap, r.acc + dt);
        while (r.acc + 1e-9 >= every) {
          r.acc = Math.max(0, r.acc - every);
          const f = r.acc / dt;
          const g = r.head * G;
          r.head = (r.head + 1) % cap;
          r.globs[g] = r.x - dx * f;
          r.globs[g + 1] = Math.max(r.y - dy * f, r.floor + (r.fast ? 0.03 : 0.01));
          r.globs[g + 2] = r.z - dz * f;
          r.globs[g + 3] = r.vx * keep;
          r.globs[g + 4] = r.vy * keep;
          r.globs[g + 5] = r.vz * keep;
          r.globs[g + 6] = r.acc - dt;
          r.globs[g + 8] = r.floor;
          r.globs[g + 7] = 1;
          r.fired++;
        }
      }
      let any = fed;
      for (let i = 0; i < cap; i++) {
        const g = i * G;
        if (r.globs[g + 7] === 0) continue;
        const floor = r.globs[g + 8]!;
        const minY = floor + 0.01;
        const step = Math.max(0, dt + Math.min(0, r.globs[g + 6]!));
        r.globs[g + 6] = Math.max(0, r.globs[g + 6]! + dt);
        if (r.globs[g + 6]! > life) {
          r.globs[g + 7] = 0;
          continue;
        }
        if (r.globs[g + 1]! > minY) {
          r.globs[g] = r.globs[g]! + r.globs[g + 3]! * step;
          r.globs[g + 1] = r.globs[g + 1]! + (r.globs[g + 4]! - 0.5 * gravity * step) * step;
          r.globs[g + 2] = r.globs[g + 2]! + r.globs[g + 5]! * step;
          r.globs[g + 4] = r.globs[g + 4]! - gravity * step;
          if (r.globs[g + 1]! < minY) {
            const vx = r.globs[g + 3]!;
            const vy = r.globs[g + 4]!;
            const vz = r.globs[g + 5]!;
            r.globs[g + 1] = minY;
            r.globs[g + 3] = 0;
            r.globs[g + 4] = 0;
            r.globs[g + 5] = 0;
            if (r.fast && floor > -1e3) {
              _o.set(r.globs[g]!, floor, r.globs[g + 2]!);
              _vel.set(vx, vy, vz);
              this.ctx.fx.flurryRibbonStain?.(_o, _vel, r.serial);
            }
          }
        }
        any = true;
      }
      if (!any) {
        r.live = false;
        r.owner = null;
      }
    }
  }

  private putCount = 0;
  private putFirst = true;
  private putLx = 0;
  private putLy = 0;
  private putLz = 0;

  private putPoint(
    chain: Float32Array, room: number, x: number, y: number, z: number,
    age: number, serial: number, maxGap: number, push = 0.85,
  ): void {
    if (this.putCount >= room) return;
    const o = this.putCount * STRIDE;
    const split = !this.putFirst && Math.hypot(x - this.putLx, y - this.putLy, z - this.putLz) > maxGap;
    chain[o] = x;
    chain[o + 1] = y;
    chain[o + 2] = z;
    chain[o + 3] = age;
    chain[o + 4] = serial * 0.35;
    chain[o + 5] = this.putFirst || split ? 1 : 0;
    chain[o + 6] = push;
    this.putLx = x;
    this.putLy = y;
    this.putLz = z;
    this.putFirst = false;
    this.putCount++;
  }

  /**
   * Adds every ribbon to the hose's `chain` after its first `count` points, newest point first: the piece, then each glob
   * in the order it was left. Returns the new count. `SpurtField` calls it before it draws.
   */
  append(chain: Float32Array, count: number): number {
    const t = TrailTuning;
    const now = this.ctx.time.elapsed;
    const room = chain.length / STRIDE;
    this.putCount = count;
    for (const r of this.ribbons) {
      if (!r.live) continue;
      const cap = r.fast ? FastTrailTuning.globs : t.globs;
      const maxGap = r.fast ? FastTrailTuning.gap : t.gap;
      this.putFirst = true;
      this.putLx = 0;
      this.putLy = 0;
      this.putLz = 0;
      if (r.fedAt === now) this.putPoint(chain, room, r.x, r.y, r.z, 0, r.fired, maxGap, r.fast ? 2.0 : 0.85);
      for (let k = 1; k <= cap; k++) {
        const g = ((r.head - k + cap) % cap) * G;
        // Globs go newest to oldest, so the first gap is the end of the rope.
        if (r.globs[g + 7] === 0) break;
        const age = r.globs[g + 6]!;
        let push = 0.85;
        if (r.fast) {
          const fade = Math.max(0, Math.min(1, (age - 1.05) / (FastTrailTuning.life - 1.05)));
          push = 2.0 - 0.55 * fade;
        }
        this.putPoint(chain, room, r.globs[g]!, r.globs[g + 1]!, r.globs[g + 2]!, age, r.fired - k, maxGap, push);
      }
    }
    return this.putCount;
  }

  clear(): void {
    this.frame = -1;
    this.used = 0;
    for (const r of this.ribbons) {
      r.live = false;
      r.owner = null;
    }
  }
}
