/** Two asymmetrical lobes sharing a moving ridge. Each has an unstitched
 * ring at both ends of the centre. The four pairs of rings coincide until
 * their corresponding stitches fail. One shared material, one batch. */
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, NoBlending, Vector3 as V } from 'three';
import { clamp, mulberry32 } from '../../core/math';
import { stumpMaterial, type StumpPatch } from './material';
import type { Fold } from './separationFold';

const STEPS = 12, ROWS = 13, SPANS = 10, RINGS = ROWS + SPANS;
const LANE = STEPS * RINGS + 4, VERTS = LANE * 2, INDEX = STEPS * (6 * SPANS * 2 + 4 * 3) * 2;
const ids = mulberry32(0xe28c23);
const tangent = new V(), side = new V(), normal = new V(), p = new V();
const along = (r: number) => r - (r >= 3 ? 1 : 0) - (r >= 10 ? 1 : 0);
const tipIndex = (r: number) => r === 2 ? 0 : r === 3 ? 1 : r === 9 ? 2 : 3;
const cosine = Array.from({ length: STEPS }, (_, i) => Math.cos(i * 2 * Math.PI / STEPS));
const sine = Array.from({ length: STEPS }, (_, i) => Math.sin(i * 2 * Math.PI / STEPS));
const girth = [1.24, 1.03, 0.73, 0.73, 0.94, 1.15, 1.32, 1.29, 0.95, 0.69, 0.69, 1.14, 1.18];

export function foldMesh(patch?: StumpPatch, geometry?: BufferGeometry): Mesh {
  const original = Math.random;
  try {
    Math.random = ids;
    // A floor stain projects onto any opaque surface within 3 cm of its
    // plane, enough to erase a resting flap. Use a dedicated, fully opaque
    // depth-writing material at the start of the post-decal pass.
    const isolated: StumpPatch = m => {
      const out = patch?.(m) ?? m;
      out.transparent = true;
      out.blending = NoBlending;
      return out;
    };
    return new Mesh(geometry ?? new BufferGeometry(), stumpMaterial({ neck: 0xffffff, head: 0xffffff, limb: true, rest: true }, isolated));
  } finally { Math.random = original; }
}

export class FoldSurface {
  readonly mesh: Mesh;
  readonly pos: BufferAttribute;
  readonly normal: BufferAttribute;
  private dirty = false;

