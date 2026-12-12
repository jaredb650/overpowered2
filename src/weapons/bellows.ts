/**
 * The Bellows (weapon id `autoclave`, key 7 under the Lance): a pressure instrument with no rounds. A physics toy.
 *
 * - **Left click, the shockwave.** Everything in a short cone ahead of the muzzle is thrown: a living body takes a blow
 *   (`BELLOWS.puntType`, through `enemies.applyDamage`, so the damage model ragdolls it and a co-op host checks it), and the
 *   dead, loose limbs, gibs, organs and debris are thrown by gore and physics (`GoreSystem.punt`, `PhysicsSystem.coneImpulse`).
 *   Breakable furniture, glass and barrels its lines meet take a knock, as from a round.
 * - **Right click held, the draw.** The body under the crosshair is taken and carried on it at a held distance: a corpse or a
 *   loose limb by the bone that was aimed at, a living body by its chest once the draw's own hit (`BELLOWS.seizeType`) has
 *   taken it off its feet, limp and alive. The carry is a spring on that one bone, written as a velocity each frame
 *   (`GoreSystem.carry`): the joints bring the rest, so the limbs swing. The wheel moves it nearer and further.
 *   Letting go drops it; a living body lies a moment and gets up.
 * - **Left click while carrying, the throw.** The body leaves along the aim (`GoreSystem.fling`), and for a moment it is a
 *   projectile: a living enemy it reaches is knocked down by it.
 *
 * A boss, a machine and anything as heavy as a Brute cannot be drawn (`bellowsLifts`); the HUD says so (`status`).
 *
 * `cosmetic` is a friend's Bellows drawn on this screen in co-op (weapons/watch.ts): it hurts nothing and draws nothing off
 * its feet. It shows their pulse and their beam, throws this screen's own dead with their shockwave, and carries what they
 * carry: this screen's copy of the enemy they named, or the corpse on their aim. On the host that carry is what moves the
 * real enemy a guest holds: the guest asked for it with a hit the host checked like any other.
 *
 * Clocks: `dt` is the caller's (the player's own `playerDt`, or the world's for a friend's). Nothing is allocated per frame.
 */
import * as THREE from 'three';
import { CG, type CharacterInstance, type CorpseHit, type Ctx, type DamageInfo, type LoopHandle, type PlayOptions, type RayHit, type SoundLayer } from '../core/contracts';
import { toldKill, type EnemyInstance } from '../core/gameplay';
import { clamp, lerp } from '../core/math';
import { BELLOWS, bellowsLifts, WEAPONS } from './data';

/** The sounds it makes, all of them already in the catalogue (src/audio/catalog.ts). */
export const BELLOWS_SOUNDS = {
  punt: [
    { id: 'slam_impact', volume: 0.85, pitch: 1.3 },
    { id: 'launcher_thump', volume: 1, pitch: 0.72 },
    { id: 'jump_pad', volume: 0.55, pitch: 0.62 },
  ] as readonly SoundLayer[],
  launch: [
    { id: 'slam_impact', volume: 1, pitch: 1.05 },
    { id: 'launcher_thump', volume: 1, pitch: 0.6 },
    { id: 'lance_thunder', volume: 0.45, pitch: 1.5 },
  ] as readonly SoundLayer[],
  grab: 'magnet_pull',
  drop: 'railgun_fizzle',
  deny: 'ui_error',
  loop: 'railgun_charge_loop',
} as const;

/**
 * A pulse is `RINGS` rings of warm light leaving the muzzle one after another, `RING_GAP` seconds apart: each runs down the
 * aim, slowing, and opens as it goes, the later ones wider and slower, so together they draw the cone. `RING_LIFE` seconds each.
 */
const RINGS = 4;
const RING_GAP = 0.04;
const RING_LIFE = 0.34;
const MAX_PULSES = 3;
/** Bodies in flight watched at once, and enemies each can knock down. */
const MAX_FLYING = 3;
const MAX_STRUCK = 10;
/** Points along the beam's curve. */
const BEAM_SEGMENTS = 22;
/** Seconds a friend's carry goes on without another word from them (one comes every 120 ms). */
const WATCH_HOLD = 0.75;
/** How far from a friend's eye a living body may be for this screen to carry it for them, past the draw's own reach. */
const WATCH_SLACK = 8;
const CHEST = 2;
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
/** The way a ring's flat face looks before it is turned to the aim. */
const FACING = new THREE.Vector3(0, 0, 1);

const BEAM_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
/** A warm core with a softer rim, and knots of light running up it from the gun to what it holds. */
const BEAM_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uCore;
uniform vec3 uRim;
uniform float uTime;
uniform float uPower;
uniform float uLen;
varying vec2 vUv;
void main() {
  float x = 1.0 - abs(vUv.y * 2.0 - 1.0);
  float d = vUv.x * uLen;
  float knots = 0.62 + 0.38 * sin(d * 5.2 - uTime * 23.0) * sin(d * 1.3 - uTime * 7.0);
  float ends = smoothstep(0.0, 0.35, d) * smoothstep(0.0, 0.25, uLen - d);
  vec3 c = uRim * pow(x, 1.5) * knots + uCore * smoothstep(0.55, 0.95, x) * (0.7 + 0.3 * knots);
  gl_FragColor = vec4(c * uPower * ends, 1.0);
}`;
const RING_VERT = /* glsl */ `
varying float vR;
void main() {
  vR = length(position.xy);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
/** One ring of a pulse: a thin bright band with a soft skirt inside it, breaking up into arcs as it dies. */
const RING_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uCore;
uniform vec3 uRim;
uniform float uPower;
uniform float uAge;
varying float vR;
void main() {
  float t = clamp((vR - 0.72) / 0.28, 0.0, 1.0);
  float band = smoothstep(0.55, 0.86, t) * smoothstep(1.0, 0.9, t);
  float skirt = pow(t, 3.0) * 0.35;
  gl_FragColor = vec4((uCore * band + uRim * (band * 0.6 + skirt)) * uPower * (1.0 - uAge * uAge), 1.0);
}`;
const GLOW_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uCore;
uniform vec3 uRim;
uniform float uTime;
uniform float uPower;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float core = smoothstep(0.34, 0.0, r);
  float halo = pow(max(0.0, 1.0 - r), 2.4) * (0.75 + 0.25 * sin(a * 6.0 + uTime * 9.0));
  float ring = smoothstep(0.1, 0.0, abs(r - (0.52 + 0.08 * sin(uTime * 13.0)))) * 0.5;
  gl_FragColor = vec4((uCore * core + uRim * (halo + ring)) * uPower, 1.0);
}`;

interface Pulse {
  active: boolean;
  readonly origin: THREE.Vector3;
  readonly dir: THREE.Vector3;
  age: number;
  emitted: number;
  scale: number;
  reach: number;
}

/** One ring of a pulse in flight. Its mesh is made the first time a pulse is drawn. */
interface Ring {
  active: boolean;
  age: number;
  /** Which of its pulse's rings it is, 0 the first: later ones go less far and open wider. */
  k: number;
  scale: number;
  reach: number;
  readonly origin: THREE.Vector3;
  readonly dir: THREE.Vector3;
  mesh: THREE.Mesh | null;
  mat: THREE.ShaderMaterial | null;
}

interface Flying {
  active: boolean;
  /** The body: a character gore has (dead, or down and alive), or a corpse hit. */
  char: CharacterInstance | null;
  readonly corpse: CorpseHit;
  /** The enemy it was, so it does not knock itself down. */
  self: EnemyInstance | null;
  left: number;
  age: number;
  hasPrev: boolean;
  readonly prev: THREE.Vector3;
  readonly struck: Int32Array;
  count: number;
}

const blankHit = (): CorpseHit => ({ distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), handle: null, bone: -1, region: 'chest' });
const copyHit = (out: CorpseHit, hit: CorpseHit): CorpseHit => {
  out.distance = hit.distance;
  out.point.copy(hit.point);
  out.normal.copy(hit.normal);
  out.handle = hit.handle;
  out.bone = hit.bone;
  out.region = hit.region;
  return out;
};

