/**
 * The end of a wave (owner, 2026-12-27). The last men used to scatter, and the player spent a minute looking for somebody hiding behind a
 * filing cabinet. Now a wave ends on something, once the last of it is in and two or three are left:
 *
 *   stand     (most often) they pull in together, back to back on ground they can hold, and fight it out. None of them breaks again.
 *             If nobody comes for them they come for you, together
 *   give up   the one in charge says so and they all go down on their knees at once
 *   scatter   what they always did: one wave in five or so
 *
 * and once there is only one:
 *
 *   charge    he has nothing left to lose and comes straight at you, shouting, until one of you is dead
 *   radio     he calls in. There is nobody left, he says what he wants said, and shoots himself. Nobody has to go and look for him
 *   run       now and then he still just runs
 *
 * A stand that nobody comes to turns into one last rush, all of them at once. A man the Commander posted somewhere is let off his post
 * when he is one of the last: until then he would sit at it with the whole wave dead, waiting for you to find him.
 *
 * Only whole men: one who is down, burnt, crawling or bleeding out is left to it, as before. Elites have their own way out
 * (elite/index.ts `watchAlone`), and a wave with anything else still in it (a boss, a machine, an Elite) is not at its end. Host only.
 */
import * as THREE from 'three';
import { rand } from '../../core/math';
import type { AiWorld } from '../aiWorld';
import type { Behaviour } from '../brain';
import type { Enemy } from '../Enemy';
import type { Outpost } from './index';
import { pose, soldierOf, type Soldier } from './soldier';
import type { OutpostSquad } from './squad';
import { variantAttacks } from './variants/weapons';
import { soldierAttacks } from './weapons';

export type GroupEnd = 'stand' | 'giveUp' | 'scatter';
export type LoneEnd = 'charge' | 'radio' | 'fightOn' | 'run';

/** Out of a hundred. The two together come to a runaway to hunt in about one wave in five. */
export const GROUP_ODDS: Readonly<Record<GroupEnd, number>> = { stand: 62, giveUp: 20, scatter: 18 };
/** After a stand: he was never going to run. */
export const LONE_AFTER_STAND: Readonly<Record<LoneEnd, number>> = { charge: 56, radio: 34, fightOn: 10, run: 0 };
export const LONE_ODDS: Readonly<Record<LoneEnd, number>> = { charge: 40, radio: 38, fightOn: 0, run: 22 };
/** Men in the wave before its end is made anything of. */
const ENOUGH = 5;
export const LAST_FEW = 3;
/** Seconds they hold their ground before they come looking. */
const HOLD = [15, 22] as const;
/** Seconds after they have come out to look for you before they simply run at you, and before a posted man counts as one of the last. */
const RUSH_AFTER = 13;
/** The same when they never agreed on anything: whoever still has his nerve comes for you in the end. */
const LONG_ENOUGH = 34;
const OFF_POST = 11;
/** Seconds after the last friend falls before he does anything about it. */
const BEAT = [1.2, 2.4] as const;
const CHARGE_SPEED = 6.1;
/** A brute with his gun: slower, but nobody walks away from him for two minutes. */
const HEAVY_CHARGE = 3.9;
/** He stops this far off, and a man with a shotgun does not. */
const CHARGE_STOP = 3.4;
const SHOUT_EVERY = [3.4, 5.2] as const;

export function roll<T extends string>(odds: Readonly<Record<T, number>>, r: number): T {
  let total = 0;
  for (const k in odds) total += odds[k];
  let at = r * total;
  let last: T | null = null;
  for (const k in odds) {
    if (odds[k] <= 0) continue;
    last = k;
    at -= odds[k];
    if (at < 0) return k;
  }
  return last!;
}

const _at = new THREE.Vector3();

export class LastMen {
  readonly stats = { stands: 0, gaveUp: 0, scattered: 0, charges: 0, radios: 0, foughtOn: 0, ran: 0 };
  private wave = -1;
  private most = 0;
  group: GroupEnd | null = null;
  lone: LoneEnd | null = null;
  private loneAt = 0;
  private lookAt = 0;
  private shoutAt = 0;
  /** When there were first this few. */
  private fewAt = 0;
  private rushAt = 0;
  random: () => number = Math.random;

  constructor(private readonly o: Outpost) {}

