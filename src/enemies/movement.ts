/**
 * Steering. Enemies have no physics bodies: they read the flow field, push apart from each other, and stay on the
 * ground through nav height. Every frame this does a little arithmetic per enemy; anything costlier is cached.
 */
import * as THREE from 'three';
import { clearRise, slideBody, sweepBody } from '../characters/bodyCollision';
import { CG, type DamageInfo, type RayHit } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { clamp, damp, dampAngle, lerp, wrapAngle } from '../core/math';
import { moveShare } from '../gore/stand';
import { shout } from './attacks';
import { CRAWL_SPEED } from './wounds/crawlPace';
import type { Enemy } from './Enemy';
import { conditionOf } from './reactions';
import type { AiWorld } from './aiWorld';

export const GRAVITY = -28;
/** Tallest rise walked up without a jump. */
const STEP_UP = 0.75;
/** A drop bigger than this is a fall, not a step. */
const STEP_DOWN = 0.9;
/** Jump links: how far ahead and how high an enemy can reach when the flow runs into a ledge. */
const JUMP_REACH = 4;
const JUMP_HEIGHT = 7;
const GROUND_SAMPLE_STEP = 0.3;
const GROUND_SAMPLE_STEP_SQ = GROUND_SAMPLE_STEP * GROUND_SAMPLE_STEP;
/** Gap bodies keep from each other. Tight enough that a pack reads as one mass. */
const SEPARATION_GAP = 0.55;
/** How hard a crowd jostles, in m/s, before the body's own top speed caps it. */
const SEPARATION_PACE = 3.5;
const WALL_PROBE_SECONDS = 0.25;
const WALL_PROBE_REACH = 1.3;
/** Below every floor on any map. A body under this has fallen out of the world. */
const FELL_OUT_Y = -40;
/** How far from a pad's own node an enemy walks before it just leaps for the far end. */
const PAD_MISS_HOPS = 1;
/** Rate catch steps run out of speed, in 1/s. A second of steps, not a slide. */
const REEL_DECAY = 2.6;

const _d = new THREE.Vector3();
const _sep = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _pad = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const _rayHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _fallDamage: DamageInfo = {
  amount: 0,
  type: 'true',
  source: 'fell',
  point: new THREE.Vector3(),
  dir: new THREE.Vector3(0, 1, 0),
  force: 0,
  gib: false,
};

/** Kills a falling enemy cleanly if the map defines a lethal kill-plane (`killY`). */
function fellBelowKillPlane(e: Enemy, w: AiWorld): boolean {
  const killY = w.ctx.world.objects?.killY;
  if (typeof killY !== 'number' || e.position.y > killY) return false;
  if (!e.alive || e.def.id === 'drone') return false;
  _fallDamage.amount = e.health + 1;
  _fallDamage.point.copy(e.center);
  w.enemies.applyDamage(e, _fallDamage);
  return true;
}

/** Sets a ballistic arc that lands on `target` after `seconds`, with `apex` metres of extra rise. */
export function leapTo(e: Enemy, target: THREE.Vector3, seconds: number, apex = 1): void {
  const t = Math.max(seconds, 0.1);
  e.velocity.x = (target.x - e.position.x) / t;
  e.velocity.z = (target.z - e.position.z) / t;
  // Rise needed to reach the target height at t, plus a term for a visible arc.
  e.verticalSpeed = (target.y - e.position.y) / t - 0.5 * GRAVITY * t + (apex > 0 ? apex * 0.5 : 0);
  e.airborne = true;
  e.ballistic = true;
  e.flightLeft = t;
  e.leapTarget.copy(target);
}

function flowInto(e: Enemy, w: AiWorld, out: THREE.Vector3): void {
  // A hologram decoy: the flow field leads to the real player, so with a clear line the enemy walks straight at the hologram.
  if (w.player.decoy && e.hasLos) {
    out.subVectors(w.player.position, e.position);
    out.y = 0;
    if (out.lengthSq() > 1e-4) {
      out.normalize();
      return;
    }
  }
  if (w.ctx.coop?.world?.steer(e, out)) return;
  const nav = w.ctx.world.nav;
  if (nav.flowDirection(e.position, out)) return;
  // Knocked off the graph or dropped outside it: head for the nearest walkable cell, then the player.
  if (nav.nearest(e.position, 14, _p)) out.subVectors(_p, e.position);
  else out.subVectors(w.player.position, e.position);
  out.y = 0;
  out.normalize();
}

