/**
 * The enemy attack helicopter. It flies the same way the player's Harrow does, on the same Autopilot: press the attack, swing wide along
 * its route, come in again. Its gun walks onto the target from short of it, so the first thing the player sees is the ground erupting
 * in a line, and that is the moment to move.
 *
 * Section 17's locational damage is what the fight is about. Shoot the tail and it spins. Shoot the rotor and it drops. A perfect round
 * into the cockpit ends it at once. Anything else is a matter of doing enough. All three come down as a falling thing that is still
 * burning, and what lands stays as cover.
 *
 * If the player has his own aircraft up, this one goes for it, because that is the fight the two came for. It drops under it, where a
 * gunner's seat cannot look, and the player's pilot brings him round to where it can.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { EmitterHandle } from '../../core/contracts';
import type { ProjectileSpec } from '../../core/gameplay';
import { chance, clamp, damp, rand, randomInCone, wrapAngle } from '../../core/math';
import { Airframe, EngineSound } from '../../progression/callins/airframe';
import type { Gun } from '../../vehicles/guns';
import { Autopilot, type PilotPlan } from '../../vehicles/pilot';
import type { Skyline } from '../../vehicles/skyline';
import { Crew } from './crew';
import { CHOPPER } from './data';
import type { GroundTargetResult, VehicleSystem } from './index';
import { MAIN_ROTOR, TAIL_ROTOR, type ChopperMount } from './models';
import { Mount } from './mount';
import { CHOPPER_ENGINE } from './sounds';
import { Vehicle, type PartState } from './vehicle';
import { cutAir, makeAirSpeaker, sayAir, type AirSpeaker } from '../outpost/chatter/airRadio';

type Fate = 'flying' | 'spinning' | 'dropping' | 'diving';

/** The rig the gunship flies in. One is built, and goes round again. */
export interface GunshipRig {
  frame: Airframe<ChopperMount>;
  tail: THREE.Group;
  gun: Gun;
}

/** Metres under the map's clear air it may drop, to fight a friendly under its gun. */
const FLOOR_LEAST = 13;
const FLOOR_AHEAD = 2;
/** Seconds a target has to stay in view to count as seen. */
const LOOK_EVERY = 0.2;
const REMEMBERS = 5;
const ROTOR_RUNDOWN = 0.6;
/** Chance one burst at a friendly aircraft lands. */
const FRIENDLY_HIT = 0.55;
const FRIENDLY_BURST_EVERY = 1.3;
/** Height over the ground it hits at. */
const BELLY = 1.3;
const MAX_SPIN = 7;
/** Rockets leave a pod this much ahead of the aim, so a salvo arrives as a walk and not one spot. */
const SALVO_WALK = 3.5;
/** Seconds between the puffs of the smoke it falls in. */
const SMOKE_EVERY = 0.09;
/** Chance anyone walks away. */
const SURVIVOR = 0.3;

const _near = { distance: Infinity, part: null };
const _pos = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _pivot = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _p = new THREE.Vector3();
const _side = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

const ROCKET: ProjectileSpec = {
  origin: _pos, velocity: _vel, kind: 'rocket', team: 'enemy', damage: CHOPPER.rockets.damage, source: 'gunship_rocket',
  explosion: { radius: CHOPPER.rockets.radius, damage: CHOPPER.rockets.damage, kind: 'enemy' }, trail: 'smoke', lifetime: 4,
};

/** Flags in `EnemyChopper.wire`: the tail still on, the main rotor still on, going down, the chin gun firing. */
export const CHOPPER_WIRE = { tail: 1, rotor: 2, stricken: 4, firing: 8 } as const;

