/**
 * How a trunk breaks (docs/proposals/torso-gore.md). Three ways, and one choice made once per death:
 *
 *  - crack: anything that bursts a body (a rocket, a grenade, a barrel, a shell, a round that obliterates, a frozen body
 *    shattering). The trunk comes apart into 3 to 6 capped pieces: skin outside, flesh, ribs and spine on every broken face.
 *  - waist: one burst in five, for variety. One tilted tear across the belly: the chest and the pelvis, the guts between them.
 *  - blowout: a big single round (`BLOWOUT_ROUNDS`, a shotgun at point blank). The body stays; its far side is opened.
 *
 * The pieces are cut once per archetype from the model in its bind pose (`Character.bakePose(true)`), with every limb and
 * the head already off and capped, and kept: a gib costs a few meshes and bodies, never a cut. Each piece rides the chest
 * or the hips at the moment of the gib, so for a frame it is still the trunk it came from.
 */
import * as THREE from 'three';
import type { CharacterInstance, DamageInfo } from '../core/contracts';
import { HumanoidBone as B } from '../characters/rig';
import { mulberry32 } from '../core/math';
import { cutMesh, weldTable, type BoneCrossing, type CutSide } from './cut';
import type { OrganKind, RibKind } from './organs';
import { buildSlabs, SlabTuning, type Slab } from './slabs';

export type TorsoBreak = 'crack' | 'waist' | 'blowout';

/** Rounds big enough to blow a trunk out through its back. The shotgun's point blank is `POINT_BLANK`. Not the Sabot's dart (owner, 2026-12-31): it zips through. */
export const BLOWOUT_ROUNDS: ReadonlySet<string> = new Set(['awl', 'furrow', 'ultramag', 'piledriver', 'judge', 'stakegun', 'lance']);
/** Metres from the muzzle at which a shotgun's pellets blow a trunk out. */
export const POINT_BLANK = 3;

export const TorsoTuning = {
  /**
   * A blast of this force or more on the body it bursts cracks the trunk into five or six pieces; a smaller one, and
   * anything that is not a blast (a round that obliterates, a frozen body), into three. The break used to be chosen by
   * force alone, over a line (420) that no weapon reached: a rocket's fireball gives 73 to 84, a grenade's 65 to 74, a
   * barrel's 46 to 74, the Gimlet's grenade 50 to 58. Over `six` (a boss, the nuke) it is always six.
   */
  bigFrom: 60,
  six: 1500,
  /** Of the big ones, the share that go into six pieces and not five. */
  sixShare: 0.4,
  /** A share of bursts that tear at the waist all the same, for variety. */
  waistShare: 0.2,
  /** How far the broken faces are pushed in and out along the cut, so they read as torn. Metres on a 1.85 m body. */
  jag: 0.016,
  /** Gibs a frame that get everything. Past this, three pieces, two organs, no ribcage. */
  fullPerFrame: 3,
  /** The most a trunk piece, an organ or the ribcage is thrown at, m/s, whatever the blast: they land in sight. */
  pieceSpeed: 7,
};

/** One gib's choice, made from the damage alone, so a co-op guest replaying the same kill makes the same one. */
export interface GibPlan {
  mode: TorsoBreak;
  pieces: 2 | 3 | 5 | 6;
  organs: OrganKind[];
  /**
   * Free strands of gut thrown out: every strand of a burst body's, on its own, to land and drape where it will (the
   * owner, 2026-11-18: "on obliteration the guts should detach from the body"). `hang` was a strand left hanging off the
   * pelvis's piece, and is false for every burst now; guts hang only from a man opened and still in one piece.
   */
  ropes: number;
  hang: boolean;
  /** Ribcage fragments thrown, in place. */
  ribs: RibKind[];
  /** Mid-size slabs of his own skin and meat thrown with the pieces (slabs.ts). */
  slabs: number;
  seed: number;
}

/**
 * A stable seed from where the round landed and what fired it. Guests get the same point over the wire: a round that struck
 * skin is seeded from its spot on the skin (bind space, millimetres), which the wire always carries, as a hit sent only to
 * be shown leaves its world point out (net/world/hitWire.ts).
 */
