/**
 * What a man does with his legs. The squad says where to be; these carry it out, and a frightened or hurt man's own state
 * outranks any order. Scores follow brain.ts: 1 is fighting, 3 is a job that overrides the fight, 5 and up is what has
 * happened to him.
 */
import * as THREE from 'three';
import { chance, dampAngle, rand } from '../../core/math';
import type { AiWorld } from '../aiWorld';
import { bolted, panic, scorched } from '../behaviours';
import { finishAttack, type Behaviour } from '../brain';
import { posted } from '../commander/behaviours';
import type { Enemy } from '../Enemy';
import { SIDEARM_MAG, WoundTuning } from '../wounds/rules';
import type { SpotReading } from './cover';
import { BREATH, CAUGHT_RANGE, CAUGHT_SECONDS, CHASED_RANGE, corner, CORNERED, FLEE_LIMIT, plotting, REPLAN_SECONDS, selfFrame, standOff } from './flight';
import { PEEK_WAIT_BY_STATE } from './morale';
import { pose, soldierOf, SPRINT_SECONDS, type Soldier } from './soldier';

/** Near top speed for a man in kit. */
const SPRINT_SPEED = 6;
const WALK_SHARE = 0.62;
const CROUCH_SHARE = 0.5;
const SPRINT_RECOVERY = 0.5;
/** Metres to a route point before he turns for the next one. Tighter at the end, so he really reaches the spot. */
const WAYPOINT = 0.9;
const LAST_WAYPOINT = 0.45;
/** Under this many metres in STALL_SECONDS he is stuck against something. */
const STALL_METRES = 0.5;
const STALL_SECONDS = 1.3;
const MAX_STALLS = 2;
const KNEEL_DELAY = 0.75;
const DRAG_SPEED = 1.7;
const DRAG_OFFSET = 1.1;
const REACH_PATIENT = 1.6;
const TREAT_SECONDS = 4.5;
const MEDIC_TREAT_SECONDS = 2.6;
const REVIVE_HEALTH = 0.4;
/** Close enough to get a hand on a gun on the floor. */
const REACH_GUN = 0.9;
const GUN_LANDED = 0.2;
/** Rounds this close and nobody stops to tie a tourniquet. */
const AID_PRESSURE = 0.3;
/** The furthest a man will haul a casualty to get him behind something. */
const DRAG_REACH = 14;

const _reading: SpotReading = { hidden: false, canShoot: false, side: 0 };

const lookAt = (e: Enemy, at: THREE.Vector3, dt: number): void => {
  e.yaw = dampAngle(e.yaw, Math.atan2(at.x - e.position.x, at.z - e.position.z), e.def.turn, dt);
};

const paceFor = (e: Enemy, speed: number): number => speed / e.def.speed;

/** Walks the route. True once he is at the end of it. */
function walkRoute(e: Enemy, s: Soldier, w: AiWorld): boolean {
  const r = s.route;
  if (r.done) return true;
  const last = r.next === r.count - 1;
  const d = Math.hypot(r.x[r.next]! - e.position.x, r.z[r.next]! - e.position.z);
  if (d < (last ? LAST_WAYPOINT : WAYPOINT)) {
    r.next++;
    if (r.done) return true;
  }
  const nx = r.x[r.next]!;
  const ny = r.y[r.next]!;
  const nz = r.z[r.next]!;
  if (wouldEnterPlayerRoom(e, w, s, nx, ny, nz, 0.15)) {
    const p = e.position;
    if (s.spot && Math.hypot(p.x - s.spot.position.x, p.z - s.spot.position.z) > 2.0) {
      s.spot.claimedBy = 0;
      s.spot = null;
    }
    return true;
  }
  e.moveTarget.set(nx, ny, nz);
  if (w.now >= s.progressAt) {
    const moved = e.position.distanceTo(s.progressFrom);
    s.progressFrom.copy(e.position);
    s.progressAt = w.now + STALL_SECONDS;
    if (moved < STALL_METRES && e.attack === null && e.stagger <= 0) {
      if (++s.stalls >= MAX_STALLS) return true;
      w.enemies.outpost!.reroute(s);
    } else s.stalls = 0;
  }
  return false;
}

