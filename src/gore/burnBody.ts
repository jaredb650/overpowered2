/**
 * Burnt away (gore overhaul 2, stage 3a; `DevFlags.burnAway`, `?burnaway=0` for the burn of stage 3b): what fire does to
 * a body's skin over the time it burns, from facts every screen already has (how long it has burnt, how cooked it was when
 * it died, its corpse's burning). Gore's fire (fire.ts) keeps one `BurnAway` state on each entry and calls in here; the
 * skin does the drawing (`Character.setBurnOpen`, its burn points, `meltHeadgear`, `shedHeadgear`;
 * docs/notes/characters.md "The layer under the skin").
 *
 * - **Burn-open.** Alive, the skin opens in holes where the fire caught, up to `aliveMost` as he cooks through; a corpse
 *   goes on from there to `corpseLeast..corpseMost` by how cooked it died (a man burnt through by napalm or the
 *   flamethrower ends at the skinny charred body), most of the way by the time its flames die down. Never back.
 * - **Burn points.** While flames are on it the fire catches in new places, every `pointEvery` seconds, up to
 *   `BURN_PLAIN` more than where it first caught: holes eat in from several places at once (fire.ts picks the point).
 * - **The face.** As fire opens the head the headgear (any prop on the head bone) blackens, blisters, sags and runs in
 *   drips (headgearMelt.ts), and by the time the face has burnt through it sloughs off, alive or dead, and drops as a
 *   charred, misshapen piece that slumps where it lands. The face under it is the one `burntFaceFor(uid)` chose
 *   (EnemyManager.burnLook).
 * - **Specks.** White phosphorus (stage 3c) hands in its specks (`FireField.specks`): the biggest `BURN_SPECKS` of them
 *   each eat a hole round themselves, growing from `speckHole[0]` to `speckHole[1]` times the speck's size over
 *   `speckEat` seconds once the speck has caught.
 *
 * Pure numbers and a little motion; nothing here hurts anything or goes on the wire.
 */
import * as THREE from 'three';
import { CG, type Ctx, type RayHit } from '../core/contracts';
import { clamp, rand } from '../core/math';
import { BURN_PLAIN, BURN_SPECKS } from '../characters/anatomy/glsl';
import { HumanoidBone } from '../characters/rig';
import { advanceMelt, deformHeadgear, dripsFor, HeadgearTuning, meltBoxOf, meltTarget, normalsOf, type MeltBox } from './headgearMelt';

export const BurnAwayTuning = {
  /** Burn-open a living man reaches as he cooks through (dose 1), and how much more each second he burns on after. */
  aliveMost: 0.4,
  aliveAfter: 0.05,
  aliveCap: 0.5,
  /** Where a corpse ends, by how cooked it died: 0 the least, 1 (burnt through) the most. */
  corpseLeast: 0.55,
  corpseMost: 0.94,
  /** Share of the corpse's burning by which it has got there. */
  corpseBy: 0.8,
  /** Seconds between new places the fire catches while flames are on the body, and tries at most. */
  pointEvery: [0.3, 0.65] as readonly [number, number],
  pointTries: 10,
  /** The headgear's prop sinks and tilts (as well as its shape melting) from this much burn-open at the brow to `meltFull`. */
  meltFrom: 0.04,
  meltFull: 0.32,
  /** Metres above the head bone that the head's burn-open is read at: about the brow. */
  headUp: 0.1,
  /** A corpse this far through its burning lets go of headgear gone at least `corpseLets` soft, whatever its brow says. */
  corpseShed: 0.85,
  corpseLets: 0.5,
  /** A speck's hole: its size times the first at once, times the second after `speckEat` seconds; at most `speckMost` m. */
  speckHole: [1.6, 5.5] as readonly [number, number],
  speckEat: 2.6,
  speckMost: 0.14,
};