/** Uphill on the path-distance field: a real retreat that follows corridors, not a walk into the nearest wall. */
function fleeInto(e: Enemy, w: AiWorld, out: THREE.Vector3): void {
  const nav = w.ctx.world.nav;
  const here = nav.pathDistance(e.position);
  let best = here;
  let bx = 0;
  let bz = 0;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + e.uid;
    _p.set(e.position.x + Math.sin(a) * 2.5, e.position.y + 0.4, e.position.z + Math.cos(a) * 2.5);
    const d = nav.pathDistance(_p);
    if (Number.isFinite(d) && d > best) {
      best = d;
      bx = Math.sin(a);
      bz = Math.cos(a);
    }
  }
  if (bx === 0 && bz === 0) {
    out.subVectors(e.position, w.player.position);
    out.y = 0;
    out.normalize();
  } else out.set(bx, 0, bz);
}

/**
 * Point, orbit and flee moves skip the field, and the node grid is too coarse to see a thin wall.
 * A short budgeted ray catches those. Flow never needs it.
 */
function probeWall(e: Enemy, w: AiWorld): void {
  if (w.now < e.probeAt || w.now < e.flowUntil || !w.director.spendRay()) return;
  e.probeAt = w.now + WALL_PROBE_SECONDS;
  _p.copy(e.position);
  _p.y += 1;
  const physics = w.ctx.physics;
  const hit = typeof physics.raycastInto === 'function'
    ? physics.raycastInto(_p, e.desired, WALL_PROBE_REACH, CG.World, _rayHit)
    : physics.raycast(_p, e.desired, WALL_PROBE_REACH) !== null;
  if (!hit) return;
  if (e.mode === 'orbit') e.orbitDir = -e.orbitDir;
  else e.flowUntil = w.now + 1.2;
}

function desiredDirection(e: Enemy, w: AiWorld, dt: number): number {
  const d = e.desired;
  const player = w.player.position;
  let mode = e.mode;
  if (w.now < e.flowUntil) mode = 'flow';
  switch (mode) {
    case 'flow': {
      flowInto(e, w, d);
      if (e.weave > 0) {
        e.weavePhase += dt * 2.2;
        const a = Math.sin(e.weavePhase + e.uid) * e.weave;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const x = d.x * c + d.z * s;
        d.z = d.z * c - d.x * s;
        d.x = x;
      }
      return 1;
    }
    case 'point': {
      d.subVectors(e.moveTarget, e.position);
      d.y = 0;
      const len = d.length();
      if (len < 0.4) {
        d.set(0, 0, 0);
        return 0;
      }
      d.multiplyScalar(1 / len);
      return clamp(len / 1.5, 0.35, 1);
    }
    case 'orbit': {
      _p.subVectors(e.position, player);
      _p.y = 0;
      const r = _p.length() || 1;
      _p.multiplyScalar(1 / r);
      d.set(_p.z * e.orbitDir, 0, -_p.x * e.orbitDir);
      d.addScaledVector(_p, clamp((e.orbitRadius - r) * 0.5, -1, 1)).normalize();
      return 1;
    }
    case 'flee':
      e.timerB -= dt;
      if (e.timerB <= 0) {
        e.timerB = 0.35;
        fleeInto(e, w, e.scratchPoint);
      }
      d.copy(e.scratchPoint);
      return 1;
    case 'hold':
    default:
      d.set(0, 0, 0);
      return 0;
  }
}