function wouldEnterPlayerRoom(
  e: Enemy,
  w: AiWorld,
  s: Soldier,
  tx: number,
  ty: number,
  tz: number,
  pad: number,
): boolean {
  const o = w.enemies.outpost;
  if (!o || !o.overtimeActive || !s.fighting || s.squad.breachEntryOpen) return false;
  const pRoom = o.platoon.graph.roomAt(w.player.position);
  if (!pRoom || !pRoom.isIndoorRoom) return false;
  const b = pRoom.bounds;
  const p = e.position;
  const alreadyIn =
    p.x >= b.min.x - 0.15 &&
    p.x <= b.max.x + 0.15 &&
    p.z >= b.min.z - 0.15 &&
    p.z <= b.max.z + 0.15 &&
    p.y >= b.min.y - 0.5 &&
    p.y <= b.max.y + 0.5;
  if (alreadyIn) return false;
  const endIn =
    tx >= b.min.x - pad &&
    tx <= b.max.x + pad &&
    tz >= b.min.z - pad &&
    tz <= b.max.z + pad &&
    ty >= b.min.y - 0.5 &&
    ty <= b.max.y + 0.5;
  if (endIn) return true;
  const mx = (p.x + tx) * 0.5;
  const mz = (p.z + tz) * 0.5;
  const my = (p.y + ty) * 0.5;
  return (
    mx >= b.min.x - pad * 0.75 &&
    mx <= b.max.x + pad * 0.75 &&
    mz >= b.min.z - pad * 0.75 &&
    mz <= b.max.z + pad * 0.75 &&
    my >= b.min.y - 0.5 &&
    my <= b.max.y + 0.5
  );
}

function hide(e: Enemy, w: AiWorld, s: Soldier): void {
  if (e.attack && e.attack.name !== 'grenade') finishAttack(e, w, true);
  s.stage = 'hide';
  s.exposed = s.blind = false;
  if (s.spot) e.moveTarget.copy(s.spot.position);
  pose(e, s.state === 'panicked' ? 'cower' : 'cover');
  s.nextPeekAt = w.now + rand(0.7, 1.5) * PEEK_WAIT_BY_STATE[s.state] * (1 + e.pressure * 1.5) / s.rankDef.exposure;
}

function peek(e: Enemy, w: AiWorld, s: Soldier): void {
  const spot = s.spot!;
  const o = w.enemies.outpost!;
  o.cover.read(spot, s.aim, _reading);
  o.fireFrom(s, spot, _reading);
  const panicked = s.state === 'panicked';
  if (!s.canShoot && !panicked) {
    if (s.noShotSince === 0) s.noShotSince = w.now;
    s.nextPeekAt = w.now + rand(0.7, 1.3);
    return;
  }
  s.noShotSince = 0;
  s.stage = 'peek';
  s.exposed = true;
  // A panicking man holds his gun round the corner and pulls the trigger. He does not look.
  s.blind = panicked && chance(0.6);
  const fp = s.firePoint;
  const stayAtSpot = s.blind || wouldEnterPlayerRoom(e, w, s, fp.x, fp.y, fp.z, 0.25);
  e.moveTarget.copy(stayAtSpot ? spot.position : fp);
  pose(e, s.blind ? 'cower' : s.fireSide < 0 ? 'leanLeft' : s.fireSide > 0 ? 'leanRight' : 'peek');
  s.peekUntil = w.now + (s.def.base ? rand(5.5, 8) : rand(2.8, 4.4)) * s.rankDef.exposure * (s.state === 'shaken' ? 0.6 : 1);
}

function startReload(e: Enemy, w: AiWorld, s: Soldier): void {
  if (s.weapon === 'primary' && s.reserve <= 0) {
    w.enemies.outpost!.runDry(s);
    return;
  }
  s.reloadUntil = w.now + s.def.reload;
  w.ctx.audio.play('smg_reload', { position: e.center, volume: 0.45 });
  w.enemies.outpost!.comms.say('reloading', s);
  if (s.spot) hide(e, w, s);
}

