/**
 * Orbital Lance. A pilot laser finds the ground, then a burning beam stands on the map and follows the player's aim at a
 * fixed top speed, so it is steered and never teleported. It starts wide and sets people alight. Then it draws in: thinner,
 * redder, louder, higher, and whoever it touches is vaporized. At the end it is a white needle for a breath, and where it
 * stands it detonates: a plasma blast that vaporizes everyone in it. `beamAt` is that whole clock.
 */
import * as THREE from 'three';
import type { AudioPlayHandle, DamageInfo, LoopHandle } from '../../core/contracts';
import type { EnemyInstance, ExplosionSpec } from '../../core/gameplay';
import { clamp, lerp, rand, smoothstep, TAU } from '../../core/math';
import { blastMark } from '../../fx/recipes/craters';
import { novaBurst, warmNova } from '../../weapons/lanceNova';
import { CALLINS, ORBITAL as O } from '../data';
import { GroundRing } from './ground';
import type { NewsKind } from './link';
import { aboveFloor, TELL_EVERY, type Strike, type StrikeKit, type StrikeNet, type StrikeOrder } from './shared';
import type { Targeting } from './targeting';

const BEAM_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vView;
varying float vY;
varying float vTurn;
void main() {
  vTurn = atan(position.z, position.x);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vView = -mv.xyz;
  vY = position.y;
  gl_Position = projectionMatrix * mv;
}`;

const BEAM_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uCore;
uniform vec3 uRim;
uniform float uTime;
uniform float uPower;
uniform float uFocus;
varying float vTurn;
varying vec3 vN;
varying vec3 vView;
varying float vY;
void main() {
  float facing = abs(dot(normalize(vN), normalize(vView)));
  float core = pow(facing, 5.0);
  float body = pow(facing, 1.6);
  // Pulses racing down the column sell the energy arriving from orbit.
  float pulse = 0.72 + 0.28 * sin(vY * 0.55 + uTime * 46.0) * sin(vY * 0.17 - uTime * 21.0);
  vec3 c = uRim * body * pulse + uCore * core;
  // Drawn in, it winds up: two strands of light screw down it, faster and tighter the denser it is.
  float strand = pow(0.5 + 0.5 * sin(vTurn * 2.0 + vY * (0.35 + uFocus * 0.5) + uTime * (14.0 + uFocus * 40.0)), 10.0);
  c += (uCore * 0.5 + uRim) * strand * uFocus * (0.3 + 0.7 * facing);
  gl_FragColor = vec4(c * uPower, 1.0);
}`;

const POOL_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform float uTime;
uniform float uPower;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float ripple = 0.5 + 0.5 * sin(r * 22.0 - uTime * 18.0 + sin(a * 5.0 + uTime * 3.0) * 1.5);
  float fall = smoothstep(1.0, 0.1, r);
  float hot = smoothstep(0.42, 0.0, r);
  vec3 c = uColor * fall * (0.35 + ripple * 0.65) + vec3(1.0, 0.92, 0.85) * hot * 3.0;
  gl_FragColor = vec4(c * uPower, 1.0);
}`;

/** The ground round a beam that is drawing in: light running inwards to it along the floor, in streaks and closing rings. */
const GATHER_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform float uTime;
uniform float uPower;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x) / 6.2831853 + 0.5;
  float lane = floor(a * 46.0);
  float seed = fract(sin(lane * 91.7) * 4375.5);
  float across = 1.0 - abs(fract(a * 46.0) * 2.0 - 1.0);
  float run = fract(r * (0.7 + seed * 0.5) + uTime * (1.3 + seed) + seed * 7.0);
  float streak = pow(run, 7.0) * smoothstep(0.35, 0.9, across) * step(0.35, seed);
  float ring = pow(fract(r * 1.6 + uTime * 1.9), 16.0) * 0.8;
  float fall = smoothstep(1.0, 0.55, r) * smoothstep(0.02, 0.14, r);
  gl_FragColor = vec4(uColor * (streak * 1.6 + ring) * fall * uPower, 1.0);
}`;

const POOL_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

function additive(vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, toneMapped: false, fog: false,
  });
}

