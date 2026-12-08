/**
 * One Elite team's brain (docs/notes/elite-tactics.md). A few times a second: where the player is (only what a man of the
 * team can see, or the radio last had), who leads, what phase the team is in, and where each man should be. The body walks
 * there (move.ts); rooms are rooms.ts, the wall round someone vips.ts, habits adapt.ts and lines of fire lanes.ts.
 */
import * as THREE from 'three';
import type { Soldier } from '../../soldier';
import type { EliteLine } from '../plan';
import { crossesBox, slotAt, sideOf, turnBy, turnFlat, type Flat } from './geometry';
import { assignJobs, pickAnchor, rosterKey } from './jobs';
import { keepLanesClear, readLanes } from './lanes';
import { ENTRY, FORM, HUNT, LOSS } from './numbers';
import { goCover, goTo, leaveSpot, wantCover } from './place';
import { faceDoor, roomStep, rooms } from './rooms';
import { onJob, type Phase, type TacticsState, type TeamBrain } from './state';
import type { Tac } from './tac';
import { vipOrders } from './vip';
import { hideOrders, sniperTricks, verticalWatch, shieldAngle } from './adapt';

const SPRINT = 6;
const DEG = Math.PI / 180;
/** Behind a shield, a second row for a big team (the breach team's five). */
const SECOND_ROW: readonly Flat[] = [{ x: -0.75, z: -3.55 }, { x: 0.75, z: -3.55 }];

const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _chest = new THREE.Vector3();
const _flat: Flat = { x: 0, z: 0 };
const _turned: Flat = { x: 0, z: 0 };
const _want = wantCover();

export class TeamAI {
  /** The living, fighting men of the team being thought about. Rebuilt each think. */
  readonly men: Soldier[] = [];

  constructor(readonly tac: Tac) {}

  think(b: TeamBrain, dt: number, now: number): void {
    const tac = this.tac;
    const o = tac.o;
    const squad = b.team.squad;
    const men = this.men;
    men.length = 0;
    // A shield is the team's wall even while its man is covering a casualty: they form on him still.
    let bearer: Soldier | null = null;
    for (const s of b.team.members) {
      if (!s.elite || !s.fighting || !s.e.alive) continue;
      if (!bearer && s.elite.id === 'elite_riot' && s.e.shield) bearer = s;
      else if (onJob(s)) continue;
      men.push(s);
    }
    if (men.length === 0) return;

    // Whom the squad fights (co-op: each squad plans against its own player).
    const fought = o.quarryOf(squad);
    if (fought) tac.w.enemies.focus(fought);

    const had = b.shielded;
    b.shielded = bearer !== null;
    if (b.shielded) b.hadShield = true;
    const anchor = pickAnchor(men, bearer, b.anchor, squad.leader);
    if (anchor !== b.anchor) {
      b.anchor = anchor;
      b.trail.clear();
    }
    b.trail.push(anchor.e.position.x, anchor.e.position.y, anchor.e.position.z);

    this.look(b, men, now);

    if (had && !b.shielded) this.shieldLost(b, now);
    const key = rosterKey(men, b.shielded);
    if (key !== b.roster) {
      if (b.roster >= 0) this.recount(b, men);
      b.roster = key;
      assignJobs(men, anchor, bearer, b.hadShield && !b.shielded);
    }

    // The way the formation faces, turned no faster than the shield itself can.
    turnFlat(b.fwd, b.threat.x - anchor.e.position.x, b.threat.z - anchor.e.position.z, FORM.turn * dt);

    const dist = Math.hypot(b.threat.x - anchor.e.position.x, b.threat.z - anchor.e.position.z);
    const phase = this.choose(b, anchor, dist, now);
    if (phase !== b.phase) this.enter(b, phase, now);
    // A room's door sets the way the formation faces while they stack on it.
    if (b.phase === 'stack' || b.phase === 'throw') faceDoor(b);

    for (const s of men) {
      const t = s.elite!.tactics;
      t.weave = 0;
      t.speed = 0;
      t.watch.set(b.threat.x, b.threat.y + 1.2, b.threat.z);
    }

    if (squad.knownAt < 0) this.waitOrders(b, men);
    else {
      switch (b.phase) {
        case 'hide': hideOrders(tac, men, now); break;
        case 'vip': vipOrders(this, b, men, now); break;
        case 'scatter': this.scatterOrders(b, men, now); break;
        case 'hunt': this.huntOrders(b, men, dist, now); break;
        default:
          for (const s of men) this.order(b, s, dist, now);
      }
      if (b.phase === 'stack' || b.phase === 'throw' || b.phase === 'entry') rooms(this, b, men, now);
    }

    if (tac.has('sniper')) sniperTricks(tac, b, men, dist, now);
    if (tac.has('vertical')) verticalWatch(tac, b, men);
    if (b.shielded && tac.has('shield')) shieldAngle(tac, b, anchor, now);

    readLanes(tac, b, men, now);
    keepLanesClear(tac, b, men);
    if (fought) tac.w.enemies.focus(null);
  }

