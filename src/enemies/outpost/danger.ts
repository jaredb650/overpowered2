import * as THREE from 'three';
import { livelySquads } from '../../core/coop';
import { chance, rand } from '../../core/math';
import { finishAttack } from '../brain';
import type { Outpost } from './index';
import type { Soldier } from './soldier';

const NOTICE = 7;
const HEAR = 3;
const RUN = 5;
const ESCAPE_ANGLES = [0.24, -0.95, 0.95];
interface Frag { readonly position: THREE.Vector3; fuse: number; speed: number }
const destination = new THREE.Vector3();
const chest = new THREE.Vector3();

const GRAVITY = 22;
/** What a man with a grenade at his feet can do besides run (soldier AI 2). */
export const FRAG = {
  /** A veteran sends it back: within reach, slow, with this much fuse left, and how long before his squad does it again. */
  back: { reach: 2, speed: 5, fuse: 1.15, odds: 0.55, rest: 11 },
  /** No time to run: he throws himself down away from it. Fuse, metres, odds, m/s. */
  dive: { fuse: 1, near: 4.2, odds: 0.65, speed: 4.4 },
  /** A veteran or a leader drops onto it, with this many friends this close who would not get clear. Very rare, and seldom twice in a run. */
  body: { reach: 2.2, fuse: [0.45, 1.5], friends: 2, within: 4, odds: 0.16, rest: 240, radius: 2.4, damage: 260 },
} as const;
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/**
 * Ordinary soldiers scatter from a nearby player frag, throw themselves flat when there is no time for that, and now and then a veteran
 * sends it back. Once in a long while one drops onto it. Elites have their own response in tac/adapt.
 */
export class GrenadeResponse {
  readonly stats = { runs: 0, dives: 0, back: 0, bodies: 0 };
  private bodyAt = 0;
  private readonly backAt = new WeakMap<object, number>();
  private readonly frags = Array.from({ length: 6 }, () => ({ position: new THREE.Vector3(), fuse: 0, speed: 0 }));
  private nextAt = 0;

  reset(): void {
    this.nextAt = this.bodyAt = 0;
    this.stats.runs = this.stats.dives = this.stats.back = this.stats.bodies = 0;
  }

  update(o: Outpost): void {
    const { now, ctx, director } = o.w;
    if (now < this.nextAt || !o.soldiers.length || (o.isStealthMode && !o.stealth.lockdown)) return;
    this.nextAt = now + 0.15;
    const n = ctx.combat.listPlayerGrenades?.(this.frags) ?? 0;
    if (!n) return;
    for (const s of o.soldiers) {
      const e = s.e;
      if (!s.fighting || s.elite || s.squad.directed || s.silent || s.patient || s.scramble || s.throwKind ||
          s.orderLockUntil > now || s.injuries.concussed(now) || e.scriptedNpc || e.downed || e.stagger > 0 ||
          e.frozen > 0 || e.burning > 0 || e.maim.legs < 2 || e.entrance !== 'none') continue;
      let nearest = NOTICE ** 2;
      let danger = -1;
      for (let i = 0; i < n; i++) {
        const g = this.frags[i]!;
        const d2 = e.position.distanceToSquared(g.position);
        if (d2 >= nearest || g.speed > 10 || g.fuse <= 0.12 || Math.abs(g.position.y - e.position.y) > 2.5) continue;
        const ahead = (g.position.x - e.position.x) * Math.sin(e.yaw) + (g.position.z - e.position.z) * Math.cos(e.yaw);
        if (d2 > HEAR ** 2 && (ahead <= 0 || s.blind)) continue;
        if (!director.spendRay()) return;
        if (!director.clearLine(e.center, g.position)) continue;
        nearest = d2;
        danger = i;
      }
      if (danger < 0) continue;
      const g = this.frags[danger]!;
      if (livelySquads(o.w.ctx) && (this.fallOnIt(o, s, g, now) || this.sendBack(o, s, g, now) || this.dive(o, s, g))) continue;
      this.scatter(o, s, g.position, n);
    }
  }

