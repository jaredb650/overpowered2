/**
 * Shared ground for the Tallow kit: the mission's palette, the kit's materials, a part builder and the few
 * geometry tools every piece is cut with.
 *
 * Why this is not `ModelBuilder` (`src/progression/modelkit.ts`): that builder has two channels (faceted metal, glow)
 * and always facets. A vat needs glass, fluid, rubber and wax beside its steel, and round things here are round with
 * crisp edges. The idea is the same one: a piece is a handful of merged, vertex-coloured meshes, one per material.
 *
 * Geometry is built once per shape and shared by every copy (`cached`); what a copy owns (a lamp's lens material, a
 * shutter that rolls) is freed by its own `dispose()`.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Ctx } from '../../../core/contracts';
import { mulberry32 } from '../../../core/math';

/** The colour table of `docs/notes/sump-models.md` section 1, plus the few tones the set dressing adds. */
export const TALLOW = {
  steel: '#2a2f36',
  steelEdge: '#59636e',
  steelMid: '#3a414a',
  steelDeep: '#191c21',
  rubber: '#15181c',
  paint: '#4a4e55',
  stencil: '#c3cbd0',
  tallow: '#d9cf9e',
  tallowDeep: '#a39a6e',
  flesh: '#8f9a96',
  muscle: '#7a1420',
  blood: '#c8101e',
  bone: '#e8e2d0',
  cloth: '#4b4e47',
  glass: '#a9c4c8',
  /** The vat's backlight: cold, so the clones' red goggles are the only warm thing behind the glass. */
  vatLight: '#7fb7c4',
  weakspot: '#ffad2a',
  brake: '#ff8a1a',
  bureauRed: '#ff2a22',
  sodium: '#ffb055',
  beacon: '#d6efff',
} as const;

export interface Placement {
  at?: readonly [number, number, number];
  /** Euler XYZ, radians. */
  rot?: readonly [number, number, number];
  scale?: readonly [number, number, number];
}

/** Recolours one vertex from where it sits. Runs after the part is placed. */
export type Grade = (pos: THREE.Vector3, color: THREE.Color) => void;

export interface PartOpts extends Placement {
  /** Keep the geometry's own normals (round). Off, every triangle is flat. */
  smooth?: boolean;
  /** Colour multiplier. Above 1 pushes a glow part into bloom. */
  boost?: number;
  grade?: Grade;
}

const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _c = new THREE.Color();
const _v = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

/** Swaps two corners of every triangle: what a mirrored part needs to face outward again. */
function flipWinding(g: THREE.BufferGeometry): void {
  for (const name of ['position', 'normal']) {
    const attr = g.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (!attr) continue;
    const a = attr.array as Float32Array;
    for (let i = 0; i + 8 < a.length; i += 9) {
      for (let k = 0; k < 3; k++) {
        const t = a[i + 3 + k]!;
        a[i + 3 + k] = a[i + 6 + k]!;
        a[i + 6 + k] = t;
      }
    }
  }
}

/** A piece as named piles of geometry: one pile becomes one mesh. */
export class Parts {
  private readonly piles = new Map<string, THREE.BufferGeometry[]>();