const HOT = new THREE.Color('#ff2fb0').multiplyScalar(3.2);
const WHITE = new THREE.Color('#fff2f8').multiplyScalar(7);
const FIRE = '#ff5a10';
const FLAME = new THREE.Color(FIRE).multiplyScalar(2.6);
/** Drawn in: red, then white. */
const RED = new THREE.Color('#ff1204').multiplyScalar(3.6);
const BLANK = new THREE.Color('#ffffff').multiplyScalar(4.5);
/** The heart of it: white, then the orange of hot metal as it reddens, then white again. */
const HEART = new THREE.Color('#ff5a1c').multiplyScalar(5.5);
/** Metres the light runs in from along the floor. */
const GATHER = 15;
/** Bursts that follow the detonation. */
const ROLLS = 11;
const VAPOR = '#ff5a3a';

/**
 * The beam `burnT` seconds after it lit. `focus`: 0 wide open to 1 a needle. `white`: 0 to 1 over its last breath.
 * `reach`: metres it burns out to. `core`: its drawn radius. `damage`: a second, to anyone but a boss.
 */
export function beamAt(burnT: number): { focus: number; white: number; reach: number; core: number; damage: number } {
  const u = clamp((burnT - O.focusFrom) / (O.focusBy - O.focusFrom));
  const focus = u * u * (3 - 2 * u);
  return {
    focus,
    white: smoothstep(O.focusBy - 0.35, O.focusBy + 0.15, burnT),
    reach: lerp(CALLINS.orbital.radius, O.focusRadius, focus),
    core: lerp(O.coreRadius, O.focusCore, focus),
    damage: lerp(O.damagePerSecond, O.denseDamage, focus * focus),
  };
}

export const orbitalMaterials = (): { column: THREE.ShaderMaterial; pool: THREE.ShaderMaterial; gather: THREE.ShaderMaterial } => ({
  column: additive(BEAM_VERT, BEAM_FRAG, { uCore: { value: WHITE.clone() }, uRim: { value: HOT.clone() }, uTime: { value: 0 }, uPower: { value: 0 }, uFocus: { value: 0 } }),
  pool: additive(POOL_VERT, POOL_FRAG, {
    uColor: { value: FLAME.clone() }, uTime: { value: 0 }, uPower: { value: 0 },
  }),
  gather: additive(POOL_VERT, GATHER_FRAG, { uColor: { value: RED.clone() }, uTime: { value: 0 }, uPower: { value: 0 } }),
});

const _up = new THREE.Vector3(0, 1, 0);
const _aim = new THREE.Vector3();
const _step = new THREE.Vector3();
const _from = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _blastAt = new THREE.Vector3();
const _rim = new THREE.Color();
const _light = new THREE.Color();

export class Orbital implements Strike {
  private t = 0;
  private ignited = false;
  private blown = false;
  private rolled = 0;
  private rising = false;
  private steered = true;
  private tickIn = 0;
  private scorched = 0;
  private readonly point = new THREE.Vector3();
  readonly where = this.point;
  private readonly lastScorch = new THREE.Vector3();
  private readonly group = new THREE.Group();
  private readonly column: THREE.Mesh;
  private readonly sheath: THREE.Mesh;
  private readonly pool: THREE.Mesh;
  private readonly gather: THREE.Mesh;
  private readonly gatherMat: THREE.ShaderMaterial;
  private readonly columnMat: THREE.ShaderMaterial;
  private readonly poolMat: THREE.ShaderMaterial;
  private readonly ring: GroundRing;
  private hum: LoopHandle | null = null;
  private whine: AudioPlayHandle | null = null;
  private readonly near: EnemyInstance[] = [];
  private readonly burn: DamageInfo = {
    amount: O.damagePerSecond * O.tick, type: 'fire', point: new THREE.Vector3(), dir: new THREE.Vector3(0, -1, 0),
    force: 8, source: 'orbital', severMult: 2,
  };
  private readonly end: DamageInfo = {
    amount: 99999, type: 'explosive', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 300, source: 'orbital', gib: true, vaporize: true,
    reach: 0, blastKind: 'plasma',
  };
  /** What the blast does past the people in it: bosses, vehicles, the push. `worldObject`: the look and the sound are this file's. */
  private readonly blast: ExplosionSpec = {
    radius: O.blastRadius, damage: O.blastDamage, kind: 'plasma', source: 'orbital', team: 'player', selfDamage: 0, playerPush: 24, vaporize: true,
    ignoresCover: true, worldObject: true, mirrored: true,
  };

