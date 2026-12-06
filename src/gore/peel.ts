/**
 * The banana peel (a katana execution's `sliceOpts.hinge` and `sliceOpts.reveal`, single player only). The pure pieces the
 * slice uses (`SliceField.cutPeel`): joining cut pieces into one, the rib discs on a cut through the chest, the skin's lip
 * turned out along a cut edge; and `revealCut`, what spills out of the opening once the pieces exist (organs, guts, the
 * fountain), built from what gore already draws. Nothing here is sent in co-op.
 */
import * as THREE from 'three';
import type { CharacterInstance, Ctx, DamageInfo } from '../core/contracts';
import { rand } from '../core/math';
import { HumanoidBone, type GoreRegion } from '../characters/rig';
import type { BloodField } from './blood';
import type { ChunkField } from './chunks';
import { liningWall, type BoneCrossing, type CavityOptions, type CutSide } from './cut';
import type { OrganKind } from './organs';
import type { RopeField } from './rope';
import type { SpurtField } from './spurt';

export const PeelTuning = {
  /**
   * The gut tear stops in front of his spine (`PeelBuild.behind`): the line across his waist is this far forward of his
   * bones' line (negative: behind it; his spine lies 7 to 8 cm behind it, a man of 1.85 m), and behind the line his
   * insides stop `spineGap` short of the waist, under the meat that closes it.
   */
  spineLine: -0.045,
  spineGap: 0.045,
  /**
   * Seconds his legs stand after he is let go, while the tops fold open (the approved peel, seen upright), before his
   * hips and legs go to a ragdoll and he goes down as one body, the tops on his pelvis (`SliceField`, `Half.hub`).
   */
  stand: 0.7,
  /** How far each top may fold out from closed, radians (default, and the most a caller may ask). */
  angle: 2.0,
  angleMax: 2.6,
  /** How far it may close past where it was cut, radians: a little, so it can rock back. */
  inward: 0.12,
  /** Each top's outward turn as it lets go, rad/s (default, and the most a caller may ask). */
  spin: 0.9,
  spinMax: 5,
  /** Each top's angular damping while it folds (a little; the hinge's motor sets the pace). */
  damping: 2.2,
  /**
   * Seconds a top takes to fold fully open: its hinge's motor drives it at `angle / foldSeconds` rad/s with Rapier's motor
   * factor `foldStrength`; from about 1000 up it holds that pace whatever the piece weighs (90% open in 0.84 to 0.91 s on
   * the test body). Damping the piece's own turn did not slow it: most of a fold about an off-centre pivot is its fall.
   */
  foldSeconds: 1.05,
  foldStrength: 1000,
  /**
   * How far each top's hinge is tilted so its cut face turns towards the camera as it opens: the share of the turn about
   * his trunk's up added to the fold (0 folds straight out to the sides, its cut face edge-on to a camera in front).
   */
  toward: 0.9,
  /** A loose arm's bodies' angular damping: limp, not floppy. */
  limbDamping: 1.2,
  /**
   * Each top turns about a point out from the cut's centre towards its own side: half way to its middle, at least 2 cm and
   * at most this share of his trunk's half width.
   */
  pivotOut: 0.9,
  /** Hinged cuts alive at once; the oldest lets its pieces go free. One a body: a body is sliced once. */
  maxHinges: 4,
  /** The skin's lip along a revealed cut: turned out `lift` metres at the edge, fading to nothing `reach` back from it. */
  flare: { reach: 0.06, lift: 0.022 },
  /**
   * Rib discs on a cut through the chest (cut.ts draws them as it draws a bone's): a disc `radius` across every `step`
   * metres up his trunk, where the plane crosses a ring `side` x his chest's radius wide and `front` x it deep, from
   * `below` under his chest bone to `above` over it. On a 1.85 m man.
   */
  ribs: { step: 0.026, radius: 0.0065, side: 0.95, front: 0.72, below: 0.13, above: 0.21 },
  /** The fountain out of the opened belly: seconds, power. */
  fountain: { seconds: 2.4, power: 1.0 },
  /** How fast the belly's gut loop pays out of the opened belly as it unspools, m/s (`HangOptions.spillSpeed`). */
  gutSpill: 0.4,
};

