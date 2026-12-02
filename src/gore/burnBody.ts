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
 * - **The face.** As fire opens the head the headgear (helmet, goggles, respirator: one prop) softens and sags over the
 *   face, and once the body is dead and it has gone soft it drops off and falls to the floor, where it lies, charred,
 *   until the body is given back. The face under it is the one `burntFaceFor(uid)` chose (EnemyManager.burnLook).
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
  /** The headgear sags from this much burn-open at the top of the head to all of it at `meltFull`, and drops off at 1. */
  meltFrom: 0.04,
  meltFull: 0.32,
  /** Metres above the head bone that the head's burn-open is read at: about the brow. */
  headUp: 0.1,
  /** Headgear falling or lying where it fell, at most; past it the oldest stops being moved. */
  helmets: 16,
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
  /** The headgear's melt as last given, and whether it has dropped. */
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
const _shed: THREE.Object3D[] = [];

class Falling {
  object: THREE.Object3D | null = null;
  readonly vel = new THREE.Vector3();
  readonly spin = new THREE.Vector3();
  floor = -Infinity;
  /** What it was dropped into (the scene): once it is anywhere else its body has had it back. */
  world: THREE.Object3D | null = null;
  resting = false;
  born = 0;
}

/**
 * Burn-open, burn points and the melting headgear for every burning body, and the headgear that has dropped off as it
 * falls. One per gore; fire.ts calls it.
 */
export class BurnAwayField {
  private readonly falling: Falling[] = Array.from({ length: BurnAwayTuning.helmets }, () => new Falling());

  constructor(private readonly ctx: Ctx) {}

  /**
   * One frame of a body's burn (not a limb's or a piece's): `alive` and its `dose` (the fire rules' share cooked, or the
   * rules' time against its own seconds alight) and seconds past cooked through (`over`); dead, `k` (0..1) of its
   * corpse's burning, 1 once it smoulders. `dead` lets the melted headgear drop.
   */
  step(a: BurnAway, skin: unknown, alive: boolean, dose: number, over: number, k: number, dead: boolean): void {
    const s = skin as BurnSkin | null;
    if (!s?.setBurnOpen) return;
    const next = alive && !a.corpse ? Math.max(a.open, aliveOpen(dose, over)) : a.corpse ? corpseOpen(a.from, a.to, k) : a.open;
    if (next > a.open + 1e-3) {
      a.open = next;
      if (next > (s.burnOpen ?? 0)) s.setBurnOpen(next);
    }
    if (!s.fireOpenOver || !s.meltHeadgear || a.shed) return;
    const melt = meltOf(s.fireOpenOver(HumanoidBone.head, BurnAwayTuning.headUp));
    if (melt > a.melt + 0.01 || (melt >= 1 && a.melt < 1)) {
      a.melt = melt;
      s.meltHeadgear(melt);
    }
    if (a.melt >= 1 && dead && s.shedHeadgear) {
      a.shed = true;
      if (s.shedHeadgear(_shed) > 0) for (const o of _shed) this.drop(o);
      _shed.length = 0;
    }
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

  /** Headgear that has just come off a head: it slides off and falls to the floor under it. */
  private drop(object: THREE.Object3D): void {
    let f: Falling | null = null;
    for (const c of this.falling) {
      if (!c.object) { f = c; break; }
      if (!f || c.born < f.born) f = c;
    }
    f = f!;
    f.object = object;
    f.world = object.parent;
    f.resting = false;
    f.born = this.ctx.time.elapsed;
    object.getWorldPosition(_o);
    f.floor = this.ctx.physics.raycastInto(_o.set(_o.x, _o.y + 0.2, _o.z), _down, 4, CG.World, _hit) ? _hit.point.y : _o.y - 2;
    const a = rand(0, Math.PI * 2);
    f.vel.set(Math.cos(a) * rand(0.3, 0.8), rand(0.2, 0.7), Math.sin(a) * rand(0.3, 0.8));
    f.spin.set(rand(-2.5, 2.5), rand(-1, 1), rand(-2.5, 2.5));
  }

  update(dt: number): void {
    if (dt <= 0) return;
    for (const f of this.falling) {
      const o = f.object;
      if (!o || f.resting) continue;
      // Given back with its body (reset puts it on the head again): no longer ours.
      if (o.parent !== f.world) { f.object = null; continue; }
      f.vel.y -= 9.8 * dt;
      o.position.addScaledVector(f.vel, dt);
      const w = f.spin.length();
      if (w > 1e-3) {
        _q.setFromAxisAngle(_axis.copy(f.spin).multiplyScalar(1 / w), w * dt);
        o.quaternion.premultiply(_q);
      }
      _box.setFromObject(o);
      if (_box.min.y <= f.floor) {
        // Melted soft: it does not bounce, it slumps where it lands.
        o.position.y += f.floor - _box.min.y;
        f.resting = true;
      }
    }
  }

  clear(): void {
    for (const f of this.falling) f.object = f.world = null;
  }
}

/** The part of stage 3c's `Specks` (gore/phosphorus.ts) read here. */
export interface SpeckList {
  count: number;
  readonly bone: ArrayLike<number>;
  readonly at: ArrayLike<number>;
  readonly size: ArrayLike<number>;
  readonly delay: ArrayLike<number>;
}
