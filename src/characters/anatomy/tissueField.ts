/**
 * A pair of eight-sector disks joined by 24 tetrahedra. The outer material
 * pulls each rim back into the pose. A contact loads the front first, then
 * inertia and signed-volume constraints move the backing and the rim.
 *
 * Coordinates here are in patch radii in a stationary material frame. Only
 * displacements go to the renderer. Skinning carries them with the pose.
 */
import { Vector3 as V } from 'three';
import { Gore5 } from '../../core/gore5';
import { Family, type DamageFamily } from '../../gore/damageFamily';
import type { BodyVolumes } from './volumeField';
import type { MaterialCuts } from './cutField';
import type { DamageCell } from './damageMemory';
import { adjacentSite, collectSheet, TissueCoupling, TissueNetwork } from './tissueCoupling';
import { WoundKind, WoundRegion, type WoundSpec } from './wounds';

export const TISSUE_PATCHES = Gore5.tissue ? 4 : 2;
export const TISSUE_TEXELS = 20; // centre/radius, inward axis/breaks, two disks of nine offsets
const STEP = 1 / 120;
export const TISSUE_SETTLE = 0.39;
const R = 0.54, D = 0.55;
const rest: V[] = [];
const links: { a: number; b: number; len: number; k: number; cut: number }[] = [];
const cells: { a: number; b: number; c: number; d: number; v: number; cut: number }[] = [];
const x = new V(), y = new V(), z = new V();
const u = new V(), v = new V(), w = new V();
const ga = new V(), gb = new V(), gc = new V(), gd = new V();
function link(a: number, b: number, k: number, cut = 0): void {
  links.push({ a, b, k, cut, len: rest[a]!.distanceTo(rest[b]!) });
}
function tet(a: number, b: number, c: number, d: number, cut: number): void {
  u.subVectors(rest[b]!, rest[a]!);
  v.subVectors(rest[c]!, rest[a]!);
  w.subVectors(rest[d]!, rest[a]!);
  cells.push({ a, b, c, d, cut, v: ga.crossVectors(u, v).dot(w) });
}
for (let j = 0; j < 2; j++) {
  rest.push(new V(0, 0, D * j));
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    rest.push(new V(R * Math.cos(a), R * Math.sin(a), D * j));
  }
}
link(0, 9, 0.12);
for (let i = 0; i < 8; i++) {
  const a = i + 1, b = (i + 1) % 8 + 1;
  const left = 1 << i, right = 1 << (b - 1);
  for (let j = 0; j < 2; j++) {
    const t = j * 9;
    link(t, a + t, j ? 0.19 : 0.14, left << (j * 8));
    link(a + t, b + t, 0.23);
  }
  link(a, a + 9, 0.14);
  link(a, b + 9, 0.07);
  link(b, a + 9, 0.07);
  link(a, 9, 0.065, left);
  link(a + 9, 0, 0.065, left << 8);
  // A missing face releases pressure on its side of the prism. The
  // cross brace is tied to the two diagonally opposite spokes.
  tet(0, a, b, 9, left | right);
  tet(a, b, 9, a + 9, left | (right << 8));
  tet(b, 9, a + 9, b + 9, (left | right) << 8);
}

/** Same material frame as the fitted edges and the shader. */
function frame(c: DamageCell): void {
  z.set(c.nx, c.ny, c.nz).normalize();
  x.set(0, 1, 0);
  if (Math.abs(z.y) >= 0.9) x.set(1, 0, 0);
  x.cross(z).normalize();
  y.crossVectors(x, z);
}

/** Smooth displacement of the fitted rim at the failed spokes. */
export function splitAt(c: DamageCell, dir: V, deep = false): number {
  const mask = c.breaks >> (deep ? 8 : 0);
  if (!(mask & 255)) return 0;
  frame(c);
  const f = (Math.atan2(dir.dot(y), dir.dot(x)) * (4 / Math.PI) + 8) % 8;
  const i = Math.floor(f), t = f - i;
  const a = (mask >> i) & 1, b = (mask >> ((i + 1) & 7)) & 1;
  return a + (b - a) * (t * t * (3 - 2 * t));
}