  /** For the rest of them. It is over before he has finished saying it. */
  private fallOnIt(o: Outpost, s: Soldier, g: Frag, now: number): boolean {
    const f = FRAG.body;
    if (now < this.bodyAt || s.state !== 'steady' || !(s.isLeader || s.rank === 'veteran' || s.rank === 'elite') || g.speed > 4 || g.fuse < f.fuse[0] || g.fuse > f.fuse[1]
        || s.e.position.distanceToSquared(g.position) > f.reach ** 2) return false;
    let friends = 0;
    for (const m of o.soldiers) if (m !== s && m.fighting && m.e.position.distanceToSquared(g.position) < f.within ** 2) friends++;
    if (friends < f.friends || !chance(f.odds)) return false;
    const { ctx } = o.w;
    const at = g.position.clone();
    const fuse = ctx.combat.takePlayerGrenade?.(at, 0.6) ?? -1;
    if (fuse < 0) return false;
    this.bodyAt = now + f.rest;
    this.stats.bodies++;
    if (s.e.attack) finishAttack(s.e, o.w, true);
    o.comms.say('onGrenade', s, null, { force: true });
    o.w.enemies.knockdown(s.e, _p.subVectors(at, s.e.position).setY(0), 2);
    const { squad } = s;
    const uid = s.e.uid;
    o.comms.after(fuse, () => {
      if (s.e.uid === uid) at.copy(s.e.center).setY(at.y);
      // The player's grenade and the player's kill, with a man on top of it.
      ctx.combat.explode(at, { radius: f.radius, damage: f.damage, kind: 'grenade', source: 'grenade', team: 'player' });
      o.comms.after(1.3, () => {
        const saw = o.soldiers.filter(m => m !== s && m.fighting && !m.elite && m.e.position.distanceToSquared(at) < 144);
        for (const m of saw) o.nerve.steady(m, 22, 12);
        const voice = saw.find(m => m.squad === squad) ?? saw[0];
        if (voice) o.comms.say('gaveLife', voice);
      });
    });
    return true;
  }

  /** At his feet, with time to spare: back it goes. */
  private sendBack(o: Outpost, s: Soldier, g: Frag, now: number): boolean {
    const f = FRAG.back;
    if ((s.rank !== 'veteran' && s.rank !== 'elite') || s.state === 'panicked' || s.e.maim.arms < 2 || g.speed > f.speed || g.fuse < f.fuse || now < (this.backAt.get(s.squad) ?? 0)
        || s.e.position.distanceToSquared(g.position) > f.reach ** 2) return false;
    this.backAt.set(s.squad, now + f.rest * 0.3);
    if (!chance(f.odds)) return false;
    const { ctx, player, director } = o.w;
    _p.copy(s.e.center);
    _p.y += 0.55;
    let to = player.position;
    let near = Infinity;
    for (const c of o.crowd?.players() ?? []) {
      const d = c.player.alive ? c.player.position.distanceToSquared(g.position) : Infinity;
      if (d < near) {
        near = d;
        to = c.player.position;
      }
    }
    _q.copy(to);
    _q.y += 0.2;
    const reach = Math.hypot(_q.x - _p.x, _q.z - _p.z);
    if (reach < 5 || reach > 30) return false;
    for (let k = 0; k < 3; k++) {
      const flight = Math.min(1.4, Math.max(0.5, reach / 14)) + k * 0.3;
      const up = (_q.y - _p.y) / flight + 0.5 * GRAVITY * flight;
      let clear = true;
      _a.copy(_p);
      for (let i = 1; i <= 6 && clear; i++) {
        const t = (flight * i) / 6;
        _b.set(_p.x + ((_q.x - _p.x) * i) / 6, _p.y + up * t - 0.5 * GRAVITY * t * t, _p.z + ((_q.z - _p.z) * i) / 6);
        clear = director.clearLine(_a, _b);
        _a.copy(_b);
      }
      if (!clear) continue;
      const fuse = ctx.combat.takePlayerGrenade?.(g.position, 0.6) ?? -1;
      if (fuse < 0) return false;
      this.backAt.set(s.squad, now + f.rest);
      this.stats.back++;
      s.e.char.anim.play('throw', 1.3);
      // It arrives before it goes off: you have the usual warning, and may send it back again.
      const left = Math.max(flight + 0.45, fuse - 0.1);
      _q.set((_q.x - _p.x) / flight, up, (_q.z - _p.z) / flight);
      ctx.combat.spawnProjectile({
        origin: _p, velocity: _q, kind: 'grenade', team: 'enemy', damage: 0, source: 'frag', gravity: -GRAVITY, fuse: left, lifetime: left + 1,
        trail: 'none', shooter: s.e, thrower: s.e.uid, explosion: { radius: 6.5, damage: 62 * s.e.damageMul, kind: 'grenade', selfDamage: 1 },
      });
      ctx.audio.play('grenade_throw', { position: s.e.center, volume: 0.9, pitch: 1.1 });
      o.comms.say('frag', s);
      return true;
    }
    return false;
  }