  constructor(limit: number, patch?: StumpPatch) {
    const m = this.mesh = foldMesh(patch);
    m.name = 'stump:fold';
    m.frustumCulled = false;
    m.receiveShadow = true;
    m.renderOrder = -5;
    const g = m.geometry;
    const attr = (name: string, n: number) => {
      const a = new BufferAttribute(new Float32Array(limit * VERTS * n), n);
      g.setAttribute(name, a);
      return a;
    };
    this.pos = attr('position', 3).setUsage(DynamicDrawUsage);
    this.normal = attr('normal', 3).setUsage(DynamicDrawUsage);
    const rest = attr('aRest', 3), tissue = attr('aTis', 4), coat = attr('aCoat', 4), color = attr('color', 3);
    const indices: number[] = [];
    for (let h = 0; h < limit * 2; h++) {
      const lane = h & 1;
      for (let r = 0; r < RINGS; r++) {
        const base = h * LANE + r * STEPS;
        const t = (r >= ROWS ? r - ROWS + 0.5 : along(r)) / SPANS;
        if (r === 2 || r === 3 || r === 9 || r === 10) {
          const tip = h * LANE + RINGS * STEPS + tipIndex(r);
          color.setXYZ(tip, 0.23, 0.01, 0.013);
          rest.setXYZ(tip, lane * 0.07, t * 0.19, 0);
          tissue.setXYZW(tip, 0.85, 0, 0, 0);
          coat.setXYZW(tip, 0.93, 0, 0, 0.27);
          for (let j = 0; j < STEPS; j++) {
            const next = base + ((j + 1) % STEPS);
            if (r === 2 || r === 9) indices.push(tip, base + j, next);
            else indices.push(tip, next, base + j);
          }
        }
        for (let j = 0; j < STEPS; j++) {
          const i = base + j;
          // One raised sheath runs along the heavier lobe. Shorter ridges
          // turn in from either edge and disappear under its wet backing.
          const ridge = lane ? j === 3 || j === 8 : j === 2 || j === 9;
          const pale = ridge ? (lane ? 0.19 : 0.53) * (0.73 + 0.27 * Math.sin(11 * t + j)) : j === 1 || j === 10 ? 0.08 : 0.015;
          const grain = 0.81 + 0.15 * Math.sin(t * 22 + j * 13.4) + 0.04 * Math.cos(t * 42 + j * 2.1);
          const tone = grain * (lane ? 0.71 : 0.99) * (0.66 + 0.34 * Math.sin(Math.PI * t));
          color.setXYZ(i, (0.54 + pale * 0.42) * tone, (0.015 + pale * 0.38) * tone, (0.023 + pale * 0.28) * tone);
          rest.setXYZ(i, cosine[j]! * 0.022 + lane * 0.07, t * 0.19, sine[j]! * 0.014);
          tissue.setXYZW(i, ridge ? 0.52 : 0.98, 0, 0, 0);
          coat.setXYZW(i, ridge ? 0.84 : 0.67, 0, 0, (1 - Math.sin(t * Math.PI)) * 0.4 + (j === 5 ? 0.24 : 0));
          if (r === 2 || r === 9 || r >= 12) continue;
          const other = base + ((j + 1) % STEPS);
          const mid = (ROWS + along(r) - r) * STEPS;
          indices.push(i, other, i + mid, other, other + mid, i + mid,
            i + mid, other + mid, i + STEPS, other + mid, other + STEPS, i + STEPS);
        }
      }
    }
    g.setIndex(indices);
  }

