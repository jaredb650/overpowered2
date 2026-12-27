/**
 * What the parkour asks of the world before it commits to a move: is this really a wall, which way round that lip, which lane
 * past this trim, does the wall carry on beyond the doorway, what is on top of this post.
 *
 * Every question is rays and sweeps on the player's own capsule (`CapsuleWorld`), so any map answers it with no marks.
 * Nothing here moves the player or keeps state between ticks: the Player asks and acts.
 */
import * as THREE from 'three';
import { newSweepHit, type CapsuleWorld } from './collide';
import { MOVE as T } from './tuning';

const DOWN = new THREE.Vector3(0, -1, 0);
/** Heights over the feet, and offsets along the face, at which a wall is felt for before it is climbed. */
const FACE_ROWS = [0.7, 1.35, 2.0] as const;
const FACE_COLS = [-0.3, 0, 0.3] as const;
/** Steps the way round a lip is looked for in, metres. */
const SLIP_STEP = 0.06;
const COMPASS = 8;

/** A way past something in front of a wall run: out from the wall, up or down, and whether the body is tucked. */
export interface Lane { out: number; lift: number; duck: boolean }

/** The lanes tried, cheapest first: a little out, a hop over a sill, a duck under a header, then further out. */
const LANES: readonly Readonly<Lane>[] = (() => {
  const all: (Lane & { cost: number })[] = [];
  for (const duck of [false, true]) {
    for (const lift of [0, 0.25, 0.5, 0.75, -0.3, -0.6]) {
      for (const out of [0, 0.12, 0.25, 0.4, 0.6]) {
        if (!duck && !lift && !out) continue;
        // A tucked body that also goes down is the same as going down.
        if (duck && lift < 0) continue;
        all.push({ out, lift, duck, cost: out * 1.1 + Math.abs(lift) * (lift < 0 ? 1.2 : 0.9) + (duck ? 0.3 : 0) });
      }
    }
  }
  return all.sort((a, b) => a.cost - b.cost);
})();

export interface PoleTop {
  /** World height of what is stood on, and how wide it is through the pole's axis, metres. */
  y: number;
  width: number;
  /** How far out from where the body hangs it has to swing to clear the head of the post, metres. */
  out: number;
  /** Only a crouched body fits on it. */
  low: boolean;
}

export class ParkourProbe {
  private readonly hit = newSweepHit();
  private readonly from = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly motion = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  /** The answer of `aroundLip`: which way, and how far. */
  readonly slip = { x: 0, z: 0, k: 0 };

  constructor(private readonly body: CapsuleWorld) {}

  /**
   * True when the face with flat normal (`nx`, `nz`) is a wall to climb: there at the knees, the chest and over the head, and
   * a body wide. A railing, a crate, a lamp, a monitor and the edge of a door are not, however squarely they are met.
   */
  isWall(pos: THREE.Vector3, nx: number, nz: number): boolean {
    this.dir.set(-nx, 0, -nz);
    const reach = T.radius + 0.35;
    let plane = NaN;
    for (const up of FACE_ROWS) {
      let there = 0;
      for (const side of FACE_COLS) {
        this.from.set(pos.x + nz * side, pos.y + up, pos.z - nx * side);
        if (!this.body.castRay(this.from, this.dir, reach, this.hit) || this.hit.toi < 0.02) continue;
        const n = this.hit.normal;
        if (n.x * nx + n.z * nz < 0.85) continue;
        // One face, not three things that happen to stand in a column. A window's pane set back under its header is one face.
        if (Number.isNaN(plane)) plane = this.hit.toi;
        else if (Math.abs(this.hit.toi - plane) > 0.34) continue;
        there++;
      }
      if (there < 2) return false;
    }
    return true;
  }

  /**
   * The shortest step sideways that lets a rising body past whatever is over its head, up to `maxOut` metres, into `slip`.
   * On a wall (`nx`, `nz`) is the way out of it and the only way looked. In free air (0, 0) every way is, the one the lip
   * leans toward first. `rise` is how much open air past it makes it worth the step.
   */
  aroundLip(pos: THREE.Vector3, height: number, nx: number, nz: number, maxOut: number, dist: number, rise: number): boolean {
    const wall = nx !== 0 || nz !== 0;
    let best = Infinity;
    for (let i = 0; i < (wall ? 1 : COMPASS); i++) {
      const a = (i / COMPASS) * Math.PI * 2;
      const dx = wall ? nx : Math.cos(a);
      const dz = wall ? nz : Math.sin(a);
      const limit = Math.min(maxOut, best - SLIP_STEP);
      if (limit < SLIP_STEP) break;
      // How far that way is clear at all, before asking what is overhead along it.
      this.motion.set(dx * (limit + 0.04), 0, dz * (limit + 0.04));
      const clear = this.body.sweep(pos, height, this.motion, this.hit) ? this.hit.toi * (limit + 0.04) - T.skin : limit;
      this.motion.set(0, dist + rise, 0);
      for (let k = SLIP_STEP; k <= clear + 1e-6; k += SLIP_STEP) {
        this.from.set(pos.x + dx * k, pos.y, pos.z + dz * k);
        if (this.body.sweep(this.from, height, this.motion, this.hit)) continue;
        best = k;
        this.slip.x = dx;
        this.slip.z = dz;
        this.slip.k = k + 0.02;
        break;
      }
    }
    return best < Infinity;
  }

