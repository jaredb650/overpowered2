import { Gore8 } from '../../core/gore8';
import { pressMounted } from './mountedPressure';
import { Gore7 } from '../../core/gore7';
import { followFrame, packMounted } from './mountedMotion';
import { Gore6 } from '../../core/gore6';
import { MaterialLinks, type MovingPatch } from './materialLinks';
import { Matrix4, Quaternion, Vector3, type Object3D } from 'three';
import { cornerMask, type MaterialCuts, type SectionCuts } from './cutField';
import { Family, type DamageFamily } from '../../gore/damageFamily';
import type { DamageCell } from './damageMemory';
import { HEAD_PAIRS, HEAD_REGION, regionOfBone, type VolumeShape } from './volumeShape';
import { cap, compress, footprint, SupportLoad } from './volumeContact';
import { composeShape, takeSet } from './plasticity';
import { sampleEdges, unloadEdges } from './strain';
import { charge, release } from './traverse';
import { WoundKind, type WoundSpec } from './wounds';

const STEP = 1 / 120;
export const VOLUME_LIFE = 0.32;
const SLOTS = 2;
const clamp = (a: number, max: number) => Math.min(max, Math.max(0, a));

/** Velocities are metres per fixed step. The fourth displacement component
 * is remaining support. Zero disconnects every incident edge and cell. */
export interface VolumeState {
  region: number;
  hot: boolean;
  clock: number;
  born: number;
  u: Float32Array;
  v: Float32Array;
  mounted?: Float32Array;
  release?: Float32Array;
  charged?: boolean;
}

/** The same trilinear basis distributes a contact and samples the resulting
 * motion. Material removed at older sites weakens pressure and shear here
 * even after those sites leave the detailed surface simulation. */
function deposit(s: VolumeShape, m: VolumeState, c: DamageCell, amount: number, loss: number,
    slide = 0, travel?: Vector3, cut?: SectionCuts): void {
  const y = clamp((c.cy - s.base) * s.invHeight, s.y - 1);
  const j = Math.min(Math.floor(y), s.y - 2), fy = y - j;
  const row = j * 4, r = s.rows;
  const cx = r[row] * (1 - fy) + r[row + 4] * fy;
  const cz = r[row + 1] * (1 - fy) + r[row + 5] * fy;
  const dx = r[row + 2] * (1 - fy) + r[row + 6] * fy;
  const dz = r[row + 3] * (1 - fy) + r[row + 7] * fy;
  const x = clamp((c.cx - cx) * dx + (s.x - 1) * 0.5, s.x - 1);
  const z = clamp((c.cz - cz) * dz + (s.z - 1) * 0.5, s.z - 1);
  const i = Math.min(Math.floor(x), s.x - 2), fx = x - i;
  const k = Math.min(Math.floor(z), s.z - 2), fz = z - k;
  const base = (j * s.z + k) * s.x + i, code = cut?.plane?.[base];
  const side = code ? cornerMask(code, cut.junction?.[base], fx, fy, fz) : 255;
  const inv = 1 / (Math.max(fx, 1 - fx) * Math.max(fy, 1 - fy) * Math.max(fz, 1 - fz));
  // Oblique contacts shear the grid along the surviving surface. Strip
  // the normal component from travel so a frontal contact keeps its depth.
  const along = travel ? travel.x * c.nx + travel.y * c.ny + travel.z * c.nz : 0;
  const inward = amount - slide * along;
  const ix = c.nx * inward + (travel?.x ?? 0) * slide;
  const iy = c.ny * inward + (travel?.y ?? 0) * slide;
  const iz = c.nz * inward + (travel?.z ?? 0) * slide;
  const { u, v } = m;
  for (let t = 0; t < 8; t++) {
    if (!(side & (1 << t))) continue;
    const a = t & 1, b = t >> 1 & 1, d = t >> 2;
    const n = (((j + d) * s.z + k + b) * s.x + i + a) * 4;
    if (!u[n + 3]) continue;
    const w = (a ? fx : 1 - fx) * (b ? fz : 1 - fz) * (d ? fy : 1 - fy) * inv;
    if (loss) u[n + 3] = Math.min(u[n + 3], 1 - loss * w);
    if (!amount) continue;
    const drive = w * (0.5 + 0.5 * u[n + 3]);
    u[n] += drive * ix;
    u[n + 1] += drive * iy;
    u[n + 2] += drive * iz;
    v[n] += drive * ix * 1.12;
    v[n + 1] += drive * iy * 1.12;
    v[n + 2] += drive * iz * 1.12;
    cap(u, n, 0.018 * s.scale);
    cap(v, n, 0.009 * s.scale);
  }
}

