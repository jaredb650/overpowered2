/**
 * Armour plates: separate pieces with their own pools that sit over regions and shoot off when spent.
 * A plate takes the hit in full and shows it. Loose pieces use a cheap ballistic arc with no physics body.
 * A few damaged pieces can hang up on the wearer and strike other bodies before the pool retires them.
 *
 * They are bolted on over the baked armour, so they have to read as a heavier second layer of the same suit: curved
 * to the body, chamfered, ribbed and bolted, in the suit's own paint. The mesh is built once per spec and shared.
 */
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PlateFlakes } from './plateFlakes';
import { Gore6 } from '../core/gore6';
import { crackFinishEnabled, stressFinish } from '../characters/plateStress';
import { updatePackedNormals } from '../render/geometryNormals';
import { paintedPlate } from '../characters/plateFinish';
import { bakedHelmetShards, HELMET_WALL } from './helmetShards';
import { armorShell, plateSurface } from './armorShell';
import { HumanoidBone as B, type GoreRegion } from '../characters/rig';
import { rand, TAU } from '../core/math';
import type { CharacterInstance, Ctx, DamageInfo } from '../core/contracts';
import type { Enemy } from './Enemy';
import { PlateTether } from './plateTether';
import { carryMetalCuts, metalSource, pierceMetal, refitMetal, resetMetal } from './metalBore';
import { clearDecalAnchor } from '../render/Decals';

export interface PlatePaint {
  body: number;
  /** The central rib, a shade off the body. */
  rib: number;
  /** Worn paint along the chamfer. */
  edge: number;
  /** Bare metal studs. */
  bolt: number;
  /** Identification bars on the raised panels. */
  stripe: number;
}

export interface PlateSpec {
  /** Identifies the exact sculpt when two guards share a bone. */
  eliteSlot?: import('../characters/elite/shell').EliteSlot;
  /** Regions this plate covers. A hit on any of them spends it. */
  regions: readonly GoreRegion[];
  bone: number;
  /** Fraction of the enemy's max health. */
  hp: number;
  /** Width, height, and how far the plate stands off the body at its crown. */
  size: readonly [number, number, number];
  offset: readonly [number, number, number];
  /** Euler rotation in bone space. A plate is built facing +Z. */
  tilt?: readonly [number, number, number];
  /** Only stops hits arriving from this side of the bone, in character space. */
  facing?: 'front' | 'back';
  /** Slabs face +Z, sleeves wrap a limb, and the Brute's helmet surrounds the head. */
  shape: 'slab' | 'sleeve' | 'helmet';
  /** Special front panels on the soldier's carrier and Juggernaut's furnace. */
  face?: 'carrier' | 'furnace';
  paint: PlatePaint;
  /**
   * The socket of a baked prop he already wears there (a helmet on 'head'). When his archetype mounts one, that prop is the
   * plate's mesh, seated where it was mounted, and the slab above is only the fallback.
   */
  worn?: string;
  /** Bolted on over the others: a hit meets it before any other plate covering the same place. */
  over?: boolean;
  /** A piece of his outfit is this plate (characters/variants), by its model's name. It stays where the outfit seated it. */
  prop?: string;
  /** A wall and no plate: a medium round only wears it, a heavy one gets a third through, and it takes a blast from its front. */
  tough?: boolean;
  /** Ammunition: when it is shot off it goes up, and what it does then. */
  cookOff?: 'blast' | 'flash' | 'smoke';
}

export interface Plate {
  spec: PlateSpec;
  hp: number;
  mesh: THREE.Mesh;
  /** The mesh is his own worn prop at the bone's origin, not a slab at `spec.offset`. */
  worn?: boolean;
}

const _c = new THREE.Color();

class PlateBuilder {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  get vertexCount(): number { return this.pos.length / 3; }

  /** One flat triangle. */
  tri(a: readonly number[], b: readonly number[], c: readonly number[], color: number): void {
    this.pos.push(a[0]!, a[1]!, a[2]!, b[0]!, b[1]!, b[2]!, c[0]!, c[1]!, c[2]!);
    _c.setHex(color);
    for (let i = 0; i < 3; i++) this.col.push(_c.r, _c.g, _c.b);
  }

  quad(a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[], color: number): void {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }

  /** Builds the geometry centered around its own vertex centroid so shards tumble cleanly around their center of mass. */
  buildCentered(): { geometry: THREE.BufferGeometry; centroid: THREE.Vector3 } {
    const count = this.pos.length / 3;
    let cx = 0, cy = 0, cz = 0;
    if (count > 0) {
      for (let i = 0; i < this.pos.length; i += 3) {
        cx += this.pos[i]!;
        cy += this.pos[i + 1]!;
        cz += this.pos[i + 2]!;
      }
      cx /= count;
      cy /= count;
      cz /= count;
      for (let i = 0; i < this.pos.length; i += 3) {
        this.pos[i] = this.pos[i]! - cx;
        this.pos[i + 1] = this.pos[i + 1]! - cy;
        this.pos[i + 2] = this.pos[i + 2]! - cz;
      }
    }
    const geometry = this.build();
    geometry.computeBoundingBox();
    return { geometry, centroid: new THREE.Vector3(cx, cy, cz) };
  }
}

function darkenHex(hex: number, factor: number): number {
  const r = Math.round(((hex >> 16) & 0xff) * factor);
  const g = Math.round(((hex >> 8) & 0xff) * factor);
  const b = Math.round((hex & 0xff) * factor);
  return (r << 16) | (g << 8) | b;
}

/** Full-face Brute helmet. Cross sections in millimetres relative to the visor, +Z forward. */
function bruteProfile() {
  const point = (x: number, y: number, z: number) => [x / 1000, y / 1000, z / 1000];
  // A broad, almost flat face with clipped temples and a rounded nape.
  const ring = (y: number, width: number, front: number, back: number, rake = 0) => {
    const half = [[0, 1], [0.54, 0.94], [0.73, 0.81], [0.87, 0.62], [0.96, 0.41], [1, 0.18], [1, -0.12], [0.96, -0.4], [0.85, -0.65], [0.67, -0.84], [0.36, -0.96], [0, -1]];
    return [...half, ...half.slice(1, -1).reverse().map(([x, z]) => [-x, z])].map(([x, z]) =>
      point(x * width, y + rake * Math.abs(x), z * (z > 0 ? front : back)));
  };
  // The jaw steps back under the visor. The peaked brow projects over the glass.
  const hem = ring(-112, 110, 147, 116, 22);
  const jaw = ring(-93, 133, 176, 139, 16);
  const cheek = ring(-25, 142, 185, 151, 10);
  const chin = ring(-18, 136, 171, 148, 10);
  const brow = ring(17, 138, 174, 149, 14);
  const peak = ring(20, 155, 197, 162, 14);
  const brim = ring(33, 156, 195, 163, 14);
  const dome = ring(81, 144, 160, 151);
  const crown = ring(129, 102, 111, 112);
  const top = ring(146, 63, 68, 71);
  return { point, ring, hem, jaw, cheek, chin, brow, peak, brim, dome, crown, top };
}