const TOP_REGIONS: ReadonlySet<GoreRegion> = new Set<GoreRegion>(['head', 'chest', 'armL', 'forearmL', 'armR', 'forearmR', 'handL', 'handR']);
const BASE_REGIONS: ReadonlySet<GoreRegion> = new Set<GoreRegion>(['legL', 'shinL', 'legR', 'shinR', 'footL', 'footR']);

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();

/** The region of the bone whose hit capsule lies nearest `at` (world). */
export function regionNear(char: CharacterInstance, at: THREE.Vector3): GoreRegion {
  const defs = char.rig.bones;
  let best = Infinity;
  let region: GoreRegion = 'abdomen';
  for (let i = 0; i < defs.length; i++) {
    const hit = defs[i]!.hit;
    if (!hit) continue;
    const m = char.bones[i]!.matrixWorld;
    _a.set(hit.from[0], hit.from[1], hit.from[2]).applyMatrix4(m);
    _b.set(hit.to[0], hit.to[1], hit.to[2]).applyMatrix4(m);
    _q.copy(_b).sub(_a);
    const len = _q.lengthSq();
    const t = len > 1e-9 ? THREE.MathUtils.clamp(_p.copy(at).sub(_a).dot(_q) / len, 0, 1) : 0;
    const d = _p.copy(_a).addScaledVector(_q, t).distanceTo(at) - hit.radius;
    if (d < best) {
      best = d;
      region = defs[i]!.region;
    }
  }
  return region;
}

/**
 * Which piece of a peel an island of the waist cut goes with: an arm, a hand, the head and the chest with the top whatever
 * side of the waist they lie (a forearm hanging below his belt is still on his arm), a leg with the base, the rest (the
 * trunk, gear at the belt) by its side.
 */
export function peelSideOf(region: GoreRegion, above: boolean): 'top' | 'base' {
  if (TOP_REGIONS.has(region)) return 'top';
  if (BASE_REGIONS.has(region)) return 'base';
  return above ? 'top' : 'base';
}

/**
 * The pieces as one piece (their geometry joined, skin triangles first, then every cut face), in the first's frame: its
 * origin, its cut face. The pieces' geometry is disposed. Used once a cut, never in a frame.
 */
export function mergeSides(parts: readonly CutSide[]): CutSide {
  const first = parts[0]!;
  if (parts.length === 1) return first;
  const g0 = first.geometry;
  const names = Object.keys(g0.attributes);
  let verts = 0;
  let skinIdx = 0;
  let capIdx = 0;
  for (const s of parts) {
    verts += s.geometry.getAttribute('position').count;
    const groups = s.geometry.groups;
    skinIdx += groups[0]?.count ?? s.geometry.getIndex()!.count;
    capIdx += groups[1]?.count ?? 0;
  }
  const out = new THREE.BufferGeometry();
  for (const name of names) {
    const a = g0.getAttribute(name) as THREE.BufferAttribute;
    const Ctor = (a.array as THREE.TypedArray).constructor as new (n: number) => THREE.TypedArray;
    const arr = new Ctor(verts * a.itemSize);
    let at = 0;
    for (const s of parts) {
      const src = s.geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
      const n = s.geometry.getAttribute('position').count * a.itemSize;
      if (src) {
        const sa = src.array as THREE.TypedArray;
        if (name === 'position') {
          const dx = s.origin.x - first.origin.x, dy = s.origin.y - first.origin.y, dz = s.origin.z - first.origin.z;
          for (let i = 0; i < n; i += 3) {
            arr[at + i] = sa[i]! + dx;
            arr[at + i + 1] = sa[i + 1]! + dy;
            arr[at + i + 2] = sa[i + 2]! + dz;
          }
        } else arr.set(sa.subarray(0, n), at);
      }
      at += n;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize, a.normalized));
  }
  const index = new Uint32Array(skinIdx + capIdx);
  let wSkin = 0;
  let wCap = skinIdx;
  let base = 0;
  for (const s of parts) {
    const idx = s.geometry.getIndex()!.array as ArrayLike<number>;
    const total = s.geometry.getIndex()!.count;
    const skin = s.geometry.groups[0]?.count ?? total;
    for (let i = 0; i < total; i++) {
      if (i < skin) index[wSkin++] = idx[i]! + base;
      else index[wCap++] = idx[i]! + base;
    }
    base += s.geometry.getAttribute('position').count;
  }
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.addGroup(0, skinIdx, 0);
  out.addGroup(skinIdx, capIdx, 1);
  // An open cavity's BackSide lining (cutMesh's third group) is drawn over the skin's triangles: over all of them here.
  const cavity = parts.some(s => s.hasCavity === true);
  if (cavity) out.addGroup(0, skinIdx, 2);

  const pos = out.getAttribute('position').array as Float32Array;
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  for (let i = 0; i < pos.length; i += 3) {
    min.x = Math.min(min.x, pos[i]!); min.y = Math.min(min.y, pos[i + 1]!); min.z = Math.min(min.z, pos[i + 2]!);
    max.x = Math.max(max.x, pos[i]!); max.y = Math.max(max.y, pos[i + 1]!); max.z = Math.max(max.z, pos[i + 2]!);
  }
  let hullLen = 0;
  for (const s of parts) hullLen += s.hull.length;
  const hull = new Float32Array(hullLen);
  let h = 0;
  for (const s of parts) {
    const dx = s.origin.x - first.origin.x, dy = s.origin.y - first.origin.y, dz = s.origin.z - first.origin.z;
    for (let i = 0; i < s.hull.length; i += 3) {
      hull[h++] = s.hull[i]! + dx;
      hull[h++] = s.hull[i + 1]! + dy;
      hull[h++] = s.hull[i + 2]! + dz;
    }
  }
  for (const s of parts) s.geometry.dispose();
  return {
    geometry: out, origin: first.origin.clone(), capCenter: first.capCenter.clone(), capNormal: first.capNormal.clone(),
    hull, min, max, capArea: first.capArea, hasCavity: cavity,
  };
}

