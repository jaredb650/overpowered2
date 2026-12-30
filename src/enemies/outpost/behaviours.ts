/**
 * What a man does with his legs. The squad says where to be; these carry it out, and a frightened or hurt man's own state
 * outranks any order. Scores follow brain.ts: 1 is fighting, 3 is a job that overrides the fight, 5 and up is what has
 * happened to him.
 */
import * as THREE from 'three';
import { medicBehaviours } from './medic';
import { escortBehaviour } from './sniperTeam';
import { moveToPose } from '../movement';
import { chance, dampAngle, rand } from '../../core/math';
import { CG, type RayHit } from '../../core/contracts';
import type { AiWorld } from '../aiWorld';
import { bolted, panic, scorched } from '../behaviours';
import { finishAttack, type Behaviour } from '../brain';
import { posted } from '../commander/behaviours';
import { fireBehaviours } from './fireDrill';
import { nerveBehaviours } from './nerve';
import { lastBehaviours } from './lastMen';
import { momentBehaviours } from './moments';
import { overHim } from './scenes';
import { vaultBehaviour } from './vault';
import type { Enemy } from '../Enemy';
import { SIDEARM_MAG, WoundTuning } from '../wounds/rules';
import type { HumanoidAnimator, CarryPose } from '../../characters/animation/HumanoidAnimator';
import type { PostureName } from '../../characters/animation/postures';
import type { Role } from './doctrine';
import type { SpotReading } from './cover';
import { BREATH, CAUGHT_RANGE, CAUGHT_SECONDS, CHASED_RANGE, corner, CORNERED, FLEE_LIMIT, plotting, REPLAN_SECONDS, selfFrame, standOff } from './flight';
import { PEEK_WAIT_BY_STATE } from './morale';
import { calm, cowerPose, pose, soldierOf, SPRINT_SECONDS, terrified, type Soldier } from './soldier';

/** Near top speed for a man in kit. */
const SPRINT_SPEED = 6;
const WALK_SHARE = 0.62;
const CROUCH_SHARE = 0.5;
const SPRINT_RECOVERY = 0.5;
/** Metres to a route point before he turns for the next one. Tighter at the end, so he really reaches the spot. */
const WAYPOINT = 0.9;
const LAST_WAYPOINT = 0.45;
/** Metres over or under a route point at which it is another storey's. */
const WRONG_FLOOR = 1.7;
/** Under this many metres in STALL_SECONDS he is stuck against something. */
const STALL_METRES = 0.5;
const STALL_SECONDS = 1.3;
const MAX_STALLS = 2;
const KNEEL_DELAY = 0.75;
/** In the open: metres he goes down on a knee from once he has stopped, or once he has settled there, and gets up inside of. */
const KNEEL_FROM = 15;
const KNEEL_SETTLED = 9;
const KNEEL_UP = 7.5;
/** Seconds stood still, gun up, before each of those. */
const KNEEL_BEAT = 0.6;
const KNEEL_PATIENT = 4;
/** Getting hold of himself after cowering in the open. */
const GATHER_SECONDS = 0.8;
/** Metres he will cover facing the threat, going back or sideways, and how fast. Further than that he turns and runs. */
const BACK_OFF = 9;
const BACK_SPEED = 3.4;
/** A man on the move with the player in sight keeps the gun on him inside this. */
const WATCH_RANGE = 14;
/** Rounds have just gone past a running man: how hard, and how long he keeps his hands over his head. */
const DUCK_PRESSURE = 0.2;
const DUCK_SECONDS = 0.8;
const DRAG_SPEED = 1.7;
const DRAG_OFFSET = 1.1;
const dragTarget = new THREE.Vector3();
const REACH_PATIENT = 1.6;
/** How far a man behind a tall wall is turned from the threat, toward the end he fires round. */
const WALL_TURN = 1.25;
const TREAT_SECONDS = 4.5;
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

const _boot = new THREE.Vector3();
const _way = new THREE.Vector3();
const _in: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

/** A chair in his way: the floor plan does not know of it, and he sends it across the room. */
function bootAside(e: Enemy, w: AiWorld, x: number, z: number): boolean {
  const { physics, world } = w.ctx;
  if (!world.objects?.bumpProp || w.cosmetic) return false;
  const at = Math.atan2(x - e.position.x, z - e.position.z);
  _boot.copy(e.position).y += 0.35;
  for (const off of [0, 0.5, -0.5, 1, -1]) {
    _way.set(Math.sin(at + off), 0, Math.cos(at + off));
    if (!physics.raycastInto(_boot, _way, 0.95, CG.World, _in)) continue;
    if (world.objects.bumpProp(_in.collider, _way.multiplyScalar(7), false)) return true;
  }
  return false;
}

