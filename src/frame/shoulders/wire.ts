/**
 * Guided Heavy Missile shoulder plug-in (`WIRE_PLUGIN`).
 *
 * Fires one fat, slow (16 m/s), high-agility laser-guided heavy missile from the shoulder mount that steers
 * continuously toward `u.sight.point` while the Frame moves freely. On impact with world geometry, enemy,
 * or vehicle (or 18 s timeout), detonates with `megaBlast(ctx, hitPos, 1, { source: 'wireBomb' })`. 28 s reload.
 */
import * as THREE from 'three';
import { CG, type Ctx, type LoopHandle } from '../../core/contracts';
import type { EnemyInstance, MissileTarget } from '../../core/gameplay';
import { clamp } from '../../core/math';
import { megaBlast } from '../../fx/recipes/megaBlast';
import type { MechKind } from '../../progression/callins/link';
import type { GunnerWeapon } from '../../vehicles/hud';
import { turnToward } from '../../weapons/swarm';
import type { FrameShoulderWeapon, ShoulderCue, ShoulderPlugin, ShoulderUpdateContext } from './types';

export const WIRE = {
  speed: 16,
  /** Radians/s: at 16 m/s yields a ~3.5 m turn radius, rounding 90° street corners cleanly. */
  turnRate: 4.6,
  reload: 28,
  maxFlight: 18,
  proximityRadius: 0.95,
  surfaceOffset: 0.25,
  /** Seconds between the notes that steer the copy on other screens. */
  newsEvery: 0.15,
  /** Copies in the air at once: a Frame has one missile up at a time and there are three teammates. */
  copies: 3,
  /** A copy that has heard nothing for this long has lost its pilot. */
  copyPatience: 1.5,
} as const;

const UP = new THREE.Vector3(0, 1, 0);
const _launch = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _want = new THREE.Vector3();
const _end = new THREE.Vector3();
const _hit = new THREE.Vector3();
const _trailAt = new THREE.Vector3();
const _enemyScratch: EnemyInstance[] = [];
const _vehicleScratch: MissileTarget[] = [];

export interface WireMissileState {
  live: boolean;
  readonly pos: THREE.Vector3;
  readonly vel: THREE.Vector3;
  age: number;
}

/** Builds a fat, high-visibility heavy cruise missile mesh with bright tail flare (nose along +Y). The flare is its first child. */
function createHeavyMissileMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'heavyMissile';
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#2b313a', metalness: 0.74, roughness: 0.4, flatShading: true });
  const noseMat = new THREE.MeshStandardMaterial({ color: '#586270', metalness: 0.65, roughness: 0.36, flatShading: true });
  const bandMat = new THREE.MeshStandardMaterial({ color: '#a5894b', metalness: 0.82, roughness: 0.3, flatShading: true });
  const redGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2a1a').multiplyScalar(4.4), toneMapped: false });
  const flareMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#ff9628').multiplyScalar(5.5),
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  // Fat heavy fuselage + protruding ogive warhead nose + brass fuze ring.
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.25, 1.55, 10), bodyMat);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.10, 10), bandMat);
  collar.position.y = 0.72;
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.62, 10), noseMat);
  nose.position.y = 1.08;
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.255, 0.255, 0.05, 10), redGlow);
  ring.position.y = 0.56;

  // Bright guidance flare cone at the tail so the missile stays readable at long distance.
  // Its origin is at the nozzle, so it lengthens and shortens from there.
  const flare = new THREE.Mesh(new THREE.ConeGeometry(0.3, 2.3, 10).rotateX(Math.PI).translate(0, -1.15, 0), flareMat);
  flare.position.y = -0.76;
  g.add(flare, body, collar, nose, ring);

  // Cruciform stabilizer fins.
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.42, 0.30), noseMat);
    fin.position.set(Math.sin(a) * 0.28, -0.54, Math.cos(a) * 0.28);
    fin.rotation.y = a;
    g.add(fin);
  }
  g.visible = false;
  return g;
}

/** The missile in the air: the body, a guttering flame, its trail and the light it throws. The pilot's and the copies' alike. */
class MissileLook {
  readonly mesh: THREE.Group | null = null;
  private trailClock = 0;
  private lightClock = 0;
  private ringClock = 0;

  constructor(private readonly ctx: Ctx) {
    if (ctx.render?.scene && typeof ctx.render.scene.add === 'function') ctx.render.scene.add(this.mesh = createHeavyMissileMesh());
  }

