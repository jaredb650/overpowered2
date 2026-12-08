/**
 * He is in a room and they are outside it. The shield stacks on the nearest door with the shotguns in file behind; the
 * riflemen go round to a second door; somebody watches the door he used last; a flash (or a frag) goes in; then both doors
 * go at once. The stack and the throw are the tell, and the counter is to leave by another way or meet them at the door.
 */
import * as THREE from 'three';
import type { PrecomputedExit } from '../../platoon/exits';
import type { Soldier } from '../../soldier';
import { turnBy, type Flat } from './geometry';
import { ENTRY, FORM } from './numbers';
import { goTo, leaveSpot } from './place';
import type { Phase, TeamBrain } from './state';
import type { TeamAI } from './team';

const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _flat: Flat = { x: 0, z: 0 };

/** The formation looks in through the door while it waits on it. */
export function faceDoor(b: TeamBrain): void {
  const d = b.door;
  if (!d) return;
  b.fwd.x = -d.outX;
  b.fwd.z = -d.outZ;
}

/** Where the shield waits, just outside the door. */
function stackPoint(b: TeamBrain, ai: TeamAI, out: THREE.Vector3): THREE.Vector3 {
  const d = b.door!;
  out.set(d.door.x + d.outX * ENTRY.stackOut, d.outsidePoint.y, d.door.z + d.outZ * ENTRY.stackOut);
  if (!ai.tac.snap(out, 1.2)) out.copy(d.outsidePoint);
  return out;
}

/**
 * Moves the room's phase along: `stack` to `throw` to `entry`, or into the fan once inside. Null gives it up (he left the
 * room, or it all took too long).
 */
export function roomStep(ai: TeamAI, b: TeamBrain, anchor: Soldier, dist: number, now: number): Phase | null {
  const tac = ai.tac;
  const o = tac.o;
  if (!b.door || !b.roomId) return null;
  const room = o.platoon.graph.roomAt(b.threat);
  const stillThere = room?.id === b.roomId;
  if (!stillThere && now - b.seenAt < 1) return null;
  if (b.phase === 'stack') {
    if (!stillThere || now - b.phaseAt > ENTRY.patience) return null;
    stackPoint(b, ai, _p);
    const there = Math.hypot(anchor.e.position.x - _p.x, anchor.e.position.z - _p.z) < 1.6 && Math.abs(anchor.e.position.y - _p.y) < 1.5;
    if (!there) return 'stack';
    const gather = tac.has('camp') ? ENTRY.gather * 0.6 : ENTRY.gather;
    return gathered(ai, anchor) || now - b.phaseAt > gather ? 'throw' : 'stack';
  }
  if (b.phase === 'throw') {
    if (!stillThere) return null;
    if (b.thrower && b.thrower.throwKind === null && b.thrownAt < 0) b.thrownAt = now;
    const gone = b.thrownAt > 0 && now - b.thrownAt >= ENTRY.afterThrow;
    // Nobody could throw, or the throw never came: go anyway.
    const nobody = !b.thrower && b.thrownAt < 0 && now - b.phaseAt > 0.6;
    if (!gone && !nobody && now - b.phaseAt < 3.5) return 'throw';
    return open(ai, b, now);
  }
  // Inside (or going in): fan once the shield sees him close.
  if (stillThere && (b.seeing || now - b.seenAt < ENTRY.keep)) b.entryUntil = now + ENTRY.keep;
  if (now >= b.entryUntil) return null;
  if (b.shielded && b.seeing && dist <= FORM.fanAt && room && room.bounds.containsPoint(anchor.e.position)) return 'fan';
  return 'entry';
}

function open(ai: TeamAI, b: TeamBrain, now: number): Phase {
  const tac = ai.tac;
  b.team.squad.eliteEntry = true;
  b.entryUntil = now + ENTRY.keep + 3;
  b.thrower = null;
  tac.stats.entries++;
  if (b.door2) tac.stats.twoDoor++;
  ai.say(b, 'order', true);
  for (const s of ai.men) s.elite!.tactics.planAt = 0;
  return 'entry';
}

