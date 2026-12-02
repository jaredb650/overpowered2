/**
 * The long-bone shard kit (gore overhaul 2, stage 2c): what a limb's bones break into, as the skull kit in chunks.ts is
 * what a head breaks into. Four kinds, each one instanced draw in `ChunkField`, pooled and inside its cap on moving
 * pieces like every other loose piece:
 *
 *   boneShaft    a length of shaft broken at both ends: the hollow wall, red spongy bone in the break, the marrow in it
 *   boneSliver   a long splinter off a shaft's wall, sharp at one end
 *   boneKnuckle  a joint end: the two knuckles of an elbow or a knee on a stub of broken shaft
 *   bonePlate    a flat shard of shoulder blade or pelvis
 *
 * They are built in code with the stump kit's forms (gore/stumps/kit.ts), in units: a piece thrown at `size` s is about
 * `BONE_LENGTH[kind] * s` metres long. `bonesFor` says which pieces an event throws.
 *
 * Charred bodies (stage 3): a piece is as burnt as the body it came from, by `ChunkField.char` set round the spawn, the
 * same switch every loose piece has. Its material is `cookable` (cooked.ts), so it goes matt black-brown with no marrow red.
 */
import * as THREE from 'three';
import { mulberry32 } from '../core/math';
import { blob, BLOOD, clamp01, disc, fan, gridTris, loft, noise, Paint, ring, Soup, thickShell, tissue, type Painter } from './stumps/kit';
import type { LimbJoint, LimbTear } from './stumps/limb';

export type BoneKind = 'boneShaft' | 'boneSliver' | 'boneKnuckle' | 'bonePlate';
export const BONE_KINDS: readonly BoneKind[] = ['boneShaft', 'boneSliver', 'boneKnuckle', 'bonePlate'];

/** Slots a kind is given at load (`ChunkTuning.capacity`; the "Mess" setting's share of them is in use). */
export const BONE_CAPACITY: Readonly<Record<BoneKind, number>> = { boneShaft: 48, boneSliver: 72, boneKnuckle: 24, bonePlate: 24 };

/** A piece's length in its own units: thrown at size `s` it is this many times `s` long. */
export const BONE_LENGTH: Readonly<Record<BoneKind, number>> = { boneShaft: 2.4, boneSliver: 2.8, boneKnuckle: 2.1, bonePlate: 2.2 };

const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);
const _pt = new Paint();
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const IVORY = new THREE.Color(0xcdbb96);

/** Bone as it leaves a body: pale, yellowed, smeared. `k` is how bloody. */
const boneOut = (k: number): Painter => (p, out) =>
  tissue.bone(out, 0.6 + 0.3 * noise(p.x * 9, p.y * 9, p.z * 9)).tint(IVORY, 0.7).stain(k + 0.2 + 0.45 * noise(p.x * 3.1 + 4, p.y * 2.2, p.z * 3.1));
const spongy: Painter = (p, out) => tissue.sponge(out, 0.25 + 0.5 * noise(p.x * 14, p.y * 14, p.z * 14)).blood(0.3, 0.6);
const marrow: Painter = (p, out) => tissue.sponge(out, 0.08 + 0.2 * noise(p.x * 16, p.y * 16, p.z * 16)).blood(0.6, 0.8);

/**
 * A soup as a loose piece: its blood painted into the vertex colours (a loose piece has no shader of its own to draw a
 * stain), and only what a plain material reads.
 */
function piece(s: Soup): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const n = s.vertices;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const soak = s.coat[i * 4 + 3]!;
    // The stain's ragged edge, by vertex: on above a threshold that wanders.
    const x = s.pos[i * 3]!, y = s.pos[i * 3 + 1]!, z = s.pos[i * 3 + 2]!;
    const t = clamp01((soak - 0.36 - 0.22 * noise(x * 5, y * 5, z * 5)) / 0.26) * 0.92;
    col[i * 3] = s.col[i * 3]! + (BLOOD.r - s.col[i * 3]!) * t;
    col[i * 3 + 1] = s.col[i * 3 + 1]! + (BLOOD.g - s.col[i * 3 + 1]!) * t;
    col[i * 3 + 2] = s.col[i * 3 + 2]! + (BLOOD.b - s.col[i * 3 + 2]!) * t;
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(s.pos, 3));
  const nor = s.normals();
  // A vertex only triangles of no area use (a break that passes through a point of its grid) has no normal: any will do.
  for (let i = 0; i < n; i++) if (Math.hypot(nor[i * 3]!, nor[i * 3 + 1]!, nor[i * 3 + 2]!) < 0.5) { nor[i * 3] = 0; nor[i * 3 + 1] = 1; nor[i * 3 + 2] = 0; }
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(s.idx);
  // About its own middle, so a thrown piece spins about itself.
  g.computeBoundingBox();
  const c = g.boundingBox!.getCenter(new THREE.Vector3());
  g.translate(-c.x, -c.y, -c.z);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** A shaft's wall between two broken ends: three flat sides, hollow, the break spongy. Returns its soup. */