export class EnemyChopper extends Vehicle {
  private readonly pilot: Autopilot;
  private readonly plan: PilotPlan;
  private readonly engines: EngineSound;
  private readonly mount: Mount;
  private readonly marks: readonly THREE.Vector3[];
  private readonly focus = new THREE.Vector3();
  private readonly lastSeen = new THREE.Vector3();
  private fate: Fate = 'flying';
  private leg = 0;
  private pressing = false;
  private phaseLeft: number;
  private walk: number = CHOPPER.walkFrom;
  private rocketsIn: number;
  private salvo = 0;
  private salvoIn = 0;
  private leftPod = false;
  private lookIn = 0;
  private sees = false;
  private seenAt = -99;
  private currentTarget: GroundTargetResult | null = null;
  private chinFriendlyCd = 0;
  private friendlyIn = 0;
  private spin = 0;
  private fallSpeed = 0;
  private yaw = 0;
  private dropRoll = 0;
  private rotorRate = 1;
  private smokeIn = 0;
  private readonly drift = new THREE.Vector3();
  private readonly fires: EmitterHandle[] = [];
  private readonly speaker: AirSpeaker;
  /** Overtime fuel egress: leaves the map cleanly with no wreck or kill bonus. */
  departing = false;
  departed = false;
  private readonly exitTarget = new THREE.Vector3();
  private departElapsed = 0;
  /** Optional Overtime hook: steers falling drift away from players & chokepoints. */
  crashSteer: ((at: THREE.Vector3, drift: THREE.Vector3, dt: number) => void) | null = null;
  /** Optional Overtime hook: resolves final crash point to guarantee safe distance from players & open walking routes. */
  crashResolver: ((at: THREE.Vector3, out: THREE.Vector3) => void) | null = null;

  constructor(sys: VehicleSystem, private readonly rig: GunshipRig, private readonly skyline: Skyline, from: THREE.Vector3, marks: readonly THREE.Vector3[], tag: string | null) {
    super(sys, CHOPPER, tag);
    this.speaker = makeAirSpeaker('chopper');
    const bounds = sys.ctx.world.bounds;
    const edge = Math.min(bounds.max.x, -bounds.min.x, bounds.max.z, -bounds.min.z);
    this.plan = { ...CHOPPER.pilot, limit: Math.min(CHOPPER.pilot.limit, Math.max(edge - 6, 12)) };
    this.pilot = new Autopilot(this.plan);
    this.marks = marks;
    this.phaseLeft = rand(CHOPPER.breakOff[0], CHOPPER.breakOff[1]);
    this.rocketsIn = rand(CHOPPER.rockets.every[0], CHOPPER.rockets.every[1]);
    this.mount = new Mount(sys.ctx, CHOPPER.gun, rig.gun, 'gunship_gun', 'gunship_gun', 1, this);
    this.engines = new EngineSound(sys.ctx, CHOPPER_ENGINE);
    rig.tail.visible = true;
    rig.frame.setRotor(MAIN_ROTOR, true);
    rig.frame.setRotor(TAIL_ROTOR, true);
    this.focus.copy(marks[0] ?? sys.ctx.player.position);
    _dir.subVectors(this.focus, from).setY(0);
    if (_dir.lengthSq() < 1) _dir.set(0, 0, 1);
    this.pilot.begin(from, _dir.normalize());
    this.engines.start(1.6);
    this.stepFrame(0);
    this.collectMeshes(rig.frame.root);
    sayAir(sys.ctx, 'airInbound', this.speaker, { gunship: true });
  }

  captureFrame() {
    return this.sys.borrowGunship(this.rig);
  }

  get flightVelocity(): THREE.Vector3 { return this.pilot.velocity; }
  override get canBoard(): boolean { return this.fate === 'flying'; }

  override get center(): THREE.Vector3 {
    return this.rig.frame.root.position;
  }

  hullDistance(point: THREE.Vector3): number {
    this.nearest(point, _near);
    return _near.distance;
  }

  get isStricken(): boolean {
    return this.fate !== 'flying';
  }

  get hasTail(): boolean {
    return this.rig.tail.visible;
  }

  /** Orders the gunship to break off and fly off-map on fuel, retiring cleanly with no wreck or kill score. */
  orderDepart(exit: THREE.Vector3): void {
    if (!this.alive || this.retired || this.fate !== 'flying' || this.departing) return;
    this.departing = true;
    this.departElapsed = 0;
    this.exitTarget.copy(exit);
    this.salvo = 0;
    this.mount.idle(0, _pivot);
  }

  /**
   * Co-op host: what a guest's copy is drawn from beyond where it flies (net/world/vehicles.ts), written into `out`: how fast the
   * rotors turn, the chin gun's world yaw and pitch, and `CHOPPER_WIRE` flags.
   */
  wire(out: number[]): number[] {
    out.length = 0;
    out.push(this.rotorRate, this.mount.yaw, this.mount.pitch, (this.rig.tail.visible ? CHOPPER_WIRE.tail : 0) | (this.fate === 'dropping' ? 0 : CHOPPER_WIRE.rotor)
      | (this.fate === 'flying' ? 0 : CHOPPER_WIRE.stricken) | (this.mount.firing ? CHOPPER_WIRE.firing : 0));
    return out;
  }