/** At a spot or on the spot: peek, fire, duck, reload. Everything a fight mostly is. */
const hold: Behaviour = {
  name: 'hold',
  score: () => 1,
  enter(e, w) {
    const s = soldierOf(e)!;
    e.mode = 'point';
    e.pace = CROUCH_SHARE;
    e.face = 'lock';
    e.moveTarget.copy(s.spot ? s.spot.position : e.position);
    s.stage = 'hide';
    s.exposed = s.blind = false;
    s.nextPeekAt = w.now + rand(0.1, 0.7);
    if (s.spot) pose(e, 'cover');
  },
  think(e, w) {
    const s = soldierOf(e)!;
    const now = w.now;
    const q = s.squad;
    if (s.silent) {
      // On the door, weapon up, not breathing. He looks and he waits.
      s.aim.copy(s.hasWatch ? s.watch : q.watch);
      s.stage = 'peek';
      s.exposed = false;
      e.face = 'lock';
      pose(e, 'crouch');
      return;
    }
    if (s.sees) s.aim.copy(w.player.chest);
    // Out of the player's sight with a Bailiff in his: he peeks toward the man he is shooting, not the lane the player was last seen on.
    else if (s.foe?.alive) s.aim.copy(s.foe.center);
    else q.fireOnLane(s, s.aim, now);
    s.suppressing = q.firesBlind(now);
    const o = w.enemies.outpost;
    if (o && o.overtimeActive) {
      const ord = q.activePlatoonOrder;
      if (ord && (ord.task === 'block' || ord.task === 'push' || ord.task === 'holdAngle' || ord.task === 'security')) {
        const ex = ord.exitIndex >= 0 ? o.platoon.graph.exitFor(ord.roomId, ord.exitIndex) : null;
        const ex2 = ord.exitIndex2 >= 0 ? o.platoon.graph.exitFor(ord.roomId, ord.exitIndex2) : null;
        const near1 = ex !== null && Math.hypot(e.position.x - ex.door.x, e.position.z - ex.door.z) <= 16.0;
        const near2 = ex2 !== null && Math.hypot(e.position.x - ex2.door.x, e.position.z - ex2.door.z) <= 16.0;
        if (near1 || near2) s.suppressing = true;
      }
    }
    e.face = s.sees ? 'player' : 'lock';
    if (s.reloadUntil > 0) {
      if (now >= s.reloadUntil) {
        s.reloadUntil = 0;
        if (s.weapon === 'sidearm') s.mag = SIDEARM_MAG;
        else {
          s.mag = s.def.mag;
          s.reserve--;
        }
      } else return;
    } else if (s.mag <= 0) {
      startReload(e, w, s);
      return;
    }
    if (!s.spot) {
      // No wall to use. He gets low, unless he is the wall.
      s.stage = 'peek';
      s.exposed = true;
      if (o && o.overtimeActive && !o.platoon.habits.has('swordRush') && o.platoon.hasMultiSquad && q.drill !== 'breach') {
        const pPos = w.player.position;
        const pFwd = w.player.forward;
        const dx = e.position.x - pPos.x;
        const dz = e.position.z - pPos.z;
        const dXZ = Math.hypot(dx, dz);
        if (dXZ > 1.5 && dXZ <= 48 && (dx * pFwd.x + dz * pFwd.z) / dXZ >= 0.28) {
          if (o.platoon.hasActiveFlanker || now - s.firedAt < 2.2) s.exposed = false;
        }
      }
      pose(e, s.role === 'shield' ? 'stand' : s.state === 'panicked' ? 'cower' : 'crouch');
      return;
    }
    if (o && o.overtimeActive && q.drill !== 'breach' && q.drill !== 'lieInWait') {
      const pPos = w.player.position;
      const dx = e.position.x - pPos.x;
      const dz = e.position.z - pPos.z;
      const dXZ = Math.hypot(dx, dz);
      if (o.platoon.habits.has('swordRush')) {
        // Against a sword rusher, never crouch silently behind cover while he sprints in: pour continuous volley fire!
        if (dXZ <= 40 && (s.sees || s.canShoot)) {
          if (s.stage === 'hide') peek(e, w, s);
          s.exposed = true;
          s.peekUntil = Math.max(s.peekUntil, now + 3.0);
          return;
        }
      } else if (dXZ > 1.5 && dXZ <= 50) {
        const pFwd = w.player.forward;
        const lookDot = (dx * pFwd.x + dz * pFwd.z) / dXZ;
        if (lookDot < 0.28 && (s.canShoot || s.sees)) {
          if (s.stage === 'hide') peek(e, w, s);
          s.peekUntil = Math.max(s.peekUntil, now + 3.5);
          return;
        }
        if (lookDot >= 0.28 && o.platoon.hasActiveFlanker) {
          if (s.stage === 'peek') hide(e, w, s);
          s.nextPeekAt = Math.max(s.nextPeekAt, now + 3.2);
          return;
        }
        if (lookDot >= 0.35 && s.sees && dXZ > 9.0 && !o.platoon.hasActiveFlanker && o.platoon.hasMultiSquad) {
          if (s.stage === 'peek') hide(e, w, s);
          s.nextPeekAt = Math.max(s.nextPeekAt, now + 3.0);
          return;
        }
      }
    }
    if (s.stage === 'hide') {
      if (now >= s.nextPeekAt) peek(e, w, s);
    } else if (now >= s.peekUntil || e.pressure > s.rankDef.pinnedAt) hide(e, w, s);
  },
  frame(e, _w, dt) {
    if (e.face === 'lock') lookAt(e, soldierOf(e)!.aim, dt);
  },
  exit(e) {
    const s = soldierOf(e);
    if (s) s.exposed = s.blind = s.suppressing = false;
    pose(e, 'stand');
  },
};