const slit = new Vector3(), inward = new Vector3(), across = new Vector3(), offset = new Vector3();
/** The finite sweep compresses the exposed side now. Opposing velocities
 * separate the two banks over the next steps. Uncut links push back. */
function sweep(s: VolumeShape, m: VolumeState, w: WoundSpec, force: number, travel: boolean): void {
  inward.set(w.nx, w.ny, w.nz).normalize();
  slit.set(w.hx, w.hy, w.hz);
  slit.addScaledVector(inward, -slit.dot(inward));
  const half = slit.length();
  slit.normalize();
  across.crossVectors(slit, inward).normalize();
  const { u, v } = m, p = s.positions;
  for (let n = 0; n < u.length; n += 4) {
    if (!u[n + 3]) continue;
    const i = n / 4 * 3;
    offset.set(p[i] - w.cx, p[i + 1] - w.cy, p[i + 2] - w.cz);
    const along = offset.dot(slit);
    const x = Math.max(0, Math.abs(along) - half);
    const y = offset.dot(across), z = offset.dot(inward);
    const d2 = (x * x + y * y) / (w.radius + s.scale * 0.095) ** 2 +
      (z / (0.068 * s.scale + w.depth * 0.78)) ** 2;
    if (d2 >= 1) continue;
    const kick = force * (1 - d2) * (0.65 + 0.35 * u[n + 3]);
    offset.copy(inward).multiplyScalar(0.65).addScaledVector(slit, 0.42).multiplyScalar(kick);
    u[n] += offset.x;
    u[n + 1] += offset.y;
    u[n + 2] += offset.z;
    // The hot edge contracts as it cools. A cold edge pulls apart.
    const pull = w.kind === WoundKind.sear ? -0.51 : 1.36;
    const apart = (y < 0 ? -1 : 1) * kick * pull;
    if (travel) charge(m, n, along, half, across, apart);
    else offset.addScaledVector(across, apart);
    v[n] += offset.x;
    v[n + 1] += offset.y;
    v[n + 2] += offset.z;
    cap(u, n, 0.018 * s.scale);
    cap(v, n, 0.009 * s.scale);
  }
}

// Shared scratch, overwritten for each grid. Transport is only needed on
// a boundary between rig rows. Elsewhere both endpoints use the same axes.
const pose = new Matrix4(), other = new Quaternion(), difference = new Vector3();
const lowerToUpper: Quaternion[] = [], upperToLower: Quaternion[] = [];
const transformed = new Float64Array(16);

function fitPose(s: VolumeShape, bones: readonly Object3D[]): void {
  for (let j = 1; j < s.y; j++) {
    if (s.bones[j] === s.bones[j - 1]) continue;
    const a = bones[s.bones[j]], b = bones[s.bones[j - 1]];
    const q = lowerToUpper[j] ??= new Quaternion();
    if (a && b) {
      q.setFromRotationMatrix(pose.extractRotation(a.matrixWorld)).invert();
      q.multiply(other.setFromRotationMatrix(pose.extractRotation(b.matrixWorld))).normalize();
    } else q.identity();
    (upperToLower[j] ??= new Quaternion()).copy(q).invert();
  }
}

/** Fixed-step linearized elasticity about the animated bind pose. Shear
 * travels along edges. Pressure resists volume change across all eight
 * corners at once. Both terms exchange equal and opposite momentum. */