function shaft(): Soup {
  const s = new Soup();
  const nu = 8, n = 10, half = 1.2, r = 0.34;
  const spike = (a: number, at: number, w: number, h: number) => { const d = Math.abs(wrap(a - at)) / w; return d < 1 ? h * (1 - d) ** 1.2 : 0; };
  const top = (a: number) => half * 0.5 + spike(a, 0.6, 0.9, 0.9) + spike(a, 3.6, 0.6, 0.42) + noise(a * 2.3, 1.1, 0.4) * 0.16;
  const bottom = (a: number) => -half * 0.55 - spike(a, 2.4, 0.8, 0.8) - spike(a, 5.2, 0.5, 0.36) + noise(a * 2.6, 4.7, 2.2) * 0.16;
  const outer: THREE.Vector3[] = [], inner: THREE.Vector3[] = [], keep: number[] = [];
  for (let i = 0; i < n; i++) {
    const y = -half * 1.25 + (i / (n - 1)) * half * 2.5;
    for (let j = 0; j < nu; j++) {
      const a = (j / nu) * Math.PI * 2;
      const rr = r * (1 + 0.1 * Math.cos(a * 3 + 0.7)) * (1 + 0.05 * noise(a * 2, y * 2, 1.3));
      outer.push(v3(Math.sin(a) * rr, y, Math.cos(a) * rr));
      inner.push(v3(Math.sin(a) * rr * 0.54, y, Math.cos(a) * rr * 0.54));
      keep.push(Math.min(top(a) - y, y - bottom(a)));
    }
  }
  thickShell(s, {
    tris: gridTris(n, nu, true), outer, inner, keep,
    paintOuter: boneOut(0.22), paintInner: spongy, bands: 2,
    paintRim: (p, out, _t, band) => (band === 0 ? tissue.bone(out, 0.95).tint(IVORY, 0.3).stain(0.1) : spongy(p, out, 0, 0)),
  });
  // The marrow, a dark red core that stops short of both breaks.
  const rings = [-0.72, -0.3, 0.2, 0.62].map(y => ring(v3(0, y, 0), Y, X, 6, () => r * 0.5));
  const ids = loft(s, rings, marrow);
  fan(s, ids[3]!, v3(0.02, 0.72, 0), marrow(v3(0, 0.7, 0), _pt, 0, 0));
  fan(s, ids[0]!, v3(-0.02, -0.82, 0), marrow(v3(0, -0.8, 0), _pt, 0, 0), true);
  return s;
}

/** A splinter off a shaft's wall: a third of the way round it, long, sharp at one end and ragged at the other. */
function sliver(): Soup {
  const s = new Soup();
  const cols = 5, rows = 12, half = 1.4, r = 0.36, span = 1.9;
  const outer: THREE.Vector3[] = [], inner: THREE.Vector3[] = [], keep: number[] = [];
  for (let i = 0; i < rows; i++) {
    const t = i / (rows - 1);
    const y = -half + t * half * 2;
    for (let j = 0; j < cols; j++) {
      const u = j / (cols - 1) - 0.5;
      const a = u * span;
      const rr = r * (1 + 0.06 * noise(a * 3, y * 2, 2.2));
      outer.push(v3(Math.sin(a) * rr, y, Math.cos(a) * rr - r * 0.8));
      inner.push(v3(Math.sin(a) * rr * 0.62, y, Math.cos(a) * rr * 0.62 - r * 0.8));
      // Narrowing to a point at the top, bitten into at the foot, its sides uneven.
      const width = 0.5 * (1 - t ** 1.6) * (0.85 + 0.3 * noise(y * 2.1, 3.3, 0.7));
      keep.push(Math.min(width - Math.abs(u) + 0.04, (t - 0.06 - 0.1 * Math.abs(noise(u * 6, 1.2, 5.5))) * 2));
    }
  }
  thickShell(s, {
    tris: gridTris(rows, cols, false), outer, inner, keep,
    paintOuter: boneOut(0.3),
    paintInner: (p, out) => tissue.sponge(out, 0.3 + 0.5 * noise(p.x * 12, p.y * 5, p.z * 12)).blood(0.35 + 0.3 * Math.max(0, noise(p.x * 5, p.y * 3, 1)), 0.6),
    bands: 1,
    paintRim: (p, out) => tissue.bone(out, 0.9).tint(IVORY, 0.3).stain(0.2 + 0.3 * noise(p.x * 9, p.y * 9, p.z * 9)),
  });
  return s;
}

