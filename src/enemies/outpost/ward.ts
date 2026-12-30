/**
 * The Warden in a human squad (docs/notes/troop-variants.md; owner, 2026-12-27): no medic, a protector. He looks after the one man his
 * squad can least do without: its machine gunner, because every drill is built round the gun. With the gunner down it is the medic,
 * then the team lead, and so on down `LADDER`. That man gets his first bubble, and his Warden stays a few metres behind him; the
 * second goes to the next man down. Each lasts until it is shot down, and he needs a while after losing one. They die with him, as
 * everywhere (EnemyManager `stopEffects`), so he is still the man to kill first.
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
import type { Role } from './doctrine';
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
  /** Metres behind his man he keeps, how far apart they may get before he goes after him, and seconds between looks. */
  behind: 3.4,
  apart: 9,
  follow: 1.6,
  /** Seconds since anyone saw the player, past which he saves them. */
  quiet: 7,
} as const;

const THINK = 0.3;
const _m = new THREE.Vector3();

/**
 * How much his squad can spare a man, the most needed first. The gun; the man who puts the others back on their feet; the man who tells
 * them what to do; then the heavy weapons, the men who hold a door, and the rifles.
 */
const LADDER: Readonly<Record<Role, number>> = { machinegun: 100, medic: 90, rocket: 60, marksman: 55, shield: 45, shotgun: 40, rifle: 30, ward: 0 };
const LEAD = 80;

/** His place on the ladder. A lead who carries the gun is the gunner. */
export const standing = (s: Pick<Soldier, 'role' | 'isLeader'>): number => Math.max(LADDER[s.role], s.isLeader ? LEAD : 0);

/** Of two men on the same rung, the one in more trouble. Never enough to climb one. */
function trouble(s: Soldier, now: number): number {
  return (now - s.hitAt < 1.6 ? 2 : 0) + (s.e.pressure > 0.4 ? 1 : 0) + 1.5 * (1 - s.e.health / Math.max(1, s.e.maxHealth)) + (s.exposed && s.sees ? 0.5 : 0);
}

/** The men of his squad in the order he looks after them. Only men still in the fight: one on the floor is the medic's business. */
export function ladder(squad: { readonly members: readonly Soldier[] }, by: Soldier, now: number): Soldier[] {
  return squad.members
    .filter(s => s !== by && s.role !== 'ward' && s.fighting && s.e.alive && !s.elite && s.evacuee === 0)
    .sort((a, b) => standing(b) + trouble(b, now) - standing(a) - trouble(a, now));
}

export class Wards {
  private thinkAt = 0;
  private readonly followAt = new WeakMap<Soldier, number>();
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
      const men = ladder(s.squad, s, now);
      this.follow(s, men[0] ?? null, now);
      if (s.wardFor && (!s.wardFor.e.alive || s.wardFor.e.ward > 0 || now > s.ownUntil)) s.wardFor = null;
      if (s.wardFor || now < s.ownAt || !s.fighting || s.silent || !calm(s) || s.weapon !== 'primary' || s.e.attack || !hasGun(s.e)) continue;
      if (o.isStealthMode || now - s.squad.seenAt > WARD.quiet || this.up(s.e) >= WARD.most) continue;
      const who = this.choose(s, men, now);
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

  /** The first man down the ladder without one that he can reach. With his own squad gone, anybody's. */
  private choose(by: Soldier, men: readonly Soldier[], now: number): Soldier | null {
    const { o } = this;
    const open = (s: Soldier): boolean => s.e.ward <= 0 && s.e.position.distanceTo(by.e.position) <= WARD.range && o.w.director.clearLine(by.e.center, s.e.center);
    const one = men.find(open);
    if (one || men.length > 0) return one ?? null;
    return ladder({ members: o.soldiers }, by, now).find(open) ?? null;
  }

  /** Behind the man he is there for, on the side the player is not: near enough that the next bubble always reaches. */
  private follow(s: Soldier, man: Soldier | null, now: number): void {
    const { o } = this;
    if (!man || now < (this.followAt.get(s) ?? 0) || !s.fighting || s.silent || !calm(s) || s.squad.directed || o.isStealthMode) return;
    this.followAt.set(s, now + WARD.follow);
    if (s.hasOrder || s.task === 'move' || s.e.attack || s.patient) return;
    const at = man.e.position;
    if (s.e.position.distanceTo(at) < WARD.apart && o.w.director.clearLine(s.e.center, man.e.center)) return;
    const { threat } = s.squad;
    _m.set(at.x - threat.x, 0, at.z - threat.z);
    const d = _m.length() || 1;
    _m.set(at.x + (_m.x / d) * WARD.behind, at.y, at.z + (_m.z / d) * WARD.behind);
    if (!o.w.ctx.world.nav.nearest(_m, 3, _m)) return;
    const spot = s.squad.coverNear(s, _m, 4);
    o.order(s, spot ? spot.position : _m, spot, 2, 0, 1, 1.5);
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
