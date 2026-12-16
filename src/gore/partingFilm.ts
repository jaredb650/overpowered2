/**
 * A film caught between two separating surfaces. The cuts own both endpoints.
 * Nothing here can exert force or choose a pose. The last bridge to break hands
 * its travelling bead to the ordinary drop renderer and landing budget.
 */
import { Matrix4, Object3D, Quaternion, Vector3 } from 'three';
import type { Ctx, DamageInfo } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore4 } from '../core/gore4';
import { Gore6 } from '../core/gore6';
import { BLOOD_STRIDE } from '../fx/layers/hose';
import { LimbSeparation } from './stumps/separation';
import { SeparationFolds } from './stumps/separationFold';

export interface FlyingPiece {
  readonly p: Vector3;
  readonly q: Quaternion;
  readonly generation: number;
  readonly alive: boolean;
  readonly dry: boolean;
}

class Thread {
  readonly from = new Vector3();
  readonly to = new Vector3();
  readonly centre = new Vector3();
  readonly speed = new Vector3();
  readonly lag = new Vector3();
  broken = -1;
  sample = -1;
  width = 0;
  reach = 0;
  delay = 0;
  weight = 0;
}

class Film {
  fixed: Object3D | null = null;
  free: Object3D | null = null;
  piece: FlyingPiece | null = null;
  generation = 0;
  start = 0;
  size = 0;
  readonly threads = Array.from({ length: 5 }, () => new Thread());
  clear(): void {
    this.fixed = this.free = this.piece = null;
    this.size = 0;
  }
}

const inverse = new Matrix4(), moving = new Matrix4(), rot = new Quaternion();
const v = new Vector3(), u = new Vector3(), delta = new Vector3();
const a = new Vector3(), b = new Vector3(), p = new Vector3();
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0);

function point(buf: Float32Array, count: number, at: Vector3, offset: number, width: number): void {
  const i = count * BLOOD_STRIDE;
  buf[i] = at.x;
  buf[i + 1] = at.y;
  buf[i + 2] = at.z;
  buf[i + 3] = -3; // Fine strand with exact diameter, shared with wetStrings.
  buf[i + 4] = 16 + offset;
  buf[i + 5] = offset === 0 ? 1 : 0;
  buf[i + 6] = -width;
}

/** Four simultaneous openings, up to 180 points, in spare pour buffer space. */
export class PartingFilm {
  private readonly films = Array.from({ length: 4 }, () => new Film());
  private readonly tissue?: LimbSeparation;
  private readonly folds?: SeparationFolds;
  private live = 0;
  constructor(private readonly ctx: Ctx) {
    if (Gore4.parting) this.tissue = new LimbSeparation(ctx);
    if (Gore4.parting && Gore6.emergent && Gore6.tissue) this.folds = new SeparationFolds(ctx);
  }
  release?: (at: Vector3, speed: Vector3) => boolean;

