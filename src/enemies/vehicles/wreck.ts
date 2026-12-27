/**
 * What is left. A wreck is the model, scorched, on the colliders the vehicle had: it stays as cover for whoever gets to it first, and
 * burns long enough to be a hazard. It leaves the ground in the blast and comes down heavily, and it cooks off for a while after,
 * because a real fire in a magazine does not stop at one bang.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type EmitterHandle, type LoopHandle, type PlayerSystem } from '../../core/contracts';
import { rand } from '../../core/math';
import { TrackCrush, type Footprint } from '../../vehicles/drive/impact';
import { releasePanels } from '../../vehicles/drive/panels';
import type { WreckDef } from './data';
import type { VehicleSystem } from './index';

const GRAVITY = 19;
/** Damage a second to a player standing in the flames, and how long a tick lasts. */
const FIRE_DPS = 16;
const FIRE_TICK = 0.25;
const FIRE_RISE = 3.2;
/** Share of the spin it keeps through a landing. Heavy things do not bounce much. */
const BOUNCE = 0.22;
/** An aircraft's hull that falls on through what it broke strikes again with this share of its blow, down to `SPENT` of the first. */
export const FALLS_ON = 0.55;
const SPENT = 0.25;
/** Ground that rises more than this (m) in one frame of drift is a wall. Less than the 0.5 m the ground probe starts above the belly. */
const WALL_STEP = 0.45;
/** Seconds between two looks at what a wreck lies on, on a map whose floors can go. */
const LOOK_EVERY = 0.2;
const SMOKE_EVERY = 0.45;
const SMOKE_HEIGHT = 11;
/** The column stands this many times as long as the fire. */
const SMOKE_OUTLASTS = 2;

const _up = new THREE.Vector3(0, 1, 0);
const _p = new THREE.Vector3();
/** The collider a flung piece must not take for the floor. */
const _own: RAPIER.Collider[] = [];
const _q = new THREE.Quaternion();

/** A part thrown clear: a turret, a tail. It lands, and stays as a piece of cover of its own. */
export interface Flung {
  mesh: THREE.Object3D;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  floor: number;
  /** Height above grade to preserve if a blast carries this across the port. */
  groundOffset?: number;
  collider: RAPIER.Collider | null;
  flying: boolean;
}

export class Wreck {
  readonly root: THREE.Object3D;
  burnLeft: number;
  /** Never cleared to make room: the mission needs it where it fell. */
  keep = false;
  /** True while TIAMAT is lifting/carrying this wreck overhead (pauses gravity/fire hazard). */
  carried = false;

  private readonly emitters: EmitterHandle[] = [];
  private flames: LoopHandle | null = null;
  private cookOff: number;
  private clock = 0;
  private fireTick = 0;
  private smokeIn = 0;
  private velocityY: number;
  private readonly velXZ = new THREE.Vector2();
  private readonly tumble = new THREE.Vector3();
  private readonly rest: THREE.Euler;
  private restY: number;
  private tossed = false;
  private blocking = true;
  /** Share of its blow a fallen aircraft has left for the next floor it lands on (`CrashHit.force`). */
  blow = 0;
  private lookIn = LOOK_EVERY;
  private readonly colliderOffsets: { pos: THREE.Vector3; rot: THREE.Quaternion }[] = [];
  private readonly flung: Flung[] = [];