  reset(): void {
    this.wave = -1;
    this.most = 0;
    this.group = this.lone = null;
    this.loneAt = this.lookAt = this.shoutAt = this.fewAt = this.rushAt = 0;
    for (const k of Object.keys(this.stats) as (keyof typeof this.stats)[]) this.stats[k] = 0;
  }

  /** A man whose body will still do what he wants. */
  private whole(s: Soldier): boolean {
    const e = s.e;
    return e.alive && !s.elite && !s.downed && !e.downed && !s.surrendered && !s.collared && !s.cuffed && s.executing === null && s.corner !== 'self'
      && e.burning <= 0 && !e.burnSurvivor && e.maim.legs === 2 && e.maim.arms > 0 && s.injuries.condition !== 'mortal' && !e.nonHostile;
  }

  update(now: number): void {
    const { o } = this;
    const { waves } = o;
    if (waves.wave !== this.wave) {
      this.wave = waves.wave;
      this.most = 0;
      this.group = this.lone = null;
      this.loneAt = this.fewAt = this.rushAt = 0;
    }
    if (now < this.lookAt) return;
    this.lookAt = now + 0.3;
    if (o.isStealthMode || waves.phase === 'intermission') return;
    this.most = Math.max(this.most, o.hostile);
    if (waves.phase !== 'clearing' || this.most < ENOUGH || o.hostile > LAST_FEW || o.hostile <= 0) {
      this.fewAt = 0;
      return;
    }
    this.fewAt ||= now;
    const men: Soldier[] = [];
    const posted: Soldier[] = [];
    let others = 0;
    for (const s of o.soldiers) {
      if (s.elite && s.e.alive && !s.surrendered) return;
      if (s.squad.directed) {
        // At a post of the Commander's. It ends with the wave: he is one of the last men now, like the rest of them.
        if (now - this.fewAt < OFF_POST || s.elite || !this.whole(s) || !s.fighting) return;
        posted.push(s);
      }
      if (this.whole(s)) men.push(s);
      else if (s.e.alive && !s.surrendered && !s.e.nonHostile) others++;
    }
    // Something that is not a soldier is still about.
    if (men.length + others < o.hostile) return;
    for (const s of posted) this.offPost(s);
    if (men.length >= 2) {
      if (!this.group) this.decide(men, now);
      else if (this.group === 'stand') this.lastRush(men, now);
      else if (this.group === 'scatter' && now - this.fewAt > LONG_ENOUGH) this.rush(men.filter(s => s.fighting), now);
      this.loneAt = 0;
      return;
    }
    const s = men[0];
    if (!s) return;
    // He was going to fight on from where he is. Nobody waits for ever.
    if (this.lone === 'fightOn' && !s.charging && s.fighting && now - this.loneAt > LONG_ENOUGH) this.rush([s], now);
    if (this.lone) return;
    if (this.loneAt === 0) {
      this.loneAt = now + rand(BEAT[0], BEAT[1]);
      return;
    }
    if (now >= this.loneAt) this.alone(s, now);
  }

  // -------------------------------------------------------------------------------------------
  // Two or three
  // -------------------------------------------------------------------------------------------

  private decide(men: Soldier[], now: number): void {
    const kneel = this.o.doctrine.surrender && !men.some(s => s.refused || s.holdout);
    const pick = roll(kneel ? GROUP_ODDS : { ...GROUP_ODDS, giveUp: 0, stand: GROUP_ODDS.stand + GROUP_ODDS.giveUp }, this.random());
    this.make(pick, men, now);
  }

  make(what: GroupEnd, men: Soldier[], now = this.o.w.now): void {
    this.group = what;
    if (what === 'scatter') {
      this.stats.scattered++;
      return;
    }
    if (what === 'giveUp') {
      this.stats.gaveUp++;
      this.o.giveUpTogether(men, now);
      return;
    }
    this.stats.stands++;
    this.stand(men, now);
  }

  /** Everybody in on one man, on ground they can hold. */
  private stand(men: Soldier[], now: number): void {
    const { o } = this;
    let lead = men[0]!;
    for (const s of men) if (s.isLeader && s.fighting && (!lead.isLeader || s.rankDef.fear < lead.rankDef.fear)) lead = s;
    for (const s of men) this.resolve(s, now);
    const q: OutpostSquad = lead.squad;
    for (const s of men) {
      if (s.squad === q) continue;
      s.squad.leave(s);
      q.join(s);
      s.e.squad = q;
    }
    if (o.squads.indexOf(q) < 0) o.squads.push(q);
    o.standGround(q, lead.e.position, _at);
    q.makeStand(_at, now + rand(HOLD[0], HOLD[1]));
    o.comms.say('lastGroup', lead, null, { force: true });
  }

