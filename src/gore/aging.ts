import { Matrix4, Vector3 } from 'three';
import type { CharacterInstance, CorpseHit, SeveredLimb, SurfaceImpact } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { clamp } from '../core/math';
import type { BloodField } from './blood';
import { DryTuning } from './cooked';

/** Dryness and physics freshness deliberately run on separate clocks. */
export function dryStep(now: number, since: number): number {
  return Math.floor(clamp((now - since - DryTuning.from) / DryTuning.over) * 6) / 6;
}

/** Once set, the old film can't make another full pool or broad drag. */
export function filmHasSet(dry: number): boolean {
  return Gore4.aging && dry >= 4 / 6;
}

const inverse = new Matrix4(), point = new Vector3(), velocity = new Vector3();

/** Only a real bind-space skin hit can reuse a local clock. */
export function dryContact(host: CharacterInstance | SeveredLimb, hit: CorpseHit, dry: number): number {
  const skin = host as { dryAt?(s: SurfaceImpact): number };
  return hit.surface?.part === -1 ? skin.dryAt?.(hit.surface) ?? dry : dry;
}

/** Only the most recent reopened site carries mobile drops. No pooled
 * character or bone references survive a bake. Motion of the contact
 * itself includes rotation about the joint. */
export class LooseFilm {
  private readonly local = new Vector3();
  private readonly last = new Vector3();
  private bone = -1;
  private at = 0;
  private next = 0;
  private remaining = 0;

  follows(mask: Uint8Array): boolean { return mask[this.bone] === 1; }

  open(char: CharacterInstance | SeveredLimb, hit: CorpseHit, now: number): void {
    const bone = char.bones[hit.bone];
    if (!bone) return;
    this.bone = hit.bone;
    this.local.copy(hit.point).applyMatrix4(inverse.copy(bone.matrixWorld).invert());
    this.last.copy(hit.point);
    this.at = now;
    this.next = now + 0.045;
    this.remaining = 2;
  }

  /** Return false when spent. The existing shared drop budget decides if
   * the camera is close enough, and pays for the floor sample and mark. */
  move(char: CharacterInstance | SeveredLimb, skip: Uint8Array, blood: Pick<BloodField, 'shed'>, now: number, dt: number): boolean {
    const bone = char.bones[this.bone];
    if (!bone || skip[this.bone] || now >= this.at + 8 || !this.remaining) return false;
    point.copy(this.local).applyMatrix4(bone.matrixWorld);
    velocity.subVectors(point, this.last);
    this.last.copy(point);
    if (now < this.next || dt <= 0 || velocity.lengthSq() > 0.5 ** 2) return true;
    velocity.divideScalar(dt);
    if (velocity.lengthSq() < 0.75 ** 2) return true;
    velocity.multiplyScalar(0.55).clampLength(0, 3.2);
    this.next = now + 0.09;
    if (blood.shed(point, velocity, this.remaining === 2 ? 1.7 : 1.15)) {
      this.remaining--;
      this.next = now + 0.22;
    }
    return this.remaining > 0;
  }
}
