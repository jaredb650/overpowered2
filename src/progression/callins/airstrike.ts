/**
 * Airstrike: a bombing run. Radio, a ring, a second cue, and a Lancer comes in over the mark (bomber.ts). A stick of iron
 * bombs leaves its belly in a ripple, falls back behind it nose over nose and walks across the mark. The last thing out is
 * one enormous bomb on a drogue, which hangs over the smoke for a beat of silence and is the largest single blast here.
 *
 * Everything is laid out when the strike is called, backwards from where and when each bomb lands: the first game's rhythm
 * is on the ground, and the releases are whatever puts it there. So a tower or a roof in the way costs no bombs. One whose
 * fall is blocked starts in the open air straight above its own mark instead, under the roof if there is one.
 */
import * as THREE from 'three';
import { AIRSTRIKE as A, CALLINS } from '../data';
import { bomberFor, type Bomber } from './bomber';
import { GroundRing, type GroundProbe } from './ground';
import type { BombFall } from './ordnance';
import { aboveFloor, rngOf, roll, type Strike, type StrikeKit, type StrikeOrder } from './shared';

const B = A.bomber;
const _vel = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _run = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);
/** Points of a fall checked for a wall, as shares of its time. */
const CHECKS = [0, 0.4, 0.62, 0.8, 0.92, 1] as const;

/** One bomb, worked out before it is dropped. */
interface Drop {
  at: number;
  readonly from: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  gravity: number;
  drag: number;
  /** It came off the aircraft. Otherwise it starts over its own mark. */
  belly: boolean;
  /** It starts under a roof, whose height this is. */
  roof: number | null;
}

const newDrop = (): Drop => ({ at: 0, from: new THREE.Vector3(), velocity: new THREE.Vector3(), gravity: 0, drag: 0, belly: true, roof: null });