const load = rest.map(() => new V());
const patchRadius = (c: DamageCell) => Math.min(0.144, 0.058 + 1.42 * c.radius);

/** Rupture spokes on the same side as the fitted cut. Otherwise a single
 * overlapping high-detail patch could reconnect the separated material. */
export function cutSpokes(c: DamageCell, cuts: MaterialCuts): boolean {
  if (!c.surface || c.breaks === 65535) return false;
  frame(c);
  const prev = c.breaks, size = patchRadius(c);
  for (let h = 0; h < 16; h++) {
    if (c.breaks & (1 << h)) continue;
    const p = rest[1 + h + (h >> 3)]!;
    u.copy(x).multiplyScalar(p.x).addScaledVector(y, p.y).addScaledVector(z, p.z * 0.24);
    if (cuts.crosses(c, c.cx + u.x * size, c.cy + u.y * size, c.cz + u.z * size)) c.breaks |= 1 << h;
  }
  return c.breaks !== prev;
}

/** Displace the current material, including the incoming motion left
 * from a recent contact. Use the same steps at every detail level. */
function stress(c: DamageCell, hit: WoundSpec, family: DamageFamily, moving: Patch, travel?: V): number {
  frame(c);
  const radius = patchRadius(c);
  const residual = moving.cell === c ? moving.radius / radius : 0;
  const dx = travel ? travel.dot(x) : 0, dy = travel ? travel.dot(y) : 0;
  u.set(hit.cx - c.cx, hit.cy - c.cy, hit.cz - c.cz);
  const ox = u.dot(x) / radius, oy = u.dot(y) / radius;
  const strong = family === Family.heavy || family === Family.blast;
  const edge = family === Family.edge || hit.kind === WoundKind.gash;
  const mag = Math.min(0.55, 0.24 + 4.8 * hit.radius + 0.83 * hit.depth + (strong ? 0.095 : 0));
  const tx = dx * (edge ? 0.85 : 0.56) + ox * 0.7, ty = dy * (edge ? 0.85 : 0.56) + oy * 0.7;
  const push = hit.kind === WoundKind.exit ? -0.84 : edge ? 0.42 : 1;
  for (let j = 0; j < 2; j++) {
    const base = j * 9, scale = mag * (j ? 0.46 + 0.37 * (1 - c.muscle) : 1);
    const centre = load[base]!.set(tx, ty, push).multiplyScalar(scale);
    const weak = j ? 1 - c.muscle : 1 - c.skin;
    for (let i = 0; i < 8; i++) {
      const p = rest[base + i + 1]!, q = load[base + i + 1]!;
      const share = Math.min(0.56, Math.max(0.04, 0.18 + 1.3 * (ox * p.x + oy * p.y)));
      q.copy(centre).multiplyScalar(share);
      const spread = scale * (0.13 + 0.22 * weak);
      q.x += p.x * spread;
      q.y += p.y * spread;
      const bit = 1 << (i + j * 8);
      if (!(c.breaks & bit)) {
        u.set(p.x + q.x - centre.x, p.y + q.y - centre.y, q.z - centre.z);
        if (residual) {
          const n = base + i + 1;
          // The leading deformation is the current edge relative to its
          // centre plus a fraction of the most recent relative motion.
          v.subVectors(moving.p[n]!, moving.p[base]!);
          w.subVectors(moving.prev[n]!, moving.prev[base]!);
          u.addScaledVector(v, 1.5 * residual).addScaledVector(w, -0.5 * residual);
          u.x -= p.x * residual;
          u.y -= p.y * residual;
        }
        const stretch = u.length() / R - 1;
        // Sample material variation at the original site. An intact face
        // can take a light load without opening a whole unsupported lip.
        const grain = Math.sin(2.39 * i + 1.85 * j + c.cx * 96.1 + c.cy * 62.9 + c.cz * 54.7);
        const intact = c.hits === 1 && !edge && !strong ? 0.075 : 0;
        // Once the centre has gone, the short surviving links take the
        // remaining load. Repeated strain can exhaust the last of them.
        const fatigue = Math.min(0.14, Math.max(0, c.hits - (j ? 4 : 2)) * 0.024);
        const limit = (j ? 0.38 : 0.445) - weak * (j ? 0.25 : 0.215) + grain * 0.068 + intact - fatigue;
        if (stretch > limit) c.breaks |= bit;
      }
      if (c.breaks & bit) {
        // Once a spoke parts the rim retracts instead of stretching back
        // through the gap, even on later contacts.
        q.x += p.x * scale * 0.32;
        q.y += p.y * scale * 0.32;
      }
    }
  }
  return radius;
}