export function seedOf(d: Pick<DamageInfo, 'point' | 'source' | 'surface'>): number {
  let h = 2166136261;
  const mix = (v: number) => {
    h ^= v;
    h = Math.imul(h, 16777619) >>> 0;
  };
  const at = d.surface?.part === -1 ? d.surface.point : d.point;
  mix(Math.round(at.x * 1000));
  mix(Math.round(at.y * 1000));
  mix(Math.round(at.z * 1000));
  for (let i = 0; i < d.source.length; i++) mix(d.source.charCodeAt(i));
  return h >>> 0;
}

const ALL_RIBS: readonly RibKind[] = ['ribsUL', 'ribsLL', 'ribsUR', 'ribsLR', 'sternum', 'spine'];

/**
 * What a gib does with the trunk, chosen by what killed him. `torso` already on the damage (the host's choice, over the
 * wire) wins. `full` false is a gib past `fullPerFrame` this frame: the smallest version that still leaves the trunk's
 * pieces in its place. Everything it reads crosses the wire with the kill (the point, the source, the type, the force in
 * tenths), so every screen makes the same plan.
 */
export function planGib(d: Pick<DamageInfo, 'point' | 'source' | 'type'> & { torso?: TorsoBreak }, force: number, full = true): GibPlan {
  const seed = seedOf(d);
  const rnd = mulberry32(seed);
  const t = TorsoTuning;
  // Rolled whatever was told, so the rolls after it are the same on a guest told the answer.
  const roll = rnd();
  const waist = d.torso === 'waist' || (d.torso === undefined && roll < t.waistShare);
  if (waist) {
    return { mode: 'waist', pieces: 2, organs: full ? pickOrgans(rnd, ['liver', 'stomach'], 2) : ['liver'], ropes: full ? 2 : 1, hang: false, ribs: [], slabs: full ? SlabTuning.waist : SlabTuning.lite, seed };
  }
  // The wire carries a force in tenths: compared as the guest will see it.
  const f = Math.round(force * 10) / 10;
  const six = rnd() < t.sixShare;
  const pieces = !full ? 3 : f > t.six ? 6 : d.type === 'explosive' && f >= t.bigFrom ? (six ? 6 : 5) : 3;
  const organs = full ? pickOrgans(rnd, ['lung', 'lung', 'liver', 'heart', 'stomach'], 4) : pickOrgans(rnd, ['lung', 'liver'], 2);
  return { mode: 'crack', pieces, organs, ropes: full ? 2 + Math.floor(rnd() * 2) : 1, hang: false, ribs: full ? [...ALL_RIBS] : [], slabs: full ? SlabTuning.full : SlabTuning.lite, seed };
}

/** `n` of `from`, in a seeded order. */
function pickOrgans(rnd: () => number, from: readonly OrganKind[], n: number): OrganKind[] {
  const bag = [...from];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [bag[i], bag[j]] = [bag[j]!, bag[i]!];
  }
  return bag.slice(0, n);
}

/** True for a killing round that blows the trunk out instead of dropping the body whole. `dist` is from the muzzle. */
export function blowsOut(d: Pick<DamageInfo, 'source' | 'type' | 'region' | 'torso'>, dist: number): boolean {
  if (d.torso === 'blowout') return true;
  if (d.torso !== undefined) return false;
  if (d.region !== 'chest' && d.region !== 'abdomen') return false;
  if (BLOWOUT_ROUNDS.has(d.source)) return true;
  return (d.type === 'pellet' || d.source === 'shotgun' || d.source === 'deuce' || d.source === 'thresher') && dist <= POINT_BLANK;
}

/** Pellets from this close open a belly wide enough to spill it. A little past point blank: the gut is soft. */
export const GUT_RANGE = 4.5;
/** A blast at belly height this share of a body's health or more spills it. */
export const GUT_BLAST = 0.45;

/**
 * Whether a hit on a living (or dead) body leaves its guts hanging out: a shotgun in the belly from close, a big round
 * through it, a hard blast at belly height. `belly` is whether it landed there; `dist` metres from the shooter.
 */
export function spillsGuts(d: Pick<DamageInfo, 'type' | 'source' | 'spill'>, belly: boolean, severity: number, dist: number): boolean {
  if (d.spill) return true;
  if (!belly) return false;
  if (d.type === 'pellet' || d.source === 'shotgun' || d.source === 'deuce' || d.source === 'thresher') return dist <= GUT_RANGE;
  if (BLOWOUT_ROUNDS.has(d.source)) return true;
  return d.type === 'explosive' && severity >= GUT_BLAST;
}

