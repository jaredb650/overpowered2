/**
 * Men with nothing left to lose (owner, 2026-12-27): "he's going to suicide bomb on you or unpin a grenade and run at you... they should
 * just scream something right before they do it", and fake surrenders he actually meets.
 *
 *   the runner   his nerve is gone and he has a grenade. He stops, pulls the pin where you can see and hear him do it, screams, and comes
 *                straight at you with it in his fist until he is on you or it goes off. Kill him before the pin is out and there is no
 *                blast, ever. Kill him after and the grenade falls where he fell, on what is left of its fuse
 *   the fake     a man who was going to give up keeps his grenade instead (flight.ts `plotting` is the rest of it, tells and all)
 *
 * How many is settled as a round opens and not by a dice roll a man, so a round neither goes without nor turns into a procession: none
 * before round 4, about one of each by round 6, now and then two by round 8. Never two runners at once. Host only; the round modes only.
 */
import * as THREE from 'three';
import { MISSION_ID } from '../../campaign/select';
import { ACTIVE } from '../../contracts/select';
import type { DamageInfo } from '../../core/contracts';
import { chance } from '../../core/math';
import type { Outpost } from './index';
import { pose, type Soldier } from './soldier';
import { dropGrenade } from './weapons';

export const FROM_ROUND = 4;
/** Seconds from his hand going to it to the pin coming out: the time there is to stop him for nothing. */
export const PIN_AT = 0.9;
/** Seconds he then has. */
export const FUSE = 5;
/** Metres at which he lets it go off. */
export const ON_YOU = 1.9;
/** He makes up his mind with a player this near. */
const REACH: readonly [number, number] = [5, 26];
/** Seconds between two of them. */
const REST = 14;
const TAKES = 0.7;
/** A man in what is left of a squad is asked this often, and says yes this often. */
const LOOK = 0.4;
const GIVES_IN = 0.3;
const FEIGNS = 0.16;
/** Share of the round still standing at which anybody left counts as hopeless, whatever his own squad has lost. */
const LATE = 0.45;
const RADIUS = 5.6;
const DAMAGE = 70;
/** A dropped one always leaves time to get clear. */
const LEAST_FUSE = 0.9;
export const RUSH_SOURCE = 'last_grenade';

/** How many runners and how many fakes round `n` has in it. `roll` twice. */
export function planRound(n: number, roll: () => number = Math.random): { runners: number; fakes: number } {
  if (n < FROM_ROUND) return { runners: 0, fakes: 0 };
  if (n < 6) return { runners: roll() < 0.6 ? 1 : 0, fakes: roll() < 0.5 ? 1 : 0 };
  if (n < 8) return { runners: 1, fakes: roll() < 0.6 ? 1 : 0 };
  return { runners: roll() < 0.5 ? 2 : 1, fakes: 1 };
}

interface Rush {
  s: Soldier;
  at: number;
  out: boolean;
}

const BLAST: DamageInfo = { amount: 0, type: 'explosive', point: new THREE.Vector3(), dir: new THREE.Vector3(0, 1, 0), force: 260, source: RUSH_SOURCE, region: 'chest' };

export class Desperate {
  readonly stats = { runners: 0, stopped: 0, went: 0, dropped: 0, fakes: 0 };
  runners = 0;
  fakes = 0;
  rush: Rush | null = null;
  private wave = -1;
  private restUntil = 0;
  private lookAt = 0;
  /** The most men there have been in this round at once. */
  private most = 0;
  private feigns = false;
  random: () => number = Math.random;

  constructor(private readonly o: Outpost) {}

  reset(): void {
    this.wave = -1;
    this.runners = this.fakes = 0;
    this.rush = null;
    this.restUntil = this.lookAt = 0;
    for (const k of Object.keys(this.stats) as (keyof typeof this.stats)[]) this.stats[k] = 0;
  }

  private get here(): boolean {
    return !MISSION_ID && !ACTIVE.def.economy && !this.o.isStealthMode;
  }

  /** The man running at somebody with a live grenade, for whoever must not give him an order. */
  busy(s: Soldier): boolean {
    return this.rush?.s === s;
  }

  /** His nerve has gone, or he is cornered. True if this is what he does about it. */
  takes(s: Soldier): boolean {
    if (!this.able(s) || !chance(TAKES)) return false;
    this.start(s);
    return true;
  }

  private able(s: Soldier): boolean {
    return !this.rush && this.runners > 0 && this.o.w.now >= this.restUntil && this.fit(s);
  }

  /** Could he, here and now: a grenade, a hand to hold it, legs to run on, and somebody in front of him to see it. */
  private fit(s: Soldier): boolean {
    const { o } = this;
    const e = s.e;
    if (!this.here || s.elite || s.squad.directed || s.role === 'medic' || s.role === 'shield' || s.def.base) return false;
    if (s.grenades <= 0 || s.surrendered || s.collared || s.cuffed || s.executing !== null || e.downed || e.burning > 0 || e.maim.legs < 2 || e.maim.arms === 0 || s.injuries.mute) return false;
    if (!e.hasLos || e.dist < REACH[0] || e.dist > REACH[1] || Math.abs(e.position.y - o.w.player.position.y) > 2.5) return false;
    return true;
  }