function bruteHelmet(b: PlateBuilder, paint: PlatePaint): number {
  const { body, rib, edge, bolt, stripe } = paint;
  const iron = 0x28272b, rubber = 0x111218, glass = 0x090c13;
  const { point, ring, hem, jaw, cheek, chin, brow, peak, brim, dome, crown, top } = bruteProfile();
  const band = (lower: number[][], upper: number[][], color: number, face = color) => {
    for (let i = 0; i < lower.length; i++) {
      const j = (i + 1) % lower.length;
      b.quad(lower[i], lower[j], upper[j], upper[i], i < 2 || i >= lower.length - 2 ? face : color);
    }
  };

  band(hem, jaw, iron);
  band(jaw, cheek, body, rib);
  band(cheek, chin, edge);
  // Two central panes belong to the removable optics below.
  for (let i = 1; i < chin.length - 1; i++) {
    b.quad(chin[i], chin[i + 1], brow[i + 1], brow[i], i === 1 || i === chin.length - 2 ? glass : iron);
  }
  band(brow, peak, rubber);
  const trim = ring(25, 157, 198, 164, 14);
  band(peak, trim, iron);
  band(trim, brim, edge);
  const temple = ring(58, 153, 177, 160, 7);
  const skull = ring(107, 127, 136, 135);
  band(brim, temple, body);
  band(temple, dome, body);
  band(dome, skull, body);
  band(skull, crown, body);
  band(crown, top, body);
  for (let i = 0; i < top.length; i++) b.tri(top[i], top[(i + 1) % top.length], point(0, 148, 0), body);

  // A raised reinforcing strip runs over the crown and down to the back of the brim.
  const ridge = [[32, 195], [58, 177], [81, 160], [107, 136], [129, 111], [146, 68], [148, 0], [146, -71], [129, -112], [107, -135], [81, -151], [58, -160], [33, -163]];
  const rail = ridge.map(([y, z]) => {
    const dz = Math.sign(z) * Math.min(1, Math.abs(z) / 130);
    const dy = 1 - 0.65 * Math.abs(dz);
    return [-24, -17, -9, 9, 17, 24].map(x => {
      const lift = Math.abs(x) === 24 ? -7 : 9;
      return point(x, y + dy * lift, z + dz * lift);
    });
  });
  for (let i = 1; i < rail.length; i++) {
    const a = rail[i - 1], c = rail[i];
    for (let j = 0; j < 5; j++) b.quad(a[j], a[j + 1], c[j + 1], c[j], j === 2 ? stripe : j === 0 || j === 4 ? edge : iron);
  }
  for (const end of [rail[0], rail[rail.length - 1]]) b.quad(end[0], end[1], end[4], end[5], iron);

  // Recessed liner visible through the neck opening when the helmet comes off.
  const liner = ring(-95, 96, 130, 103, 22);
  const inside = ring(82, 111, 129, 125);
  band(liner, hem, rubber);
  band(inside, liner, rubber);
  for (let i = 0; i < inside.length; i++) b.tri(inside[(i + 1) % inside.length], inside[i], point(0, 124, 0), iron);

  for (const s of [-1, 1]) {
    // Vertical breathing slots follow the slope of the chin.
    for (let i = 0; i < 4; i++) {
      const x = 6 + i * 15;
      const vent = (dx: number, y: number) => point(s * (x + dx), y, 190 + 0.135 * y - 0.14 * (x + dx));
      b.quad(vent(0, -81 + i * 5), vent(8, -81 + i * 5), vent(8, -37), vent(0, -37), rubber);
    }

    // Stepped hinges, inset steel spindle and a painted locking tab.
    const disc = (x: number, r: number) => Array.from({ length: 16 }, (_, i) => {
      const a = (i + 0.5) * TAU / 16;
      return point(s * x, -16 + Math.cos(a) * r, 12 + Math.sin(a) * r);
    });
    const base = disc(128, 62), rim = disc(155, 62), cap = disc(164, 49), hub = disc(165, 25);
    band(base, rim, iron);
    band(rim, cap, edge);
    band(cap, hub, body);
    const spindle = disc(170, 18);
    band(hub, spindle, iron);
    for (let i = 0; i < spindle.length; i++) b.tri(spindle[i], spindle[(i + 1) % spindle.length], point(s * 171, -16, 12), bolt);
    b.quad(point(s * 165, -23, -31), point(s * 165, -23, -14), point(s * 165, -9, -14), point(s * 165, -9, -31), stripe);
  }
  // Keep the optics last so the damaged instance can drop them as one piece
  // while the metal housing still renders and receives armour hits.
  const lensStart = b.vertexCount;
  for (const i of [0, chin.length - 1]) {
    const j = (i + 1) % chin.length;
    b.quad(chin[i], chin[j], brow[j], brow[i], glass);
  }
  for (const s of [-1, 1]) {
    const lens = (y: number, h: number, z: number, color: number) =>
      b.quad(point(s * 5, y, z), point(s * 70, y + 9, z - 8), point(s * 70, y + 9 + h, z - 8), point(s * 5, y + h, z), color);
    lens(-8, 13, 175, 0xff3015);
    lens(1, 3, 176, 0xffad63);
  }
  return lensStart;
}

const geometries = new WeakMap<PlateSpec, THREE.BufferGeometry>();

export function plateGeometry(spec: PlateSpec): THREE.BufferGeometry {
  let g = geometries.get(spec);
  if (g) return g;
  if (spec.shape === 'helmet') {
    const b = new PlateBuilder();
    const lensStart = bruteHelmet(b, spec.paint);
    g = toCreasedNormals(b.build(), 0.85);
    g.userData.lensStart = lensStart;
  } else {
    g = armorShell(spec);
  }
  geometries.set(spec, g);
  return g;
}

export interface ShardVariant {
  readonly geometry: THREE.BufferGeometry;
  /** Local centroid offset on the unbroken plate/helmet. */
  readonly offset: THREE.Vector3;
  /** Outward unit direction for diverging shatter velocity. */
  readonly dir: THREE.Vector3;
}

export function isHelmetPlate(spec: PlateSpec): boolean {
  return spec.regions.includes('head');
}

const shardCache = new Map<string, Map<number, readonly ShardVariant[]>>();
const shardKeys = new WeakMap<PlateSpec, string>();

/**
 * What a plate's splinters depend on, as text. Fitting a man in the Elites' or the swordsmen's armour makes a spec of his own, so
 * remembered by the spec itself every plate he lost built its splinters again, and left the last ones on the graphics card for good.
 */
function shardKey(spec: PlateSpec): string {
  let key = shardKeys.get(spec);
  if (key === undefined) {
    const { shape, face, facing, bone, eliteSlot, size, paint } = spec;
    shardKeys.set(spec, key = JSON.stringify([shape, face, facing, bone, eliteSlot, size.map(v => Math.round(v * 1e4)), paint, isHelmetPlate(spec)]));
  }
  return key;
}

/** Take four panels per fragment from the same cross sections as the live Brute.
 * The two-way split runs between the eyes. With three, the face comes off whole. */
function bruteShards(paint: PlatePaint, count: number, lostLens: boolean): ShardVariant[] {
  const { hem, jaw, chin, brow, brim, dome, crown } = bruteProfile();
  const rings = [hem, jaw, chin, brow, brim, dome, crown];
  const steps = count === 2 ? [0, 1, 5, 8, 11, 14, 17, 21] : [19, 21, 0, 1, 3, 5, 7, 9, 11, 13, 15, 17];
  const { body, rib, edge, bolt, stripe } = paint;
  const liner = 0x111218, steel = 0x28272b;
  const top = [0, 0.148, 0];
  const inset = ([x, y, z]: number[]) => {
    const k = 1 - HELMET_WALL / Math.hypot(x, y, z);
    return [x * k, y * k, z * k];
  };
  return Array.from({ length: count }, (_, part) => {
    const b = new PlateBuilder();
    for (let i = 4 * part; i < 4 * part + 4; i++) {
      const u = steps[i], v = steps[(i + 1) % steps.length];
      const front = u === 0 || v === 0;
      const colors = [steel, front ? rib : body, front ? 0x090c13 : steel, edge, body, body];
      for (let j = 0; j < rings.length - 1; j++) {
        if (front && j === 2 && lostLens) continue;
        const lo = rings[j], hi = rings[j + 1];
        b.quad(lo[u], lo[v], hi[v], hi[u], colors[j]);
      }
      b.tri(crown[u], crown[v], top, body);
      if (front) {
        const s = u === 0 ? 1 : -1;
        if (!lostLens) {
          b.quad([s * 0.005, -0.008, 0.175], [s * 0.07, 0.001, 0.167], [s * 0.07, 0.014, 0.167], [s * 0.005, 0.005, 0.175], 0xff3015);
        }
        for (const x of [0.012, 0.039]) {
          const vent = (x: number, y: number) => [s * x, y, 0.19 + 0.135 * y - 0.14 * x];
          b.quad(vent(x, -0.076), vent(x + 0.011, -0.076), vent(x + 0.011, -0.038), vent(x, -0.038), liner);
        }
        // The stripe splits only when the visor does.
        if (count === 2 || s > 0) {
          const left = count === 3 || s < 0 ? -0.012 : 0;
          const right = s > 0 ? 0.012 : 0;
          const rail = [[0.033, 0.199], [0.082, 0.165], [0.134, 0.115], [0.157, 0]];
          for (let j = 1; j < rail.length; j++) {
            const a = rail[j - 1], c = rail[j];
            b.quad([left, ...a], [right, ...a], [right, ...c], [left, ...c], stripe);
          }
        }
      }
      if (u === 5 || u === 17) {
        const s = u === 5 ? 1 : -1;
        const rim = (a: number) => [s * 0.158, -0.016 + 0.06 * Math.cos(a), 0.012 + 0.06 * Math.sin(a)];
        for (let j = 0; j < 6; j++) b.tri(rim(j * TAU / 6), rim((j + 1) * TAU / 6), [s * 0.171, -0.016, 0.012], j % 3 ? edge : bolt);
      }
    }
    for (const end of [4 * part, (4 * part + 4) % steps.length]) {
      const seam = [...rings.map(r => r[steps[end]]), top];
      for (let j = 1; j < seam.length; j++) {
        if (j === 3) continue; // No steel across the visor slit.
        const a = seam[j - 1], c = seam[j];
        b.quad(a, c, inset(c), inset(a), steel);
      }
    }
    const { geometry, centroid } = b.buildCentered();
    const dir = centroid.clone().setY(0).normalize().setY(0.35).normalize();
    return { geometry, offset: centroid, dir };
  });
}

/** Crooked fracture seam curves across a plate in normalized (u, v) in [-1, 1]. */
function seamU(v: number): number {
  return 0.05 + 0.14 * Math.sin(v * 4.9 + 0.7) + 0.08 * Math.cos(v * 9.1 - 0.4);
}
function seamV(u: number): number {
  return -0.04 + 0.14 * Math.sin(u * 4.5 - 0.5) + 0.08 * Math.cos(u * 8.7 + 0.9);
}