  write(fold: Fold, slot: number): void {
    if (fold.slot === slot && !fold.changed) return;
    fold.slot = slot;
    this.dirty = true;
    const x = fold.points;
    for (let lane = 0; lane < 2; lane++) {
      const base = slot * VERTS + lane * LANE;
      side.set(1, 0, 0);
      for (let r = 0; r < ROWS; r++) {
        const i = 2 * r + lane;
        const nearA = r === 2 || r === 3, nearB = r === 9 || r === 10;
        const end = r < 6 ? lane : lane + 2;
        const tied = !!(fold.held & (1 << end));
        const tip = !tied && (nearA || nearB);
        const before = (nearA || nearB) && tied ? (nearA ? 1 : 8)
          : r === 0 || r === 3 || r === 10 ? r : r - 1;
        const after = (nearA || nearB) && tied ? (nearA ? 4 : 11)
          : r === 2 || r === 9 || r === 12 ? r : r + 1;
        tangent.subVectors(x[2 * after + lane]!, x[2 * before + lane]!).normalize();
        if (tangent.lengthSq() < 0.9) tangent.set(0, 1, 0);
        const ref = tied && (nearA || nearB) ? (nearA ? 2 : 9) : r;
        p.subVectors(x[ref * 2 + 1]!, x[ref * 2]!).projectOnPlane(tangent);
        if (p.lengthSq() > 1e-7) side.copy(p).normalize();
        normal.crossVectors(tangent, side);
        if (normal.lengthSq() < 1e-6) {
          side.set(0, 1, 0);
          if (Math.abs(tangent.y) > 0.85) side.set(1, 0, 0);
          normal.crossVectors(tangent, side);
        }
        normal.normalize();
        side.crossVectors(normal, tangent);
        const tension = tied ? clamp(fold.tension[end]!) : 0;
        const pinch = tip ? 0.24 : nearA || nearB ? 0.84 - tension * 0.55 : 1 - tension * 0.22;
        const visible = r < 3 ? fold.ends[0].on : r > 9 ? fold.ends[1].on : true;
        const contour = 1 + (lane ? -0.13 : 0.12) * Math.sin(along(r) * 0.85);
        const width = visible ? fold.width * (lane ? 0.25 : 0.32) * girth[r]! * pinch * contour : 0;
        const thick = width * (lane ? 0.49 : 0.36) * (0.82 + 0.18 * Math.sin(Math.PI * ref / 12));
        const origin = r === 0 ? fold.ends[0].to[lane]! : r === 12 ? fold.ends[1].to[lane]! : x[i]!;
        const sign = r === 2 || r === 9 ? 1 : -1;
        if (nearA || nearB) {
          const centre = base + RINGS * STEPS + tipIndex(r);
          p.copy(origin).addScaledVector(tangent, tip && visible ? sign * fold.width * 0.058 : 0);
          this.pos.setXYZ(centre, p.x, p.y, p.z);
          this.normal.setXYZ(centre, sign * tangent.x, sign * tangent.y, sign * tangent.z);
        }
        for (let j = 0; j < STEPS; j++) {
          const out = base + r * STEPS + j;
          const c = cosine[j]!, s = sine[j]!;
          const ridge = (lane ? j === 3 || j === 8 : j === 2 || j === 9) ? 1.25 : 0.94;
          const lip = tip && visible ? sign * fold.width *
            (0.059 + 0.08 * Math.sin(4.78 * j + 7.1 * lane) + (ridge > 1 ? 0.17 : 0)) : 0;
          p.copy(origin).addScaledVector(side, c * width).addScaledVector(normal, s * thick * ridge).addScaledVector(tangent, lip);
          this.pos.setXYZ(out, p.x, p.y, p.z);
          p.copy(side).multiplyScalar(c * (lane ? 0.49 : 0.36)).addScaledVector(normal, s / ridge).normalize();
          this.normal.setXYZ(out, p.x, p.y, p.z);
        }
      }
      // Round each span with one bounded Catmull–Rom sample. The solved
      // rings stay pinned. Neither tangent crosses an open stitch.
      const tiedA = fold.held & (1 << lane), tiedB = fold.held & (4 << lane);
      for (let r = 0; r < 12; r++) {
        if (r === 2 || r === 9) continue;
        const prev = r === 0 ? 0 : r === 3 ? (tiedA ? 1 : 3) : r === 10 ? (tiedB ? 8 : 10) : r - 1;
        const next = r === 11 ? 12 : r === 1 ? (tiedA ? 4 : 2) : r === 8 ? (tiedB ? 11 : 9) : r + 2;
        for (let j = 0; j < STEPS; j++) {
          const i = base + r * STEPS + j, mid = base + (ROWS + along(r)) * STEPS + j;
          p.fromBufferAttribute(this.pos, i).add(side.fromBufferAttribute(this.pos, i + STEPS));
          normal.copy(p).sub(side.fromBufferAttribute(this.pos, base + prev * STEPS + j))
            .sub(side.fromBufferAttribute(this.pos, base + next * STEPS + j))
            .multiplyScalar(0.0625).clampLength(0, fold.width * 0.035);
          p.multiplyScalar(0.5).add(normal);
          this.pos.setXYZ(mid, p.x, p.y, p.z);
          normal.fromBufferAttribute(this.normal, i).add(side.fromBufferAttribute(this.normal, i + STEPS)).normalize();
          this.normal.setXYZ(mid, normal.x, normal.y, normal.z);
        }
      }
    }
  }

  flush(count: number): void {
    this.mesh.visible = count > 0;
    this.mesh.geometry.setDrawRange(0, count * INDEX);
    if (!this.dirty) return;
    this.pos.needsUpdate = this.normal.needsUpdate = true;
    this.dirty = false;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    if (!Array.isArray(this.mesh.material)) this.mesh.material.dispose();
  }
}