  /** Co-op: the caller's aim on the ground as last told, which a copy steers by; and the caller's clock for telling it. */
  private readonly told = new THREE.Vector3();
  private hasTold = false;
  private tellIn = 0;

  constructor(private readonly kit: StrikeKit, order: StrikeOrder, private readonly targeting: Pick<Targeting, 'solve'>, private readonly net: StrikeNet = {}) {
    const { ctx } = kit;
    this.point.copy(order.point);
    this.lastScorch.copy(order.point);
    this.ring = new GroundRing(ctx);
    this.ring.setColor(CALLINS.orbital.color, 2);

    const materials = orbitalMaterials();
    this.columnMat = materials.column;
    this.poolMat = materials.pool;
    this.gatherMat = materials.gather;
    const beam = new THREE.CylinderGeometry(1, 1, O.height, 24, 1, true);
    beam.translate(0, O.height / 2, 0);
    this.column = new THREE.Mesh(beam, this.columnMat);
    this.column.scale.set(O.coreRadius, 1, O.coreRadius);
    this.sheath = new THREE.Mesh(beam, this.columnMat);
    this.sheath.scale.set(O.coreRadius * 1.9, 1, O.coreRadius * 1.9);
    this.pool = new THREE.Mesh(new THREE.CircleGeometry(CALLINS.orbital.radius * 1.5, 40).rotateX(-Math.PI / 2), this.poolMat);
    this.pool.position.y = 0.14;
    this.gather = new THREE.Mesh(new THREE.CircleGeometry(GATHER, 48).rotateX(-Math.PI / 2), this.gatherMat);
    this.gather.position.y = 0.2;
    this.column.frustumCulled = this.sheath.frustumCulled = this.pool.frustumCulled = this.gather.frustumCulled = false;
    this.group.add(this.column, this.sheath, this.pool, this.gather);
    this.group.visible = false;
    ctx.render.scene.add(this.group);
    warmNova(ctx);
    ctx.audio.play('walkietalkie_fire');
    ctx.audio.play('orbital_charge');
  }

