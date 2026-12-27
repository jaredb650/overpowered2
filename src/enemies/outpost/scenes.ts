/**
 * What two men do together at one corner, and what a squad notices about the place it is in (docs/proposals/soldier-ai-2.md section 6).
 * The rest of the small things are in moments.ts.
 *
 *   corner pairs   A man with nothing good to hide behind joins a friend at the end of a tall wall: one on a knee at the edge, the other
 *                  over him, and they come out together (`pairs`). One grenade does for both of them
 *   the shut door  A stack finds its door shut: one man runs at it, shoulder first, and it goes in ahead of the grenade
 *   the cap        It has gone quiet and he knows about where you are. He pushes something up past the edge on the end of his gun and
 *                  waits. Shoot it, and his friends know where to look (`decoy`)
 *   the door       Men pulling back shut the door behind them, if there is one. And one you shut where they can hear it gets shot through
 *   the open door  You opened a door on your way through. Somebody who comes past later sees it, says so, and that is the way they go
 *   the blood      Hurt you badly and lose sight of you, and they follow the trail for a while. Patch yourself up and there is none
 *   no mercy       Shoot a man on his knees where they can see it, and nobody kneels to you for a while
 *
 * Host only, never in stealth mode, never Elites or the Commander's posted men.
 */
import { livelySquads } from '../../core/coop';
import * as THREE from 'three';
import { CLIP_HIT } from '../../characters/animation/postures';
import type { SwingDoor } from '../../core/contracts';
import { chance, rand } from '../../core/math';
import type { Enemy } from '../Enemy';
import type { CoverSpot } from './cover';
import type { Outpost } from './index';
import { soldierOf, type Soldier } from './soldier';
import type { Door, OutpostSquad } from './squad';
import { knows } from './wits';

export const SCENES = {
  /** Metres a man will go to share a corner, how far back along the wall the second one waits, and how far behind the first he stands to fire. */
  pairReach: 14,
  pairBack: 0.74,
  pairBehind: 0.56,
  /** The cap: seconds of quiet first, how near and far, seconds between, and how long the player has to fall for it. */
  capQuiet: [2.6, 16],
  capRange: [9, 42],
  capEvery: [34, 60],
  capSeconds: 2.5,
  /** Cosine of how near your sights must be to it when you fire. */
  capAim: 0.9965,
  /** A door you opened: how long it is news, and how near a man has to come to see it. */
  /** A door you shut: how far off it is heard, and how long they shoot at it. */
  doorHeard: 15,
  doorShot: 2.4,
  doorNews: 40,
  doorSeen: 11,
  /** Blood: below this share of your health, how old the trail they follow is, how near a man has to be to it, and for how long. */
  bloodBelow: 0.4,
  bloodLag: 2.2,
  bloodNear: 10,
  bloodFor: 14,
  /** Seconds nobody kneels to a man who shoots prisoners, and how near they have to be to see it. */
  noMercy: 45,
  noMercySeen: 24,
} as const;

interface OpenDoor { was: boolean; when: number; told: boolean; by: 'them' | null }
interface Mark { x: number; y: number; z: number; t: number }

const _wait = new THREE.Vector3();
const _edge = new THREE.Vector3();
const _to = new THREE.Vector3();
const _at = new THREE.Vector3();
const _v = new THREE.Vector3();
const flat = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

export class Scenes {
  readonly stats = { pairs: 0, barged: 0, caps: 0, capsShot: 0, doors: 0, doorsShut: 0, doorsShot: 0, blood: 0, noMercy: 0 };
  private slowAt = 0;
  private capAt = 0;
  private cap: { s: Soldier; uid: number; until: number } | null = null;
  private readonly doors = new Map<object, OpenDoor>();
  /** The man running at a shut door. */
  private ram: { s: Soldier; uid: number; door: SwingDoor; until: number } | null = null;
  /** Where a badly hurt player has been, newest last. */
  private readonly trail: Mark[] = [];
  private bloodSaidAt = 0;
  private noMercyUntil = -1;

  constructor(private readonly o: Outpost) {}