export class Bellows {
  /** What happened on the last `update`, for whoever fires it (Weapons): each true for that one frame. */
  readonly did = { punt: false, launch: false, grabbed: false, dropped: false };
  /** Counted since the last reset: for tests and the browser proofs. */
  readonly stats = { punts: 0, launches: 0, grabs: 0, drops: 0, hits: 0, kills: 0, thrown: 0, loose: 0, bowled: 0, denied: 0, pulses: 0 };
  /** Metres from the eye the carried body is held at. The wheel moves it. */
  dist: number = BELLOWS.holdDist;

  /** The carried body: a living enemy (down, in gore's care), or a dead one by its character or by a corpse hit. */
  private enemy: EnemyInstance | null = null;
  private char: CharacterInstance | null = null;
  private readonly corpse = blankHit();
  private hasCorpse = false;
  /** Where the carried bone is, and where it is wanted. */
  private readonly at = new THREE.Vector3();
  private readonly want = new THREE.Vector3();
  /** The carry's integral term: m/s² of lift that has built up against the weight hanging off the held bone. */
  private lift = 0;
  private strain = 0;
  /** Still bringing a freshly taken body to the carrying distance. The wheel ends it. */
  private reeling = false;
  private stepDt = 1 / 60;
  /** Seconds until the next shockwave, and until the draw takes hold again. */
  private cool = 0;
  private regrab = 0;
  /** The right button has to come up before the draw tries again (after a throw, or a body it could not lift). */
  private latch = false;
  private denied = 0;
  private denyWhy: 'heavy' | 'grip' = 'heavy';
  private clock = 0;

  private readonly pulses: Pulse[] = [];
  private readonly rings: Ring[] = [];
  private ringGeo: THREE.BufferGeometry | null = null;
  private readonly flying: Flying[] = [];
  private readonly list: EnemyInstance[] = [];
  private hum: LoopHandle | null = null;
  private glowIn = 0;

  /** A friend's (cosmetic): seconds their carry still has, the enemy they named, and how far out they hold it. */
  private watchLeft = 0;
  private watchUid = 0;

  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly p0 = new THREE.Vector3();
  private readonly p1 = new THREE.Vector3();
  private readonly rayHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
  private readonly info: DamageInfo = {
    amount: 0, type: BELLOWS.puntType, point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 0, source: BELLOWS.source,
    region: 'chest', bone: CHEST, severMult: 0,
  };
  private readonly pull = (position: THREE.Vector3, velocity: THREE.Vector3): void => this.spring(position, velocity);
  private readonly heard: PlayOptions = { pitchJitter: 0.04 };
  /** The colliders one shockwave has knocked, so a thing two lines meet is knocked once. */
  private readonly knocked = new Float64Array(5);

  private beam: THREE.Mesh | null = null;
  private beamMat: THREE.ShaderMaterial | null = null;
  private glow: THREE.Mesh | null = null;
  private glowMat: THREE.ShaderMaterial | null = null;
  private beamPower = 0;

  constructor(private readonly ctx: Ctx, private readonly cosmetic = false) {
    for (let i = 0; i < MAX_PULSES; i++) {
      this.pulses.push({ active: false, origin: new THREE.Vector3(), dir: new THREE.Vector3(), age: 0, emitted: 0, scale: 1, reach: 0 });
    }
    for (let i = 0; i < MAX_PULSES * RINGS; i++) {
      this.rings.push({ active: false, age: 0, k: 0, scale: 1, reach: 0, origin: new THREE.Vector3(), dir: new THREE.Vector3(), mesh: null, mat: null });
    }
    for (let i = 0; i < MAX_FLYING; i++) {
      this.flying.push({
        active: false, char: null, corpse: blankHit(), self: null, left: 0, age: 0, hasPrev: false, prev: new THREE.Vector3(),
        struck: new Int32Array(MAX_STRUCK), count: 0,
      });
    }
  }

  // -------------------------------------------------------------------------------------------
  // What it is doing
  // -------------------------------------------------------------------------------------------

  /** True while it carries something. */
  get holding(): boolean {
    return this.enemy !== null || this.char !== null || this.hasCorpse;
  }

  /** The living enemy it carries, by its number, or 0: nothing, or something dead. */
  get heldUid(): number {
    return this.enemy?.uid ?? 0;
  }

  /** What it carries: 'enemy' alive, 'corpse' a dead body or a limb, or null. */
  get heldKind(): 'enemy' | 'corpse' | null {
    return this.enemy ? 'enemy' : this.char || this.hasCorpse ? 'corpse' : null;
  }

  /** Where the carried bone is now. Meaningful while `holding`. */
  get heldAt(): THREE.Vector3 {
    return this.at;
  }

  /** Seconds until it can throw or blast again. */
  get cooldown(): number {
    return this.cool;
  }