// ---------------------------------------------------------------------------------------------
// The kit
// ---------------------------------------------------------------------------------------------

export interface TorsoPiece {
  /** In the model's bind space, relative to `side.origin`. Shared by every gib of this archetype: never dispose it. */
  side: CutSide;
  /** The bone it rides: the chest or the hips. */
  bone: number;
}

export interface TorsoKit {
  waist: TorsoPiece[];
  crack3: TorsoPiece[];
  crack5: TorsoPiece[];
  crack6: TorsoPiece[];
  /** The mid-size pieces lifted off this trunk's skin (slabs.ts). */
  slabs: Slab[];
  /** Each limb in the pieces it breaks into (`buildLimb`), by `KIT_LIMBS`. Filled by whoever can borrow the bodies to cut. */
  limbs: TorsoPiece[][];
  /** What building it cost, for the notes. */
  ms: number;
}

/** The bones a trunk is cut off at before it is cut up: the head and the four limbs, each with its cap. */
export const TRUNK_EXITS: readonly number[] = [B.neck, B.upperArmL, B.upperArmR, B.thighL, B.thighR];

interface Plane { p: THREE.Vector3; n: THREE.Vector3 }

/** Where bone `b` sits in bind: its rig offsets, summed (bind rotations are the identity). */
function bindPos(char: Pick<CharacterInstance, 'rig'>, b: number, out: THREE.Vector3): THREE.Vector3 {
  out.set(0, 0, 0);
  for (let i = b; i >= 0; i = char.rig.bones[i]!.parent) {
    const o = char.rig.bones[i]!.offset;
    out.x += o[0];
    out.y += o[1];
    out.z += o[2];
  }
  return out;
}

/**
 * Only the vertices the triangles use. A bake keeps every vertex of the body, limbs and head folded away included, and a
 * cut walks all of them: the trunk alone is about a third.
 */
function compact(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const index = g.getIndex()!;
  const count = g.getAttribute('position').count;
  const remap = new Int32Array(count).fill(-1);
  let n = 0;
  const idx = new Uint32Array(index.count);
  for (let i = 0; i < index.count; i++) {
    const v = index.getX(i);
    if (remap[v]! < 0) remap[v] = n++;
    idx[i] = remap[v]!;
  }
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(g.attributes)) {
    const a = attr as THREE.BufferAttribute;
    const src = a.array as THREE.TypedArray;
    const dst = new (src.constructor as new (n: number) => THREE.TypedArray)(n * a.itemSize);
    for (let v = 0; v < count; v++) {
      const to = remap[v]!;
      if (to < 0) continue;
      for (let c = 0; c < a.itemSize; c++) dst[to * a.itemSize + c] = src[v * a.itemSize + c]!;
    }
    out.setAttribute(name, new THREE.BufferAttribute(dst, a.itemSize, a.normalized));
  }
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  g.dispose();
  return out;
}

/** Cuts every side by the plane, in each side's own frame. Pieces that miss it stay as they are. */
function split(sides: readonly CutSide[], plane: Plane, discs: readonly BoneCrossing[]): { above: CutSide[]; below: CutSide[] } {
  const above: CutSide[] = [];
  const below: CutSide[] = [];
  const p = new THREE.Vector3();
  for (const side of sides) {
    p.copy(plane.p).sub(side.origin);
    const local = discs.map(d => ({ x: d.x - side.origin.x, y: d.y - side.origin.y, z: d.z - side.origin.z, radius: d.radius }))
      // A disc outside the piece would float beside it.
      .filter(d => d.x > side.min.x && d.x < side.max.x && d.y > side.min.y && d.y < side.max.y && d.z > side.min.z && d.z < side.max.z);
    // One rigid piece a side: a trunk's caps and kit are islands of its mesh, and they go where the piece goes.
    const r = cutMesh(side.geometry, p, plane.n, local, null, 1, undefined, side.geometry.hasAttribute('skinIndex'));
    if (r.above.length === 0 || r.below.length === 0) {
      for (const s of r.above) s.geometry.dispose();
      for (const s of r.below) s.geometry.dispose();
      (side.origin.dot(plane.n) - plane.p.dot(plane.n) > 0 ? above : below).push(side);
      continue;
    }
    for (const s of [...r.above, ...r.below]) s.origin.add(side.origin);
    above.push(...r.above);
    below.push(...r.below);
    side.geometry.dispose();
  }
  return { above, below };
}