function separate(e: Enemy, w: AiWorld, alive: readonly Enemy[]): void {
  _sep.set(0, 0, 0);
  const px = e.position.x;
  const py = e.position.y;
  const pz = e.position.z;
  const r = e.def.radius;
  const grid = w.enemies?.grid;
  if (grid && alive === w.enemies.alive) {
    grid.ensure(alive);
    grid.accumulateSeparation(e, px, py, pz, r, SEPARATION_GAP, _sep);
  } else {
    for (let i = 0; i < alive.length; i++) {
      const o = alive[i]!;
      if (o === e || o.airborne) continue;
      const dx = px - o.position.x;
      const dz = pz - o.position.z;
      const reach = r + o.def.radius + SEPARATION_GAP;
      const d2 = dx * dx + dz * dz;
      if (d2 > reach * reach || Math.abs(py - o.position.y) > 2) continue;
      const d = Math.sqrt(d2) || 0.01;
      const push = (1 - d / reach) * (o.def.radius / r);
      // Half straight apart and half sideways by uid: crowds flow past each other rather than bounce off.
      const tangent = e.uid < o.uid ? 0.6 : -0.6;
      _sep.x += ((dx / d) - (dz / d) * tangent) * push;
      _sep.z += ((dz / d) + (dx / d) * tangent) * push;
    }
  }
  // Capped, or the sum of its neighbours flings a body in the middle of a pack faster than it can walk.
  const crowd2 = _sep.x * _sep.x + _sep.z * _sep.z;
  if (crowd2 > 1) _sep.multiplyScalar(1 / Math.sqrt(crowd2));
  // Stand off the player so nobody clips into the camera. Lunges are ballistic and skip this.
  const dxp = px - w.player.position.x;
  const dzp = pz - w.player.position.z;
  const personal = r + 0.7;
  const dp2 = dxp * dxp + dzp * dzp;
  if (dp2 < personal * personal) {
    const dp = Math.sqrt(dp2) || 0.01;
    const push = (1 - dp / personal) * 2.5;
    _sep.x += (dxp / dp) * push;
    _sep.z += (dzp / dp) * push;
  }
}

const travel = new THREE.Vector3();

function heightOf(e: Enemy): number {
  return Math.min(e.def?.ducks ?? Infinity, e.char.rig?.height ?? e.def.eyeHeight + 0.2) * (e.maim?.legs === 0 || e.char.anim?.prone ? 0.36 : 1);
}

/** Scripted poses, rescues and carries can move the root outside the steering update. */
export function moveToPose(e: Enemy, w: AiWorld, target: THREE.Vector3, prone = false): void {
  const height = prone ? e.char.rig.height * 0.36 : heightOf(e);
  // A downward key on a planted foot must still allow travel along the floor.
  travel.subVectors(target, e.position).setY(0);
  slideBody(w.ctx.physics, e.position, height, travel, 0.06);
  e.position.add(travel);
  const dy = target.y - e.position.y;
  if (dy === 0) return;
  const hit = sweepBody(w.ctx.physics, e.position, height, travel.set(0, dy, 0));
  e.position.y += dy * (hit?.fraction ?? 1);
}

/** A nearby nav cell can still be on the far side of a wall. */
/** Would his body be inside something solid, stood here? Something may have been put down on top of him. */
export function wedged(e: Enemy, w: AiWorld, at: THREE.Vector3 = e.position): boolean {
  const h = heightOf(e);
  const step = Math.min(h * 0.42, STEP_UP);
  const half = (h - step) * 0.5;
  const radius = Math.min(h * 0.15, half);
  return w.ctx.physics.overlapCapsule?.(travel.set(at.x, at.y + step + half, at.z), radius, half - radius, CG.World) ?? false;
}

export function reachableStep(e: Enemy, w: AiWorld, to: THREE.Vector3): boolean {
  if (e.combatBounds && !e.combatBounds.containsPoint(to)) return false;
  if (Math.abs(to.y - e.position.y) > STEP_UP) return false;
  const h = heightOf(e);
  return !sweepBody(w.ctx.physics, e.position, h, travel.subVectors(to, e.position), Math.min(h * 0.42, STEP_UP));
}