  /** The line the HUD wears on the gun's name. */
  get status(): string {
    if (this.denied > 0) return this.denyWhy === 'heavy' ? 'TOO HEAVY TO LIFT' : 'NO GRIP';
    if (this.holding) return `HOLDING ${this.dist.toFixed(1)}M · LMB THROW · WHEEL REACH`;
    return 'LMB BLAST · HOLD RMB LIFT';
  }

  // -------------------------------------------------------------------------------------------
  // The player's own
  // -------------------------------------------------------------------------------------------

  /**
   * One frame in the player's hands. `fire`: the trigger was pressed. `hold`: the right button is down. `wheel`: notches
   * since the last frame (down is nearer). `damage`: what perks multiply the gun's damage by.
   */
  update(dt: number, fire: boolean, hold: boolean, wheel: number, eye: THREE.Vector3, forward: THREE.Vector3, muzzle: THREE.Vector3, damage = 1): void {
    const did = this.did;
    did.punt = did.launch = did.grabbed = did.dropped = false;
    if (dt <= 0) return;
    this.tick(dt);
    if (!hold) this.latch = false;
    if (this.holding) {
      if (!hold) this.drop();
      else {
        if (wheel !== 0) {
          this.dist = clamp(this.dist - wheel * BELLOWS.holdStep, BELLOWS.holdMin, BELLOWS.holdMax);
          this.reeling = false;
        } else if (this.reeling) {
          // Freshly taken: brought in to the carrying distance, off the floor it lay on.
          const step = BELLOWS.reel * dt;
          const gap = BELLOWS.holdDist - this.dist;
          if (Math.abs(gap) <= step) {
            this.dist = BELLOWS.holdDist;
            this.reeling = false;
          } else this.dist += Math.sign(gap) * step;
        }
        this.carry(dt, eye, forward);
        if (this.holding && fire && this.cool <= 0) this.launch(forward, muzzle, damage);
      }
    } else if (fire && this.cool <= 0) {
      this.punt(eye, forward, muzzle, damage);
    } else if (hold && !this.latch && this.regrab <= 0) {
      this.acquire(eye, forward);
      if (this.holding) this.carry(dt, eye, forward);
    }
    this.show(dt, muzzle, forward);
  }

  /** A frame with the gun not in hand (holstered, switched away, dead): whatever it carried is let go, and what it drew fades. */
  idle(dt: number): void {
    const did = this.did;
    did.punt = did.launch = did.grabbed = did.dropped = false;
    if (this.holding) this.drop();
    if (dt <= 0) return;
    this.tick(dt);
    this.show(dt, null, null);
  }

  /** Lets go of what it carries, now. */
  release(): void {
    if (this.holding) this.drop();
  }

  private tick(dt: number): void {
    this.clock += dt;
    this.stepDt = Math.min(dt, 1 / 30);
    this.cool = Math.max(0, this.cool - dt);
    this.regrab = Math.max(0, this.regrab - dt);
    this.denied = Math.max(0, this.denied - dt);
    this.tickPulses(dt);
    this.tickFlying(dt);
  }

  // -------------------------------------------------------------------------------------------
  // The shockwave
  // -------------------------------------------------------------------------------------------

  private punt(eye: THREE.Vector3, forward: THREE.Vector3, muzzle: THREE.Vector3, damage: number): void {
    const { ctx } = this;
    const def = WEAPONS.autoclave;
    const aim = this.aim(forward);
    let hits = 0;
    let kills = 0;
    const n = ctx.enemies?.query(eye, BELLOWS.range + 1.5, this.list) ?? 0;
    for (let i = 0; i < n; i++) {
      const e = this.list[i]!;
      if (!e.alive) continue;
      const to = this.v.subVectors(e.center, eye);
      const d = to.length();
      if (d > BELLOWS.range) continue;
      if (d > 1e-4) to.divideScalar(d);
      else to.copy(aim);
      if (d > BELLOWS.near && to.dot(aim) < BELLOWS.coneCos) continue;
      if (this.walled(eye, to, d)) continue;
      const t = clamp(d / BELLOWS.range);
      const info = this.info;
      info.type = BELLOWS.puntType;
      info.trick = undefined;
      info.amount = def.damage * lerp(1, BELLOWS.edgeDamage, t) * damage;
      info.force = def.force * lerp(1, BELLOWS.edgeForce, t);
      info.point.copy(e.center);
      this.throwDir(to, aim, info.dir);
      const result = ctx.enemies.applyDamage(e, info);
      hits++;
      if (result && toldKill(result)) kills++;
    }
    this.blastLoose(eye, aim);
    if (hits > 0) ctx.hud?.hitMarker?.(kills > 0 ? 'kill' : 'body');
    this.stats.punts++;
    this.stats.hits += hits;
    this.stats.kills += kills;
    this.cool = def.interval;
    this.regrab = BELLOWS.regrab;
    this.did.punt = true;
    this.pulse(muzzle, aim, false);
  }

  /** The dead, the loose and the breakable in the cone: thrown on this screen, whoever fired. */
  private blastLoose(eye: THREE.Vector3, aim: THREE.Vector3): void {
    const { ctx } = this;
    const def = WEAPONS.autoclave;
    this.stats.loose += ctx.physics?.coneImpulse?.(eye, aim, BELLOWS.range, BELLOWS.coneCos, BELLOWS.debrisSpeed) ?? 0;
    this.stats.thrown += ctx.gore?.punt?.(eye, aim, BELLOWS.range, BELLOWS.coneCos, def.force, BELLOWS.near, BELLOWS.edgeForce, BELLOWS.lift) ?? 0;
    // Furniture, glass and barrels in front of the muzzle. A friend's shockwave breaks them on its own screen, and the host's counts.
    if (!this.cosmetic) this.knock(eye, aim);
  }

  /** What the shockwave's lines meet in the world takes a knock, each thing once: `BELLOWS.breakDamage`, as a round's hit. */
  private knock(eye: THREE.Vector3, aim: THREE.Vector3): void {
    const objects = this.ctx.world?.objects;
    const physics = this.ctx.physics;
    if (!objects?.damageExplosive || !physics?.raycastInto) return;
    const right = this.side.crossVectors(aim, Math.abs(aim.y) > 0.92 ? RIGHT : UP).normalize();
    const above = this.p1.crossVectors(right, aim);
    const off = Math.tan((BELLOWS.coneDeg * 0.6 * Math.PI) / 180);
    const hit = this.rayHit;
    let met = 0;
    for (let i = 0; i < 5; i++) {
      const line = this.w.copy(aim);
      if (i > 0) {
        const turn = (i - 1) * (Math.PI / 2) + Math.PI / 4;
        line.addScaledVector(right, Math.cos(turn) * off).addScaledVector(above, Math.sin(turn) * off).normalize();
      }
      if (!physics.raycastInto(eye, line, BELLOWS.breakReach, CG.World, hit) || !hit.collider) continue;
      const handle = hit.collider.handle;
      let seen = false;
      for (let k = 0; k < met; k++) if (this.knocked[k] === handle) seen = true;
      if (seen) continue;
      this.knocked[met++] = handle;
      objects.damageExplosive(hit.collider, BELLOWS.breakDamage, BELLOWS.source, hit.point);
    }
  }