/**
 * The open cavity's wet BackSide lining (cutMesh's third group) over a piece's skin, when its cut left the trunk open
 * without tracing a closed outline (a real body's gear and shoulder break a diagonal's outline into scraps, and an open
 * face is then left open with no rim): the inside of the skin is drawn as the cavity's wall, not see-through, round his
 * real insides. A piece with a lining already is left as it is.
 */
export function lineCavity(side: CutSide, wall?: CavityOptions['wall']): void {
  if (side.hasCavity) return;
  const g = side.geometry;
  const skin = g.groups[0]?.count ?? g.getIndex()?.count ?? 0;
  if (skin <= 0) return;
  g.addGroup(0, skin, 2);
  side.hasCavity = true;
  // Set in by his body wall (cut.ts `liningWall`), as a traced cavity's lining is. `wall` is in the world: the piece's own
  // frame plus its origin.
  liningWall(g, skin, side.origin, side.capNormal, wall);
}

/**
 * The skin's lip along a cut turned out: every point of the piece within `reach` behind its cut face (`capCenter`,
 * `capNormal`) goes out along the skin's normal there, `lift` at the edge and less going back, the square of what is
 * left. A point is moved by where it is, so the cut face's rim, which shares the skin's edge, goes with it and nothing
 * opens between them: the rim of pale fat and meat is drawn out to the turned lip. Once a cut, never in a frame.
 */