/** A position hash in -1..1 on a 3 mm grid, so both faces of one break move together. */
function jagNoise(x: number, y: number, z: number): number {
  let h = Math.imul(Math.round(x * 330), 73856093) ^ Math.imul(Math.round(y * 330), 19349663) ^ Math.imul(Math.round(z * 330), 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) & 0xffff) / 32767.5 - 1;
}

/**
 * Points for a piece's convex hull: its extreme vertex along each of 26 directions, then an even sample of the rest. The
 * cut's own sample is every nth vertex, which misses the corners a piece lands on, so the mesh sank a few centimetres
 * into the floor past its hull.
 */
function hullPoints(side: CutSide, planes?: readonly Plane[]): Float32Array {
  const g = side.geometry;
  const a = g.getAttribute('position').array as Float32Array;
  const n = a.length / 3;
  const picks = new Set<number>();
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
    if (dx === 0 && dy === 0 && dz === 0) continue;
    let best = -Infinity;
    let at = 0;
    for (let i = 0; i < n; i++) {
      const d = a[i * 3]! * dx + a[i * 3 + 1]! * dy + a[i * 3 + 2]! * dz;
      if (d > best) {
        best = d;
        at = i;
      }
    }
    picks.add(at);
  }
  const stride = Math.max(1, Math.floor(n / 70));
  for (let i = 0; i < n; i += stride) picks.add(i);

  // Identify cut planes that actually bound this piece (all pre-roughened vertices on one side) so we can inset
  // cut-face hull vertices slightly inward and prevent jagged neighboring gib hulls from interlocking on spawn.
  const bounds: { off: number; n: THREE.Vector3; sign: number; inset: number }[] = [];
  const o = side.origin;
  if (planes && n > 0) {
    for (let pi = 0; pi < planes.length; pi++) {
      const pl = planes[pi]!;
      const pn = pl.n;
      const off = pl.p.dot(pn);
      let minD = Infinity;
      let maxD = -Infinity;
      for (let i = 0; i < n; i++) {
        const d = (a[i * 3]! + o.x) * pn.x + (a[i * 3 + 1]! + o.y) * pn.y + (a[i * 3 + 2]! + o.z) * pn.z - off;
        if (d < minD) minD = d;
        if (d > maxD) maxD = d;
      }
      if (minD >= -3.5e-3 && maxD > 0.01) {
        bounds.push({ off, n: pn, sign: 1, inset: Math.min(0.002, maxD * 0.15) });
      } else if (maxD <= 3.5e-3 && minD < -0.01) {
        bounds.push({ off, n: pn, sign: -1, inset: Math.min(0.002, -minD * 0.15) });
      }
    }
  }

  const out = new Float32Array(picks.size * 3);
  let k = 0;
  for (const i of picks) {
    let vx = a[i * 3]!;
    let vy = a[i * 3 + 1]!;
    let vz = a[i * 3 + 2]!;
    if (bounds.length > 0) {
      for (let pass = 0; pass < 2; pass++) {
        for (let bi = 0; bi < bounds.length; bi++) {
          const b = bounds[bi]!;
          const signed = ((vx + o.x) * b.n.x + (vy + o.y) * b.n.y + (vz + o.z) * b.n.z - b.off) * b.sign;
          if (signed < b.inset) {
            const shift = (b.inset - signed) * b.sign;
            vx += b.n.x * shift;
            vy += b.n.y * shift;
            vz += b.n.z * shift;
          }
        }
      }
    }
    out[k++] = vx;
    out[k++] = vy;
    out[k++] = vz;
  }
  return out;
}