  update(dt: number): boolean {
    this.t += dt;
    const { render, fx } = this.kit.ctx;
    if (!this.blown) this.steer(dt);
    this.group.position.copy(this.point);

    if (!this.ignited) {
      // The pilot laser: a needle from the sky, thin enough that the ignition feels like a door opening.
      _from.copy(this.point).setY(this.point.y + O.height);
      fx.beam(_from, this.point, 'laser', 0.1, 0.05);
      this.ring.show(this.point, CALLINS.orbital.radius);
      this.ring.setOpacity(0.5 + this.t);
      this.ring.tick(this.t);
      if (this.t >= O.chargeTime) this.ignite();
      return false;
    }

    const burnT = this.t - O.chargeTime;
    this.columnMat.uniforms.uTime!.value = this.poolMat.uniforms.uTime!.value = this.gatherMat.uniforms.uTime!.value = this.t;
    if (burnT >= O.burnTime) {
      if (!this.blown) this.detonate();
      return this.flare(burnT - O.burnTime);
    }

    const { focus, white, reach, core } = beamAt(burnT);
    const swell = Math.min(1, burnT / 0.12);
    // It never dims as it narrows: the same light through less and less beam.
    const power = swell * (1 + focus * 0.35 + white * 0.25);
    _rim.copy(HOT).lerp(RED, clamp(focus * 1.5)).lerp(BLANK, white);
    (this.columnMat.uniforms.uRim!.value as THREE.Color).copy(_rim);
    (this.columnMat.uniforms.uCore!.value as THREE.Color).copy(WHITE).lerp(HEART, clamp(focus * 1.5)).lerp(WHITE, white);
    this.columnMat.uniforms.uFocus!.value = focus;
    this.columnMat.uniforms.uPower!.value = power;
    (this.poolMat.uniforms.uColor!.value as THREE.Color).copy(FLAME).lerp(RED, focus).lerp(BLANK, white);
    this.poolMat.uniforms.uPower!.value = power;
    (this.gatherMat.uniforms.uColor!.value as THREE.Color).copy(RED).lerp(BLANK, white * 0.6);
    this.gatherMat.uniforms.uPower!.value = smoothstep(0.02, 0.5, focus) * (0.7 + 0.9 * white);
    const width = core * (1 + Math.sin(this.t * (31 + focus * 50)) * (0.05 + focus * 0.12) + (1 - swell) * 1.4);
    this.column.scale.set(width, 1, width);
    // The glow round it stays a little wide, so a needle of light can still be found across the map.
    const glow = width * 1.9 + focus * 0.15;
    this.sheath.scale.set(glow, 1, glow);
    const pool = lerp(1, 0.42, focus);
    this.pool.scale.set(pool, 1, pool);
    this.ring.show(this.point, reach);
    this.ring.setOpacity(0.5 * swell);
    this.ring.tick(this.t);

    render.lights.flash(this.point, _light.copy(_rim).multiplyScalar(1 / Math.max(_rim.r, _rim.g, _rim.b)), 26 * swell * (1 - focus * 0.45), 36 + focus * 18, 0.09);
    this.strain(burnT, focus);
    this.tickIn -= dt;
    if (this.tickIn <= 0) {
      this.tickIn += O.tick;
      this.burnTick(burnT);
    }
    return false;
  }

  /** Over, but for the light and the noise: the player has their gun back. */
  get spent(): boolean {
    return this.blown;
  }

  /** How near the player is to it: 1 beside it, 0 at `far` metres. */
  private nearness(far: number): number {
    const { player } = this.kit.ctx;
    return clamp(1 - player.position.distanceTo(this.point) / far);
  }

  /** The machine winding up: the pitch climbs, and the ground shakes harder the denser it gets and the nearer you stand. */
  private strain(burnT: number, focus: number): void {
    const { audio, camera } = this.kit.ctx;
    this.hum?.setPitch(1 + focus * 1.5, 0.1);
    this.hum?.setVolume(1 + focus * 0.5, 0.1);
    if (!this.rising && burnT >= O.focusFrom) {
      this.rising = true;
      this.whine = audio.playTracked?.('orbital_focus', { position: this.point, unaffectedByTime: true }) ?? null;
    }
    this.whine?.setPosition?.(this.point);
    const near = this.nearness(O.rumble);
    camera.addTrauma(0.1 + focus * 0.12 + near * (0.1 + focus * 0.42));
  }

  /** The player lets go: the beam stays where it stands and burns out on its own. */
  release(): void {
    if (this.steered) this.net.tell?.('release');
    this.steered = false;
  }

  news(kind: NewsKind, v: readonly number[]): void {
    if (kind === 'release') this.steered = false;
    else if (kind === 'steer' && v.length >= 3) {
      this.told.set(v[0]!, v[1]!, v[2]!);
      this.hasTold = true;
    }
  }

  /** Where the beam is being steered: the player's own aim, or on a copy the caller's as last told. False for nowhere. */
  private aim(dt: number, out: THREE.Vector3): boolean {
    const { net } = this;
    if (net.puppet) {
      if (this.hasTold) out.copy(this.told);
      return this.hasTold;
    }
    if (!this.targeting.solve(out)) return false;
    if (net.tell && (this.tellIn -= dt) <= 0) {
      this.tellIn = Math.max(0, this.tellIn + TELL_EVERY);
      net.tell('steer', [out.x, out.y, out.z]);
    }
    return true;
  }

  private steer(dt: number): void {
    // Never slower than the player can run, so a moving target can always be reached.
    if (!this.steered || !this.aim(dt, _aim)) return;
    _step.subVectors(_aim, this.point);
    const d = _step.length();
    if (d < 1e-3) return;
    const move = Math.min(d, O.steerSpeed * dt);
    this.point.addScaledVector(_step, move / d);
    this.point.y = _aim.y;
  }

