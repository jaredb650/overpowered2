/**
 * Airstrike: a bombing run. Radio, a ring, a second cue, and a Lancer comes in high over the mark (bomber.ts). A stick of iron
 * bombs leaves its belly in a ripple, falls back behind it nose over nose and walks across the mark. The last thing out is
 * one enormous bomb on a drogue, which hangs over the smoke for a beat of silence and is the largest single blast here.
 *
 * Every bomb comes off the aircraft, at the aircraft's own speed, and falls the whole way. Where and when each one is to land
 * is laid out when the strike is called, because the first game's rhythm is on the ground; its release is the moment that puts
 * it there. What stands in its way it meets: it goes off on it, or, if it was meant for a floor under that roof, it breaks its
 * way down through it (weapons/bore.ts).
 */
import * as THREE from 'three';
import { AIRSTRIKE as A, CALLINS } from '../data';
import { boreThrough } from '../../weapons/bore';
import type { Bore } from '../../core/gameplay';
import { bomberFor, type Bomber } from './bomber';
import { GroundRing, type GroundProbe } from './ground';
import type { BombFall, BoreThrough } from './ordnance';
import { aboveFloor, rngOf, roll, type Strike, type StrikeKit, type StrikeOrder } from './shared';

const B = A.bomber;
const _vel = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _run = new THREE.Vector3();

/** One bomb, worked out before it is dropped. */
interface Drop {
  at: number;
  readonly from: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  gravity: number;
  drag: number;
  /** Its floor is under a roof, so it breaks its way down to it. */
  bore: Bore | null;
}

const newDrop = (): Drop => ({ at: 0, from: new THREE.Vector3(), velocity: new THREE.Vector3(), gravity: 0, drag: 0, bore: null });

const _trial = newDrop();
/** Straight lengths a fall is looked along in, and how far over the mark that stops. */
const STEPS = 8, INSIDE = 14;

/** Sideways distance covered in `t` seconds at a speed of 1 with `drag`. */
const carried = (drag: number, t: number): number => (1 - Math.exp(-drag * t)) / drag;

/** The drag that carries something dropped at the aircraft's speed `reach` metres in `t` seconds. */
function dragFor(reach: number, t: number): number {
  let low = 1e-3, high = 12;
  for (let i = 0; i < 40; i++) {
    const drag = (low + high) / 2;
    if (B.speed * carried(drag, t) > reach) low = drag;
    else high = drag;
  }
  return (low + high) / 2;
}

export class Airstrike implements Strike {
  private t = 0;
  private dropped = 0;
  private activated = false;
  private finaleGone = false;
  private incoming = false;
  private landed = false;
  private readonly point = new THREE.Vector3();
  readonly where = this.point;
  private readonly ring: GroundRing;
  private readonly plane: Bomber;
  private readonly sky: GroundProbe;
  private readonly bombs: Drop[] = [];
  private readonly finale = newDrop();
  private readonly fall: BombFall;
  private readonly bore: BoreThrough | null;

  constructor(private readonly kit: StrikeKit, order: StrikeOrder) {
    this.point.copy(order.point);
    const { plane, sky } = bomberFor(kit);
    this.plane = plane;
    this.sky = sky;
    // The order's heading lies across the caller's view, to the right. The run comes from ahead of them and off to one side,
    // so they watch the whole of it: the approach, the bombs leaving, and the aircraft going over. From their left, unless a
    // tower stands in the way of more of the bombs there than on the other side.
    const met = this.line(order.heading, 1);
    if (met > 0 && this.line(order.heading, -1) >= met) this.line(order.heading, 1);
    this.layStick(rngOf(order));
    this.fall = this.layFinale();
    const { bore } = this.finale;
    let bored = 0;
    this.bore = bore && ((hit, dir, out) => bored < bore.most && boreThrough(kit.ctx, bore, hit, dir, 'airstrike', !!kit.cosmetic, out) && ++bored > 0);
    this.ring = new GroundRing(kit.ctx);
    this.ring.setColor(CALLINS.airstrike.color, 2.2);
    kit.ctx.audio.play('walkietalkie_fire');
  }

  // --- The plan -------------------------------------------------------------------------------------------------------