  /** What the team knows: seen by any of them, else the squad's last word. */
  private look(b: TeamBrain, men: readonly Soldier[], now: number): void {
    const squad = b.team.squad;
    let seeing = false;
    for (const s of men) if (s.sees) seeing = true;
    b.seeing = seeing;
    const player = this.tac.w.player;
    if (seeing) {
      b.seenAt = now;
      b.threat.copy(player.position);
      const v = player.velocity;
      const speed = Math.hypot(v.x, v.z);
      if (speed > 2) b.lastDir.set(v.x / speed, 0, v.z / speed);
    } else if (squad.knownAt >= 0) {
      _p.copy(squad.threat);
      if (this.tac.snap(_p, 4)) b.threat.copy(_p);
      else b.threat.copy(squad.threat);
    }
  }

  private recount(b: TeamBrain, men: readonly Soldier[]): void {
    let flankers = 0;
    // (A specialist built on the Rifleman is no flanker.)
    for (const s of b.team.members) if (s.elite && s.elite.id === 'elite_trooper' && !s.elite.special && s.fighting) flankers++;
    const sent = b.team.type === 'phalanx' || b.team.type === 'blitz' || b.team.type === 'hammer' ? 1 : 0;
    b.lostFlankers = Math.max(0, sent - flankers);
    if (men.length > 0) this.say(b, 'comradeDown');
  }

  private shieldLost(b: TeamBrain, now: number): void {
    this.tac.stats.scatters++;
    b.boundGroup = 0;
    b.boundAt = now + LOSS.scatter;
    this.enter(b, 'scatter', now);
    this.say(b, 'shieldDown', true);
    for (const s of this.men) {
      const t = s.elite!.tactics;
      t.planAt = 0;
    }
  }

  private choose(b: TeamBrain, anchor: Soldier, dist: number, now: number): Phase {
    const tac = this.tac;
    const squad = b.team.squad;
    const known = squad.knownAt >= 0 && now - squad.knownAt < HUNT.memory;
    if (b.phase === 'scatter' && now - b.phaseAt < LOSS.scatter) return 'scatter';
    if (tac.has('air') && now < tac.airUntil) return 'hide';
    if (b.vip) return 'vip';
    if (!known) return b.hadShield && !b.shielded ? 'bound' : 'form';
    const room = this.roomPhase(b, anchor, dist, now);
    if (room) return room;
    if (b.shielded) {
      const fanAt = tac.has('melee') ? FORM.fanAtMelee : FORM.fanAt;
      const level = Math.abs(b.threat.y - anchor.e.position.y) < 3;
      if (b.phase === 'fan') {
        if (dist <= FORM.fanClose && now - b.seenAt < FORM.fanLost && level) return 'fan';
        tac.stats.reforms++;
      } else if (b.seeing && dist <= fanAt && level) return 'fan';
    }
    if (!b.seeing && now - b.seenAt > HUNT.lost && b.seenAt > 0) return 'hunt';
    return b.hadShield && !b.shielded ? 'bound' : 'form';
  }

  /** The room phases carry on by themselves once started; rooms.ts moves them along. */
  private roomPhase(b: TeamBrain, anchor: Soldier, dist: number, now: number): Phase | null {
    if (b.phase === 'stack' || b.phase === 'throw' || b.phase === 'entry') {
      const next = roomStep(this, b, anchor, dist, now);
      if (next) return next;
      b.nextEntryAt = now + 2;
      b.team.squad.eliteEntry = false;
      return null;
    }
    const o = this.tac.o;
    // Seen by us, or told on the radio: either is enough to go in after him. Waiting at his door for a look is not.
    const heard = Math.max(b.seenAt, b.team.squad.knownAt);
    if (!o.platoon.graph.built || now < b.nextEntryAt || now - heard > ENTRY.knownFor || b.phase === 'fan') return null;
    const room = o.platoon.graph.roomAt(b.threat);
    if (!room || !room.isIndoorRoom || room.exits.length === 0) return null;
    if (room.bounds.containsPoint(anchor.e.position)) return null;
    const exit = o.platoon.graph.nearestExitOf(room, anchor.e.position, ENTRY.stackReach);
    if (!exit || Math.abs(exit.outsidePoint.y - anchor.e.position.y) > 3) return null;
    b.door = exit;
    b.roomId = room.id;
    return 'stack';
  }