  constructor(
    private readonly sys: VehicleSystem, root: THREE.Object3D, readonly colliders: RAPIER.Collider[], private readonly def: WreckDef,
    readonly halfWidth: number, readonly halfLength: number, readonly tag: string | null,
    /** Dead before the beat began: no blast, no flames. */
    private readonly cold = false,
    /**
     * Co-op guest: a copy of the host's wreck. It falls, burns and smokes here as there, but hurts nobody and sets nothing off:
     * the fire's damage and the cook-off blasts are the host's (net/world/vehicles.ts).
     */
    private readonly ghost = false,
  ) {
    this.root = root;
    this.burnLeft = cold ? 0 : def.burnSeconds;
    this.cookOff = cold ? def.cookOffs.length : 0;
    this.velocityY = cold ? 0 : def.hop;
    this.restY = root.position.y;
    this.rest = root.rotation.clone();
    this.tumble.set(rand(-1, 1), rand(-0.3, 0.3), rand(-1, 1)).multiplyScalar(def.hop * 0.09);
    sys.closeGround(root.position, root.rotation.y, halfWidth, halfLength, true);
    if (cold) return;
    const { fx, audio } = sys.ctx;
    _p.set(0, 1.4, 0);
    this.emitters.push(fx.attachEmitter(root, 'burning', _p, def.burnSeconds));
    this.emitters.push(fx.attachEmitter(root, 'burning', _p.set(0, 1.2, halfLength * 0.5), def.burnSeconds), fx.attachEmitter(root, 'burning', _p.set(0, 1.2, -halfLength * 0.5), def.burnSeconds));
    this.flames = audio.startLoop('flame_burn_loop', { position: root.position, volume: 0.8 });
  }

  /** Throws a piece clear. It carries its own collider once it has come to rest. */
  fling(piece: Flung): void {
    // Where floors come and go it lands on whatever is there when it gets there.
    if (this.sys.framed) piece.groundOffset ??= 0.3;
    this.flung.push(piece);
  }

  private ensureTossedOffsets(): void {
    this.unblock();
    if (this.tossed) return;
    const inv = this.root.quaternion.clone().invert();
    for (const c of this.colliders) {
      const t = c.translation();
      const r = c.rotation();
      const pos = new THREE.Vector3(t.x, t.y, t.z).sub(this.root.position).applyQuaternion(inv);
      const rot = inv.clone().multiply(new THREE.Quaternion(r.x, r.y, r.z, r.w));
      this.colliderOffsets.push({ pos, rot });
    }
    this.tossed = true;
  }

  /** Suspends/resumes wreck gravity & nav lock while carried overhead by TIAMAT. */
  setCarried(held: boolean): void {
    if (held) {
      this.ensureTossedOffsets();
      this.velXZ.set(0, 0);
      this.velocityY = 0;
      this.tumble.set(0, 0, 0);
    }
    this.carried = held;
  }

  /** Positions the wreck & its Rapier colliders while carried overhead. */
  setCarriedPose(position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    this.root.position.copy(position);
    this.root.quaternion.copy(quaternion);
    this.syncColliders();
  }

  /** Launches a carried or grounded wreck along an exact ballistic velocity vector (uses GRAVITY = 19). */
  launch(velocity: THREE.Vector3, spin?: THREE.Vector3): void {
    this.ensureTossedOffsets();
    this.carried = false;
    this.velXZ.set(velocity.x, velocity.z);
    this.velocityY = velocity.y;
    if (spin) this.tumble.copy(spin);
    else this.tumble.set(rand(-2.6, 2.6), rand(-1.8, 1.8), rand(-2.6, 2.6));
  }

  /** True when the wreck has come down to ground level after being thrown. */
  get airborne(): boolean {
    return !this.carried && (this.root.position.y > this.restY + 0.35 || this.velocityY > 0.25);
  }

  private unblock(): void {
    if (!this.blocking) return;
    this.blocking = false;
    this.sys.closeGround(this.root.position, this.rest.y, this.halfWidth, this.halfLength, false);
  }

  flattened = false;
  private crush?: TrackCrush;

  press(center: THREE.Vector3, yaw: number, tank: Footprint): void {
    if (this.keep || this.carried) return;
    this.flatten(!tank.frame);
    this.crush ??= new TrackCrush(this.sys.ctx, this.root, center);
    this.crush.press(center, yaw, tank);
  }

  flatten(playGroan = true): void {
    if (this.flattened || this.keep || this.carried) return;
    this.flattened = true;
    this.unblock();
    for (const c of this.colliders) this.sys.ctx.physics.world.removeCollider(c, true);
    this.colliders.length = 0;
    this.velocityY = 0;
    this.velXZ.set(0, 0);
    this.root.position.y = this.restY;
    this.root.rotation.set(0, this.rest.y, 0);
    if (playGroan) this.sys.ctx.audio.play('metal_groan', { position: this.root.position, pitch: 0.65 });
  }