/** Pushes every vertex on a cut plane in or out along it, so a break is torn rather than sliced. */
function roughen(side: CutSide, planes: readonly Plane[], amount: number): void {
  const pos = side.geometry.getAttribute('position') as THREE.BufferAttribute;
  const a = pos.array as Float32Array;
  const o = side.origin;
  let moved = false;
  for (const { p, n } of planes) {
    const off = p.dot(n);
    for (let i = 0; i < a.length; i += 3) {
      const x = a[i]! + o.x, y = a[i + 1]! + o.y, z = a[i + 2]! + o.z;
      // 3 mm catches bone discs lifted 1.5 mm off the plane so they displace together with surrounding flesh.
      if (Math.abs(x * n.x + y * n.y + z * n.z - off) > 3e-3) continue;
      const k = jagNoise(x, y, z) * amount;
      a[i] = a[i]! + n.x * k;
      a[i + 1] = a[i + 1]! + n.y * k;
      a[i + 2] = a[i + 2]! + n.z * k;
      moved = true;
    }
  }
  pos.needsUpdate = true;
  if (moved) {
    const nrm = side.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const idx = side.geometry.getIndex();
    const capGroup = side.geometry.groups[1];
    if (nrm && idx && capGroup && capGroup.count > 0) {
      const na = nrm.array as Float32Array;
      const ia = idx.array as ArrayLike<number>;
      const start = capGroup.start;
      const end = start + capGroup.count;
      const touched = new Set<number>();
      for (let t = start; t < end; t += 3) {
        const i0 = ia[t]!, i1 = ia[t + 1]!, i2 = ia[t + 2]!;
        if (!touched.has(i0)) { touched.add(i0); na[i0 * 3] = na[i0 * 3 + 1] = na[i0 * 3 + 2] = 0; }
        if (!touched.has(i1)) { touched.add(i1); na[i1 * 3] = na[i1 * 3 + 1] = na[i1 * 3 + 2] = 0; }
        if (!touched.has(i2)) { touched.add(i2); na[i2 * 3] = na[i2 * 3 + 1] = na[i2 * 3 + 2] = 0; }
        const ax = a[i0 * 3]!, ay = a[i0 * 3 + 1]!, az = a[i0 * 3 + 2]!;
        const e1x = a[i1 * 3]! - ax, e1y = a[i1 * 3 + 1]! - ay, e1z = a[i1 * 3 + 2]! - az;
        const e2x = a[i2 * 3]! - ax, e2y = a[i2 * 3 + 1]! - ay, e2z = a[i2 * 3 + 2]! - az;
        const fx = e1y * e2z - e1z * e2y;
        const fy = e1z * e2x - e1x * e2z;
        const fz = e1x * e2y - e1y * e2x;
        na[i0 * 3] = na[i0 * 3]! + fx; na[i0 * 3 + 1] = na[i0 * 3 + 1]! + fy; na[i0 * 3 + 2] = na[i0 * 3 + 2]! + fz;
        na[i1 * 3] = na[i1 * 3]! + fx; na[i1 * 3 + 1] = na[i1 * 3 + 1]! + fy; na[i1 * 3 + 2] = na[i1 * 3 + 2]! + fz;
        na[i2 * 3] = na[i2 * 3]! + fx; na[i2 * 3 + 1] = na[i2 * 3 + 1]! + fy; na[i2 * 3 + 2] = na[i2 * 3 + 2]! + fz;
      }
      for (const v of touched) {
        const l = Math.hypot(na[v * 3]!, na[v * 3 + 1]!, na[v * 3 + 2]!);
        if (l > 1e-8) {
          na[v * 3] = na[v * 3]! / l;
          na[v * 3 + 1] = na[v * 3 + 1]! / l;
          na[v * 3 + 2] = na[v * 3 + 2]! / l;
        }
      }
      nrm.needsUpdate = true;
    }
    side.min.set(Infinity, Infinity, Infinity);
    side.max.set(-Infinity, -Infinity, -Infinity);
    for (let i = 0; i < a.length; i += 3) {
      const x = a[i]!, y = a[i + 1]!, z = a[i + 2]!;
      if (x < side.min.x) side.min.x = x;
      if (y < side.min.y) side.min.y = y;
      if (z < side.min.z) side.min.z = z;
      if (x > side.max.x) side.max.x = x;
      if (y > side.max.y) side.max.y = y;
      if (z > side.max.z) side.max.z = z;
    }
  }
  side.geometry.computeBoundingBox();
  side.geometry.computeBoundingSphere();
}

/**
 * Cuts this character's trunk into the kit. The character must have every one of `TRUNK_EXITS` hidden, so its bind copy is
 * the trunk alone with its five caps. Planes are fixed per archetype: four cuts give all four ways to break.
 */