  private stepFrame(dt: number): void {
    const { rig, pilot } = this;
    if (this.fate === 'flying') {
      rig.frame.fly(pilot.position, pilot.forward, pilot.roll);
      this.yaw = Math.atan2(pilot.forward.x, pilot.forward.z);
    }
    rig.frame.update(dt * this.rotorRate);
    this.position.copy(rig.frame.root.position);
    this.quaternion.copy(rig.frame.root.quaternion);
    this.placeColliders();
  }

  private flyDepart(dt: number): void {
    const { pilot } = this;
    this.departElapsed += dt;
    _dir.subVectors(this.exitTarget, pilot.position);
    const dist = _dir.length();
    if (dist < 10 || this.departElapsed >= 9) {
      this.departed = true;
      this.remove();
      return;
    }
    _dir.divideScalar(dist);
    const egressSpeed = 36;
    pilot.velocity.lerp(_vel.copy(_dir).multiplyScalar(egressSpeed), clamp(dt * 3.5, 0, 1));
    pilot.position.addScaledVector(pilot.velocity, dt);
    _fwd.set(pilot.velocity.x, 0, pilot.velocity.z);
    if (_fwd.lengthSq() > 0.25) {
      _fwd.normalize();
      pilot.forward.lerp(_fwd, clamp(dt * 4, 0, 1)).normalize();
    }
    pilot.roll = damp(pilot.roll, 0, 3, dt);
    this.mount.idle(dt, _pivot);
    this.stepFrame(dt);
    this.engines.update(this.position, 1, dt);
  }

  update(dt: number): void {
    const { sys } = this;
    if (!this.alive) return;
    if (this.fate !== 'flying') {
      this.fall(dt);
      if (!this.retired) this.stepFrame(dt);
      this.engines.update(this.position, this.rotorRate, dt);
      return;
    }
    if (this.departing) {
      this.flyDepart(dt);
      return;
    }
    this.look(dt);
    this.plot(dt);
    // A Scrambled gunship has no quarrel with the player's own aircraft.
    const friendly = this.allied ? null : sys.friendly;
    this.plan.altitude = friendly ? Math.max(FLOOR_LEAST, friendly.position.y - CHOPPER.underFriendly) : CHOPPER.pilot.altitude;
    this.pilot.update(dt, this.focus, this.skyline.along(this.pilot.position, this.pilot.velocity, FLOOR_AHEAD));
    this.stepFrame(dt);
    this.rig.frame.mount('chin', _pivot);
    if (friendly) this.dogfight(dt, friendly.position);
    else this.attack(dt);
    this.engines.update(this.position, 1, dt);
  }

  override retarget(): void {
    this.sees = false;
    this.seenAt = -99;
    this.currentTarget = null;
    this.salvo = 0;
    this.lookIn = 0;
    this.mount.idle(0, _pivot);
  }

  private look(dt: number): void {
    this.lookIn -= dt;
    if (this.lookIn > 0) return;
    this.lookIn = LOOK_EVERY;
    this.rig.frame.mount('chin', _pivot);
    const target = this.sys.findGroundTarget(_pivot, CHOPPER.gun.range * 1.4, {
      requireLos: true,
      by: this,
    });
    this.currentTarget = target;
    if (!target) {
      this.sees = false;
      return;
    }
    _aim.copy(target.position);
    _aim.y += target.aimLift;
    this.sees = true;
    this.lastSeen.copy(_aim);
    this.seenAt = this.sys.now;
  }

  /** Press, break, press. A break leads to the next mark on its route, so it comes in again from somewhere else. */
  private plot(dt: number): void {
    const { sys } = this;
    this.phaseLeft -= dt;
    if (this.phaseLeft <= 0) {
      this.pressing = !this.pressing;
      const range = this.pressing ? CHOPPER.press : CHOPPER.breakOff;
      this.phaseLeft = rand(range[0], range[1]);
      if (this.pressing) {
        this.walk = CHOPPER.walkFrom;
        sayAir(sys.ctx, 'airStrike', this.speaker, { strafe: true });
      } else if (this.marks.length > 0) this.leg = (this.leg + 1) % this.marks.length;
    }
    const friendly = this.allied ? null : sys.friendly;
    if (friendly) this.focus.copy(friendly.position);
    else if (this.pressing && this.currentTarget) this.focus.copy(this.currentTarget.position);
    else if (this.pressing && !this.allied) this.focus.copy(sys.quarry(this.position).position);
    else if (this.marks.length > 0) this.focus.copy(this.marks[this.leg]!);
  }

