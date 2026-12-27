/**
 * Always on its muscles, the nearest few (gore overhaul 2, stage 4b; docs/notes/gore.md, "Always on its muscles").
 *
 * The nearest enemies in view within `AlwaysOnTuning.range` are always on their physical body, led by their AI exactly as a
 * body on its muscles after a hard stagger is (stage 4a, `Enemy.physical`): the animation runs under it as its target, and
 * the body follows it at a strength, 0..1, that hits, wounds, fire, blasts and a daze lower and time raises. At full
 * strength the body looks as its animation does, so it is taken and given back only there, and the change cannot be seen.
 * Everything further, or out of view, is animation as before. The count is the player's ("Physical bodies" in the settings,
 * `PHYSICAL_BODY_COUNTS`), cut by the automatic step-down (`AlwaysOnTuning.ease`).
 *
 * Each screen picks its own from its own view: a co-op guest's copies are its own cosmetic bodies, taken as `told` ones,
 * which fall on the host's word alone (`StandTuning.toldFloor`). Nothing new crosses the wire.
 */
import * as THREE from 'three';
import { DevFlags } from '../core/devflags';
import { GoreLoad } from '../gore/load';
import type { Ctx } from '../core/contracts';
import type { KnockdownOptions } from '../gore/muscles';
import type { Enemy } from './Enemy';
import { conditionOf, onLegs } from './reactions';

/** The "Physical bodies" setting: how many of the nearest enemies are always on their body. */
export const PHYSICAL_BODY_COUNTS = [0, 4, 6, 8, 12, 16] as const;
export const PHYSICAL_BODY_LABELS = ['Off', '4', '6', '8', '12', '16'] as const;
/**
 * 8: about +1.4 ms of a Crucible fight's frame at Chrome's 2x CPU throttle (about the M1 laptop), +0.6 ms here; the
 * automatic step-down cuts it to 6 and then 4 on a machine that misses 60 (docs/notes/gore.md, "Always on its muscles").
 */
export const PHYSICAL_BODY_DEFAULT = PHYSICAL_BODY_COUNTS.indexOf(8);

export const AlwaysOnTuning = {
  /** How many, from the setting. */
  count: 8 as number,
  /** Taken: in view and within this many metres. */
  range: 15,
  /** Kept: within this many metres, and out of view for no longer than `outOfView` seconds. */
  keepRange: 18,
  outOfView: 1,
  /** A body already kept keeps its place against a newcomer unless the newcomer is this many metres nearer. */
  margin: 1.5,
  /** Given back now when it leaves the few at this strength or over, where it looks as its animation does. */
  handBack: 0.97,
  /** The share of `count` each step of the automatic step-down leaves (`GoreLoad.ease`). */
  ease: [1, 0.75, 0.5] as readonly number[],
  /** On fire: the strength it rests at and how much it shakes. White phosphorus shakes it harder. */
  burnRest: 0.62,
  burnShake: 0.7,
  wpShake: 1,
  /** Dazed (after getting up): the strength it rests at, at a full daze. */
  dazeRest: 0.5,
};

/** How many may be on their body now: the setting, cut by the step-down, none with `?alwayson=0`. */
export function physicalCount(): number {
  if (!DevFlags.alwaysOn || !DevFlags.physAi || DevFlags.balancer) return 0;
  const share = AlwaysOnTuning.ease[Math.min(GoreLoad.ease, AlwaysOnTuning.ease.length - 1)] ?? 1;
  return Math.max(0, Math.round(AlwaysOnTuning.count * share));
}

/** One enemy that could be on its body this frame. */
export interface Candidate {
  /** Metres from the player. */
  dist: number;
  /** Already kept on its body. */
  held: boolean;
}

/**
 * Which `count` of `cands` are on their body: the nearest, with one already held counted `margin` metres nearer than it is,
 * so two at about the same distance do not swap back and forth. Writes their indices into `out` (nearest first) and
 * returns how many. Pure, and allocates nothing but `out`'s growth.
 */