  launch(from: THREE.Vector3, dir: THREE.Vector3, volume: number): void {
    this.trailClock = this.lightClock = this.ringClock = 0;
    this.place(from, dir);
    const { audio, fx, render } = this.ctx;
    fx?.smoke?.(from, 0xd4d0c8, 1.9, 2.0);
    fx?.sparks?.(from, _want.copy(dir).negate(), 18, 0xffaa38);
    fx?.ring?.(from, dir, 0xff9428, 3.6);
    render?.lights?.flash?.(from, 0xff9428, 90, 30, 0.3);
    audio?.play('rocket_fire', { position: from, pitch: 0.58, volume: 1.25 * volume });
    audio?.play('mortar_tube', { position: from, pitch: 0.68, volume: 0.8 * volume });
  }

  fly(at: THREE.Vector3, dir: THREE.Vector3, age: number, dt: number): void {
    this.place(at, dir);
    this.mesh?.children[0]!.scale.set(1, 1 + 0.22 * Math.sin(age * 71) + 0.16 * Math.sin(age * 113), 1);
    const { fx, render } = this.ctx;
    this.trailClock += dt;
    if (this.trailClock >= 0.035) {
      this.trailClock = 0;
      _trailAt.copy(at).addScaledVector(dir, -1.3);
      fx?.heavyTrail?.(_trailAt, dir);
    }
    this.lightClock += dt;
    if (this.lightClock >= 0.09) {
      this.lightClock = 0;
      _trailAt.copy(at).addScaledVector(dir, -1.6);
      render?.lights?.flash?.(_trailAt, 0xff8a28, 75, 30, 0.2);
    }
    this.ringClock += dt;
    if (this.ringClock >= 0.24) {
      this.ringClock = 0;
      _trailAt.copy(at).addScaledVector(dir, -1);
      fx?.ring?.(_trailAt, dir, 0xffaa44, 1.2);
    }
  }

  hide(): void {
    if (this.mesh) this.mesh.visible = false;
  }

  private place(at: THREE.Vector3, dir: THREE.Vector3): void {
    if (!this.mesh) return;
    this.mesh.visible = true;
    this.mesh.position.copy(at);
    this.mesh.quaternion.setFromUnitVectors(UP, dir);
  }
}

/** Subtle glowing laser-guidance reticle dot on the live aim point while guiding. */
function createGuidanceDotMesh(): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#ff3420').multiplyScalar(4.4),
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), mat);
  dot.visible = false;
  return dot;
}

/**
 * Pure steering step for the Guided Heavy Missile: smoothly turns `velocity` toward `aimPoint`
 * at `turnRate` rad/s while preserving constant `speed` (`16 m/s`).
 */
export function steerWireMissile(
  position: THREE.Vector3,
  velocity: THREE.Vector3,
  aimPoint: THREE.Vector3,
  dt: number,
  speed: number = WIRE.speed,
  turnRate: number = WIRE.turnRate,
): void {
  if (dt <= 0) return;
  _want.subVectors(aimPoint, position);
  const dist = _want.length();
  if (dist > 1e-3) {
    _want.divideScalar(dist);
    if (velocity.lengthSq() < 1e-6) {
      velocity.copy(_want).multiplyScalar(speed);
    } else {
      turnToward(velocity, _want, turnRate * dt);
      velocity.setLength(speed);
    }
  }
}

export class WireShoulder implements FrameShoulderWeapon {
  readonly kind = 'wire' as const;
  reloadLeft = 0;
  readonly missile: WireMissileState = {
    live: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    age: 0,
  };

  private readonly look: MissileLook;
  private newsClock = 0;
  private dot: THREE.Mesh | null = null;
  private motorLoop: LoopHandle | null = null;
  private guideLoop: LoopHandle | null = null;
  private onNews: ((kind: MechKind, values: number[]) => void) | null = null;

  constructor(private readonly ctx: Ctx) {
    ctx.fx?.primeHeavyBlast?.();
    this.look = new MissileLook(ctx);
    if (ctx.render?.scene && typeof ctx.render.scene.add === 'function') {
      this.dot = createGuidanceDotMesh();
      ctx.render.scene.add(this.dot);
    }
  }

  get progress(): number {
    return this.reloadLeft > 0 ? 1 - this.reloadLeft / WIRE.reload : -1;
  }