/** Walks the route. True once he is at the end of it. */
function walkRoute(e: Enemy, s: Soldier, w: AiWorld): boolean {
  const r = s.route;
  if (r.done) return true;
  const last = r.next === r.count - 1;
  const d = Math.hypot(r.x[r.next]! - e.position.x, r.z[r.next]! - e.position.z);
  const rise = r.y[r.next]! - e.position.y;
  // On a stair he goes all the way to the turn. Cutting it a metre short slides him back down the flight he came up.
  const stair = !last && (Math.abs(rise) > 0.3 || Math.abs(r.y[r.next + 1]! - r.y[r.next]!) > 0.6);
  if (d < (last || stair ? LAST_WAYPOINT : WAYPOINT)) {
    if (Math.abs(rise) < WRONG_FLOOR || e.airborne) {
      r.next++;
      if (r.done) return true;
    } else if (w.now >= s.floorAt) {
      // The right spot on the wrong floor: he took the flight down where he wanted the one up. A fresh way from here.
      s.floorAt = w.now + 1;
      w.enemies.outpost!.reroute(s);
      return r.done;
    }
  }
  const nx = r.x[r.next]!;
  const ny = r.y[r.next]!;
  const nz = r.z[r.next]!;
  if (wouldEnterPlayerRoom(e, w, s, nx, ny, nz, 1.05)) {
    const p = e.position;
    e.moveTarget.copy(p);
    e.velocity.x = e.velocity.z = 0;
    e.mode = 'hold';
    s.route.clear();
    s.cancelOrder();
    if (s.spot && Math.hypot(p.x - s.spot.position.x, p.z - s.spot.position.z) > 2.0) {
      s.leaveCover();
    }
    return true;
  }
  e.moveTarget.set(nx, ny, nz);
  if (w.now >= s.progressAt) {
    const moved = e.position.distanceTo(s.progressFrom);
    s.progressFrom.copy(e.position);
    s.progressAt = w.now + STALL_SECONDS;
    if (moved < STALL_METRES && e.attack === null && e.stagger <= 0) {
      if (bootAside(e, w, nx, nz)) return false;
      if (++s.stalls >= MAX_STALLS) {
        w.enemies.outpost!.snagged(s);
        return true;
      }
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
  // Match metrics.ts exact `bounds.containsPoint` so nobody within 0.1 m outside the room slips past the guard!
  if (b.containsPoint(p)) return false;
  const endIn =
    tx >= b.min.x - pad &&
    tx <= b.max.x + pad &&
    tz >= b.min.z - pad &&
    tz <= b.max.z + pad &&
    ty >= b.min.y - 0.5 &&
    ty <= b.max.y + 0.5;
  if (endIn) return true;
  if (Math.max(p.y, ty) < b.min.y - 0.5 || Math.min(p.y, ty) > b.max.y + 0.5) return false;
  // Exact XZ segment-vs-AABB test so corner-cutting paths never cross the room threshold dry.
  const sPad = pad * 0.85;
  const minX = b.min.x - sPad;
  const maxX = b.max.x + sPad;
  const minZ = b.min.z - sPad;
  const maxZ = b.max.z + sPad;
  let t0 = 0;
  let t1 = 1;
  const dx = tx - p.x;
  const dz = tz - p.z;
  if (Math.abs(dx) < 1e-6) {
    if (p.x < minX || p.x > maxX) return false;
  } else {
    let tx0 = (minX - p.x) / dx;
    let tx1 = (maxX - p.x) / dx;
    if (tx0 > tx1) { const tmp = tx0; tx0 = tx1; tx1 = tmp; }
    if (tx0 > t0) t0 = tx0;
    if (tx1 < t1) t1 = tx1;
    if (t0 > t1) return false;
  }
  if (Math.abs(dz) < 1e-6) {
    if (p.z < minZ || p.z > maxZ) return false;
  } else {
    let tz0 = (minZ - p.z) / dz;
    let tz1 = (maxZ - p.z) / dz;
    if (tz0 > tz1) { const tmp = tz0; tz0 = tz1; tz1 = tmp; }
    if (tz0 > t0) t0 = tz0;
    if (tz1 < t1) t1 = tz1;
    if (t0 > t1) return false;
  }
  return true;
}

const _wait = new THREE.Vector3();
const _edge = new THREE.Vector3();

/**
 * Behind a wall taller than he is he stands, his shoulder to it, at the end he will fire round. False when it is not that sort of cover,
 * or he is past standing. `wallSide` keeps the end he is at, so that he does not walk from one to the other every time he looks.
 */
function standAtWall(e: Enemy, w: AiWorld, s: Soldier): boolean {
  const { spot } = s;
  s.wallSide = 0;
  const o = w.enemies.outpost;
  if (!spot || !o || s.role === 'shield' || s.elite || terrified(s) || !o.cover.tallFrom(spot, s.aim)) return false;
  const first = s.fireSide || (o.cover.read(spot, s.aim, _reading).side || (spot.leanLeft ? -1 : 1));
  const side = o.cover.corner(spot, s.aim, first, _wait, _edge) ? first : o.cover.corner(spot, s.aim, -first, _wait, _edge) ? -first : 0;
  // Behind it, and nowhere near an end of it he could fire round: he stands against it all the same. Nobody squats at the foot of a wall.
  if (side === 0 && !o.cover.against(spot, s.aim, _wait)) return false;
  if (wouldEnterPlayerRoom(e, w, s, _wait.x, _wait.y, _wait.z, 0.9)) return false;
  s.wallSide = (side || first) < 0 ? -1 : 1;
  if (side !== 0) overHim(s, _wait, _edge, false);
  e.moveTarget.copy(_wait);
  return true;
}

/** What a man is doing behind his wall, by its height. */
const hiding = (s: Soldier): PostureName => (terrified(s) ? cowerPose(s) : s.wallSide < 0 ? 'wallLeft' : s.wallSide > 0 ? 'wallRight' : 'cover');

function hide(e: Enemy, w: AiWorld, s: Soldier): void {
  if (e.attack && e.attack.name !== 'grenade') finishAttack(e, w, true);
  s.stage = 'hide';
  s.exposed = s.blind = false;
  s.gesture = null;
  if (standAtWall(e, w, s)) {
    // He is where he should be already.
  } else if (s.spot && !wouldEnterPlayerRoom(e, w, s, s.spot.position.x, s.spot.position.y, s.spot.position.z, 0.9)) {
    e.moveTarget.copy(s.spot.position);
  } else {
    e.moveTarget.copy(e.position);
  }
  // A last stand is panicked too, and does not cower: he is waiting to come out of there.
  if (!terrified(s)) s.cowers = null;
  pose(e, hiding(s));
  // Down with his face hidden he follows nobody with it.
  if (!calm(s)) e.face = 'lock';
  s.nextPeekAt = w.now + rand(0.7, 1.5) * PEEK_WAIT_BY_STATE[s.state] * (1 + e.pressure * 1.5) / s.rankDef.exposure;
}

/** Out from behind his wall, on whichever side he fires from. */
function lookOut(e: Enemy, s: Soldier): void {
  const side = s.fireSide;
  if (s.wallSide !== 0 && side !== 0) {
    const l = side < 0;
    pose(e, s.blind ? (l ? 'wallBlindLeft' : 'wallBlindRight') : s.wallLow ? (l ? 'wallLowLeft' : 'wallLowRight') : l ? 'wallLeanLeft' : 'wallLeanRight');
    return;
  }
  pose(e, s.blind ? (side < 0 ? 'blindLeft' : side > 0 ? 'blindRight' : 'blindOver') : side < 0 ? 'leanLeft' : side > 0 ? 'leanRight' : 'peek');
}

function peek(e: Enemy, w: AiWorld, s: Soldier): void {
  const spot = s.spot!;
  const o = w.enemies.outpost!;
  // After taking a hit, try the other edge first. Both still have to pass the sight check.
  const switchSide = w.now - s.hitAt < 5 || e.pressure > 0.25;
  o.cover.read(spot, s.aim, _reading, switchSide ? s.fireSide < 0 : s.fireSide > 0);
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
  if (s.blind) {
    s.sees = false;
    e.face = 'lock';
    s.squad.fireOnLane(s, s.aim, w.now);
  }
  // Round the end of a tall wall: at its edge, on his feet or on a knee, not a step out into the open. Two on one corner take a
  // height each.
  const mate = s.corner2;
  const shares = !!mate?.fighting && mate.corner2 === s;
  // The one behind goes by what the one in front looks at: a foot either way must not send him round the corner past his friend.
  if (shares && s.cornerBack && mate.wallSide !== 0) s.fireSide = mate.wallSide;
  if (s.fireSide !== 0 && s.role !== 'shield' && !s.elite && (o.cover.tallFrom(spot, s.aim) || shares)
      && (o.cover.corner(spot, s.aim, s.fireSide, _wait, _edge) || (shares && o.cover.corner(spot, mate.aim, s.fireSide, _wait, _edge)))) {
    s.wallSide = s.fireSide < 0 ? -1 : 1;
    const two = shares && mate.wallSide === s.wallSide;
    s.wallLow = two ? !s.cornerBack : !s.def.base && chance(0.34);
    if (two && !s.blind) {
      overHim(s, _wait, _edge, true);
      // They come out together.
      if (mate.stage === 'hide' && mate.task === 'hold' && !mate.reloadUntil && mate.e.pressure < mate.rankDef.pinnedAt) mate.nextPeekAt = Math.min(mate.nextPeekAt, w.now + 0.12);
    }
    s.firePoint.copy(s.blind ? _wait : _edge);
  } else s.wallSide = 0;
  const fp = s.firePoint;
  const stayAtSpot = (s.blind && s.wallSide === 0) || wouldEnterPlayerRoom(e, w, s, fp.x, fp.y, fp.z, 0.85);
  if (stayAtSpot) {
    if (!wouldEnterPlayerRoom(e, w, s, spot.position.x, spot.position.y, spot.position.z, 0.85)) {
      e.moveTarget.copy(spot.position);
    } else {
      e.moveTarget.copy(e.position);
    }
  } else {
    e.moveTarget.copy(fp);
  }
  lookOut(e, s);
  s.peekUntil = w.now + (s.def.base ? rand(5.5, 8) : rand(2.8, 4.4)) * s.rankDef.exposure * (s.state === 'shaken' ? 0.6 : 1);
}

/** Whether a man in the open is on one knee, given whether he was, how far his target is and how long he has stood still. */
export function kneels(was: boolean, dist: number, still: number): boolean {
  if (dist < KNEEL_UP || still < KNEEL_BEAT) return false;
  return was || dist > KNEEL_FROM || (dist > KNEEL_SETTLED && still > KNEEL_PATIENT);
}

/** No wall to use, so he fights from where he is: on his feet up close, on a knee at a distance. */
function openStance(e: Enemy, s: Soldier, now: number): void {
  if (Math.hypot(e.velocity.x, e.velocity.z) > 0.7) s.stillSince = now;
  // A sniper at his post never takes his eye off the ground he watches.
  const target = s.sees || s.suppressing || s.blind || !!s.foe?.alive || e.attack !== null || s.squad.sniperTeam;
  const dist = s.sees && !s.foe?.alive ? e.dist : s.aim.distanceTo(e.position);
  // A shield is a wall already, and a man with a belt-fed gun that size does not get up and down with it.
  // Nor do a sniper and his Spotter: the sill they fire over is higher than a kneeling man's gun.
  s.kneeling = s.role !== 'shield' && !s.squad.sniperTeam && s.role !== 'machinegun' && e.id !== 'brute' && kneels(s.kneeling, dist, now - s.stillSince);
  pose(e, s.kneeling ? 'kneelFire' : target ? 'ready' : 'guard');
}

/** Prefer the pair, then a nearby teammate who is ready and free to watch. */
export function coverPartner(s: Soldier): Soldier | null {
  let best: Soldier | null = null;
  let score = 18 * 18;
  for (const m of s.squad.members) {
    if (m === s || !m.fighting || m.patient || m.scramble || m.silent || m.blind || m.elite || m.throwKind ||
        m.task !== 'hold' || m.hasOrder || m.mag <= 0 || m.reloadUntil > 0 || m.weapon === 'none' ||
        m.state === 'panicked' || m.e.pressure > m.rankDef.pinnedAt || m.e.stagger > 0) continue;
    const d = m.e.position.distanceToSquared(s.e.position);
    if (d > 18 * 18) continue;
    const cost = d - (m === s.buddy ? 144 : 0) - (m.sees ? 81 : 0);
    if (cost < score) { best = m; score = cost; }
  }
  return best;
}

function finishReload(s: Soldier, now: number): void {
  if (s.reloadUntil <= 0 || now < s.reloadUntil) return;
  s.reloadUntil = 0;
  if (s.weapon === 'sidearm') s.mag = SIDEARM_MAG;
  else if (s.weapon === 'primary' && s.reserve > 0) {
    s.mag = s.def.mag;
    s.reserve--;
  }
}

function recoverSprint(s: Soldier, dt: number): void {
  s.sprintLeft = Math.min(SPRINT_SECONDS, s.sprintLeft + dt * SPRINT_RECOVERY);
  if (s.sprintLeft >= SPRINT_SECONDS * 0.5) s.sprintSpent = false;
}

// Share the existing two-hand IK and reload envelopes. Ordinary soldiers retain their own stance.
const RELOAD: Record<Role, CarryPose> = {
  rifle: { reload: { kind: 'mag', at: [0, -0.08, 0.08], charge: [0.04, 0.04, 0.02] } },
  marksman: { reload: { kind: 'mag', at: [0, -0.07, 0.04], charge: [0.04, 0.04, -0.03] } },
  shotgun: { reload: { kind: 'mag', at: [0, -0.04, 0.11], charge: [0, -0.02, 0.28] } },
  machinegun: { reload: { kind: 'belt', at: [0.07, -0.06, 0.09], charge: [0.02, 0.13, 0.02] } },
  rocket: { reload: { kind: 'rocket', at: [0, 0.1, 0.58] } },
  medic: { reload: { kind: 'pistol', at: [0, -0.08, 0] } },
  shield: { reload: { kind: 'pistol', at: [0, -0.08, 0] } },
  ward: { reload: { kind: 'mag', at: [0, -0.06, 0.09], charge: [0.05, 0.06, 0.06] } },
};

export function animateReload(s: Soldier): void {
  if (s.elite || s.weapon === 'none') return;
  const anim = s.e.char.anim as Partial<HumanoidAnimator>;
  anim.setCarry?.(s.weapon === 'sidearm' ? RELOAD.medic : RELOAD[s.variant?.reloads ?? s.role]);
  anim.reload?.(s.def.reload);
}

function startReload(e: Enemy, w: AiWorld, s: Soldier): void {
  if (s.weapon === 'none' || (s.dry && s.weapon === 'primary')) return;
  if (s.weapon === 'primary' && s.reserve <= 0) {
    w.enemies.outpost!.runDry(s);
    return;
  }
  s.reloadUntil = w.now + s.def.reload;
  animateReload(s);
  s.exposed = s.blind = false;
  // Cover the gap even when the chatter channel is busy.
  if (s.squad.inContact && !s.silent) {
    const buddy = coverPartner(s);
    if (buddy) {
      buddy.attention.coverUntil = s.reloadUntil;
      buddy.nextPeekAt = Math.min(buddy.nextPeekAt, w.now + 0.22);
      if (buddy.stage === 'peek') buddy.peekUntil = Math.max(buddy.peekUntil, s.reloadUntil);
    }
  }
  w.ctx.audio.play('smg_reload', { position: e.center, volume: 0.45 });
  w.enemies.outpost!.comms.say('reloading', s, null, { noQueue: true });
  if (s.task === 'hold' && (s.spot || terrified(s))) hide(e, w, s);
}

/** Use a lull behind cover for a partial reload. Keep the last spare and never leave a partner uncovered. */
function canTopUp(s: Soldier, now: number): boolean {
  if (!s.spot || s.stage !== 'hide' || s.weapon !== 'primary' || s.reserve < 2 || s.mag > s.def.mag * 0.2 ||
      s.sees || s.foe?.alive || s.throwKind || s.e.attack || s.hasOrder || s.attention.coverUntil > now ||
      s.elite || s.squad.directed || s.squad.outpost.overtimeActive || s.e.pressure > s.rankDef.pinnedAt) return false;
  if (s.squad.inContact && !coverPartner(s)) return false;
  return s.squad.outpost.cover.protectedFrom(s.spot, s.squad.threat);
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
    if (s.spot && !wouldEnterPlayerRoom(e, w, s, s.spot.position.x, s.spot.position.y, s.spot.position.z, 0.85)) {
      e.moveTarget.copy(s.spot.position);
    } else {
      e.moveTarget.copy(e.position);
    }
    s.stage = 'hide';
    s.exposed = s.blind = false;
    s.nextPeekAt = w.now + rand(0.1, 0.7);
    // Straight down into it if he came here running from something.
    if (terrified(s)) hide(e, w, s);
    else if (s.spot) {
      s.aim.copy(s.sees ? w.player.chest : s.squad.knownAt > 0 ? s.squad.threat : s.aim);
      standAtWall(e, w, s);
      pose(e, hiding(s));
    }
  },
  think(e, w) {
    const s = soldierOf(e)!;
    const now = w.now;
    const q = s.squad;
    if (s.silent) {
      // On the door, weapon up, not breathing. He looks and he waits.
      s.aim.copy(s.hasWatch ? s.watch : q.watch);
      s.stage = 'peek';
      s.exposed = s.blind = s.suppressing = false;
      e.face = 'lock';
      pose(e, 'ready');
      return;
    }
    if (s.foe?.alive && !s.blind) s.aim.copy(s.foe.center);
    else if (s.sees && !s.blind) s.aim.copy(w.player.chest);
    else if (s.hasWatch && q.part?.role === 'seal') s.aim.copy(s.watch);
    else q.fireOnLane(s, s.aim, now);
    s.suppressing = q.firesBlind(now) || (now < s.attention.coverUntil && q.inContact);
    const o = w.enemies.outpost;
    if (o && o.overtimeActive) {
      const ord = q.activePlatoonOrder;
      if (ord && (ord.task === 'block' || ord.task === 'push' || ord.task === 'holdAngle' || ord.task === 'fix' || ord.task === 'security')) {
        const ex = ord.exitIndex >= 0 ? o.platoon.graph.exitFor(ord.roomId, ord.exitIndex) : null;
        const ex2 = ord.exitIndex2 >= 0 ? o.platoon.graph.exitFor(ord.roomId, ord.exitIndex2) : null;
        const ex3 = ord.exitIndex3 >= 0 ? o.platoon.graph.exitFor(ord.roomId, ord.exitIndex3) : null;
        const near1 = ex !== null && Math.hypot(e.position.x - ex.door.x, e.position.z - ex.door.z) <= 16.0;
        const near2 = ex2 !== null && Math.hypot(e.position.x - ex2.door.x, e.position.z - ex2.door.z) <= 16.0;
        const near3 = ex3 !== null && Math.hypot(e.position.x - ex3.door.x, e.position.z - ex3.door.z) <= 16.0;
        if (near1 || near2 || near3) s.suppressing = true;
      }
    }
    e.face = s.sees && !s.foe?.alive && !s.blind ? 'player' : 'lock';
    finishReload(s, now);
    // His nerve can go, or come back, while he sits behind his wall or half way through a reload.
    if (s.stage === 'hide' ? s.spot && terrified(s) === calm(s) : s.reloadUntil > 0 && terrified(s) && calm(s)) hide(e, w, s);
    if (!calm(s)) e.face = 'lock';
    if (s.reloadUntil > 0) return;
    // A hand signal, a nod, a word with somebody: not with rounds coming in.
    if (s.gesture) {
      if (now >= s.gestureUntil || (s.hasOrder && now >= s.orderAt) || e.pressure > 0.45 || now - s.hitAt < 0.5) {
        s.gesture = null;
        if (s.stage === 'hide' && s.spot) pose(e, hiding(s));
        else if (s.spot && s.task === 'hold') lookOut(e, s);
        else pose(e, 'ready');
      } else if (now >= s.gestureAt) {
        if (e.attack) finishAttack(e, w, true);
        s.exposed = false;
        if (s.asked !== s.gesture) pose(e, s.gesture);
        return;
      }
    }
    if (s.mag <= 0 || canTopUp(s, now)) {
      startReload(e, w, s);
      return;
    }
    if (!s.spot) {
      // Overtime: snap immediately onto the nearest valid CoverSpot instead of standing in the open until next squad think.
      if (o && o.overtimeActive && !s.hasOrder && s.role !== 'shield' && !q.sniperTeam && q.drill !== 'breach' && now >= s.orderAt + 0.35) {
        if (q.snapToCoverNow(s, now)) return;
      }
      // No wall to use. Frightened, he goes down where he is and stays there until his nerve or an order gets him up.
      if (terrified(s)) return void hide(e, w, s);
      if (s.cowers) {
        s.cowers = null;
        s.gatherUntil = now + GATHER_SECONDS;
        s.stillSince = now;
      }
      s.stage = 'peek';
      s.exposed = now >= s.gatherUntil;
      if (!s.exposed) return void pose(e, 'guard');
      if (s.sees && o && o.overtimeActive && !q.sniperTeam && !o.platoon.habits.has('swordRush') && o.platoon.hasMultiSquad && q.drill !== 'breach') {
        const pPos = w.player.position;
        const pFwd = w.player.forward;
        const dx = e.position.x - pPos.x;
        const dz = e.position.z - pPos.z;
        const dXZ = Math.hypot(dx, dz);
        if (dXZ > 1.5 && dXZ <= 48 && (dx * pFwd.x + dz * pFwd.z) / dXZ >= 0.28) {
          const isDesignatedPinner = q.activePlatoonOrder?.task === 'fix' && s.seat === 1;
          if (o.platoon.hasActiveFlanker || o.platoon.hasFlankingShooter || !isDesignatedPinner || now - s.firedAt < 4.5) {
            s.exposed = false;
          }
        }
      }
      // On the wall by a door with the rest of them, a hand on the man in front.
      const stacked = s.sees ? null : q.stackStance(s, s.aim);
      if (stacked) {
        s.exposed = false;
        return void pose(e, stacked);
      }
      openStance(e, s, now);
      return;
    }
    if (e.pressure > s.rankDef.pinnedAt || (s.stage === 'peek' && now - s.hitAt < 0.32 && e.pressure > 0.3 && e.dist > 5 && !s.elite)) {
      if (s.stage === 'peek') hide(e, w, s);
      return;
    }
    if (o && o.overtimeActive && q.drill !== 'breach' && q.drill !== 'lieInWait') {
      // Instant per-soldier thin-cover eviction against a moving wall-shooter (no waiting for next 0.5 s squad think).
      if (
        o.platoon.habits.has('wallShooting') &&
        !s.hasOrder &&
        s.role !== 'shield' &&
        o.cover.isSpotExposedToWallShot(s.sees ? w.player.eye : q.threat, s.spot)
      ) {
        s.leaveCover();
        q.snapToCoverNow(s, now);
        return;
      }
      const pPos = s.sees ? w.player.position : q.threat;
      const dx = e.position.x - pPos.x;
      const dz = e.position.z - pPos.z;
      const dXZ = Math.hypot(dx, dz);
      if (o.platoon.habits.has('swordRush')) {
        // Against a sword rusher, never crouch silently behind cover while he sprints in: pour continuous volley fire!
        if (dXZ <= 42 && (s.sees || s.canShoot)) {
          if (s.stage === 'hide') peek(e, w, s);
          s.exposed = true;
          s.peekUntil = Math.max(s.peekUntil, now + 3.0);
          return;
        }
      } else if (s.sees && dXZ > 1.5 && dXZ <= 50) {
        const pFwd = w.player.forward;
        const lookDot = (dx * pFwd.x + dz * pFwd.z) / dXZ;
        if (lookDot < 0.28 && (s.canShoot || s.sees)) {
          if (s.stage === 'hide') peek(e, w, s);
          s.peekUntil = Math.max(s.peekUntil, now + 5.0);
          return;
        }
        if (lookDot >= 0.28 && (o.platoon.hasActiveFlanker || o.platoon.hasFlankingShooter)) {
          if (s.stage === 'peek') hide(e, w, s);
          s.nextPeekAt = Math.max(s.nextPeekAt, now + 4.5);
          return;
        }
        if (lookDot >= 0.28 && dXZ > 5.5 && o.platoon.hasMultiSquad) {
          const isDesignatedPinner = q.activePlatoonOrder?.task === 'fix' && s.seat === 1;
          if (!isDesignatedPinner) {
            if (s.stage === 'peek') hide(e, w, s);
            s.nextPeekAt = Math.max(s.nextPeekAt, now + 4.5);
            return;
          }
          if (s.stage === 'peek') {
            s.peekUntil = Math.min(s.peekUntil, now + 0.45);
          } else {
            s.nextPeekAt = Math.max(s.nextPeekAt, now + 3.2);
          }
        }
      }
    }
    // His squad can put him up to it as well (an ambush sprung, everyone at once).
    if (s.stage === 'peek' && (s.posture === 'cover' || s.posture === 'wallLeft' || s.posture === 'wallRight')) lookOut(e, s);
    if (s.stage === 'hide') {
      if (now >= s.nextPeekAt || (s.sees && e.dist < 4 && s.state !== 'panicked')) peek(e, w, s);
    } else if (now >= s.peekUntil) hide(e, w, s);
  },
  frame(e, w, dt) {
    const s = soldierOf(e)!;
    recoverSprint(s, dt);
    if (e.face !== 'lock' || !calm(s)) return;
    if (s.stage === 'hide' && s.wallSide !== 0 && !s.gesture) {
      // Along the wall, toward the end of it he comes out of, with his shoulder on it.
      const at = Math.atan2(s.aim.x - e.position.x, s.aim.z - e.position.z) - s.wallSide * WALL_TURN;
      e.yaw = dampAngle(e.yaw, at, e.def.turn, dt);
      return;
    }
    lookAt(e, s.attention.turnTo(s, w.now) ? s.attention.point : s.aim, dt);
  },
  exit(e) {
    const s = soldierOf(e);
    if (s) {
      s.exposed = s.blind = s.suppressing = false;
      s.wallSide = 0;
      s.gesture = null;
    }
    pose(e, 'stand');
  },
};

/** The last few metres of his way, and they do not lead toward what he is fighting. */
function offTheThreat(e: Enemy, s: Soldier): boolean {
  const dx = s.dest.x - e.position.x, dz = s.dest.z - e.position.z;
  const left = Math.hypot(dx, dz);
  if (left > BACK_OFF || left < 0.3) return false;
  const tx = s.aim.x - e.position.x, tz = s.aim.z - e.position.z;
  return dx * tx + dz * tz < 0.35 * left * Math.hypot(tx, tz);
}

const move: Behaviour = {
  name: 'move',
  score: e => (soldierOf(e)?.task === 'move' ? 1.4 : 0),
  enter(e) {
    const s = soldierOf(e)!;
    e.mode = 'point';
    e.face = 'move';
    s.cowers = null;
    s.kneeling = s.backing = false;
    pose(e, terrified(s) ? 'panicRun' : s.squad.inContact ? 'ready' : 'stand');
  },
  think(e, w) {
    const s = soldierOf(e)!;
    const o = w.enemies.outpost;
    s.stillSince = w.now;
    if (o && o.overtimeActive && !s.squad.breachEntryOpen && s.route.count > 0 && !s.route.done) {
      const tx = s.route.x[s.route.next]!;
      const ty = s.route.y[s.route.next]!;
      const tz = s.route.z[s.route.next]!;
      if (wouldEnterPlayerRoom(e, w, s, tx, ty, tz, 0.95)) {
        e.moveTarget.copy(e.position);
        s.route.clear();
        s.cancelOrder();
        s.task = 'hold';
        if (s.spot && wouldEnterPlayerRoom(e, w, s, s.spot.position.x, s.spot.position.y, s.spot.position.z, 0.8)) {
          s.leaveCover();
        }
        return;
      }
    }
    finishReload(s, w.now);
    // A long move can outlast the magazine. His claimed spot is the destination, not cover he's in yet.
    if (s.mag <= 0 && !s.reloadUntil && !s.silent && !s.throwKind && !e.attack && !s.elite && !terrified(s)) startReload(e, w, s);
    // Sent running with his nerve gone, he runs: no gun up, no looking where he fires. If it comes back before he gets there he
    // has himself in hand by the time he does; if it is only just back, he gathers himself there (`hold`).
    if (terrified(s)) {
      cowerPose(s);
      s.exposed = s.backing = false;
      e.face = 'move';
      return void pose(e, 'panicRun');
    }
    s.cowers = null;
    s.aim.copy(s.foe?.alive ? s.foe.center : s.sees ? w.player.chest : s.squad.threat);
    let canFireMoving = s.sees && s.def.firesOnTheMove;
    if (canFireMoving && o && o.overtimeActive && !o.platoon.habits.has('swordRush') && o.platoon.hasMultiSquad) {
      const pPos = w.player.position;
      const pFwd = w.player.forward;
      const dx = e.position.x - pPos.x;
      const dz = e.position.z - pPos.z;
      const dXZ = Math.hypot(dx, dz);
      if (dXZ > 3.5 && (dx * pFwd.x + dz * pFwd.z) / dXZ >= 0.28) {
        canFireMoving = false;
      }
    }
    s.exposed = canFireMoving && !s.reloadUntil && s.mag > 0;
    // Gun up at a contact he can see. Close to where he is going he backs or sidesteps the rest of the way facing it, and in
    // an ordered withdrawal he does so at the end of every bound. Running to a distant order still leads with the feet.
    const contact = s.squad.inContact || s.sees;
    s.backing = contact && !s.silent && (s.urgency < 2 || s.squad.mode === 'fallback') && offTheThreat(e, s);
    const watching = s.sees && !s.silent && (e.attack || s.backing || (canFireMoving && e.dist < WATCH_RANGE && s.urgency < 2));
    e.face = watching && !s.foe?.alive ? 'player' : e.attack || s.backing ? 'lock' : 'move';
    pose(e, contact ? 'ready' : 'stand');
  },
  frame(e, w, dt) {
    const s = soldierOf(e)!;
    if (s.task !== 'move') return;
    if (e.face === 'lock') lookAt(e, s.aim, dt);
    const sprinting = s.urgency === 2 && !s.backing && !s.sprintSpent && s.sprintLeft > 0 && !s.injuries.breathless;
    if (sprinting) {
      s.sprintLeft = Math.max(0, s.sprintLeft - dt);
      if (!s.sprintLeft) s.sprintSpent = true;
    } else recoverSprint(s, dt);
    e.pace = sprinting ? paceFor(e, SPRINT_SPEED * s.hustle) : s.urgency === 0 ? WALK_SHARE : s.backing && s.urgency === 2 ? Math.min(1, paceFor(e, BACK_SPEED)) : 1;
    if (walkRoute(e, s, w)) {
      s.task = 'hold';
      s.orderLockUntil = 0;
      s.orderPriority = 0;
      e.moveTarget.copy(e.position);
      const arrived = e.position.distanceToSquared(s.dest) < 2.2 * 2.2;
      if (!arrived && !s.hasOrder) {
        s.leaveCover();
        s.route.clear();
        s.squad.thinkAt = w.now;
      }
      if (arrived && s.squad.inContact) w.enemies.outpost!.comms.say('set', s);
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
    pose(e, 'tend');
    w.ctx.audio.play('reload_mag_out', { position: e.center, volume: 0.5, pitch: 0.7 });
  },
  frame(e, w) {
    const s = soldierOf(e)!;
    const b = s.injuries;
    if (b.aidUntil > 0 && w.now >= b.aidUntil) {
      b.aidUntil = 0;
      b.aidReadyAt = w.now + WoundTuning.selfAidRest;
      const dressed = b.worst();
      if (b.dressWorst() && dressed) {
        w.ctx.gore.stopBleed?.(e.char, `${dressed.zone}:${dressed.side}`);
        w.enemies.outpost!.wounds.bandage(s);
      }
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

/** Airlift gives him a route only when he needs to walk to a pickup or an exit. */
const cuffed: Behaviour = {
  name: 'cuffed',
  score: e => (soldierOf(e)?.cuffed ? 8 : 0),
  enter(e) {
    e.mode = 'hold';
    e.face = 'lock';
    if (!e.pinned) pose(e, 'cuffed');
  },
  frame(e, w) {
    const s = soldierOf(e)!;
    if (e.pinned || s.route.done) return;
    if (walkRoute(e, s, w) || s.route.done) {
      s.route.clear();
      e.mode = 'hold';
      e.face = 'lock';
      e.velocity.set(0, 0, 0);
      return;
    }
    e.mode = 'point';
    e.face = 'move';
    e.pace = WALK_SHARE;
    pose(e, 'bound');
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

/** A breather, bent double, looking back the way he came. */
function rest(e: Enemy, s: Soldier, until: number): void {
  e.mode = 'hold';
  e.face = 'player';
  pose(e, 'breather');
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
      if (!w.enemies.outpost!.routeToGate(s)) {
        s.released = false;
        s.surrenderedAt = w.now;
        s.fate = 'surrender';
      }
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
        if (s.corner === 'cower') pose(e, cowerPose(s));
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
      if (walkRoute(e, s, w) && !o.escape(s) && !o.routeToGate(s)) {
        s.released = false;
        s.surrenderedAt = w.now;
        s.fate = 'surrender';
      }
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
    if (e.pressure > DUCK_PRESSURE) s.duckUntil = w.now + DUCK_SECONDS;
    const duck = w.now < s.duckUntil;
    if (duck !== (s.asked === 'fleeDuck')) pose(e, duck ? 'fleeDuck' : 'flee');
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
  s.aidUntil = w.now + TREAT_SECONDS;
  e.mode = 'hold';
  e.face = 'lock';
  pose(e, 'revive');
}

/** Hauls the casualty along behind him, keeping the distance of a pair of arms. */
function haul(e: Enemy, patient: Enemy, w: AiWorld): void {
  const dx = patient.position.x - e.position.x, dz = patient.position.z - e.position.z;
  const d = Math.hypot(dx, dz) || 1;
  dragTarget.set(e.position.x + (dx / d) * DRAG_OFFSET, patient.position.y, e.position.z + (dz / d) * DRAG_OFFSET);
  moveToPose(patient, w, dragTarget, true);
  patient.yaw = Math.atan2(-dx, -dz);
}

/** Reach him, get him behind something if he is lying in the open, then bring him back. */
const aid: Behaviour = {
  name: 'aid',
  // The Combat Medic has a way of his own (medic.ts).
  score: e => (soldierOf(e)?.patient && soldierOf(e)!.role !== 'medic' ? 3 : 0),
  enter(e, w) {
    const s = soldierOf(e)!;
    s.aidStage = 'reach';
    s.aidStalls = 0;
    if (e.attack) finishAttack(e, w, true);
    s.exposed = s.suppressing = s.blind = false;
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
      haul(e, patient.e, w);
      if (walkRoute(e, s, w)) beginTreatment(e, w, s);
    } else if (w.now >= s.aidUntil) {
      o.wounds.revive(patient, patient.e.maxHealth * REVIVE_HEALTH);
      // Back up: "You're good. Up." -> "I owe you one." Or patched but he cannot stand: "You're gonna be fine." -> "Don't lie to me."
      o.comms.talk.rescue(patient.downed ? 'stable' : 'up', s, patient);
      if (!patient.downed) o.nerve.healed(patient, s);
      else o.propUp(patient);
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
export const SOLDIER_BEHAVIOURS: Behaviour[] = [panic(), scorched(), ...fireBehaviours(walkRoute), bolted(), downed, vaultBehaviour(), cuffed, held, ...nerveBehaviours(walkRoute), surrender, flee,
  ...lastBehaviours(walkRoute), ...medicBehaviours({ walkRoute, haul, lookAt }), aid, ...momentBehaviours(walkRoute), scramble, selfAid, posted,
  escortBehaviour({ walkRoute, reload: (e, s, w) => {
    finishReload(s, w.now);
    if (s.mag <= 0 && s.reloadUntil === 0 && !e.attack) startReload(e, w, s);
  } }), move, hold];

/** Down behind his wall, now: somebody has a gun on him (moments.ts). */
export function goToGround(e: Enemy, w: AiWorld, s: Soldier): void {
  if (s.task === 'hold' && s.spot) hide(e, w, s);
}