  enter(b: TeamBrain, phase: Phase, now: number): void {
    const from = b.phase;
    b.phase = phase;
    b.phaseAt = now;
    if (phase !== 'stack' && phase !== 'throw' && phase !== 'entry') b.thrower = null;
    // Only a team breaking out or going in may cross into his room; every other phase shuts the way again.
    b.team.squad.eliteEntry = phase === 'fan' || phase === 'entry';
    if (phase === 'fan') {
      this.tac.stats.fans++;
      for (const s of this.men) s.elite!.tactics.flared = false;
      this.say(b, 'fanOut', true);
    } else if (from === 'fan') {
      for (const s of this.men) s.elite!.tactics.flared = false;
    }
    if (phase === 'form' && (from === 'fan' || from === 'hunt' || from === 'entry')) this.say(b, 'formationHold');
    if (phase === 'form' && b.seeing) this.say(b, 'formationHold');
    if (phase === 'hunt') {
      b.huntAt = 0;
      this.say(b, 'cutOff');
    }
    if (phase === 'vip') this.say(b, 'vipEscort', true);
    if (phase === 'hide') {
      this.tac.stats.hides++;
      for (const s of this.men) s.elite!.tactics.planAt = 0;
    }
    if (phase === 'stack') {
      b.entryUntil = now + 14;
      b.door2 = null;
      b.thrower = null;
      b.thrownAt = -99;
      this.say(b, 'order', true);
    }
  }

  say(b: TeamBrain, key: EliteLine, force = false): void {
    const speaker = b.anchor && b.anchor.fighting ? b.anchor : this.men[0] ?? null;
    const leader = b.team.squad.leader;
    this.tac.host.say(leader && leader.fighting && leader.elite ? leader : speaker, key, force);
  }

  // ---------------------------------------------------------------------------------------------------------------------
  // Orders, by job
  // ---------------------------------------------------------------------------------------------------------------------

  order(b: TeamBrain, s: Soldier, dist: number, now: number): void {
    const t = s.elite!.tactics;
    switch (t.kind) {
      case 'point': this.point(b, s, t, dist, now); break;
      case 'shelter': this.shelter(b, s, t, dist, now); break;
      case 'gun': this.gun(b, s, t, now); break;
      case 'flank': this.flank(b, s, t, dist, now); break;
      case 'rear': this.rear(b, s, t, now); break;
      case 'perch': this.perch(b, s, t, now); break;
      case 'medic': this.medic(b, s, t); break;
      case 'bound': this.bound(b, s, t, now); break;
      default: break;
    }
  }

  /** Nothing known yet: stand in formation about the anchor. */
  private waitOrders(b: TeamBrain, men: readonly Soldier[]): void {
    const a = b.anchor!;
    for (const s of men) {
      const t = s.elite!.tactics;
      t.fire = 'hold';
      t.face = 'move';
      if (s === a) {
        t.hasGoal = false;
        continue;
      }
      const k = (s.seat - 1) % 5;
      slotAt(a.e.position.x, a.e.position.z, b.fwd.x, b.fwd.z, (k - 2) * 1.1, -2, _flat);
      goTo(this.tac, s, _flat.x, a.e.position.y, _flat.z, 2);
    }
  }

  /** The anchor. A shield walks him down at a pace the men behind can keep; a heavy gun finds its lane and holds it. */
  point(b: TeamBrain, s: Soldier, t: TacticsState, dist: number, now: number): void {
    const p = s.e.position;
    t.posture = 'stand';
    t.face = 'threat';
    if (b.shielded && s.e.shield) {
      t.fire = 'free';
      if (b.seeing && dist <= FORM.plant && Math.abs(b.threat.y - p.y) < 2) {
        t.hasGoal = false;
        return;
      }
      t.goal.copy(b.threat);
      t.hasGoal = true;
      let speed: number = dist > FORM.approach ? FORM.bearerMarch : FORM.bearerPace;
      if (b.phase === 'fan') speed = FORM.bearerPace;
      else if (this.lagging(b, s)) speed = 0.8;
      t.speed = speed;
      return;
    }
    // No shield: the anvil. In range with a line, he stops and shoots; else he closes.
    t.fire = 'lane';
    t.posture = s.elite!.id === 'elite_brute' ? 'stand' : 'crouch';
    if (b.seeing && dist <= s.def.far * (this.tac.has('sniper') ? 1.3 : 1) && Math.abs(b.threat.y - p.y) < 6) {
      t.hasGoal = false;
      return;
    }
    if (b.seeing || now - b.seenAt > 0.8) {
      t.goal.copy(b.threat);
      t.hasGoal = true;
      t.speed = s.e.def.speed * 0.85;
    }
  }