  /** Most of his squad is dead, and he is looking at whoever did it. Few men ever break in plain sight, so it is not left to that alone. */
  private hopeless(now: number): void {
    if (now < this.lookAt || (this.runners <= 0 && this.fakes <= 0) || this.rush) return;
    this.lookAt = now + LOOK;
    this.most = Math.max(this.most, this.o.hostile);
    const late = this.o.waves.phase === 'clearing' && this.o.hostile <= this.most * LATE;
    for (const s of this.o.soldiers) {
      const q = s.squad;
      if (!s.fighting || s.charging || s.e.attack || (q.fighters() * 2 > q.strength && !late) || !this.fit(s)) continue;
      if (this.runners > 0 && now >= this.restUntil && chance(GIVES_IN)) {
        this.start(s, now);
        return;
      }
      // Or he puts his hands up, and does not mean it.
      if (this.fakes > 0 && this.o.doctrine.surrender && !s.refused && !s.holdout && chance(FEIGNS)) {
        this.feigns = true;
        this.o.collapse(s, 'surrender');
        this.feigns = false;
        return;
      }
    }
  }

  start(s: Soldier, now = this.o.w.now): void {
    const { o } = this;
    const e = s.e;
    this.runners--;
    this.stats.runners++;
    this.rush = { s, at: now, out: false };
    o.nerve?.comeBack(s, now);
    s.cancelOrder();
    s.leaveCover();
    s.holdout = true;
    s.fate = 'none';
    s.corner = 'none';
    s.state = 'steady';
    s.task = 'hold';
    s.silent = false;
    e.attacks = [];
    e.mode = 'hold';
    e.face = 'player';
    e.thinkAt = now + PIN_AT;
    e.behaviourUntil = 0;
    pose(e, 'fumble');
    o.commander?.props.fit(e.char, 'grenade');
    o.w.ctx.audio.play('gear_rustle', { position: e.center, volume: 1.1 });
    o.w.telegraphs.glint(e.center, 0xff2010, 0.6, PIN_AT);
  }

  /** The nearest man who can, now, or the nearest who gives up and does not mean it: the dev panel. */
  now(what: 'runner' | 'fake'): boolean {
    const men = this.o.soldiers.filter(s => s.fighting && !s.elite && !s.squad.directed && s.e.maim.legs === 2 && s.e.maim.arms > 0).sort((a, b) => a.e.dist - b.e.dist);
    const s = men[0];
    if (!s || (what === 'runner' && this.rush)) return false;
    s.grenades = Math.max(1, s.grenades);
    if (what === 'runner') {
      this.runners = Math.max(1, this.runners);
      this.start(s);
      return true;
    }
    this.fakes = Math.max(1, this.fakes);
    this.feigns = true;
    this.o.collapse(s, 'surrender');
    this.feigns = false;
    return true;
  }

  /** A man giving himself up: does this one keep his grenade? */
  fakesIt(s: Soldier, now: number): boolean {
    if (!this.here || this.fakes <= 0 || !!s.fake || s.grenades <= 0 || s.injuries.mute || s.elite || !(this.feigns || chance(0.6))) return false;
    this.fakes--;
    this.stats.fakes++;
    s.fakeRolled = true;
    s.fake = 'waiting';
    this.o.lastFakeAt = now;
    return true;
  }

  update(now: number): void {
    const { o } = this;
    if (o.round !== this.wave) {
      this.wave = o.round;
      this.most = 0;
      const plan = planRound(o.round, this.random);
      this.runners = plan.runners;
      this.fakes = plan.fakes;
    }
    if (this.here) this.hopeless(now);
    const r = this.rush;
    if (!r) return;
    const { s } = r;
    const e = s.e;
    if (o.soldierOf(e) !== s || !e.alive || !s.fighting || e.downed || e.maim.arms === 0 || s.executing !== null) {
      this.stopped(r, now);
      return;
    }
    if (!r.out) {
      if (now - r.at < PIN_AT) return;
      r.out = true;
      s.charging = true;
      e.thinkAt = e.behaviourUntil = 0;
      const { audio } = o.w.ctx;
      audio.play('grenade_pin', { position: e.center, volume: 1.3 });
      audio.play('vox_scream', { position: e.center, volume: 1.1, pitchJitter: 0.08 });
      o.comms.silence(e);
      o.comms.say('lastCharge', s, null, { force: true });
      return;
    }
    const left = r.at + PIN_AT + FUSE - now;
    if ((e.dist < ON_YOU && e.hasLos) || left <= 0) this.goOff(r, now);
  }

  /** It is over for him before it got to anybody. */
  private stopped(r: Rush, now: number): void {
    const { o } = this;
    const { s } = r;
    this.rush = null;
    this.restUntil = now + REST;
    o.commander?.props.remove(s.e.char, 'grenade');
    if (!r.out) {
      this.stats.stopped++;
      return;
    }
    // The pin is out. It rolls from his hand with what it had left, and never less than time to get away.
    this.stats.dropped++;
    if (o.soldierOf(s.e) === s) s.charging = false;
    dropGrenade(s.e, o.w, Math.max(LEAST_FUSE, r.at + PIN_AT + FUSE - now));
  }

  private goOff(r: Rush, now: number): void {
    const { o } = this;
    const e = r.s.e;
    this.rush = null;
    this.restUntil = now + REST;
    this.stats.went++;
    r.s.grenades = Math.max(0, r.s.grenades - 1);
    r.s.charging = false;
    o.commander?.props.remove(e.char, 'grenade');
    const at = e.center.clone();
    BLAST.amount = e.maxHealth * 4;
    BLAST.point.copy(at);
    o.killOutright(e, BLAST);
    o.w.ctx.combat.explode(at, { radius: RADIUS, damage: DAMAGE * e.damageMul, kind: 'grenade', source: RUSH_SOURCE, team: 'enemy', selfDamage: 1 });
  }
}