/** The burn-open a living body has reached at `dose` (0..1, the fire rules' share cooked) after `over` seconds past it. */
export function aliveOpen(dose: number, over = 0): number {
  const t = BurnAwayTuning;
  const d = clamp((dose - 0.12) / 0.88);
  return Math.min(t.aliveCap, t.aliveMost * d * d * (3 - 2 * d) + t.aliveAfter * Math.max(0, over));
}

/** Where a corpse's burn-open ends, by how cooked it died. */
export function corpseOpenTarget(dose: number): number {
  const t = BurnAwayTuning;
  return t.corpseLeast + (t.corpseMost - t.corpseLeast) * clamp(dose);
}

/** A corpse's burn-open at `k` (0..1) of its burning, from `from` to `to`. */
export function corpseOpen(from: number, to: number, k: number): number {
  const e = clamp(k / BurnAwayTuning.corpseBy);
  return Math.max(from, from + (to - from) * e * e * (3 - 2 * e));
}

/** How far the headgear has melted (0..1) at this burn-open at the top of the head. */
export function meltOf(headOpen: number): number {
  const t = BurnAwayTuning;
  const u = clamp((headOpen - t.meltFrom) / (t.meltFull - t.meltFrom));
  return u * u * (3 - 2 * u);
}

/** The radius of a speck's hole, metres, `since` seconds after the speck caught (negative: not yet). */
export function speckHole(size: number, since: number): number {
  if (since < 0 || size <= 0) return 0;
  const t = BurnAwayTuning;
  const u = clamp(since / t.speckEat);
  return Math.min(t.speckMost, size * (t.speckHole[0] + (t.speckHole[1] - t.speckHole[0]) * Math.sqrt(u)));
}

/** What a skinned body offers this (characters/Character.ts); anything else (a machine, a limb, a stand-in) lacks some. */
interface BurnSkin {
  readonly burnOpen?: number;
  setBurnOpen?(amount: number): void;
  readonly burnPoints?: number;
  fireOpenOver?(bone: number, up?: number): number;
  meltHeadgear?(k: number): void;
  headgearOn?(out: THREE.Object3D[]): number;
  shedHeadgear?(out: THREE.Object3D[]): number;
  setBurnSpeck?(slot: number, bone: number, local: THREE.Vector3, radius: number): void;
}

/** One fire entry's part of it. */
export class BurnAway {
  /** Burn-open now, and where the corpse's started and ends. */
  open = 0;
  from = 0;
  to = 0;
  corpse = false;
  /** World seconds the next new burn point is due, and tries left. */
  nextPoint = 0;
  tries = 0;
  /** The headgear's melt (headgearMelt.ts: 0..1, off at 1), and whether it has dropped. */
  melt = 0;
  shed = false;

  reset(now: number, startOpen: number): void {
    this.open = this.from = startOpen;
    this.to = startOpen;
    this.corpse = false;
    this.nextPoint = now + rand(0.25, 0.5);
    this.tries = BurnAwayTuning.pointTries;
    this.melt = 0;
    this.shed = false;
  }

  /** Its body has died, this cooked (0..1): the corpse's burn-open goes on from where it is to its end. */
  toCorpse(dose: number): void {
    this.corpse = true;
    this.from = this.open;
    this.to = Math.max(this.open, corpseOpenTarget(dose));
  }

  /** A new burn point is due now: the caller puts one on the body (`setBurnOrigin` with a point on its skin). */
  wantsPoint(now: number, skin: unknown): boolean {
    const s = skin as BurnSkin | null;
    if (this.tries <= 0 || now < this.nextPoint || !s || s.burnPoints === undefined || s.burnPoints >= BURN_PLAIN) return false;
    this.nextPoint = now + rand(BurnAwayTuning.pointEvery[0], BurnAwayTuning.pointEvery[1]);
    this.tries--;
    return true;
  }
}

const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _o = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
const _box = new THREE.Box3();
const _q = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const _gear: THREE.Object3D[] = [];

/** What a piece of headgear was before it melted: its shape, its box, where its vertices weld (for smooth normals). */
interface MeltSource { geometry: THREE.BufferGeometry; count: number; box: MeltBox; weld: Int32Array }
const sources = new WeakMap<THREE.BufferGeometry, MeltSource>();