class Patch {
  cell?: DamageCell;
  radius = 0;
  born = 0;
  readonly axes: [V, V, V] = [new V(), new V(), new V()];
  readonly p = rest.map(r => r.clone());
  readonly prev = rest.map(r => r.clone());

  bind(c: DamageCell, radius: number, now: number): void {
    if (c !== this.cell) {
      for (let i = 0; i < rest.length; i++) {
        this.p[i]!.copy(rest[i]!);
        this.prev[i]!.copy(rest[i]!);
      }
      frame(c);
      this.axes[0].copy(x);
      this.axes[1].copy(y);
      this.axes[2].copy(z);
    } else if (this.radius !== radius) {
      // Growth changes the domain, not the displacement or momentum in metres.
      for (let i = 0; i < rest.length; i++) {
        this.p[i]!.lerp(rest[i]!, 1 - this.radius / radius);
        this.prev[i]!.lerp(rest[i]!, 1 - this.radius / radius);
      }
    }
    this.cell = c;
    this.born = now;
    this.radius = radius;
  }

  impulse(): void {
    for (let i = 0; i < rest.length; i++) {
      const q = load[i]!;
      this.p[i]!.addScaledVector(q, 0.47);
      this.prev[i]!.addScaledVector(q, 0.27);
    }
  }

  project(): void {
    const p = this.p, mask = this.cell!.breaks;
    for (const l of links) {
      if (l.cut & mask) continue;
      const a = p[l.a]!, b = p[l.b]!;
      u.subVectors(b, a);
      const delta = (1 - l.len / Math.max(0.0001, u.length())) * l.k;
      a.addScaledVector(u, delta);
      b.addScaledVector(u, -delta);
    }
    for (const t of cells) {
      if (t.cut & mask) continue;
      const a = p[t.a]!, b = p[t.b]!, c = p[t.c]!, d = p[t.d]!;
      u.subVectors(b, a); v.subVectors(c, a); w.subVectors(d, a);
      gb.crossVectors(v, w); gc.crossVectors(w, u); gd.crossVectors(u, v);
      ga.copy(gb).add(gc).add(gd).negate();
      const k = 0.26 * (t.v - gd.dot(w)) / (ga.lengthSq() + gb.lengthSq() + gc.lengthSq() + gd.lengthSq() + 0.001);
      a.addScaledVector(ga, k); b.addScaledVector(gb, k);
      c.addScaledVector(gc, k); d.addScaledVector(gd, k);
    }
    // Repeated simultaneous contacts cannot invert the whole patch.
    for (let i = 0; i < p.length; i++) {
      const q = p[i]!, r = rest[i]!;
      u.subVectors(q, r);
      if (u.lengthSq() > 0.09) q.copy(r).add(u.setLength(0.3));
    }
  }

  predict(): void {
    for (let i = 0; i < rest.length; i++) {
      const q = this.p[i]!, prev = this.prev[i]!;
      u.subVectors(q, prev);
      prev.copy(q);
      q.addScaledVector(u, 0.88).lerp(rest[i]!, i % 9 ? 0.055 : 0.029);
    }
  }