  private attack(dt: number): void {
    const { mount } = this;
    mount.setAllied(this.allied !== null);
    const fresh = this.sys.now - this.seenAt < REMEMBERS;
    if (!this.pressing || !fresh) {
      mount.idle(dt, _pivot);
      return;
    }
    // The stream starts short and walks on, across the line from the gun, at a pace a running man can beat.
    this.walk = Math.max(0, this.walk - CHOPPER.walkRate * dt);
    _side.subVectors(_pivot, this.lastSeen).setY(0).normalize();
    _aim.copy(this.lastSeen).addScaledVector(_side, this.walk);
    mount.update(dt, _pivot, _aim, this.sees);
    if (mount.firing && this.sees && this.currentTarget && this.currentTarget.kind !== 'player') {
      this.chinFriendlyCd -= dt;
      if (this.chinFriendlyCd <= 0) {
        this.chinFriendlyCd = Math.max(0.16, 2.0 / Math.max(1, CHOPPER.gun.rate));
        const t = this.currentTarget;
        if (t.kind === 'ally' && t.ally?.alive) {
          t.ally.shotAt(_pivot, CHOPPER.gun.damage, 0.25, 'gunship_gun');
        } else if (t.kind === 'friendly_vehicle' && t.vehicle?.alive) {
          t.vehicle.takeDamage(CHOPPER.gun.damage, _pivot, 'gunship_gun');
        }
      }
    }
    this.pods(dt);
  }

  private pods(dt: number): void {
    const { rockets } = CHOPPER;
    if (this.salvo > 0) {
      this.salvoIn -= dt;
      if (this.salvoIn <= 0) this.rocket();
      return;
    }
    this.rocketsIn -= dt;
    if (this.rocketsIn > 0 || !this.sees || _pivot.distanceTo(this.lastSeen) > rockets.range) return;
    this.rocketsIn = rand(rockets.every[0], rockets.every[1]);
    this.salvo = rockets.salvo;
    this.salvoIn = 0;
    sayAir(this.sys.ctx, 'airStrike', this.speaker, { rockets: true });
  }

  private rocket(): void {
    const { rockets } = CHOPPER;
    const { audio, combat } = this.sys.ctx;
    this.leftPod = !this.leftPod;
    this.salvo--;
    this.salvoIn = rockets.gap;
    this.rig.frame.mount(this.leftPod ? 'podLeft' : 'podRight', _pos);
    _side.subVectors(this.lastSeen, _pos).setY(0).normalize();
    _p.copy(this.lastSeen).addScaledVector(_side, (this.salvo - rockets.salvo / 2) * SALVO_WALK);
    _aim.copy(_p).sub(_pos).normalize();
    randomInCone(_aim, rockets.spread, _dir);
    _vel.copy(_dir).multiplyScalar(rockets.speed);
    // Scrambled: the rocket is the player's side's, and never throws or hurts the player.
    const allied = this.allied !== null;
    ROCKET.team = allied ? 'player' : 'enemy';
    ROCKET.source = allied ? 'scramble_gunship_rocket' : 'gunship_rocket';
    ROCKET.explosion!.kind = allied ? 'rocket' : 'enemy';
    ROCKET.explosion!.selfDamage = allied ? 0 : undefined;
    ROCKET.explosion!.playerPush = allied ? 0 : undefined;
    ROCKET.shooter = allied ? null : this;
    combat.spawnProjectile(ROCKET);
    const travel = _pos.distanceTo(_p) / Math.max(1, rockets.speed);
    if (!allied) this.sys.scheduleFriendlyBlast(_p, rockets.radius, rockets.damage, travel, 'gunship_rocket');
    // Through combat, so a co-op guest sees the flash too (it draws the same flash here).
    combat.enemyMuzzle(_pos, _dir, 'rocket');
    audio.play('enemy_rocket_fire', { position: _pos });
    this.sys.ctx.coop?.world?.enemySound('enemy_rocket_fire', _pos);
  }