  /** A man behind the shield has fallen back: the bearer waits for him. */
  private lagging(b: TeamBrain, bearer: Soldier): boolean {
    for (const s of this.men) {
      const t = s.elite!.tactics;
      if (s === bearer || t.kind !== 'shelter' || t.index > 2) continue;
      if (s.e.position.distanceTo(bearer.e.position) > FORM.waitFor && s.e.position.distanceTo(bearer.e.position) < 14) return true;
    }
    return false;
  }

  /** Tucked in behind the shield, or in file through a door; broken out when the team fans. */
  shelter(b: TeamBrain, s: Soldier, t: TacticsState, dist: number, now: number): void {
    const id = s.elite!.id;
    const medic = id === 'elite_warden';
    if (!medic && (b.phase === 'fan' || (t.rushUntil > now && dist < 17 && b.seeing))) {
      this.breakOut(b, s, t);
      return;
    }
    const a = b.anchor!;
    const ap = a.e.position;
    const tac = this.tac;
    const table = tac.has('shield') ? FORM.shelterStagger : tac.has('explosive') ? FORM.shelterSpread : FORM.shelter;
    const slot = t.index < 3 ? table[t.index]! : SECOND_ROW[(t.index - 3) % SECOND_ROW.length]!;
    // The bearer's wings folded: the way is narrow, and they file after him.
    const narrow = (a.e.eliteBody?.foldWant ?? 0) > 0;
    let placed = false;
    if (!narrow) {
      slotAt(ap.x, ap.z, b.fwd.x, b.fwd.z, slot.x, slot.z, _flat);
      // Lead him: aim where the slot will be half a second on, or a walking shield leaves them behind.
      _p.set(_flat.x + a.e.velocity.x * 0.55, ap.y, _flat.z + a.e.velocity.z * 0.55);
      if (tac.snap(_p, 0.8) && tac.clearWalk(ap, _p)) placed = true;
    }
    if (!placed) {
      const back = t.index < 3 ? FORM.file[t.index]! : FORM.file[2]! + (t.index - 2) * 1.05;
      if (!b.trail.at(ap.x, ap.y, ap.z, back, _p)) slotAt(ap.x, ap.z, b.fwd.x, b.fwd.z, 0, -back, _flat), _p.set(_flat.x, ap.y, _flat.z);
      if (!tac.snap(_p, 1.2)) _p.copy(ap);
    }
    leaveSpot(s);
    t.goal.copy(_p);
    t.hasGoal = true;
    const left = Math.hypot(_p.x - s.e.position.x, _p.z - s.e.position.z);
    const lead = Math.hypot(a.e.velocity.x, a.e.velocity.z);
    // Walking eases off near the goal (movement.ts): made up for here, or a moving shield leaves him behind.
    const ease = Math.max(0.35, Math.min(1, left / 1.5));
    t.speed = left > 1.2 ? SPRINT : Math.min(SPRINT, (Math.max(lead, 1.2) + left * 1.4) / ease);
    t.face = 'threat';
    t.posture = 'crouch';
    // Shotguns and the flamer keep their weapons down until close; the SMG and medic pick at him through the gap.
    t.fire = id === 'elite_gunner' || id === 'elite_flamer' ? (dist <= FORM.fanAt ? 'lane' : 'hold') : 'lane';
  }

  /** Out from behind the shield, both sides, flat out: wide first, then in on him from two angles. */
  private breakOut(b: TeamBrain, s: Soldier, t: TacticsState): void {
    const a = b.anchor!;
    const ap = a.e.position;
    const p = s.e.position;
    const tac = this.tac;
    // Whichever side of the shield he is already on, so nobody crosses over.
    if (t.index === 2 || t.index > 3) t.side = sideOf(ap.x, ap.z, b.fwd.x, b.fwd.z, p.x, p.z) >= 0 ? 1 : -1;
    const wide = t.index >= 2 ? 1.5 : 1;
    const side = t.side;
    leaveSpot(s);
    t.fire = 'free';
    t.face = 'threat';
    t.posture = 'stand';
    t.urgency = 2;
    t.speed = 0;
    const toHim = Math.hypot(b.threat.x - p.x, b.threat.z - p.z);
    if (!t.flared) {
      for (let k = 0; k < 4; k++) {
        const sgn = k < 2 ? side : -side;
        const reach = (k % 2 === 0 ? 1 : 0.6) * FORM.fanSide * wide;
        slotAt(ap.x, ap.z, b.fwd.x, b.fwd.z, sgn * reach, FORM.fanForward, _flat);
        _p.set(_flat.x, ap.y, _flat.z);
        if (!tac.snap(_p, 1) || !tac.clearWalk(ap, _p)) continue;
        t.goal.copy(_p);
        t.hasGoal = true;
        t.side = sgn as 1 | -1;
        if (Math.hypot(_p.x - p.x, _p.z - p.z) < 1.1 || toHim < 6) t.flared = true;
        return;
      }
      t.flared = true;
    }
    // In on him: a point round him on his side of the team's line, as wide as the walls allow.
    const ux = ap.x - b.threat.x, uz = ap.z - b.threat.z;
    const ul = Math.hypot(ux, uz) || 1;
    const wideAngle = (t.index >= 2 ? FORM.fanAngleThird : FORM.fanAngle) * DEG * t.side;
    _chest.set(b.threat.x, b.threat.y + 1.1, b.threat.z);
    for (let k = 0; k < 3; k++) {
      turnBy(ux / ul, uz / ul, wideAngle * (1 - k * 0.33), _turned);
      let x = b.threat.x + _turned.x * FORM.fanRange, z = b.threat.z + _turned.z * FORM.fanRange;
      // Not so far ahead that the shield is out of the fight behind him.
      const out = Math.hypot(x - ap.x, z - ap.z);
      if (out > FORM.fanLeash) {
        x = ap.x + ((x - ap.x) / out) * FORM.fanLeash;
        z = ap.z + ((z - ap.z) / out) * FORM.fanLeash;
      }
      _p.set(x, b.threat.y, z);
      // Never a spot with a wall between it and him: that is another room, not a flank.
      if (!tac.snap(_p, 1.5) || !tac.clearLine(_chest, _q.set(_p.x, _p.y + 1.1, _p.z))) continue;
      t.goal.copy(_p);
      t.hasGoal = true;
      return;
    }
    t.goal.copy(b.threat);
    t.hasGoal = true;
  }