function solve(s: VolumeShape, m: VolumeState, cuts?: SectionCuts, bones?: readonly Object3D[]): boolean {
  const { u, v } = m, { links, corners: g, anchoring } = s;
  if (m.charged) release(m, s.scale);
  if (bones) fitPose(s, bones);
  for (let t = 0; t < links.length; t += 2) {
    const a = links[t], b = links[t + 1];
    const k = 0.058 * Math.min(u[a + 3], u[b + 3]) * (cuts ? 1 - cuts.edge[t >> 1] / 255 : 1);
    if (!k) continue;
    const bend = bones && s.crossing[t >> 1];
    if (bend) {
      difference.fromArray(u, b).applyQuaternion(lowerToUpper[bend]!);
      difference.x -= u[a];
      difference.y -= u[a + 1];
      difference.z -= u[a + 2];
      difference.multiplyScalar(k);
      v[a] += difference.x;
      v[a + 1] += difference.y;
      v[a + 2] += difference.z;
      difference.applyQuaternion(upperToLower[bend]!);
      v[b] -= difference.x;
      v[b + 1] -= difference.y;
      v[b + 2] -= difference.z;
      continue;
    }
    const fx = (u[b] - u[a]) * k;
    const fy = (u[b + 1] - u[a + 1]) * k;
    const fz = (u[b + 2] - u[a + 2]) * k;
    v[a] += fx; v[a + 1] += fy; v[a + 2] += fz;
    v[b] -= fx; v[b + 1] -= fy; v[b + 2] -= fz;
  }

  // Cells in the same slab share a bone pair. VolumeShape packs each
  // corner as [integer offset, gx, gy, gz], lower four corners first.
  const slab = 32 * (s.x - 1) * (s.z - 1);
  for (let row = 1, t = 0; row < s.y; row++) {
    const rotation = bones && s.bones[row] !== s.bones[row - 1] ? upperToLower[row] : undefined;
    const end = row * slab;
    for (; t < end; t += 32) {
      let strain = 0, support = 1;
      // Only those four gradients need transport at a joint. Keep the
      // eight additions in packing order and reuse the rotated gradients.
      let h = t;
      if (rotation) for (; h < t + 16; h += 4) {
        const a = g[h] | 0;
        support = Math.min(support, u[a + 3]);
        difference.fromArray(g, h + 1).applyQuaternion(rotation).toArray(transformed, h - t);
        strain += difference.x * u[a] + difference.y * u[a + 1] + difference.z * u[a + 2];
      }
      for (; h < t + 32; h += 4) {
        const a = g[h] | 0;
        support = Math.min(support, u[a + 3]);
        strain += g[h + 1] * u[a] + g[h + 2] * u[a + 1] + g[h + 3] * u[a + 2];
      }
      if (!support) continue;
      const pressure = -0.23 * strain * support * (cuts ? 1 - cuts.pressure[t >> 5] / 255 : 1);
      h = t;
      if (rotation) for (; h < t + 16; h += 4) {
        const a = g[h] | 0;
        v[a] += transformed[h - t] * pressure;
        v[a + 1] += transformed[h - t + 1] * pressure;
        v[a + 2] += transformed[h - t + 2] * pressure;
      }
      for (; h < t + 32; h += 4) {
        const a = g[h] | 0;
        v[a] += g[h + 1] * pressure;
        v[a + 1] += g[h + 2] * pressure;
        v[a + 2] += g[h + 3] * pressure;
      }
    }
  }

  const prior = cuts && Gore6.strain && sampleEdges(u);
  for (let n = 0; n < u.length; n += 4) {
    const spring = anchoring[n >> 2];
    for (let d = n; d < n + 3; d++) {
      v[d] = (v[d] - u[d] * spring) * 0.903;
      u[d] += v[d];
    }
    cap(u, n, 0.018 * s.scale);
    if (cuts && Gore6.plastic && u[n + 3] > 0 && u[n + 3] < 0.91) takeSet(cuts, s.scale, u, n);
  }
  return !!prior && unloadEdges(s, cuts!, u, prior, bones && lowerToUpper, bones && upperToLower);
}

function trim(s: VolumeShape, m: VolumeState, mask: number, hidden?: Uint8Array): boolean {
  let any = false;
  const width = 4 * s.x * s.z;
  for (let j = 0; j < s.y; j++) {
    const b = s.bones[j];
    if (!(mask & (1 << b)) || hidden?.[b]) {
      m.u.fill(0, j * width, (j + 1) * width);
      m.v.fill(0, j * width, (j + 1) * width);
      if (m.mounted) m.mounted.fill(0, j * width * 1.5, (j + 1) * width * 1.5);
      if (m.charged) m.release!.fill(0, j * width, (j + 1) * width);
    } else if (m.u[j * width + 3]) any = true;
  }
  return any;
}