function sourceOf(geometry: THREE.BufferGeometry): MeltSource | null {
  let s = sources.get(geometry);
  if (s) return s;
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!pos || pos.itemSize !== 3 || (pos as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute) return null;
  const count = pos.count;
  // Vertices at one place (a seam split for its UVs or a hard edge) share a normal: molten, it has no edges left.
  const weld = new Int32Array(count);
  const at = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    const first = at.get(key);
    if (first === undefined) { at.set(key, i); weld[i] = i; } else weld[i] = first;
  }
  s = { geometry, count, box: meltBoxOf(pos.array, count, { y0: 0, h: 1, cx: 0, cz: 0, size: 1 }), weld };
  sources.set(geometry, s);
  return s;
}

/**
 * One piece of headgear melting: a pooled copy of its shape that the helmet on his head wears while it melts (`head`),
 * and its own mesh once it has sloughed off and falls (`falling`) or lies where it fell (`lying`).
 */
class MeltPiece {
  state: 'free' | 'head' | 'falling' | 'lying' = 'free';
  /** Whose fire drives it, and the prop on his head wearing its shape. */
  owner: BurnAway | null = null;
  prop: THREE.Mesh | null = null;
  bone: THREE.Object3D | null = null;
  source: MeltSource | null = null;
  readonly geometry = new THREE.BufferGeometry();
  pos = new Float32Array(0);
  nor = new Float32Array(0);
  normalSum = new Float32Array(0);
  posAttr: THREE.BufferAttribute | null = null;
  norAttr: THREE.BufferAttribute | null = null;
  /** Its melt now and as last drawn. */
  m = 0;
  drawn = -1;
  seed = 0;
  readonly dripAngles = new Float32Array(HeadgearTuning.drips);
  readonly dripLengths = new Float32Array(HeadgearTuning.drips);
  /** Loose: its own mesh, how it moves, the floor under it, when it came off and when it landed. */
  readonly loose: THREE.Mesh;
  readonly vel = new THREE.Vector3();
  readonly spin = new THREE.Vector3();
  floor = -Infinity;
  born = 0;
  landed = 0;

  constructor() {
    this.geometry.userData.meltPiece = true;
    this.loose = new THREE.Mesh(this.geometry);
    this.loose.name = 'melted-headgear';
    this.loose.castShadow = true;
    this.loose.receiveShadow = true;
  }