  /** They stood, nobody came, they went to look, and it is still not over. */
  private lastRush(men: Soldier[], now: number): void {
    if (men.some(s => s.charging)) return;
    if (this.rushAt === 0 || men[0]!.squad.standing !== true) {
      this.rushAt = now + HOLD[1] + RUSH_AFTER;
      return;
    }
    // In sight of you and near enough to matter: it is a fight already.
    if (now >= this.rushAt) this.rush(men, now);
  }

  private rush(men: Soldier[], now: number): void {
    if (men.length === 0 || men.some(s => s.charging || (s.e.hasLos && s.e.dist < 16 && now - s.firedAt < 3))) return;
    for (const s of men) this.chargeNow(s, now);
    this.shoutAt = now + rand(SHOUT_EVERY[0], SHOUT_EVERY[1]);
    this.o.comms.say('lastCharge', men[0]!, null, { force: true });
  }

  private offPost(s: Soldier): void {
    const { o } = this;
    o.commander?.units.drop(s);
    s.squad.directed = s.squad.sniperTeam = false;
    s.silent = false;
    s.e.thinkAt = 0;
    s.e.behaviourUntil = 0;
    s.e.attacks = (s.variant && variantAttacks(s.variant.id)) || soldierAttacks(s.e.id);
  }

  private chargeNow(s: Soldier, now: number): void {
    this.resolve(s, now);
    if (s.scramble || s.weapon === 'none') {
      s.scramble = null;
      this.o.reclaimWeapon(s);
    }
    s.cancelOrder();
    s.leaveCover();
    s.task = 'hold';
    s.silent = false;
    s.charging = true;
    s.e.thinkAt = 0;
    s.e.behaviourUntil = 0;
  }

  /** Nothing left to be afraid for. He does not break again, and does not kneel. */
  private resolve(s: Soldier, now: number): void {
    this.o.nerve.comeBack(s, now);
    s.lastMan = s.holdout = true;
    s.morale = s.baseMorale;
    s.state = 'steady';
  }

  // -------------------------------------------------------------------------------------------
  // One
  // -------------------------------------------------------------------------------------------

  private alone(s: Soldier, now: number): void {
    const odds = this.group === 'stand' || s.lastMan ? LONE_AFTER_STAND : LONE_ODDS;
    const pistol = s.def.sidearm && !s.spentSidearm && !s.injuries.armR && !s.injuries.handR && !s.injuries.mute;
    let pick = roll(pistol ? odds : { ...odds, radio: 0 }, this.random());
    // One who is already on you does not sit down and call in.
    if (pick === 'radio' && s.e.hasLos && s.e.dist < 6) pick = 'charge';
    this.end(pick, s, now);
  }

  end(what: LoneEnd, s: Soldier, now = this.o.w.now): void {
    const { o } = this;
    this.lone = what;
    if (what === 'run') {
      this.stats.ran++;
      return;
    }
    if (what === 'fightOn') {
      this.stats.foughtOn++;
      this.resolve(s, now);
      return;
    }
    if (what === 'charge') {
      this.stats.charges++;
      this.chargeNow(s, now);
      this.shoutAt = now + rand(SHOUT_EVERY[0], SHOUT_EVERY[1]);
      o.comms.say('lastCharge', s, null, { force: true });
      return;
    }
    this.stats.radios++;
    this.radio(s, now);
  }

  /** He puts his gun down, calls in, and says it. `flight.ts selfFrame` does the rest once he has. */
  private radio(s: Soldier, now: number): void {
    const { o } = this;
    s.holdout = s.lastMan = false;
    if (s.fighting) o.collapse(s, 'flee');
    if (s.fate !== 'flee') return;
    const e = s.e;
    s.lastMan = true;
    s.corner = 'self';
    s.selfStage = 0;
    s.lastWords = true;
    s.route.clear();
    e.mode = 'hold';
    e.thinkAt = 0;
    e.behaviourUntil = 0;
    pose(e, 'radio');
    o.w.ctx.audio.play('gear_rustle', { position: e.center, volume: 0.9, pitch: 1.2 });
    const until = o.comms.say('lastRadio', s, null, { force: true });
    s.cornerAt = Math.max(until, now + 3.2) + 0.7;
    o.selves++;
    o.selfMissed = 0;
  }

