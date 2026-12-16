import { Vector3 } from 'three';
import type { CapsuleHit, CharacterInstance, Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import { rayCapsule } from './raycast';

/** A swept drop gets to keep its flight slot until it has left the
 * garment. The walker never creates another emitter or a second drop. */
export interface CarriedDrop {
  readonly position: Vector3;
  readonly normal: Vector3;
  readonly velocity: Vector3;
  readonly ready: boolean;
  readonly picked: number;
  readonly remaining: number;
  advance(dt: number): void;
  release(): void;
}

/** The tail can cling at the original point while the head walks away.
 * The number distinguishes successive uses of the same walker. */
export interface CaughtTip extends CarriedDrop {
  readonly generation: number;
  grip(generation: number, point: Vector3, normal: Vector3): boolean;
}

export type ClearPath = (origin: Vector3, start: Vector3, point: Vector3) => boolean;

const relative = new Vector3(), a = new Vector3(), b = new Vector3();

/** A broad-phase miss costs at most one small pass over the posed rig.
 * Allow for the parts of the sleeve and plate proud of the fitted bones. */
function nearBody(c: CharacterInstance, start: Vector3, axis: Vector3, limit: number): boolean {
  for (let i = 0; i < c.rig.bones.length; ++i) {
    const def = c.rig.bones[i]!, h = def.hit;
    if (!h || c.severed.has(def.region)) continue;
    const m = c.bones[i]!.matrixWorld;
    a.fromArray(h.from).applyMatrix4(m);
    b.fromArray(h.to).applyMatrix4(m);
    const r = (h.radius + (i < 5 ? 0.096 : 0.06)) * m.getMaxScaleOnAxis();
    const t = rayCapsule(start.x, start.y, start.z, axis.x, axis.y, axis.z, a.x, a.y, a.z, b.x, b.y, b.z, r);
    if (t >= 0 && t < limit) return true;
  }
  return false;
}

/** Cheap culls before the posed mesh query. Only inspect the forward
 * part of the segment that we have already verified against scenery. */
export class AirSweep {
  private frame = -1;
  private cursor = 0;
  private sheetCursor = 0;
  private tips = 0;
  private spent = 0;
  target: CharacterInstance | null = null;

  clear(): void {
    this.frame = -1;
    this.cursor = this.sheetCursor = this.tips = this.spent = 0;
    this.target = null;
  }

  sample(ctx: Ctx, source: Vector3, start: Vector3, axis: Vector3, limit: number, sheet = false): CapsuleHit | null {
    this.target = null;
    if (!Gore6.carried || !Gore6.transfer || !Gore6.liquid || !DevFlags.wetTransfer ||
        !DevFlags.bloodFlow || !DevFlags.preciseHits || limit < 1e-5 ||
        (ctx.render.qualityLevel ?? 0) < 2 || ctx.render.dynamicResolution?.starved) return null;
    const live = ctx.enemies?.alive;
    if (!live?.length || !ctx.gore?.raycastCharacter) return null;
    if (this.frame !== ctx.time.frame) {
      this.frame = ctx.time.frame;
      this.tips = this.spent = 0;
    }
    // Attached tips run first. Leave at least one precise query for
    // travelling drops at full detail, within the same frame budget.
    const budget = ctx.render.qualityLevel === 3 ? (sheet ? 2 : 3) : 1;
    if (this.spent >= budget || (sheet && ++this.tips > 8 * budget)) return null;
    const n = Math.min(8, live.length), begin = sheet ? this.sheetCursor : this.cursor;
    if (sheet) this.sheetCursor = (begin + n) % live.length;
    else this.cursor = (begin + n) % live.length;
    let nearest: CapsuleHit | null = null;
    for (let i = 0; i < n && this.spent < budget; ++i) {
      const e = live[(begin + i) % live.length]!;
      if (!e.alive || e.scriptedNpc || !e.char.root.visible || !e.char.mesh?.isSkinnedMesh) continue;
      if (sheet && !e.char.mesh.visible) continue;
      // The launching body can already be recoiling into its own sheet.
      // Exclude the column containing the origin, even after the first tick.
      relative.subVectors(source, e.center);
      if (Math.abs(relative.y) < 1.18 && relative.x ** 2 + relative.z ** 2 < 0.48 ** 2) continue;
      relative.subVectors(e.center, start);
      const t = Math.max(0, Math.min(limit, relative.dot(axis)));
      if (relative.addScaledVector(axis, -t).lengthSq() > 1.16 ** 2) continue;
      if (!nearBody(e.char, start, axis, limit)) continue;
      ++this.spent;
      const hit = ctx.gore.raycastCharacter(e.char, start, axis, limit, true);
      if (!hit?.surface || hit.distance < 0 || hit.distance >= limit || hit.normal.dot(axis) > -0.018) continue;
      nearest = hit;
      this.target = e.char;
      limit = hit.distance;
    }
    return nearest;
  }
}