  update(dt: number, u: ShoulderUpdateContext): void {
    this.onNews = u.onNews;
    this.tickReload(dt);

    if (this.missile.live) {
      this.stepMissile(dt, u.sight.point);
    } else if (this.dot) {
      this.dot.visible = false;
    }

    if (u.pressed) {
      if (!u.online || this.missile.live || this.reloadLeft > 0) {
        this.ctx.audio?.play('weapon_dry');
        return;
      }
      u.mountPos(_launch);
      this.launch(_launch, u.sight.point, u.sight.aim, u.onNews);
    }
  }

  idleUpdate(dt: number): void {
    this.tickReload(dt);
    if (this.missile.live) {
      // Pilot exited mid-flight: missile flies straight along its last heading until impact or timeout.
      this.stepMissile(dt, null);
    }
    if (this.dot) this.dot.visible = false;
  }

  fillCue(cue: ShoulderCue): void {
    const m = this.missile;
    cue.live = cue.good = m.live;
    if (!m.live) return;
    cue.level = clamp(1 - m.age / WIRE.maxFlight);
    cue.seconds = Math.max(0, WIRE.maxFlight - m.age);
    cue.at = m.pos;
    cue.word = 'GUIDING';
  }

  fillRow(row: GunnerWeapon, keyLabel: string, _cycleKeyLabel: string, online: boolean): void {
    row.max = 1;
    if (!online) {
      row.name = `${keyLabel} GUIDED MISSILE // OFFLINE`;
      row.ammo = 0;
      row.reload = -1;
      return;
    }
    if (this.missile.live) {
      row.name = `${keyLabel} GUIDED MISSILE // GUIDING`;
      row.ammo = 0;
      row.reload = this.progress;
      return;
    }
    if (this.reloadLeft > 0) {
      row.name = `${keyLabel} GUIDED MISSILE // RELOADING`;
      row.ammo = 0;
      row.reload = this.progress;
      return;
    }
    row.name = `${keyLabel} GUIDED MISSILE // READY`;
    row.ammo = 1;
    row.reload = -1;
  }

  silence(): void {
    this.stopLoops();
    if (this.dot) this.dot.visible = false;
  }

  reset(): void {
    this.stopLoops();
    this.missile.live = false;
    this.missile.age = 0;
    this.reloadLeft = 0;
    this.look.hide();
    if (this.dot) this.dot.visible = false;
  }

  private tickReload(dt: number): void {
    if (this.reloadLeft <= 0) return;
    this.reloadLeft -= dt;
    if (this.reloadLeft <= 0) {
      this.reloadLeft = 0;
      this.ctx.audio?.play('reload_rocket', { volume: 0.9, pitch: 0.78 });
    }
  }

  private stopLoops(): void {
    this.motorLoop?.stop(0.08);
    this.motorLoop = null;
    this.guideLoop?.stop(0.08);
    this.guideLoop = null;
  }

  private launch(
    from: THREE.Vector3,
    aimPoint: THREE.Vector3,
    aimDir: THREE.Vector3,
    onNews: ((kind: MechKind, values: number[]) => void) | null,
  ): void {
    _dir.subVectors(aimPoint, from);
    if (_dir.lengthSq() < 4) _dir.copy(aimDir);
    if (_dir.lengthSq() < 1e-4) _dir.set(0, 0, -1);
    _dir.normalize();

    const m = this.missile;
    m.live = true;
    m.pos.copy(from);
    m.vel.copy(_dir).multiplyScalar(WIRE.speed);
    m.age = 0;
    this.newsClock = 0;
    this.reloadLeft = WIRE.reload;

    if (this.dot) {
      this.dot.visible = true;
      this.dot.position.copy(aimPoint);
    }

    this.look.launch(from, _dir, 1);
    const { audio, camera } = this.ctx;
    audio?.play('rocket_laser', { pitch: 1.1 });
    camera?.addTrauma?.(0.24);

    this.stopLoops();
    if (audio && typeof audio.startLoop === 'function') {
      this.motorLoop = audio.startLoop('flame_loop', { position: from, volume: 0.42, pitch: 0.62, fadeIn: 0.05 });
      this.guideLoop = audio.startLoop('judge_fan_tension', { volume: 0.12, pitch: 1.32, fadeIn: 0.06 });
    }

    onNews?.('wire', [0, from.x, from.y, from.z, _dir.x, _dir.y, _dir.z]);
  }