  add(pile: string, geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, o: PartOpts = {}): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    }
    const at = o.at ?? [0, 0, 0], rot = o.rot ?? [0, 0, 0], sc = o.scale ?? [1, 1, 1];
    _e.set(rot[0], rot[1], rot[2]);
    _m.compose(_p.set(at[0], at[1], at[2]), _q.setFromEuler(_e), _s.set(sc[0], sc[1], sc[2]));
    g.applyMatrix4(_m);
    if (sc[0] * sc[1] * sc[2] < 0) flipWinding(g);
    if (!o.smooth || !g.getAttribute('normal')) g.computeVertexNormals();
    else g.normalizeNormals();
    const pos = g.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    const boost = o.boost ?? 1;
    for (let i = 0; i < pos.count; i++) {
      _c.set(color);
      if (o.grade) o.grade(_v.fromBufferAttribute(pos, i), _c);
      // One NaN vertex becomes a NaN pixel and the bloom smears it across the screen: never let one through.
      colors[i * 3] = Number.isFinite(_c.r) ? Math.max(0, _c.r * boost) : 0;
      colors[i * 3 + 1] = Number.isFinite(_c.g) ? Math.max(0, _c.g * boost) : 0;
      colors[i * 3 + 2] = Number.isFinite(_c.b) ? Math.max(0, _c.b * boost) : 0;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    let list = this.piles.get(pile);
    if (!list) this.piles.set(pile, (list = []));
    list.push(g);
    return this;
  }

  /** Faceted steel: the default for plate, castings and bar. */
  steel(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation = TALLOW.steel, o: PartOpts = {}): this {
    return this.add('steel', geo, color, o);
  }

  /** Steel that keeps its round normals: turned parts, pipe, drums. */
  round(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation = TALLOW.steel, o: PartOpts = {}): this {
    return this.add('steel', geo, color, { ...o, smooth: true });
  }

  /** Rubber, cloth, flesh: no shine. */
  matte(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation = TALLOW.rubber, o: PartOpts = {}): this {
    return this.add('matte', geo, color, { smooth: true, ...o });
  }

  /**
   * Tallow: waxy cream. The sheet's `#d9cf9e` is the colour it reads as; painted at full strength it burns out to
   * white under any lamp, so it goes on at a little over half.
   */
  wax(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation = TALLOW.tallow, o: PartOpts = {}): this {
    return this.add('wax', geo, color, { smooth: true, boost: 0.56, ...o });
  }

  glow(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, boost = 2.5, o: PartOpts = {}, pile = 'glow'): this {
    return this.add(pile, geo, color, { smooth: true, ...o, boost });
  }

  build(): Built {
    const geo = new Map<string, THREE.BufferGeometry>();
    let tris = 0;
    for (const [name, list] of this.piles) {
      const merged = list.length === 1 ? list[0]! : mergeGeometries(list, false);
      if (!merged) continue;
      if (list.length > 1) for (const g of list) g.dispose();
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
      tris += merged.getAttribute('position').count / 3;
      geo.set(name, merged);
    }
    return { geo, tris };
  }
}

export interface Built {
  geo: Map<string, THREE.BufferGeometry>;
  tris: number;
}

const builtCache = new Map<string, Built>();

/** Builds a shape the first time it is asked for and hands the same geometry to every later copy. */
export function cached(key: string, make: () => Parts): Built {
  let b = builtCache.get(key);
  if (!b) builtCache.set(key, (b = make().build()));
  return b;
}

/** Adds one pile of a built shape to `parent` as a mesh. Returns null when the shape has no such pile. */
export function mesh(parent: THREE.Object3D, built: Built, pile: string, material: THREE.Material, name = pile): THREE.Mesh | null {
  const g = built.geo.get(pile);
  if (!g) return null;
  const m = new THREE.Mesh(g, material);
  m.name = name;
  parent.add(m);
  return m;
}

/** Triangles under an object as it is built: what the budgets in the model sheet count. */
export function countTriangles(root: THREE.Object3D): number {
  let n = 0;
  root.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry;
    const per = g.index ? g.index.count / 3 : g.getAttribute('position').count / 3;
    n += per * ((m as unknown as THREE.InstancedMesh).isInstancedMesh ? (m as unknown as THREE.InstancedMesh).count : 1);
  });
  return n;
}

// ---------------------------------------------------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------------------------------------------------

export interface TallowMaterials {
  /** Works steel. Vertex-coloured; facets come from the geometry. */
  steel: THREE.MeshStandardMaterial;
  /** Rubber, cloth, flesh. */
  matte: THREE.MeshStandardMaterial;
  /** Tallow, roughness 0.35 as the model sheet asks. */
  wax: THREE.MeshStandardMaterial;
  /** Vat glass: lit, clear, drawn after everything behind it. */
  glass: THREE.MeshStandardMaterial;
  /** The tint of the fluid in front of a clone. */
  fluid: THREE.MeshBasicMaterial;
  /** Unlit light. A piece that switches gets its own copy (`glowMaterial`). */
  glow: THREE.MeshBasicMaterial;
}

type Patch = <T extends THREE.MeshStandardMaterial>(m: T) => T;

function makeMaterials(patch: Patch): TallowMaterials {
  return {
    steel: patch(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.72, roughness: 0.5 })),
    matte: patch(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.02, roughness: 0.82 })),
    wax: patch(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.35 })),
    glass: patch(new THREE.MeshStandardMaterial({
      vertexColors: true, metalness: 0, roughness: 0.07, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide,
    })),
    fluid: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false }),
  };
}

const identity: Patch = m => m;
const byLibrary = new WeakMap<object, TallowMaterials>();
let patchFn: Patch = identity;
let current: TallowMaterials | null = null;
let generation = 0;