export function flareCut(side: CutSide, reach = PeelTuning.flare.reach, lift = PeelTuning.flare.lift): number {
  const g = side.geometry;
  const posAttr = g.getAttribute('position') as THREE.BufferAttribute;
  const norAttr = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (!norAttr) return 0;
  const pos = posAttr.array as Float32Array;
  const nor = norAttr.array as ArrayLike<number>;
  const idx = g.getIndex()!.array as ArrayLike<number>;
  const skin = g.groups[0]?.count ?? 0;
  const m = side.capNormal;
  const c = side.capCenter;
  const cell = 1024;
  const keyOf = (x: number, y: number, z: number): number =>
    ((Math.floor(x * cell) + 4096) * 8192 + (Math.floor(y * cell) + 4096)) * 8192 + (Math.floor(z * cell) + 4096);
  // Each place on the skin near the edge: its summed normal and how far back it is.
  const near = new Map<number, { x: number; y: number; z: number; nx: number; ny: number; nz: number; k: number }>();
  const seen = new Uint8Array(posAttr.count);
  for (let t = 0; t < skin; t++) {
    const v = idx[t]!;
    if (seen[v]) continue;
    seen[v] = 1;
    const x = pos[v * 3]!, y = pos[v * 3 + 1]!, z = pos[v * 3 + 2]!;
    const back = -((x - c.x) * m.x + (y - c.y) * m.y + (z - c.z) * m.z);
    if (back >= reach || back < -0.004) continue;
    const key = keyOf(x, y, z);
    const k = (1 - Math.max(0, back) / reach) ** 2;
    const e = near.get(key);
    if (e) {
      e.nx += nor[v * 3]!; e.ny += nor[v * 3 + 1]!; e.nz += nor[v * 3 + 2]!;
    } else near.set(key, { x, y, z, nx: nor[v * 3]!, ny: nor[v * 3 + 1]!, nz: nor[v * 3 + 2]!, k });
  }
  if (near.size === 0) return 0;
  // Out along the skin, not along the cut: what lies across the cut face is taken out of the push.
  for (const e of near.values()) {
    const along = e.nx * m.x + e.ny * m.y + e.nz * m.z;
    e.nx -= m.x * along; e.ny -= m.y * along; e.nz -= m.z * along;
    const l = Math.hypot(e.nx, e.ny, e.nz);
    if (l < 1e-6) e.k = 0;
    else {
      e.nx /= l; e.ny /= l; e.nz /= l;
    }
  }
  let moved = 0;
  const tol = 0.0015 * 0.0015;
  for (let v = 0; v < posAttr.count; v++) {
    const x = pos[v * 3]!, y = pos[v * 3 + 1]!, z = pos[v * 3 + 2]!;
    // The cut face's rim is placed from the plane's own axes, a hair off the skin's edge: look in the cells round it.
    let found: { x: number; y: number; z: number; nx: number; ny: number; nz: number; k: number } | undefined;
    let bestD = tol;
    for (let ix = -1; ix <= 1; ix++) for (let iy = -1; iy <= 1; iy++) for (let iz = -1; iz <= 1; iz++) {
      const e = near.get(keyOf(x + ix / cell, y + iy / cell, z + iz / cell));
      if (!e) continue;
      const d = (e.x - x) ** 2 + (e.y - y) ** 2 + (e.z - z) ** 2;
      if (d <= bestD) {
        bestD = d;
        found = e;
      }
    }
    if (!found || found.k <= 0) continue;
    const s = lift * found.k;
    pos[v * 3] = x + found.nx * s;
    pos[v * 3 + 1] = y + found.ny * s;
    pos[v * 3 + 2] = z + found.nz * s;
    moved++;
  }
  posAttr.needsUpdate = true;
  return moved;
}

/**
 * Where the plane cuts his ribs, as bone discs for `cutMesh` (world): his trunk as a ring round the line from his spine
 * bone up through his neck, `side` x his chest's radius wide and `front` x it deep, a disc every `step` up it from
 * `below` under his chest bone to `above` over it, at both places the plane crosses that ring. A plane that misses the
 * ring at a height gives none there. Pushed onto `out`; returns how many.
 */
export function ribCrossings(char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3, out: BoneCrossing[]): number {
  if (char.rig.bones[HumanoidBone.spine]?.name !== 'spine') return 0;
  const r = PeelTuning.ribs;
  const scale = char.rig.height / 1.85;
  const spine = new THREE.Vector3().setFromMatrixPosition(char.bones[HumanoidBone.spine]!.matrixWorld);
  const chest = new THREE.Vector3().setFromMatrixPosition(char.bones[HumanoidBone.chest]!.matrixWorld);
  const neck = new THREE.Vector3().setFromMatrixPosition(char.bones[HumanoidBone.neck]!.matrixWorld);
  const up = neck.clone().sub(spine).normalize();
  const m = char.bones[HumanoidBone.chest]!.matrixWorld;
  // His front and his side, square to his trunk.
  const front = new THREE.Vector3().setFromMatrixColumn(m, 2);
  front.addScaledVector(up, -front.dot(up)).normalize();
  const side = new THREE.Vector3().crossVectors(up, front).normalize();
  const radius = (char.rig.bones[HumanoidBone.chest]!.hit?.radius ?? 0.16);
  const rs = radius * r.side;
  const rf = radius * r.front;
  const n = normal;
  const a = rs * side.dot(n);
  const b = rf * front.dot(n);
  const ab = Math.hypot(a, b);
  if (ab < 1e-6) return 0;
  const phi = Math.atan2(b, a);
  const from = chest.clone().sub(spine).dot(up) - r.below * scale;
  const to = chest.clone().sub(spine).dot(up) + r.above * scale;
  let count = 0;
  const o = new THREE.Vector3();
  for (let h = from; h <= to + 1e-6; h += r.step * scale) {
    o.copy(spine).addScaledVector(up, h);
    const cc = n.dot(_p.copy(o).sub(point));
    const k = -cc / ab;
    if (k <= -1 || k >= 1) continue;
    const d = Math.acos(k);
    for (const th of [phi + d, phi - d]) {
      const x = o.x + side.x * rs * Math.cos(th) + front.x * rf * Math.sin(th);
      const y = o.y + side.y * rs * Math.cos(th) + front.y * rf * Math.sin(th);
      const z = o.z + side.z * rs * Math.cos(th) + front.z * rf * Math.sin(th);
      out.push({ x, y, z, radius: r.radius * scale });
      count++;
    }
  }
  return count;
}