export function buildKit(char: CharacterInstance): TorsoKit {
  const started = performance.now();
  const s = char.rig.height / 1.85;
  const rnd = mulberry32([...char.archetype].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261));
  const hips = bindPos(char, B.hips, new THREE.Vector3());
  const spine = bindPos(char, B.spine, new THREE.Vector3());
  const chest = bindPos(char, B.chest, new THREE.Vector3());
  const chestR = char.rig.bones[B.chest]!.hit?.radius ?? 0.16;
  const plane = (p: THREE.Vector3, n: THREE.Vector3): Plane => ({ p, n: n.normalize() });
  const waist = plane(new THREE.Vector3(0, spine.y + 0.05 * s, 0), new THREE.Vector3(rnd() * 0.3 - 0.15, 1, 0.22));
  const middle = plane(new THREE.Vector3(0.012 * s, 0, 0), new THREE.Vector3(1, 0.1, rnd() * 0.2 - 0.1));
  const ribL = plane(new THREE.Vector3(0, chest.y + 0.1 * s, 0), new THREE.Vector3(0.28, 1, -0.22));
  const ribR = plane(new THREE.Vector3(0, chest.y + 0.12 * s, 0), new THREE.Vector3(-0.3, 1, 0.26));
  const pelvis = plane(new THREE.Vector3(-0.01 * s, 0, 0), new THREE.Vector3(1, -0.12, 0.16));

  // Bone on the broken faces: the spine at the back, the rib ring round a cut through the chest, the sternum in front.
  const spineZ = -0.06 * s;
  const ring = (y: number): BoneCrossing[] => Array.from({ length: 10 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2 + 0.3;
    return { x: Math.sin(a) * chestR * 0.8, y, z: 0.012 * s - Math.cos(a) * chestR * 0.55, radius: 0.009 * s };
  });
  const spineDisc = (y: number): BoneCrossing => ({ x: 0, y, z: spineZ, radius: 0.022 * s });
  const column: BoneCrossing[] = [];
  for (let y = spine.y; y < chest.y + 0.26 * s; y += 0.045 * s) column.push({ x: 0, y, z: spineZ, radius: 0.016 * s });
  column.push({ x: 0, y: chest.y + 0.12 * s, z: 0.09 * s, radius: 0.012 * s });

  // Keep the binding as surface metadata for the rigid wound shader.
  const geometry = compact(char.bakePose(true, true));
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const whole: CutSide = {
    geometry, origin: new THREE.Vector3(), capCenter: new THREE.Vector3(), capNormal: new THREE.Vector3(0, 1, 0),
    hull: new Float32Array(0), min: box.min.clone(), max: box.max.clone(), capArea: 0,
  };
  // Before the trunk is cut up: the slabs are lifted off its whole skin.
  const slabs = buildSlabs(geometry, char, hips.y, chest.y);
  const byWaist = split([whole], waist, [spineDisc(waist.p.y)]);
  // Kept whole for the waist tear, and cut on for the rest: `split` disposes what it cuts, so the waist keeps copies.
  const keep = (sides: CutSide[]): CutSide[] => sides.map(c => ({
    ...c, geometry: c.geometry.clone(), origin: c.origin.clone(), min: c.min.clone(), max: c.max.clone(),
  }));
  const upper = keep(byWaist.above);
  const lower = keep(byWaist.below);
  const halves = split(byWaist.above, middle, column);
  const left = keep(halves.above);
  const right = keep(halves.below);
  const leftRibs = split(halves.above, ribL, ring(ribL.p.y));
  const rightRibs = split(halves.below, ribR, ring(ribR.p.y));
  const pelvisHalves = split(byWaist.below, pelvis, [{ x: 0, y: hips.y, z: spineZ, radius: 0.02 * s }]);

  const all = [waist, middle, ribL, ribR, pelvis];
  const split2 = (y: number) => (y > (spine.y + chest.y) / 2 ? B.chest : B.hips);
  const made = new Map<CutSide, TorsoPiece>();
  const piece = (side: CutSide): TorsoPiece => {
    let out = made.get(side);
    if (!out) {
      side.hull = hullPoints(side, all);
      roughen(side, all, TorsoTuning.jag * s);
      made.set(side, (out = { side, bone: split2(side.origin.y) }));
    }
    return out;
  };
  const pieces = (sides: CutSide[]) => sides.map(piece);
  const L = pieces(lower);
  const kit: TorsoKit = {
    waist: [...pieces(upper), ...L],
    crack3: [...pieces(left), ...pieces(right), ...L],
    crack5: [...pieces(leftRibs.above), ...pieces(leftRibs.below), ...pieces(rightRibs.above), ...pieces(rightRibs.below), ...L],
    crack6: [...pieces(leftRibs.above), ...pieces(leftRibs.below), ...pieces(rightRibs.above), ...pieces(rightRibs.below), ...pieces(pelvisHalves.above), ...pieces(pelvisHalves.below)],
    slabs,
    limbs: [],
    ms: 0,
  };
  kit.ms = performance.now() - started;
  return kit;
}