export function pickNearest(cands: readonly Candidate[], count: number, margin: number, out: number[]): number {
  out.length = 0;
  if (count <= 0) return 0;
  for (let i = 0; i < cands.length; i++) {
    const score = cands[i]!.dist - (cands[i]!.held ? margin : 0);
    // Insertion into the short list kept sorted by score: `count` is at most 16.
    let at = out.length;
    while (at > 0) {
      const o = cands[out[at - 1]!]!;
      if (o.dist - (o.held ? margin : 0) <= score) break;
      at--;
    }
    if (at >= count) continue;
    out.splice(at, 0, i);
    if (out.length > count) out.length = count;
  }
  return out.length;
}

/** What the picker needs from the enemy manager. */
export interface AlwaysOnHost {
  /** How this screen's own player sees `e` (`EnemyManager.localView`). */
  view(e: Enemy): { readonly dist: number; readonly inView: boolean; readonly lod: number };
}

const _v = new THREE.Vector3();
const _stumble: NonNullable<KnockdownOptions['stumble']> = { seconds: 1, budget: 1, led: true, told: false, keep: true };
const _take: KnockdownOptions = { velocity: _v, stumble: _stumble, hurt: 0, lie: 0.15, rise: 0.7 };

interface Slot extends Candidate {
  e: Enemy | null;
}

/** Keeps the nearest few on their bodies. One per enemy manager. */
export class AlwaysOn {
  /** The enemies this has on their body now. */
  readonly held = new Set<Enemy>();
  /** When each held one was last in view, in seconds of `ctx.time.elapsed`. */
  private readonly seenAt = new Map<Enemy, number>();
  private readonly slots: Slot[] = [];
  private readonly cands: Slot[] = [];
  private readonly chosen: number[] = [];
  private readonly picked = new Set<Enemy>();
  /** Taken and let go since the last `reset`, for proofs. */
  taken = 0;
  released = 0;

  constructor(private readonly ctx: Ctx) {}

  reset(): void {
    this.held.clear();
    this.seenAt.clear();
    this.picked.clear();
    this.taken = this.released = 0;
  }

  /**
   * Once a frame, before the enemies are run: lets go of those that left the few, and takes those that joined it, so the
   * frame's own update already treats them as on their body (`EnemyManager.place` steers, gore runs the animator). `guest`:
   * this screen's copies are a co-op guest's.
   */
  update(alive: readonly Enemy[], host: AlwaysOnHost, guest: boolean): void {
    const gore = this.ctx.gore;
    const now = this.ctx.time.elapsed;
    const t = AlwaysOnTuning;
    const count = physicalCount();
    // Those gore no longer has on their feet and led (fallen, dead, handed back) are no longer this one's to keep.
    for (const e of this.held) {
      if (!e.alive || !gore.downed(e.char)?.led) this.forget(e);
    }
    const cands = this.cands;
    cands.length = 0;
    for (let i = 0; i < alive.length; i++) {
      const e = alive[i]!;
      const held = this.held.has(e);
      if (!this.fit(e, held)) continue;
      const view = host.view(e);
      if (held && view.inView) this.seenAt.set(e, now);
      const ok = held
        ? view.dist <= t.keepRange && view.lod < 2 && (view.inView || now - (this.seenAt.get(e) ?? now) <= t.outOfView)
        : view.inView && view.lod === 0 && view.dist <= t.range;
      if (!ok) continue;
      const slot = (this.slots[cands.length] ??= { e: null, dist: 0, held: false });
      slot.e = e;
      slot.dist = view.dist;
      slot.held = held;
      cands.push(slot);
    }
    pickNearest(cands, count, t.margin, this.chosen);
    const picked = this.picked;
    picked.clear();
    for (const i of this.chosen) picked.add(cands[i]!.e!);
    for (const e of this.held) if (!picked.has(e)) this.release(e);
    for (const e of picked) if (!this.held.has(e)) this.take(e, guest);
    for (let i = 0; i < cands.length; i++) cands[i]!.e = null;
    const between = DevFlags.recovery === 'between';
    // Fire and a daze loosen it: its strength rests lower, and on fire it shakes.
    for (const e of this.held) {
      const dazed = (e.char.anim as { dazed?: number }).dazed ?? 0;
      let rest = 1 - (1 - t.dazeRest) * dazed;
      let shake = 0;
      if (e.burning > 0) {
        rest = Math.min(rest, t.burnRest);
        shake = e.burnKind === 'wp' ? t.wpShake : t.burnShake;
      }
      gore.loosen?.(e.char, rest, shake, between ? conditionOf(e) : null);
    }
    // And one a hard hit put on its muscles from further out gets over it the same way.
    if (between) for (const e of alive) if (e.physical && !this.held.has(e)) gore.loosen?.(e.char, 1, 0, conditionOf(e));
  }

