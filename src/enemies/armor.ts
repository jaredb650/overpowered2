/**
 * Armour plates: separate pieces with their own pools that sit over regions and shoot off when spent.
 * A plate takes the hit in full and shows it. Pieces fly off on a cheap ballistic arc with no physics body:
 * they are gone in under two seconds and nothing needs to collide with them.
 *
 * They are bolted on over the baked armour, so they have to read as a heavier second layer of the same suit: curved
 * to the body, chamfered, ribbed and bolted, in the suit's own paint. The mesh is built once per spec and shared.
 */
import * as THREE from 'three';
import { HumanoidBone as B, type GoreRegion } from '../characters/rig';
import { rand, TAU } from '../core/math';
import type { CharacterInstance, Ctx } from '../core/contracts';

export interface PlatePaint {
  body: number;
  /** The central rib, a shade off the body. */
  rib: number;
  /** Worn paint along the chamfer. */
  edge: number;
  /** Bare metal studs. */
  bolt: number;
  /** A short warning mark low on the plate, so it reads as a separate piece of kit. */
  stripe: number;
}

export interface PlateSpec {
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
  paint: PlatePaint;
  /**
   * The socket of a baked prop he already wears there (a helmet on 'head'). When his archetype mounts one, that prop is the
   * plate's mesh, seated where it was mounted, and the slab above is only the fallback.
   */
  worn?: string;
  /** Bolted on over the others: a hit meets it before any other plate covering the same place. */
  over?: boolean;
}

export interface Plate {
  spec: PlateSpec;
  hp: number;
  mesh: THREE.Mesh;
  /** The mesh is his own worn prop at the bone's origin, not a slab at `spec.offset`. */
  worn?: boolean;
}