interface PatchBounds {
  uMin: (v: number) => number;
  uMax: (v: number) => number;
  vMin: (u: number) => number;
  vMax: (u: number) => number;
  cutLeft: boolean;
  cutRight: boolean;
  cutBottom: boolean;
  cutTop: boolean;
}

function seamVLow(u: number): number {
  return -0.36 + 0.11 * Math.sin(u * 4.7 + 0.6) + 0.06 * Math.cos(u * 8.9 - 0.5);
}
function seamVHigh(u: number): number {
  return 0.34 + 0.11 * Math.sin(u * 4.3 - 0.8) + 0.06 * Math.cos(u * 8.3 + 0.7);
}

function platePatches(count: number, wide: boolean): PatchBounds[] {
  const neg = () => -1;
  const pos = () => 1;
  if (count <= 2) {
    if (wide) {
      return [
        { uMin: neg, uMax: seamU, vMin: neg, vMax: pos, cutLeft: false, cutRight: true, cutBottom: false, cutTop: false },
        { uMin: seamU, uMax: pos, vMin: neg, vMax: pos, cutLeft: true, cutRight: false, cutBottom: false, cutTop: false },
      ];
    }
    return [
      { uMin: neg, uMax: pos, vMin: seamV, vMax: pos, cutLeft: false, cutRight: false, cutBottom: true, cutTop: false },
      { uMin: neg, uMax: pos, vMin: neg, vMax: seamV, cutLeft: false, cutRight: false, cutBottom: false, cutTop: true },
    ];
  }
  if (count === 3) {
    return [
      { uMin: neg, uMax: seamU, vMin: seamV, vMax: pos, cutLeft: false, cutRight: true, cutBottom: true, cutTop: false },
      { uMin: seamU, uMax: pos, vMin: seamV, vMax: pos, cutLeft: true, cutRight: false, cutBottom: true, cutTop: false },
      { uMin: neg, uMax: pos, vMin: neg, vMax: seamV, cutLeft: false, cutRight: false, cutBottom: false, cutTop: true },
    ];
  }
  if (count >= 6) {
    return [
      { uMin: neg, uMax: seamU, vMin: seamVHigh, vMax: pos, cutLeft: false, cutRight: true, cutBottom: true, cutTop: false },
      { uMin: seamU, uMax: pos, vMin: seamVHigh, vMax: pos, cutLeft: true, cutRight: false, cutBottom: true, cutTop: false },
      { uMin: neg, uMax: seamU, vMin: seamVLow, vMax: seamVHigh, cutLeft: false, cutRight: true, cutBottom: true, cutTop: true },
      { uMin: seamU, uMax: pos, vMin: seamVLow, vMax: seamVHigh, cutLeft: true, cutRight: false, cutBottom: true, cutTop: true },
      { uMin: neg, uMax: seamU, vMin: neg, vMax: seamVLow, cutLeft: false, cutRight: true, cutBottom: false, cutTop: true },
      { uMin: seamU, uMax: pos, vMin: neg, vMax: seamVLow, cutLeft: true, cutRight: false, cutBottom: false, cutTop: true },
    ];
  }
  return [
    { uMin: neg, uMax: seamU, vMin: seamV, vMax: pos, cutLeft: false, cutRight: true, cutBottom: true, cutTop: false },
    { uMin: seamU, uMax: pos, vMin: seamV, vMax: pos, cutLeft: true, cutRight: false, cutBottom: true, cutTop: false },
    { uMin: neg, uMax: seamU, vMin: neg, vMax: seamV, cutLeft: false, cutRight: true, cutBottom: false, cutTop: true },
    { uMin: seamU, uMax: pos, vMin: neg, vMax: seamV, cutLeft: true, cutRight: false, cutBottom: false, cutTop: true },
  ];
}

/** Builds 2–4 jagged faceted ceramic/steel armor shards matching the plate's outer vertex colors and curved silhouette. */
function buildPlateShards(spec: PlateSpec, count: number): ShardVariant[] {
  const [w, h, depth] = spec.size;
  const { sleeve, surface } = plateSurface(spec);
  const thick = isHelmetPlate(spec) ? HELMET_WALL : Math.max(0.015, Math.min(depth * 0.45, 0.032));
  const { body, rib, edge, stripe } = spec.paint;
  const core = darkenHex(body, 0.32);
  const fracture = darkenHex(edge, 0.42);

  const innerOf = (p: readonly number[]): number[] => {
    if (!sleeve) return [p[0]!, p[1]!, p[2]! - thick];
    const len = Math.hypot(p[0]!, p[2]!) || 1;
    const f = Math.max(0.5, (len - thick) / len);
    return [p[0]! * f, p[1]!, p[2]! * f];
  };

  const patches = platePatches(count, w >= h);
  const SEG_U = 4;
  const SEG_V = 3;
  const variants: ShardVariant[] = [];

  for (const patch of patches) {
    const b = new PlateBuilder();
    const outerGrid: number[][][] = [];
    const innerGrid: number[][][] = [];
    const uvGrid: [number, number][][] = [];

    for (let j = 0; j <= SEG_V; j++) {
      const tv = j / SEG_V;
      const oRow: number[][] = [];
      const iRow: number[][] = [];
      const uvRow: [number, number][] = [];
      for (let i = 0; i <= SEG_U; i++) {
        const tu = i / SEG_U;
        // Two-pass fixed-point evaluation so shared crooked seams meet cleanly at corners.
        let v = -1 + 2 * tv;
        let u = patch.uMin(v) + (patch.uMax(v) - patch.uMin(v)) * tu;
        v = patch.vMin(u) + (patch.vMax(u) - patch.vMin(u)) * tv;
        u = patch.uMin(v) + (patch.uMax(v) - patch.uMin(v)) * tu;
        const op = surface(u, v, 0);
        oRow.push(op);
        iRow.push(innerOf(op));
        uvRow.push([u, v]);
      }
      outerGrid.push(oRow);
      innerGrid.push(iRow);
      uvGrid.push(uvRow);
    }

    for (let j = 0; j < SEG_V; j++) {
      for (let i = 0; i < SEG_U; i++) {
        const [u0, v0] = uvGrid[j]![i]!;
        const [u1, v1] = uvGrid[j + 1]![i + 1]!;
        const um = (u0 + u1) * 0.5;
        const vm = (v0 + v1) * 0.5;
        const rim = Math.abs(um) > 0.78 || Math.abs(vm) > 0.72;
        const middle = Math.abs(um) < 0.26;
        const outerCol = rim ? edge : !middle ? body : (vm > -0.65 && vm < -0.15 ? stripe : rib);
        b.quad(outerGrid[j]![i]!, outerGrid[j]![i + 1]!, outerGrid[j + 1]![i + 1]!, outerGrid[j + 1]![i]!, outerCol);
        // Darker fractured ceramic/steel backing face.
        b.quad(innerGrid[j]![i]!, innerGrid[j + 1]![i]!, innerGrid[j + 1]![i + 1]!, innerGrid[j]![i + 1]!, core);
      }
    }

    // Perimeter walls: fractured core color on split seams, plate edge color on intact rims.
    const leftCol = patch.cutLeft ? fracture : edge;
    const rightCol = patch.cutRight ? fracture : edge;
    const bottomCol = patch.cutBottom ? fracture : edge;
    const topCol = patch.cutTop ? fracture : edge;

    for (let j = 0; j < SEG_V; j++) {
      b.quad(outerGrid[j]![0]!, outerGrid[j + 1]![0]!, innerGrid[j + 1]![0]!, innerGrid[j]![0]!, leftCol);
      b.quad(outerGrid[j]![SEG_U]!, innerGrid[j]![SEG_U]!, innerGrid[j + 1]![SEG_U]!, outerGrid[j + 1]![SEG_U]!, rightCol);
    }
    for (let i = 0; i < SEG_U; i++) {
      b.quad(outerGrid[0]![i]!, innerGrid[0]![i]!, innerGrid[0]![i + 1]!, outerGrid[0]![i + 1]!, bottomCol);
      b.quad(outerGrid[SEG_V]![i]!, outerGrid[SEG_V]![i + 1]!, innerGrid[SEG_V]![i + 1]!, innerGrid[SEG_V]![i]!, topCol);
    }

    const { geometry, centroid } = b.buildCentered();
    const dir = centroid.clone();
    if (dir.lengthSq() < 1e-4) dir.set(0, 0.3, 1);
    else dir.z += sleeve ? 0.1 : 0.25;
    dir.normalize();
    variants.push({ geometry, offset: centroid, dir });
  }
  return variants;
}

/** Cached jagged shard variants per PlateSpec and piece count (2–3 for helmets, 2–6 for armor plates / riot shields). */
export function plateShards(spec: PlateSpec, count: number, lostLens = false): readonly ShardVariant[] {
  const helmet = isHelmetPlate(spec);
  const clamped = helmet ? Math.max(2, Math.min(3, Math.round(count))) : Math.max(2, Math.min(6, Math.round(count)));
  const look = shardKey(spec);
  let byCount = shardCache.get(look);
  if (!byCount) {
    byCount = new Map();
    shardCache.set(look, byCount);
  }
  const key = lostLens ? -clamped : clamped;
  let shards = byCount.get(key);
  if (!shards) {
    shards = spec.shape === 'helmet' ? bruteShards(spec.paint, clamped, lostLens) : buildPlateShards(spec, clamped);
    byCount.set(key, shards);
  }
  return shards;
}