/**
 * The limbs a kit cuts up: the bone a limb hangs from, the next one down and the last, as the humanoid rig numbers them.
 * `LIMB_EXITS[i]` is the trunk exit it leaves by.
 */
/**
 * A machine's hull in the pieces it breaks into (the volume audit: a drone or a skitter burst into its limbs and twelve
 * scraps of 3 to 8 cm, and the body itself was nowhere). `char` comes with every limb that leaves on its own already
 * folded away: what is baked here is the hull alone, in bind, and it is cut in two across its longest side and each
 * half again across its next longest, with the planes tilted and the breaks jagged, so four pieces that fit together
 * are thrown where there was one body. A hull too thin to cut one way stays in fewer. They ride the rig's root bone.
 */
export function buildWreck(char: CharacterInstance): TorsoPiece[] {
  const rnd = mulberry32([...char.archetype].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261));
  const geometry = compact(char.bakePose(true));
  if (geometry.getAttribute('position').count < 12) {
    geometry.dispose();
    return [];
  }
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const centre = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const whole: CutSide = {
    geometry, origin: new THREE.Vector3(), capCenter: new THREE.Vector3(), capNormal: new THREE.Vector3(0, 1, 0),
    hull: new Float32Array(0), min: box.min.clone(), max: box.max.clone(), capArea: 0,
  };
  // The two longest of its three sides, longest first.
  const axes = (['x', 'y', 'z'] as const).slice().sort((a, b) => size[b] - size[a]);
  const tilt = (): number => (rnd() - 0.5) * 0.5;
  const across = (axis: 'x' | 'y' | 'z', shift: number): Plane => {
    const n = new THREE.Vector3(tilt(), tilt(), tilt());
    n[axis] = 1;
    const p = centre.clone();
    p[axis] += size[axis] * shift;
    return { p, n: n.normalize() };
  };
  const first = across(axes[0]!, (rnd() - 0.5) * 0.16);
  const second = across(axes[1]!, (rnd() - 0.5) * 0.16);
  const halves = split([whole], first, []);
  const quarters = split([...halves.above, ...halves.below], second, []);
  const sides = [...quarters.above, ...quarters.below];
  const jag = Math.min(size.x, size.y, size.z) * 0.035;
  const wreckPlanes = [first, second];
  return sides.map(side => {
    side.hull = hullPoints(side, wreckPlanes);
    roughen(side, wreckPlanes, jag);
    return { side, bone: 0 };
  });
}

export const KIT_LIMBS: readonly (readonly [upper: number, lower: number, end: number])[] = [
  [B.upperArmL, B.foreArmL, B.handL], [B.upperArmR, B.foreArmR, B.handR], [B.thighL, B.shinL, B.footL], [B.thighR, B.shinR, B.footR],
];

/** Every triangle of a bake, as one number each, for telling two bakes of one model apart (`buildLimb`). */
export function triangleSet(g: THREE.BufferGeometry): Set<number> {
  const index = g.getIndex()!.array as ArrayLike<number>;
  const n = g.getAttribute('position').count;
  const out = new Set<number>();
  for (let t = 0; t < index.length; t += 3) out.add(index[t]! + index[t + 1]! * n + index[t + 2]! * n * n);
  return out;
}

/**
 * One limb cut into the pieces it breaks into when it is destroyed outright (a loose arm or leg shot to bits, a top half
 * burst): four, each capped with torn flesh and bone as a trunk piece is. Two of the upper part (the arm or the thigh)
 * and two of the lower, the last of them the hand with its wrist or the boot with a shin in it. `char` must have every
 * trunk exit hidden but this limb's, and `trunk` is `triangleSet` of the same model's bake with all of them hidden: the
 * limb is every triangle here that is not there (the armpit's skin joins an arm to the chest, so it cannot be found as an
 * island). It is closed a little below its joint. Each piece rides the upper or the lower bone. Empty when there is none.
 */