  write(data: Float32Array, at: number, now: number): void {
    const c = this.cell!;
    frame(c);
    data[at++] = c.cx; data[at++] = c.cy; data[at++] = c.cz; data[at++] = this.radius;
    z.toArray(data, at);
    data[at + 3] = c.breaks;
    at += 4;
    const size = this.radius * Math.min(1, (TISSUE_SETTLE + this.born - now) * 16);
    for (let i = 0; i < rest.length; i++) {
      u.subVectors(this.p[i]!, rest[i]!);
      v.copy(x).multiplyScalar(u.x).addScaledVector(y, u.y).addScaledVector(z, u.z);
      v.multiplyScalar(size).toArray(data, at);
      at += 4;
    }
  }
}

export function canLoad(c: DamageCell, hit: WoundSpec): boolean {
  return c.surface && c.bone >= 0 && c.radius >= 0.006 && !(hit.regions & (WoundRegion.cranial | WoundRegion.channel))
    && hit.kind !== WoundKind.sear;
}

/** Only short-lived handoffs need motion. Keep the two Verlet samples
 * together in the material frame so a new pose cannot invent velocity. */
export interface TissueFrame {
  clock: number;
  sites: { slot: number; order: number; born: number; radius: number; nodes: Float64Array }[];
}

/** Actual motion is local and short-lived. Only torn connectivity persists. */
export class TissueField {
  lastTissueAt = -Infinity;
  private readonly patches: Patch[] = [];
  private next = 0;
  private clock = -Infinity;
  private readonly coupling = Gore5.tissue ? undefined : new TissueCoupling();
  private readonly network = Gore5.tissue ? new TissueNetwork() : undefined;
  private readonly sheet: DamageCell[] = [];
  private readonly distances: number[] = [];
  private readonly ordered: Patch[] = [];
  private dirty = false;
  private coupled?: BodyVolumes;

  connect(bulk: BodyVolumes | undefined): void {
    this.coupled = bulk?.coupled ? bulk : undefined;
    // A limb can inherit pressure from the trunk without inheriting
    // the actual surface wound. Continue it on the same fixed clock.
    if (this.coupled && this.coupled.born > this.lastTissueAt) {
      if (this.lastTissueAt === -Infinity) this.clock = this.coupled.clock;
      this.lastTissueAt = this.coupled.born;
      this.dirty = true;
    }
  }
  reconnect(): void {
    this.network?.bind(this.ordered, undefined, this.coupled?.cuts);
  }

  /** Share the existing negative-radius signal with sleeping material.
   * A settled contour never asks the scheduler to rank or step it. */
  showRest(visible: boolean): void {
    if (!this.uploaded && (visible || this.lastTissueAt === -Infinity)) {
      this.data[this.first + 3] = visible ? -1 : 0;
    }
  }
  private uploaded = 0;
  constructor(private readonly data: Float32Array, private readonly first: number) {}

  /** The material clock is shared by both sides of a bridge. Hidden
   * patches skip presentation entirely. Only a later contact during their
   * brief lifetime can require catching up a missed step. */
  beforeMaterialChange(now: number): void {
    // Catch up before strike(), slot recycling or a new cut changes
    // support at the contact. A missed draw must not backdate wear.
    if (this.coupled && this.dirty && this.clock < now) this.advance(now);
  }

  removeHidden(hidden: Uint8Array): void {
    if (!this.coupled) return;
    for (const p of this.patches) if (p.cell && hidden[p.cell.bone]) p.cell = undefined;
  }

