/**
 * A friendly aircraft shot down: it trails fire and smoke, spins or noses over, falls, and hits the ground with a blast
 * and a wreck that burns for a while. The blast is the player's team with selfDamage 0 and playerPush 0, and goes
 * through combat as a `worldObject` (see ac130.ts) so it cannot set off a barrel either: it hurts enemies, never the
 * player (section 4 of `docs/proposals/air-support.md`).
 */
import * as THREE from 'three';
import type { Ctx, EmitterHandle } from '../../core/contracts';
import type { CrashHit, ExplosionSpec } from '../../core/gameplay';
import { clamp, rand, smoothstep, TAU } from '../../core/math';
import { framed, solidAhead, solidBelow } from '../../world/comingDown';

export interface CrashPlan {
  /** m/s² it falls with. */
  gravity: number;
  /** Radians a second of yaw it spins up to, and how fast it gets there. */
  spin: number;
  spinUp: number;
  /** Radians a second the nose goes over, up to `pitch`. */
  pitchRate: number;
  pitch: number;
  /** Metres from the root down to the belly, where it meets the ground. */
  belly: number;
  radius: number;
  damage: number;
  /** Seconds the wreck burns before it is gone. */
  wreck: number;
  /** Size of the fireball and the shake. */
  scale: number;
  /** How much of a building it goes through, on a map that has one to lose (world/framedBuilding.ts). */
  size: CrashHit['size'];
  /** On such a map, the share of its size in the sky that it comes down at: what is drawn large to be seen from below must fit among walls. */
  life?: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const SMOKE_EVERY = 0.1;
/** Seconds to fall before it is called down wherever it is: nothing should hang in the sky over a hole in the map. */
const LONGEST_FALL = 14;
/** How fast it loses its way through the air, a second. */
const DRAG = 0.25;
/** Share of the blow left each time the hull falls on through a floor it broke, and the least worth striking with. */
const FALLS_ON = 0.55, SPENT = 0.25;
/** Metres out, on both axes, where a plane's hull still finds something to lie on. */
const RIM = 4.5;
/** Seconds of the fall in which it comes to its life size. */
const SHRINKS = 5;
/** A plane that has come to rest: nose down in its hole or flat on what held, radians, how fast it slumps there, and its height over the rim. */
const NOSE_IN = 0.3, FLAT = 0.06, SLUMP = 0.9, IN_HOLE = 0.3;

const _at = new THREE.Vector3();
const _step = new THREE.Vector3();
const _turn = new THREE.Euler();
const _rest = new THREE.Quaternion();
const _fire = new THREE.Vector3(0, 0.6, -1);

/** The level velocity that brings something falling from `from` down over `to`. */
export function throwAt(from: THREE.Vector3, to: THREE.Vector3, gravity: number, out: THREE.Vector3): THREE.Vector3 {
  const t = Math.sqrt((2 * Math.max(1, from.y - to.y)) / gravity);
  return out.subVectors(to, from).setY(0).multiplyScalar(DRAG / (1 - Math.exp(-DRAG * t)));
}

export class Crash {
  readonly velocity = new THREE.Vector3();
  landed = false;
  private spin = 0;
  private pitched = 0;
  private age = 0;
  private burnt = 0;
  private smokeIn = 0;
  private fire: EmitterHandle | null;
  private readonly blast: ExplosionSpec;
  private readonly hit: CrashHit;
  /** The map's building can go from under the hull, or be put back over it: `lostFloors` when it was last looked at. */
  private readonly falls: boolean;
  private lost = 0;
  /** Height the heart of it has fallen to. A big hull stays up on the rim of the hole. */
  private heart = 0;
  private sink = 0;
  private tip = 0;
  private readonly size: number;
  private readonly life: number;
  private readonly belly: number;