  /** A body's way out of the cone: away from the eye, leaning to the aim, and up enough to leave the floor. */
  private throwDir(away: THREE.Vector3, aim: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    out.copy(away).lerp(aim, 0.5);
    out.y = Math.max(out.y, 0) + BELLOWS.lift;
    return out.normalize();
  }

  private aim(forward: THREE.Vector3): THREE.Vector3 {
    const aim = this.dir.copy(forward);
    const len = aim.length();
    return len > 1e-6 ? aim.multiplyScalar(1 / len) : aim.set(0, 0, -1);
  }

  /** True when a wall stands between `origin` and a point `dist` along `dir`. */
  private walled(origin: THREE.Vector3, dir: THREE.Vector3, dist: number): boolean {
    const reach = this.wall(origin, dir, dist);
    return reach < dist - 0.4;
  }

  /** Metres to the first wall along `dir`, or `max`. */
  private wall(origin: THREE.Vector3, dir: THREE.Vector3, max: number): number {
    const physics = this.ctx.physics;
    if (!physics?.raycastInto) return max;
    return physics.raycastInto(origin, dir, max, CG.World, this.rayHit) ? this.rayHit.distance : max;
  }

  // -------------------------------------------------------------------------------------------
  // The draw
  // -------------------------------------------------------------------------------------------

  /** Takes what is under the crosshair, if anything is and it can be lifted. */
  private acquire(eye: THREE.Vector3, forward: THREE.Vector3): void {
    const { ctx } = this;
    const aim = this.aim(forward);
    const reach = this.wall(eye, aim, BELLOWS.grabRange);
    const body = ctx.enemies?.raycast(eye, aim, reach) ?? null;
    const dead = ctx.gore?.raycastCorpses(eye, aim, reach) ?? null;
    if (dead && (!body || dead.distance < body.distance)) {
      if (this.takeCorpse(dead)) return;
    }
    let enemy = body?.enemy ?? null;
    let at = body?.distance ?? 0;
    // Nothing on the line itself: a corpse or a limb just off it (a hand's width of floor is easy to miss), tried on two
    // rings of four lines round the aim.
    if (!enemy && ctx.gore?.raycastCorpses) {
      const up = Math.abs(aim.y) > 0.92 ? RIGHT : UP;
      const right = this.side.crossVectors(aim, up).normalize();
      const above = this.p1.crossVectors(right, aim);
      for (let i = 0; i < 8; i++) {
        const turn = (i % 4) * (Math.PI / 2) + (i < 4 ? 0 : Math.PI / 4);
        const off = Math.tan(((i < 4 ? 0.42 : 0.9) * BELLOWS.grabConeDeg * Math.PI) / 180);
        const line = this.w.copy(aim).addScaledVector(right, Math.cos(turn) * off).addScaledVector(above, Math.sin(turn) * off).normalize();
        const near = ctx.gore.raycastCorpses(eye, line, this.wall(eye, line, BELLOWS.grabRange));
        if (near && this.takeCorpse(near)) return;
      }
    }
    // Nothing dead near the line, nothing alive on it: the nearest living body just off it.
    if (!enemy) {
      const cos = Math.cos((BELLOWS.grabConeDeg * Math.PI) / 180);
      let best = Infinity;
      const n = ctx.enemies?.query(eye, BELLOWS.grabRange, this.list) ?? 0;
      for (let i = 0; i < n; i++) {
        const e = this.list[i]!;
        if (!e.alive) continue;
        const to = this.v.subVectors(e.center, eye);
        const d = to.length();
        if (d < 0.5 || d > reach + 0.5 || d >= best || to.dot(aim) / d < cos) continue;
        best = d;
        enemy = e;
        at = d;
      }
    }
    if (!enemy) return;
    if (!bellowsLifts(enemy)) {
      this.deny('heavy');
      return;
    }
    this.seize(enemy, eye, at);
  }

  private takeCorpse(hit: CorpseHit): boolean {
    const gore = this.ctx.gore;
    // An organ or a sliced half: nothing to hold it by.
    if (hit.bone < 0 || !gore.carry) return false;
    copyHit(this.corpse, hit);
    this.want.copy(hit.point);
    this.lift = 0;
    if (!gore.carry(this.corpse, this.pull)) return false;
    this.hasCorpse = true;
    this.dist = clamp(hit.distance, BELLOWS.holdMin, BELLOWS.holdMax);
    this.took();
    return true;
  }

  /** A living body: the draw's hit takes it off its feet (the damage model does, and in co-op the host checks it), then it is carried. */
  private seize(enemy: EnemyInstance, eye: THREE.Vector3, distance: number): void {
    const { ctx } = this;
    if (!ctx.gore.downed?.(enemy.char)) {
      const info = this.info;
      info.type = BELLOWS.seizeType;
      info.trick = undefined;
      info.amount = BELLOWS.seizeDamage;
      info.force = 0;
      info.point.copy(enemy.center);
      // The way the draw pulls: back toward whoever draws it.
      info.dir.subVectors(eye, enemy.center);
      if (info.dir.lengthSq() > 1e-6) info.dir.normalize();
      else info.dir.set(0, 1, 0);
      ctx.enemies.applyDamage(enemy, info);
    }
    if (!enemy.alive) return;
    if (!ctx.gore.downed?.(enemy.char)) {
      this.deny('grip');
      return;
    }
    this.enemy = enemy;
    this.at.copy(enemy.center);
    this.dist = clamp(distance, BELLOWS.holdMin, BELLOWS.holdMax);
    this.took();
  }

  private took(): void {
    this.lift = 0;
    this.strain = 0;
    this.reeling = true;
    this.stats.grabs++;
    this.did.grabbed = true;
    this.say(BELLOWS_SOUNDS.grab, 0.8, 1.15);
  }

