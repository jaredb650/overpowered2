/**
 * OWNER: the CO-OP builder. A co-op guest's copy of an Elite plays the motion the host says he is in, from the same pose
 * functions, timelines and effects the host runs (survivalStunts.ts, survivalFx.ts), on this screen's own clock.
 *
 * Two entry points a frame: `pose` is asked for each copy as it is posed (net/world/replicas.ts), before its animator
 * runs; `tick` then moves every motion along and makes its sounds, nozzle and jet. Nothing here decides anything.
 */
import * as THREE from 'three';
import { HumanoidBone as B } from '../../../characters/rig';
import type { Ctx } from '../../../core/contracts';
import type { Enemy } from '../../Enemy';
import type { MoveClip, MoveOpts } from '../../../characters/animation/moveClip';
import { soldierOf } from '../soldier';
import { SWAGGER_CLIP } from './adv/clips';
import { STALK } from './adv/hunt';
import { PATIENT } from './adv/moves';
import { HELD, POSES, type PoseName } from './coop';
import { dragScrape, foamAim, foamCloud, foamHiss, kitClunk, rollPuff, rollThud, tourniquetHiss, treatHiss } from './survivalFx';
import { wearCan } from '../fireDrill';
import { holdNozzle, stowNozzle } from './survivalKit';
import { FOAM, RESCUE, ROLL } from './survivalPlan';
import {
  cringePose, dragPose, endStunt, heldStill, kitPose, mercyPose, pointPose, rollPose, rollStunt, screenPose, sprayPose, standPose,
  tourniquetPose, warnPose,
} from './survivalStunts';

/** The most men one screen keeps a motion for. */
const MOST = 64;
/** A motion whose end the host never told of is given up after this long. */
const STALE = 30;
/** Seconds between the scrapes of a dragged body. */
const SCRAPE = 0.85;

const _to = new THREE.Vector3();
const _mouth = new THREE.Vector3();

interface Puppet {
  uid: number;
  enemy: Enemy;
  p: PoseName;
  t: number;
  other: number;
  /** Effects already played, by bit. */
  done: number;
  nextScrape: number;
}

/** Motions that pose his body, as against `treat` (his snapshot posture) and `none`. */
const POSED: ReadonlySet<PoseName> = new Set(['roll', 'still', 'spray', 'screen', 'drag', 'mercy', 'warn', 'point', 'kit', 'tourniquet', 'cringe', 'stalk', 'patient']);
/** Motions where the always-on muscles must leave his legs to the animation (survivalCore.ts `POSED`). */
const SCRIPTED: ReadonlySet<PoseName> = new Set(['roll', 'still', 'spray', 'screen', 'drag', 'kit', 'tourniquet']);

const script = (e: Enemy, shape: typeof STALK, rate: number): void => {
  (e.char.anim as unknown as { scriptPosture?(shape: typeof STALK, rate?: number): void }).scriptPosture?.(shape, rate);
};

export class ElitePuppets {
  private readonly map = new Map<number, Puppet>();
  /** For the proofs: motions begun, by name. */
  readonly seen: Partial<Record<PoseName, number>> = {};
  /** An Advisor's swagger looks at the player he is after: this copy's target for it. */
  private readonly swaggers = new WeakMap<object, MoveOpts & { target: THREE.Vector3 }>();

  constructor(
    private readonly ctx: Ctx, private readonly find: (uid: number) => Enemy | undefined,
    private readonly eyes: (uid: number, out: THREE.Vector3) => boolean = () => false,
    private readonly moving: (uid: number) => boolean = () => false,
  ) {}

  /** What `uid` is in now, for the proofs. */
  current(uid: number): PoseName {
    return this.map.get(uid)?.p ?? 'none';
  }

  get size(): number {
    return this.map.size;
  }