const move: Behaviour = {
  name: 'move',
  score: e => (soldierOf(e)?.task === 'move' ? 1.4 : 0),
  enter(e) {
    e.mode = 'point';
    e.face = 'move';
    pose(e, 'stand');
  },
  think(e, w) {
    const s = soldierOf(e)!;
    const o = w.enemies.outpost;
    if (o && o.overtimeActive && !s.squad.breachEntryOpen && s.route.count > 0 && !s.route.done) {
      const tx = s.route.x[s.route.next]!;
      const ty = s.route.y[s.route.next]!;
      const tz = s.route.z[s.route.next]!;
      if (wouldEnterPlayerRoom(e, w, s, tx, ty, tz, 0.25)) {
        s.route.clear();
        s.hasOrder = false;
        s.task = 'hold';
        if (s.spot && wouldEnterPlayerRoom(e, w, s, s.spot.position.x, s.spot.position.y, s.spot.position.z, 0.1)) {
          s.spot.claimedBy = 0;
          s.spot = null;
        }
        return;
      }
    }
    s.aim.copy(s.sees ? w.player.chest : s.squad.threat);
    s.exposed = s.sees && s.def.firesOnTheMove;
    e.face = e.attack ? 'player' : 'move';
  },
  frame(e, w, dt) {
    const s = soldierOf(e)!;
    const sprinting = s.urgency === 2 && s.sprintLeft > 0 && !s.injuries.breathless;
    if (sprinting) s.sprintLeft -= dt;
    else s.sprintLeft = Math.min(SPRINT_SECONDS, s.sprintLeft + dt * SPRINT_RECOVERY);
    e.pace = sprinting ? paceFor(e, SPRINT_SPEED) : s.urgency === 0 ? WALK_SHARE : 1;
    if (walkRoute(e, s, w)) {
      s.task = 'hold';
      s.orderLockUntil = 0;
      s.orderPriority = 0;
      // "Set!": the bound is done, and the player hears it land.
      if (s.squad.inContact) w.enemies.outpost!.comms.say('set', s);
    }
  },
  exit(e) {
    const s = soldierOf(e);
    if (s) s.exposed = false;
  },
};

/** On the floor. It only keeps every other behaviour out: the wounds drive him from here, and own getting him back up. */
const downed: Behaviour = {
  name: 'downed',
  score: e => (soldierOf(e)?.downed ? 9 : 0),
};