function integrateAir(e: Enemy, w: AiWorld, dt: number): void {
  const pushDecay = Math.exp(-7 * dt);
  const reelDecay = Math.exp(-2.6 * dt);
  e.push.multiplyScalar(pushDecay);
  e.reel.multiplyScalar(reelDecay);
  e.verticalSpeed += GRAVITY * dt;
  const height = heightOf(e);
  const physics = w.ctx.physics;
  const outpost = w.enemies?.outpost;
  travel.set((e.velocity.x + e.push.x + e.reel.x) * dt, 0, (e.velocity.z + e.push.z + e.reel.z) * dt);
  if (e.flightLeft > 0) {
    e.flightLeft -= dt;
    if (e.flightLeft <= 0) {
      // Include the landing correction in the sweep. Never warp to a target after hitting a wall.
      travel.subVectors(e.leapTarget, e.position).setY(0);
      e.velocity.x = e.velocity.z = 0;
    }
  }
  if (outpost?.blocksRoomEntry(e, e.position.x + travel.x, e.position.z + travel.z)) {
    travel.setScalar(0);
    e.velocity.x = e.velocity.z = e.push.x = e.push.z = e.flightLeft = 0;
  } else if (slideBody(physics, e.position, height, travel, 0.04)) {
    e.flightLeft = 0;
  }
  e.position.add(travel);
  const before = e.position.y;
  travel.set(0, e.verticalSpeed * dt, 0);
  // Cast just the leading cap vertically. A flank already brushing a wall at takeoff
  // must not be mistaken for a ceiling.
  const r = height * 0.17;
  _p.copy(e.position);
  _p.y += e.verticalSpeed > 0 ? height - r : r + 0.02;
  const hit = physics?.sweepCapsule?.(_p, r, 0, travel, CG.World, false);
  e.position.y += travel.y * (hit?.fraction ?? 1);
  if (fellBelowKillPlane(e, w)) return;
  if (e.verticalSpeed > 0) {
    if (hit) {
      e.position.y -= 0.012;
      e.verticalSpeed = e.flightLeft = 0;
    }
    return;
  }
  // groundHeight itself allows half a metre above the query. Only land on floors crossed on the way down.
  let ground = hit && hit.normal.y > 0.45 ? e.position.y + 0.02
    : w.ctx.world.nav.groundHeight(e.position.x, before - 0.45, e.position.z);
  if (ground > before + 0.06) ground = NaN;
  if (Number.isNaN(ground)) {
    // Over a hole with no floor below. Nearest ground if there is any, or a body that can never land stalls the wave.
    if (e.position.y >= FELL_OUT_Y) return;
    if (w.ctx.world.nav.nearest(e.position, 60, _p)) e.position.copy(_p);
    else w.enemies.rescue(e);
    return;
  }
  if (e.position.y <= ground) {
    e.position.y = ground;
    e.groundY = ground;
    const impact = -e.verticalSpeed;
    e.airborne = false;
    e.ballistic = false;
    e.verticalSpeed = e.flightLeft = 0;
    e.groundSampleAt.set(e.position.x, e.position.z);
    if (impact > 7) e.char.anim.play('land', 1.3);
  }
}

/** Runs the flow into a ledge: look for a landing above it. This is how drops and jump links read from the field. */
function tryJumpUp(e: Enemy, w: AiWorld, dir: THREE.Vector3): boolean {
  if (e.footbound || e.maim.legs < 2 || !w.director.spendRay()) return false;
  const nav = w.ctx.world.nav;
  const x = e.position.x + dir.x * JUMP_REACH;
  const z = e.position.z + dir.z * JUMP_REACH;
  const landing = nav.groundHeight(x, e.position.y + JUMP_HEIGHT, z);
  if (Number.isNaN(landing)) return false;
  const rise = landing - e.position.y;
  if (rise < STEP_UP || rise > JUMP_HEIGHT) return false;
  const outpost = w.enemies?.outpost;
  if (outpost && outpost.blocksRoomEntry(e, x, z)) return false;
  // An upper storey is not a ledge if the ceiling is in the way.
  if (clearRise(w.ctx.physics, e.position, heightOf(e), rise) < rise) return false;
  _q.set(x, landing, z);
  e.char.anim.play('leap');
  leapTo(e, _q, clamp(0.45 + rise * 0.07, 0.45, 0.9), 1);
  return true;
}

/** Lets him fall when there is nothing under his feet any more: standing still, he would never have looked. */
export function loseFooting(e: Enemy, w: AiWorld): void {
  if (e.airborne || e.pinned || e.carried) return;
  _p.copy(e.position).y += 0.6;
  if (w.ctx.physics.raycastInto(_p, DOWN, 0.6 + STEP_DOWN, CG.World, _rayHit)) return;
  e.airborne = true;
  e.verticalSpeed = 0;
  e.groundSampleAt.set(1e9, 1e9);
}

