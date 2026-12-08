/**
 * Walling up on someone who matters: a boss, a Morale Officer, the Platoon Leader. A VIP Escort team takes whichever is
 * alive; a shield team nearby takes a boss or an officer with no escort. The shield stands between him and the player, the
 * shotguns beside him, the gun and medic behind, and anyone who comes close is met.
 */
import * as THREE from 'three';
import type { Soldier } from '../../soldier';
import { VIP } from './numbers';
import { goTo, leaveSpot } from './place';
import type { TeamBrain, Vip } from './state';
import type { Tac } from './tac';
import type { TeamAI } from './team';

const _v = new THREE.Vector3();
const _p = new THREE.Vector3();

/** The VIPs on the field, most important first. Rebuilt about once a second. */
export class Vips {
  readonly list: Vip[] = [];
  private readonly cache = new Map<number, Vip>();
  private at = 0;

  constructor(private readonly tac: Tac) {}

  reset(): void {
    this.list.length = 0;
    this.cache.clear();
    this.at = 0;
  }

  private soldierVip(s: Soldier, kind: 'officer' | 'leader' | 'boss'): Vip {
    const key = s.e.uid;
    let v = this.cache.get(key);
    if (!v) {
      v = { kind, key, big: false, at: out => out.copy(s.e.position), alive: () => s.e.alive && s.e.uid === key && s.fighting };
      this.cache.set(key, v);
    }
    return v;
  }

  private gather(): void {
    const tac = this.tac;
    const o = tac.o;
    const list = this.list;
    list.length = 0;
    const loop = o.waves?.overtime ? o.waves.overtimeLoop : null;
    const boss = loop?.provost?.boss;
    if (boss && boss.alive) {
      const key = boss.uid;
      let v = this.cache.get(key);
      if (!v) {
        v = { kind: 'boss', key, big: false, at: out => out.copy(boss.position), alive: () => boss.alive && boss.uid === key };
        this.cache.set(key, v);
      }
      list.push(v);
    }
    for (const frame of loop?.capturedFrames?.frames ?? []) {
      // Out of the mech and on foot, the pilot is the one to wall up on (and to keep from being captured).
      const rook = frame.rookEnemy;
      if (rook && rook.alive && frame.rookSoldier?.fighting) {
        list.push(this.soldierVip(frame.rookSoldier, 'boss'));
        continue;
      }
      if (!frame.alive) continue;
      const key = -1 - (loop!.capturedFrames.frames.indexOf(frame));
      let v = this.cache.get(key);
      if (!v) {
        v = { kind: 'boss', key, big: true, at: out => out.copy(frame.position), alive: () => frame.alive };
        this.cache.set(key, v);
      }
      list.push(v);
    }
    for (const s of o.soldiers) if (!s.elite && s.fighting && o.moraleOfficers?.isOfficer(s)) list.push(this.soldierVip(s, 'officer'));
    // Their own who matter as much: the Preacher and the Panoptic (elite/specialists.ts).
    for (const s of o.soldiers) if (s.fighting && (s.elite?.special === 'preacher' || s.elite?.special === 'panoptic')) list.push(this.soldierVip(s, 'officer'));
    const leader = o.overtimeActive ? o.platoon.leader : null;
    if (leader && leader.fighting && !leader.elite) list.push(this.soldierVip(leader, 'leader'));
  }

  /** Metres from the VIP to the player. */
  private threat(vip: Vip): number {
    vip.at(_v);
    // The nearest player to him, whoever that is in co-op.
    return this.tac.o.playerDistance(_v);
  }