/** What a revealed cut hands `revealCut`: the piece low on him (the base of a peel) and the ones off it. */
export interface RevealPieces {
  /** The piece that stays low: a peel's base, else the lowest piece. Its cut face is the opened belly. */
  readonly base: { readonly mesh: THREE.Object3D; readonly side: CutSide; readonly dry: boolean };
  readonly tops: readonly { readonly mesh: THREE.Object3D; readonly side: CutSide; readonly dry: boolean }[];
  /** A point at the low end of the cut, the way out of the opening (square to the cut, level), and up along the cut. */
  readonly low: THREE.Vector3;
  readonly out: THREE.Vector3;
  readonly up: THREE.Vector3;
}

export interface RevealDeps {
  readonly ctx: Ctx;
  readonly blood: BloodField;
  readonly chunks: ChunkField;
  readonly ropes: RopeField;
  readonly spurts: SpurtField;
}

const ORGAN_SIZE: Record<OrganKind, number> = { lung: 0.15, liver: 0.14, heart: 0.09, stomach: 0.117 };
const _w = new THREE.Vector3();
const _v = new THREE.Vector3();
const _l = new THREE.Vector3();
const _rot = new THREE.Quaternion();
const _in = new THREE.Vector3();
const _sd = new THREE.Vector3();

/**
 * The cut burst open, once its pieces exist: a fountain out of the opened belly (each top bleeds from its cut
 * face as any cut piece does), two organs falling out of the opening, a loop of gut hanging out of the belly, meat and
 * blood out along the cut. `vaporize` (the energy blade): sparks along the cut, embers and a
 * flash, nothing that bleeds. A body burnt through puffs embers. A machine: sparks. Returns the blood calls made, for checks.
 */