  /** The host's word: this copy is `seconds` into motion `p` (about `other`). */
  set(enemy: Enemy, p: PoseName, seconds: number, other: number): void {
    const old = this.map.get(enemy.uid);
    // Said again (a catch-up, a late word): the motion running stays as it is.
    if (old && old.p === p && old.other === other && (HELD.has(p) || Math.abs(old.t - seconds) < 0.4)) return;
    if (old) this.end(old);
    if (p === 'none' || !POSES.includes(p) || !enemy.alive) return;
    if (this.map.size >= MOST) return;
    const puppet: Puppet = { uid: enemy.uid, enemy, p, t: Math.max(0, seconds), other, done: 0, nextScrape: 0 };
    this.map.set(enemy.uid, puppet);
    this.seen[p] = (this.seen[p] ?? 0) + 1;
    const body = enemy.eliteBody;
    if (SCRIPTED.has(p) && body) {
      body.scripted = true;
      // Gore had him on his muscles: the animation takes him back, as the host's does.
      if (enemy.physical) {
        this.ctx.gore.giveBack?.(enemy.char);
        enemy.physical = false;
        enemy.bodyStrength = 1;
      }
    }
    if (p === 'roll' && body) {
      body.stunt = rollStunt;
      body.stuntAt = this.ctx.time.elapsed - puppet.t;
    }
    if (p === 'cringe') cringePose(enemy, true);
    if (p === 'swagger' && !this.moving(enemy.uid)) {
      let opts = this.swaggers.get(enemy.char);
      if (!opts) this.swaggers.set(enemy.char, opts = { target: new THREE.Vector3(), gaitSway: 0.035 });
      this.eyes(enemy.uid, opts.target);
      (enemy.char.anim as unknown as { playMove?(clip: MoveClip, opts?: MoveOpts): void }).playMove?.(SWAGGER_CLIP, opts);
    }
    this.gait(enemy, p);
    // Told late, or joined late: effects whose moment is well past are not played.
    if (puppet.t > 0.3) puppet.done = this.past(puppet);
  }

  /** Whether this copy's posture is ours this frame (and if so, it is put on him). */
  pose(enemy: Enemy): boolean {
    const u = this.map.get(enemy.uid);
    if (!u || u.enemy !== enemy || !POSED.has(u.p)) return false;
    const t = u.t;
    switch (u.p) {
      case 'roll': rollPose(enemy, t); break;
      case 'still': heldStill(enemy); break;
      case 'spray': sprayPose(enemy, t, FOAM.up, FOAM.jet, FOAM.off); break;
      case 'screen': screenPose(enemy, Math.hypot(enemy.velocity.x, enemy.velocity.z) > 0.25); break;
      case 'drag': dragPose(enemy); break;
      case 'mercy': mercyPose(enemy); break;
      case 'warn': warnPose(enemy, t); break;
      case 'point': pointPose(enemy); break;
      case 'kit': kitPose(enemy); break;
      case 'tourniquet': tourniquetPose(enemy); break;
      case 'cringe': cringePose(enemy, true); break;
      case 'stalk': script(enemy, STALK, 7); break;
      case 'patient': script(enemy, PATIENT, 10); break;
      default: return false;
    }
    return true;
  }

  /** Every frame: each motion moves along, with its sounds and what he holds. */
  tick(dt: number): void {
    for (const u of this.map.values()) {
      const e = u.enemy;
      if (!e.alive || e.uid !== u.uid || (u.t > STALE && !HELD.has(u.p))) {
        this.end(u);
        continue;
      }
      u.t += dt;
      if (u.p === 'swagger') {
        const opts = this.swaggers.get(e.char);
        if (opts) this.eyes(u.uid, opts.target);
      }
      this.effects(u);
    }
  }

  /** The effect bits already due `u.t` seconds in: for a motion joined late. */
  private past(u: Puppet): number {
    let bits = 0;
    if (u.p === 'roll') bits = (u.t > ROLL.flat + 0.3 ? 1 : 0) | (u.t > ROLL.smother + 0.3 ? 2 : 0);
    else if (u.p === 'spray') bits = (u.t > FOAM.jet + 0.3 ? 1 : 0) | (u.t > FOAM.out + 0.3 ? 2 : 0);
    else if (u.p === 'treat') bits = 1;
    return bits;
  }

  /** One effect, once. */
  private once(u: Puppet, bit: number): boolean {
    if ((u.done & bit) !== 0) return false;
    u.done |= bit;
    return true;
  }