  /** Hands each VIP to one team: an Escort Detail stays with him; a shield team only steps in while he is threatened. */
  update(brains: ReadonlyMap<number, TeamBrain>, now: number): void {
    if (now < this.at) return;
    this.at = now + VIP.every;
    this.gather();
    for (const b of brains.values()) {
      if (!b.vip) continue;
      const gone = !b.vip.alive() || !this.list.includes(b.vip);
      // A borrowed shield goes back to its own fight once the danger has passed.
      if (gone || (b.team.type !== 'escort' && (!b.shielded || this.threat(b.vip) > VIP.borrowUntil))) b.vip = null;
    }
    for (const vip of this.list) {
      let held = false;
      for (const b of brains.values()) if (b.vip === vip) held = true;
      if (held) continue;
      vip.at(_v);
      let best: TeamBrain | null = null;
      let bestScore = Infinity;
      for (const b of brains.values()) {
        if (b.vip && b.vip.kind === 'boss') continue;
        // One of their own (a Preacher, a Panoptic) is already inside their formation: it is for another team to wall him.
        if (b.team.members.some(m => m.e.uid === vip.key)) continue;
        const escort = b.team.type === 'escort';
        // The platoon leader gets the escort detail only; a boss or an officer may borrow a shield while he is in danger.
        if (!escort && (vip.kind === 'leader' || !b.shielded || this.threat(vip) > VIP.borrowAt)) continue;
        const anchor = b.anchor;
        if (!anchor || !anchor.fighting) continue;
        const d = anchor.e.position.distanceTo(_v);
        if (d > VIP.reach) continue;
        const score = d + (escort ? 0 : 100);
        if (score < bestScore) {
          bestScore = score;
          best = b;
        }
      }
      if (!best) continue;
      best.vip = vip;
      this.tac.stats.escorts++;
    }
  }
}

/** Places round the VIP: x to the side (relative to the line to the player), z toward the player. */
export function vipOrders(ai: TeamAI, b: TeamBrain, men: readonly Soldier[], now: number): void {
  const tac = ai.tac;
  const vip = b.vip!;
  vip.at(_v);
  let ux = b.threat.x - _v.x, uz = b.threat.z - _v.z;
  const ul = Math.hypot(ux, uz) || 1;
  ux /= ul;
  uz /= ul;
  const screen = vip.big ? VIP.frameScreen : VIP.screen;
  const ring = vip.big ? VIP.ring + 1.5 : VIP.ring;
  const rushed = ul <= VIP.intercept && b.seeing;
  const to = (s: Soldier, side: number, forward: number): void => {
    leaveSpot(s);
    if (goTo(tac, s, _v.x - uz * side + ux * forward, _v.y, _v.z + ux * side + uz * forward, 2)) return;
    if (!goTo(tac, s, _v.x + ux * Math.max(1.6, forward * 0.6), _v.y, _v.z + uz * Math.max(1.6, forward * 0.6), 2.5)) goTo(tac, s, _v.x, _v.y, _v.z, 3);
  };
  for (const s of men) {
    const t = s.elite!.tactics;
    const id = s.elite!.id;
    t.face = 'threat';
    t.urgency = 2;
    t.posture = 'stand';
    if (s === b.anchor) {
      to(s, 0, screen);
      t.fire = b.shielded ? 'free' : 'lane';
      continue;
    }
    if (rushed && (id === 'elite_gunner' || id === 'elite_smg') && s.elite!.special !== 'panoptic') {
      // Someone is on him: the close men go to meet it.
      _p.set(b.threat.x - ux * 3.5 - uz * t.side * 1.5, b.threat.y, b.threat.z - uz * 3.5 + ux * t.side * 1.5);
      leaveSpot(s);
      if (tac.snap(_p, 2)) {
        t.goal.copy(_p);
        t.hasGoal = true;
      }
      t.fire = 'free';
      continue;
    }
    if (t.kind === 'gun') {
      to(s, t.side * 3, -2.8);
      t.fire = 'lane';
      t.posture = 'crouch';
    } else if (id === 'elite_warden') {
      to(s, 0.8, -1.8);
      t.fire = 'lane';
      t.posture = 'crouch';
    } else if (t.kind === 'shelter') {
      to(s, t.side * ring, 0.6);
      t.fire = 'free';
    } else if (t.kind === 'perch') {
      ai.perch(b, s, t, now);
    } else {
      to(s, t.side * (ring + 2.5), 0);
      t.fire = 'free';
    }
  }
}