  /** Sends the whole wreck tumbling across the ground (a Distraint Frame charge or backhand). */
  toss(velocity: THREE.Vector3): void {
    this.ensureTossedOffsets();
    this.carried = false;
    this.velXZ.set(velocity.x, velocity.z);
    this.velocityY = Math.max(this.velocityY, velocity.y);
    this.tumble.set(rand(-3.2, 3.2), rand(-2.2, 2.2), rand(-3.2, 3.2));
  }

  /** A passing pressure front lifts the hull and its detached pieces, including
   * pieces that settled long before the strike. A heavier hull travels less. */
  scatterFrom(origin: THREE.Vector3): void {
    if (this.carried) return;
    _p.subVectors(this.root.position, origin).setY(0);
    const distance = _p.length();
    const speed = Math.max(18, 43 - 0.085 * distance - 2.2 * this.halfLength);
    this.toss(_p.normalize().multiplyScalar(speed).setY(speed * 0.56));
    for (const f of this.flung) {
      f.velocity.subVectors(f.mesh.position, origin).setY(0).normalize().multiplyScalar(speed * 1.28);
      f.velocity.y = speed * 0.74;
      f.spin.set(rand(-6, 6), rand(-4, 4), rand(-6, 6));
      f.flying = true;
      f.groundOffset = Math.max(0.12, Math.min(1, f.floor - this.sys.groundUnder(f.mesh.position)));
      f.collider?.setEnabled(false);
    }
  }

  /** Physically shoves a wreck along the ground when bumped by a player vehicle, sliding & spinning with realistic weight. */
  shove(pushVel: THREE.Vector3, lift = 1.4, yawSpin = 0): void {
    if (this.carried) return;
    this.ensureTossedOffsets();
    this.velXZ.x += pushVel.x;
    this.velXZ.y += pushVel.z;
    const maxPush = this.halfLength >= 3.5 ? 11 : 22;
    if (this.velXZ.length() > maxPush) this.velXZ.setLength(maxPush);
    this.velocityY = Math.max(this.velocityY, lift);
    this.tumble.set(rand(-0.45, 0.45), yawSpin + rand(-1.2, 1.2), rand(-0.45, 0.45));
  }

  /**
   * Co-op host: how it left the ground and what was thrown clear, so a guest's copy does the same (net/world/vehicles.ts):
   * the hop still to come, the tumble, and the flung piece's velocity, spin and floor, or where it lies once it has landed.
   */
  motion(): { hop: number; tumble: THREE.Vector3; flung: Flung | null; burnLeft: number } {
    return { hop: this.velocityY, tumble: this.tumble, flung: this.flung[0] ?? null, burnLeft: this.burnLeft };
  }

  /** Co-op guest: takes the host's hop and tumble in place of its own roll of the dice. */
  follow(hop: number, tumble: THREE.Vector3): void {
    this.velocityY = hop;
    this.tumble.copy(tumble);
  }

  private syncColliders(): void {
    const { root, colliders, colliderOffsets } = this;
    for (let i = 0; i < colliders.length && i < colliderOffsets.length; i++) {
      const off = colliderOffsets[i]!;
      _p.copy(off.pos).applyQuaternion(root.quaternion).add(root.position);
      _q.copy(root.quaternion).multiply(off.rot);
      colliders[i]!.setTranslation(_p);
      colliders[i]!.setRotation(_q);
    }
  }