/** He dropped it and it is right there. Going for it beats a pistol, and it is a good moment to shoot him. */
const scramble: Behaviour = {
  name: 'scramble',
  score: e => (soldierOf(e)?.scramble ? 3.4 : 0),
  enter(e) {
    e.mode = 'point';
    e.face = 'move';
    e.pace = paceFor(e, SPRINT_SPEED);
    pose(e, 'crouch');
  },
  frame(e, w) {
    const s = soldierOf(e)!;
    const gun = s.scramble;
    if (!gun) return;
    e.moveTarget.copy(gun);
    // Once it has landed: it leaves his hand already within reach, and he does not catch it.
    if (gun.y - e.position.y < GUN_LANDED && Math.hypot(gun.x - e.position.x, gun.z - e.position.z) <= REACH_GUN) w.enemies.outpost!.pickUpWeapon(s);
  },
  exit(e) {
    pose(e, 'stand');
  },
};

/** A tourniquet, a chest seal, a stim, with nobody shooting at him. Being found doing it is the chance to finish him. */
const selfAid: Behaviour = {
  name: 'selfAid',
  score(e, w) {
    const s = soldierOf(e);
    if (!s || !s.fighting || s.sees || e.pressure > AID_PRESSURE || e.maim.arms === 0) return 0;
    const b = s.injuries;
    if (b.aidUntil > 0) return 3.2;
    return w.now >= b.aidReadyAt && b.bleed >= WoundTuning.selfAidFrom ? 3.2 : 0;
  },
  enter(e, w) {
    const b = soldierOf(e)!.injuries;
    e.mode = 'hold';
    e.face = 'lock';
    b.aidUntil = w.now + rand(WoundTuning.selfAid[0], WoundTuning.selfAid[1]);
    pose(e, 'kneel');
    w.ctx.audio.play('reload_mag_out', { position: e.center, volume: 0.5, pitch: 0.7 });
  },
  frame(e, w) {
    const s = soldierOf(e)!;
    const b = s.injuries;
    if (b.aidUntil > 0 && w.now >= b.aidUntil) {
      b.aidUntil = 0;
      b.aidReadyAt = w.now + WoundTuning.selfAidRest;
      const dressed = b.worst();
      if (b.dressWorst() && dressed) w.ctx.gore.stopBleed?.(e.char, `${dressed.zone}:${dressed.side}`);
    }
  },
  exit(e, w) {
    const b = soldierOf(e)?.injuries;
    if (!b) return;
    // Cut short, he has to start again, and he is slower to try.
    if (b.aidUntil > 0) b.aidReadyAt = w.now + WoundTuning.selfAidRest;
    b.aidUntil = 0;
    pose(e, 'stand');
  },
};

const surrender: Behaviour = {
  name: 'surrender',
  score: e => (soldierOf(e)?.fate === 'surrender' ? 5.5 : 0),
  enter(e, w) {
    const s = soldierOf(e)!;
    e.mode = 'hold';
    e.face = 'player';
    pose(e, 'handsUp');
    s.stage = 'peek';
    s.peekUntil = w.now + KNEEL_DELAY;
    w.enemies.outpost!.onSurrender(s);
  },
  think(e, w) {
    const s = soldierOf(e)!;
    if (s.stage !== 'hide' && w.now >= s.peekUntil) {
      s.stage = 'hide';
      e.face = 'lock';
      pose(e, 'kneel');
    }
    const o = w.enemies.outpost!;
    if (e.dist < 9 && !s.fake) o.comms.say('surrender', s);
    o.captives.look(s, w.now);
  },
  frame(e, w) {
    const s = soldierOf(e)!;
    if (s.stage === 'hide') plotting(w.enemies.outpost!, s, w.now);
  },
};

/** The player has him by the collar. Everything about where he is belongs to prisoners.ts. */
const held: Behaviour = {
  name: 'held',
  score: e => (soldierOf(e)?.collared ? 7.5 : 0),
  enter(e) {
    e.mode = 'hold';
    e.face = 'lock';
    pose(e, 'handsUp');
  },
};

/** In cuffs, on his knees, until the drone takes him (airlift.ts). */
const cuffed: Behaviour = {
  name: 'cuffed',
  score: e => (soldierOf(e)?.cuffed ? 8 : 0),
  enter(e) {
    e.mode = 'hold';
    e.face = 'lock';
    if (!e.pinned) pose(e, 'cuffed');
  },
};