let material: THREE.MeshStandardMaterial | null = null;

/** Shared by all intact plates and their debris for prop batching. */
export function plateMaterial(ctx: Ctx): THREE.Material {
  return material ??= ctx.render.materials.patch(paintedPlate());
}

interface Flying {
  mesh: THREE.Mesh;
  tether?: PlateTether;
  /** True for shard meshes owned & pooled by PlateDebris; false for intact enemy plate meshes. */
  pooled: boolean;
  baseScaleX: number;
  baseScaleY: number;
  baseScaleZ: number;
  vx: number;
  vy: number;
  vz: number;
  sx: number;
  sy: number;
  sz: number;
  life: number;
  /** A plate or shield pulled off whole lands here instead of falling through (`pull`). */
  floor?: number;
}

export const DEFAULT_SHATTER_CHANCE = 0.45;
export const MAX_FLYING = 48;
const GRAVITY = -28;

export class PlateDebris {
  readonly finish?: PlateFlakes;
  private tetherCount = 0;
  private readonly slots: Flying[] = [];
  private readonly active: Flying[] = [];
  private readonly freeSlots: Flying[] = [];
  private shardPool: THREE.Mesh[] = [];
  private pos = new THREE.Vector3();
  private quat = new THREE.Quaternion();
  private scale = new THREE.Vector3();
  private offset = new THREE.Vector3();
  private outDir = new THREE.Vector3();
  private boxSize = new THREE.Vector3();

  constructor(private readonly ctx: Ctx) {
    if (Gore6.finish && crackFinishEnabled()) this.finish = new PlateFlakes(ctx);
    for (let i = 0; i < MAX_FLYING; i++) {
      const slot: Flying = {
        mesh: null as unknown as THREE.Mesh,
        pooled: false,
        baseScaleX: 1,
        baseScaleY: 1,
        baseScaleZ: 1,
        vx: 0,
        vy: 0,
        vz: 0,
        sx: 0,
        sy: 0,
        sz: 0,
        life: 0,
      };
      this.slots.push(slot);
      this.freeSlots.push(slot);
    }
  }

  get activeCount(): number {
    return this.active.length;
  }

  get pooledCount(): number {
    return this.shardPool.length;
  }

  /**
   * Takes the plate off its bone and either throws it intact or shatters it into jagged flying shards.
   * `shatterChance` defaults to `DEFAULT_SHATTER_CHANCE` (~0.45); heavy/overkill/explosive/piercing hits pass higher.
   */
  launch(plate: Plate, dir: THREE.Vector3, shatterChance = DEFAULT_SHATTER_CHANCE, wearer?: Enemy, blastSpeed?: number): void {
    const { mesh } = plate;
    mesh.updateWorldMatrix(true, false);
    mesh.matrixWorld.decompose(this.pos, this.quat, this.scale);
    this.finish?.loosen(mesh);
    mesh.parent?.remove(mesh);

    if (shatterChance > 0 && Math.random() < shatterChance) {
      // Detach and hide the enemy's pooled plate mesh cleanly without destroying it; fitPlates / release restores it.
      mesh.visible = false;
      this.finish?.forget(mesh);
      this.shatter(plate, dir);
      resetMetal(mesh);
      return;
    }

    mesh.position.copy(this.pos);
    mesh.quaternion.copy(this.quat);
    mesh.scale.copy(this.scale);
    mesh.visible = true;
    const flight = this.spawnFlying(
      mesh,
      false,
      this.scale.x || 1,
      this.scale.y || 1,
      this.scale.z || 1,
      dir.x * 7 + rand(-3, 3),
      rand(6, 11),
      dir.z * 7 + rand(-3, 3),
      rand(4, 14) * (Math.random() < 0.5 ? 1 : -1),
      rand(0, TAU),
      rand(-4, 4),
      rand(1.1, 1.7),
    );
    if (blastSpeed) {
      flight.vx = dir.x * blastSpeed;
      flight.vy = dir.y * blastSpeed;
      flight.vz = dir.z * blastSpeed;
    }
    // Preserve the exact throw draws even if this one catches. Only already
    // broken pieces can spend a slot on the more expensive support checks.
    if (wearer && this.tetherCount < 4) {
      const tether = PlateTether.catch(plate, wearer, this.ctx, flight, this.tetherCount);
      if (tether) {
        this.tetherCount++;
        flight.tether = tether;
        flight.life = 2.75;
      }
    }
  }

  /**
   * A plate pulled off him whole and sent flying at `v` m/s (the Gaff's hook), to clatter on the floor at `floor`.
   * The caller has spent its pool.
   */
  pull(plate: Plate, v: THREE.Vector3, floor: number): void {
    const { mesh } = plate;
    mesh.updateWorldMatrix(true, false);
    mesh.matrixWorld.decompose(this.pos, this.quat, this.scale);
    this.finish?.loosen(mesh);
    mesh.parent?.remove(mesh);
    mesh.position.copy(this.pos);
    mesh.quaternion.copy(this.quat);
    mesh.scale.copy(this.scale);
    mesh.visible = true;
    const f = this.spawnFlying(mesh, false, this.scale.x || 1, this.scale.y || 1, this.scale.z || 1, v.x, v.y, v.z, rand(5, 9), rand(-3, 3), rand(-5, 5), 3.2);
    f.floor = floor + 0.04;
  }

  /** His riot shield out of his hand in one piece, sent flying at `v` m/s. Writes where it left him into `at`. */
  pullShield(char: CharacterInstance, militia: boolean, v: THREE.Vector3, floor: number, at: THREE.Vector3): void {
    const prop = hideShieldProp(char);
    if (prop) {
      prop.updateWorldMatrix(true, false);
      prop.matrixWorld.decompose(this.pos, this.quat, this.scale);
    } else {
      this.pos.copy(at);
      this.quat.identity();
      this.scale.set(1, 1, 1);
    }
    at.copy(this.pos);
    if (!this.ctx.render?.scene) return;
    // An empty mesh to fly, the shield's own copy inside it: the shield may be a group, and stays his for his next life.
    const holder = new THREE.Mesh(new THREE.BufferGeometry(), plateMaterial(this.ctx));
    if (prop) {
      const copy = prop.clone(true);
      copy.position.set(0, 0, 0);
      copy.quaternion.identity();
      copy.scale.set(1, 1, 1);
      copy.traverse(o => {
        o.visible = true;
        o.layers.set(0);
        if (o.userData?.autoBatch) delete o.userData.autoBatch;
      });
      holder.add(copy);
    } else holder.add(new THREE.Mesh(plateGeometry(militia ? MILITIA_SHIELD_SPEC : RIOT_SHIELD_SPEC), plateMaterial(this.ctx)));
    holder.frustumCulled = false;
    holder.position.copy(this.pos);
    holder.quaternion.copy(this.quat);
    holder.scale.copy(this.scale);
    const f = this.spawnFlying(holder, false, this.scale.x || 1, this.scale.y || 1, this.scale.z || 1, v.x, v.y, v.z, rand(3, 5), rand(-2, 2), rand(-6, 6), 4.5);
    f.floor = floor + 0.07;
  }

  disturb(wearer: Enemy, hit: DamageInfo): void {
    if (!this.tetherCount) return;
    for (const f of this.active) f.tether?.strike(wearer, hit);
  }