  constructor(
    private readonly ctx: Ctx,
    private readonly root: THREE.Object3D,
    velocity: THREE.Vector3,
    private readonly ground: (x: number, z: number) => number,
    private readonly plan: CrashPlan,
    source: string,
  ) {
    this.velocity.copy(velocity);
    this.spin = plan.spin * 0.2 * Math.sign(rand(-1, 1) || 1);
    this.fire = ctx.fx.attachEmitter(root, 'fireTrail', _fire);
    this.blast = { kind: 'rocket', source, radius: plan.radius, damage: plan.damage, team: 'player', selfDamage: 0, playerPush: 0, worldObject: true };
    this.hit = { point: new THREE.Vector3(), velocity: this.velocity, size: plan.size, force: 1 };
    this.falls = framed(ctx);
    this.size = root.scale.x;
    this.life = this.falls ? plan.life ?? 1 : 1;
    this.belly = plan.belly * this.life;
    ctx.fx.explosion(root.position, { radius: 4 * plan.scale, kind: 'rocket', scale: plan.scale });
    ctx.audio.play('gunship_stricken', { position: root.position });
  }

  /** True once the wreck has burnt out. */
  update(dt: number): boolean {
    if (this.landed) return this.burn(dt);
    const { plan, root, velocity } = this;
    this.age += dt;
    if (this.life !== 1) root.scale.setScalar(this.size * (1 + (this.life - 1) * smoothstep(0, SHRINKS, this.age)));
    velocity.y -= plan.gravity * dt;
    velocity.x *= Math.exp(-DRAG * dt);
    velocity.z *= Math.exp(-DRAG * dt);
    // On a map with a building to lose it meets what is really there: the tower in its way, the roof as it now stands.
    const met = this.falls ? solidAhead(this.ctx, root.position, _step.copy(velocity).multiplyScalar(dt), this.belly) : null;
    root.position.addScaledVector(velocity, dt);
    const target = plan.spin * Math.sign(this.spin);
    this.spin += clamp(target - this.spin, -plan.spinUp * dt, plan.spinUp * dt);
    root.rotateOnWorldAxis(UP, this.spin * dt);
    const over = Math.min(plan.pitchRate * dt, plan.pitch - this.pitched);
    if (over > 0) {
      this.pitched += over;
      root.rotateX(over);
    }
    this.smoke(dt, 2.6);
    if (met) {
      this.hit.point.copy(met.point);
      root.position.copy(met.point).addScaledVector(met.normal, this.belly);
      this.land();
      return false;
    }
    const floor = this.falls ? -Infinity : this.ground(root.position.x, root.position.z) + this.belly;
    if (root.position.y <= floor || this.age >= LONGEST_FALL) {
      if (!this.falls) root.position.y = Math.min(root.position.y, floor);
      this.hit.point.copy(root.position).y -= this.belly;
      this.land();
    }
    return false;
  }

  private smoke(dt: number, size: number): void {
    this.smokeIn -= dt;
    if (this.smokeIn > 0) return;
    this.smokeIn = SMOKE_EVERY;
    // Lying in the hole it made, its smoke stands over the roof.
    const rise = this.falls && this.landed ? rand(1, 6) * this.plan.scale : 0;
    _at.copy(this.root.position).y += rise;
    this.ctx.fx.smoke(_at, '#141210', size * this.plan.scale * rand(0.8, 1.2) + rise * 0.2, rand(2.4, 4));
  }

  private land(): void {
    const { audio, camera, combat, fx, player, render } = this.ctx;
    const { plan, root } = this;
    this.landed = true;
    _at.copy(root.position).setY(root.position.y + 0.7);
    this.blast.crash = this.hit;
    combat.explode(_at, this.blast);
    this.velocity.set(0, 0, 0);
    this.lost = this.ctx.world.lostFloors ?? 0;
    this.heart = root.position.y;
    const plane = plan.size === 'plane';
    fx.explosion(root.position, { radius: plan.radius, kind: !this.falls ? 'finisher' : plane ? 'thermobaric' : 'barrel', scale: plan.scale });
    fx.ring(root.position, UP, '#ffa040', plan.radius * 1.8);
    fx.chips(root.position, '#ffb050', 40, true);
    fx.smoke(root.position, 0x23262a, plan.radius * 0.8, 12);
    render.lights.flash(root.position, '#ffa050', 90, plan.radius * 4, 0.7);
    render.decals.add('scorch', _at.copy(root.position).setY(root.position.y - this.belly), UP, plan.radius * 0.8, rand(0, TAU));
    audio.layer([{ id: 'veh_destroyed' }, { id: 'wreck_land' }], { position: root.position });
    const near = clamp(1 - player.position.distanceTo(root.position) / (plan.radius * 8));
    camera.addTrauma(0.25 + 0.5 * near);
    // Down on its belly, tipped where it fell. A plane on a building slumps level first, or a wing would go through the roof.
    if (this.falls && plane) this.tip = rand(-0.08, 0.08);
    else root.rotateZ(rand(-0.4, 0.4));
  }