/** Running flat out, head down, wherever flight.ts says. */
function run(e: Enemy, s: Soldier): void {
  e.mode = 'point';
  e.face = 'move';
  e.pace = paceFor(e, SPRINT_SPEED);
  pose(e, 'flee');
  s.restUntil = 0;
}

/** Somewhere new to run to. Nowhere, and a player close and watching, and he is caught; nowhere and unseen, he waits and tries again. */
function plan(e: Enemy, s: Soldier, w: AiWorld): void {
  const o = w.enemies.outpost!;
  s.plannedAt = w.now;
  if (o.fleeTo(s)) return run(e, s);
  if (e.hasLos && e.dist < CHASED_RANGE) corner(o, s, false);
  else rest(e, s, w.now + 1.5);
}

/** A breather, crouched, looking back the way he came. */
function rest(e: Enemy, s: Soldier, until: number): void {
  e.mode = 'hold';
  e.face = 'player';
  pose(e, 'crouch');
  s.restUntil = until;
}

/**
 * A broken man. He never leaves: he runs about the map away from the players (flight.ts) until he is caught or has run long enough,
 * and then does one thing about it. A released prisoner still walks out of a gate with his hands up.
 */
const flee: Behaviour = {
  name: 'flee',
  score: e => (soldierOf(e)?.fate === 'flee' ? 5 : 0),
  enter(e, w) {
    const s = soldierOf(e)!;
    if (s.released) {
      e.mode = 'point';
      e.face = 'move';
      e.pace = WALK_SHARE;
      pose(e, 'handsUp');
      if (!w.enemies.outpost!.routeToGate(s)) s.fate = 'surrender';
      return;
    }
    if (s.fledAt < 0) s.fledAt = w.now;
    s.caughtSince = -1;
    if (s.corner === 'none') plan(e, s, w);
  },
  think(e, w) {
    const s = soldierOf(e)!;
    if (s.released) return;
    const o = w.enemies.outpost!;
    const now = w.now;
    if (s.corner !== 'none') {
      if (standOff(o, s, now)) {
        if (s.corner === 'cower') pose(e, 'cower');
        else if (s.corner === 'taunt') pose(e, 'stand');
      } else plan(e, s, w);
      return;
    }
    if (now - s.fledAt > FLEE_LIMIT) return void corner(o, s, true);
    const seen = e.hasLos && e.dist < CAUGHT_RANGE;
    if (!seen) s.caughtSince = -1;
    else if (s.caughtSince < 0) s.caughtSince = now;
    if (e.hasLos && (e.dist < CORNERED || (seen && now - s.caughtSince > CAUGHT_SECONDS))) return void corner(o, s, false);
    o.comms.say('panic', s);
    if (e.hasLos && e.dist < CHASED_RANGE && now - s.plannedAt > REPLAN_SECONDS) plan(e, s, w);
  },
  frame(e, w) {
    const s = soldierOf(e)!;
    const o = w.enemies.outpost!;
    if (s.released) {
      // A man who stalled short of the gate must get there or give up: stood still, he would hold the wave open for ever.
      if (walkRoute(e, s, w) && !o.escape(s) && !o.routeToGate(s)) s.fate = 'surrender';
      return;
    }
    if (s.corner !== 'none') {
      if (s.corner === 'self' || s.corner === 'cower' || s.corner === 'taunt') {
        e.mode = 'hold';
        e.face = 'player';
      }
      if (s.corner === 'self') selfFrame(o, s, w.now);
      return;
    }
    if (s.restUntil > 0) {
      if (w.now >= s.restUntil) plan(e, s, w);
      return;
    }
    // At the end of a run, or stuck: a breath if nobody can see him, straight on if somebody can.
    if (walkRoute(e, s, w)) {
      if (e.hasLos) plan(e, s, w);
      else rest(e, s, w.now + rand(BREATH[0], BREATH[1]));
    }
  },
  exit(e) {
    const s = soldierOf(e);
    if (s && s.corner !== 'self') s.corner = 'none';
  },
};