  /** Hang back and to a side, braced, and shoot past the shield: never through a friend. */
  gun(b: TeamBrain, s: Soldier, t: TacticsState, now: number): void {
    const a = b.anchor!;
    const ap = a.e.position;
    const tac = this.tac;
    t.fire = 'lane';
    t.face = 'threat';
    t.posture = s.elite!.id === 'elite_brute' ? 'stand' : 'crouch';
    t.urgency = 1;
    const blocked = t.blockedSince >= 0 && now - t.blockedSince > FORM.laneBlocked;
    if (blocked) {
      t.side = t.side === 1 ? -1 : 1;
      t.blockedSince = now;
      t.planAt = 0;
    }
    const drifted = t.hasGoal && Math.abs(Math.hypot(t.goal.x - ap.x, t.goal.z - ap.z) - FORM.gunBack) > 4.5;
    if (now < t.planAt && t.hasGoal && !drifted) return;
    t.planAt = now + 1.1;
    _chest.set(b.threat.x, b.threat.y + 1.2, b.threat.z);
    const spread = tac.has('explosive') ? 1.35 : 1;
    for (let k = 0; k < 6; k++) {
      const sgn = (k % 2 === 0 ? 1 : -1) * t.side;
      const side = (k < 2 ? FORM.gunSide : k < 4 ? FORM.gunSideWide : 1.6) * spread;
      const back = k < 4 ? FORM.gunBack : FORM.gunBack * 0.6;
      slotAt(ap.x, ap.z, b.fwd.x, b.fwd.z, sgn * side, -back, _flat);
      _p.set(_flat.x, ap.y, _flat.z);
      if (!tac.snap(_p, 1.4) || tac.deaths.near(_p.x, _p.y, _p.z, now) || !tac.sees(_p, _chest)) continue;
      t.side = sgn as 1 | -1;
      leaveSpot(s);
      t.goal.copy(_p);
      t.hasGoal = true;
      return;
    }
    // No line from behind him: any cover with one, near where he should be.
    slotAt(ap.x, ap.z, b.fwd.x, b.fwd.z, t.side * FORM.gunSide, -FORM.gunBack * 0.7, _flat);
    _want.x = _flat.x;
    _want.y = ap.y;
    _want.z = _flat.z;
    _want.radius = 8;
    _want.near = 8;
    _want.far = s.def.far + 10;
    _want.bearing = NaN;
    _want.needShot = true;
    _want.height = 0;
    _want.anyFloor = false;
    _want.spacing = 2;
    if (goCover(tac, s, b.threat, _want)) return;
    if (b.trail.at(ap.x, ap.y, ap.z, FORM.gunBack, _p)) goTo(tac, s, _p.x, _p.y, _p.z, 1.5);
    else goTo(tac, s, ap.x - b.fwd.x * 3, ap.y, ap.z - b.fwd.z * 3, 2);
  }