  private advance(now: number): void {
    let moving = this.coupled?.moving(now) ?? false;
    // A patch expiring between two draws may still have carried load
    // during the earlier fixed steps. Retire it at its own timestamp.
    const catchUp = this.coupled && now - this.lastTissueAt < TISSUE_SETTLE;
    for (const p of this.patches) {
      if (now < this.clock - 0.00001 || !p.cell?.visible || (!catchUp && now - p.born >= TISSUE_SETTLE)) p.cell = undefined;
      else moving = true;
    }
    if (!moving) { this.clock = now; return; }
    while (this.clock + STEP <= now + 1e-8) {
      this.clock += STEP;
      for (const p of this.patches) if (p.cell) {
        if (catchUp && this.clock - p.born >= TISSUE_SETTLE) p.cell = undefined;
        else p.predict();
      }
      if (this.network) this.network.step(rest);
      else this.coupling!.solve(rest, false);
      if (this.coupled?.step(this.clock, this.patches, rest) && this.coupled.cuts) {
        for (const p of this.patches) if (p.cell) cutSpokes(p.cell, this.coupled.cuts);
        this.reconnect();
      }
      for (const p of this.patches) if (p.cell) p.project();
    }
    if (catchUp) for (const p of this.patches) if (now - p.born >= TISSUE_SETTLE) p.cell = undefined;
  }

  hit(c: DamageCell, hit: WoundSpec, family: DamageFamily, now: number, close: boolean, travel?: V,
      cells?: readonly DamageCell[]): void {
    this.advance(now);
    if (this.network) this.loadSheet(c, hit, family, now, cells ?? [], travel);
    else this.loadPair(c, hit, family, now, cells, travel);
    if (!close || this.first + 4 * TISSUE_TEXELS * TISSUE_PATCHES > this.data.length) return;
    this.lastTissueAt = now;
    this.dirty = true;
  }

  private loadPair(c: DamageCell, hit: WoundSpec, family: DamageFamily, now: number,
      cells?: readonly DamageCell[], travel?: V): void {
    const other = cells && cells.length > 1 ? adjacentSite(c, cells) : undefined;
    let i = this.patches.findIndex(p => p.cell === c);
    if (i < 0) {
      const free = this.patches.findIndex(p => !p.cell);
      i = free < 0 ? this.next : free;
      if (other && this.patches[i]?.cell === other) i = 1 - i;
    }
    const p = this.patches[i] ??= new Patch();
    this.next = 1 - i;
    const radius = stress(c, hit, family, p, travel);
    p.bind(c, radius, now);
    p.impulse();
    if (other) {
      const b = this.patches[this.next] ??= new Patch();
      b.bind(other, patchRadius(other), now);
      this.coupling!.bind(p, b);
      this.coupling!.solve(rest, true);
      b.project();
    } else {
      this.coupling?.bind();
    }
    p.project();
  }

  /** Reserve every member before choosing a victim. A new contact can
   * interrupt a moving branch without replacing its strain or velocity. */
  private loadSheet(c: DamageCell, hit: WoundSpec, family: DamageFamily, now: number,
      cells: readonly DamageCell[], travel?: V): void {
    collectSheet(c, cells, this.sheet, this.distances, TISSUE_PATCHES);
    this.ordered.length = 0;
    for (const site of this.sheet) {
      let same: Patch | undefined, free: Patch | undefined, oldest: Patch | undefined;
      for (const p of this.patches) {
        if (p.cell === site) { same = p; break; }
        if (!p.cell) free ??= p;
        else if (!this.sheet.includes(p.cell) && (!oldest || p.born < oldest.born)) oldest = p;
      }
      let patch = same ?? free;
      if (!patch && this.patches.length < TISSUE_PATCHES) {
        patch = new Patch();
        this.patches.push(patch);
      }
      patch ??= oldest!;
      if (site === c) {
        patch.bind(c, stress(c, hit, family, patch, travel), now);
        patch.impulse();
      } else patch.bind(site, patchRadius(site), now);
      this.ordered.push(patch);
    }
    // Keep disconnected motion playing when there is capacity.
    for (const p of this.patches) if (p.cell && !this.sheet.includes(p.cell)) this.ordered.push(p);
    this.network!.bind(this.ordered, rest, this.coupled?.cuts);
  }