  /** The part of the update that only a wreck in the air or sliding across the sand needs. */
  private fall(dt: number): void {
    if (this.carried) return;
    const { root } = this;
    const movingXZ = this.velXZ.lengthSq() > 0.04;
    if (this.velocityY === 0 && !movingXZ && root.position.y === this.restY) return;
    if (movingXZ) {
      root.position.x += this.velXZ.x * dt;
      root.position.z += this.velXZ.y * dt;
      const belly = this.def.belly ?? 0;
      // The walk map from the hull's middle, for a slope it slides up, and the real floor under its belly, for ground men never walk:
      // without that one it has no friction outside the wall and slides off the edge of the map.
      const at = root.position, own = this.colliders;
      const under = (): number => Math.max(this.sys.framed ? -Infinity : this.sys.groundUnder(at, at.y, 0, own), this.sys.groundUnder(at, at.y, belly, own)) + belly;
      this.restY = under();
      // An aircraft's hull that drifts into a wall drops down the face of it. Taken for a step, the wall would carry it to the roof.
      if (belly && (this.restY > root.position.y + WALL_STEP || this.sys.inSolid(root.position, belly, this.colliders))) {
        root.position.x -= this.velXZ.x * dt;
        root.position.z -= this.velXZ.y * dt;
        this.velXZ.multiplyScalar(-BOUNCE);
        this.restY = under();
      }
      if (root.position.y <= this.restY + 0.12) {
        const drag = Math.exp(-3.4 * dt);
        this.velXZ.multiplyScalar(drag);
        this.tumble.multiplyScalar(drag);
        root.rotation.y += this.tumble.y * dt;
      }
    }
    const previousY = root.position.y;
    if (root.position.y > this.restY || this.velocityY > 0.01) {
      this.velocityY -= GRAVITY * dt;
      root.position.y += this.velocityY * dt;
      root.rotation.x += this.tumble.x * dt;
      root.rotation.y += this.tumble.y * dt;
      root.rotation.z += this.tumble.z * dt;
    }
    if (this.def.belly && root.position.y < previousY) {
      this.restY = this.sys.groundUnder(root.position, previousY, this.def.belly, this.colliders) + this.def.belly;
    }
    root.position.y = Math.max(root.position.y, this.restY);
    if (this.tossed) this.syncColliders();
    if (root.position.y > this.restY) return;
    const hard = -this.velocityY;
    if (hard > 2.2) {
      const breaks = this.blow > SPENT && hard > 5 && this.sys.framed && !this.ghost;
      if (breaks) this.strike(hard);
      // One small bounce, and a slump into the rest pose it will keep. Through a floor it goes on down.
      this.velocityY = breaks ? 0.5 : hard * BOUNCE;
      this.velXZ.multiplyScalar(0.5);
      this.tumble.multiplyScalar(-BOUNCE);
      this.thud(root.position, hard);
      return;
    }
    this.velocityY = 0;
    if (this.velXZ.lengthSq() > 0.09) return;
    this.velXZ.set(0, 0);
    this.tumble.set(0, 0, 0);
    if (this.tossed && this.sys.framed) {
      this.lie();
      this.syncColliders();
      if (!this.flattened) {
        this.sys.closeGround(root.position, this.rest.y, this.halfWidth, this.halfLength, true);
        this.blocking = true;
      }
    } else if (this.tossed) {
      this.rest.set(rand(-0.12, 0.12), root.rotation.y, rand(-0.2, 0.2));
      root.rotation.copy(this.rest);
      this.syncColliders();
      if (!this.flattened) {
        this.sys.closeGround(root.position, this.rest.y, this.halfWidth, this.halfLength, true);
        this.blocking = true;
      }
    } else {
      root.rotation.copy(this.rest);
    }
  }

  /** An aircraft's hull lands on a building: what is under it may well not hold. */
  private strike(hard: number): void {
    const { root, def } = this;
    this.sys.ctx.combat.explode(root.position, {
      radius: 0, damage: 0, kind: 'barrel', source: 'vehicle_blast', team: 'player', worldObject: true,
      crash: { point: root.position.clone().setY(root.position.y - (def.belly ?? 0)), velocity: new THREE.Vector3(this.velXZ.x, -hard, this.velXZ.y), size: 'chopper', force: this.blow },
    });
    this.blow *= FALLS_ON;
  }