  /** Register points shared at the instant of separation. The radial fan
   * lives in the plane of the actual cut, never in screen space. */
  join(fixed: Object3D, free: Object3D | FlyingPiece, at: Vector3, normal: Vector3, spread: number): void {
    if (!Gore4.liquid || !Gore4.parting || !DevFlags.wetStrings || !fixed?.parent || !free || normal.lengthSq() < 1e-8) return;
    const piece = 'generation' in free ? free : null;
    if (piece && (!piece.alive || piece.dry)) return;
    const frame = this.ctx.render;
    const camera = frame?.camera?.position;
    if (!camera) return;
    const d2 = at.distanceToSquared(camera);
    const reduced = frame.qualityLevel === 0 || frame.dynamicResolution?.starved;
    if (d2 > (reduced ? 36 : 144)) return;
    const close = !reduced && d2 <= 36;
    if (!close && this.live >= 2) return;
    const mesh = free instanceof Object3D ? free : null;
    if (mesh && !mesh.parent) return;
    if (mesh && close) {
      this.tissue?.join(fixed, mesh, at, this.ctx.time.elapsed);
      this.folds?.join(fixed, mesh, at, normal, spread);
    }
    const film = this.films.find(f => !f.size);
    if (!film) return;
    fixed.updateWorldMatrix(true, false);
    inverse.copy(fixed.matrixWorld).invert();
    if (mesh) {
      mesh.updateWorldMatrix(true, false);
      moving.copy(mesh.matrixWorld).invert();
    } else if (piece) rot.copy(piece.q).invert();
    else return;
    film.fixed = fixed;
    film.free = mesh;
    film.piece = piece;
    film.generation = piece?.generation ?? 0;
    film.start = this.ctx.time.elapsed;
    film.size = close ? piece ? 2 : spread > 0.06 ? 5 : 3 : 1;
    this.live++;
    u.crossVectors(normal, Math.abs(normal.y) > normal.length() * 0.88 ? X : Y).normalize();
    v.crossVectors(normal, u).normalize();
    for (let i = 0; i < film.size; i++) {
      const t = film.threads[i]!, f = (i + 1) / film.size;
      const phase = i * 2.4 + at.x * 5 - at.z * 3;
      const radius = spread * (0.41 + 0.51 * (1 - f));
      p.copy(at).addScaledVector(u, radius * Math.cos(phase)).addScaledVector(v, radius * Math.sin(phase));
      t.from.copy(p).applyMatrix4(inverse);
      if (piece) t.to.copy(p).sub(piece.p).applyQuaternion(rot);
      else t.to.copy(p).applyMatrix4(moving);
      t.broken = -1;
      t.sample = film.start;
      t.centre.copy(p);
      t.speed.setScalar(0);
      t.lag.setScalar(0);
      t.weight = 0.78 + 0.62 * Math.abs(Math.sin(phase * 1.73));
      t.width = (piece ? 0.009 : 0.013) + spread * 0.09 + 0.004 * f;
      t.reach = (piece ? 0.21 : 0.15) + f * 0.27 + spread * 1.6;
      t.delay = 0.105 + f * (piece ? 0.17 : 0.13);
    }
  }

  /** Rigid cut geometry becomes skinned. Preserve the exact world anchor
   * when its owner hands off to the cavity bone. */
  reanchor(old: Object3D, target: Object3D, root?: Object3D): void {
    this.folds?.reanchor(old, target, root);
    if (!this.live) return;
    for (const film of this.films) {
      if (film.fixed !== old && film.free !== old) continue;
      old.updateWorldMatrix(true, false);
      target.updateWorldMatrix(true, false);
      inverse.copy(target.matrixWorld).invert().multiply(old.matrixWorld);
      const fixed = film.fixed === old;
      for (let i = 0; i < film.size; i++) {
        const thread = film.threads[i]!;
        (fixed ? thread.from : thread.to).applyMatrix4(inverse);
      }
      if (fixed) film.fixed = target;
      else film.free = target;
    }
  }

  /** A cut can hit the detached part again in the same tick. Keep the end
   * on the fragment made from that bone, at its original world location. */
  fragment(old: Object3D, piece: FlyingPiece): void {
    if (!piece.alive || piece.dry) return;
    this.tissue?.fragment(old, piece);
    this.folds?.fragment(old, piece);
    if (!this.live) return;
    for (const film of this.films) {
      if (film.free !== old) continue;
      old.updateWorldMatrix(true, false);
      rot.copy(piece.q).invert();
      for (let i = 0; i < film.size; i++)
        film.threads[i]!.to.applyMatrix4(old.matrixWorld).sub(piece.p).applyQuaternion(rot);
      film.piece = piece;
      film.generation = piece.generation;
      film.free = null;
    }
  }

  /** A recycled bone or retired piece cannot pull on its previous occupant. */
  forget(root: Object3D): void {
    this.tissue?.forget(root);
    this.folds?.forget(root);
    if (!this.live) return;
    for (const f of this.films) {
      if (!f.size) continue;
      for (const end of [f.fixed, f.free]) {
        let node = end;
        while (node && node !== root) node = node.parent;
        if (node) { this.retire(f); break; }
      }
    }
  }

  /** Only a resolved contact on one of the existing owners can interrupt a join. */
  strike(root: Object3D, at: Vector3, damage: DamageInfo): void {
    if (this.folds && !damage.flurrySlice && !damage.source.startsWith('execute_'))
      this.folds.strike(root, at, damage.dir, damage.force);
  }