  /** Swing wide: a place off to a side of his line, behind cover, with a shot, reached by a way he cannot watch. */
  flank(b: TeamBrain, s: Soldier, t: TacticsState, dist: number, now: number): void {
    const tac = this.tac;
    t.fire = 'free';
    t.face = b.seeing ? 'threat' : 'move';
    t.posture = 'peek';
    t.urgency = t.hasGoal && s.e.position.distanceTo(t.goal) > 5 ? 2 : 1;
    if (now < t.planAt && t.hasGoal) return;
    t.planAt = now + FORM.flankEvery * (0.85 + ((s.e.uid % 7) / 7) * 0.4);
    const a = b.anchor!;
    const base = Math.atan2(a.e.position.x - b.threat.x, a.e.position.z - b.threat.z);
    let spread = FORM.flankAngle - b.lostFlankers * FORM.flankTighten;
    if (tac.has('camp')) spread = Math.max(spread, 100);
    // Riflemen of a hammer team are the hammer: they go right round.
    if (b.team.type === 'hammer') spread = 105;
    let r = Math.min(FORM.flankFar, Math.max(FORM.flankNear, dist * 0.9));
    if (tac.has('melee')) r = Math.min(r, 11);
    if (tac.has('explosive')) r += 2.5;
    // Surging on his reload: much closer, flat out.
    if (t.rushUntil > now) {
      r = Math.max(6, r * 0.55);
      t.urgency = 2;
    }
    // Until the breach, his room is shut (the Overtime rule): a way round that cuts through it would end at its door.
    const room = tac.o.platoon.graph.built ? tac.o.platoon.graph.roomAt(b.threat) : null;
    const shut = room?.isIndoorRoom && !b.team.squad.eliteEntry && !room.bounds.containsPoint(s.e.position) ? room.bounds : null;
    const p = s.e.position;
    const through = (to: THREE.Vector3): boolean => shut !== null && crossesBox(p.x, p.z, to.x, to.z, shut.min.x, shut.min.z, shut.max.x, shut.max.z);
    let avoided = false;
    for (let k = 0; k < 4; k++) {
      const side = k < 2 ? t.side : -t.side;
      const angle = base + side * (spread - (k % 2) * 25) * DEG;
      const x = b.threat.x + Math.sin(angle) * r, z = b.threat.z + Math.cos(angle) * r;
      _p.set(x, b.threat.y, z);
      if (!tac.snap(_p, 4) || through(_p)) continue;
      if (tac.deaths.near(_p.x, _p.y, _p.z, now)) {
        avoided = true;
        continue;
      }
      _want.x = _p.x;
      _want.y = _p.y;
      _want.z = _p.z;
      _want.radius = 6;
      _want.near = r - 5;
      _want.far = r + 8;
      _want.bearing = angle;
      _want.needShot = true;
      _want.height = 0;
      _want.anyFloor = false;
      _want.spacing = 2.5;
      const spot = goCover(tac, s, b.threat, _want);
      if (!spot || through(spot.position)) {
        leaveSpot(s);
        t.goal.copy(_p);
        t.hasGoal = true;
      }
      t.side = side as 1 | -1;
      // Called when he sets off round, and again when he will not take the spot a friend died on ("go around him").
      if ((!t.saidFlank && b.seeing) || avoided) {
        t.saidFlank = true;
        this.tac.host.say(s, 'flank');
      }
      return;
    }
    goTo(tac, s, a.e.position.x, a.e.position.y, a.e.position.z, 3);
  }

  /** Rockets: well back, with a line. */
  private rear(b: TeamBrain, s: Soldier, t: TacticsState, now: number): void {
    t.fire = 'free';
    t.face = 'threat';
    t.posture = 'crouch';
    t.urgency = 1;
    if (now < t.planAt && t.hasGoal) return;
    t.planAt = now + 2.2;
    const tac = this.tac;
    const ap = b.anchor!.e.position;
    _chest.set(b.threat.x, b.threat.y + 1.2, b.threat.z);
    for (let k = 0; k < 4; k++) {
      const side = (k % 2 === 0 ? 1 : -1) * t.side * (k < 2 ? 2.5 : 5);
      slotAt(ap.x, ap.z, b.fwd.x, b.fwd.z, side, -FORM.rearBack * (k < 2 ? 1 : 0.6), _flat);
      _p.set(_flat.x, ap.y, _flat.z);
      if (!tac.snap(_p, 2) || !tac.sees(_p, _chest)) continue;
      leaveSpot(s);
      t.goal.copy(_p);
      t.hasGoal = true;
      return;
    }
    _want.x = ap.x;
    _want.y = ap.y;
    _want.z = ap.z;
    _want.radius = 14;
    _want.near = 14;
    _want.far = 40;
    _want.bearing = NaN;
    _want.needShot = true;
    _want.height = 1;
    _want.anyFloor = false;
    _want.spacing = 3;
    if (!goCover(tac, s, b.threat, _want) && !t.hasGoal) goTo(tac, s, ap.x, ap.y, ap.z, 3);
  }