  private stepMissile(dt: number, aimPoint: THREE.Vector3 | null): void {
    if (dt <= 0) return;
    const m = this.missile;
    m.age += dt;

    if (aimPoint) {
      steerWireMissile(m.pos, m.vel, aimPoint, dt, WIRE.speed, WIRE.turnRate);
      if (this.dot) {
        this.dot.visible = true;
        this.dot.position.copy(aimPoint);
      }
    }

    const speed = m.vel.length();
    if (speed < 1e-3) {
      this.detonate(m.pos);
      return;
    }
    _dir.copy(m.vel).divideScalar(speed);
    const stepLen = speed * dt;
    _end.copy(m.pos).addScaledVector(_dir, stepLen);

    // 1. World geometry sweep.
    const wall = this.ctx.physics?.raycast(m.pos, _dir, stepLen, CG.World) ?? null;
    const limit = wall ? wall.distance : stepLen;

    // 2. Direct enemy raycast sweep.
    const enemyHit = this.ctx.enemies?.raycast?.(m.pos, _dir, limit) ?? null;
    if (enemyHit) {
      _hit.copy(enemyHit.point);
      this.detonate(_hit);
      return;
    }

    // 3. Contact takes priority over a proximity burst at the far end of the step.
    if (wall) {
      this.ctx.enemies?.vehicles?.direct?.(wall.collider, wall.point, 1400, 'shell', 'wireBomb');
      _hit.copy(wall.point).addScaledVector(wall.normal, WIRE.surfaceOffset);
      this.detonate(_hit);
      return;
    }

    // 4. Close proximity fuse for enemies and paintable vehicles.
    if (this.checkProximity(_end, _hit)) {
      this.detonate(_hit);
      return;
    }

    // Advance missile position.
    m.pos.copy(_end);

    // 5. Max flight timeout (~18 s).
    if (m.age >= WIRE.maxFlight) {
      this.detonate(m.pos);
      return;
    }

    // Update visuals, contrail, and guidance audio.
    this.look.fly(m.pos, _dir, m.age, dt);
    this.motorLoop?.setPosition(m.pos);
    if (this.guideLoop && aimPoint) {
      const dist = m.pos.distanceTo(aimPoint);
      this.guideLoop.setPitch(1.22 + (1 - clamp(dist / 120)) * 0.42);
    }

    this.newsClock += dt;
    if (this.newsClock >= WIRE.newsEvery) {
      this.newsClock = 0;
      this.onNews?.('wire', [2, m.pos.x, m.pos.y, m.pos.z, _dir.x, _dir.y, _dir.z]);
    }
  }

  private checkProximity(at: THREE.Vector3, out: THREE.Vector3): boolean {
    const enemies = this.ctx.enemies;
    if (!enemies) return false;
    if (typeof enemies.query === 'function') {
      const n = enemies.query(at, WIRE.proximityRadius + 1.2, _enemyScratch) || 0;
      for (let i = 0; i < n; i++) {
        const e = _enemyScratch[i]!;
        if (e.alive && e.center.distanceTo(at) <= WIRE.proximityRadius) {
          _enemyScratch.length = 0;
          out.copy(at);
          return true;
        }
      }
      _enemyScratch.length = 0;
    }
    const vehicles = enemies.vehicles;
    if (vehicles && typeof vehicles.paintable === 'function') {
      const m = vehicles.paintable(_vehicleScratch);
      for (let i = 0; i < m; i++) {
        const v = _vehicleScratch[i]!;
        if (!v.alive) continue;
        // Keep closing on a real hull until contact or a near miss. Its paint radius can span empty air.
        const distance = v.hullDistance ? v.hullDistance(at) : v.center.distanceTo(at) - (v.paintRadius ?? 1.5);
        if (distance <= 0.55 && (!v.hullDistance || distance > v.hullDistance(this.missile.pos) + 1e-5)) {
          _vehicleScratch.length = 0;
          out.copy(at);
          return true;
        }
      }
      _vehicleScratch.length = 0;
    }
    return false;
  }

  private detonate(at: THREE.Vector3): void {
    this.missile.live = false;
    this.stopLoops();
    this.look.hide();
    if (this.dot) this.dot.visible = false;

    megaBlast(this.ctx, at, 1, { source: 'wireBomb', heavy: true });
    this.onNews?.('wire', [1, at.x, at.y, at.z]);
  }
}

interface Copy {
  live: boolean;
  readonly pos: THREE.Vector3;
  readonly dir: THREE.Vector3;
  /** What is left to make up between where it was drawn and where the pilot's screen had it. */
  readonly drift: THREE.Vector3;
  age: number;
  heard: number;
  readonly look: MissileLook;
  loop: LoopHandle | null;
}