  private effects(u: Puppet): void {
    const e = u.enemy;
    const t = u.t;
    const { ctx } = this;
    switch (u.p) {
      case 'roll':
        if (t >= ROLL.flat && this.once(u, 1)) rollThud(ctx, e.position);
        if (t >= ROLL.smother && this.once(u, 2) && e.burnKind !== 'wp') rollPuff(ctx, e.position);
        break;
      case 'spray': {
        const target = this.find(u.other);
        if (!target || t < FOAM.up || t >= FOAM.off + 0.1) {
          if (t >= FOAM.off + 0.1) stowNozzle(e.char);
          break;
        }
        foamAim(target.center, t, _to);
        holdNozzle(ctx, e.char, _to, _mouth);
        if (!e.eliteBody) wearCan(ctx, e.char, true);
        if (t >= FOAM.jet) {
          ctx.fx.foam?.(_mouth, _to);
          if (this.once(u, 1)) foamHiss(ctx, _mouth);
          if (t >= FOAM.out && this.once(u, 2)) foamCloud(ctx, target.center);
        }
        break;
      }
      case 'drag': {
        const casualty = this.find(u.other);
        if (casualty && t >= u.nextScrape) {
          u.nextScrape = t + SCRAPE;
          dragScrape(ctx, casualty.position);
        }
        break;
      }
      case 'treat': {
        const casualty = this.find(u.other);
        if (this.once(u, 1) && casualty) treatHiss(ctx, casualty.center);
        break;
      }
      // The host's sound is at the end of these two: played as the time is up, a touch early so the end does not beat it.
      case 'tourniquet':
        if (t >= RESCUE.tourniquet - 0.08 && this.once(u, 1)) tourniquetHiss(ctx, e.center);
        break;
      case 'kit':
        if (t >= RESCUE.kit - 0.08 && this.once(u, 1)) kitClunk(ctx, e.center);
        break;
      default:
        break;
    }
  }

  /** His footfalls are as soft as the host's: the way he walks is on his copy's soldier too (adv/hunt.ts). */
  private gait(e: Enemy, p: PoseName): void {
    const adv = soldierOf(e)?.elite?.advisor;
    if (adv) adv.gait = p === 'swagger' ? 'swagger' : p === 'stalk' ? 'stalk' : 'run';
  }

  private end(u: Puppet): void {
    this.map.delete(u.uid);
    const e = u.enemy;
    // The body is another man's by now: leave it alone.
    if (e.uid !== u.uid || !e.char) return;
    endStunt(e);
    stowNozzle(e.char);
    if (!e.eliteBody) wearCan(this.ctx, e.char, false);
    if (e.eliteBody && !this.moving(u.uid)) e.eliteBody.scripted = false;
    // A move that has taken him over keeps the body: only a swagger left running is put away.
    if (u.p === 'swagger' && !this.moving(u.uid)) (e.char.anim as unknown as { endMove?(seconds?: number): void }).endMove?.(0.14);
    this.gait(e, 'none');
    if (e.alive && POSED.has(u.p)) standPose(e);
  }

  clear(uid: number): void {
    const u = this.map.get(uid);
    if (u) this.end(u);
  }

  dispose(): void {
    for (const u of [...this.map.values()]) this.end(u);
    guestShots.reset();
  }
}

/**
 * The two shots an Elite puts into his own side, as a guest's copy of the attack shows them (survivalShots.ts calls these
 * where the host's call the survival side). The host says who the man is warning and whether he turned back.
 */
export const guestShots = {
  targets: new Map<number, Enemy>(),
  complied: new Set<number>(),

  /** Where his gun and its red line point: the head of the man he is warning. */
  target(shooter: Enemy, out: THREE.Vector3): boolean {
    const man = this.targets.get(shooter.uid);
    if (!man || !man.alive) return false;
    const head = man.char.bones?.[B.head];
    if (head) head.getWorldPosition(out);
    else out.copy(man.center);
    return true;
  },

  /** One round of the execution. False: he turned back, nothing leaves the gun. */
  execute(shooter: Enemy, ctx: Ctx | null): boolean {
    if (this.complied.has(shooter.uid)) return false;
    if (ctx && this.target(shooter, _to)) {
      _mouth.subVectors(_to, shooter.center).normalize();
      ctx.fx.bloodHit(_to, _mouth, 1);
    }
    return true;
  },

  reset(): void {
    this.targets.clear();
    this.complied.clear();
  },
};