  /** Lines the aircraft up from one side (1 or -1). How many of three bombs from there would meet something on the way down. */
  private line(across: THREE.Vector3, side: 1 | -1): number {
    const c = Math.cos(B.slant), s = Math.sin(B.slant) * side;
    _run.set(across.x * s - across.z * c, 0, across.z * s + across.x * c);
    if (_run.lengthSq() < 1e-6) _run.set(1, 0, 0);
    _run.normalize();
    this.plane.plan(this.point, _run, this.sky);
    let met = 0;
    for (const share of [0, 0.5, 1]) {
      _a.copy(this.point).addScaledVector(_run, (share * 2 - 1) * A.scatter);
      this.plane.release(A.bombsLandAt + share * (A.bombs - 1) * A.bombGap - A.bombFall, 1, 0, _trial.from);
      this.send(_trial, _a, A.bombFall);
      if (this.meets(_trial, _a.y)) met++;
    }
    return met;
  }

  /** Whether something stands in a bomb's way, higher than the building it may be meant for the inside of. */
  private meets(drop: Drop, floor: number): boolean {
    const height = drop.from.y - floor;
    _b.copy(drop.from);
    for (let i = 1; i <= STEPS; i++) {
      const t = i / STEPS * A.bombFall, go = carried(drop.drag, t);
      _vel.set(drop.from.x + drop.velocity.x * go, drop.from.y - height * (i / STEPS) ** 2, drop.from.z + drop.velocity.z * go);
      if (_vel.y < floor + INSIDE) return false;
      const long = _vel.distanceTo(_b);
      const { x, y, z } = _b;
      _b.subVectors(_vel, _b).divideScalar(long);
      if (this.sky.clearance(x, y, z, _b.x, _b.y, _b.z, long) < long) return true;
      _b.copy(_vel);
    }
    return false;
  }

  private layStick(rng: () => number): void {
    for (let i = 0; i < A.bombs; i++) {
      const lands = A.bombsLandAt + i * A.bombGap;
      // Along the run in order, and to either side of it, inside the ring.
      const along = clampTo((i / (A.bombs - 1) * 2 - 1) * A.scatter + roll(rng, -A.jitter, A.jitter), A.scatter);
      const side = i % 2 ? 1 : -1;
      const wide = Math.min(A.stickWidth, Math.sqrt(A.scatter * A.scatter - along * along));
      const across = side * rng() * wide;
      this.aim(along, across, _a);

      const drop = newDrop();
      this.bombs.push(drop);
      drop.at = lands - A.bombFall;
      this.plane.release(drop.at, i % 3, side, drop.from);
      // Its fall always takes `bombFall`, however high the aircraft had to go, so the rhythm on the ground never changes.
      drop.gravity = 2 * (drop.from.y - _a.y) / (A.bombFall * A.bombFall);
      this.send(drop, _a, A.bombFall);
      drop.bore = this.under(_a, drop.from.y, A.bore);
    }
  }

  private layFinale(): BombFall {
    const { finale } = this;
    const F = A.bigBomb;
    // Seconds on the drogue at this height: a short free fall up to its slow, steady speed. Both grow with the height.
    const seconds = F.terminal / F.gravity / 2 + B.altitude / F.terminal;
    finale.at = A.finaleAt - seconds;
    this.plane.release(finale.at, 1, 0, finale.from);
    const tall = (finale.from.y - this.point.y) / B.altitude;
    this.send(finale, this.point, seconds);
    finale.bore = this.under(this.point, finale.from.y, A.bigBore);
    return { gravity: F.gravity * tall, terminal: F.terminal * tall, drag: finale.drag };
  }

  /** Away from the aircraft at the aircraft's own speed, with the drag, and the nudge to one side, that end it over `to`. */
  private send(drop: Drop, to: THREE.Vector3, seconds: number): void {
    _b.subVectors(to, drop.from).setY(0);
    const reach = _b.dot(_run);
    drop.drag = dragFor(reach, seconds);
    const across = _b.addScaledVector(_run, -reach).divideScalar(carried(drop.drag, seconds));
    drop.velocity.copy(_run).multiplyScalar(B.speed).add(across);
  }

  /** What a bomb needs to get to a floor that has something over it. Nothing, under an open sky. */
  private under(floor: THREE.Vector3, from: number, size: Omit<Bore, 'floor'>): Bore | null {
    const height = from - floor.y;
    return this.sky.headroom(floor.x, floor.y + 0.5, floor.z, height) < height - 1 ? { floor: floor.y, ...size } : null;
  }