  /** No time to run anywhere. */
  private dive(o: Outpost, s: Soldier, g: Frag): boolean {
    const f = FRAG.dive;
    const p = s.e.position;
    if (g.fuse > f.fuse || p.distanceToSquared(g.position) > f.near ** 2 || s.def.base || s.role === 'shield' || !chance(f.odds)) return false;
    const away = Math.atan2(p.x - g.position.x, p.z - g.position.z) + rand(-0.3, 0.3);
    _p.set(p.x + Math.sin(away) * 2.4, p.y, p.z + Math.cos(away) * 2.4);
    const { ctx, director } = o.w;
    if (!ctx.world.nav.nearest(_p, 0.8, _q) || Math.abs(_q.y - p.y) > 0.5) return false;
    if (!director.spendRay() || !director.clearLine(s.e.center, _q.setY(p.y + 0.9))) return false;
    if (s.e.attack) finishAttack(s.e, o.w, true);
    if (!o.w.enemies.knockdown(s.e, _p.sub(p).setY(0), f.speed)) return false;
    this.stats.dives++;
    return true;
  }

  private scatter(o: Outpost, s: Soldier, from: THREE.Vector3, count: number): void {
    const { ctx, director, now } = o.w;
    const p = s.e.position;
    const away = Math.atan2(p.x - from.x, p.z - from.z);
    // Split a pair. If the direct way out is blocked, try either side without running into another frag.
    const side = s.seat % 2 ? 1 : -1;
    for (const offset of ESCAPE_ANGLES) {
      const angle = away + side * offset;
      destination.set(p.x + Math.sin(angle) * RUN, p.y, p.z + Math.cos(angle) * RUN);
      if (!ctx.world.nav.nearest(destination, 1.5, destination) || Math.abs(destination.y - p.y) > 1 ||
          (s.e.combatBounds && !s.e.combatBounds.containsPoint(destination)) || ctx.world.objects.hazardAt(destination)) continue;
      if (destination.distanceToSquared(from) < p.distanceToSquared(from) + 6) continue;
      let unsafe = false;
      for (let i = 0; i < count; i++) {
        const other = this.frags[i]!.position;
        if (other !== from && destination.distanceToSquared(other) < 4 ** 2) unsafe = true;
      }
      if (unsafe) continue;
      if (!director.spendRay()) return;
      chest.copy(destination).y += 1;
      if (!director.clearLine(s.e.center, chest)) continue;
      s.attention.startledAt = now;
      o.order(s, destination, null, 2, 0, 2, 1.35);
      this.stats.runs++;
      // A burst slows movement. Break it only once there's a way out.
      if (s.e.attack) finishAttack(s.e, o.w, true);
      s.e.attackReadyAt = Math.max(s.e.attackReadyAt, now + 0.8);
      return;
    }
  }
}