function beginTreatment(e: Enemy, w: AiWorld, s: Soldier): void {
  s.aidStage = 'treat';
  if (s.patient) w.enemies.outpost?.comms.talk.rescue('treat', s, s.patient);
  s.aidUntil = w.now + (s.role === 'medic' ? MEDIC_TREAT_SECONDS : TREAT_SECONDS);
  e.mode = 'hold';
  e.face = 'lock';
  pose(e, 'revive');
}

/** Hauls the casualty along behind him, keeping the distance of a pair of arms. */
function haul(e: Enemy, patient: Enemy): void {
  const dx = patient.position.x - e.position.x, dz = patient.position.z - e.position.z;
  const d = Math.hypot(dx, dz) || 1;
  patient.position.x = e.position.x + (dx / d) * DRAG_OFFSET;
  patient.position.z = e.position.z + (dz / d) * DRAG_OFFSET;
  patient.yaw = Math.atan2(-dx, -dz);
}

/** Reach him, get him behind something if he is lying in the open, then bring him back. */
const aid: Behaviour = {
  name: 'aid',
  score: e => (soldierOf(e)?.patient ? 3 : 0),
  enter(e, w) {
    const s = soldierOf(e)!;
    s.aidStage = 'reach';
    s.aidStalls = 0;
    e.mode = 'point';
    e.face = 'move';
    e.pace = paceFor(e, SPRINT_SPEED);
    pose(e, 'stand');
    w.enemies.outpost!.routeTo(s, s.patient!.e.position);
  },
  frame(e, w, dt) {
    const s = soldierOf(e)!;
    const patient = s.patient;
    if (!patient) return;
    const o = w.enemies.outpost!;
    if (s.aidStage === 'reach') {
      // He may have crawled from where he was when this man set out.
      if (walkRoute(e, s, w)) {
        if (e.position.distanceTo(patient.e.position) > REACH_PATIENT) {
          if (++s.aidStalls >= 3) {
            patient.rescuer = null;
            s.patient = null;
            s.aidStage = 'none';
            s.aidStalls = 0;
            s.task = 'hold';
            e.thinkAt = 0;
            e.behaviourUntil = 0;
            return;
          }
          o.routeTo(s, patient.e.position);
        }
      }
      // Gore has him until he stops falling, and there is no dragging a body the physics owns.
      if (e.position.distanceTo(patient.e.position) > REACH_PATIENT || patient.e.downed) return;
      if (o.routeToShelter(s, patient, DRAG_REACH)) {
        s.aidStage = 'drag';
        e.face = 'lock';
        e.pace = paceFor(e, DRAG_SPEED);
        pose(e, 'drag');
        // "Moving you. This'll hurt." -> a yelp (chatter/conversations.ts).
        o.comms.talk.rescue('drag', s, patient);
      } else beginTreatment(e, w, s);
    } else if (s.aidStage === 'drag') {
      lookAt(e, patient.e.position, dt);
      haul(e, patient.e);
      if (walkRoute(e, s, w)) beginTreatment(e, w, s);
    } else if (w.now >= s.aidUntil) {
      o.wounds.revive(patient, patient.e.maxHealth * REVIVE_HEALTH);
      // Back up: "You're good. Up." -> "I owe you one." Or patched but he cannot stand: "You're gonna be fine." -> "Don't lie to me."
      o.comms.talk.rescue(patient.downed ? 'stable' : 'up', s, patient);
      patient.rescuer = null;
      s.patient = null;
    } else lookAt(e, patient.e.position, dt);
  },
  exit(e) {
    const s = soldierOf(e);
    if (!s) return;
    s.aidStage = 'none';
    s.aidStalls = 0;
    if (s.patient) s.patient.rescuer = null;
    s.patient = null;
    pose(e, 'stand');
  },
};

/**
 * Burning is the only maimed rule a soldier keeps from the swarm. Crawling is the wounds' business, and always away. Headbutts and
 * disarmed rushes are out: a man who loses his gun arm reaches for a sidearm, or runs, or gives up.
 */
export const SOLDIER_BEHAVIOURS: Behaviour[] = [panic(), scorched(), bolted(), downed, cuffed, held, surrender, flee, aid, scramble, selfAid, posted, move, hold];