  /** It settles along what is under its nose and its tail: down into the hole, or up on the rubble. */
  private lie(): void {
    const { root, halfLength } = this, nose = _p.set(0, 0, 1).applyQuaternion(root.quaternion).setY(0).normalize(), yaw = Math.atan2(nose.x, nose.z);
    const far = halfLength * 0.5, middle = root.position.y - (this.def.belly ?? 0);
    const x = nose.x * far, z = nose.z * far;
    const under = (s: number): number => {
      const y = this.sys.groundUnder(_p.set(root.position.x + x * s, root.position.y + 0.6, root.position.z + z * s), _p.y, 0, this.colliders);
      return Math.abs(y - middle) < 2 ? y : middle;
    };
    this.rest.set(Math.atan2(under(-1) - under(1), far * 2), yaw, rand(-0.12, 0.12), 'YXZ');
    root.rotation.copy(this.rest);
  }

  /** On a map whose floors can go: what it and its pieces lie on is looked at now and then, and they fall with it. */
  private look(): void {
    const { root, sys } = this, belly = this.def.belly ?? 0;
    if (!this.carried && !this.airborne && this.velXZ.lengthSq() === 0) {
      const y = sys.groundUnder(root.position, root.position.y, belly, this.colliders) + belly;
      if (y < root.position.y - 0.25) {
        this.ensureTossedOffsets();
        this.restY = y;
        this.velocityY = -0.5;
        this.tumble.set(rand(-0.5, 0.5), rand(-0.3, 0.3), rand(-0.4, 0.4));
      }
    }
    for (const f of this.flung) {
      if (f.flying || sys.groundUnder(f.mesh.position, f.mesh.position.y, 0, [f.collider!]) + f.groundOffset! > f.mesh.position.y - 0.25) continue;
      f.velocity.set(0, 0, 0);
      f.spin.set(rand(-2, 2), 0, rand(-2, 2));
      f.collider?.setEnabled(false);
      f.flying = true;
    }
  }

  /** Whether the hull lies under a roof, or it or a piece thrown clear is inside something solid: on a map just put back, the hole it came through is shut. */
  shutIn(blocked: (feet: THREE.Vector3, radius: number, height: number, own: readonly RAPIER.Collider[]) => boolean): boolean {
    const { root, halfWidth, halfLength } = this, own = [...this.colliders, ...this.flung.flatMap(f => f.collider ?? [])];
    if (this.sys.ctx.physics.raycast(_p.copy(root.position).setY(root.position.y + 0.5), _up, 60, CG.World, c => !own.includes(c))) return true;
    for (let i = -1; i <= 1; i++) {
      const at = new THREE.Vector3(0, 0, i * halfLength * 0.6).applyQuaternion(root.quaternion).add(root.position);
      at.y += 0.3 - (this.def.belly ?? 0);
      if (blocked(at, Math.min(0.8, halfWidth * 0.7), 1.9, own)) return true;
    }
    return this.flung.some(f => blocked(_p.copy(f.mesh.position).setY(f.mesh.position.y - 0.1), 0.2, 0.6, own));
  }

  private thud(at: THREE.Vector3, hard: number): void {
    const { audio, fx } = this.sys.ctx;
    _p.copy(at);
    // The building it breaks into makes its own dust, and a puff this size over a roof is a white balloon.
    fx.dust(_p, _up, this.sys.framed ? Math.min(5, 3 + hard * 0.5) : 3 + hard * 0.5);
    audio.play('wreck_land', { position: _p, volume: Math.min(1, hard / 7) });
  }

  private flight(dt: number): void {
    for (const f of this.flung) {
      if (!f.flying) continue;
      f.velocity.y -= GRAVITY * dt;
      f.mesh.position.addScaledVector(f.velocity, dt);
      f.mesh.rotation.x += f.spin.x * dt;
      f.mesh.rotation.y += f.spin.y * dt;
      f.mesh.rotation.z += f.spin.z * dt;
      if (f.groundOffset !== undefined && f.velocity.y <= 0) {
        _own[0] = f.collider!;
        f.floor = this.sys.groundUnder(f.mesh.position, f.mesh.position.y, 0, _own) + f.groundOffset;
      }
      if (f.mesh.position.y > f.floor) continue;
      f.mesh.position.y = f.floor;
      f.flying = false;
      f.mesh.rotation.x *= 0.12;
      f.mesh.rotation.z *= 0.12;
      this.thud(f.mesh.position, 9);
      if (!this.ghost) this.sys.ctx.world?.objects?.clatter?.(f.mesh.position);
      if (f.collider) {
        f.collider.setTranslation(f.mesh.position);
        if (f.groundOffset !== undefined) f.collider.setEnabled(true);
        f.collider.setRotation(f.mesh.quaternion);
      }
    }
  }