  private ignite(): void {
    const { audio, camera, combat, fx, render, time } = this.kit.ctx;
    this.ignited = true;
    this.group.visible = true;
    this.hum = audio.startLoop('orbital_beam_loop', { position: this.point });
    audio.play('orbital_strike', { position: this.point });
    render.post.flash('#ff6ac8', 0.7, 0.35);
    render.post.chromatic(1.1, 0.5);
    render.post.radialBlur(0.35, 0.35);
    camera.fovPunch(8, 0.4);
    camera.addTrauma(0.7);
    time.hitStop(0.06);
    fx.ring(this.point, _up, CALLINS.orbital.color, 22);
    combat.explode(aboveFloor(this.point), {
      radius: CALLINS.orbital.radius * 1.5, damage: 260, kind: 'plasma', source: 'orbital', team: 'player', selfDamage: 0, mirrored: true,
    });
  }

  private burnTick(burnT: number): void {
    const { enemies, fx, physics, render } = this.kit.ctx;
    const { focus, reach: radius, damage } = beamAt(burnT);
    const dense = focus >= O.vaporizeFrom;
    // A copy of someone else's beam (co-op) sets nobody alight and burns nobody: the caller's own does.
    const count = this.kit.cosmetic ? 0 : enemies.query(this.point, radius, this.near);
    for (let i = 0; i < count; i++) {
      const e = this.near[i]!;
      if (!e.alive) continue;
      // Dense enough, there is nobody left to burn.
      if (!dense) enemies.afflict(e, 'burn', O.burnSeconds);
      this.burn.vaporize = dense || undefined;
      this.burn.amount = O.tick * (e.isBoss ? Math.min(damage, O.damagePerSecond * O.bossDense) : damage);
      this.burn.point.copy(e.center);
      this.burn.dir.subVectors(e.center, this.point).setY(0.6).normalize();
      enemies.applyDamage(e, this.burn);
    }
    physics.radialImpulse(this.point, radius * 1.3, 18);
    fx.embers(this.point, 14, 3.5);
    fx.sparks(this.point, _up, Math.round(14 + focus * 22), dense ? VAPOR : FIRE);
    if (focus > 0.4) render.post.chromatic(0.7 * focus * this.nearness(30), 0.15);
    fx.smoke(_from.copy(this.point).setY(this.point.y + rand(0.5, 3)), '#2a1a1e', lerp(4.5, 2, focus), 2.2);
    fx.heatShimmer(this.point, 6, 0.3);
    if (this.point.distanceToSquared(this.lastScorch) > O.scorchSpacing * O.scorchSpacing || this.scorched === 0) {
      this.lastScorch.copy(this.point);
      this.scorched++;
      render.decals.add('scorch', this.point, _up, lerp(5.5, 2.6, focus), rand(0, TAU));
    }
    this.hum?.setPosition(this.point);
  }