/**
 * Ties the kit to a game: its materials take the engine's lighting (light volume, fog, moon shadow). Call it once
 * when a Sump map loads, before the first `create*`. Without it the kit still builds (tests, bare three.js scenes)
 * but its steel is lit only by whatever three.js lights the scene has.
 */
export function bindTallowKit(ctx: Ctx): TallowMaterials {
  const lib = ctx.render.materials;
  let set = byLibrary.get(lib);
  if (!set) {
    patchFn = m => lib.patch(m);
    byLibrary.set(lib, (set = makeMaterials(patchFn)));
    generation++;
  }
  current = set;
  return set;
}

export function tallowMaterials(): TallowMaterials {
  return (current ??= makeMaterials(identity));
}

/** A lit material of the kit's own that is not one of the shared six: patched the same way. */
export function patched<T extends THREE.MeshStandardMaterial>(m: T): T {
  return patchFn(m);
}

/** A private glow material for a piece that dims or switches off alone. */
export function glowMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });
}

const disposers: (() => void)[] = [];

/** For the kit's own modules: something else to free when the kit is disposed. */
export function onKitDispose(fn: () => void): void {
  disposers.push(fn);
}

/** Goes up each time the kit is tied to a different renderer: caches of patched materials are per generation. */
export function kitGeneration(): number {
  return generation;
}

/** Frees every shared shape and texture the kit holds. Call it when the last Sump map unloads. */
export function disposeTallowKit(): void {
  for (const fn of disposers) fn();
  for (const b of builtCache.values()) for (const g of b.geo.values()) g.dispose();
  builtCache.clear();
  for (const d of decalCache.values()) {
    d.material.map?.dispose();
    d.material.dispose();
  }
  decalCache.clear();
  if (current) for (const m of Object.values(current) as THREE.Material[]) m.dispose();
  current = null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Geometry tools
// ---------------------------------------------------------------------------------------------------------------------

/** A convex face given as corner points, fanned into triangles that face away from `inside`. */
function pushFace(out: number[], pts: readonly (readonly number[])[], inside: readonly number[] = [0, 0, 0]): void {
  const a = pts[0]!, b = pts[1]!, c = pts[2]!;
  const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!;
  const vx = c[0]! - a[0]!, vy = c[1]! - a[1]!, vz = c[2]! - a[2]!;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  let cx = 0, cy = 0, cz = 0;
  for (const p of pts) { cx += p[0]!; cy += p[1]!; cz += p[2]!; }
  cx = cx / pts.length - inside[0]!; cy = cy / pts.length - inside[1]!; cz = cz / pts.length - inside[2]!;
  const order = nx * cx + ny * cy + nz * cz < 0 ? [...pts].reverse() : pts;
  for (let i = 1; i + 1 < order.length; i++) out.push(...order[0]!, ...order[i]!, ...order[i + 1]!);
}

function fromPositions(out: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(out), 3));
  g.computeVertexNormals();
  return g;
}

/** A box with every edge and corner cut at `c`: 44 triangles. Centred on the origin. */
export function chamferBox(w: number, h: number, d: number, c = 0.02): THREE.BufferGeometry {
  const hw = w / 2, hh = h / 2, hd = d / 2;
  const k = Math.min(c, hw * 0.48, hh * 0.48, hd * 0.48);
  const half = [hw, hh, hd];
  /** The corner's point on the face across `axis`. */
  const pt = (sx: number, sy: number, sz: number, axis: number): number[] => {
    const s = [sx, sy, sz];
    return s.map((v, i) => v * (i === axis ? half[i]! : half[i]! - k));
  };
  const out: number[] = [];
  const signs = [-1, 1];
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3, v = (axis + 2) % 3;
    const at = (sa: number, su: number, sv: number, face: number): number[] => {
      const s = [0, 0, 0];
      s[axis] = sa; s[u] = su; s[v] = sv;
      return pt(s[0]!, s[1]!, s[2]!, face);
    };
    // The two flat faces across this axis.
    for (const sa of signs) pushFace(out, [at(sa, -1, -1, axis), at(sa, 1, -1, axis), at(sa, 1, 1, axis), at(sa, -1, 1, axis)]);
    // The four chamfers that run along it.
    for (const su of signs) for (const sv of signs) pushFace(out, [at(-1, su, sv, u), at(1, su, sv, u), at(1, su, sv, v), at(-1, su, sv, v)]);
  }
  for (const sx of signs) for (const sy of signs) for (const sz of signs) pushFace(out, [pt(sx, sy, sz, 0), pt(sx, sy, sz, 1), pt(sx, sy, sz, 2)]);
  return fromPositions(out);
}