function fresh(m: VolumeState, now: number): boolean {
  return now >= m.clock - 1e-8 && now >= m.born && now - m.born < VOLUME_LIFE;
}

/** Keep the full precision solve and snapshot. Only the transient draw
 * payload is compressed. Signed 12-bit x and z share one exact float.
 * At normal scale rounding is under 8 microns. Heights and all 24 bits
 * of each dividing plane remain exact. */
function writeHead(data: Float32Array, at: number, s: VolumeShape, u: Float32Array, planes: DrawPlanes, cuts?: SectionCuts) {
  const base = at + 4 + s.rows.length, unit = s.scale / 65536;
  data[at + 2] = unit;
  for (let i = 0; i < u.length; i += 4) {
    const j = base + (i >> 1);
    const x = clamp(Math.round(u[i] / unit) + 2048, 4095);
    const z = clamp(Math.round(u[i + 2] / unit) + 2048, 4095);
    data[j] = x + z * 4096;
    data[j + 1] = u[i + 1];
  }
  const first = base + HEAD_PAIRS * 4;
  for (let i = 0; i < s.corners.length; i += 32) {
    const n = s.corners[i];
    const code = cuts?.plane?.[n >> 2];
    data[first + (i >> 5)] = code && u[n + 3] ? planes.write(code, cuts.junction?.[n >> 2]) : 0;
  }
}

/** A single plane still fits the signed support channel. A second cut
 * through the same cell points into spare instance texels. Store four
 * plane codes per texel and negate the fourth when a second one follows.
 * If no texel is free, preserve the oldest split in the renderer. The
 * solver always applies the entire intersection. */
class DrawPlanes {
  private cursor: number;
  constructor(private readonly data: Float32Array, private readonly base: number, private readonly tail: number,
              private end: number) {
    this.cursor = tail;
  }

  reset(): void {
    if (this.cursor > this.tail) this.data.fill(0, this.tail, this.cursor);
    this.cursor = this.tail;
  }

  limit(end: number): boolean {
    this.end = end;
    return this.cursor > end;
  }

  write(first: number, others?: readonly number[]): number {
    if (!others?.length) return -first;
    const at = this.cursor, size = others.length > 3 ? 8 : 4;
    if (at + size > this.end) return -first;
    this.cursor += size;
    this.data[at] = first;
    this.data[at + 1] = others[0];
    this.data[at + 2] = others[1] ?? 0;
    this.data[at + 3] = (others[2] ?? 0) * (size === 8 ? -1 : 1);
    if (size === 8) {
      this.data[at + 4] = others[3];
      this.data[at + 5] = others[4] ?? 0;
      this.data[at + 6] = others[5] ?? 0;
      this.data[at + 7] = 0;
    }
    return -(at - this.base) / 4096;
  }
}

export class BodyVolumes {
  cuts?: MaterialCuts;
  private loadPatch?: SupportLoad;
  // Cold limbs only test their root. A transmitted impulse wakes the
  // relevant grid without creating a wound or resetting its clock.
  private readonly grid: (VolumeState | undefined)[] = [];
  private readonly links?: MaterialLinks;
  private readonly planes: DrawPlanes;
  private settled = 0;
  get hasSet(): boolean { return this.settled !== 0; }
  private scope = -1;
  get coupled(): boolean { return !!this.links; }
  get born(): number { return this.active[0]?.born ?? -Infinity; }
  get clock(): number { return this.active[0]?.clock ?? -Infinity; }
  moving(now: number): boolean { return now >= this.born && now < this.born + VOLUME_LIFE; }
  private readonly storage: VolumeState[] = [];
  private readonly active: VolumeState[] = [];
  constructor(private readonly shapes: readonly VolumeShape[], private readonly data: Float32Array,
      private readonly first: number, private readonly hidden?: Uint8Array, private readonly bones?: readonly Object3D[],
      tail = data.length, end = data.length) {
    this.planes = new DrawPlanes(data, first, tail, end);
    if (Gore6.tissue) this.links = new MaterialLinks(shapes, bones);
  }

