import { SECTORS } from './solidDamage';

const MAX_POINTS = 6 * SECTORS;
const seen = new Uint16Array(MAX_POINTS * MAX_POINTS);
const ring = new Uint16Array(4);

/** One Catmull–Clark pass over a closed tetrahedral boundary. The fit
 * owns an immutable stencil. Position, surface coordinates and subsequent
 * moving poses use that same stencil, including around exposed ends. */
export class SolidSkin {
  readonly triangles: Uint16Array;
  readonly parent: Uint8Array;
  readonly size: number;
  private readonly neighbors: Uint16Array;
  private readonly degree: Uint8Array;
  private readonly edgeStart: number;

  constructor(private readonly count: number, private readonly faces: Uint8Array) {
    const quads = faces.length / 6;
    this.edgeStart = count + quads;
    // Every edge of this boundary has exactly two incident faces.
    this.size = this.edgeStart + quads * 2;
    this.parent = new Uint8Array(this.size);
    this.degree = new Uint8Array(count);
    this.neighbors = new Uint16Array(quads * 8);
    this.triangles = new Uint16Array(quads * 24);
    for (let i = 0; i < count; i++) this.parent[i] = i;
    seen.fill(0);
    let cursor = this.edgeStart;
    for (let q = 0; q < quads; q++) {
      const face = count + q;
      this.parent[face] = faces[q*6];
      for (let k = 0; k < 4; k++) {
        const a = faces[q*6 + (k === 3 ? 5 : k)];
        const b = faces[q*6 + (k === 2 ? 5 : (k+1) % 4)];
        const key = Math.min(a,b) * MAX_POINTS + Math.max(a,b);
        let e = seen[key];
        if (!e) {
          seen[key] = e = cursor++;
          this.parent[e] = a;
          const j = (e - this.edgeStart) * 4;
          this.neighbors[j] = a;
          this.neighbors[j+1] = b;
          this.neighbors[j+2] = face;
        } else this.neighbors[(e - this.edgeStart)*4 + 3] = face;
        this.degree[a]++;
        ring[k] = e;
      }
      for (let k = 0; k < 4; k++) {
        const a = faces[q*6 + (k === 3 ? 5 : k)], i = q*24 + k*6;
        this.triangles[i] = this.triangles[i+3] = a;
        this.triangles[i+1] = ring[k];
        this.triangles[i+2] = this.triangles[i+4] = face;
        this.triangles[i+5] = ring[(k+3) % 4];
      }
    }
  }

  project(control: Float32Array, out: Float32Array): void {
    const { count, faces, neighbors, degree, edgeStart } = this;
    out.fill(0, 0, 3 * count);
    for (let i = 0, j = count*3; i < faces.length; i += 6, j += 3) {
      const a = faces[i]*3, b = faces[i+1]*3, c = faces[i+2]*3, d = faces[i+5]*3;
      for (let k = 0; k < 3; k++) out[j+k] = 0.25 * (control[a+k] + control[b+k] + control[c+k] + control[d+k]);
    }
    for (let i = 0, j = edgeStart*3; i < neighbors.length; i += 4, j += 3) {
      const a = neighbors[i]*3, b = neighbors[i+1]*3, c = neighbors[i+2]*3, d = neighbors[i+3]*3;
      for (let k = 0; k < 3; k++) {
        const f = 0.5 * (out[c+k] + out[d+k]);
        out[j+k] = 0.25 * (control[a+k] + control[b+k]) + 0.5*f;
        out[a+k] += control[b+k] + f;
        out[b+k] += control[a+k] + f;
      }
    }
    for (let i = 0; i < count; i++) {
      const inv = 1 / degree[i];
      for (let k = 3*i; k < 3*i+3; k++) out[k] = out[k]*inv*inv + control[k]*(1 - 2*inv);
    }
  }
}