  /** The end of it: everything it drew in goes off at once, where it stands. */
  private detonate(): void {
    const { audio, camera, combat, enemies, fx, hud, render, time, world } = this.kit.ctx;
    this.blown = true;
    this.hum?.stop(0.03);
    this.hum = null;
    this.whine?.stop(0.03);
    this.whine = null;
    this.ring.hide();
    this.pool.visible = this.gather.visible = false;
    const at = _blastAt.copy(aboveFloor(this.point));
    const near = this.nearness(130), far = this.nearness(300);

    audio.play('orbital_blast', { position: this.point, unaffectedByTime: true });
    render.post.flash('#ffffff', 0.35 + 2.2 * near * near, 0.3 + 0.35 * near);
    render.post.chromatic(0.4 + 1.8 * near, 0.7);
    render.post.radialBlur(0.75 * near, 0.5);
    render.lights.flash(at, '#ffd8f0', 160, O.blastRadius * 5, 0.9);
    camera.fovPunch(4 + 16 * near, 0.7);
    camera.addTrauma(0.3 * far + 0.7 * Math.sqrt(near));
    time.hitStop(0.05 + 0.07 * near);

    novaBurst(this.kit.ctx, at, O.blastRadius, 'implosion', true);
    fx.explosion(at, { radius: O.blastRadius * 0.8, kind: 'orbital', scale: 1.4 });
    fx.collapse?.(this.point, 0.8);
    fx.ring(this.point, _up, '#ffffff', O.blastRadius * 2.4);
    fx.ring(this.point, _up, CALLINS.orbital.color, O.blastRadius * 1.5);
    fx.embers(at, 80, O.blastRadius * 0.4);
    fx.sparks(at, _up, 80, '#ffc0e8');
    fx.heatShimmer(at, O.blastRadius * 1.3, 2);
    blastMark(this.kit.ctx, at, O.blastRadius * 1.2, 'finisher');

    // A copy of someone else's (co-op) vaporizes nobody and breaks nothing: the caller's own does.
    if (!this.kit.cosmetic) {
      let kills = 0;
      const count = enemies.query(at, O.blastRadius, this.near);
      for (let i = 0; i < count; i++) {
        const e = this.near[i]!;
        // Bosses take the blast itself, below.
        if (!e.alive || e.isBoss) continue;
        this.end.point.copy(e.center);
        this.end.dir.subVectors(e.center, at).setY(0);
        if (this.end.dir.lengthSq() < 1e-4) this.end.dir.set(0, 1, 0);
        this.end.dir.normalize().setY(0.6).normalize();
        enemies.applyDamage(e, this.end);
        if (!e.alive) kills++;
      }
      if (kills) hud.hitMarker('kill');
    }
    combat.explode(at, this.blast);
    if (!this.kit.cosmetic) world?.objects?.damageExplosivesInRadius(at, O.blastRadius, O.blastDamage, 'orbital');
  }

  /** After the first flash it keeps going off: smaller bursts rolling out over the ground and boiling up the middle. */
  private roll(since: number): void {
    const { fx } = this.kit.ctx;
    while (this.rolled < ROLLS && since >= 0.07 + this.rolled * 0.055) {
      // Two out over the ground, past the ball of light, for each one up over it.
      const i = this.rolled++, up = i % 3 === 2, a = i * 2.39996, r = O.blastRadius * (up ? 0.14 : 0.55 + 0.3 * (i / ROLLS));
      _from.set(this.point.x + Math.cos(a) * r, this.point.y + (up ? 9 + i * 1.1 : 2.5), this.point.z + Math.sin(a) * r);
      fx.explosion(_from, { radius: up ? 16 : 12, kind: 'orbital', scale: 0.8 });
      fx.smoke(_from, '#3a1c38', up ? 9 : 6, 2.6);
    }
  }

  /** The pillar of light the blast throws back up the beam: out in a blink, then thinning away. True when it has gone. */
  private flare(since: number): boolean {
    this.roll(since);
    const u = clamp(since / O.flareTime), out = 1 - (1 - clamp(since / 0.12)) ** 3;
    const width = lerp(O.focusCore, 7, out) * (1 - u) ** 1.4;
    this.column.scale.set(width, 1, width);
    this.sheath.scale.set(width * 1.7, 1, width * 1.7);
    // Inside the light there is nothing to see but light, so it is dimmer to somebody standing by it.
    this.columnMat.uniforms.uPower!.value = (1 - u) ** 2 * lerp(2.4, 0.7, this.nearness(40));
    (this.columnMat.uniforms.uRim!.value as THREE.Color).copy(BLANK).lerp(HOT, clamp(u * 2.2));
    this.columnMat.uniforms.uFocus!.value = 0.6;
    return since >= O.flareTime;
  }

  dispose(): void {
    this.hum?.stop(0.1);
    this.hum = null;
    this.whine?.stop(0.1);
    this.whine = null;
    this.kit.ctx.render.scene.remove(this.group);
    this.column.geometry.dispose();
    this.pool.geometry.dispose();
    this.gather.geometry.dispose();
    this.gatherMat.dispose();
    this.columnMat.dispose();
    this.poolMat.dispose();
    this.ring.dispose();
  }
}
