import * as THREE from 'three';
import type { DecalSystem, RayHit } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { SeededRandom } from '../core/math';
import type { Landing } from './layers/blood';
import type { SplatHow } from '../render/decalSheet';

const CAP = 256;
const LANDING_SEED = 0x5c19ac3b;

/** Decal size against a strand's half width. The blot fills about a third of its quad. */
export const STAIN_SCALE = 22;

const position = new THREE.Vector3(), rotation = new THREE.Quaternion();

/** Some world panels move without a rigid body. A predicted contact is
 * only good while the original collider is still there in the same pose. */
export class FixedSurface {
  collider: RayHit['collider'] = null;
  readonly center = new THREE.Vector3();
  readonly rotation = new THREE.Quaternion();

  hold(c: NonNullable<RayHit['collider']>): void {
    this.collider = c;
    c.translation(this.center);
    c.rotation(this.rotation);
  }

  valid(): boolean {
    const c = this.collider;
    if (!c?.isValid() || !c.isEnabled()) return false;
    c.translation(position);
    c.rotation(rotation);
    return this.center.equals(position) && this.rotation.equals(rotation);
  }
}

export interface Stain {
  at: number;
  floor: number;
  captured: boolean;
  beadSeed?: number;
  sheet?: FixedSurface;
  /** A measured share of an existing drop. A cancelled booking returns
   * it to its source as lost ink, without invoking an impact. */
  inlet?: (now: number | null, stain: Stain) => void;
  ink?: number;
  batch?: number;
  live: boolean;
  position: THREE.Vector3;
  normal: THREE.Vector3;
  velocity: THREE.Vector3;
  size: number;
  how: SplatHow;
}

/**
 * Stains waiting for the drop that will make them. A strand's whole flight is worked out when it is
 * emitted, so where it lands, how fast and at what angle are already known, and the decal goes down on
 * the frame the drop arrives. What you see land is what leaves the mark, for one ray per burst.
 */
export class StainQueue {
  /** Tagged impact effects may be erased by their scene before the drop lands. */
  capturing = false;
  private readonly stains: Stain[] = [];
  private readonly marks = new SeededRandom();
  private head = 0;
  private nextAt = Infinity;

  constructor() {
    this.marks.seed(LANDING_SEED);
    for (let i = 0; i < CAP; i++) {
      this.stains.push({ at: 0, floor: 0, captured: false, live: false, position: new THREE.Vector3(), normal: new THREE.Vector3(), velocity: new THREE.Vector3(), size: 0, how: 'drop' });
    }
  }

  /** Oldest-out. A strand that ran out of life in the air leaves nothing. `how`: what made the stain (`decals.splat`). */
  book(at: number, l: Landing, size: number, how: SplatHow = 'drop', beadSeed?: number, sheet?: RayHit['collider']): Stain | undefined {
    if (!Number.isFinite(at) || (l.nx === 0 && l.ny === 0 && l.nz === 0)) return;
    const s = this.stains[this.head]!;
    if (s.live) s.inlet?.(null, s);
    s.inlet = undefined;
    this.head = (this.head + 1) % CAP;
    this.nextAt = Math.min(this.nextAt, at);
    s.at = at;
    s.floor = l.floor ?? -1e6;
    s.captured = this.capturing;
    s.beadSeed = beadSeed;
    if (sheet) (s.sheet ??= new FixedSurface()).hold(sheet);
    else if (s.sheet) s.sheet.collider = null;
    s.live = true;
    // The bisection stops just inside the surface. Keep tiny spots on the
    // actual flat plane so a fast bead cannot disappear underneath it.
    s.position.set(l.x, beadSeed !== undefined && l.ny === 1 ? l.floor ?? l.y : l.y, l.z);
    s.normal.set(l.nx, l.ny, l.nz);
    s.velocity.set(l.vx, l.vy, l.vz);
    s.size = size;
    s.how = how;
    return s;
  }

  run(now: number, decals: Pick<DecalSystem, 'splat' | 'bead'>, respond?: (now: number, stain: Readonly<Stain>) => void,
    settle?: (now: number, stain: Readonly<Stain>, surface: FixedSurface) => boolean | void): void {
    if (now < this.nextAt) return;
    this.nextAt = Infinity;
    for (let i = 0; i < CAP; i++) {
      const s = this.stains[i]!;
      if (!s.live) continue;
      if (now < s.at) {
        this.nextAt = Math.min(this.nextAt, s.at);
        continue;
      }
      s.live = false;
      const inlet = s.inlet;
      s.inlet = undefined;
      if (inlet && s.beadSeed !== undefined) {
        // A seeded backup on a saturated frame has no independent
        // impact. Only the current supported contact can leave a trace.
        inlet(now, s);
        continue;
      }
      let carried = false;
      if (s.sheet?.collider) {
        const present = s.sheet.valid();
        if (present && !s.captured) carried = settle?.(now, s, s.sheet) === true;
        s.sheet.collider = null;
        if (!present) {
          inlet?.(null, s);
          continue;
        }
      }
      // A live surface film owns its mark. Splashback still sees the real impact.
      if (!carried) {
        if (s.beadSeed !== undefined && decals.bead) decals.bead(s.position, s.normal, s.size, s.beadSeed);
        // A shifted launch point can move this landing across a frame
        // boundary. Isolate only the print and its accompanying cue.
        else decals.splat(s.position, s.normal, s.size, s.velocity, s.how, undefined, Gore6.streams ? this.marks.next : undefined);
      }
      if (!s.captured && s.how === 'drop') respond?.(now, s);
      inlet?.(now, s);
    }
  }

  clear(): void {
    this.marks.seed(LANDING_SEED);
    this.capturing = false;
    for (const s of this.stains) {
      if (s.live) s.inlet?.(null, s);
      s.inlet = undefined;
      s.live = false;
      if (s.sheet) s.sheet.collider = null;
    }
    this.head = 0;
    this.nextAt = Infinity;
  }
}