  private take(region: number, now: number): VolumeState {
    if (!this.links && this.active.length === SLOTS) {
      this.drop(this.active[0].born <= this.active[1].born ? 0 : 1);
    }
    const size = this.shapes[region].anchoring.length * 4;
    const m = this.storage[region] ??= {
      region, hot: false, born: now, clock: now, u: new Float32Array(size), v: new Float32Array(size),
    };
    m.mounted?.fill(0);
    if (m.charged) { m.release!.fill(0); m.charged = false; }
    this.active.push(m);
    this.grid[region] = m;
    return m;
  }

  private drop(i: number): void {
    const s = this.shapes[this.active[i].region], at = this.first + s.offset * 4;
    this.data.fill(0, at, at + s.words * 4);
    this.grid[s.region] = undefined;
    if (this.loadPatch?.region === s.region) this.loadPatch.region = -1;
    this.active[i] = this.active[this.active.length - 1];
    this.active.pop();
  }

  clear(): void {
    this.planes.reset();
    while (this.active.length) this.drop(this.active.length - 1);
    this.clearRest();
  }

  private clearRest(): void {
    if (!this.settled) return;
    for (const s of this.shapes) if (this.settled & (1 << s.region)) {
      const at = this.first + s.offset * 4;
      this.data.fill(0, at, at + s.words * 4);
    }
    this.settled = 0;
  }