export function buildLimb(char: CharacterInstance, bones: readonly [number, number, number], trunk: ReadonlySet<number>): TorsoPiece[] {
  const s = char.rig.height / 1.85;
  const [upper, lower, end] = bones;
  const a = bindPos(char, upper, new THREE.Vector3());
  const b = bindPos(char, lower, new THREE.Vector3());
  const c = bindPos(char, end, new THREE.Vector3());
  const along1 = b.clone().sub(a).normalize();
  const along2 = c.clone().sub(b).normalize();
  const rnd = mulberry32(upper * 7919 + [...char.archetype].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261));
  const tilt = (n: THREE.Vector3, k: number): THREE.Vector3 => n.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(k)).normalize();
  const r1 = (char.rig.bones[upper]!.hit?.radius ?? 0.06 * s) * 0.34;
  const r2 = (char.rig.bones[lower]!.hit?.radius ?? 0.05 * s) * 0.34;
  const disc = (p: THREE.Vector3, radius: number): BoneCrossing[] => [{ x: p.x, y: p.y, z: p.z, radius }];

  const whole = char.bakePose(true, true);
  const index = whole.getIndex()!.array as ArrayLike<number>;
  const n = whole.getAttribute('position').count;
  const own: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    if (!trunk.has(index[t]! + index[t + 1]! * n + index[t + 2]! * n * n)) own.push(index[t]!, index[t + 1]!, index[t + 2]!);
  }
  if (own.length < 60) {
    whole.dispose();
    return [];
  }
  whole.setIndex(own);
  const geometry = compact(whole);
  // Closed a little below its joint, where it is a whole tube of its own skin.
  const root = a.clone().addScaledVector(along1, (upper === B.thighL || upper === B.thighR ? 0.1 : 0.06) * s);
  const off = cutMesh(geometry, root, along1, disc(root, r1), null, 1, undefined, true);
  geometry.dispose();
  for (const piece of off.below) piece.geometry.dispose();
  const limb = off.above[0];
  if (!limb) return [];
  const mid1 = a.clone().lerp(b, 0.56);
  const mid2 = b.clone().lerp(c, 0.5);
  const planes: Plane[] = [
    { p: root, n: along1 },
    { p: mid1, n: tilt(along1, 0.5) },
    { p: b.clone().addScaledVector(along2, 0.02 * s), n: tilt(along1.clone().add(along2), 0.35) },
    { p: mid2, n: tilt(along2, 0.5) },
  ];
  const elbow = split([limb], planes[2]!, disc(planes[2]!.p, r2));
  const up = split(elbow.below, planes[1]!, disc(mid1, r1));
  const down = split(elbow.above, planes[3]!, disc(mid2, r2));
  const out: TorsoPiece[] = [];
  for (const [sides, bone] of [[[...up.below, ...up.above], upper], [[...down.below, ...down.above], lower]] as const) {
    for (const side of sides) {
      side.hull = hullPoints(side, planes);
      roughen(side, planes, TorsoTuning.jag * s * 0.8);
      out.push({ side, bone });
    }
  }
  return out;
}

/** The kit's pieces for a plan. */
export function kitPieces(kit: TorsoKit, plan: GibPlan): TorsoPiece[] {
  if (plan.mode === 'waist') return kit.waist;
  return plan.pieces === 3 ? kit.crack3 : plan.pieces === 6 ? kit.crack6 : kit.crack5;
}

const _m = new THREE.Matrix4();
const _o = new THREE.Matrix4();
const _b = new THREE.Vector3();
const _sc = new THREE.Vector3();

/**
 * Where a piece is now: its bone's world matrix, back from where that bone sits in bind (rig offsets, unturned, so the
 * same as the skin's inverse bind), to the piece's origin. Written into `p` and `q`. Exactly where its skin is this frame.
 */
export function placePiece(char: CharacterInstance, piece: TorsoPiece, p: THREE.Vector3, q: THREE.Quaternion): void {
  placeAt(char, piece.bone, piece.side.origin, p, q);
}

/** The same for anything that sits at `at` in the model's bind space and rides bone `b`: a slab. */
export function placeAt(char: Pick<CharacterInstance, 'bones' | 'rig'>, b: number, at: THREE.Vector3, p: THREE.Vector3, q: THREE.Quaternion): void {
  const bone = char.bones[b]!;
  bone.updateWorldMatrix(true, false);
  bindPos(char, b, _b);
  _o.makeTranslation(at.x - _b.x, at.y - _b.y, at.z - _b.z);
  _m.multiplyMatrices(bone.matrixWorld, _o);
  _m.decompose(p, q, _sc);
}