  /** Spawns 2–3 helmet fragments or 2–4 jagged plate shards exploding outward from the broken plate. */
  private shatter(plate: Plate, dir: THREE.Vector3): void {
    const { spec, mesh } = plate;
    const helmet = isHelmetPlate(spec);
    const count = helmet ? (Math.random() < 0.5 ? 2 : 3) : 2 + Math.floor(Math.random() * 3);
    const bake = helmet && mesh.geometry.userData.helmetShards;
    const shell = metalSource(mesh) ?? mesh.geometry;
    const lostLens = spec.shape === 'helmet' && shell.drawRange.count === shell.userData.lensStart;
    const shards = bake ? bakedHelmetShards(bake, count) : plateShards(spec, count, lostLens);
    const mat = plateMaterial(this.ctx);

    let sx = this.scale.x || 1;
    let sy = this.scale.y || 1;
    let sz = this.scale.z || 1;

    // For worn props or custom meshes whose geometry bounds differ from spec.size, adapt shard scale gently.
    if (!bake && plate.worn && shell?.getAttribute('position')) {
      if (!shell.boundingBox) shell.computeBoundingBox();
      const bb = shell.boundingBox;
      if (bb && !bb.isEmpty()) {
        bb.getSize(this.boxSize);
        const [sw, sh] = spec.size;
        if (sw > 1e-3 && this.boxSize.x > 1e-3) sx *= Math.max(0.65, Math.min(1.65, this.boxSize.x / sw));
        if (sh > 1e-3 && this.boxSize.y > 1e-3) sy *= Math.max(0.65, Math.min(1.65, this.boxSize.y / sh));
        if (sw > 1e-3 && this.boxSize.z > 1e-3) sz *= Math.max(0.65, Math.min(1.65, this.boxSize.z / sw));
      }
    }

    for (let i = 0; i < shards.length; i++) {
      const variant = shards[i]!;
      const shardMesh = this.acquireShard(variant.geometry, mat);

      this.offset.copy(variant.offset);
      this.offset.x *= sx;
      this.offset.y *= sy;
      this.offset.z *= sz;
      this.offset.applyQuaternion(this.quat);

      shardMesh.position.copy(this.pos).add(this.offset);
      shardMesh.quaternion.copy(this.quat);
      shardMesh.scale.set(sx, sy, sz);
      carryMetalCuts(mesh, this.scale, shardMesh, variant.offset);
      shardMesh.visible = true;

      this.outDir.copy(variant.dir).applyQuaternion(this.quat).normalize();
      const carry = rand(4.5, 8.5);
      const burst = helmet ? rand(3.5, 6.5) : rand(2.8, 5.8);
      const spinMax = helmet ? 18 : 16;

      this.spawnFlying(
        shardMesh,
        true,
        sx,
        sy,
        sz,
        dir.x * carry + this.outDir.x * burst + rand(-1.2, 1.2),
        Math.max(dir.y * 5, 0) + this.outDir.y * 2.5 + rand(4.5, 9.5),
        dir.z * carry + this.outDir.z * burst + rand(-1.2, 1.2),
        rand(5, spinMax) * (Math.random() < 0.5 ? 1 : -1),
        rand(5, spinMax) * (Math.random() < 0.5 ? 1 : -1),
        rand(4, spinMax - 2) * (Math.random() < 0.5 ? 1 : -1),
        rand(0.95, 1.55),
      );
    }
  }

  /**
   * Shatters a carried riot shield into 6 jagged curved shards exploding outward from the shield prop's world pose,
   * hiding the left-hand shield prop and clearing the animator's shield socket cleanly.
   */
  shatterShield(
    char: CharacterInstance,
    militia: boolean,
    fallbackPos: THREE.Vector3,
    fallbackYaw: number,
    dir: THREE.Vector3,
  ): THREE.Vector3 {
    const prop = hideShieldProp(char);
    if (prop) {
      prop.updateWorldMatrix(true, false);
      prop.getWorldPosition(this.pos);
      prop.getWorldQuaternion(this.quat);
      prop.getWorldScale(this.scale);
    } else {
      this.pos.copy(fallbackPos);
      this.pos.x += Math.sin(fallbackYaw) * 0.42;
      this.pos.z += Math.cos(fallbackYaw) * 0.42;
      this.quat.setFromAxisAngle(_UP, fallbackYaw);
      this.scale.set(1, 1, 1);
    }

    if (!this.ctx.render?.scene) return this.pos;

    const spec = militia ? MILITIA_SHIELD_SPEC : RIOT_SHIELD_SPEC;
    const shards = plateShards(spec, 6);
    const mat = plateMaterial(this.ctx);
    const sx = this.scale.x || 1;
    const sy = this.scale.y || 1;
    const sz = this.scale.z || 1;

    for (let i = 0; i < shards.length; i++) {
      const variant = shards[i]!;
      const shardMesh = this.acquireShard(variant.geometry, mat);

      this.offset.copy(variant.offset);
      this.offset.x *= sx;
      this.offset.y *= sy;
      this.offset.z *= sz;
      this.offset.applyQuaternion(this.quat);

      shardMesh.position.copy(this.pos).add(this.offset);
      shardMesh.quaternion.copy(this.quat);
      shardMesh.scale.set(sx, sy, sz);
      shardMesh.visible = true;

      this.outDir.copy(variant.dir).applyQuaternion(this.quat).normalize();
      const carry = rand(3.5, 7.2);
      const burst = rand(3.8, 7.0);
      this.spawnFlying(
        shardMesh,
        true,
        sx,
        sy,
        sz,
        dir.x * carry + this.outDir.x * burst + rand(-1.5, 1.5),
        Math.max(dir.y * 4, 0) + this.outDir.y * 3.2 + rand(3.8, 8.6),
        dir.z * carry + this.outDir.z * burst + rand(-1.5, 1.5),
        rand(6, 17) * (Math.random() < 0.5 ? 1 : -1),
        rand(6, 17) * (Math.random() < 0.5 ? 1 : -1),
        rand(5, 15) * (Math.random() < 0.5 ? 1 : -1),
        rand(1.05, 1.65),
      );
    }
    return this.pos;
  }

  private acquireShard(geometry: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
    const recycled = this.shardPool.pop();
    if (recycled) {
      recycled.geometry = geometry;
      recycled.material = mat;
      return recycled;
    }
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.castShadow = false;
    return mesh;
  }

  private spawnFlying(
    mesh: THREE.Mesh,
    pooled: boolean,
    baseScaleX: number,
    baseScaleY: number,
    baseScaleZ: number,
    vx: number,
    vy: number,
    vz: number,
    sx: number,
    sy: number,
    sz: number,
    life: number,
  ): Flying {
    let slot = this.freeSlots.pop();
    if (!slot) {
      // Evict the entry with the least remaining life without Array.shift().
      let oldestIdx = 0;
      let minLife = this.active[0]!.life;
      for (let i = 1; i < this.active.length; i++) {
        const l = this.active[i]!.life;
        if (l < minLife) {
          minLife = l;
          oldestIdx = i;
        }
      }
      slot = this.active[oldestIdx]!;
      this.retire(slot);
      const last = this.active.pop()!;
      if (oldestIdx < this.active.length) this.active[oldestIdx] = last;
    }
    // Bullet cam delays only pieces detached by this shot, including recycled shards.
    mesh.userData.detachedFrame = this.ctx.time?.frame;
    this.ctx.render.scene.add(mesh);
    slot.mesh = mesh;
    slot.pooled = pooled;
    slot.baseScaleX = baseScaleX;
    slot.baseScaleY = baseScaleY;
    slot.baseScaleZ = baseScaleZ;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.sx = sx;
    slot.sy = sy;
    slot.sz = sz;
    slot.life = life;
    this.active.push(slot);
    return slot;
  }

  /** A pooled body takes its piece back: stop flying if airborne and restore visibility & unit scale cleanly. */
  release(mesh: THREE.Mesh): void {
    for (let i = 0; i < this.active.length; i++) {
      const f = this.active[i]!;
      if (!f.pooled && f.mesh === mesh) {
        this.retire(f);
        const last = this.active.pop()!;
        if (i < this.active.length) this.active[i] = last;
        f.mesh = null as unknown as THREE.Mesh;
        this.freeSlots.push(f);
        break;
      }
    }
    mesh.visible = true;
    mesh.scale.setScalar(1);
  }

  update(dt: number): void {
    this.finish?.update(dt);
    for (let i = this.active.length - 1; i >= 0; i--) {
      const f = this.active[i]!;
      f.life -= dt;
      if (f.tether) f.tether.step(this.ctx, dt, GRAVITY);
      else {
        f.vy += GRAVITY * dt;
        f.mesh.position.x += f.vx * dt;
        f.mesh.position.y += f.vy * dt;
        f.mesh.position.z += f.vz * dt;
        f.mesh.rotation.x += f.sx * dt;
        f.mesh.rotation.y += f.sy * dt;
        f.mesh.rotation.z += f.sz * dt;
        if (f.floor !== undefined && f.mesh.position.y < f.floor && f.vy < 0) this.land(f);
      }
      if (f.life < 0.3) {
        const k = Math.max(f.life / 0.3, 0.01);
        f.mesh.scale.set(f.baseScaleX * k, f.baseScaleY * k, f.baseScaleZ * k);
      }
      if (f.life <= 0) {
        this.retire(f);
        const last = this.active.pop()!;
        if (i < this.active.length) this.active[i] = last;
        f.mesh = null as unknown as THREE.Mesh;
        this.freeSlots.push(f);
      }
    }
  }

  clear(): void {
    this.finish?.clear();
    for (let i = 0; i < this.active.length; i++) {
      const f = this.active[i]!;
      this.retire(f);
      f.mesh = null as unknown as THREE.Mesh;
      this.freeSlots.push(f);
    }
    this.active.length = 0;
  }

  /** A pulled plate or shield meets the floor: it clangs, skips, and lies down flat. */
  private land(f: Flying): void {
    f.mesh.position.y = f.floor!;
    const hard = -f.vy;
    if (hard > 2.2) {
      this.ctx.audio?.play('metal_clang', { position: f.mesh.position, volume: Math.min(0.8, hard * 0.08), pitch: 1.2, pitchJitter: 0.12 });
      this.ctx.fx?.sparks?.(f.mesh.position, _UP, 5, 0xffd9a0);
      f.vy = hard * 0.28;
      f.vx *= 0.55;
      f.vz *= 0.55;
      f.sx *= 0.6;
      f.sz *= 0.6;
      return;
    }
    f.vx = f.vy = f.vz = f.sx = f.sy = f.sz = 0;
    // Flat on its back, whichever way it was turned.
    f.mesh.rotation.set(-Math.PI / 2, 0, f.mesh.rotation.y);
  }