/** A joint end: a stub of broken shaft flaring to two knuckles with their cartilage on. */
function knuckle(): Soup {
  const s = new Soup();
  const r = 0.3;
  const gristle: Painter = (p, out) => {
    tissue.cartilage(out, 0.62 + 0.2 * noise(p.x * 7, p.y * 7, p.z * 7)).tint(IVORY, 0.55).stain(0.5 + 0.4 * noise(p.x * 3.3 + 2, p.y * 3, p.z * 3.3));
    return out;
  };
  const bone = boneOut(0.3);
  const profile: [number, number, number][] = [[-0.95, r, r], [-0.45, r * 0.96, r * 0.96], [0.05, r * 1.08, r], [0.42, r * 1.75, r * 1.3], [0.72, r * 2.05, r * 1.42], [0.95, r * 1.7, r * 1.2]];
  const rings = profile.map(([y, rx, rz], i) => {
    const pts = ring(v3(0, y, 0), Y, X, 9, () => rx, rz / rx);
    // The break at the foot is not square.
    if (i === 0) pts.forEach((p, j) => { p.y += 0.34 * Math.max(0, noise(j * 1.7, 2.2, 0.4)) - 0.1 * (j % 2); });
    return pts;
  });
  const ids = loft(s, rings, (p, out, i, j) => (p.y > 0.3 ? gristle(p, out, i, j) : bone(p, out, i, j)));
  fan(s, ids[5]!, v3(0, 1.0, 0), gristle(v3(0, 1, 0), _pt, 0, 0));
  for (const side of [-1, 1]) blob(s, 7, 5, (d, out) => out.set(side * r * 0.98 + d.x * r * 0.95, 0.84 + d.y * r * 0.82, r * 0.1 + d.z * r * 1.22), gristle);
  // The broken stub's open end: spongy bone and marrow.
  disc(s, 2, 9, (t, a, out) => out.set(Math.cos(a) * r * 0.92 * t, -0.84 + 0.1 * (1 - t), -Math.sin(a) * r * 0.92 * t), (p, out, i) => (i < 2 ? marrow(p, out, 0, 0) : spongy(p, out, 0, 0)));
  // The disc faces up, into the stub: turned over, it closes the foot.
  return flipLast(s, 2 * 9 + 9);
}

/** Turns over the last `tris` triangles added. */
function flipLast(s: Soup, tris: number): Soup {
  for (let i = s.idx.length - tris * 3; i < s.idx.length; i += 3) {
    if (i < 0) continue;
    const a = s.idx[i]!;
    s.idx[i] = s.idx[i + 2]!;
    s.idx[i + 2] = a;
  }
  return s;
}