  /** Its gun on the player's aircraft. A burst that lands costs him time in the air. */
  private dogfight(dt: number, target: THREE.Vector3): void {
    const { sys } = this;
    this.mount.update(dt, _pivot, target, false);
    this.friendlyIn -= dt;
    if (this.friendlyIn > 0 || _pivot.distanceTo(target) > CHOPPER.gun.range * 1.6) return;
    this.friendlyIn = FRIENDLY_BURST_EVERY;
    sayAir(sys.ctx, 'airDogfight', this.speaker, { gunship: true });
    const { audio, fx } = sys.ctx;
    this.mount.gun.muzzle(_p);
    audio.play('gunship_gun', { position: _p });
    fx.tracer(_p, target, 'enemy');
    if (chance(FRIENDLY_HIT)) sys.friendly?.hit(CHOPPER.seatHit);
  }

  protected broke(part: PartState, point: THREE.Vector3): void {
    const { sys, rig } = this;
    const { fx } = sys.ctx;
    // The missing part must disappear from both projectile sweeps and blast distance queries.
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i]!;
      if (p.def.id !== part.def.id) continue;
      sys.colliders.delete(p.collider.handle);
      sys.ctx.physics.world.removeCollider(p.collider, true);
      this.parts.splice(i, 1);
    }
    fx.sparks(point, _up, 40, 0xffd080);
    if (part.def.id === 'tail') {
      this.goDown('spinning');
      rig.tail.visible = false;
      rig.frame.setRotor(TAIL_ROTOR, false);
      fx.chips(point, 0x4b5140, 40);
      sys.callout(point, 'TAIL ROTOR');
    } else if (part.def.id === 'rotor') {
      this.goDown('dropping');
      rig.frame.setRotor(MAIN_ROTOR, false);
      fx.chips(point, 0x17191b, 40);
      sys.callout(point, 'ROTOR');
    }
  }

  private goDown(fate: Fate): void {
    if (this.fate !== 'flying') return;
    const { sys, rig, pilot } = this;
    const { audio, fx } = sys.ctx;
    this.fate = fate;
    this.drift.copy(pilot.velocity);
    this.mount.idle(0, _pivot);
    this.rotorRate = fate === 'spinning' ? 1 : ROTOR_RUNDOWN;
    _p.set(0, 1.6, -2);
    this.fires.push(fx.attachEmitter(rig.frame.root, 'fireTrail', _p, 12));
    audio.play('gunship_stricken', { position: this.position });
    if (!cutAir(sys.ctx, this.speaker)) {
      sayAir(sys.ctx, 'airDown', this.speaker, { tailRotor: fate === 'spinning', rotor: fate === 'dropping' }, true);
    }
  }

  /** Falling with no way to stop. It ends on the ground or on whatever is in the way. */
  private fall(dt: number): void {
    const { rig, sys } = this;
    const { root } = rig.frame;
    const rate = this.fate === 'spinning' ? CHOPPER.spinFall : this.fate === 'dropping' ? CHOPPER.dropFall : CHOPPER.diveFall;
    this.fallSpeed += rate * dt;
    if (this.fate === 'spinning') this.spin = Math.min(MAX_SPIN, this.spin + CHOPPER.spinRate * dt);
    this.yaw = wrapAngle(this.yaw + this.spin * dt);
    this.dropRoll = damp(this.dropRoll, this.fate === 'dropping' ? 0.5 : 0.28, 1.2, dt);
    this.rotorRate = damp(this.rotorRate, this.fate === 'spinning' ? 0.7 : 0.2, 0.8, dt);
    this.drift.x = damp(this.drift.x, 0, 0.5, dt);
    this.drift.z = damp(this.drift.z, 0, 0.5, dt);
    this.crashSteer?.(root.position, this.drift, dt);
    this.smokeIn -= dt;
    if (this.smokeIn <= 0) {
      this.smokeIn = SMOKE_EVERY;
      sys.ctx.fx.smoke(root.position, '#141210', rand(2.2, 3.4), rand(2, 3.4));
    }
    _pos.copy(root.position);
    _pos.x += this.drift.x * dt;
    _pos.z += this.drift.z * dt;
    _pos.y -= this.fallSpeed * dt;
    // Nose down in a dive, and held near level in a drop, so each reads as what it is.
    const nose = this.fate === 'diving' ? clamp(this.fallSpeed * 0.03, 0, 0.7) : 0.12;
    _fwd.set(Math.sin(this.yaw) * Math.cos(nose), -Math.sin(nose), Math.cos(this.yaw) * Math.cos(nose));
    if (sys.hitsWall(this, _pos, this.drift, this.fallSpeed, dt)) {
      rig.frame.fly(_pos, _fwd, this.dropRoll);
      this.position.copy(_pos);
      return this.destroy(this.source, _pos);
    }
    const ground = sys.groundUnder(_pos, root.position.y, BELLY);
    rig.frame.fly(_pos, _fwd, this.dropRoll);
    if (_pos.y - BELLY > ground) return;
    sys.strikes(this, _p.copy(_pos).setY(ground), this.drift, this.fallSpeed);
    _pos.y = ground + BELLY;
    this.position.copy(_pos);
    this.destroy(this.source, _pos);
  }

  /** Called with the books already open by `take`: an aircraft out of health in the air has further to go, unless massively overkilled. */
  override take(amount: number, part: PartState | null, source: string, point: THREE.Vector3): void {
    if (!this.alive || amount <= 0) return;
    if (this.fate !== 'flying') {
      this.source = source;
      // Another heavy blast while spinning down shatters it right out of the sky!
      if (amount >= 220) this.destroyMidAir(source, point);
      return;
    }
    if (this.health - amount <= 0) {
      const overkill = amount - this.health;
      if (overkill >= this.def.health * 0.4 || amount >= 360) {
        this.destroyMidAir(source, point);
        return;
      }
      this.health = 1;
      this.source = source;
      this.sys.airburst(this.position);
      this.sys.callout(point, 'DIRECT HIT');
      this.goDown('diving');
      return;
    }
    // Boom and fin colliders all draw from the same tail health pool.
    if (part?.def.id === 'tail') part = this.parts.find(p => p.def.id === 'tail') ?? null;
    super.take(amount, part, source, point);
  }

  private destroyMidAir(source: string, point: THREE.Vector3): void {
    const { sys } = this;
    this.alive = false;
    this.retired = true;
    cutAir(sys.ctx, this.speaker);
    this.teardown();
    sys.airburst(this.position);
    sys.callout(point, 'MID-AIR DETONATION');
    if (this.crashResolver) {
      this.crashResolver(this.position, this.position);
      const wreck = sys.wreckGunship(this, false);
      sys.bury(this, wreck, source, this.position);
      return;
    }
    const wreck = sys.wreckGunship(this, false);
    sys.shatterAirborne(wreck, this.position, this.pilot.velocity);
    sys.bury(this, wreck, source, point);
  }

  protected destroy(source: string, point: THREE.Vector3): void {
    const { sys, rig } = this;
    this.alive = false;
    this.retired = true;
    this.teardown();
    if (this.crashResolver) {
      _p.copy(this.position);
      this.crashResolver(this.position, this.position);
      if (!_p.equals(this.position)) this.landing?.point.copy(this.position).setY(this.position.y - BELLY);
    }
    const wreck = sys.wreckGunship(this, rig.tail.visible);
    // One of them gets out of what is left, sometimes.
    new Crew(sys, chance(SURVIVOR) ? CHOPPER.crew : [], null).spill(this.position, source);
    sys.bury(this, wreck, source, this.crashResolver ? this.position : point);
  }

  private teardown(): void {
    const { rig, sys } = this;
    for (const e of this.fires) e.stop();
    this.fires.length = 0;
    this.engines.stop(0.4);
    rig.frame.hide();
    rig.gun.hide();
    sys.chopperGone(this, rig);
  }

  remove(): void {
    const { sys } = this;
    if (this.retired) return;
    this.alive = false;
    this.retired = true;
    this.teardown();
    for (const c of this.releaseColliders()) sys.ctx.physics.world.removeCollider(c, true);
  }

  /** The colliders it lies on: everything but what was shot off, and never the rotor. */
  wreckColliders(): RAPIER.Collider[] {
    const { sys } = this;
    this.placeColliders();
    const keep = this.releaseColliders();
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const part = this.parts[i]!;
      if (part.def.id !== 'rotor') continue;
      sys.ctx.physics.world.removeCollider(part.collider, true);
      keep.splice(keep.indexOf(part.collider), 1);
    }
    return keep;
  }
}