/** Sideways distance covered in `t` seconds at `speed` with `drag`. */
const carried = (speed: number, drag: number, t: number): number => speed * (1 - Math.exp(-drag * t)) / drag;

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
  private fall: BombFall | null = null;

  constructor(private readonly kit: StrikeKit, order: StrikeOrder) {
    this.point.copy(order.point);
    const { plane, sky } = bomberFor(kit);
    this.plane = plane;
    this.sky = sky;
    // The order's heading lies across the caller's view, to the right. The run comes from ahead of them and off to one side,
    // so they watch the whole of it: the approach, the bombs leaving, and the aircraft going over.
    const c = Math.cos(B.slant), s = Math.sin(B.slant);
    _run.set(order.heading.x * s - order.heading.z * c, 0, order.heading.z * s + order.heading.x * c);
    if (_run.lengthSq() < 1e-6) _run.set(1, 0, 0);
    _run.normalize();
    plane.plan(this.point, _run, sky);
    this.layStick(rngOf(order));
    this.layFinale();
    this.ring = new GroundRing(kit.ctx);
    this.ring.setColor(CALLINS.airstrike.color, 2.2);
    kit.ctx.audio.play('walkietalkie_fire');
  }

  // --- The plan -------------------------------------------------------------------------------------------------------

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
      const height = drop.from.y - _a.y;
      // Its fall always takes `bombFall`, however high the aircraft had to go, so the rhythm on the ground never changes.
      drop.gravity = 2 * height / (A.bombFall * A.bombFall);
      drop.drag = A.bombDrag;
      _b.subVectors(_a, drop.from).setY(0);
      const reach = _b.length();
      drop.velocity.copy(_b).multiplyScalar(A.bombDrag / (1 - Math.exp(-A.bombDrag * A.bombFall)));
      if (reach > 1e-3) _b.divideScalar(reach);
      const speed = drop.velocity.length();
      if (this.open(drop.from, _a, s => {
        const go = carried(speed, A.bombDrag, s * A.bombFall);
        return _vel.copy(drop.from).addScaledVector(_b, go).setY(drop.from.y - height * s * s);
      })) continue;

      // Something stands in its way: straight down over its mark, at the speed it would have had there, landing on time.
      const room = this.sky.headroom(_a.x, _a.y + 0.5, _a.z, height);
      const start = Math.min(Math.max(room - 0.6, 2), height);
      const fallen = Math.sqrt(2 * (height - start) / drop.gravity);
      drop.belly = false;
      drop.roof = room < height - 1 ? _a.y + 0.5 + room : null;
      drop.at = lands - (A.bombFall - fallen);
      drop.from.set(_a.x, _a.y + start, _a.z);
      drop.velocity.set(0, -drop.gravity * fallen, 0);
      drop.drag = 0;
    }
    // A blocked bomb starts later than its neighbours.
    this.bombs.sort((x, y) => x.at - y.at);
  }

  private layFinale(): void {
    const { finale } = this;
    const F = A.bigBomb;
    const lands = A.finaleAt;
    // Seconds on the drogue at this height: a short free fall up to its slow, steady speed. Both grow with the height.
    const seconds = F.terminal / F.gravity / 2 + B.altitude / F.terminal;
    finale.at = lands - seconds;
    this.plane.release(finale.at, 1, 0, finale.from);
    _a.copy(this.point);
    const height = finale.from.y - _a.y;
    const tall = height / B.altitude;
    const gravity = F.gravity * tall, terminal = F.terminal * tall;
    _b.subVectors(_a, finale.from).setY(0);
    const reach = _b.length();
    // The drogue takes the aircraft's speed off it inside the distance that is left.
    const drag = B.speed / Math.max(reach, 4);
    if (reach > 1e-3) _b.divideScalar(reach);
    finale.velocity.copy(_b).multiplyScalar(reach * drag / (1 - Math.exp(-drag * seconds)));
    const speed = finale.velocity.length();
    const ramp = terminal / gravity;
    if (this.open(finale.from, _a, s => {
      const time = s * seconds;
      const down = time < ramp ? gravity * time * time / 2 : terminal * (time - ramp / 2);
      return _vel.copy(finale.from).addScaledVector(_b, carried(speed, drag, time)).setY(finale.from.y - down);
    })) {
      this.fall = { gravity, terminal, drag };
      return;
    }
    const room = this.sky.headroom(_a.x, _a.y + 0.5, _a.z, height);
    const start = Math.min(Math.max(room - 1, 2), height);
    finale.belly = false;
    finale.roof = room < height - 1 ? _a.y + 0.5 + room : null;
    // Out in the open it still has its drogue; under a roof it has come through it, fast.
    if (finale.roof === null) {
      this.fall = { gravity, terminal, drag: 1 };
      finale.velocity.set(0, -1, 0);
    } else {
      finale.at = lands - start / F.through;
      finale.velocity.set(0, -F.through, 0);
    }
    finale.from.set(_a.x, _a.y + start, _a.z);
  }

  /** The spot a bomb is meant for, on the marked floor and not a roof over it. Off the edge of the map it is drawn in toward the mark. */
  private aim(along: number, across: number, out: THREE.Vector3): void {
    for (let pull = 1; ; pull -= 0.25) {
      out.copy(this.point).addScaledVector(_run, along * pull);
      out.x -= _run.z * across * pull;
      out.z += _run.x * across * pull;
      const h = this.sky.heightAt(out.x, this.point.y + 2.5, out.z, 40);
      if (!Number.isNaN(h)) { out.y = h; return; }
      if (pull <= 0) return;
    }
  }

  /** Nothing of the map stands between `from` and `to` along a fall. `at` gives the point at a share of its time. */
  private open(from: THREE.Vector3, to: THREE.Vector3, at: (share: number) => THREE.Vector3): boolean {
    let px = from.x, py = from.y, pz = from.z;
    for (let i = 1; i < CHECKS.length; i++) {
      const p = at(CHECKS[i]!);
      if (i === CHECKS.length - 1) p.copy(to).setY(to.y + 0.6);
      let dx = p.x - px, dy = p.y - py, dz = p.z - pz;
      const len = Math.hypot(dx, dy, dz);
      if (len > 1e-3) {
        dx /= len; dy /= len; dz /= len;
        if (this.sky.clearance(px, py, pz, dx, dy, dz, len) < len - 0.05) return false;
      }
      px = p.x; py = p.y; pz = p.z;
    }
    return true;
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
      gravity: bomb.gravity, drag: bomb.drag, lifetime: 6, trail: 'none', bomb: true, size: A.bombSize,
      explosion: {
        radius: A.bombRadius, damage: A.bombDamage, kind: 'rocket', look: 'howitzer', scale: A.bombBlast, selfDamage: A.bombSelfDamage, mirrored: true,
      },
    });
    if (bomb.belly) {
      if (this.dropped % 2) audio.play('bomb_release', { position: bomb.from, volume: 0.9 });
    } else if (bomb.roof !== null) {
      this.breakIn(bomb, 1);
    }
  }

  /** A bomb under a roof has just come through it. */
  private breakIn(bomb: Drop, size: number): void {
    const { fx } = this.kit.ctx;
    _a.copy(bomb.from).setY(bomb.roof!);
    fx.impact(_a, DOWN, 'concrete', 2 * size);
    fx.smoke(_a, 0x8a8680, 1.2 * size, 3);
  }

  private dropFinale(): void {
    this.finaleGone = true;
    const { finale } = this;
    if (finale.belly) this.kit.ctx.audio.play('bomb_release', { position: finale.from, volume: 1.2, pitch: 0.6 });
    else if (finale.roof !== null) this.breakIn(finale, 2.5);
    this.kit.ordnance.launch('finale', finale.from, finale.velocity, p => this.impact(p), this.fall);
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