/**
 * A flat outline pushed through a depth, with its edges broken: the house way to cut a plate or a housing.
 * `outline` is x, y pairs. The solid is centred on z and keeps the outline's size (the bevel cuts in, not out).
 */
export function prism(outline: readonly number[], depth: number, bevel = 0, holes: readonly (readonly number[])[] = []): THREE.BufferGeometry {
  const path = (pts: readonly number[]): THREE.Vector2[] => {
    const list: THREE.Vector2[] = [];
    for (let i = 0; i + 1 < pts.length; i += 2) list.push(new THREE.Vector2(pts[i]!, pts[i + 1]!));
    return list;
  };
  const shape = new THREE.Shape(path(outline));
  for (const h of holes) shape.holes.push(new THREE.Path(path(h)));
  const b = Math.min(bevel, depth * 0.45);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: depth - b * 2, steps: 1, curveSegments: 1,
    bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1,
  });
  g.translate(0, 0, -(depth - b * 2) / 2);
  return g;
}

export interface LatheOpts {
  /** Blend the normals from one profile segment into the next: a dome, a bulb. Off, each change of slope is a crisp edge. */
  soft?: boolean;
  /** Start angle and sweep, radians. Angle 0 is +X, a quarter turn is +Z. */
  from?: number;
  sweep?: number;
}

/**
 * A profile of radius, height pairs turned about Y. Round about the axis and crisp along the profile, which is how a
 * turned or spun part looks. List the profile so the outside is on its right: outward along the bottom, up the wall,
 * inward across the top.
 */