  private cook(): void {
    const { def } = this;
    if (this.cookOff >= def.cookOffs.length || this.clock < def.cookOffs[this.cookOff]!) return;
    this.cookOff++;
    if (this.ghost) return;
    this.sys.detonate(this.root.position, def.blastRadius * 0.6, def.blastDamage * 0.35, 0.8, 'vehicle_cookoff');
  }

  private hazard(dt: number): void {
    if (this.ghost || this.carried) return;
    this.fireTick -= dt;
    if (this.fireTick > 0) return;
    // Co-op host: the fire burns whoever stands in it.
    const everyone = this.sys.ctx.coop?.world?.hostPlayers();
    if (!everyone) {
      const { player } = this.sys.ctx;
      if (!player.alive || player.parked) return;
      this.fireTick = FIRE_TICK;
      this.burn(player);
      return;
    }
    this.fireTick = FIRE_TICK;
    for (let i = 0; i < everyone.length; i++) if (everyone[i]!.alive && !everyone[i]!.parked) this.burn(everyone[i]!);
  }

  private burn(player: PlayerSystem): void {
    const { root, def } = this;
    if (player.position.y > root.position.y + FIRE_RISE) return;
    const dx = player.position.x - root.position.x;
    const dz = player.position.z - root.position.z;
    const s = Math.sin(root.rotation.y);
    const c = Math.cos(root.rotation.y);
    if (Math.abs(dx * c - dz * s) > this.halfWidth + def.burnReach || Math.abs(dx * s + dz * c) > this.halfLength + def.burnReach) return;
    player.takeDamage({ amount: FIRE_DPS * FIRE_TICK, from: root.position, type: 'fire', source: 'wreck_fire' });
  }

  /** The column it sends up: black while it burns, thinning for as long again. The one thing that shows where the fight has been. */
  private smoke(dt: number): void {
    this.smokeIn -= dt;
    if (this.smokeIn > 0 || this.clock > this.def.burnSeconds * SMOKE_OUTLASTS) return;
    this.smokeIn = SMOKE_EVERY;
    const hot = this.burnLeft > 0;
    const rise = rand(2, SMOKE_HEIGHT);
    _p.copy(this.root.position);
    _p.x += rand(-1, 1);
    _p.z += rand(-1, 1);
    _p.y += rise;
    // Thin at the wreck, where the player has to see past it, and wide up where it only has to be seen.
    this.sys.ctx.fx.smoke(_p, hot ? '#36322d' : '#4a4743', 1.2 + rise * 0.3, rand(3, 4.5));
  }

  update(dt: number): void {
    this.clock += dt;
    this.crush?.update(dt);
    if (this.sys.framed && (this.lookIn -= dt) <= 0) {
      this.lookIn = LOOK_EVERY;
      this.look();
    }
    if (!this.flattened || this.airborne || this.velXZ.lengthSq() > 0.04) this.fall(dt);
    if (this.flung.length > 0) this.flight(dt);
    this.cook();
    if (!this.cold) this.smoke(dt);
    if (this.burnLeft <= 0) return;
    this.burnLeft -= dt;
    if (this.burnLeft <= 0) {
      this.flames?.stop(2);
      this.flames = null;
      return;
    }
    this.hazard(dt);
  }

  dispose(): void {
    const { physics } = this.sys.ctx;
    this.unblock();
    for (const e of this.emitters) e.stop();
    this.flames?.stop(0.3);
    this.flames = null;
    for (const c of this.colliders) physics.world.removeCollider(c, true);
    for (const f of this.flung) {
      if (f.collider) physics.world.removeCollider(f.collider, true);
      f.mesh.removeFromParent();
    }
    releasePanels(this.root);
    this.root.removeFromParent();
  }
}