  private advance(now: number, mask: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const m = this.active[i], s = this.shapes[m.region];
      if (!fresh(m, now) || !trim(s, m, mask, this.hidden)) { this.drop(i); continue; }
      if (this.links) continue;
      while (m.clock + STEP <= now + 1e-8) {
        solve(s, m);
        m.clock += STEP;
      }
    }
  }

  /** With coupling, the detailed sheet owns the single integration clock.
   * Every edge shares its load before any region moves. */
  step(time: number, patches: readonly MovingPatch[], rest: readonly Vector3[]): boolean {
    if (!this.links || !this.active.length) return false;
    this.advance(time, this.scope);
    this.links.begin(this.grid, patches, rest, this.scope, this.hidden, this.cuts);
    let parted = false;
    for (const m of this.active) {
      m.clock = time;
      if (this.loadPatch?.region === m.region) this.loadPatch.apply(time, this.shapes[m.region], m.u, m.v);
      if (!m.hot) continue;
      const shape = this.shapes[m.region], cuts = this.cuts?.sections[m.region];
      if (solve(shape, m, cuts, this.bones)) parted = true;
      if (Gore7.mounted && m.region === 0) {
        const motion = m.mounted ??= new Float32Array(m.u.length * 1.5);
        // Use this region's row rotations before the next solve reuses them.
        if (Gore8.pressure) pressMounted(shape, motion, m.u, m.v, cuts, this.bones && lowerToUpper);
        else followFrame(motion, m.u, shape.scale);
      }
    }
    this.links.end();
    return parted;
  }

  /** A repaired chain rejoins at rest, with its previous wear. Retain
   * both samples on the still-connected side of a partial separation. */
  chainChanged(now: number, cells: readonly DamageCell[], restored: boolean): void {
    if (this.loadPatch) this.loadPatch.region = -1;
    if (!this.links || !this.active.length) return;
    this.advance(now, this.scope);
    if (!restored || !this.active.length) return;
    const born = this.born, clock = this.clock;
    for (const s of this.shapes) {
      if (!(s.mask & this.scope)) continue;
      const m = this.grid[s.region];
      if (!m) {
        this.prepare(s, born, this.scope, cells, false).clock = clock;
        continue;
      }
      let changed = false;
      const width = s.x * s.z * 4;
      for (let j = 0; j < s.y; j++) {
        const b = s.bones[j];
        if (!(this.scope & (1 << b)) || this.hidden?.[b] || m.u[j * width + 3]) continue;
        for (let n = j * width + 3; n < (j + 1) * width; n += 4) m.u[n] = 1;
        changed = true;
      }
      if (changed) this.prepare(s, born, this.scope, cells, true);
    }
  }

  private prepare(s: VolumeShape, now: number, mask: number, cells: readonly DamageCell[], refresh: boolean): VolumeState {
    let m = this.grid[s.region];
    if (!m) {
      m = this.take(s.region, now);
      m.clock = now;
      m.hot = false;
      m.u.fill(0);
      m.v.fill(0);
      for (let n = 3; n < m.u.length; n += 4) m.u[n] = 1;
      trim(s, m, mask, this.hidden);
      refresh = true;
    }
    m.born = now;
    if (refresh) for (const site of cells) {
      if (!site.surface || regionOfBone(site.bone) !== s.region || !(mask & (1 << site.bone)) || this.hidden?.[site.bone]) continue;
      const loss = (1 - site.skin) * 0.14 + (1 - site.muscle) * 0.5 + (site.breaks ? 0.1 : 0);
      if (loss) deposit(s, m, site, 0, loss, 0, undefined, this.cuts?.sections[s.region]);
    }
    return m;
  }

  private load(s: VolumeShape, now: number, mask: number, cells: readonly DamageCell[], wear: boolean): VolumeState {
    this.scope = mask;
    this.advance(now, mask);
    const m = this.prepare(s, now, mask, cells, wear);
    m.hot = true;
    // The first rendered contact may precede the first 120 Hz solve. The
    // frame has already moved, but the attached mass is still at rest.
    if (Gore7.mounted && s.region === 0) m.mounted ??= new Float32Array(m.u.length * 1.5);
    if (this.links) for (const other of this.shapes) {
      if (other !== s && (other.mask & mask)) this.prepare(other, now, mask, cells, false);
    }
    return m;
  }

  press(now: number, bone: number, bind: Vector3, point: Vector3, inward: Vector3, drag: Vector3,
      strength: number, cells: readonly DamageCell[], mask: number, seconds = 0): boolean {
    const s = this.shapes[regionOfBone(bone)], joint = this.bones?.[bone];
    if (!this.links || !s || !joint || !(strength > 0) || !(mask & (1 << bone)) || this.hidden?.[bone] ||
        !footprint(s, this.cuts, bone, joint, bind, point, inward, drag)) return false;
    const m = this.load(s, now, mask, cells, false);
    if (seconds > 0) (this.loadPatch ??= new SupportLoad()).set(s, bone, now, seconds, strength, STEP);
    else compress(s, bone, m.u, m.v, strength);
    return true;
  }

  hit(now: number, c: DamageCell, w: WoundSpec, family: DamageFamily, cells: readonly DamageCell[],
      mask: number, travel?: Vector3, line = false, traverse = false): void {
    const region = regionOfBone(c.bone), s = this.shapes[region];
    if (!s || !(mask & (1 << c.bone)) || this.hidden?.[c.bone]) return;
    const m = this.load(s, now, mask, cells, true);
    // A broad impact has more mass to move when all regions participate.
    // Keep rapid and multi-contact loads separate and small enough to stack.
    const broad = family === Family.heavy || family === Family.blast || family === Family.vehicle;
    const energy = broad ? (this.links ? 2.1 : 1.35) :
      family === Family.edge || family === Family.spread ? 0.7 : 1;
    // The fitted skull starts stiff. The existing damage record, including
    // wear retained through a bake, changes how directly it yields.
    const shell = region === HEAD_REGION ? 1 - 0.57 * c.boneIntegrity : 1;
    const force = Math.min(0.006, 0.0016 + w.radius * 0.056 + w.depth * 0.006) * energy * s.scale * shell;
    if (line) return sweep(s, m, w, force * 1.4, traverse);
    const edge = family === Family.edge || w.kind === WoundKind.gash;
    deposit(s, m, c, force * (w.kind === WoundKind.exit ? -0.58 : edge ? 0.53 : 1), 0,
      force * (edge ? 0.94 : 0.43), travel, this.cuts?.sections[s.region]);
  }

  // The line history grows back towards the sparse planes. Only a live
  // overflow needs repacking. Do it before the old space is reassigned,
  // using the exact upload time and never stepping the solver twice.
  private uploaded = 0;
  limitPlanes(end: number): void {
    if (this.planes.limit(end)) this.pack(this.uploaded);
  }

  update(now: number, close: boolean, mask: number): void {
    if (!close) {
      this.clear();
      if (!Gore6.plastic || !this.cuts) return;
    } else this.advance(now, mask);
    this.scope = mask;
    this.pack(now);
  }

  private pack(now: number): void {
    this.uploaded = now;
    this.planes.reset();
    this.clearRest();
    for (const s of this.shapes) {
      const m = this.grid[s.region], section = this.cuts?.sections[s.region];
      const rest = Gore6.plastic && section?.rest;
      if (!m?.hot && !rest) continue;
      const at = this.first + s.offset * 4;
      const fade = m?.hot ? clamp((VOLUME_LIFE - (now - m.born)) / 0.065, 1) : 0;
      const u = rest ? composeShape(s, rest, this.scope, this.hidden, m?.hot ? m.u : undefined, fade) : m!.u;
      if (!u) continue;
      if (rest) this.settled |= 1 << s.region;
      this.data[at] = s.base;
      this.data[at + 1] = s.invHeight;
      this.data[at + 3] = rest ? 1 : fade;
      this.data.set(s.rows, at + 4);
      const plane = section?.plane;
      if (s.region === HEAD_REGION) {
        writeHead(this.data, at, s, u, this.planes, section);
        continue;
      }
      const base = at + 4 + s.rows.length;
      this.data.set(u, base);
      if (plane) for (let i = 0; i < plane.length; i++) {
        if (plane[i] && u[4 * i + 3]) this.data[base + 4 * i + 3] = this.planes.write(plane[i], section.junction?.[i]);
      }
      // composeShape has already faded the moving part when there is a
      // permanent deformation. Otherwise the header fades both together.
      if (s.region === 0 && m?.hot && m.mounted) packMounted(this.data, base, m.mounted, m.u, rest ? fade : 1);
    }
  }

  capture(now: number, mask: number): VolumeState[] | undefined {
    let result: VolumeState[] | undefined;
    for (const m of this.active) {
      const s = this.shapes[m.region];
      if (!m.hot || !(s.mask & mask) || !fresh(m, now)) continue;
      const copy = { ...m, u: m.u.slice(), v: m.v.slice(), mounted: m.mounted?.slice(),
        release: m.charged ? m.release!.slice() : undefined };
      if (trim(s, copy, mask)) (result ??= []).push(copy);
    }
    return result;
  }

  resume(now: number, state: readonly VolumeState[], mask: number, cells: readonly DamageCell[]): void {
    this.scope = mask;
    for (const saved of state) {
      const s = this.shapes[saved.region];
      if (!s || !(s.mask & mask) || !fresh(saved, now) || saved.u.length !== s.anchoring.length * 4 ||
          saved.v.length !== saved.u.length || this.active.some(m => m.region === saved.region)) continue;
      const m = this.take(saved.region, now);
      m.hot = true;
      m.clock = saved.clock;
      m.born = saved.born;
      m.u.set(saved.u);
      m.v.set(saved.v);
      if (Gore7.mounted && saved.region === 0) {
        const motion = m.mounted ??= new Float32Array(m.u.length * 1.5);
        if (saved.mounted?.length === motion.length) motion.set(saved.mounted);
        else {
          // Older snapshots had only the outer grid. Resume at its pose.
          for (let i = 0, j = 0; i < m.u.length; i += 4, j += 6) {
            motion[j] = m.u[i];
            motion[j + 1] = m.u[i + 1];
            motion[j + 2] = m.u[i + 2];
          }
        }
      }
      if (saved.charged && saved.release?.length === m.u.length && Gore6.traverse) {
        (m.release ??= new Float32Array(m.u.length)).set(saved.release);
        m.charged = true;
      }
      trim(s, m, mask, this.hidden);
    }
    if (this.links && this.active.length) for (const s of this.shapes) {
      if (this.grid[s.region] || !(s.mask & mask)) continue;
      const m = this.prepare(s, this.born, mask, cells, false);
      m.clock = this.clock;
    }
  }
}