  /** The marksman takes height and a long line. */
  perch(b: TeamBrain, s: Soldier, t: TacticsState, now: number): void {
    t.fire = 'free';
    t.face = 'threat';
    t.posture = 'crouch';
    t.urgency = t.hasGoal && s.e.position.distanceTo(t.goal) > 4 ? 2 : 1;
    const blind = !s.sees && t.hasGoal && s.e.position.distanceTo(t.goal) < 1 && now - b.seenAt < 2;
    if (now < t.planAt && t.hasGoal && !blind) return;
    t.planAt = now + FORM.perchEvery;
    const tac = this.tac;
    const ap = b.anchor!.e.position;
    _want.x = ap.x;
    _want.y = ap.y;
    _want.z = ap.z;
    _want.radius = 28;
    _want.near = FORM.perchNear;
    _want.far = FORM.perchFar;
    _want.bearing = NaN;
    _want.needShot = true;
    _want.height = tac.has('vertical') || tac.has('sniper') ? 3 : 1.5;
    _want.anyFloor = true;
    _want.spacing = 3;
    const spot = goCover(tac, s, b.threat, _want);
    // Another floor only counts if there is a way up to it.
    if (spot && Math.abs(spot.position.y - s.e.position.y) > 1.2 && !tac.o.routes.find(s.e.position, spot.position, t.route, null, FORM.routeBudget)) {
      leaveSpot(s);
      t.hasGoal = false;
    }
    t.route.clear();
    if (!t.hasGoal) goTo(tac, s, ap.x - b.fwd.x * 8, ap.y, ap.z - b.fwd.z * 8, 4);
  }

  /** The medic stays behind whoever carries the fight (his gun, or the anchor). */
  medic(b: TeamBrain, s: Soldier, t: TacticsState): void {
    let guide = b.anchor!;
    for (const m of this.men) if (m !== s && m.elite!.tactics.kind === 'gun') { guide = m; break; }
    const gp = guide.e.position;
    t.fire = 'lane';
    t.face = 'threat';
    t.posture = 'crouch';
    // Off the gun's shoulder rather than in his footsteps.
    slotAt(gp.x, gp.z, b.fwd.x, b.fwd.z, -guide.elite!.tactics.side * 1.9, -FORM.medicBack * 0.7, _flat);
    if (!goTo(this.tac, s, _flat.x, gp.y, _flat.z, 1.4) && !goTo(this.tac, s, gp.x - b.fwd.x * FORM.medicBack, gp.y, gp.z - b.fwd.z * FORM.medicBack, 2)) goTo(this.tac, s, gp.x, gp.y, gp.z, 2);
    leaveSpot(s);
    t.urgency = s.e.position.distanceTo(t.goal) > 4 ? 2 : 1;
  }

  /** No shield left: one half runs up to fresh cover while the other half shoots, then they swap. */
  private bound(b: TeamBrain, s: Soldier, t: TacticsState, now: number): void {
    if (now >= b.boundAt) {
      b.boundAt = now + LOSS.bound;
      b.boundGroup = b.boundGroup === 0 ? 1 : 0;
      for (const m of this.men) if (m.elite!.tactics.kind === 'bound') m.elite!.tactics.planAt = 0;
    }
    const tac = this.tac;
    const mine = t.index % 2 === b.boundGroup;
    t.face = 'threat';
    const p = s.e.position;
    const dist = Math.hypot(b.threat.x - p.x, b.threat.z - p.z);
    if (!mine) {
      // Covering: stay put and keep his head down.
      t.fire = 'free';
      t.posture = 'crouch';
      return;
    }
    t.fire = dist <= 8 ? 'free' : 'hold';
    t.urgency = 2;
    t.posture = 'cover';
    if (t.planAt !== 0 && t.hasGoal) return;
    t.planAt = now + LOSS.bound;
    const step = Math.min(LOSS.boundStep, Math.max(0, dist - LOSS.boundNear));
    const ux = (b.threat.x - p.x) / (dist || 1), uz = (b.threat.z - p.z) / (dist || 1);
    _want.x = p.x + ux * step + -uz * t.side * 2;
    _want.y = p.y;
    _want.z = p.z + uz * step + ux * t.side * 2;
    _want.radius = 5;
    _want.near = Math.max(3, dist - step - 5);
    _want.far = dist + 2;
    _want.bearing = NaN;
    _want.needShot = true;
    _want.height = 0;
    _want.anyFloor = false;
    _want.spacing = tac.has('explosive') ? 4 : 2.5;
    if (!goCover(tac, s, b.threat, _want)) goTo(tac, s, _want.x, _want.y, _want.z, 2.5);
  }