  reset(): void {
    this.slowAt = this.capAt = this.bloodSaidAt = 0;
    this.cap = null;
    this.ram = null;
    this.noMercyUntil = -1;
    this.doors.clear();
    this.trail.length = 0;
    for (const k of Object.keys(this.stats) as (keyof typeof this.stats)[]) this.stats[k] = 0;
  }

  /** Nobody gives himself up to a man he has just seen shoot somebody who did. */
  get merciless(): boolean {
    return this.o.w.now < this.noMercyUntil;
  }

  update(now: number): void {
    const { o } = this;
    if (o.isStealthMode) return;
    this.runAtDoor(now);
    if (now < this.slowAt) return;
    this.slowAt = now + 0.4;
    this.keepPairs();
    for (const q of o.squads) if (this.takesPart(q)) this.pairUp(q, now);
    this.holdUpCap(now);
    this.watchDoors(now);
    this.bleed(now);
  }

  private takesPart(q: OutpostSquad): boolean {
    return !q.directed && !q.eliteTeam && q.members.length > 0;
  }

  // -------------------------------------------------------------------------------------------
  // One corner, two men
  // -------------------------------------------------------------------------------------------

  private keepPairs(): void {
    for (const s of this.o.soldiers) {
      const m = s.corner2;
      if (!m) continue;
      const on = s.fighting && m.fighting && m.corner2 === s && s.squad === m.squad && s.spot && m.spot && !s.hasOrder && !m.hasOrder && s.state !== 'panicked' && m.state !== 'panicked'
        && (s.task === 'move' || m.task === 'move' || flat(s.e.position, m.e.position) < 3.2);
      if (!on) this.part(s);
      else if (s.cornerBack && s.task === 'hold' && m.task === 'hold' && m.wallSide !== 0) this.settle(s, m);
    }
  }

  /** Whoever stands nearer the edge is the one in front: pushed past each other on the way in, they would otherwise walk through one another. */
  private settle(back: Soldier, front: Soldier): void {
    if (!this.o.cover.corner(front.spot!, front.aim, front.wallSide, _wait, _edge)) return;
    if (flat(back.e.position, _edge) + 0.2 > flat(front.e.position, _edge)) return;
    back.cornerBack = false;
    front.cornerBack = true;
    // The place itself goes with the man in front.
    const { spot } = back;
    back.spot = front.spot;
    front.spot = spot;
    if (back.spot) back.spot.claimedBy = back.e.uid;
    if (front.spot) front.spot.claimedBy = front.e.uid;
  }

  /** They are not a pair any more. The one who came keeps nothing of the first man's place. */
  part(s: Soldier): void {
    for (const m of [s, s.corner2]) {
      if (!m) continue;
      const guest = m.cornerBack;
      m.corner2 = null;
      m.cornerBack = false;
      if (guest && m.spot && m.fighting) {
        m.leaveCover();
        m.squad.thinkAt = Math.min(m.squad.thinkAt, this.o.w.now + 0.2);
      }
    }
  }

  private pairUp(q: OutpostSquad, now: number): void {
    const { o } = this;
    if (now - q.seenAt > 9 || now < q.pairAt || !knows(q, 'pairs') || q.drill === 'rush' || q.goal === 'survive' || q.members.some(m => m.corner2)) return;
    // Now and then a man with a good place of his own goes over to his friend's all the same.
    const willing = chance(0.4);
    for (const a of q.members) {
      const spot = a.spot;
      if (!spot || a.corner2 || a.wallSide === 0 || a.task !== 'hold' || a.hasOrder || !a.fighting || a.elite || a.def.base || a.role === 'shield' || a.state === 'panicked'
          || a.lastMan || a.e.pressure > 0.5 || !o.cover.tallFrom(spot, q.threat)) continue;
      const b = this.partner(q, a, now, willing);
      if (!b || !o.cover.corner(spot, a.aim, a.wallSide, _wait, _edge)) continue;
      const d = flat(_edge, _wait) || 1;
      _to.set(_wait.x - ((_edge.x - _wait.x) / d) * SCENES.pairBack, _wait.y, _wait.z - ((_edge.z - _wait.z) / d) * SCENES.pairBack);
      // Room for him there: floor under his boots and nothing between the two of them.
      if (!o.w.ctx.world.nav.nearest(_to, 0.9, _v) || Math.abs(_v.y - _to.y) > 0.3) continue;
      if (!o.w.director.clearLine(_v.set(_wait.x, _wait.y + 1, _wait.z), _at.copy(_to).setY(_to.y + 1))) continue;
      // His own copy of the place, so that whoever leaves first does not hand it to a stranger.
      const share: CoverSpot = { ...spot, claimedBy: b.e.uid };
      o.order(b, _to, share, 2, 0, 1, 1.5);
      if (!b.hasOrder) continue;
      a.corner2 = b;
      b.corner2 = a;
      a.cornerBack = false;
      b.cornerBack = true;
      this.stats.pairs++;
      q.pairAt = now + rand(12, 22);
      if (a.e.pressure < 0.2) o.nerve.gesture(a, 'beckon', now);
      return;
    }
  }