  private retire(f: Flying): void {
    f.floor = undefined;
    if (f.tether) {
      f.tether = undefined;
      this.tetherCount--;
    }
    if (!f.pooled) this.finish?.forget(f.mesh);
    resetMetal(f.mesh);
    f.mesh.removeFromParent();
    delete f.mesh.userData.detachedFrame;
    f.mesh.scale.setScalar(1);
    f.mesh.visible = true;
    if (f.pooled && this.shardPool.length < MAX_FLYING) this.shardPool.push(f.mesh);
  }
}

const _UP = new THREE.Vector3(0, 1, 0);

/** Curved dark-steel Bailiff / Outpost riot shield spec for shattering shards (matches tools/bake/props.ts riotShield). */
const RIOT_SHIELD_SPEC: PlateSpec = {
  regions: ['chest'],
  bone: B.handL,
  hp: 1,
  shape: 'slab',
  size: [0.58, 1.12, 0.08],
  offset: [0, 0, 0],
  paint: { body: 0x20262e, rib: 0x2e3642, edge: 0x161b22, bolt: 0x6c7684, stripe: 0x2a6cff },
};

/** Curved cobalt-blue Militia riot shield spec for shattering shards (matches tools/bake/props.ts militiaShield). */
const MILITIA_SHIELD_SPEC: PlateSpec = {
  regions: ['chest'],
  bone: B.handL,
  hp: 1,
  shape: 'slab',
  size: [0.58, 1.12, 0.08],
  offset: [0, 0, 0],
  paint: { body: 0x2b5cc4, rib: 0x3a6ed8, edge: 0x1c2840, bolt: 0x8a95a8, stripe: 0xe0b82c },
};

interface CarriedProp {
  bone: number;
  object: THREE.Object3D;
}
interface PropHolder {
  props?: readonly CarriedProp[];
}
interface ShieldAnim {
  setShield?(rot: THREE.Quaternion | null): void;
}

/**
 * Hides any carried left-hand riot shield prop on `char` (covers Mesh props on Riot/Outpost soldiers
 * and Group shields on boss troopers) and clears the animator's shield socket. Returns the first hidden prop.
 */
export function hideShieldProp(char: CharacterInstance): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  const props = (char as unknown as PropHolder).props;
  if (props) {
    for (let i = 0; i < props.length; i++) {
      const p = props[i]!;
      if (p.bone !== B.handL) continue;
      if (p.object.visible && !found) found = p.object;
      p.object.visible = false;
    }
  }
  (char.anim as unknown as ShieldAnim)?.setShield?.(null);
  return found;
}

let pinCollarGeo: THREE.TorusGeometry | null = null;
let pinCollarMat: THREE.MeshStandardMaterial | null = null;
let fallbackShieldMat: THREE.MeshStandardMaterial | null = null;

/**
 * Pins the carried riot shield + embedded Gaff harpoon spear directly onto `B.chest` (`untilReset = true`),
 * so it rides the ragdoll cleanly through flight, wall-pinning, and ground rest, and clears on Character.reset().
 */
export function attachPinnedShield(
  char: CharacterInstance,
  spearGeo: THREE.BufferGeometry,
  spearMat: THREE.Material,
  militia: boolean,
): THREE.Group {
  const original = hideShieldProp(char);
  const group = new THREE.Group();
  group.name = 'gaff_pinned_shield';
  // Seated snugly across the front of the chest (+Z), slightly canted from the impact.
  group.position.set(0, -0.02, 0.22);
  group.rotation.set(0.06, -0.06, 0.04);

  if (original) {
    const clone = original.clone(true);
    clone.position.set(0, 0, 0);
    clone.rotation.set(0, 0, 0);
    clone.scale.copy(original.scale);
    clone.visible = true;
    clone.traverse(o => {
      o.visible = true;
      // Baked props registered with PropBatcher are moved to layer 2; the clone is not registered,
      // so restore layer 0 and drop the batching flag so Three.js draws it directly.
      o.layers.set(0);
      if (o.userData?.autoBatch) delete o.userData.autoBatch;
    });
    group.add(clone);
  } else {
    fallbackShieldMat ??= paintedPlate();
    const fallback = new THREE.Mesh(plateGeometry(militia ? MILITIA_SHIELD_SPEC : RIOT_SHIELD_SPEC), fallbackShieldMat);
    group.add(fallback);
  }

  // Barbed harpoon spear skewered straight through the shield face (+Z -> -Z into chest and out the back).
  const spear = new THREE.Mesh(spearGeo, spearMat);
  spear.rotation.x = -Math.PI / 2;
  spear.position.set(0, 0.06, -0.20);
  group.add(spear);

  // Dark metallic puncture ring on the outer shield face where the shaft punched through.
  pinCollarGeo ??= new THREE.TorusGeometry(0.036, 0.011, 6, 12);
  pinCollarMat ??= new THREE.MeshStandardMaterial({ color: 0x16191e, metalness: 0.7, roughness: 0.4 });
  const collar = new THREE.Mesh(pinCollarGeo, pinCollarMat);
  collar.position.set(0, 0.06, 0.10);
  group.add(collar);

  char.attachProp(B.chest, group, true);
  return group;
}

// ---------------------------------------------------------------------------------------------------------------------
// Locational armor plate deformation, scraping, denting & buckling
// ---------------------------------------------------------------------------------------------------------------------

interface DeformCache {
  finish?: PlateFlakes;
  baseGeo: THREE.BufferGeometry;
  deformGeo: THREE.BufferGeometry;
  basePos: Float32Array;
  baseCol: Float32Array | null;
}

const deformCaches = new WeakMap<THREE.Mesh, DeformCache>();
const _defInv = new THREE.Matrix4();
const _defInvN = new THREE.Matrix3();
const _defLocalPt = new THREE.Vector3();
const _defLocalN = new THREE.Vector3();
const _defLocalPlane = new THREE.Vector3();
const _defLocalAlong = new THREE.Vector3();
const _defBoxCenter = new THREE.Vector3();
const _defBoxSize = new THREE.Vector3();
const _defDir = new THREE.Vector3();

/** Ensures a plate mesh has a reusable cloned deformable geometry without mutating shared `plateGeometry` caches. */
function acquireDeformCache(mesh: THREE.Mesh): DeformCache | null {
  let cache = deformCaches.get(mesh);
  if (cache) {
    if (mesh.geometry !== cache.deformGeo) {
      // Recycled after resetPlateDeform: restore pristine vertex data from base snapshot and swap in deformGeo.
      cache.deformGeo.setDrawRange(cache.baseGeo.drawRange.start, cache.baseGeo.drawRange.count);
      const posAttr = cache.deformGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (posAttr && posAttr.array instanceof Float32Array) {
        posAttr.array.set(cache.basePos);
        posAttr.needsUpdate = true;
      }
      const colAttr = cache.deformGeo.getAttribute('color') as THREE.BufferAttribute | undefined;
      if (colAttr && cache.baseCol && colAttr.array instanceof Float32Array) {
        colAttr.array.set(cache.baseCol);
        colAttr.needsUpdate = true;
      }
      if (cache.deformGeo.userData.shellFinish) {
        const uv = cache.deformGeo.attributes.uv!;
        for (let i = 0; i < uv.count; i++) uv.setY(i, 0);
        uv.needsUpdate = true;
      }
      mesh.geometry = cache.deformGeo;
    }
    mesh.userData.deformed = true;
    return cache;
  }
  const baseGeo = mesh.geometry;
  const basePosAttr = baseGeo?.getAttribute('position');
  if (!basePosAttr || basePosAttr.count === 0) return null;
  const deformGeo = baseGeo.clone();
  const posAttr = deformGeo.getAttribute('position') as THREE.BufferAttribute;
  const basePos = new Float32Array(posAttr.array.length);
  basePos.set(posAttr.array as ArrayLike<number>);
  const colAttr = deformGeo.getAttribute('color') as THREE.BufferAttribute | undefined;
  let baseCol: Float32Array | null = null;
  if (colAttr && colAttr.array instanceof Float32Array) {
    baseCol = new Float32Array(colAttr.array.length);
    baseCol.set(colAttr.array);
  }
  cache = { baseGeo, deformGeo, basePos, baseCol };
  deformCaches.set(mesh, cache);
  mesh.geometry = deformGeo;
  mesh.userData.deformed = true;
  return cache;
}

/**
 * Restores a pooled plate mesh to its pristine shared geometry and re-enables PropBatcher instancing.
 * Safe to call on undamaged plates or plates whose geometry was never deformed.
 */
export function resetPlateDeform(mesh: THREE.Mesh): void {
  resetMetal(mesh);
  const cache = deformCaches.get(mesh);
  cache?.finish?.forget(mesh);
  if (cache && mesh.geometry === cache.deformGeo) {
    mesh.geometry = cache.baseGeo;
  }
  if (mesh.userData.deformed) mesh.userData.deformed = false;
  if (mesh.userData.plateHits) mesh.userData.plateHits = 0;
}