export function revealCut(deps: RevealDeps, char: CharacterInstance, pieces: RevealPieces, damage: DamageInfo, burnt: boolean, machine: boolean): number {
  const { ctx, blood, chunks, ropes, spurts } = deps;
  const { fx } = ctx;
  const scale = char.rig.height / 1.85;
  const { low, out, up } = pieces;
  // Along the cut, from its low end up 0.5 m: where sparks, meat and drops come out.
  const along = (k: number, to: THREE.Vector3): THREE.Vector3 => to.copy(low).addScaledVector(up, k * 0.5 * scale);
  if (machine || damage.vaporize) {
    for (let i = 0; i < 5; i++) {
      along(i / 4, _w);
      fx.sparks(_w, out, 6, 0xffb060);
      fx.sparks(_w, _v.copy(out).negate(), 6, 0xffb060);
      if (!machine) fx.embers(_w, 2, 0.2);
    }
    ctx.render.lights?.flash(along(0.4, _w), 0xffa860, 4, 4, 0.3);
    return 0;
  }
  if (burnt) {
    for (let i = 0; i < 4; i++) fx.embers(along(i / 3, _w), 3, 0.25);
    return 0;
  }
  let calls = 0;
  const base = pieces.base;
  // The fountain: out of the opened belly, up.
  if (!base.dry) {
    spurts.start(base.mesh, base.side.capCenter, _l.copy(base.side.capNormal).addScaledVector(up, 1.5), base.mesh,
      PeelTuning.fountain.seconds, PeelTuning.fountain.power);
    calls++;
  }
  // The tops bleed from their cut faces as any cut piece does (`stumpSpray`): a rope on a piece turning out whips round
  // with it and read as red bars flung across the room.
  // A burst up out of the opening and along both edges as it tears.
  fx.bloodJet(low, _v.copy(up).addScaledVector(out, 0.3), 1.0);
  fx.bloodJet(along(0.6, _w), _v.copy(out), 0.7);
  fx.bloodJet(along(0.6, _w), _v.copy(out).negate(), 0.7);
  fx.bloodSpray?.(along(0.3, _w), _v.copy(up), 0.9);
  blood.spray(low, up, 14, 8, 0.55, 0.14);
  blood.splatterAround(low, out, 6, 0.9, 0.5);
  blood.splatterAround(low, _v.copy(out).negate(), 6, 0.9, 0.5);
  calls += 7;
  // Two organs fall out of the opening: the stomach and the liver out of the belly, either side.
  const organs: OrganKind[] = ['stomach', 'liver'];
  for (let i = 0; i < organs.length; i++) {
    const kind = organs[i]!;
    const sign = i === 0 ? 1 : -1;
    _w.copy(low).addScaledVector(up, 0.06 * scale).addScaledVector(out, sign * 0.05 * scale);
    _v.copy(out).multiplyScalar(sign * rand(0.6, 1.2)).addScaledVector(up, rand(0.6, 1.2));
    _rot.setFromAxisAngle(_l.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(), Math.random() * 6.28);
    chunks.spawn(kind, _w.x, _w.y, _w.z, _v.x, _v.y, _v.z, ORGAN_SIZE[kind] * scale * rand(0.7, 0.85), _rot, 6);
  }
  // And a lung out of the opened chest, between the two tops.
  along(0.75, _w);
  _v.copy(out).multiplyScalar(rand(-0.4, 0.4)).addScaledVector(up, rand(0.3, 0.8));
  _v.addScaledVector(damage.dir, 0.6);
  chunks.spawn('lung', _w.x, _w.y, _w.z, _v.x, _v.y, _v.z, ORGAN_SIZE.lung * scale * 0.7, undefined, 5);
  // Meat torn out along the edges.
  for (let i = 0; i < 5; i++) {
    along(0.15 + i * 0.18, _w);
    _v.copy(out).multiplyScalar((i & 1 ? 1 : -1) * rand(0.8, 1.8)).addScaledVector(up, rand(0.5, 1.5)).addScaledVector(damage.dir, 0.5);
    chunks.spawn(i === 2 ? 'viscera' : 'meat', _w.x, _w.y, _w.z, _v.x, _v.y, _v.z, rand(0.025, 0.045) * scale);
  }
  // A heavy loop of gut out of the belly, its ends across the opening. (A strand from the top that keeps his head hung
  // straight to the floor as a pale pole in front of him: none.)
  if (!base.dry) {
    // Its ends wide across the opening and a little in front, short enough to sag over his thighs, not hang to the
    // floor as one straight pole.
    const c = base.side.capCenter;
    _l.crossVectors(up, out).normalize();
    const front = _l.dot(_w.setFromMatrixColumn(char.root.matrixWorld, 2)) < 0 ? -1 : 1;
    _w.copy(c).addScaledVector(out, 0.12 * scale).addScaledVector(_l, front * 0.04 * scale);
    _v.copy(c).addScaledVector(out, -0.1 * scale).addScaledVector(_l, front * 0.05 * scale);
    // Coiled inside the opened belly and paid out over 0.26 s (the slice's own gut, `HangOptions`): it unspools out of
    // the belly forwards and down over his thighs, not drawn there whole. The base is still unturned: its frame is the
    // world's, so its cut face's normal is the way into it.
    _in.copy(base.side.capNormal).negate().normalize();
    _sd.copy(_l).multiplyScalar(front).addScaledVector(base.side.capNormal, 0.45).addScaledVector(up, -0.2).normalize();
    ropes.hang(base.mesh, _w, base.mesh, scale * 0.7, _v, {
      coiled: true, payOut: 0.26, spillDir: _sd, spillSpeed: PeelTuning.gutSpill, inwardDir: _in,
    });
  }
  return calls;
}