function gathered(ai: TeamAI, anchor: Soldier): boolean {
  for (const s of ai.men) {
    const t = s.elite!.tactics;
    if (s !== anchor && t.kind === 'shelter' && t.index < 2 && s.e.position.distanceTo(anchor.e.position) > 3.6) return false;
  }
  return true;
}

/** A second way into the room, as far round from the first as there is, that a man can reach. */
function secondDoor(ai: TeamAI, b: TeamBrain, from: THREE.Vector3): PrecomputedExit | null {
  const tac = ai.tac;
  const o = tac.o;
  const room = o.platoon.graph.roomAt(b.threat);
  if (!room || !b.door || room.exits.length < 2) return null;
  let best: PrecomputedExit | null = null;
  let bestD = 3;
  for (const ex of room.exits) {
    if (ex.index === b.door.index) continue;
    const apart = Math.hypot(ex.door.x - b.door.door.x, ex.door.z - b.door.door.z);
    if (apart <= bestD) continue;
    best = ex;
    bestD = apart;
  }
  if (!best) return null;
  const reach = ENTRY.secondReach + (tac.has('camp') ? 14 : 0);
  const route = ai.men[0]!.elite!.tactics.route;
  const ok = o.routes.find(from, best.outsidePoint, route, null, FORM.routeBudget) && route.length <= reach;
  route.clear();
  return ok ? best : null;
}

/** Called after the ordinary orders: the door work overrides the anchor, the flankers, the guns and the thrower. */
export function rooms(ai: TeamAI, b: TeamBrain, men: readonly Soldier[], now: number): void {
  const tac = ai.tac;
  const door = b.door;
  if (!door) return;
  const anchor = b.anchor!;
  if (b.phase === 'stack' && b.door2 === null && now - b.phaseAt < 0.5) b.door2 = secondDoor(ai, b, anchor.e.position);
  stackPoint(b, ai, _p);
  const inside = b.phase === 'entry';
  let watcher = false;
  const last = tac.lastDoor >= 0 ? tac.o.platoon.graph.exitFor(b.roomId, tac.lastDoor) : null;
  // Only a door of this room: the graph falls back to any room's door of that number.
  const lastExit = last && tac.o.platoon.graph.roomAt(b.threat)?.exits.includes(last) ? last : null;
  for (const s of men) {
    const t = s.elite!.tactics;
    if (s === anchor) {
      leaveSpot(s);
      if (inside) t.goal.copy(b.threat);
      else t.goal.copy(_p);
      t.hasGoal = true;
      // At a pace the file behind him can keep, up to the door and through it.
      t.speed = inside ? 3 : FORM.bearerPace;
      t.urgency = 1;
      t.fire = 'free';
      if (!inside) {
        t.face = 'watch';
        t.watch.set(door.door.x - door.outX * 3, _p.y + 1.2, door.door.z - door.outZ * 3);
      }
      continue;
    }
    if (t.kind === 'flank' || (t.kind === 'bound' && b.door2) || (t.kind === 'medic' && !b.shielded && inside)) {
      const second = b.door2;
      leaveSpot(s);
      if (inside) {
        // Through their own door, fanned either side of him.
        turnBy(-door.outX, -door.outZ, t.side * 1.1, _flat);
        if (!goTo(tac, s, b.threat.x + _flat.x * 3.5, b.threat.y, b.threat.z + _flat.z * 3.5, 2.5)) { t.goal.copy(b.threat); t.hasGoal = true; }
        t.fire = 'free';
      } else if (second) {
        // Either side of the door, not all on one spot.
        const along = t.side * (0.9 + (t.index >> 1) * 1.2);
        const back = (t.index >> 1) * 0.9;
        const at = second.outsidePoint;
        if (!goTo(tac, s, at.x - second.outZ * along + second.outX * back, at.y, at.z + second.outX * along + second.outZ * back, 0.9)) {
          t.goal.copy(at);
          t.hasGoal = true;
        }
        t.fire = 'free';
        t.face = 'watch';
        t.watch.set(second.door.x - second.outX * 3, second.outsidePoint.y + 1.2, second.door.z - second.outZ * 3);
      } else {
        stackSlot(ai, b, s, _p, 2.2 + t.index * 1.1, t.side * 1.4);
      }
      t.urgency = 2;
      continue;
    }
    // The man watching the door he used last (this builder's idea): a gun or a rifleman with nothing better to do.
    if (!watcher && !inside && lastExit && lastExit.index !== door.index && lastExit.index !== b.door2?.index && (t.kind === 'gun' || t.kind === 'medic')) {
      watcher = true;
      leaveSpot(s);
      _q.set(lastExit.door.x + lastExit.outX * 7, lastExit.outsidePoint.y, lastExit.door.z + lastExit.outZ * 7);
      const spot = lastExit.blockSpots[0];
      if (spot && s.e.position.distanceTo(spot.position) < 30) t.goal.copy(spot.position), t.hasGoal = true;
      else goTo(tac, s, _q.x, _q.y, _q.z, 3);
      t.face = 'watch';
      t.watch.set(lastExit.door.x, lastExit.outsidePoint.y + 1.2, lastExit.door.z);
      t.fire = 'free';
      if (b.phase === 'stack' && now - b.phaseAt < 0.25) {
        tac.stats.doorWatches++;
        tac.host.say(s, 'cutOff');
      }
      continue;
    }
    if (t.kind === 'gun' && !inside) {
      stackSlot(ai, b, s, _p, 5.5, t.side * 2);
      t.face = 'watch';
      t.watch.set(door.door.x, _p.y + 1.2, door.door.z);
      t.fire = 'lane';
    }
  }
  if (b.phase === 'throw') arm(ai, b, men, now);
}