/** Call only for a round that actually passes the armour. Use the line before the plate tips or flies off. */
export function piercePlate(plate: Plate, point: THREE.Vector3, dir: THREE.Vector3, damage: DamageInfo): void {
  const mesh = plate.mesh;
  if (!pierceMetal(mesh, point, dir, damage)) return;
  // A flat opaque impact stamp or a lifted paint chip would bridge the new opening.
  clearDecalAnchor(mesh);
  deformCaches.get(mesh)?.finish?.forget(mesh);
}

/**
 * Projects a world hit point + incoming direction onto `plate.mesh`'s outer face in the plate's local space.
 * Used when a plate absorbs a hit that did not come through `rayKit` (melee plane crossings, explosions, capsule hits).
 */
export function plateContact(
  plate: Pick<Plate, 'mesh' | 'spec' | 'worn'>,
  worldPoint: THREE.Vector3,
  worldDir: THREE.Vector3,
  outLocalPoint: THREE.Vector3,
  outLocalNormal: THREE.Vector3,
): boolean {
  const mesh = plate.mesh;
  mesh.updateWorldMatrix(true, false);
  if (Math.abs(mesh.matrixWorld.determinant()) < 1e-10) return false;
  _defInv.copy(mesh.matrixWorld).invert();
  outLocalPoint.copy(worldPoint).applyMatrix4(_defInv);
  const shell = metalSource(mesh) ?? mesh.geometry;
  if (!shell.boundingBox) shell.computeBoundingBox();
  const bb = shell.boundingBox;
  if (bb && !bb.isEmpty()) {
    // Clamp into the plate's bounds so impacts slightly outside the chamfer still land cleanly on the plate face.
    outLocalPoint.x = Math.max(bb.min.x * 0.92, Math.min(bb.max.x * 0.92, outLocalPoint.x));
    outLocalPoint.y = Math.max(bb.min.y * 0.92, Math.min(bb.max.y * 0.92, outLocalPoint.y));
    outLocalPoint.z = Math.max(bb.min.z * 0.92, Math.min(bb.max.z * 0.92, outLocalPoint.z));
    if (!plate.worn && plate.spec.shape === 'slab') {
      // Snap onto the outer (+Z) face of the curved slab.
      outLocalPoint.z = Math.max(outLocalPoint.z, bb.max.z * 0.72);
    }
  }
  _defDir.copy(worldDir).transformDirection(_defInv);
  if (_defDir.lengthSq() > 1e-6) {
    outLocalNormal.copy(_defDir).negate().normalize();
  } else {
    outLocalNormal.set(0, 0, 1);
  }
  if (!plate.worn && plate.spec.shape === 'slab' && outLocalNormal.z < 0.25) {
    outLocalNormal.set(outLocalNormal.x * 0.35, outLocalNormal.y * 0.35, 1).normalize();
  }
  return true;
}

export interface PlateImpactInfo {
  readonly type: string;
  readonly amount: number;
  readonly dir: THREE.Vector3;
  readonly slicePlaneNormal?: THREE.Vector3;
  readonly source?: string;
  readonly force?: number;
}

/**
 * Locationally deforms a plate or helmet mesh at `(localPoint, localNormal)` in the mesh's own space:
 * - Blade slashes (`type === 'slash'`) carve a directional linear crease along the blade's cut plane across the plate,
 *   flanked by subtle burred ridges and bright sheared-steel vertex tinting.
 * - Bullets, pellets, blunt melee, and blasts dish a circular dent/crater inward with a raised lip and scraped metallic rim.
 *
 * Clamped relative to the pristine base positions so repeated impacts visibly batter the piece without ever inverting it.
 */
export function deformPlateLocal(
  mesh: THREE.Mesh,
  localPoint: THREE.Vector3,
  localNormal: THREE.Vector3,
  damage: PlateImpactInfo,
  debris?: PlateDebris,
): boolean {
  const shell = metalSource(mesh);
  if (shell) mesh.geometry = shell;
  const cache = acquireDeformCache(mesh);
  if (!cache) return false;

  const geo = cache.deformGeo;
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const pos = posAttr.array as Float32Array;
  const basePos = cache.basePos;
  const colAttr = geo.getAttribute('color') as THREE.BufferAttribute | undefined;
  const col = colAttr?.array instanceof Float32Array ? colAttr.array : null;

  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const plateSpan = bb && !bb.isEmpty()
    ? (bb.getSize(_defBoxSize), Math.max(_defBoxSize.x, _defBoxSize.y, _defBoxSize.z, 0.14))
    : 0.3;

  _defLocalN.copy(localNormal);
  if (_defLocalN.lengthSq() < 1e-8) _defLocalN.set(0, 0, 1);
  else _defLocalN.normalize();

  const amount = Math.max(damage.amount, 1);
  const strength = Math.min(1, Math.max(0.28, amount / 75));
  stressFinish(geo, localPoint, _defLocalN, plateSpan, strength);
  const isSlash = damage.type === 'slash';
  const isBlast = damage.type === 'explosive';

  // A baked helmet sits just off the balaclava. Keep even repeated dents
  // outside it or the next shot hits the exposed head before the metal.
  const maxIndent = Math.min(geo.userData.helmetShards ? 0.005 : 0.034, plateSpan * 0.11);

  let changed = false;
  const lensStart = geo.userData.lensStart;
  if (lensStart !== undefined && localPoint.z > 0.14 && Math.abs(localPoint.x) < 0.094 &&
      Math.abs(localPoint.y - Math.abs(localPoint.x) * 0.13) < 0.026 && geo.drawRange.count > lensStart) {
    geo.setDrawRange(0, lensStart);
    changed = true;
  }

  if (isSlash) {
    // Compute the cut line direction on the plate's face in local space.
    mesh.updateWorldMatrix(true, false);
    _defInv.copy(mesh.matrixWorld).invert();
    _defInvN.setFromMatrix4(_defInv);
    if (damage.slicePlaneNormal && damage.slicePlaneNormal.lengthSq() > 1e-8) {
      _defLocalPlane.copy(damage.slicePlaneNormal).applyMatrix3(_defInvN).normalize();
      _defLocalAlong.crossVectors(_defLocalPlane, _defLocalN);
    } else {
      _defLocalAlong.copy(damage.dir).transformDirection(_defInv);
      _defLocalAlong.addScaledVector(_defLocalN, -_defLocalAlong.dot(_defLocalN));
    }
    if (_defLocalAlong.lengthSq() < 1e-6) {
      _defLocalAlong.set(1, 0.25, 0);
      _defLocalAlong.addScaledVector(_defLocalN, -_defLocalAlong.dot(_defLocalN));
    }
    _defLocalAlong.normalize();

    const halfLen = Math.min(plateSpan * 0.65, 0.095 + strength * 0.11);
    const grooveW = Math.min(plateSpan * 0.26, 0.036 + strength * 0.022);
    const depth = Math.min(maxIndent * 0.78, 0.011 + strength * 0.014);
    const px = localPoint.x, py = localPoint.y, pz = localPoint.z;
    const ax = _defLocalAlong.x, ay = _defLocalAlong.y, az = _defLocalAlong.z;
    const nx = _defLocalN.x, ny = _defLocalN.y, nz = _defLocalN.z;

    for (let i = 0; i < pos.length; i += 3) {
      const vx = pos[i]!, vy = pos[i + 1]!, vz = pos[i + 2]!;
      const rx = vx - px, ry = vy - py, rz = vz - pz;
      const along = rx * ax + ry * ay + rz * az;
      const clampedAlong = Math.max(-halfLen, Math.min(halfLen, along));
      const qx = rx - ax * clampedAlong;
      const qy = ry - ay * clampedAlong;
      const qz = rz - az * clampedAlong;
      // Only deform near-face vertices along the cut so we don't punch through the far side of a closed helmet.
      const normalDist = Math.abs(qx * nx + qy * ny + qz * nz);
      if (normalDist > plateSpan * 0.45) continue;
      const d = Math.hypot(qx, qy, qz);
      if (d > grooveW * 1.9) continue;

      const endTaper = 1 - Math.min(1, Math.abs(clampedAlong) / Math.max(halfLen, 1e-4)) * 0.35;
      let shift = 0;
      if (d < grooveW) {
        const u = 1 - d / grooveW;
        shift = -depth * u * u * (3 - 2 * u) * endTaper;
      } else {
        // Subtle raised sheared metal lip flanking the gouge.
        const u = 1 - (d - grooveW) / (grooveW * 0.9);
        shift = depth * 0.26 * u * u * endTaper;
      }

      const bx = basePos[i]!, by = basePos[i + 1]!, bz = basePos[i + 2]!;
      let nxPos = vx + nx * shift;
      let nyPos = vy + ny * shift;
      let nzPos = vz + nz * shift;
      const total = (nxPos - bx) * nx + (nyPos - by) * ny + (nzPos - bz) * nz;
      if (total < -maxIndent) {
        const excess = -maxIndent - total;
        nxPos += nx * excess;
        nyPos += ny * excess;
        nzPos += nz * excess;
      } else if (total > maxIndent * 0.35) {
        const excess = total - maxIndent * 0.35;
        nxPos -= nx * excess;
        nyPos -= ny * excess;
        nzPos -= nz * excess;
      }
      pos[i] = nxPos;
      pos[i + 1] = nyPos;
      pos[i + 2] = nzPos;
      changed = true;

      if (col) {
        // Scrape paint off along the gouge: gleaming bare steel shoulders with a darker sheared crease inside.
        const core = Math.max(0, 1 - d / (grooveW * 0.55)) * endTaper;
        const steel = Math.max(0, 1 - d / (grooveW * 1.45)) * endTaper;
        if (steel > 0.05) {
          const targetR = 0.62 * (1 - core * 0.55);
          const targetG = 0.65 * (1 - core * 0.55);
          const targetB = 0.69 * (1 - core * 0.55);
          const blend = Math.min(0.88, steel * 0.85);
          col[i] = col[i]! + (targetR - col[i]!) * blend;
          col[i + 1] = col[i + 1]! + (targetG - col[i + 1]!) * blend;
          col[i + 2] = col[i + 2]! + (targetB - col[i + 2]!) * blend;
        }
      }
    }
  } else {
    // Bullet, pellet, blunt melee, or blast dent/crater.
    const rad = isBlast
      ? Math.min(plateSpan * 0.68, 0.14)
      : Math.min(plateSpan * 0.52, 0.055 + strength * 0.06);
    const depth = isBlast
      ? Math.min(maxIndent * 0.9, 0.024)
      : Math.min(maxIndent * 0.82, 0.009 + strength * 0.017);
    const px = localPoint.x, py = localPoint.y, pz = localPoint.z;
    const nx = _defLocalN.x, ny = _defLocalN.y, nz = _defLocalN.z;

    for (let i = 0; i < pos.length; i += 3) {
      const vx = pos[i]!, vy = pos[i + 1]!, vz = pos[i + 2]!;
      const rx = vx - px, ry = vy - py, rz = vz - pz;
      const normalDist = Math.abs(rx * nx + ry * ny + rz * nz);
      if (normalDist > plateSpan * 0.5) continue;
      const d = Math.hypot(rx, ry, rz);
      if (d > rad * 1.55) continue;

      let shift = 0;
      if (d < rad) {
        const u = 1 - d / rad;
        shift = -depth * u * u * (3 - 2 * u);
      } else {
        // Raised buckled lip around the dent perimeter.
        const u = 1 - (d - rad) / (rad * 0.55);
        shift = depth * 0.24 * u * u;
      }

      const bx = basePos[i]!, by = basePos[i + 1]!, bz = basePos[i + 2]!;
      let nxPos = vx + nx * shift;
      let nyPos = vy + ny * shift;
      let nzPos = vz + nz * shift;
      const total = (nxPos - bx) * nx + (nyPos - by) * ny + (nzPos - bz) * nz;
      if (total < -maxIndent) {
        const excess = -maxIndent - total;
        nxPos += nx * excess;
        nyPos += ny * excess;
        nzPos += nz * excess;
      } else if (total > maxIndent * 0.35) {
        const excess = total - maxIndent * 0.35;
        nxPos -= nx * excess;
        nyPos -= ny * excess;
        nzPos -= nz * excess;
      }
      pos[i] = nxPos;
      pos[i + 1] = nyPos;
      pos[i + 2] = nzPos;
      changed = true;

      if (col) {
        const core = Math.max(0, 1 - d / (rad * 0.55));
        const rim = Math.max(0, 1 - Math.abs(d - rad * 0.85) / (rad * 0.45));
        if (core > 0.05 || rim > 0.05) {
          const targetR = isBlast ? 0.08 : 0.16 + rim * 0.44;
          const targetG = isBlast ? 0.08 : 0.17 + rim * 0.46;
          const targetB = isBlast ? 0.085 : 0.19 + rim * 0.48;
          const blend = Math.min(0.75, Math.max(core * 0.72, rim * 0.58));
          col[i] = col[i]! + (targetR - col[i]!) * blend;
          col[i + 1] = col[i + 1]! + (targetG - col[i + 1]!) * blend;
          col[i + 2] = col[i + 2]! + (targetB - col[i + 2]!) * blend;
        }
      }
    }
  }

  if (changed) {
    posAttr.needsUpdate = true;
    if (colAttr) colAttr.needsUpdate = true;
    if (lensStart !== undefined) toCreasedNormals(geo, 0.85);
    else updatePackedNormals(geo);
    if (!shell && debris?.finish && geo.userData.shellFinish && cache.baseCol) {
      cache.finish = debris.finish;
      cache.finish.strike(mesh, localPoint, _defLocalN, cache.baseCol, material ?? mesh.material);
    }
  }
  if (shell) refitMetal(mesh);
  return changed;
}