  /** Could it be on its body at all? A body on its muscles cannot follow a leap, ice, a climb, a vehicle or a crawl. */
  private fit(e: Enemy, held: boolean): boolean {
    if (!e.alive || e.downed || e.isBoss || e.def.machine || e.scriptedNpc || e.carried || e.pinned) return false;
    if (e.airborne || e.frozen > 0 || e.entrance !== 'none' || e.rising > 0 || !onLegs(e)) return false;
    const anim = e.char.anim as { prone?: boolean; dazed?: number };
    // Nor an Elite posed by a survival job (a roll, a drag: outpost/elite/survivalCore.ts): muscles take him and drop him.
    if (!e.char.anim.getUp || anim.prone === true || e.eliteBody?.scripted) return false;
    // Taken only out of a stagger (a daze after getting up is one), so it is taken where it looks as its animation does.
    if (!held && e.stagger > 0 && !((anim.dazed ?? 0) > 0.3)) return false;
    // A body gore has otherwise (down, dying, a 4a stagger it is still catching) is not taken: it may be kept, below.
    if (!held && !e.physical && this.ctx.gore.downed(e.char)) return false;
    return true;
  }

  private take(e: Enemy, guest: boolean): void {
    const gore = this.ctx.gore;
    // On its muscles already after a hard stagger (stage 4a): kept there from now on, as it is.
    if (e.physical && gore.downed(e.char)?.led) {
      gore.keepStanding?.(e.char, true);
      this.hold(e);
      return;
    }
    _v.set(e.velocity.x + e.reel.x + e.push.x, 0, e.velocity.z + e.reel.z + e.push.z);
    _stumble.told = guest;
    if (!gore.knockdown(e.char, _take)) return;
    if (!gore.downed(e.char)?.led) {
      // Gore took it but not led (it cannot be): let it go now, as it was.
      gore.giveBack?.(e.char);
      return;
    }
    e.physical = true;
    e.bodyStrength = 1;
    // A fall it then takes by itself (in a crowd, off a ledge) lies and gets up as a light knockdown does.
    e.riseSeconds = _take.rise!;
    e.dazeSeconds = 0;
    this.taken++;
    this.hold(e);
  }

  private hold(e: Enemy): void {
    this.held.add(e);
    this.seenAt.set(e, this.ctx.time.elapsed);
  }

  /** Out of the few: given back now at full strength, where nothing shows; otherwise once it is calm (stage 4a's way). */
  private release(e: Enemy): void {
    const gore = this.ctx.gore;
    const down = gore.downed(e.char);
    this.forget(e);
    if (!down?.led) return;
    this.released++;
    // In between, full strength can still hang loose: gore hands that one back once it has its posture again. Switched to the
    // old balancer, he goes back at any strength: that one takes him from his next stagger, never one already held.
    const now = DevFlags.balancer || (DevFlags.recovery !== 'between' && down.strength >= AlwaysOnTuning.handBack);
    if (now && gore.giveBack?.(e.char)) {
      e.physical = false;
      e.bodyStrength = 1;
      return;
    }
    gore.keepStanding?.(e.char, false);
    gore.loosen?.(e.char, 1, 0);
  }

  private forget(e: Enemy): void {
    this.held.delete(e);
    this.seenAt.delete(e);
  }

  /** Lets every one go (the setting went to Off, or the run ended). */
  releaseAll(): void {
    for (const e of [...this.held]) this.release(e);
  }
}