  /** The shield has just gone: everyone who was leaning on it dives for the nearest cover, apart. */
  private scatterOrders(b: TeamBrain, men: readonly Soldier[], now: number): void {
    const tac = this.tac;
    for (const s of men) {
      const t = s.elite!.tactics;
      if (t.kind === 'gun') {
        this.gun(b, s, t, now);
        continue;
      }
      if (t.kind === 'perch') {
        this.perch(b, s, t, now);
        continue;
      }
      t.fire = 'free';
      t.face = 'threat';
      t.urgency = 2;
      t.posture = 'cover';
      if (t.planAt !== 0) continue;
      t.planAt = now + LOSS.scatter;
      const p = s.e.position;
      const away = Math.atan2(p.x - b.threat.x, p.z - b.threat.z) + t.side * (35 + (t.index % 3) * 20) * DEG;
      _want.x = p.x + Math.sin(away) * 3.5;
      _want.y = p.y;
      _want.z = p.z + Math.cos(away) * 3.5;
      _want.radius = LOSS.scatterRadius;
      _want.near = 5;
      _want.far = 40;
      _want.bearing = NaN;
      _want.needShot = false;
      _want.height = 0;
      _want.anyFloor = false;
      _want.spacing = 3.5;
      if (!goCover(tac, s, b.threat, _want)) goTo(tac, s, _want.x, _want.y, _want.z, 3);
    }
  }

  /**
   * He has slipped them. The anchor walks the trail he left; the quick ones go round another way to where he is heading,
   * or to the far doors of his room, never in a line behind the anchor.
   */
  private huntOrders(b: TeamBrain, men: readonly Soldier[], dist: number, now: number): void {
    const tac = this.tac;
    const o = tac.o;
    const replan = now >= b.huntAt;
    if (replan) b.huntAt = now + HUNT.every;
    const room = o.platoon.graph.built ? o.platoon.graph.roomAt(b.threat) : null;
    const exits = room?.isIndoorRoom ? room.exits : null;
    const a = b.anchor!;
    let taken = 0;
    let cut = 0;
    for (const s of men) {
      const t = s.elite!.tactics;
      if (s === a) {
        t.fire = b.shielded ? 'free' : 'lane';
        t.face = 'move';
        t.goal.copy(b.threat);
        t.hasGoal = true;
        t.speed = b.shielded ? FORM.bearerPace : s.e.def.speed * 0.8;
        continue;
      }
      if (t.kind === 'shelter') {
        this.shelter(b, s, t, dist, now);
        continue;
      }
      if (t.kind === 'gun') {
        this.gun(b, s, t, now);
        continue;
      }
      if (t.kind === 'perch') {
        this.perch(b, s, t, now);
        continue;
      }
      if (t.kind === 'medic' || t.kind === 'rear') {
        this.medic(b, s, t);
        continue;
      }
      // The cut-off men: riflemen and anyone free to roam.
      t.fire = 'free';
      t.face = b.seeing ? 'threat' : 'move';
      t.urgency = 2;
      t.posture = 'peek';
      if (!replan && t.hasGoal) continue;
      let placed = false;
      if (exits && exits.length > 0) {
        // Doors of his room, furthest from the anchor first, one man each.
        let best = -1, bestD = -1;
        for (let i = 0; i < exits.length; i++) {
          if (taken & (1 << i)) continue;
          const ex = exits[i]!;
          const d = Math.hypot(ex.door.x - a.e.position.x, ex.door.z - a.e.position.z);
          if (d > bestD) { bestD = d; best = i; }
        }
        if (best >= 0) {
          taken |= 1 << best;
          const ex = exits[best]!;
          _q.copy(ex.outsidePoint);
          if (tac.o.routes.find(s.e.position, _q, t.route, null, FORM.routeBudget) && t.route.length < 45) {
            leaveSpot(s);
            t.goal.copy(_q);
            t.hasGoal = placed = true;
          }
          t.route.clear();
        }
      }
      if (!placed) {
        // Ahead of where he was going, off to his own side.
        turnBy(b.lastDir.x, b.lastDir.z, (cut === 0 ? t.side : -t.side) * HUNT.spread * DEG, _turned);
        const x = b.threat.x + _turned.x * HUNT.ahead, z = b.threat.z + _turned.z * HUNT.ahead;
        _want.x = x;
        _want.y = b.threat.y;
        _want.z = z;
        _want.radius = 8;
        _want.near = 6;
        _want.far = 30;
        _want.bearing = NaN;
        _want.needShot = true;
        _want.height = b.threat.y - s.e.position.y < -HUNT.highEnough ? 2 : 0;
        _want.anyFloor = false;
        _want.spacing = 4;
        if (!goCover(tac, s, b.threat, _want) && !goTo(tac, s, x, b.threat.y, z, 6)) {
          leaveSpot(s);
          t.goal.copy(b.threat);
          t.hasGoal = true;
        }
      }
      cut++;
      if (replan && cut === 1) {
        tac.stats.cutOffs++;
        tac.host.say(s, 'cutOff');
      }
    }
  }
}