  private deny(why: 'heavy' | 'grip'): void {
    this.latch = true;
    this.denyWhy = why;
    this.denied = 1.4;
    this.stats.denied++;
    this.say(BELLOWS_SOUNDS.deny, 0.7, 0.8);
  }

  /** One frame of the carry. Lets go if the body is gone, or caught too long behind something. */
  private carry(dt: number, eye: THREE.Vector3, forward: THREE.Vector3): void {
    const gore = this.ctx.gore;
    const aim = this.aim(forward);
    // Never through a wall: the hold point stops short of one.
    const reach = Math.max(1, this.wall(eye, aim, this.dist + 0.6) - 0.6);
    this.want.copy(eye).addScaledVector(aim, Math.min(this.dist, reach));
    let at: THREE.Vector3 | null = null;
    if (this.enemy) {
      const e = this.enemy;
      if (e.alive && gore.downed?.(e.char)) {
        gore.aloft?.(e.char, BELLOWS.heldLie);
        at = gore.carry?.(e.char, this.pull, BELLOWS.carryShare, BELLOWS.carryFloat) ?? null;
      } else if (!e.alive) {
        // It died in the hand: the same body, carried on as a corpse.
        this.char = e.char;
        this.enemy = null;
      }
    }
    if (!this.enemy && this.char) at = gore.carry?.(this.char, this.pull, BELLOWS.carryShare, BELLOWS.carryFloat) ?? null;
    else if (!this.enemy && this.hasCorpse) at = gore.carry?.(this.corpse, this.pull, BELLOWS.carryShare, BELLOWS.carryFloat) ?? null;
    if (!at) {
      this.lose();
      return;
    }
    this.at.copy(at);
    this.strain = at.distanceToSquared(this.want) > BELLOWS.strain * BELLOWS.strain ? this.strain + dt : 0;
    if (this.strain > BELLOWS.strainSeconds) {
      // Let go for good: the button has to come up before it is taken again, or it would be taken and lost in turn.
      this.drop();
      this.latch = true;
    }
  }

  /** The spring on the carried bone: toward the hold point, damped, with a lift that builds against the weight hanging off it. */
  private spring(position: THREE.Vector3, velocity: THREE.Vector3): void {
    const dt = this.stepDt;
    const want = this.want;
    const k = BELLOWS.spring;
    const c = BELLOWS.damping;
    const dx = want.x - position.x;
    const dy = want.y - position.y;
    const dz = want.z - position.z;
    this.lift = clamp(this.lift + dy * 70 * dt, -12, 40);
    velocity.x += (dx * k - velocity.x * c) * dt;
    velocity.y += (dy * k - velocity.y * c + this.lift) * dt;
    velocity.z += (dz * k - velocity.z * c) * dt;
    const speed = velocity.length();
    if (speed > BELLOWS.holdSpeed) velocity.multiplyScalar(BELLOWS.holdSpeed / speed);
  }

  /** Lets go: it falls where it is, and a living body lies a moment before it starts up. */
  private drop(): void {
    const e = this.enemy;
    if (e?.alive) this.ctx.gore.aloft?.(e.char, BELLOWS.dropLie);
    this.clear();
    this.stats.drops++;
    this.did.dropped = true;
    this.say(BELLOWS_SOUNDS.drop, 0.45, 1.3);
  }

  /** The body went from under it (sunk, burnt, got up): nothing to drop. */
  private lose(): void {
    this.clear();
    this.did.dropped = true;
  }

  private clear(): void {
    this.enemy = null;
    this.char = null;
    this.hasCorpse = false;
    this.corpse.handle = null;
    this.strain = 0;
    this.lift = 0;
  }

  // -------------------------------------------------------------------------------------------
  // The throw
  // -------------------------------------------------------------------------------------------

  private launch(forward: THREE.Vector3, muzzle: THREE.Vector3, damage: number): void {
    const { ctx } = this;
    const gore = ctx.gore;
    const aim = this.aim(forward);
    const way = this.v.copy(aim);
    way.y += 0.07;
    way.normalize();
    const e = this.enemy;
    if (e) {
      // A living body takes the throw as a blow: the damage model throws it (or kills it and throws the corpse), and in
      // co-op the host does the same with its own.
      const info = this.info;
      info.type = BELLOWS.puntType;
      info.trick = 'bellowsLaunch';
      info.amount = BELLOWS.launchDamage * damage;
      info.force = BELLOWS.launchForce;
      info.point.copy(e.center);
      info.dir.copy(way);
      if (!this.cosmetic) {
        const result = ctx.enemies.applyDamage(e, info);
        if (result && toldKill(result)) {
          this.stats.kills++;
          ctx.hud?.hitMarker?.('kill');
        } else ctx.hud?.hitMarker?.('body');
      } else gore.fling?.(e.char, this.w.copy(way).multiplyScalar(BELLOWS.launchForce), 0.1);
      if (e.alive) gore.aloft?.(e.char, BELLOWS.dropLie * 2);
      this.watchFlight(e.char, null, e);
    } else if (this.char) {
      gore.fling?.(this.char, this.w.copy(way).multiplyScalar(BELLOWS.launchForce), 0.05);
      this.watchFlight(this.char, null, null);
    } else if (this.hasCorpse) {
      gore.fling?.(this.corpse, this.w.copy(way).multiplyScalar(BELLOWS.launchForce), 0.05);
      this.watchFlight(null, this.corpse, null);
    }
    this.clear();
    this.latch = true;
    this.cool = WEAPONS.autoclave.interval;
    this.regrab = BELLOWS.regrab;
    this.stats.launches++;
    this.did.launch = true;
    this.pulse(muzzle, aim, true);
  }

  private watchFlight(char: CharacterInstance | null, corpse: CorpseHit | null, self: EnemyInstance | null): void {
    if (this.cosmetic) return;
    let slot = this.flying[0]!;
    for (const f of this.flying) {
      if (!f.active) {
        slot = f;
        break;
      }
      if (f.left < slot.left) slot = f;
    }
    slot.active = true;
    slot.char = char;
    if (corpse) copyHit(slot.corpse, corpse);
    else slot.corpse.handle = null;
    slot.self = self;
    slot.left = BELLOWS.bowlSeconds;
    slot.age = 0;
    slot.hasPrev = false;
    slot.count = 0;
  }