  /** Somebody of the same squad with nothing much of his own, his friend first. */
  private partner(q: OutpostSquad, a: Soldier, now: number, willing: boolean): Soldier | null {
    const { o } = this;
    let best: Soldier | null = null;
    let least: number = SCENES.pairReach;
    for (const b of q.members) {
      if (b === a || b.corner2 || !o.moments.free(b, now) || b.task !== 'hold' || b.hasOrder || b.def.base || b.role === 'shield' || b.role === 'marksman'
          || now - b.orderAt < 1.5 || b.e.pressure > 0.6 || Math.abs(b.e.position.y - a.e.position.y) > 0.6) continue;
      if (!willing && b.spot && o.cover.protectedFrom(b.spot, q.threat) && b.canShoot) continue;
      const d = flat(b.e.position, a.e.position) - (b === a.buddy ? 3 : 0);
      if (d < least) {
        least = d;
        best = b;
      }
    }
    return best;
  }

  // -------------------------------------------------------------------------------------------
  // The shut door
  // -------------------------------------------------------------------------------------------

  /** A stack is ready at `door`. If there is a leaf in it and it is shut, somebody goes and opens it with his shoulder. */
  barge(q: OutpostSquad, door: Door, into: number): boolean {
    const { o } = this;
    const list = o.w.ctx.world?.objects?.doors?.doors;
    if (!list?.length || this.ram || !livelySquads(o.w.ctx)) return false;
    let first: Soldier | null = null;
    let least = 6;
    for (const s of q.members) {
      if (!s.fighting || s.elite || s.role === 'shield' || s.task !== 'hold' || s.throwKind || s.e.maim.arms === 0 || s.e.maim.legs < 2) continue;
      const d = flat(s.e.position, door);
      if (d < least) {
        least = d;
        first = s;
      }
    }
    if (!first) return false;
    const y = first.e.position.y;
    const real = list.find(d => d.target === 0 && d.make !== 'lift' && d.make !== 'hatch' && Math.abs(d.floor - y) < 1 && flat(d.center, door) < 1.2 && d.leaves.some(l => l.count > 0));
    if (!real) return false;
    o.order(first, _to.set(door.x - door.dx * into * 0.95, y, door.z - door.dz * into * 0.95), null, 2, 0, 1, 1.6);
    if (!first.hasOrder) return false;
    this.ram = { s: first, uid: first.e.uid, door: real, until: o.w.now + 2 };
    return true;
  }

  private runAtDoor(now: number): void {
    const r = this.ram;
    if (!r) return;
    const { s, door } = r;
    if (now > r.until || s.e.uid !== r.uid || !s.fighting || !s.e.alive || door.target !== 0) {
      this.ram = null;
      return;
    }
    if (flat(s.e.position, door.center) > 1.55) return;
    this.ram = null;
    this.stats.barged++;
    this.o.w.ctx.world.objects.doors!.force(door, s.e.position);
    const uid = s.e.uid;
    this.o.comms.after(CLIP_HIT.barge * 0.2, () => { if (s.e.uid === uid && s.fighting) this.o.nerve.gesture(s, 'barge'); });
  }