  /** Floor a few metres off from which he could see you. */
  private view(e: Enemy, w: AiWorld, out: THREE.Vector3): boolean {
    const p = w.player.position;
    const start = Math.atan2(e.position.x - p.x, e.position.z - p.z);
    for (const r of [5, 8, 12]) for (let i = 0; i < 9; i++) {
      const a = start + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.7;
      out.set(p.x + Math.sin(a) * r, e.position.y, p.z + Math.cos(a) * r);
      if (!w.ctx.world.nav.nearest(out, 1.2, out)) continue;
      if (w.director.clearLine(_eye.copy(out).setY(out.y + 1.6), w.player.chest)) return true;
    }
    return false;
  }

  // -------------------------------------------------------------------------------------------
  // The charge
  // -------------------------------------------------------------------------------------------

  charge(e: Enemy, s: Soldier, walk: (e: Enemy, s: Soldier, w: AiWorld) => boolean): void {
    const { o } = this;
    const w = o.w;
    const now = w.now;
    const close = s.role === 'shotgun' || s.role === 'shield' ? 1.9 : o.desperate?.busy(s) ? 0.8 : CHARGE_STOP;
    const seen = e.hasLos;
    if (now >= this.shoutAt) {
      this.shoutAt = now + rand(SHOUT_EVERY[0], SHOUT_EVERY[1]);
      o.comms.say('lastCharge', s);
    }
    if (s.mag <= 0 && s.reloadUntil <= 0) s.mag = s.reserve > 0 ? (s.reserve--, s.def.mag) : Math.ceil(s.def.mag / 2);
    e.face = seen ? 'player' : 'move';
    if (seen) s.aim.copy(w.player.chest);
    s.exposed = true;
    s.alertUntil = now + 2;
    e.pace = (s.def.base ? HEAVY_CHARGE : CHARGE_SPEED) / e.def.speed;
    if (seen && e.dist < close) {
      e.mode = 'hold';
      return;
    }
    e.mode = 'point';
    if (seen) s.caughtSince = -1;
    // Right under you, or against whatever you are on, with nothing to shoot at: back off to where you can be seen from.
    if (!seen && e.dist < BENEATH && s.caughtSince < 0) s.caughtSince = now;
    if (!seen && s.caughtSince >= 0 && now - s.caughtSince > 1.1 && now >= s.rushAt) {
      s.rushAt = now + 2.6;
      if (this.view(e, w, _at) && o.routeTo(s, _at)) return void walk(e, s, w);
    }
    if (!seen && s.caughtSince >= 0 && !s.route.done) return void walk(e, s, w);
    // A new way only when he has moved off the end of this one, or it is walked: one begun again twice a second never gets past its first step.
    if (s.route.done || (now >= s.rushAt && s.dest.distanceToSquared(w.player.position) > 9)) {
      s.rushAt = now + 0.8;
      if (!o.routeTo(s, w.player.position)) {
        e.mode = seen ? 'point' : 'hold';
        if (seen) e.moveTarget.copy(w.player.position);
        return;
      }
    }
    // He got there, or gave up on that way of getting there: another, from where he is.
    if (walk(e, s, w)) s.route.clear();
  }
}

const BENEATH = 5.5;
const _eye = new THREE.Vector3();

export function lastBehaviours(walk: (e: Enemy, s: Soldier, w: AiWorld) => boolean): Behaviour[] {
  return [
    {
      name: 'lastCharge',
      score: e => { const s = soldierOf(e); return s?.charging && s.fighting && !s.scramble ? 4.6 : 0; },
      enter(e) {
        const s = soldierOf(e)!;
        s.rushAt = 0;
        s.stage = 'peek';
        s.blind = s.suppressing = false;
        pose(e, 'charge');
      },
      frame(e, w) { w.enemies.outpost?.lastMen.charge(e, soldierOf(e)!, walk); },
      exit(e) {
        const s = soldierOf(e);
        if (s) s.exposed = false;
        pose(e, 'stand');
      },
    },
  ];
}