  /**
   * A lane past what stands in the way of a wall run: from `pos`, `ahead` metres along (`tx`, `tz`), with the wall's flat
   * normal (`nx`, `nz`). The cheapest one that is clear all the way, or null: then it really is the end of the wall.
   */
  lane(pos: THREE.Vector3, tx: number, tz: number, nx: number, nz: number, ahead: number, climb: number): Readonly<Lane> | null {
    for (const lane of LANES) {
      const height = lane.duck ? T.crouchHeight : T.standHeight;
      this.motion.set(nx * lane.out, lane.lift, nz * lane.out);
      if ((lane.out || lane.lift) && this.body.sweep(pos, height, this.motion, this.hit)) continue;
      this.at.copy(pos).add(this.motion);
      this.motion.set(tx * ahead, climb, tz * ahead);
      if (this.body.sweep(this.at, height, this.motion, this.hit)) continue;
      return lane;
    }
    return null;
  }

  /**
   * True when what is `dist` metres ahead along (`tx`, `tz`) is a ledge the hands reach with room to stand on it and floor
   * beyond its edge: a deck, a perch. Trim, a sill and a pipe have none.
   */
  platformAhead(pos: THREE.Vector3, tx: number, tz: number, dist: number): boolean {
    const high = T.mantleReach + 0.05;
    let top = NaN;
    for (const d of [0.25, 0.8]) {
      this.from.set(pos.x + tx * (dist + d), pos.y + high, pos.z + tz * (dist + d));
      if (!this.body.castRay(this.from, DOWN, high - 0.3, this.hit) || this.hit.toi < 0.02 || this.hit.normal.y < 0.7) return false;
      if (!Number.isNaN(top) && Math.abs(this.hit.point.y - top) > 0.3) return false;
      top = this.hit.point.y;
    }
    this.at.set(pos.x + tx * (dist + 0.55), top + T.skin * 2, pos.z + tz * (dist + 0.55));
    return !this.body.overlaps(this.at, T.standHeight);
  }

  /**
   * How far ahead the wall of a run comes back after a gap in it (a doorway, a broken window), up to `reach` metres, or
   * Infinity. The same plane only: a wall set back or a different one is not this one carrying on.
   */
  wallBeyond(pos: THREE.Vector3, height: number, tx: number, tz: number, nx: number, nz: number, gap: number, reach: number): number {
    this.dir.set(-nx, 0, -nz);
    const want = T.radius + T.skin + gap;
    for (let d = 0.35; d <= reach; d += 0.35) {
      this.from.set(pos.x + tx * d, pos.y + height * 0.55, pos.z + tz * d);
      if (!this.body.castRay(this.from, this.dir, want + 0.3, this.hit) || this.hit.toi < 0.02) continue;
      if (this.hit.normal.x * nx + this.hit.normal.z * nz > 0.9 && Math.abs(this.hit.toi - want) < 0.3) return d;
    }
    return Infinity;
  }

  /**
   * The top of the post whose axis is at (`cx`, `cz`), for a body on it at `pos`, out along (`ox`, `oz`): null when a ceiling
   * is in the way or there is no top within `reach` over the feet. A lamp's head wider than its pole is swung out round.
   */
  poleTop(pos: THREE.Vector3, cx: number, cz: number, ox: number, oz: number, reach: number): PoleTop | null {
    // From as high as there is air over the axis down: the post's own top, or its lamp's.
    let top = NaN;
    for (let up = reach; up > 0.3; up -= 0.25) {
      this.from.set(cx, pos.y + up, cz);
      if (!this.body.castRay(this.from, DOWN, up, this.hit)) return null;
      if (this.hit.toi < 0.02) continue;
      if (this.hit.normal.y < 0.7) return null;
      top = this.hit.point.y;
      break;
    }
    if (Number.isNaN(top)) return null;
    this.at.set(cx, top + T.skin * 2, cz);
    const low = this.body.overlaps(this.at, T.standHeight);
    if (low && this.body.overlaps(this.at, T.crouchHeight)) return null;
    const height = low ? T.crouchHeight : T.standHeight;
    // Up beside it, as near as its head allows, and in over it.
    const rise = Math.max(0.05, top + 0.06 - pos.y);
    for (let out = 0; out <= 0.75; out += 0.15) {
      if (out > 0) {
        this.motion.set(ox * out, 0, oz * out);
        if (this.body.sweep(pos, height, this.motion, this.hit)) return null;
      }
      this.from.set(pos.x + ox * out, pos.y, pos.z + oz * out);
      this.motion.set(0, rise, 0);
      if (this.body.sweep(this.from, height, this.motion, this.hit)) continue;
      this.from.y += rise;
      this.motion.set(cx - this.from.x, 0, cz - this.from.z);
      if (this.body.sweep(this.from, height, this.motion, this.hit)) return null;
      return { y: top, width: this.widthAt(cx, cz, top), out, low };
    }
    return null;
  }

  /** The narrowest a top is through (`x`, `z`), up to 1.2 m: what decides between standing on it and perching. */
  widthAt(x: number, z: number, top: number): number {
    let least = Infinity;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI;
      const dx = Math.cos(a), dz = Math.sin(a);
      let width = 0;
      for (const side of [1, -1]) {
        let r = 0;
        while (r < 0.6) {
          this.from.set(x + dx * side * (r + 0.06), top + 0.12, z + dz * side * (r + 0.06));
          if (!this.body.castRay(this.from, DOWN, 0.4, this.hit)) break;
          r += 0.06;
        }
        width += r;
      }
      least = Math.min(least, width);
    }
    return least;
  }
}