/**
 * Progressively cants/buckles a surviving body plate toward the struck corner/side on every hit (all modes + corpses),
 * and hangs it visibly crooked once damaged below 55% HP. Restored cleanly by `EnemyManager.fitPlates`.
 */
export function bucklePlate(
  plate: Pick<Plate, 'mesh' | 'spec' | 'worn' | 'hp'>,
  maxHp: number,
  localPoint: THREE.Vector3,
): void {
  if (plate.hp <= 0) return;
  const mesh = plate.mesh;
  const hits = ((mesh.userData.plateHits as number | undefined) ?? 0) + 1;
  mesh.userData.plateHits = hits;
  // A fitted shell has no slack to hang from. Dropping it like a chest plate
  // exposes the crown and moves the perforation off the wound. Keep the local dent.
  if (isHelmetPlate(plate.spec)) return;

  const baseX = plate.worn ? 0 : plate.spec.offset[0];
  const baseY = plate.worn ? 0 : plate.spec.offset[1];
  const baseRotX = plate.worn ? 0 : (plate.spec.tilt?.[0] ?? 0);
  const baseRotY = plate.worn ? 0 : (plate.spec.tilt?.[1] ?? 0);
  const baseRotZ = plate.worn ? 0 : (plate.spec.tilt?.[2] ?? 0);

  const frac = maxHp > 0 ? Math.max(0, Math.min(1, plate.hp / maxHp)) : 0.5;
  const wear = 1 - frac;

  const shell = metalSource(mesh) ?? mesh.geometry;
  if (!shell.boundingBox) shell.computeBoundingBox();
  const bb = shell.boundingBox;
  let offX = 0;
  let offY = 0;
  if (bb && !bb.isEmpty()) {
    bb.getCenter(_defBoxCenter);
    bb.getSize(_defBoxSize);
    offX = Math.max(-1, Math.min(1, (localPoint.x - _defBoxCenter.x) / Math.max(_defBoxSize.x * 0.5, 0.05)));
    offY = Math.max(-1, Math.min(1, (localPoint.y - _defBoxCenter.y) / Math.max(_defBoxSize.y * 0.5, 0.05)));
  }

  // Immediate subtle impact cant even on the first non-lethal hit, escalating into a dropped/crooked hang under 55% HP.
  const loosen = Math.min(1, wear * 1.15 + hits * 0.1);
  const cracked = frac < 0.55;
  const drop = cracked ? 0.02 + (0.55 - frac) * 0.02 : loosen * 0.008;
  const tipX = (cracked ? 0.2 : 0.055 + loosen * 0.09) + offY * (0.04 + loosen * 0.05);
  const twistY = -offX * (0.06 + loosen * 0.14);
  const rollZ = offX * (0.045 + loosen * 0.11);

  mesh.position.x = baseX + offX * loosen * 0.006;
  mesh.position.y = baseY - drop;
  mesh.rotation.x = baseRotX + tipX;
  mesh.rotation.y = baseRotY + twistY;
  mesh.rotation.z = baseRotZ + rollZ;
}

/** Convenience wrapper that projects a world hit onto `plate`, deforms its mesh, and applies locational buckling. */
export function dentPlateWorld(
  plate: Pick<Plate, 'mesh' | 'spec' | 'worn' | 'hp'>,
  maxHp: number,
  worldPoint: THREE.Vector3,
  worldNormal: THREE.Vector3 | null,
  damage: PlateImpactInfo,
  outLocalPoint?: THREE.Vector3,
  outLocalNormal?: THREE.Vector3,
): boolean {
  const lp = outLocalPoint ?? _defLocalPt;
  const ln = outLocalNormal ?? _defLocalN;
  if (worldNormal && worldNormal.lengthSq() > 1e-8) {
    plate.mesh.updateWorldMatrix(true, false);
    if (Math.abs(plate.mesh.matrixWorld.determinant()) < 1e-10) return false;
    _defInv.copy(plate.mesh.matrixWorld).invert();
    _defInvN.setFromMatrix4(_defInv);
    lp.copy(worldPoint).applyMatrix4(_defInv);
    ln.copy(worldNormal).applyMatrix3(_defInvN).normalize();
  } else if (!plateContact(plate, worldPoint, damage.dir, lp, ln)) {
    return false;
  }
  const deformed = deformPlateLocal(plate.mesh, lp, ln, damage);
  if (plate.hp > 0) bucklePlate(plate, maxHp, lp);
  return deformed;
}