/** Facets across and down a plate. Coarse on purpose: flat shading is what makes it read as forged. */
const GRID_U = 8;
const GRID_V = 5;
/** Outer ring of facets that falls away to the rim. */
const CHAMFER = 0.16;
const BOLT = 0.018;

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

  /** A four-sided stud standing off the surface along its normal. */
  bolt(p: readonly number[], n: readonly number[], color: number): void {
    const up = Math.abs(n[1]!) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const tx = new THREE.Vector3(up[0], up[1], up[2]).cross(new THREE.Vector3(n[0], n[1], n[2])).normalize();
    const ty = new THREE.Vector3(n[0], n[1], n[2]).cross(tx);
    const corner = (sx: number, sy: number): number[] => [
      p[0]! + (tx.x * sx + ty.x * sy) * BOLT, p[1]! + (tx.y * sx + ty.y * sy) * BOLT, p[2]! + (tx.z * sx + ty.z * sy) * BOLT,
    ];
    const tip = [p[0]! + n[0]! * BOLT, p[1]! + n[1]! * BOLT, p[2]! + n[2]! * BOLT];
    const c = [corner(1, 1), corner(-1, 1), corner(-1, -1), corner(1, -1)];
    for (let i = 0; i < 4; i++) this.tri(c[i]!, c[(i + 1) % 4]!, tip, color);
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

/** Point on a slab: u, v in -1..1. The rim sits at z = 0 and the crown at `depth`. */
function slabPoint(u: number, v: number, w: number, h: number, depth: number): number[] {
  const edge = Math.max(Math.abs(u), Math.abs(v));
  const fall = edge > 1 - CHAMFER ? (1 - edge) / CHAMFER : 1;
  const crown = 0.55 + 0.45 * (1 - u * u) * (1 - 0.4 * v * v);
  // Tapers in at the top so a breastplate sits under the collar rather than fighting it.
  const taper = 1 - 0.12 * (v * 0.5 + 0.5);
  return [u * (w / 2) * taper, v * (h / 2), depth * crown * fall];
}

/** Point on a sleeve: u sweeps round the limb, v runs along it. */
function sleevePoint(u: number, v: number, w: number, h: number, depth: number): number[] {
  const a = u * 1.95;
  const edge = Math.abs(v);
  const r = w / 2 + depth * (edge > 1 - CHAMFER * 1.4 ? (1 - edge) / (CHAMFER * 1.4) * 0.6 + 0.4 : 1);
  return [Math.sin(a) * r, v * (h / 2) * (1 - 0.05 * v), Math.cos(a) * r];
}

/** Full-face Brute helmet. Cross sections in millimetres relative to the visor, +Z forward. */
function bruteHelmet(b: PlateBuilder, paint: PlatePaint): number {
  const { body, rib, edge, bolt, stripe } = paint;
  const iron = 0x28272b, rubber = 0x111218, glass = 0x090c13;
  const point = (x: number, y: number, z: number) => [x / 1000, y / 1000, z / 1000];
  // A broad, almost flat face with clipped temples and a rounded nape.
  const ring = (y: number, width: number, front: number, back: number, rake = 0) => {
    const half = [[0, 1], [0.54, 0.94], [0.87, 0.62], [1, 0.18], [0.96, -0.4], [0.67, -0.84], [0, -1]];
    return [...half, ...half.slice(1, -1).reverse().map(([x, z]) => [-x, z])].map(([x, z]) =>
      point(x * width, y + rake * Math.abs(x), z * (z > 0 ? front : back)));
  };
  const band = (lower: number[][], upper: number[][], color: number, face = color) => {
    for (let i = 0; i < lower.length; i++) {
      const j = (i + 1) % lower.length;
      b.quad(lower[i], lower[j], upper[j], upper[i], i < 2 || i >= lower.length - 2 ? face : color);
    }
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
  band(hem, jaw, iron);
  band(jaw, cheek, body, rib);
  band(cheek, chin, edge);
  // Two central panes belong to the removable optics below.
  for (let i = 1; i < chin.length - 1; i++) {
    b.quad(chin[i], chin[i + 1], brow[i + 1], brow[i], i === 1 || i === chin.length - 2 ? glass : iron);
  }
  band(brow, peak, rubber);
  band(peak, brim, edge);
  band(brim, dome, body);
  band(dome, crown, rib);
  band(crown, top, edge);
  for (let i = 0; i < top.length; i++) b.tri(top[i], top[(i + 1) % top.length], point(0, 148, 0), rib);

  // A raised reinforcing strip runs over the crown and down to the back of the brim.
  const ridge = [[32, 195], [81, 160], [129, 111], [146, 68], [148, 0], [146, -71], [129, -112], [81, -151], [33, -163]];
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

    // Stepped octagonal hinges, inset steel spindle and a painted locking tab.
    const disc = (x: number, r: number) => Array.from({ length: 8 }, (_, i) => {
      const a = (i + 0.5) * TAU / 8;
      return point(s * x, -16 + Math.cos(a) * r, 12 + Math.sin(a) * r);
    });
    const base = disc(128, 62), rim = disc(155, 62), cap = disc(164, 49), hub = disc(165, 25);
    band(base, rim, iron);
    band(rim, cap, edge);
    band(cap, hub, body);
    const spindle = disc(170, 18);
    band(hub, spindle, iron);
    for (let i = 0; i < 8; i++) b.tri(spindle[i], spindle[(i + 1) % 8], point(s * 171, -16, 12), bolt);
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
  const b = new PlateBuilder();
  if (spec.shape === 'helmet') {
    const lensStart = bruteHelmet(b, spec.paint);
    g = b.build();
    g.userData.lensStart = lensStart;
    geometries.set(spec, g);
    return g;
  }
  const [w, h, depth] = spec.size;
  const point = spec.shape === 'sleeve' ? sleevePoint : slabPoint;
  const at = (i: number, j: number): number[] => point((i / GRID_U) * 2 - 1, (j / GRID_V) * 2 - 1, w, h, depth);
  const { body, rib, edge, bolt, stripe } = spec.paint;
  for (let j = 0; j < GRID_V; j++) {
    for (let i = 0; i < GRID_U; i++) {
      const rim = i === 0 || j === 0 || i === GRID_U - 1 || j === GRID_V - 1;
      // A rib down the middle and a mark across it: enough structure to stop it reading as a lump.
      const middle = i === GRID_U / 2 - 1 || i === GRID_U / 2;
      const color = rim ? edge : !middle ? body : j === 1 ? stripe : rib;
      b.quad(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1), color);
    }
  }
  // A recessed backing seats the rigid rim against curved clothing and packs, even at grazing angles.
  if (spec.shape === 'slab' && spec.facing) {
    const rim = [at(0, 0), at(GRID_U, 0), at(GRID_U, GRID_V), at(0, GRID_V)];
    const backing = rim.map(p => [p[0]! * 0.78, p[1]! * 0.8, -depth * 0.45]);
    const liner = darkenHex(body, 0.45);
    for (let i = 0; i < 4; i++) {
      const next = (i + 1) % 4;
      b.quad(rim[i]!, backing[i]!, backing[next]!, rim[next]!, liner);
    }
    b.quad(backing[3]!, backing[2]!, backing[1]!, backing[0]!, liner);
  }
  // Studs in the four corners and along the shoulder of the rim.
  for (const [i, j] of [[1, 1], [GRID_U - 1, 1], [1, GRID_V - 1], [GRID_U - 1, GRID_V - 1]] as const) {
    const p = at(i, j);
    const q = at(i + 1 > GRID_U ? i - 1 : i + 1, j);
    const r = at(i, j + 1 > GRID_V ? j - 1 : j + 1);
    const n = new THREE.Vector3(q[0]! - p[0]!, q[1]! - p[1]!, q[2]! - p[2]!)
      .cross(new THREE.Vector3(r[0]! - p[0]!, r[1]! - p[1]!, r[2]! - p[2]!)).normalize();
    if (spec.shape === 'slab' && n.z < 0) n.negate();
    b.bolt(p, [n.x, n.y, n.z], bolt);
  }
  g = b.build();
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

const shardCache = new WeakMap<PlateSpec, Map<number, readonly ShardVariant[]>>();

/** Jagged azimuthal cut along a helmet dome, shared by adjacent shards so pieces mate cleanly. */
function helmetCutAngle(cutIdx: number, count: number, t: number): number {
  const base = (cutIdx / count) * TAU + 0.35;
  const jag = (Math.sin(t * 9.3 + cutIdx * 2.1) * 0.14 + Math.cos(t * 15.7 + cutIdx * 1.3) * 0.08) * (0.25 + 0.75 * t);
  return base + jag;
}

/** Builds 2–3 jagged curved dome shards with painted outer shell, darker matte liner underside, and fractured walls. */
function buildHelmetShards(spec: PlateSpec, count: number): ShardVariant[] {
  const [w, h, depth] = spec.size;
  const rx = Math.max(w * 0.52, 0.13);
  const ry = Math.max(h * 0.56, 0.14);
  const rz = Math.max(w * 0.55, 0.14);
  const thick = Math.max(0.016, Math.min(depth * 0.35, 0.03));
  const ix = Math.max(0.65, 1 - thick / rx);
  const iy = Math.max(0.65, 1 - thick / ry);
  const iz = Math.max(0.65, 1 - thick / rz);

  const { body, rib, edge, stripe } = spec.paint;
  const liner = darkenHex(body, 0.24);
  const fracture = darkenHex(edge, 0.45);

  const SEG_A = 4;
  const SEG_P = 4;
  const variants: ShardVariant[] = [];

  for (let k = 0; k < count; k++) {
    const b = new PlateBuilder();
    const outerGrid: number[][][] = [];
    const innerGrid: number[][][] = [];

    for (let j = 0; j <= SEG_P; j++) {
      const t = j / SEG_P;
      const a0 = helmetCutAngle(k, count, t);
      const a1 = helmetCutAngle(k + 1, count, t);
      const outerRow: number[][] = [];
      const innerRow: number[][] = [];
      for (let i = 0; i <= SEG_A; i++) {
        const s = i / SEG_A;
        const a = a0 + (a1 - a0) * s;
        const crownPhi = 0.12 + 0.04 * Math.sin(a * 3 + k);
        const brimPhi = Math.PI * 0.58 + 0.06 * Math.cos(a * 2 - 0.5) + (j === SEG_P ? 0.03 * Math.sin(s * 7.1 + k) : 0);
        const phi = crownPhi + (brimPhi - crownPhi) * t;
        const sp = Math.sin(phi);
        const cp = Math.cos(phi);
        const sa = Math.sin(a);
        const ca = Math.cos(a);
        const ox = rx * sp * sa;
        const oy = ry * cp;
        const oz = rz * sp * ca;
        outerRow.push([ox, oy, oz]);
        innerRow.push([ox * ix, oy * iy, oz * iz]);
      }
      outerGrid.push(outerRow);
      innerGrid.push(innerRow);
    }

    for (let j = 0; j < SEG_P; j++) {
      for (let i = 0; i < SEG_A; i++) {
        const o00 = outerGrid[j]![i]!;
        const o10 = outerGrid[j]![i + 1]!;
        const o11 = outerGrid[j + 1]![i + 1]!;
        const o01 = outerGrid[j + 1]![i]!;
        const outerCol = j === SEG_P - 1 ? edge : j === 0 ? rib : (j === SEG_P - 2 && i === 1 ? stripe : body);
        b.quad(o00, o01, o11, o10, outerCol);

        // Darker matte liner underside (wound inward).
        const i00 = innerGrid[j]![i]!;
        const i10 = innerGrid[j]![i + 1]!;
        const i11 = innerGrid[j + 1]![i + 1]!;
        const i01 = innerGrid[j + 1]![i]!;
        b.quad(i00, i10, i11, i01, liner);
      }
    }

    // Closed fracture walls along left/right jagged meridian splits, crown, and brim.
    for (let j = 0; j < SEG_P; j++) {
      b.quad(outerGrid[j]![0]!, innerGrid[j]![0]!, innerGrid[j + 1]![0]!, outerGrid[j + 1]![0]!, fracture);
      b.quad(outerGrid[j]![SEG_A]!, outerGrid[j + 1]![SEG_A]!, innerGrid[j + 1]![SEG_A]!, innerGrid[j]![SEG_A]!, fracture);
    }
    for (let i = 0; i < SEG_A; i++) {
      b.quad(outerGrid[0]![i]!, outerGrid[0]![i + 1]!, innerGrid[0]![i + 1]!, innerGrid[0]![i]!, fracture);
      b.quad(outerGrid[SEG_P]![i]!, innerGrid[SEG_P]![i]!, innerGrid[SEG_P]![i + 1]!, outerGrid[SEG_P]![i + 1]!, edge);
    }

    const { geometry, centroid } = b.buildCentered();
    const midA = ((k + 0.5) / count) * TAU + 0.35;
    const dir = new THREE.Vector3(Math.sin(midA), 0.35, Math.cos(midA)).normalize();
    variants.push({ geometry, offset: centroid, dir });
  }
  return variants;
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
  const sleeve = spec.shape === 'sleeve';
  const outerFn = sleeve ? sleevePoint : slabPoint;
  const thick = Math.max(0.015, Math.min(depth * 0.45, 0.032));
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
        const op = outerFn(u, v, w, h, depth);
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
export function plateShards(spec: PlateSpec, count: number): readonly ShardVariant[] {
  const helmet = isHelmetPlate(spec);
  const clamped = helmet ? Math.max(2, Math.min(3, Math.round(count))) : Math.max(2, Math.min(6, Math.round(count)));
  let byCount = shardCache.get(spec);
  if (!byCount) {
    byCount = new Map();
    shardCache.set(spec, byCount);
  }
  let shards = byCount.get(clamped);
  if (!shards) {
    shards = helmet ? buildHelmetShards(spec, clamped) : buildPlateShards(spec, clamped);
    byCount.set(clamped, shards);
  }
  return shards;
}

let material: THREE.MeshStandardMaterial | null = null;

/** One material for every plate. Local UVs would need a texture; vertex paint and flat facets carry it instead. */
export function plateMaterial(ctx: Ctx): THREE.Material {
  if (material) return material;
  material = ctx.render.materials.patch(new THREE.MeshStandardMaterial({
    vertexColors: true, flatShading: true, metalness: 0.5, roughness: 0.45, side: THREE.DoubleSide,
  }));
  return material;
}

interface Flying {
  mesh: THREE.Mesh;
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
}

export const DEFAULT_SHATTER_CHANCE = 0.45;
export const MAX_FLYING = 48;
const GRAVITY = -28;

export class PlateDebris {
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
  launch(plate: Plate, dir: THREE.Vector3, shatterChance = DEFAULT_SHATTER_CHANCE): void {
    const { mesh } = plate;
    mesh.getWorldPosition(this.pos);
    mesh.getWorldQuaternion(this.quat);
    mesh.getWorldScale(this.scale);
    mesh.parent?.remove(mesh);

    if (shatterChance > 0 && Math.random() < shatterChance) {
      // Detach and hide the enemy's pooled plate mesh cleanly without destroying it; fitPlates / release restores it.
      mesh.visible = false;
      this.shatter(plate, dir);
      return;
    }

    mesh.position.copy(this.pos);
    mesh.quaternion.copy(this.quat);
    mesh.scale.copy(this.scale);
    mesh.visible = true;
    this.ctx.render.scene.add(mesh);
    this.spawnFlying(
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
  }

  /** Spawns 2–3 helmet dome shards or 2–4 jagged plate shards exploding outward from the broken plate. */
  private shatter(plate: Plate, dir: THREE.Vector3): void {
    const { spec, mesh } = plate;
    const helmet = isHelmetPlate(spec);
    const count = helmet ? (Math.random() < 0.5 ? 2 : 3) : 2 + Math.floor(Math.random() * 3);
    const shards = plateShards(spec, count);
    const mat = plateMaterial(this.ctx);

    let sx = this.scale.x || 1;
    let sy = this.scale.y || 1;
    let sz = this.scale.z || 1;

    // For worn props or custom meshes whose geometry bounds differ from spec.size, adapt shard scale gently.
    if (plate.worn && mesh.geometry?.getAttribute('position')) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const bb = mesh.geometry.boundingBox;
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
      shardMesh.visible = true;
      this.ctx.render.scene.add(shardMesh);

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
      this.ctx.render.scene.add(shardMesh);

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
  ): void {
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
  }

  /** A pooled body takes its piece back: stop flying if airborne and restore visibility & unit scale cleanly. */
  release(mesh: THREE.Mesh): void {
    for (let i = 0; i < this.active.length; i++) {
      const f = this.active[i]!;
      if (!f.pooled && f.mesh === mesh) {
        const last = this.active.pop()!;
        if (i < this.active.length) this.active[i] = last;
        f.mesh = null as unknown as THREE.Mesh;
        this.freeSlots.push(f);
        mesh.removeFromParent();
        break;
      }
    }
    mesh.visible = true;
    mesh.scale.setScalar(1);
  }

  update(dt: number): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const f = this.active[i]!;
      f.life -= dt;
      f.vy += GRAVITY * dt;
      f.mesh.position.x += f.vx * dt;
      f.mesh.position.y += f.vy * dt;
      f.mesh.position.z += f.vz * dt;
      f.mesh.rotation.x += f.sx * dt;
      f.mesh.rotation.y += f.sy * dt;
      f.mesh.rotation.z += f.sz * dt;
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
    for (let i = 0; i < this.active.length; i++) {
      const f = this.active[i]!;
      this.retire(f);
      f.mesh = null as unknown as THREE.Mesh;
      this.freeSlots.push(f);
    }
    this.active.length = 0;
  }

  private retire(f: Flying): void {
    f.mesh.removeFromParent();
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
    fallbackShieldMat ??= new THREE.MeshStandardMaterial({
      vertexColors: true, flatShading: true, metalness: 0.5, roughness: 0.45, side: THREE.DoubleSide,
    });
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
  const cache = deformCaches.get(mesh);
  if (cache && mesh.geometry === cache.deformGeo) {
    mesh.geometry = cache.baseGeo;
  }
  if (mesh.userData.deformed) mesh.userData.deformed = false;
  if (mesh.userData.plateHits) mesh.userData.plateHits = 0;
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
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const bb = mesh.geometry.boundingBox;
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
): boolean {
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
  const isSlash = damage.type === 'slash';
  const isBlast = damage.type === 'explosive';

  // Maximum cumulative inward displacement per vertex relative to pristine geometry (keeps plates readable & never inside-out).
  const maxIndent = Math.min(0.034, plateSpan * 0.11);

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
    geo.computeVertexNormals();
  }
  return changed;
}

/**
 * Progressively cants/buckles a surviving plate toward the struck corner/side on every hit (all modes + corpses),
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

  const baseX = plate.worn ? 0 : plate.spec.offset[0];
  const baseY = plate.worn ? 0 : plate.spec.offset[1];
  const baseRotX = plate.worn ? 0 : (plate.spec.tilt?.[0] ?? 0);
  const baseRotY = plate.worn ? 0 : (plate.spec.tilt?.[1] ?? 0);
  const baseRotZ = plate.worn ? 0 : (plate.spec.tilt?.[2] ?? 0);

  const frac = maxHp > 0 ? Math.max(0, Math.min(1, plate.hp / maxHp)) : 0.5;
  const wear = 1 - frac;

  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const bb = mesh.geometry.boundingBox;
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
