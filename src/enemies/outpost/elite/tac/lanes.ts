/**
 * Lines of fire. A gun behind the formation fires only past its friends: a man whose line crosses a friend (or the wide
 * face of a friend's shield) holds, a burst already running is checked, and everyone else's place is moved out of a
 * running gun's lane ("clear the seam").
 */
import * as THREE from 'three';
import { muzzleOf } from '../../../attacks';
import { finishAttack } from '../../../brain';
import type { Soldier } from '../../soldier';
import { shieldWidth } from '../shield';
import { ELITE_SHIELD } from '../plan';
import { laneBlockedBy, segmentDistance, type LaneBody } from './geometry';
import { FORM } from './numbers';
import { onJob, type TeamBrain } from './state';
import type { Tac } from './tac';

const _muzzle = new THREE.Vector3();
const _to = new THREE.Vector3();
const _chest = new THREE.Vector3();
const _body: LaneBody = { x: 0, y: 0, z: 0, r: 0.5 };
const _along = { t: 0 };
/** Bursts that run along `aimDir` and may be checked mid-burst, and every gun that may be checked as it comes up. */
const BURSTS: ReadonlySet<string> = new Set(['eliteFlail', 'eliteMinigun', 'eliteSmg', 'eliteMedic', 'eliteCarbine', 'eliteSidearm', 'eliteFlame']);
const GUNS: ReadonlySet<string> = new Set([...BURSTS, 'eliteShotgun', 'eliteRocket', 'eliteMarksman']);

/** True when any other man (not `self`) stands in the line from `from` to `to`. */
export function friendInLine(tac: Tac, self: Soldier, from: THREE.Vector3, to: THREE.Vector3): boolean {
  const soldiers = tac.o.soldiers;
  const reach = from.distanceTo(to) + 2;
  for (let i = 0; i < soldiers.length; i++) {
    const m = soldiers[i]!;
    if (m === self || !m.e.alive || m.downed) continue;
    const p = m.e.position;
    if (Math.abs(p.x - from.x) > reach || Math.abs(p.z - from.z) > reach) continue;
    _body.x = p.x;
    _body.y = p.y;
    _body.z = p.z;
    _body.r = FORM.laneRadius;
    if (laneBlockedBy(from.x, from.y, from.z, to.x, to.y, to.z, _body)) return true;
    // A wide shield is a wall of its own: no round of ours through its face.
    if (m.elite?.id === 'elite_riot' && m.e.shield) {
      _body.x = p.x + Math.sin(m.e.yaw) * ELITE_SHIELD.forward;
      _body.z = p.z + Math.cos(m.e.yaw) * ELITE_SHIELD.forward;
      _body.r = shieldWidth(m.e.eliteBody?.fold ?? 0) / 2 + FORM.shieldMargin;
      if (laneBlockedBy(from.x, from.y, from.z, to.x, to.y, to.z, _body)) return true;
    }
  }
  return false;
}

/**
 * The chest of the player this man is on. In co-op each man has his own (`Enemy.quarry`), and the frame's check runs with
 * the sense pointed at nobody in particular.
 */
function chestOf(tac: Tac, s: Soldier, out: THREE.Vector3): THREE.Vector3 {
  const quarry = tac.w.ctx.coop ? s.e.quarry : null;
  if (!quarry) return out.copy(tac.w.player.chest);
  out.copy(quarry.position);
  out.y += 1;
  return out;
}

/** The man's gun, and the player's chest from it: what his next burst would be fired along. */
function line(tac: Tac, s: Soldier, from: THREE.Vector3, to: THREE.Vector3): void {
  muzzleOf(s.e, from);
  // A muzzle far from the man means the body has not been posed yet: take it from his shoulder.
  if (Math.hypot(from.x - s.e.position.x, from.z - s.e.position.z) > 2) from.set(s.e.position.x, s.e.position.y + 1.35, s.e.position.z);
  if (s.sees) chestOf(tac, s, to);
  else to.copy(s.aim);
}

/** Every frame: a gun already going with a friend now in its line stops ("check fire"). */
export function checkFire(tac: Tac): void {
  for (const s of tac.host.soldiers) {
    const e = s.e;
    const a = e.attack;
    // A man on a survival job fires only what that job calls for (a mercy shot is meant to go where it goes).
    if (!a || !GUNS.has(a.name) || !s.fighting || onJob(s)) continue;
    const running = e.attackPhase === 'active' && BURSTS.has(a.name);
    if (!running && !(e.attackPhase === 'windup' && a.name !== 'eliteMinigun')) continue;
    muzzleOf(e, _muzzle);
    chestOf(tac, s, _chest);
    if (s.sees) _to.copy(_chest);
    else _to.copy(s.aim);
    // A running burst is wherever the gun is held now, which a slow traverse can leave behind the target.
    if (running) {
      const d = Math.max(4, Math.hypot(_chest.x - _muzzle.x, _chest.z - _muzzle.z));
      _to.copy(_muzzle).addScaledVector(e.aimDir, d);
    }
    if (!friendInLine(tac, s, _muzzle, _to)) continue;
    finishAttack(e, tac.w, true);
    tac.stats.checkFires++;
    s.elite.tactics.laneClear = false;
    s.exposed = false;
  }
}

export function readLanes(tac: Tac, b: TeamBrain, men: readonly Soldier[], now: number): void {
  for (const s of men) {
    const t = s.elite!.tactics;
    if (t.fire === 'hold') {
      t.blockedSince = -1;
      t.laneClear = true;
      continue;
    }
    line(tac, s, _muzzle, _to);
    const clear = !friendInLine(tac, s, _muzzle, _to);
    if (clear) t.blockedSince = -1;
    else if (t.blockedSince < 0) {
      t.blockedSince = now;
      tac.stats.laneHolds++;
    }
    t.laneClear = clear;
    if (!clear) s.exposed = false;
    // The gun's lane is the one the others keep out of.
    if (t.kind === 'gun' || (t.kind === 'point' && s.def.base)) {
      b.laneFrom.copy(_muzzle);
      b.laneTo.copy(_to);
      b.laneUntil = now + 0.5;
      if (clear && s.sees && s.firedAt > now - 0.4) tac.host.say(s, 'gapFire');
    }
  }
}

/** Anyone told to stand in a running gun's lane stands a step to his own side of it instead. */
export function keepLanesClear(tac: Tac, b: TeamBrain, men: readonly Soldier[]): void {
  if (tac.w.now >= b.laneUntil) return;
  const ax = b.laneFrom.x, az = b.laneFrom.z, bx = b.laneTo.x, bz = b.laneTo.z;
  const dx = bx - ax, dz = bz - az;
  const length = Math.hypot(dx, dz);
  if (length < 3) return;
  const nx = -dz / length, nz = dx / length;
  for (const s of men) {
    const t = s.elite!.tactics;
    if (!t.hasGoal || t.kind === 'gun' || t.kind === 'point') continue;
    const d = segmentDistance(ax, az, bx, bz, t.goal.x, t.goal.z, _along);
    const at = _along.t * length;
    if (d >= 1 || at < 0.8 || at > length - 1.2) continue;
    const side = (t.goal.x - ax) * nx + (t.goal.z - az) * nz >= 0 ? 1 : -1;
    const x = ax + dx * _along.t + nx * side * 1.15;
    const z = az + dz * _along.t + nz * side * 1.15;
    _to.set(x, t.goal.y, z);
    if (tac.snap(_to, 0.8)) t.goal.copy(_to);
  }
}