  /** Takes the shape of `source` (its own arrays, grown only for a bigger one) with every other attribute shared. */
  fit(source: MeltSource, seed: number): void {
    const g = this.geometry;
    const from = source.geometry;
    if (this.source?.geometry !== from) {
      const n = source.count * 3;
      if (this.pos.length < n) {
        this.pos = new Float32Array(n);
        this.nor = new Float32Array(n);
        this.normalSum = new Float32Array(n);
      }
      for (const name of Object.keys(g.attributes)) g.deleteAttribute(name);
      for (const name of Object.keys(from.attributes)) if (name !== 'position' && name !== 'normal') g.setAttribute(name, from.getAttribute(name));
      this.posAttr = new THREE.BufferAttribute(this.pos.subarray(0, n), 3);
      this.norAttr = new THREE.BufferAttribute(this.nor.subarray(0, n), 3);
      this.posAttr.setUsage(THREE.DynamicDrawUsage);
      this.norAttr.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', this.posAttr);
      g.setAttribute('normal', this.norAttr);
      g.setIndex(from.index);
      g.clearGroups();
      for (const gr of from.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
      g.setDrawRange(from.drawRange.start, from.drawRange.count);
      if (!from.boundingSphere) from.computeBoundingSphere();
      // Its drips hang below it and the heap spreads: room for both, so it is never culled while on screen.
      g.boundingSphere = from.boundingSphere!.clone();
      g.boundingSphere.radius *= 1.6;
      g.boundingBox = null;
    }
    this.source = source;
    this.seed = seed;
    dripsFor(seed, this.dripAngles, this.dripLengths);
    this.m = 0;
    this.drawn = -1;
    this.draw();
  }

  /** Its shape at its melt now. */
  draw(): void {
    const s = this.source;
    if (!s || !this.posAttr || !this.norAttr) return;
    const src = s.geometry.getAttribute('position').array as ArrayLike<number>;
    const out = this.posAttr.array as Float32Array;
    deformHeadgear(src, s.count, s.box, this.m, this.seed, this.dripAngles, this.dripLengths, out);
    const sum = this.normalSum;
    normalsOf(out, s.geometry.index?.array ?? null, s.count, sum);
    // Welded: each vertex takes the normal of the first at its place, summed over all of them.
    const nor = this.norAttr.array as Float32Array;
    nor.fill(0);
    for (let i = 0; i < s.count; i++) {
      const w = s.weld[i]! * 3;
      nor[w] = nor[w]! + sum[i * 3]!; nor[w + 1] = nor[w + 1]! + sum[i * 3 + 1]!; nor[w + 2] = nor[w + 2]! + sum[i * 3 + 2]!;
    }
    for (let i = 0; i < s.count; i++) {
      const w = s.weld[i]! * 3;
      const x = nor[w]!, y = nor[w + 1]!, z = nor[w + 2]!;
      const l = Math.hypot(x, y, z) || 1;
      nor[i * 3] = x / l; nor[i * 3 + 1] = y / l; nor[i * 3 + 2] = z / l;
    }
    this.posAttr.needsUpdate = true;
    this.norAttr.needsUpdate = true;
    this.drawn = this.m;
  }

  /** Back to the pool; the prop that wore its shape wears its own again. */
  free(): void {
    if (this.prop && this.prop.geometry === this.geometry && this.source) this.prop.geometry = this.source.geometry;
    this.loose.removeFromParent();
    this.state = 'free';
    this.owner = null;
    this.prop = null;
    this.bone = null;
  }
}

/**
 * Burn-open, burn points and the melting headgear for every burning body, and the headgear that has sloughed off as it
 * falls and lies. One per gore; fire.ts calls it.
 */
export class BurnAwayField {
  private readonly pieces: MeltPiece[] = Array.from({ length: HeadgearTuning.pieces }, () => new MeltPiece());
  /** Which piece a helmet is wearing, so a body lit again carries on from how melted its helmet already is. */
  private readonly wearing = new WeakMap<THREE.Object3D, MeltPiece>();

  constructor(private readonly ctx: Ctx) {}

  /**
   * One frame of a body's burn (not a limb's or a piece's): `alive` and its `dose` (the fire rules' share cooked, or the
   * rules' time against its own seconds alight) and seconds past cooked through (`over`); dead, `k` (0..1) of its
   * corpse's burning, 1 once it smoulders. `dead` is kept for the callers' sake; headgear sloughs off alive or dead.
   * `dt` world seconds, `rate` its fire's rate (thermite's), `seed` its uid (where its drips hang, on every screen alike).
   */
  step(a: BurnAway, skin: unknown, alive: boolean, dose: number, over: number, k: number, _dead: boolean, dt = 0, rate = 1, seed = 0): void {
    const s = skin as BurnSkin | null;
    if (!s?.setBurnOpen) return;
    const next = alive && !a.corpse ? Math.max(a.open, aliveOpen(dose, over)) : a.corpse ? corpseOpen(a.from, a.to, k) : a.open;
    if (next > a.open + 1e-3) {
      a.open = next;
      if (next > (s.burnOpen ?? 0)) s.setBurnOpen(next);
    }
    if (!s.fireOpenOver || !s.meltHeadgear || a.shed) return;
    let target = meltTarget(s.fireOpenOver(HumanoidBone.head, BurnAwayTuning.headUp));
    // A corpse burnt out lets go of what has gone soft, whatever is left at its brow.
    if (a.corpse && k >= BurnAwayTuning.corpseShed && a.melt >= BurnAwayTuning.corpseLets) target = 1;
    if (a.melt === 0 && target > 0) this.begin(a, s, seed);
    const m = advanceMelt(a.melt, target, dt, rate);
    if (m > a.melt) {
      a.melt = m;
      s.meltHeadgear(m);
      for (const p of this.pieces) if (p.owner === a && p.state === 'head') p.m = m;
    }
    if (a.melt >= 1) this.shed(a, s, seed);
  }