/** Teammates' missiles on this screen: the same missile, flown on by the notes of its pilot and gone at its blast. */
class MissileCopies {
  readonly copies: Copy[] = [];
  private readonly step = (dt: number): void => this.update(dt);

  constructor(private readonly ctx: Ctx) {
    ctx.fx?.primeHeavyBlast?.();
    for (let i = 0; i < WIRE.copies; i++) {
      this.copies.push({
        live: false, pos: new THREE.Vector3(), dir: new THREE.Vector3(), drift: new THREE.Vector3(), age: 0, heard: 0, look: new MissileLook(ctx), loop: null,
      });
    }
    ctx.events?.on?.('game:state', e => {
      if (e.to === 'menu' || e.to === 'boot') for (const c of this.copies) this.retire(c);
    });
  }

  launch(from: THREE.Vector3, dir: THREE.Vector3): void {
    this.start(from, dir).look.launch(from, dir, 0.94);
  }

  /** Where the pilot has it now. One nobody saw leave (a late joiner's) starts here. */
  steer(at: THREE.Vector3, dir: THREE.Vector3): void {
    const c = this.nearest(at, 20) ?? this.start(at, dir);
    c.drift.subVectors(at, c.pos);
    c.dir.copy(dir);
    c.heard = 0;
  }

  land(at: THREE.Vector3): void {
    const c = this.nearest(at, 40);
    if (c) this.retire(c);
  }

  update(dt: number): void {
    let live = 0;
    for (const c of this.copies) {
      if (!c.live) continue;
      c.age += dt;
      c.heard += dt;
      if (c.heard > WIRE.copyPatience) {
        this.retire(c);
        continue;
      }
      live++;
      const catchUp = Math.min(1, dt * 9);
      c.pos.addScaledVector(c.dir, WIRE.speed * dt).addScaledVector(c.drift, catchUp);
      c.drift.multiplyScalar(1 - catchUp);
      c.look.fly(c.pos, c.dir, c.age, dt);
      c.loop?.setPosition(c.pos);
    }
    if (!live) this.ctx.physics?.preStep?.delete(this.step);
  }

  private start(from: THREE.Vector3, dir: THREE.Vector3): Copy {
    let c = this.copies[0]!;
    for (const x of this.copies) {
      if (!x.live) { c = x; break; }
      if (x.age > c.age) c = x;
    }
    this.retire(c);
    c.live = true;
    c.pos.copy(from);
    c.dir.copy(dir);
    c.drift.setScalar(0);
    c.age = c.heard = 0;
    c.loop = this.ctx.audio?.startLoop?.('flame_loop', { position: from, volume: 0.42, pitch: 0.62, fadeIn: 0.05 }) ?? null;
    this.ctx.physics?.preStep?.add(this.step);
    return c;
  }

  private retire(c: Copy): void {
    c.live = false;
    c.look.hide();
    c.loop?.stop(0.08);
    c.loop = null;
  }

  private nearest(at: THREE.Vector3, within: number): Copy | null {
    let best: Copy | null = null;
    for (const c of this.copies) {
      const d = c.live ? c.pos.distanceTo(at) : Infinity;
      if (d < within) {
        best = c;
        within = d;
      }
    }
    return best;
  }
}

const copies = new WeakMap<Ctx, MissileCopies>();

/** This screen's copies of teammates' missiles. */
export function missileCopies(ctx: Ctx): MissileCopies {
  let c = copies.get(ctx);
  if (!c) copies.set(ctx, c = new MissileCopies(ctx));
  return c;
}

export const WIRE_PLUGIN: ShoulderPlugin = {
  kind: 'wire',
  newsKinds: ['wire'],
  create: ctx => new WireShoulder(ctx),
  remoteNews(ctx: Ctx, _kind: MechKind, values: number[]): void {
    if (values.length < 4) return;
    const phase = values[0]!;
    _launch.set(values[1]!, values[2]!, values[3]!);
    if (values.length >= 7) {
      _dir.set(values[4]!, values[5]!, values[6]!);
      if (_dir.lengthSq() < 1e-4) _dir.set(0, 0, -1);
      else _dir.normalize();
      if (phase === 0) missileCopies(ctx).launch(_launch, _dir);
      else if (phase === 2) missileCopies(ctx).steer(_launch, _dir);
      return;
    }
    if (phase === 1) {
      missileCopies(ctx).land(_launch);
      megaBlast(ctx, _launch, 1, { source: 'wireBomb', cosmetic: true, mirrored: true, heavy: true });
    }
  },
};