export function updateMovement(e: Enemy, w: AiWorld, dt: number, alive: readonly Enemy[]): void {
  if (e.pinned) {
    updateFacing(e, w, dt);
    return;
  }
  if (fellBelowKillPlane(e, w)) return;
  if (e.airborne) {
    integrateAir(e, w, dt);
    return;
  }

  const stunned = e.stagger > 0;
  const throttle = stunned ? 0 : desiredDirection(e, w, dt);
  if (throttle > 0 && e.mode !== 'flow') probeWall(e, w);
  // Getting up is keyed to the root, so nothing may jostle it, or its feet slide on the floor.
  if (e.dummy || e.rising > 0) _sep.set(0, 0, 0);
  else separate(e, w, alive);

  let speed = e.def.speed * e.speedMul * e.pace * throttle * (1 + e.buff * 0.12);
  if (e.attack) speed *= e.attack.moveMul;
  // On its muscles (gore overhaul 2, stage 4a) it moves on purpose only as far as its body's strength lets it.
  if (e.physical) speed *= moveShare(e.bodyStrength);
  speed *= gaitSpeed(e, dt);

  const d = e.desired;
  const accel = e.def.accel;
  const jostle = Math.min(e.def.speed, SEPARATION_PACE);
  let tx = d.x * speed + _sep.x * jostle;
  let tz = d.z * speed + _sep.z * jostle;
  // A crowd steers a body. It must never carry one past its own walking speed.
  const top = Math.max(speed, jostle);
  const wanted2 = tx * tx + tz * tz;
  if (wanted2 > top * top) {
    const k = top / Math.sqrt(wanted2);
    tx *= k;
    tz *= k;
  }
  e.velocity.x = damp(e.velocity.x, tx, accel, dt);
  e.velocity.z = damp(e.velocity.z, tz, accel, dt);

  // Knockback bleeds off quickly so a heavy hit shoves without sliding the enemy around like ice.
  const rate = Math.exp(-7 * dt);
  e.push.x *= rate;
  e.push.z *= rate;
  e.reel.multiplyScalar(Math.exp(-REEL_DECAY * dt));

  const pushedX = e.push.x + e.reel.x, pushedZ = e.push.z + e.reel.z;
  travel.set((e.velocity.x + pushedX) * dt, 0, (e.velocity.z + pushedZ) * dt);
  if (e.physical) w.ctx.gore.stanceTravel?.(e.char, dt, pushedX, pushedZ, travel);
  moveOnGround(e, w, travel.x, travel.z, dt, speed);
  updateFacing(e, w, dt);
}

/** Maimed gaits pull in pulses. The rhythm is what makes a crawler look like it is dragging itself. */
function gaitSpeed(e: Enemy, dt: number): number {
  const m = e.maim;
  if (m.legs === 2) return 1;
  if (m.legs === 1) {
    e.gaitPhase += dt * 4;
    const s = Math.sin(e.gaitPhase);
    return s > 0 ? 0.3 + s * 1.2 : 0.25;
  }
  e.gaitPhase += dt * (m.arms === 0 ? 5 : 3.2);
  const s = Math.sin(e.gaitPhase);
  return s > 0 ? 0.15 + s * s * 1.9 : 0.05;
}

/**
 * Pads throw enemies exactly as they throw the player: gravity is the same, so the flight matches the arc the map
 * was tuned and swept for. An enemy that comes in off the pad's edge still has to go, so it leaps for the far end.
 */
function takePad(e: Enemy, w: AiWorld): boolean {
  const { world, audio, fx } = w.ctx;
  if (world.objects.padAt(e.position, _pad)) {
    e.velocity.x = _pad.x;
    e.velocity.z = _pad.z;
    e.verticalSpeed = _pad.y;
    e.flightLeft = 0;
    e.airborne = e.ballistic = true;
    w.enemies.linksTaken++;
    fx.jumpPad(e.position, UP);
    audio.play('jump_pad', { position: e.position });
    shout(e, w, e.def.voice.bark, 0.5);
    return true;
  }
  if (world.nav.linkAhead(e.position, _q, PAD_MISS_HOPS) !== 'pad') return false;
  leapAcross(e, w, 3);
  return true;
}

function leapAcross(e: Enemy, w: AiWorld, apex: number): void {
  const reach = Math.hypot(_q.x - e.position.x, _q.z - e.position.z);
  const rise = Math.max(0, _q.y - e.position.y);
  e.char.anim.play('leap');
  w.enemies.linksTaken++;
  leapTo(e, _q, clamp(0.4 + reach * 0.05 + rise * 0.05, 0.45, 1.8), apex);
}

