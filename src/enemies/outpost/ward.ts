/**
 * The Warden in a human squad (docs/notes/troop-variants.md; owner, 2026-12-27): no medic, a protector. He stays behind his squad and
 * throws a shield bubble round whoever needs one most: the medic at work and the man under his hands, a man being hit, a man crossing
 * the open, the one doing the shooting. Two at a time, each until it is shot down, and he needs a while after losing one. They die
 * with him, as everywhere (EnemyManager `stopEffects`), so he is still the man to kill first.
 *
 * The cast is an attack of his own (`wardCast`), aimed at a friend: a gold glint, the projector swung round, and the bubble. He
 * decides here, on the host; a co-op guest sees the attack and the bubble (the snapshot's `WARD` flag).
 */
import { rand } from '../../core/math';
import * as THREE from 'three';
import type { AiWorld } from '../aiWorld';
import { hasGun, muzzleOf } from '../attacks';
import type { AttackDef } from '../brain';
import type { Enemy } from '../Enemy';
import type { Outpost } from './index';
import { calm, soldierOf, type Soldier } from './soldier';

export const WARD = {
  /** Metres he can throw one. */
  range: 22,
  /** What one takes before it goes, at the wave's own scale: the same as in every other mode. */
  strength: 70,
  /** Bubbles of his up at once. */
  most: 2,
  /** Seconds between casts, and after one of his is shot down. */
  every: [3.6, 5.2] as readonly [number, number],
  broken: 6.5,
  /** Nobody gets one because he is bored: a man has to be worth this much. */
  worth: 40,
  /** Seconds since anyone saw the player, past which he saves them. */
  quiet: 7,
} as const;

const THINK = 0.3;
const _m = new THREE.Vector3();

/** How much a man wants a bubble right now. */
export function wants(s: Soldier, now: number, exposed: boolean): number {
  const e = s.e;
  let score = 0;
  // The two of them bent over in the open is the shot everybody takes.
  if (s.role === 'medic' && s.patient && s.aidStage !== 'reach') score += 100;
  else if (s.role === 'medic' && s.patient) score += 55;
  if (s.rescuer && s.rescuer.aidStage !== 'reach' && s.rescuer.aidStage !== 'none') score += 90;
  if (s.evacuee > 0 && !s.rescuer) return 0;
  if (now - s.hitAt < 1.6) score += 60;
  if (e.pressure > 0.4) score += 22;
  if (s.task === 'move' && exposed) score += 38;
  if (s.exposed && s.sees) score += 26;
  if (s.isLeader || s.role === 'machinegun') score += 12;
  score += 26 * (1 - e.health / Math.max(1, e.maxHealth));
  return score;
}

export class Wards {
  private thinkAt = 0;
  /** For tests and the balance bots. */
  cast = 0;

  constructor(private readonly o: Outpost) {}

  reset(): void {
    this.thinkAt = this.cast = 0;
  }

  update(now: number): void {
    if (now < this.thinkAt) return;
    this.thinkAt = now + THINK;
    const { o } = this;
    for (const s of o.soldiers) {
      if (s.role !== 'ward' || !s.e.alive) continue;
      this.watch(s, now);
      if (s.wardFor && (!s.wardFor.e.alive || s.wardFor.e.ward > 0 || now > s.ownUntil)) s.wardFor = null;
      if (s.wardFor || now < s.ownAt || !s.fighting || s.silent || !calm(s) || s.weapon !== 'primary' || s.e.attack || !hasGun(s.e)) continue;
      if (o.isStealthMode || now - s.squad.seenAt > WARD.quiet || this.up(s.e) >= WARD.most) continue;
      const who = this.choose(s, now);
      if (!who) continue;
      s.wardFor = who;
      s.ownUntil = now + 2.5;
    }
  }

  private up(e: Enemy): number {
    let n = 0;
    for (const m of this.o.soldiers) if (m.e.wardBy === e && m.e.ward > 0) n++;
    return n;
  }

  /** One of his was shot down: he needs longer before the next. */
  private watch(s: Soldier, now: number): void {
    const n = this.up(s.e);
    if (n < s.wardsUp) {
      s.ownAt = Math.max(s.ownAt, now + WARD.broken);
      this.o.comms.say('wardGone', s);
    }
    s.wardsUp = n;
  }

  private choose(by: Soldier, now: number): Soldier | null {
    const { o } = this;
    let best: Soldier | null = null;
    let bestScore: number = WARD.worth;
    for (const s of o.soldiers) {
      if (s === by || s.role === 'ward' || !s.e.alive || s.e.ward > 0 || s.fate !== 'none' || s.executing !== null || s.elite) continue;
      const d = s.e.position.distanceTo(by.e.position);
      if (d > WARD.range) continue;
      const score = wants(s, now, o.intel.exposed(s.e.position.x, s.e.position.z)) + (s.squad === by.squad ? 12 : 0) - d * 0.8;
      if (score <= bestScore || !o.w.director.clearLine(by.e.center, s.e.center)) continue;
      bestScore = score;
      best = s;
    }
    return best;
  }

  /** The cast lands. */
  put(by: Soldier): void {
    const who = by.wardFor;
    by.wardFor = null;
    by.ownAt = this.o.w.now + rand(WARD.every[0], WARD.every[1]);
    if (!who?.e.alive || who.e.ward > 0) return;
    if (!this.o.manager.wardOne(who.e, by.e, WARD.strength * by.e.damageMul)) return;
    by.wardsUp++;
    this.cast++;
    this.o.comms.say('wardUp', by);
  }
}

/** Swings the projector on to a friend and gives him a bubble. */
export const wardCast: AttackDef = {
  name: 'wardCast', range: [0, 200], los: false, token: null, cooldown: [0.4, 0.8], windup: 0.5, active: 0.1, recover: 0.35, moveMul: 0.5, weight: 12,
  requires: e => {
    const s = soldierOf(e);
    return !!s?.wardFor && s.fighting && calm(s) && hasGun(e);
  },
  begin(e: Enemy, w: AiWorld) {
    const s = soldierOf(e);
    const who = s?.wardFor;
    e.face = 'lock';
    if (who) e.yaw = Math.atan2(who.e.position.x - e.position.x, who.e.position.z - e.position.z);
    muzzleOf(e, _m);
    w.telegraphs.glint(_m, 0xffe9a0, 1.1, e.attackWindup);
    w.ctx.audio.play('autocannon_zoom', { position: e.center, volume: 0.4, pitch: 1.5 });
  },
  fire(e: Enemy, w: AiWorld) {
    const s = soldierOf(e);
    muzzleOf(e, _m);
    w.ctx.fx.ring?.(_m, _m.clone().set(Math.sin(e.yaw), 0, Math.cos(e.yaw)), 0xffe9a0, 0.5);
    e.char.anim.play('shoot', 0.5);
    if (s && !w.cosmetic) s.squad.outpost.wards.put(s);
  },
};