  // -------------------------------------------------------------------------------------------
  // The cap
  // -------------------------------------------------------------------------------------------

  private holdUpCap(now: number): void {
    const { o } = this;
    if (this.cap && now > this.cap.until) this.cap = null;
    if (this.cap || now < this.capAt) return;
    for (const q of o.squads) {
      const quiet = now - q.seenAt;
      if (!this.takesPart(q) || q.fighters() < 2 || quiet < SCENES.capQuiet[0] || quiet > SCENES.capQuiet[1] || !knows(q, 'decoy') || q.goal === 'survive') continue;
      for (const s of q.members) {
        if (!o.moments.free(s, now) || s.task !== 'hold' || s.hasOrder || !s.spot || s.stage !== 'hide' || s.corner2 || s.gesture || s.def.base || s.e.pressure > 0.1) continue;
        const d = flat(s.e.position, q.threat);
        if (d < SCENES.capRange[0] || d > SCENES.capRange[1] || !o.cover.protectedFrom(s.spot, q.threat)) continue;
        if (!o.nerve.gesture(s, 'capUp', now)) continue;
        this.capAt = now + rand(SCENES.capEvery[0], SCENES.capEvery[1]);
        this.cap = { s, uid: s.e.uid, until: now + SCENES.capSeconds + 0.6 };
        s.nextPeekAt = Math.max(s.nextPeekAt, now + SCENES.capSeconds + 0.9);
        this.stats.caps++;
        o.comms.say('capBait', s, null, { noQueue: true });
        return;
      }
    }
    this.capAt = now + 2;
  }

