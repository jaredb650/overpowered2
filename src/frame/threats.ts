/**
 * What is locked onto the Frame, and what is already flying at it, for the pilot's sight (vehicles/threatMarks.ts).
 *
 * The pilot's seat asks once a frame (`frame:threats`) and whatever can guide a weapon onto the Frame answers with where
 * the attacker or its missile really is. Nothing is remembered between frames, so a lock that ends is gone at once.
 */
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';

export interface ThreatSink {
  /** `at` is copied. `voiced`: whoever answers already plays its own warning in the cab. */
  add(at: THREE.Vector3, missile: boolean, voiced?: boolean): void;
}

declare module '../core/contracts' {
  interface GameEvents {
    /** The pilot of a Frame asks who has a guided weapon on it. Emitted each frame while seated; answer at once, on this screen only. */
    'frame:threats': ThreatSink;
    /** Offer ordnance simulated outside Combat. If accepted, retire it immediately without damage. */
    'frame:intercept': (at: THREE.Vector3) => boolean;
  }
}

export interface Threat {
  readonly at: THREE.Vector3;
  missile: boolean;
  /** Metres from the pilot. */
  distance: number;
}

export const MAX_THREATS = 6;

export class FrameThreats implements ThreatSink {
  /** The first `count` are live: missiles first, then the nearest. */
  readonly list: Threat[] = Array.from({ length: MAX_THREATS }, () => ({ at: new THREE.Vector3(), missile: false, distance: 0 }));
  count = 0;
  private readonly eye = new THREE.Vector3();
  private quietLocks = 0;
  private quietMissiles = 0;
  private hadLock = false;
  private hadMissile = false;

  gather(ctx: Pick<Ctx, 'events' | 'audio'>, eye: THREE.Vector3): void {
    this.eye.copy(eye);
    this.count = this.quietLocks = this.quietMissiles = 0;
    ctx.events.emit('frame:threats', this);
    // One call as the first of them starts, for what has no warning of its own.
    if (this.quietMissiles && !this.hadMissile) ctx.audio.play('aa_launch');
    else if (this.quietLocks && !this.hadLock) ctx.audio.play('aa_lock');
    this.hadMissile = this.quietMissiles > 0;
    this.hadLock = this.quietLocks > 0;
  }

  add(at: THREE.Vector3, missile: boolean, voiced = false): void {
    if (!voiced) {
      if (missile) this.quietMissiles++;
      else this.quietLocks++;
    }
    const distance = at.distanceTo(this.eye);
    const ahead = (t: Threat): boolean => (missile === t.missile ? distance < t.distance : missile);
    let i = this.count;
    if (i < MAX_THREATS) this.count++;
    else if (!ahead(this.list[--i]!)) return;
    // Slide the later ones down and take the freed row's object, so nothing is made here.
    const row = this.list[i]!;
    for (; i > 0 && ahead(this.list[i - 1]!); i--) this.list[i] = this.list[i - 1]!;
    this.list[i] = row;
    row.at.copy(at);
    row.missile = missile;
    row.distance = distance;
  }

  clear(): void {
    this.count = 0;
    this.hadLock = this.hadMissile = false;
  }
}

export interface Bearing {
  /** In the picture: `x` and `y` are its place, -1..1, up positive. Otherwise the unit direction to turn, up positive. */
  onScreen: boolean;
  x: number;
  y: number;
}

const _to = new THREE.Vector3();
const _axis = new THREE.Vector3();

/**
 * Where to draw something at `at`. Ahead but out of the picture, the direction is the way it left the picture; behind, the
 * foot of the ring is straight behind, as on any damage dial, and the two meet exactly at the sides.
 */
export function bearingOf(at: THREE.Vector3, camera: THREE.Camera, out: Bearing): Bearing {
  _to.setFromMatrixPosition(camera.matrixWorld).subVectors(at, _to).normalize();
  const fwd = -_to.dot(_axis.setFromMatrixColumn(camera.matrixWorld, 2));
  const right = _to.dot(_axis.setFromMatrixColumn(camera.matrixWorld, 0));
  const up = _to.dot(_axis.setFromMatrixColumn(camera.matrixWorld, 1));
  if (fwd > 0.05) {
    _axis.copy(at).project(camera);
    if (Math.abs(_axis.x) <= 0.9 && Math.abs(_axis.y) <= 0.86) {
      out.onScreen = true;
      out.x = _axis.x;
      out.y = _axis.y;
      return out;
    }
  }
  const y = fwd >= 0 ? up : up * (1 + fwd) + fwd;
  const len = Math.hypot(right, y) || 1;
  out.onScreen = false;
  out.x = right / len;
  out.y = y / len;
  return out;
}