/**
 * Jump and pad links are the only flow steps a walker cannot just walk. A crawler still takes them: it has arms to
 * haul itself up a ledge, and a pad throws whatever is on it.
 */
function crossLink(e: Enemy, w: AiWorld): boolean {
  if (e.mode !== 'flow' && w.now >= e.flowUntil) return false;
  const kind = w.ctx.world.nav.linkAhead(e.position, _q, 2);
  if (kind === 'pad') return takePad(e, w);
  if (kind !== 'jump') return false;
  const outpost = w.enemies?.outpost;
  if (outpost && outpost.blocksRoomEntry(e, _q.x, _q.z)) return false;
  leapAcross(e, w, 1);
  return true;
}

/** Floor height of a step, or NaN when a wall or a ledge too high to step up is in the way. */
function stepHeight(e: Enemy, w: AiWorld, x: number, z: number): number {
  const ground = w.ctx.world.nav.groundHeight(x, e.position.y + STEP_UP + 0.4, z);
  return ground - e.position.y > STEP_UP ? NaN : ground;
}

function moveOnGround(e: Enemy, w: AiWorld, stepX: number, stepZ: number, dt: number, wanted: number): void {
  if (wanted > 0.5 && crossLink(e, w)) return;
  let nx = e.position.x + stepX;
  let nz = e.position.z + stepZ;

  // Overtime room-entry discipline: non-breach soldiers outside the player's indoor room slide along the threshold instead of jostling in dry.
  const outpost = w.enemies?.outpost;
  if (outpost && outpost.blocksRoomEntry(e, nx, nz)) {
    if (!outpost.blocksRoomEntry(e, nx, e.position.z)) {
      nz = e.position.z;
      e.velocity.z = 0;
    } else if (!outpost.blocksRoomEntry(e, e.position.x, nz)) {
      nx = e.position.x;
      e.velocity.x = 0;
    } else {
      nx = e.position.x;
      nz = e.position.z;
      e.velocity.x = e.velocity.z = 0;
    }
  }

  const height = heightOf(e);
  travel.set(nx - e.position.x, 0, nz - e.position.z);
  if (slideBody(w.ctx.physics, e.position, height, travel, Math.min(height * 0.42, STEP_UP))) {
    nx = e.position.x + travel.x;
    nz = e.position.z + travel.z;
  }
  const gdx = nx - e.groundSampleAt.x;
  const gdz = nz - e.groundSampleAt.y;
  if (gdx * gdx + gdz * gdz >= GROUND_SAMPLE_STEP_SQ) {
    let ground = stepHeight(e, w, nx, nz);
    if (Number.isNaN(ground)) {
      // Corners get cut because flow looks a few cells ahead. Sliding along the wall keeps the crowd moving.
      ground = stepHeight(e, w, nx, e.position.z);
      if (!Number.isNaN(ground)) nz = e.position.z;
      else {
        ground = stepHeight(e, w, e.position.x, nz);
        if (!Number.isNaN(ground)) nx = e.position.x;
      }
    }
    if (Number.isNaN(ground)) {
      if (!tryJumpUp(e, w, e.desired)) blocked(e, w, dt, wanted);
      return;
    }
    if (e.position.y - ground > STEP_DOWN) {
      e.airborne = true;
      e.verticalSpeed = 0;
      e.position.x = nx;
      e.position.z = nz;
      return;
    }
    const rise = ground - e.position.y;
    if (rise > 0.01 && clearRise(w.ctx.physics, _q.set(nx, e.position.y, nz), height, rise) < rise) {
      blocked(e, w, dt, wanted);
      return;
    }
    e.groundY = ground;
    e.groundSampleAt.set(nx, nz);
  }

  e.position.x = nx;
  e.position.z = nz;
  e.position.y = damp(e.position.y, e.groundY, 22, dt);
  trackProgress(e, w, dt, wanted);
}

function blocked(e: Enemy, w: AiWorld, dt: number, wanted: number): void {
  e.velocity.x = e.velocity.z = 0;
  trackProgress(e, w, dt, wanted);
}

/**
 * Point moves can be walled off because they skip the field, so they fall back to flow, which always has a route.
 * If flow itself stalls the enemy has been shoved into geometry; it goes back to the nearest node.
 */