  /** Did he just shoot at the thing on the end of the gun? Then everybody looks where that came from. */
  onFired(): void {
    const c = this.cap;
    if (!c) return;
    const { o } = this;
    const now = o.w.now;
    const { s } = c;
    if (now > c.until || s.e.uid !== c.uid || !s.e.alive || s.gesture !== 'capUp') return;
    const p = o.w.ctx.player;
    _v.copy(s.e.center);
    _v.y += 0.75;
    _v.sub(p.eye).normalize();
    if (_v.dot(p.forward) < SCENES.capAim) return;
    this.cap = null;
    this.stats.capsShot++;
    s.e.char.anim.flinch?.(3, _v, 0.4);
    const q = s.squad;
    q.report(s, p.eye, false);
    q.opening(1.6);
    for (const m of q.members) {
      if (m === s || !m.fighting || m.task !== 'hold' || m.state === 'panicked') continue;
      m.nextPeekAt = Math.min(m.nextPeekAt, now + rand(0.05, 0.35));
      m.alertUntil = Math.max(m.alertUntil, now + 4);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Doors
  // -------------------------------------------------------------------------------------------

  private watchDoors(now: number): void {
    const { o } = this;
    const list = o.w.ctx.world?.objects?.doors?.doors;
    if (!list?.length) return;
    const crowd = o.crowd?.players();
    for (const d of list) {
      const open = d.leaves.some(l => !l.whole || Math.abs(l.angle) > 0.6);
      let k = this.doors.get(d);
      if (!k) {
        this.doors.set(d, k = { was: open, when: -99, told: true, by: null });
        continue;
      }
      if (open !== k.was) {
        k.was = open;
        // His doing, not one of theirs.
        const near = crowd ? crowd.some(c => c.player.alive && c.player.position.distanceToSquared(d.center) < 20) : o.w.ctx.player.position.distanceToSquared(d.center) < 20;
        k.told = !(open && near);
        k.when = now;
        if (!open && near && k.by !== 'them') this.heardShut(d, now);
        k.by = null;
      }
      if (open) this.shutBehind(d, k);
      if (k.told || now - k.when < 2.5) continue;
      if (now - k.when > SCENES.doorNews) {
        k.told = true;
        continue;
      }
      for (const q of o.squads) {
        if (!this.takesPart(q) || q.inContact || now - q.knownAt < 4) continue;
        const s = q.members.find(m => m.fighting && !m.silent && m.state !== 'panicked' && Math.abs(m.e.position.y - d.floor) < 1.6 && flat(m.e.position, d.center) < SCENES.doorSeen
          && o.w.director.clearLine(m.e.center, d.center));
        if (!s) continue;
        k.told = true;
        this.stats.doors++;
        s.attention.attend('voice', d.center, now);
        o.nerve.gesture(s, 'handGo', now);
        o.comms.say('doorWas', s);
        // Through it, then: on the side of it that he is not on.
        const side = (s.e.position.x - d.center.x) * d.normal.x + (s.e.position.z - d.center.z) * d.normal.z > 0 ? -1 : 1;
        _to.set(d.center.x + d.normal.x * side * 3.5, d.floor + 1, d.center.z + d.normal.z * side * 3.5);
        q.adopt(_to, now);
        break;
      }
    }
  }

  /** A squad on its way out, all of it through and nobody else coming: the last of them pulls it to. */
  private shutBehind(d: SwingDoor, k: OpenDoor): void {
    const { o } = this;
    if (d.target === 2 || d.make === 'lift' || d.make === 'hatch') return;
    for (const q of o.squads) {
      if (!this.takesPart(q) || (q.goal !== 'survive' && q.goal !== 'recover')) continue;
      const side = (p: { x: number; z: number }): number => (p.x - d.center.x) * d.normal.x + (p.z - d.center.z) * d.normal.z;
      const his = side(q.threat);
      if (Math.abs(his) < 1.5 || Math.abs(q.threat.y - 1 - d.floor) > 2) continue;
      let last: Soldier | null = null;
      let near = false;
      for (const s of o.soldiers) {
        if (!s.e.alive || Math.abs(s.e.position.y - d.floor) > 1.6) continue;
        const away = side(s.e.position) * his < 0;
        const at = flat(s.e.position, d.center);
        // One of theirs still on his side of it, or standing in it.
        if (at < 1.35 || (s.squad === q && s.fighting && !away && at < 14)) near = true;
        if (s.squad === q && s.fighting && away && at >= 1.35 && at < 3.4 && s.e.maim.arms > 0) last = s;
      }
      if (near || !last) continue;
      k.by = 'them';
      this.stats.doorsShut++;
      o.w.ctx.world.objects.doors!.shut(d);
      return;
    }
  }

  /** You shut a door in their hearing. They know where a man who has just shut a door is standing. */
  private heardShut(d: SwingDoor, now: number): void {
    const { o } = this;
    const p = o.w.ctx.player.position;
    let shot = false;
    for (const q of o.squads) {
      if (!this.takesPart(q) || q.inContact || !knows(q, 'habits')) continue;
      const ear = q.members.filter(m => m.fighting && !m.silent && m.state !== 'panicked' && flat(m.e.position, d.center) < SCENES.doorHeard && Math.abs(m.e.position.y - d.floor) < 1.6);
      if (ear.length === 0) continue;
      _to.set(d.center.x + (p.x - d.center.x) * 0.6, d.floor + 1.1, d.center.z + (p.z - d.center.z) * 0.6);
      q.adopt(_to, now);
      q.fireThrough(now, SCENES.doorShot);
      for (const m of ear) if (m.task === 'hold') m.nextPeekAt = Math.min(m.nextPeekAt, now + rand(0.1, 0.4));
      shot = true;
    }
    if (shot) this.stats.doorsShot++;
  }

  // -------------------------------------------------------------------------------------------
  // Blood
  // -------------------------------------------------------------------------------------------

  private bleed(now: number): void {
    const { o } = this;
    const p = o.w.ctx.player;
    const last = this.trail[this.trail.length - 1];
    if (p.alive && p.maxHealth > 0 && p.health < p.maxHealth * SCENES.bloodBelow) {
      if (!last || flat(last, p.position) > 1.2) {
        if (this.trail.length > 24) this.trail.shift();
        this.trail.push({ x: p.position.x, y: p.position.y, z: p.position.z, t: now });
      } else last.t = now;
    }
    while (this.trail.length > 0 && now - this.trail[0]!.t > SCENES.bloodFor) this.trail.shift();
    if (this.trail.length < 2) return;
    for (const q of o.squads) {
      if (!this.takesPart(q) || q.inContact || now - q.seenAt < 2 || now - q.seenAt > SCENES.bloodFor + 6 || q.goal === 'survive') continue;
      // The freshest of it that a man of theirs has come to, and the next bit of it from there.
      let at = -1;
      for (let i = this.trail.length - 1; i >= 0 && at < 0; i--) {
        const m = this.trail[i]!;
        if (now - m.t < SCENES.bloodLag) continue;
        if (q.members.some(s => s.fighting && s.state !== 'panicked' && Math.abs(s.e.position.y - m.y) < 1.6 && flat(s.e.position, m) < SCENES.bloodNear)) at = i;
      }
      if (at < 0) continue;
      const next = this.trail[Math.min(this.trail.length - 1, at + 2)]!;
      if (now - next.t < SCENES.bloodLag * 0.5 && at + 2 < this.trail.length) continue;
      if (flat(next, q.threat) < 1.5) continue;
      this.stats.blood++;
      q.adopt(_to.set(next.x, next.y + 1, next.z), now);
      if (now < this.bloodSaidAt) continue;
      const s = q.members.find(m => m.fighting && m.state === 'steady' && flat(m.e.position, next) < 16) ?? null;
      if (s && o.comms.say('bloodTrail', s) > 0) this.bloodSaidAt = now + 26;
    }
  }

  // -------------------------------------------------------------------------------------------
  // No mercy
  // -------------------------------------------------------------------------------------------

  /** A man who had given up has been killed, and not by his own side. */
  onSurrenderedKilled(dead: Enemy): void {
    const { o } = this;
    if (o.isStealthMode) return;
    const now = o.w.now;
    let voice: Soldier | null = null;
    let second: Soldier | null = null;
    let saw = 0;
    for (const s of o.soldiers) {
      if (s.elite || !s.e.alive || s.e === dead || s.downed || s.e.position.distanceToSquared(dead.position) > SCENES.noMercySeen ** 2 || !o.w.director.clearLine(s.e.center, dead.center)) continue;
      saw++;
      if (!s.fighting) continue;
      // Nothing to gain by stopping. The steady ones are angry, and the others have nowhere to go.
      o.nerve.steady(s, s.state === 'steady' ? 8 : 14, 8, now);
      if (!voice) voice = s;
      else if (!second && s.voice !== voice.voice) second = s;
    }
    if (saw === 0) return;
    this.noMercyUntil = now + SCENES.noMercy;
    this.stats.noMercy++;
    if (!voice) return;
    const a = voice, b = second;
    const uid = a.e.uid, other = b?.e.uid;
    o.comms.after(0.7, () => { if (a.e.uid === uid && a.fighting && a.e.alive) o.comms.say('prisonerShot', a); });
    if (b && chance(0.6)) o.comms.after(3.1, () => { if (b.e.uid === other && b.fighting && b.e.alive) o.comms.say('prisonerShot', b); });
  }
}

/** The second man of a pair, for `behaviours.ts`: where he waits and where he stands to fire, given the first man's places. */
export function overHim(s: Soldier, wait: THREE.Vector3, edge: THREE.Vector3, firing: boolean): void {
  if (!s.cornerBack || !s.corner2 || soldierOf(s.corner2.e) !== s.corner2) return;
  const dx = edge.x - wait.x, dz = edge.z - wait.z;
  const d = Math.hypot(dx, dz) || 1;
  if (firing) {
    // Behind the man on his knee, away from what they are both shooting at.
    const ax = s.aim.x - edge.x, az = s.aim.z - edge.z;
    const al = Math.hypot(ax, az) || 1;
    edge.x += (dx / d) * 0.1 - (ax / al) * SCENES.pairBehind;
    edge.z += (dz / d) * 0.1 - (az / al) * SCENES.pairBehind;
  } else {
    wait.x -= (dx / d) * SCENES.pairBack;
    wait.z -= (dz / d) * SCENES.pairBack;
  }
}