  /** A thrown body in flight knocks down the living it reaches, once each. */
  private tickFlying(dt: number): void {
    const { ctx } = this;
    const c = this.p0;
    for (const f of this.flying) {
      if (!f.active) continue;
      f.left -= dt;
      f.age += dt;
      const here = f.char ? ctx.gore.centerOf?.(f.char, c) : f.corpse.handle ? ctx.gore.centerOf?.(f.corpse, c) : false;
      if (!here || f.left <= 0) {
        f.active = false;
        continue;
      }
      if (!f.hasPrev) {
        f.prev.copy(c);
        f.hasPrev = true;
        continue;
      }
      const way = this.p1.subVectors(c, f.prev);
      const speed = way.length() / dt;
      f.prev.copy(c);
      if (speed < BELLOWS.bowlSpeed) {
        if (f.age > 0.2) f.active = false;
        continue;
      }
      way.normalize();
      const n = ctx.enemies?.query(c, BELLOWS.bowlRadius + 1, this.list) ?? 0;
      for (let i = 0; i < n; i++) {
        const e = this.list[i]!;
        if (!e.alive || e === f.self || f.count >= MAX_STRUCK) continue;
        const reach = BELLOWS.bowlRadius;
        const dx = e.center.x - c.x;
        const dz = e.center.z - c.z;
        if (dx * dx + dz * dz > reach * reach || Math.abs(e.center.y - c.y) > 1.3) continue;
        let seen = false;
        for (let k = 0; k < f.count; k++) if (f.struck[k] === e.uid) seen = true;
        if (seen) continue;
        f.struck[f.count++] = e.uid;
        const info = this.info;
        info.type = BELLOWS.puntType;
        info.trick = f.self ? 'bellowsBowl' : 'corpseBowl';
        info.amount = BELLOWS.bowlDamage;
        info.force = BELLOWS.bowlForce;
        info.point.copy(e.center);
        info.dir.copy(way);
        info.dir.y = Math.max(info.dir.y, 0) + 0.25;
        info.dir.normalize();
        const result = ctx.enemies.applyDamage(e, info);
        this.stats.bowled++;
        ctx.hud?.hitMarker?.(result && toldKill(result) ? 'kill' : 'body');
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // A friend's, on this screen
  // -------------------------------------------------------------------------------------------

  /**
   * A friend's shockwave (`thrown` false) or throw (`thrown` true), from their muzzle down their aim: its pulse and sound
   * here, this screen's own dead and loose pieces thrown by it, and what this screen carries for them thrown with theirs.
   */
  shown(eye: THREE.Vector3, forward: THREE.Vector3, muzzle: THREE.Vector3, thrown: boolean): void {
    const aim = this.aim(forward);
    if (thrown) {
      if (this.holding) this.launch(aim, muzzle, 1);
      else this.pulse(muzzle, aim, true);
      this.watchLeft = 0;
      return;
    }
    this.blastLoose(eye, aim);
    this.pulse(muzzle, aim, false);
  }

  /** A friend says they carry something: the living enemy `uid` (0: something dead, on their aim), `dist` metres out. */
  watch(uid: number, dist: number): void {
    this.watchLeft = WATCH_HOLD;
    this.watchUid = uid;
    this.dist = clamp(dist, BELLOWS.holdMin, BELLOWS.holdMax);
  }

  /** A friend let go. */
  unwatch(): void {
    this.watchLeft = 0;
    if (this.holding) this.drop();
  }

  /** True while a friend's carry is being shown. */
  get watching(): boolean {
    return this.watchLeft > 0;
  }

  /** One frame of a friend's Bellows: their pulse fades, and while they carry, this screen carries with them and draws their beam. */
  follow(dt: number, eye: THREE.Vector3, forward: THREE.Vector3, muzzle: THREE.Vector3): void {
    if (dt <= 0) return;
    this.tick(dt);
    if (this.watchLeft > 0) {
      this.watchLeft -= dt;
      if (this.watchLeft <= 0) {
        if (this.holding) this.drop();
      } else {
        if (!this.holding || (this.enemy?.uid ?? 0) !== this.watchUid) this.adopt(eye, forward);
        if (this.holding) this.carry(dt, eye, forward);
        else this.want.copy(eye).addScaledVector(this.aim(forward), this.dist);
      }
    }
    this.show(dt, muzzle, forward);
  }

  /** Finds on this screen what a friend carries: the enemy they named, once it is down and in reach, or the corpse on their aim. */
  private adopt(eye: THREE.Vector3, forward: THREE.Vector3): void {
    const { ctx } = this;
    if (this.watchUid > 0) {
      if (this.holding) this.clear();
      const alive = ctx.enemies?.alive;
      if (!alive) return;
      for (let i = 0; i < alive.length; i++) {
        const e = alive[i]!;
        if (e.uid !== this.watchUid) continue;
        if (e.alive && bellowsLifts(e) && ctx.gore.downed?.(e.char) && e.center.distanceTo(eye) < BELLOWS.grabRange + WATCH_SLACK) {
          this.enemy = e;
          this.at.copy(e.center);
          this.lift = 0;
        }
        return;
      }
      return;
    }
    if (this.enemy) this.clear();
    if (this.holding) return;
    const aim = this.aim(forward);
    const dead = ctx.gore?.raycastCorpses(eye, aim, this.wall(eye, aim, BELLOWS.grabRange));
    if (!dead || dead.bone < 0 || !ctx.gore.carry) return;
    copyHit(this.corpse, dead);
    this.want.copy(dead.point);
    this.lift = 0;
    this.hasCorpse = ctx.gore.carry(this.corpse, this.pull) !== null;
  }

  // -------------------------------------------------------------------------------------------
  // What is seen and heard
  // -------------------------------------------------------------------------------------------

  /** A pulse leaves `muzzle` down `aim`: the report, a flash of light, and rings that run out along the cone. */
  private pulse(muzzle: THREE.Vector3, aim: THREE.Vector3, thrown: boolean): void {
    const { ctx } = this;
    this.stats.pulses++;
    let slot = this.pulses[0]!;
    for (const p of this.pulses) {
      if (!p.active) {
        slot = p;
        break;
      }
      if (p.age > slot.age) slot = p;
    }
    slot.active = true;
    slot.origin.copy(muzzle);
    slot.dir.copy(aim);
    slot.age = 0;
    slot.emitted = 0;
    slot.scale = thrown ? 0.8 : 1;
    slot.reach = this.wall(muzzle, aim, BELLOWS.range);
    const layers = thrown ? BELLOWS_SOUNDS.launch : BELLOWS_SOUNDS.punt;
    const audio = ctx.audio;
    const heard = this.heard;
    if (!this.cosmetic && audio?.layer) {
      heard.position = undefined;
      heard.volume = 1;
      heard.pitch = 1;
      audio.layer(layers, heard);
    } else {
      // A friend's is heard from their gun, each layer a sound in the world, at a friend's share of the report.
      heard.position = this.cosmetic ? muzzle : undefined;
      for (const l of layers) {
        heard.volume = (l.volume ?? 1) * (this.cosmetic ? 0.65 : 1);
        heard.pitch = l.pitch ?? 1;
        audio?.play?.(l.id, heard);
      }
    }
    ctx.render?.lights?.flash?.(muzzle, 0xffb060, thrown ? 5 : 4, 7, 0.14);
    if (!this.cosmetic) {
      ctx.render?.post?.radialBlur?.(thrown ? 0.12 : 0.1, 0.16);
      ctx.render?.post?.chromatic?.(0.12, 0.12);
    }
  }

  private tickPulses(dt: number): void {
    const fx = this.ctx.fx;
    for (const p of this.pulses) {
      if (!p.active) continue;
      p.age += dt;
      while (p.emitted < RINGS && p.age >= p.emitted * RING_GAP) {
        const k = p.emitted++;
        this.ring(p, k);
        // The air bends where the wave is, and the floor under it gives up its dust.
        const d = Math.min(p.reach, 1.2 + k * 2.4 * p.scale);
        const at = this.w.copy(p.origin).addScaledVector(p.dir, d);
        fx?.heatShimmer?.(at, 0.7 + 0.5 * k, 0.3);
        if (this.ctx.physics?.raycastInto?.(at, DOWN, 2.2, CG.World, this.rayHit)) fx?.dust?.(this.rayHit.point, UP, 0.7 + 0.25 * k);
      }
      if (p.emitted >= RINGS) p.active = false;
    }
    for (const r of this.rings) {
      if (!r.active) continue;
      r.age += dt;
      const t = r.age / RING_LIFE;
      if (t >= 1 || !r.mesh || !r.mat) {
        r.active = false;
        if (r.mesh) r.mesh.visible = false;
        continue;
      }
      // Out fast and slowing, as far as its place in the pulse takes it and no further than the wall.
      const ease = 1 - (1 - t) * (1 - t);
      const far = Math.min(r.reach, (2.2 + r.k * 2.6) * r.scale);
      const d = 0.35 + (far - 0.35) * ease;
      r.mesh.position.copy(r.origin).addScaledVector(r.dir, d);
      r.mesh.scale.setScalar((0.16 + (0.55 + 0.5 * r.k) * ease) * r.scale);
      r.mat.uniforms.uAge!.value = t;
    }
  }

  /** Starts ring `k` of pulse `p`. */
  private ring(p: Pulse, k: number): void {
    if (!this.ensureRings()) return;
    let slot = this.rings[0]!;
    for (const r of this.rings) {
      if (!r.active) {
        slot = r;
        break;
      }
      if (r.age > slot.age) slot = r;
    }
    slot.active = true;
    slot.age = 0;
    slot.k = k;
    slot.scale = p.scale;
    slot.reach = p.reach;
    slot.origin.copy(p.origin);
    slot.dir.copy(p.dir);
    const mesh = slot.mesh!;
    mesh.quaternion.setFromUnitVectors(FACING, p.dir);
    mesh.position.copy(p.origin);
    mesh.scale.setScalar(0.16);
    mesh.visible = true;
    slot.mat!.uniforms.uAge!.value = 0;
    slot.mat!.uniforms.uPower!.value = k === 0 ? 1.25 : 1 - k * 0.14;
  }

  private ensureRings(): boolean {
    if (this.ringGeo) return true;
    const scene = this.ctx.render?.scene as THREE.Scene | undefined;
    if (!scene || typeof scene.add !== 'function') return false;
    this.ringGeo = new THREE.RingGeometry(0.72, 1, 56, 1);
    for (const r of this.rings) {
      r.mat = new THREE.ShaderMaterial({
        vertexShader: RING_VERT, fragmentShader: RING_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide, toneMapped: false, fog: false,
        uniforms: {
          uCore: { value: new THREE.Color('#fff0d6').multiplyScalar(3.2) }, uRim: { value: new THREE.Color('#ff9a3c').multiplyScalar(1.5) },
          uPower: { value: 0 }, uAge: { value: 0 },
        },
      });
      r.mesh = new THREE.Mesh(this.ringGeo, r.mat);
      r.mesh.frustumCulled = false;
      r.mesh.visible = false;
      scene.add(r.mesh);
    }
    return true;
  }

  /** The beam from the muzzle to what is carried, the glow where it has hold, and the hum. `muzzle` null: nothing is drawn. */
  private show(dt: number, muzzle: THREE.Vector3 | null, forward: THREE.Vector3 | null): void {
    const { ctx } = this;
    const on = muzzle !== null && forward !== null && (this.holding || (this.cosmetic && this.watchLeft > 0));
    this.beamPower = clamp(this.beamPower + (on ? dt * 9 : -dt * 7));
    if (on) {
      const to = this.holding ? this.at : this.want;
      if (!this.hum?.alive) {
        this.hum = ctx.audio?.startLoop?.(BELLOWS_SOUNDS.loop, this.cosmetic
          ? { position: muzzle!, volume: 0.22, pitch: 0.62, fadeIn: 0.08 }
          : { volume: 0.3, pitch: 0.62, fadeIn: 0.08 }) ?? null;
      }
      if (this.cosmetic) this.hum?.setPosition(muzzle!);
      // The hum rises as the body is pulled about.
      this.hum?.setPitch(0.62 + clamp(to.distanceTo(this.want) / 3) * 0.3, 0.1);
      this.glowIn -= dt;
      if (this.glowIn <= 0) {
        this.glowIn = 0.09;
        ctx.fx?.inhale?.(to, 0.9, 2, 0xffb060);
        ctx.render?.lights?.flash?.(to, 0xffa850, 1.6, 3.2, 0.16);
      }
      this.drawBeam(muzzle!, forward!, to);
    } else if (this.hum) {
      this.hum.stop(0.12);
      this.hum = null;
    }
    if (this.beam) {
      const visible = this.beamPower > 0.01;
      this.beam.visible = visible && on;
      if (this.glow) this.glow.visible = visible && on;
      if (this.beamMat) {
        this.beamMat.uniforms.uPower!.value = this.beamPower;
        this.beamMat.uniforms.uTime!.value = this.clock;
      }
      if (this.glowMat) {
        this.glowMat.uniforms.uPower!.value = this.beamPower;
        this.glowMat.uniforms.uTime!.value = this.clock;
      }
    }
  }

  /** Built the first time something is carried: a ribbon that faces the camera along a curve, and a glow at its far end. */
  private ensureLook(): boolean {
    if (this.beam) return true;
    const scene = this.ctx.render?.scene as THREE.Scene | undefined;
    if (!scene || typeof scene.add !== 'function') return false;
    const count = (BEAM_SEGMENTS + 1) * 2;
    const geo = new THREE.BufferGeometry();
    const uv = new Float32Array(count * 2);
    const index: number[] = [];
    for (let i = 0; i <= BEAM_SEGMENTS; i++) {
      uv[i * 4] = uv[i * 4 + 2] = i / BEAM_SEGMENTS;
      uv[i * 4 + 1] = 0;
      uv[i * 4 + 3] = 1;
      if (i < BEAM_SEGMENTS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(index);
    const uniforms = () => ({
      // Warm: what the player does is the warm thing in a cold world.
      uCore: { value: new THREE.Color('#fff2d8').multiplyScalar(5) }, uRim: { value: new THREE.Color('#ff9a3c').multiplyScalar(2.6) },
      uTime: { value: 0 }, uPower: { value: 0 }, uLen: { value: 1 },
    });
    this.beamMat = new THREE.ShaderMaterial({
      vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, toneMapped: false, fog: false, uniforms: uniforms(),
    });
    this.beam = new THREE.Mesh(geo, this.beamMat);
    this.beam.frustumCulled = false;
    this.beam.visible = false;
    this.glowMat = new THREE.ShaderMaterial({
      vertexShader: BEAM_VERT, fragmentShader: GLOW_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, toneMapped: false, fog: false, uniforms: uniforms(),
    });
    this.glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.glowMat);
    this.glow.frustumCulled = false;
    this.glow.visible = false;
    scene.add(this.beam, this.glow);
    return true;
  }

  private drawBeam(muzzle: THREE.Vector3, forward: THREE.Vector3, to: THREE.Vector3): void {
    if (!this.ensureLook()) return;
    const camera = this.ctx.render.camera;
    const geo = this.beam!.geometry;
    const attr = geo.getAttribute('position') as THREE.BufferAttribute;
    const positions = attr.array as Float32Array;
    const span = muzzle.distanceTo(to);
    // It leaves the gun along the bore and bends to where the body really is, so a body that lags pulls the beam into a curve.
    const a = muzzle;
    const b = this.p0.copy(muzzle).addScaledVector(forward, span * 0.55);
    const c = to;
    const eye = camera.position;
    let j = 0;
    for (let i = 0; i <= BEAM_SEGMENTS; i++) {
      const t = i / BEAM_SEGMENTS;
      const u = 1 - t;
      const x = u * u * a.x + 2 * u * t * b.x + t * t * c.x;
      const y = u * u * a.y + 2 * u * t * b.y + t * t * c.y;
      const z = u * u * a.z + 2 * u * t * b.z + t * t * c.z;
      // The curve's tangent, and across it as the camera sees it.
      const tx = 2 * u * (b.x - a.x) + 2 * t * (c.x - b.x);
      const ty = 2 * u * (b.y - a.y) + 2 * t * (c.y - b.y);
      const tz = 2 * u * (b.z - a.z) + 2 * t * (c.z - b.z);
      const side = this.side.set(tx, ty, tz).cross(this.p1.set(x - eye.x, y - eye.y, z - eye.z));
      const len = side.length();
      if (len > 1e-6) side.multiplyScalar(1 / len);
      else side.set(0, 1, 0);
      // Thin at the gun (it is drawn in the world, a hand's breadth from the eye), wider toward the body, with a slow ripple.
      const width = (0.012 + 0.06 * Math.min(1, t * 3)) * (1 + 0.18 * Math.sin(t * 19 - this.clock * 15));
      positions[j++] = x + side.x * width;
      positions[j++] = y + side.y * width;
      positions[j++] = z + side.z * width;
      positions[j++] = x - side.x * width;
      positions[j++] = y - side.y * width;
      positions[j++] = z - side.z * width;
    }
    attr.needsUpdate = true;
    this.beamMat!.uniforms.uLen!.value = span;
    const glow = this.glow!;
    glow.position.copy(to);
    glow.quaternion.copy(camera.quaternion);
    glow.scale.setScalar(0.85 + 0.1 * Math.sin(this.clock * 21));
  }

  private say(id: string, volume: number, pitch: number): void {
    const audio = this.ctx.audio;
    if (this.cosmetic) audio?.play?.(id, { position: this.at, volume: volume * 0.65, pitch });
    else audio?.play?.(id, { volume, pitch });
  }

  // -------------------------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------------------------

  /** A new run: nothing carried, nothing in flight, nothing drawn. */
  reset(): void {
    this.clear();
    this.cool = this.regrab = this.denied = 0;
    this.latch = false;
    this.dist = BELLOWS.holdDist;
    this.watchLeft = 0;
    this.watchUid = 0;
    this.beamPower = 0;
    for (const p of this.pulses) p.active = false;
    for (const r of this.rings) {
      r.active = false;
      if (r.mesh) r.mesh.visible = false;
    }
    for (const f of this.flying) f.active = false;
    this.hum?.stop(0.05);
    this.hum = null;
    if (this.beam) this.beam.visible = false;
    if (this.glow) this.glow.visible = false;
    const s = this.stats;
    s.punts = s.launches = s.grabs = s.drops = s.hits = s.kills = s.thrown = s.loose = s.bowled = s.denied = s.pulses = 0;
    const did = this.did;
    did.punt = did.launch = did.grabbed = did.dropped = false;
  }

  /** A friend's body is gone: what was drawn for them goes with it. */
  dispose(): void {
    if (this.holding) this.drop();
    this.reset();
    for (const mesh of [this.beam, this.glow]) {
      if (!mesh) continue;
      mesh.parent?.remove(mesh);
      mesh.geometry.dispose();
    }
    this.beamMat?.dispose();
    this.glowMat?.dispose();
    this.beam = this.glow = null;
    this.beamMat = this.glowMat = null;
    for (const r of this.rings) {
      r.mesh?.parent?.remove(r.mesh);
      r.mat?.dispose();
      r.mesh = null;
      r.mat = null;
    }
    this.ringGeo?.dispose();
    this.ringGeo = null;
  }
}