  update(now: number, close = true): boolean {
    if (!this.dirty) return false;
    this.dirty = false;
    if (close) this.advance(now);
    // A dense prefix lets the vertex shader stop after a single read on
    // an idle character. Physical slots do not move under active links.
    let written = 0;
    for (let i = 0; i < this.patches.length; i++) {
      const at = this.first + 4 * TISSUE_TEXELS * (this.network ? written : i);
      const patch = this.patches[i]!;
      if (close && patch.cell) {
        patch.write(this.data, at, now);
        written++;
        this.dirty = true;
      } else if (!this.network) {
        this.data[at + 3] = 0;
      }
    }
    if (this.network && written < this.uploaded) {
      const stride = 4 * TISSUE_TEXELS;
      this.data.fill(0, this.first + stride * written, this.first + stride * this.uploaded);
    }
    // A negative radius means displaced material without a local disk.
    // Keep the single-read early exit for the idle majority.
    if (this.coupled && !written) {
      this.dirty = close && this.coupled.moving(now);
      this.data[this.first + 3] = this.dirty ? -1 : 0;
    }
    this.uploaded = written;
    if (!this.dirty) this.lastTissueAt = -Infinity;
    return true;
  }

  /** No snapshot allocation for sleeping bodies or unrelated detached parts.
   * A cut receives only sites on its own bone chain, in original slot order. */
  capture(now: number, chain?: Uint8Array): TissueFrame | undefined {
    if (!this.network || now < this.clock - 1e-8 || now - this.lastTissueAt >= TISSUE_SETTLE) return;
    let frame: TissueFrame | undefined;
    for (const p of this.patches) {
      if (!p.cell?.visible || (chain && !chain[p.cell.bone]) || now - p.born >= TISSUE_SETTLE) continue;
      frame ??= { clock: this.clock, sites: [] };
      const nodes = new Float64Array(rest.length * 6);
      for (let i = 0; i < rest.length; i++) {
        p.p[i]!.toArray(nodes, i * 6);
        p.prev[i]!.toArray(nodes, i * 6 + 3);
      }
      frame.sites.push({ slot: p.cell.slot, order: this.ordered.indexOf(p), born: p.born, radius: p.radius, nodes });
    }
    return frame;
  }

  /** Reconnect a fresh book without stress, an extra solve or a new contact.
   * Slot numbers identify the original copied cells, never the source objects. */
  resume(frame: TissueFrame, cells: readonly DamageCell[], now: number): void {
    if (!this.network || now < frame.clock - 1e-8 || frame.sites.length > TISSUE_PATCHES) return;
    this.clock = frame.clock;
    for (const site of frame.sites) {
      if (now < site.born || now - site.born >= TISSUE_SETTLE) continue;
      const cell = cells.find(c => c.visible && c.slot === site.slot);
      if (!cell) continue;
      const p = this.patches[this.ordered.length] ??= new Patch();
      p.bind(cell, site.radius, site.born);
      for (let i = 0; i < rest.length; i++) {
        p.p[i]!.fromArray(site.nodes, i * 6);
        p.prev[i]!.fromArray(site.nodes, i * 6 + 3);
      }
      this.lastTissueAt = Math.max(this.lastTissueAt, site.born);
      let at = 0;
      while (at < this.ordered.length && this.distances[at]! < site.order) at++;
      this.ordered.splice(at, 0, p);
      this.distances.splice(at, 0, site.order);
    }
    this.distances.length = 0;
    if (this.ordered.length) {
      this.network.bind(this.ordered);
      this.dirty = true;
    }
  }

  clear(): void {
    this.lastTissueAt = -Infinity;
    for (const p of this.patches) p.cell = undefined;
    if (this.patches.length || this.coupled) this.data.fill(0, this.first, this.first + 4 * TISSUE_TEXELS * TISSUE_PATCHES);
    this.dirty = false;
    this.clock = -Infinity;
    this.coupling?.bind();
    this.network?.clear();
    this.coupled = undefined;
    this.sheet.length = this.ordered.length = this.distances.length = 0;
    this.next = this.uploaded = 0;
  }
}