export function lathe(profile: readonly number[], seg: number, o: LatheOpts = {}): THREE.BufferGeometry {
  const n = profile.length / 2;
  const from = o.from ?? 0, sweep = o.sweep ?? Math.PI * 2;
  const segN: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dr = profile[i * 2 + 2]! - profile[i * 2]!, dy = profile[i * 2 + 3]! - profile[i * 2 + 1]!;
    const len = Math.hypot(dr, dy) || 1;
    segN.push(dy / len, -dr / len);
  }
  /** Normal (radial, up) at point `p` of segment `i`. */
  const normalAt = (i: number, p: number): [number, number] => {
    if (!o.soft) return [segN[i * 2]!, segN[i * 2 + 1]!];
    const j = p === i ? i - 1 : i + 1;
    if (j < 0 || j >= n - 1) return [segN[i * 2]!, segN[i * 2 + 1]!];
    const r = segN[i * 2]! + segN[j * 2]!, y = segN[i * 2 + 1]! + segN[j * 2 + 1]!;
    const len = Math.hypot(r, y) || 1;
    return [r / len, y / len];
  };
  const pos: number[] = [], nor: number[] = [];
  const put = (r: number, y: number, nr: number, ny: number, c: number, s: number) => {
    pos.push(r * c, y, r * s);
    nor.push(nr * c, ny, nr * s);
  };
  for (let i = 0; i < n - 1; i++) {
    const r0 = profile[i * 2]!, y0 = profile[i * 2 + 1]!, r1 = profile[i * 2 + 2]!, y1 = profile[i * 2 + 3]!;
    const [n0r, n0y] = normalAt(i, i), [n1r, n1y] = normalAt(i, i + 1);
    for (let j = 0; j < seg; j++) {
      const t0 = from + (j / seg) * sweep, t1 = from + ((j + 1) / seg) * sweep;
      const c0 = Math.cos(t0), s0 = Math.sin(t0), c1 = Math.cos(t1), s1 = Math.sin(t1);
      if (r0 > 1e-5) {
        put(r0, y0, n0r, n0y, c0, s0); put(r1, y1, n1r, n1y, c0, s0); put(r0, y0, n0r, n0y, c1, s1);
      }
      if (r1 > 1e-5) {
        put(r1, y1, n1r, n1y, c0, s0); put(r1, y1, n1r, n1y, c1, s1); put(r0, y0, n0r, n0y, c1, s1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  return g;
}

/** A round bar through x, y, z points, bent smoothly. */
export function tube(pts: readonly number[], r: number, radial = 5, perSpan = 3, closed = false): THREE.BufferGeometry {
  const list: THREE.Vector3[] = [];
  for (let i = 0; i + 2 < pts.length; i += 3) list.push(new THREE.Vector3(pts[i]!, pts[i + 1]!, pts[i + 2]!));
  const curve = new THREE.CatmullRomCurve3(list, closed, 'catmullrom', 0.5);
  return new THREE.TubeGeometry(curve, Math.max(1, (list.length - (closed ? 0 : 1)) * perSpan), r, radial, closed);
}

/** A straight round bar from a to b with its ends open: 2 triangles a side. */
export function rod(a: readonly number[], b: readonly number[], r: number, radial = 5, r2 = r): THREE.BufferGeometry {
  return aim(new THREE.CylinderGeometry(r2, r, 1, radial, 1, true), a, b, true);
}

/** Turns a geometry built along Y (centred) so it runs from a to b. With `stretch`, a unit length becomes the span. */
export function aim(g: THREE.BufferGeometry, a: readonly number[], b: readonly number[], stretch = false): THREE.BufferGeometry {
  _a.set(a[0]!, a[1]!, a[2]!);
  _b.set(b[0]!, b[1]!, b[2]!);
  const len = _a.distanceTo(_b);
  _v.subVectors(_b, _a).normalize();
  _q.setFromUnitVectors(Y, _v);
  _p.addVectors(_a, _b).multiplyScalar(0.5);
  _m.compose(_p, _q, _s.set(1, stretch ? len : 1, 1));
  g.applyMatrix4(_m);
  return g;
}

/** A limb or sausage from a to b: rounded ends, `radial` sides. */
export function capsule(a: readonly number[], b: readonly number[], r: number, radial = 6, caps = 1): THREE.BufferGeometry {
  const len = Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!);
  return aim(new THREE.CapsuleGeometry(r, Math.max(0.001, len), caps, radial), a, b);
}

/** A bolt head or rivet standing on Y: a short frustum with a top and no bottom. */
export function stud(r: number, h: number, sides = 4): THREE.BufferGeometry {
  const out: number[] = [];
  const top: number[][] = [];
  for (let i = 0; i < sides; i++) {
    const t0 = (i / sides) * Math.PI * 2 + Math.PI / sides, t1 = ((i + 1) / sides) * Math.PI * 2 + Math.PI / sides;
    const a = [Math.cos(t0) * r, 0, Math.sin(t0) * r], b = [Math.cos(t1) * r, 0, Math.sin(t1) * r];
    const c = [b[0]! * 0.62, h, b[2]! * 0.62], d = [a[0]! * 0.62, h, a[2]! * 0.62];
    pushFace(out, [a, b, c, d], [0, h * 0.4, 0]);
    top.push(d);
  }
  pushFace(out, top, [0, 0, 0]);
  return fromPositions(out);
}

/** A flat panel in the XY plane facing +Z, split so a colour ramp across it has somewhere to live. */
export function panel(w: number, h: number, nx = 1, ny = 1): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(w, h, nx, ny);
}

/** Seeded numbers for a shape: the same seed always builds the same piece. */
export function seeded(seed: number): { next: () => number; range: (lo: number, hi: number) => number } {
  const next = mulberry32(seed * 2654435761 + 97);
  return { next, range: (lo, hi) => lo + next() * (hi - lo) };
}

export function hashText(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

// ---------------------------------------------------------------------------------------------------------------------
// Paint: stencils drawn in code
// ---------------------------------------------------------------------------------------------------------------------

export const STENCIL_FONT = 'Impact, "Arial Narrow Bold", "Arial Black", "Helvetica Neue", sans-serif';

/** A canvas texture, or a one-pixel stand-in where there is no page to draw on (the test runner). */
export function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void): THREE.Texture {
  if (typeof document === 'undefined') {
    const t = new THREE.DataTexture(new Uint8Array([195, 203, 208, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d')!;
  draw(c, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Sprays `text` through a stencil plate: block capitals with the bridges a real stencil leaves in each letter, and
 * the thin patches of a can held too far away. Fills the box x, y, w, h.
 */
export function sprayStencil(c: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, h: number, color: string = TALLOW.stencil): void {
  const rng = seeded(hashText(text));
  c.save();
  c.textBaseline = 'middle';
  c.textAlign = 'center';
  const px = Math.floor(h * 0.92);
  c.font = `${px}px ${STENCIL_FONT}`;
  const measured = c.measureText(text).width || 1;
  const squeeze = Math.min(1, (w * 0.96) / measured);
  c.fillStyle = color;
  c.translate(x + w / 2, y + h / 2 + px * 0.04);
  c.scale(squeeze, 1);
  c.fillText(text, 0, 0);
  // Bridges: a thin uncut bar through every letter, where the plate held together.
  c.globalCompositeOperation = 'destination-out';
  let cursor = -measured / 2;
  for (const ch of text) {
    const cw = c.measureText(ch).width;
    // Thin letters (I, 1) have nothing to bridge: a cut through their one stem would erase them.
    if (cw > px * 0.34) c.fillRect(cursor + cw * 0.5 - px * 0.02, -px * 0.6, px * 0.04, px * 1.2);
    cursor += cw;
  }
  // Thin paint.
  for (let i = 0; i < 90; i++) {
    c.globalAlpha = rng.range(0.25, 0.9);
    const s = rng.range(1, px * 0.05);
    c.fillRect(rng.range(-measured / 2, measured / 2), rng.range(-px / 2, px / 2), s * rng.range(1, 5), s);
  }
  c.restore();
}

interface Decal { material: THREE.MeshStandardMaterial; aspect: number }
const decalCache = new Map<string, Decal>();
let decalGeneration = -1;

/**
 * Stencilled words as a thin lit quad, cut out by alpha so the steel shows between the letters. `height` is the
 * letter height in metres; the quad is as wide as the words need, or squeezed into `maxWidth`. Faces +Z.
 */
export function stencilDecal(text: string, height: number, maxWidth = Infinity, color: string = TALLOW.stencil): THREE.Mesh {
  if (decalGeneration !== generation) {
    decalCache.clear();
    decalGeneration = generation;
  }
  const key = `${text}|${color}`;
  let d = decalCache.get(key);
  if (!d) {
    const H = 128;
    const W = Math.min(1024, Math.max(128, Math.ceil((text.length * 0.56 * H) / 64) * 64));
    const tex = canvasTexture(W, H, (c, w, h) => sprayStencil(c, text, 0, 0, w, h, color));
    const material = patched(new THREE.MeshStandardMaterial({
      map: tex, alphaTest: 0.35, transparent: false, metalness: 0, roughness: 0.85,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    decalCache.set(key, (d = { material, aspect: W / H }));
  }
  const w = Math.min(maxWidth, height * d.aspect);
  const m = new THREE.Mesh(sharedPlane(), d.material);
  m.scale.set(w, height, 1);
  m.name = `stencil:${text}`;
  return m;
}

let unitPlane: THREE.PlaneGeometry | null = null;
function sharedPlane(): THREE.PlaneGeometry {
  return (unitPlane ??= new THREE.PlaneGeometry(1, 1));
}

/** Lays a decal on a surface: at a point, facing along a normal, with its words running along `right`. */
export function layDecal(decal: THREE.Mesh, at: readonly number[], normal: readonly number[], right: readonly number[], lift = 0.004): THREE.Mesh {
  const z = new THREE.Vector3(normal[0]!, normal[1]!, normal[2]!).normalize();
  const x = new THREE.Vector3(right[0]!, right[1]!, right[2]!).normalize();
  const y = new THREE.Vector3().crossVectors(z, x).normalize();
  x.crossVectors(y, z);
  decal.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  decal.position.set(at[0]! + z.x * lift, at[1]! + z.y * lift, at[2]! + z.z * lift);
  return decal;
}

/**
 * Many copies of one static piece in as few draw calls as the piece has meshes. Give it a piece from any `create*`
 * that nothing will move (a row of vats, a hall of shrouds) and where the copies go. The copies share the piece's
 * geometry and materials; switches on the original (`setLit`, `setBacklight`) change every copy at once.
 */
export function instanceTallowProp(source: THREE.Object3D, transforms: readonly THREE.Matrix4[]): THREE.Group {
  const out = new THREE.Group();
  out.name = `${source.name || 'tallow'}:instances`;
  source.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(source.matrixWorld).invert();
  const local = new THREE.Matrix4();
  source.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    local.multiplyMatrices(inv, m.matrixWorld);
    const im = new THREE.InstancedMesh(m.geometry, m.material, transforms.length);
    for (let i = 0; i < transforms.length; i++) im.setMatrixAt(i, _m.multiplyMatrices(transforms[i]!, local));
    im.instanceMatrix.needsUpdate = true;
    im.renderOrder = m.renderOrder;
    im.name = m.name;
    im.computeBoundingSphere();
    out.add(im);
  });
  return out;
}