  private retire(f: Film): void {
    this.live--;
    f.clear();
  }

  clear(): void {
    this.tissue?.clear();
    this.folds?.clear();
    for (const f of this.films) f.clear();
    this.live = 0;
  }

  append(buf: Float32Array, count: number, limit: number, now: number): number {
    this.folds?.draw(now);
    this.tissue?.draw(now, this.folds);
    if (!this.live) return count;
    for (const film of this.films) {
      const { fixed, free, piece } = film;
      if (!fixed) continue;
      const age = now - film.start;
      if (age < 0 || age > 0.39 || !fixed.parent || !fixed.visible || (free && (!free.parent || !free.visible)) ||
          (piece && (!piece.alive || piece.dry || piece.generation !== film.generation))) {
        this.retire(film);
        continue;
      }
      // Loose parts can move between the physics update and the next draw.
      fixed.updateWorldMatrix(true, false);
      free?.updateWorldMatrix(true, false);
      let active = false;
      for (let i = 0; i < film.size; i++) {
        const t = film.threads[i]!;
        if (t.broken === Infinity) continue;
        a.copy(t.from).applyMatrix4(fixed.matrixWorld);
        if (piece) b.copy(t.to).applyQuaternion(piece.q).add(piece.p);
        else b.copy(t.to).applyMatrix4(free!.matrixWorld);
        const gap = a.distanceTo(b);
        if (gap > 1.35 || !Number.isFinite(gap)) { t.broken = Infinity; continue; }
        const pull = Math.min(1, gap / t.reach);
        const sag = Math.min(gap * 0.29, 0.009 + 3.6 * age * age) * (1.2 - 0.54 * pull) * t.weight;
        if (t.broken < 0) {
          // Estimate velocity at the neck so the drop inherits translation
          // and spin of both endpoints. Two renders of a tick sample it once.
          const dt = now - t.sample;
          if (dt > 0) {
            p.lerpVectors(a, b, 0.5);
            p.y -= sag;
            delta.subVectors(p, t.centre).multiplyScalar(1 / dt).clampLength(0, 7);
            t.speed.lerp(delta, 0.72);
            // Only the component across the chord bows the strand out.
            // Its delayed belly must still meet both moving ends.
            delta.subVectors(b, a);
            t.lag.copy(t.speed).addScaledVector(delta, -t.speed.dot(delta) / Math.max(1e-8, gap * gap))
              .multiplyScalar(-0.013 * t.weight).clampLength(0, Math.min(0.059, gap * 0.27));
            t.centre.copy(p);
            t.sample = now;
          }
          if (gap < t.reach && age < t.delay) {
            active = true;
            if (gap < 0.014 || count + 9 > limit) continue;
            for (let j = 0; j <= 8; j++) {
              const s = j / 8, waist = 4 * s * (1 - s);
              p.lerpVectors(a, b, s).addScaledVector(t.lag, waist);
              p.y -= sag * waist;
              const bead = j === 4 ? 0.34 * pull : 0;
              point(buf, count++, p, s, t.width * (1 + bead - (0.35 + 0.51 * pull) * waist));
            }
            continue;
          }
          // An unseparated pair must never eject anything.
          if (gap < 0.014) { t.broken = Infinity; continue; }
          t.broken = now;
          t.centre.add(t.lag);
          if (i + 1 === film.size && DevFlags.shedDrops) this.release?.(t.centre, t.speed);
        }
        const time = now - t.broken;
        if (time > 0.094) continue;
        active = true;
        if (count + 8 > limit) continue;
        // Shorten from the broken centre towards each moving end.
        for (let k = 0; k < 2; k++) {
          const hold = 1 - time / (k ? 0.074 : 0.094);
          if (hold < 0.08) continue;
          const base = k ? b : a;
          for (let j = 0; j <= 3; j++) {
            const s = j / 3;
            p.lerpVectors(base, t.centre, s * hold * hold * 0.96);
            p.y -= (1 - hold) * 0.035 * s;
            point(buf, count++, p, s, t.width * (j === 3 ? 0.72 : 1 - 0.94 * s) * (0.23 + 0.77 * hold));
          }
        }
      }
      if (!active) this.retire(film);
    }
    return count;
  }
}