  /**
   * White phosphorus's specks on a body (stage 3c's `Specks`, biggest first; `since` seconds since the body caught):
   * the biggest `BURN_SPECKS` eat holes round themselves (`speckHole`).
   */
  specks(skin: unknown, specks: SpeckList | null, since: number): void {
    const s = skin as BurnSkin | null;
    if (!s?.setBurnSpeck || !specks) return;
    const n = Math.min(specks.count, BURN_SPECKS);
    for (let i = 0; i < n; i++) {
      _o.set(specks.at[i * 3]!, specks.at[i * 3 + 1]!, specks.at[i * 3 + 2]!);
      s.setBurnSpeck(i, specks.bone[i]!, _o, speckHole(specks.size[i]!, since - specks.delay[i]!));
    }
  }

  /** The fire has reached his head: each helmet on it starts melting on a pooled copy of its shape. */
  private begin(a: BurnAway, s: BurnSkin, seed: number): void {
    if (!s.headgearOn || s.headgearOn(_gear) === 0) return;
    for (const o of _gear) {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) continue;
      // Lit again: it carries on from where it got to.
      const had = this.wearing.get(mesh);
      if (had && had.prop === mesh && had.state === 'head' && mesh.geometry === had.geometry) {
        had.owner = a;
        a.melt = Math.max(a.melt, had.m);
        continue;
      }
      const source = sourceOf(mesh.geometry);
      const piece = source ? this.take() : null;
      if (!piece || !source) continue;
      piece.fit(source, seed);
      piece.state = 'head';
      piece.owner = a;
      piece.prop = mesh;
      piece.bone = mesh.parent;
      mesh.geometry = piece.geometry;
      this.wearing.set(mesh, piece);
    }
    _gear.length = 0;
  }

  /** A free piece, or the one that has lain longest. Null while every one is still on a head or falling. */
  private take(): MeltPiece | null {
    let oldest: MeltPiece | null = null;
    for (const p of this.pieces) {
      if (p.state === 'free') return p;
      if (p.state === 'lying' && (!oldest || p.born < oldest.born)) oldest = p;
    }
    oldest?.free();
    return oldest;
  }

  /** It has melted through: each helmet sloughs off his head and drops, a charred heap of what it was. */
  private shed(a: BurnAway, s: BurnSkin, seed: number): void {
    a.shed = true;
    if (!s.shedHeadgear || s.shedHeadgear(_gear) === 0) return;
    for (const o of _gear) {
      const mesh = o as THREE.Mesh;
      let piece = this.wearing.get(mesh) ?? null;
      if (piece && (piece.prop !== mesh || piece.state !== 'head')) piece = null;
      if (!piece && mesh.isMesh) {
        // Never had a copy of its own (the pool was full): it gets one now, as melted as it is.
        const source = sourceOf(mesh.geometry);
        piece = source ? this.take() : null;
        if (piece && source) piece.fit(source, seed);
      }
      if (!piece) continue;
      piece.m = 1;
      piece.draw();
      this.drop(piece, mesh, seed);
    }
    _gear.length = 0;
  }

