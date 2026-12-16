import * as THREE from 'three';
import { finishAttack } from '../brain';
import type { Outpost } from './index';
import type { Soldier } from './soldier';

const NOTICE = 7;
const HEAR = 3;
const RUN = 5;
const ESCAPE_ANGLES = [0.24, -0.95, 0.95];
const destination = new THREE.Vector3();
const chest = new THREE.Vector3();

/** Ordinary soldiers scatter from a nearby player frag. Elites have their own response in tac/adapt. */
export class GrenadeResponse {
  private readonly frags = Array.from({ length: 6 }, () => ({ position: new THREE.Vector3(), fuse: 0, speed: 0 }));
  private nextAt = 0;

  reset(): void {
    this.nextAt = 0;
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
      if (danger >= 0) this.scatter(o, s, this.frags[danger]!.position, n);
    }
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
      // A burst slows movement. Break it only once there's a way out.
      if (s.e.attack) finishAttack(s.e, o.w, true);
      s.e.attackReadyAt = Math.max(s.e.attackReadyAt, now + 0.8);
      return;
    }
  }
}