function trackProgress(e: Enemy, w: AiWorld, dt: number, wanted: number): void {
  if (wanted < 0.5) {
    e.stuck = 0;
    return;
  }
  const pdx = e.position.x - e.lastProgress.x;
  const pdz = e.position.z - e.lastProgress.z;
  const thresh = wanted * 0.25;
  if (pdx * pdx + pdz * pdz > thresh * thresh) {
    e.stuck = 0;
    e.lastProgress.copy(e.position);
    return;
  }
  e.stuck += dt;
  if (e.stuck < 0.8) return;
  e.stuck = 0;
  e.lastProgress.copy(e.position);
  if (e.mode === 'flow' || w.now < e.flowUntil) {
    if (w.ctx.world.nav.nearest(e.position, 3, _p) && reachableStep(e, w, _p)) {
      const outpost = w.enemies?.outpost;
      if (outpost && outpost.blocksRoomEntry(e, _p.x, _p.z)) return;
      e.position.copy(_p);
      e.groundY = _p.y;
      e.groundSampleAt.set(_p.x, _p.z);
    }
  } else e.flowUntil = w.now + 1.6;
}

/** Radians per second at the height of a pull, for a man on the floor with no health left and with all of it. */
const FLOOR_TURN = [1.2, 2.2] as const;

/**
 * How fast a man lying down can haul himself round: in the pulls he crawls in (`gaitSpeed`), harder work the worse he is hurt,
 * and crawling, no sooner than he gets going by his own measure (`own`, his pace against two good arms'). He has 1.2 rad of aim
 * either side of that to follow a player with.
 */
function floorTurn(e: Enemy, own: number): number {
  const pull = Math.max(0, Math.sin(e.gaitPhase));
  const going = e.face === 'move' ? clamp((Math.hypot(e.velocity.x, e.velocity.z) / own - 0.4) / 0.6) : 1;
  return lerp(FLOOR_TURN[0], FLOOR_TURN[1], clamp(e.health / e.maxHealth)) * (0.5 + 0.5 * pull * pull) * going;
}

/** Radians per second a man getting up off the floor turns at, in between: hardly on his hands and knees, more as he stands. */
const RISING_TURN = [0.25, 2.4] as const;

/** Against a crawl on two good arms, 0.1 to 1: a man on one arm with a broken back never got fast enough to turn at all. */
const ownPace = (e: Enemy): number =>
  clamp((e.def.speed * e.speedMul * e.pace * (e.physical ? moveShare(e.bodyStrength) : 1)) / CRAWL_SPEED, 0.1, 1);

function updateFacing(e: Enemy, w: AiWorld, dt: number): void {
  let target = e.yaw;
  const floored = e.maim.legs === 0 && w.enemies?.outpost?.wounds.bodyOf(e)?.floored === true;
  const own = floored ? ownPace(e) : 1;
  if (e.face === 'player') {
    target = Math.atan2(w.player.position.x - e.position.x, w.player.position.z - e.position.z);
  } else if (e.face === 'move') {
    const vx = e.velocity.x;
    const vz = e.velocity.z;
    if (vx * vx + vz * vz > 0.25 * own * own) target = Math.atan2(vx, vz);
  } else return;
  const turn = e.shieldBroken > 0 ? e.def.turn * 0.15 : e.def.turn;
  const was = e.yaw;
  e.yaw = dampAngle(e.yaw, target, turn, dt);
  if (floored || (e.rising > 0 && DevFlags.recovery === 'between' && conditionOf(e))) {
    // On his hands and knees he comes round as fast as they take him, and he is not spun to face the player on the spot.
    const most = (floored ? floorTurn(e, own) : lerp(RISING_TURN[1], RISING_TURN[0], clamp(e.rising / 0.7))) * dt;
    e.yaw = was + clamp(wrapAngle(e.yaw - was), -most, most);
  }
}

/** True when a short straight walk from the enemy in `dir` stays on floor of about the same height. */
export function canWalk(e: Enemy, w: AiWorld, dx: number, dz: number, dist: number): boolean {
  const nav = w.ctx.world.nav;
  const x = e.position.x + dx * dist;
  const z = e.position.z + dz * dist;
  const ground = nav.groundHeight(x, e.position.y + STEP_UP + 0.4, z);
  if (Number.isNaN(ground) || Math.abs(ground - e.position.y) > STEP_DOWN) return false;
  _d.set(x, ground + 0.2, z);
  return nav.nearest(_d, 0.8, _p);
}