  /** The piece leaves the head where the helmet hung, in the helmet's charred material, and falls off forward or aside. */
  private drop(piece: MeltPiece, prop: THREE.Mesh, seed: number): void {
    const world = (prop.parent ? findScene(prop) : null);
    piece.prop = prop;
    piece.free();
    if (!world) return;
    prop.updateWorldMatrix(true, false);
    const l = piece.loose;
    prop.matrixWorld.decompose(l.position, l.quaternion, l.scale);
    l.material = prop.material;
    world.add(l);
    piece.state = 'falling';
    piece.born = this.ctx.time.elapsed;
    piece.landed = 0;
    piece.m = 1;
    l.getWorldPosition(_o);
    piece.floor = this.ctx.physics.raycastInto(_o.set(_o.x, _o.y + 0.2, _o.z), _down, 4, CG.World, _hit) ? _hit.point.y : _o.y - 2;
    // Its fall from its uid, as its drips: every screen drops it the same way.
    const r = (i: number) => ((Math.imul(seed + i * 0x9e3779b1, 0x85ebca6b) >>> 0) % 10000) / 10000;
    const ang = r(1) * Math.PI * 2;
    const out = 0.25 + r(2) * 0.45;
    piece.vel.set(Math.cos(ang) * out, 0.15 + r(3) * 0.35, Math.sin(ang) * out);
    piece.spin.set((r(4) - 0.5) * 4, (r(5) - 0.5) * 1.5, (r(6) - 0.5) * 4);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    let redraws = 0;
    for (const p of this.pieces) {
      if (p.state === 'free') continue;
      if (p.state === 'head') {
        // Given back (reset put its own shape back), shot off, or gone from his head some other way: done with it.
        const prop = p.prop;
        if (!prop || prop.geometry !== p.geometry || prop.parent !== p.bone || !prop.visible) {
          p.free();
          continue;
        }
      } else {
        const o = p.loose;
        if (!o.parent) { p.free(); continue; }
        if (p.state === 'falling') {
          p.vel.y -= 9.8 * dt;
          o.position.addScaledVector(p.vel, dt);
          const w = p.spin.length();
          if (w > 1e-3) {
            _q.setFromAxisAngle(_axis.copy(p.spin).multiplyScalar(1 / w), w * dt);
            o.quaternion.premultiply(_q);
          }
          o.updateMatrixWorld(true);
          _box.setFromObject(o);
          if (_box.min.y <= p.floor) {
            // Soft: it does not bounce, it slumps where it lands.
            o.position.y += p.floor - _box.min.y;
            p.state = 'lying';
            p.landed = this.ctx.time.elapsed;
          }
        } else if (p.m < HeadgearTuning.heap) {
          // Where it lies it goes on running flatter for a moment, sunk into the floor as it spreads.
          const k = clamp((this.ctx.time.elapsed - p.landed) / HeadgearTuning.slump);
          const want = 1 + (HeadgearTuning.heap - 1) * k;
          if (want > p.m + HeadgearTuning.step || k >= 1) {
            p.m = want;
            if (redraws < HeadgearTuning.perFrame) { redraws++; p.draw(); }
          }
        }
        continue;
      }
      if (Math.abs(p.m - p.drawn) >= HeadgearTuning.step && redraws < HeadgearTuning.perFrame) {
        redraws++;
        p.draw();
      }
    }
  }

  /** Pieces in use: on heads, falling and lying (for the checks). */
  stats(): { head: number; falling: number; lying: number } {
    const out = { head: 0, falling: 0, lying: 0 };
    for (const p of this.pieces) if (p.state !== 'free') out[p.state]++;
    return out;
  }

  clear(): void {
    for (const p of this.pieces) if (p.state !== 'free') p.free();
  }
}

/** The scene an object is in (its topmost parent), or null. */
function findScene(o: THREE.Object3D): THREE.Object3D | null {
  let cur: THREE.Object3D | null = o;
  while (cur.parent) cur = cur.parent;
  return cur === o ? null : cur;
}

/** The part of stage 3c's `Specks` (gore/phosphorus.ts) read here. */
export interface SpeckList {
  count: number;
  readonly bone: ArrayLike<number>;
  readonly at: ArrayLike<number>;
  readonly size: ArrayLike<number>;
  readonly delay: ArrayLike<number>;
}