/** `back` metres out from the stack and `side` along the wall, or in file behind it where there is no room. */
function stackSlot(ai: TeamAI, b: TeamBrain, s: Soldier, at: THREE.Vector3, back: number, side: number): void {
  const d = b.door!;
  const t = s.elite!.tactics;
  leaveSpot(s);
  if (goTo(ai.tac, s, at.x + d.outX * back - d.outZ * side, at.y, at.z + d.outZ * back + d.outX * side, 1.2)) return;
  if (goTo(ai.tac, s, at.x + d.outX * back, at.y, at.z + d.outZ * back, 2)) return;
  t.goal.copy(at);
  t.hasGoal = true;
}

/** Puts a grenade in somebody's hand: from behind the shield if he can, a flash first. */
function arm(ai: TeamAI, b: TeamBrain, men: readonly Soldier[], now: number): void {
  if (b.thrower || b.thrownAt > 0 || now - b.phaseAt > 1.5) return;
  const tac = ai.tac;
  let best: Soldier | null = null;
  let bestScore = -1;
  for (const s of men) {
    if (s.grenades + s.flashes === 0 || s.e.attack !== null || s === b.anchor) continue;
    if (Math.hypot(s.e.position.x - b.threat.x, s.e.position.z - b.threat.z) < ENTRY.grenadeMin) continue;
    const t = s.elite!.tactics;
    const score = (t.kind === 'shelter' ? 2 : 0) + (s.flashes > 0 ? 1 : 0) - s.e.position.distanceTo(b.door!.outsidePoint) * 0.05 + 1;
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }
  if (!best) {
    // Nothing left to throw: smoke across the doorway instead, and go in behind it.
    if (now - b.smokeAt > 8 && tac.o.commander?.smoke) {
      _q.set(b.door!.door.x, b.door!.outsidePoint.y, b.door!.door.z);
      tac.o.commander.smoke.pop(_q);
      b.smokeAt = now;
      tac.stats.smokes++;
      tac.host.say(b.anchor, 'order');
    }
    return;
  }
  b.thrower = best;
  best.throwKind = best.flashes > 0 && (!tac.has('camp') || best.grenades === 0) ? 'flash' : 'frag';
  best.throwAt.copy(b.threat);
  best.throwAt.y += 0.3;
  tac.stats.throws++;
}