/** A flat shard of shoulder blade or pelvis: thin, a little curved, a ridge along it, its broken edge spongy. */
function plate(): Soup {
  const s = new Soup();
  const n = 9, half = 1.15;
  const rnd = mulberry32(733);
  const lobes = Array.from({ length: 5 }, () => 0.5 + 0.8 * rnd());
  const outline = (a: number) => {
    const t = ((a / (Math.PI * 2)) % 1 + 1) % 1 * lobes.length;
    const i = Math.floor(t), f = t - i;
    return lobes[i % lobes.length]! * (1 - f) + lobes[(i + 1) % lobes.length]! * f;
  };
  const outer: THREE.Vector3[] = [], inner: THREE.Vector3[] = [], keep: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = (j / (n - 1) - 0.5) * half * 2, z = (i / (n - 1) - 0.5) * half * 2;
      // Dished, with a ridge standing along it as a shoulder blade's spine does.
      const dish = 0.16 * (x * x + z * z);
      const ridge = 0.2 * Math.exp(-((x * 0.5 + z * 0.9 - 0.1) ** 2) / 0.03);
      const thick = 0.075 + 0.05 * Math.exp(-((x * 0.5 + z * 0.9 - 0.1) ** 2) / 0.06);
      outer.push(v3(x, dish + ridge + thick, z));
      inner.push(v3(x, dish - thick, z));
      const d = Math.hypot(x * 0.82, z);
      keep.push(outline(Math.atan2(x, z)) * 0.86 - d + 0.05 * noise(x * 4, 1.3, z * 4));
    }
  }
  thickShell(s, {
    tris: gridTris(n, n, false), outer, inner, keep,
    paintOuter: boneOut(0.34), paintInner: boneOut(0.5), bands: 2,
    paintRim: (p, out, _t, band) => (band === 0 ? tissue.bone(out, 0.92).tint(IVORY, 0.3).stain(0.15) : spongy(p, out, 0, 0)),
    rimAt: (p, t) => { p.y += noise(p.x * 9, p.z * 9, t * 2) * 0.02; },
  });
  // gridTris' rows run +z with columns +x: seen from +y that is clockwise, so the faces are turned over.
  return flipLast(s, s.triangles);
}

/** The kit's geometries, for `ChunkField.ensure`. */
export function buildBoneKit(): Map<BoneKind, THREE.BufferGeometry> {
  return new Map<BoneKind, THREE.BufferGeometry>([
    ['boneShaft', piece(shaft())], ['boneSliver', piece(sliver())], ['boneKnuckle', piece(knuckle())], ['bonePlate', piece(plate())],
  ]);
}

/** One piece to throw: its kind, and its size on a 1.85 m body. */
export interface BoneThrow { kind: BoneKind; size: number }

/** What throws bone. */
export type BoneEvent =
  /** A limb cut at a joint: two or three pieces. */
  | 'cut'
  /** A band of flesh stripped to the bone: one or two splinters. */
  | 'strip'
  /** A joint broken in the body: one splinter. */
  | 'break'
  /** A chest blown open: a couple of pieces more than its ribs. */
  | 'blowout';

/** How thick a joint's bones are against an elbow's. */
const JOINT_SIZE: Readonly<Record<LimbJoint, number>> = { shoulder: 1.05, elbow: 1, wrist: 0.68, hip: 1.25, knee: 1.15, ankle: 0.75 };

const out: BoneThrow[] = [];

/**
 * The pieces an event throws, chosen by `seed` (any number: gore passes `seedOf(damage)`, so they are the same for the
 * same hit). A cut is two or three: a splinter always, a joint end if the limb came out of its joint and a length of
 * shaft if the bone broke, and a flat shard from a shoulder or a hip. The list is reused: read it before the next call.
 */
export function bonesFor(event: BoneEvent, seed: number, joint?: LimbJoint, tear?: LimbTear): readonly BoneThrow[] {
  const rnd = mulberry32(seed >>> 0);
  out.length = 0;
  const add = (kind: BoneKind, size: number) => out.push({ kind, size: size * (0.85 + 0.3 * rnd()) });
  if (event === 'strip') {
    add('boneSliver', 0.026);
    if (rnd() < 0.5) add('boneSliver', 0.02);
  } else if (event === 'break') {
    add('boneSliver', 0.022);
  } else if (event === 'blowout') {
    add('bonePlate', 0.03);
    add('boneSliver', 0.03);
    if (rnd() < 0.5) add('boneSliver', 0.024);
  } else {
    const k = JOINT_SIZE[joint ?? 'elbow'];
    const broken = tear === 'snap' || tear === 'shred';
    add('boneSliver', 0.03 * k);
    if (joint === 'shoulder' || joint === 'hip') add('bonePlate', 0.034 * k);
    else if (broken || rnd() < 0.5) add('boneSliver', 0.024 * k);
    if (broken) add('boneShaft', 0.03 * k);
    else add('boneKnuckle', 0.03 * k);
    if (out.length > 3) out.length = 3;
  }
  return out;
}