  /** The spot a bomb is meant for, on the marked floor and not a roof over it. Off the edge of the map it is drawn in toward the mark. */
  private aim(along: number, across: number, out: THREE.Vector3): void {
    // Under a low ceiling the look down starts below it.
    const from = this.point.y + Math.max(0.6, this.sky.headroom(this.point.x, this.point.y + 0.5, this.point.z, 2) + 0.4);
    for (let pull = 1; ; pull -= 0.25) {
      out.copy(this.point).addScaledVector(_run, along * pull);
      out.x -= _run.z * across * pull;
      out.z += _run.x * across * pull;
      const h = this.sky.heightAt(out.x, from, out.z, 40);
      if (!Number.isNaN(h)) { out.y = h; return; }
      if (pull <= 0) return;
    }
  }

  // --- The run --------------------------------------------------------------------------------------------------------

  update(dt: number): boolean {
    this.t += dt;
    const { audio } = this.kit.ctx;
    if (!this.activated && this.t >= A.activateAt) {
      this.activated = true;
      audio.play('airstrike_activate');
    }
    this.plane.update(this.t);
    while (this.dropped < this.bombs.length && this.t >= this.bombs[this.dropped]!.at) this.drop(this.bombs[this.dropped++]!);
    if (!this.finaleGone && this.t >= this.finale.at) this.dropFinale();
    if (!this.incoming && this.t >= A.finaleAt - A.warning) {
      this.incoming = true;
      audio.play('missile_incoming', { position: this.point });
    }

    if (this.t < A.markerUntil) {
      // The original pulse, on the true finale radius with the stick's scatter inside it.
      this.ring.show(this.point, A.finaleRadius, A.scatter);
      this.ring.setOpacity(0.55 + Math.sin(this.t * 5) * 0.4);
      this.ring.tick(this.t);
    } else {
      this.ring.hide();
    }
    return this.landed && this.t >= B.goneAt;
  }

  private drop(bomb: Drop): void {
    const { audio, combat } = this.kit.ctx;
    combat.spawnProjectile({
      origin: bomb.from, velocity: bomb.velocity, kind: 'shell', team: 'player', damage: A.bombDamage, source: 'airstrike',
      gravity: bomb.gravity, drag: bomb.drag, bore: bomb.bore ?? undefined, lifetime: 8, trail: 'none', bomb: true, size: A.bombSize,
      explosion: {
        radius: A.bombRadius, damage: A.bombDamage, kind: 'rocket', look: 'howitzer', scale: A.bombBlast, selfDamage: A.bombSelfDamage, mirrored: true,
      },
    });
    if (this.dropped % 2) audio.play('bomb_release', { position: bomb.from, volume: 0.9 });
  }

  private dropFinale(): void {
    this.finaleGone = true;
    const { finale } = this;
    this.kit.ctx.audio.play('bomb_release', { position: finale.from, volume: 1.2, pitch: 0.6 });
    this.kit.ordnance.launch('finale', finale.from, finale.velocity, p => this.impact(p), this.fall, null, this.bore);
  }

  private impact(p: THREE.Vector3): void {
    const { audio, camera, combat, fx, render, time } = this.kit.ctx;
    combat.explode(aboveFloor(p), {
      radius: A.finaleRadius, damage: 99999, kind: 'hellfire', source: 'airstrike', team: 'player',
      instakill: true, selfDamage: 0, playerPush: A.finalePlayerPush, mirrored: true,
    });
    // The guided missile's fireball, thrown earth and pressure wall at this bomb's size. Drawn only: the blast above is what hurts.
    fx.heavyBlast?.(p, A.finaleFire);
    fx.ring(p, _vel.set(0, 1, 0), '#ffaa00', A.finaleRadius * 2);
    // A short flash and little smear, or they hide the fire behind them.
    render.post.flash('#ffb060', 0.55, 0.22);
    render.post.chromatic(0.5, 0.35);
    render.post.radialBlur(0.25, 0.3);
    audio.play('explosion_distant', { position: p, volume: 1, pitch: 0.7 });
    audio.play('explosion_debris', { position: p, volume: 0.9, pitch: 0.8, delay: 0.25 });
    camera.fovPunch(10, 0.4);
    camera.addTrauma(0.85);
    time.hitStop(0.09);
    render.lights.flash(p, '#ffa040', 90, 60, 0.5);
    this.landed = true;
  }

  dispose(): void {
    this.ring.dispose();
    this.plane.leave();
    this.plane.busy = false;
  }
}

const clampTo = (v: number, limit: number): number => Math.min(Math.max(v, -limit), limit);