  /**
   * What it lay on has gone, or it hit the side of something: it falls on, and strikes again with what is left. A plane is wider than
   * its hole: engines and all go on down, and the hull slumps on to the rim with its nose in, or it would lie through a whole roof. True
   * when the building was put back.
   */
  private settle(dt: number): boolean {
    const { hit, plan, root, velocity } = this, lost = this.ctx.world.lostFloors ?? 0;
    if (lost < this.lost) return true;
    this.lost = lost;
    const floor = solidBelow(this.ctx, _at.copy(root.position).setY(this.heart)) + this.belly, pull = plan.gravity * 1.6 * dt;
    let rim = this.heart;
    const plane = plan.size === 'plane', holed = this.heart < root.position.y - 1, up = holed ? IN_HOLE : this.belly;
    if (plane) {
      _turn.setFromQuaternion(root.quaternion, 'YXZ');
      root.quaternion.rotateTowards(_rest.setFromEuler(_turn.set(holed ? NOSE_IN : FLAT, _turn.y, this.tip)), SLUMP * dt);
    }
    if (plane) for (let i = 0; i < 4; i++) {
      const y = solidBelow(this.ctx, _at.set(root.position.x + (i < 2 ? RIM : -RIM), root.position.y, root.position.z + (i & 1 ? RIM : -RIM)));
      // Not the inside of the tower it came down beside.
      if (y < root.position.y - 0.05 && y + up > rim) rim = y + up;
    }
    this.sink = root.position.y > rim ? this.sink - pull : 0;
    root.position.y = plane ? Math.max(Math.min(rim, root.position.y), root.position.y + this.sink * dt) : this.heart;
    if (!(this.heart > floor + 0.1)) { velocity.y = 0; return false; }
    velocity.y -= pull;
    this.heart += velocity.y * dt;
    if (this.heart > floor) return false;
    this.heart = floor;
    hit.force *= FALLS_ON;
    if (velocity.y < -5) {
      this.ctx.audio.play('wreck_land', { position: root.position });
      this.ctx.fx.dust(root.position, UP, plan.radius * 0.5);
      hit.point.copy(root.position).y = floor - this.belly;
      if (hit.force > SPENT) this.ctx.combat.explode(hit.point, { ...this.blast, radius: 0, damage: 0 });
    }
    velocity.y = 0;
    return false;
  }

  /** Its fuel burns on where it lies: over the hull, and a plane's along the wings, whose tanks they are. */
  private flames(): void {
    const { fx } = this.ctx, { size, wreck } = this.plan, heat = clamp((wreck - this.burnt) / 3), plane = size === 'plane';
    for (let i = plane ? -1 : 0; i <= (plane ? 1 : 0); i++) fx.napalm?.(this.root.localToWorld(_at.set(i * 6.5, plane ? 2.8 : 1, plane ? 1.5 - Math.abs(i) : 0)), UP, plane ? 2.6 : 1.6, heat);
  }

  private burn(dt: number): boolean {
    if (this.falls && this.settle(dt)) this.burnt = this.plan.wreck;
    this.burnt += dt;
    this.smoke(dt, 1.6);
    if (this.falls) this.flames();
    if (this.burnt < this.plan.wreck) return false;
    this.dispose();
    return true;
  }

  dispose(): void {
    this.fire?.stop();
    this.fire = null;
  }
}
