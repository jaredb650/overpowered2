/**
 * The Lance. Hold R toggles its two modes (tap R reloads), and in each a press let go short of a full charge is a tap, a
 * full charge the big shot. Beam mode (the gun glows blue): a tap is the rail shot, through bodies and up to two walls, with
 * a plasma burst at every body it strikes; a full charge is two seconds of sustained beam down the aim that vaporizes what it
 * touches and sets fire to what lives. Ball mode (green): a tap is a plasma ball; a full charge is a giant slow ball that
 * ends in a plasma blast on whatever it meets, and vaporizes what that kills. Any Lance beam hitting a flying plasma ball
 * (yours or a teammate's) triggers a massive combo plasma detonation (host-authoritative in co-op).
 *
 * Four parts. The rules of the charge are plain functions. `PlasmaChain` is the pool the rail shot's bursts wait in.
 * `Lance` is the trigger and the shots, driven by `Weapons` through the few things it needs of it (`LanceHost`), so none of
 * this lives in Weapons.ts. `LANCE_LOOK` is what the gun in the hands and the HUD show of it. Every number is in data.ts.
 * `?lance=old` turns all of it off and `Weapons.updateCharge` fires the gun as it did.
 *
 * Nothing here is one frame's work however long the line. A rail shot is a sweep: it strikes a few bodies a frame and
 * carries on next frame from where it stopped, so twenty deaths are spread over the hit-stop its first one starts. Its
 * bursts are booked as it goes and set off a couple a frame. The beam strikes in ticks, and a crowd it vaporizes is capped
 * in gore (VaporTuning.max).
 *
 * In co-op a friend's Lance is this same class (`LanceHolder`, `replay`): their shots run here from their body, drawn and
 * heard in the world, and harm nothing.
 */
import * as THREE from 'three';
import { CG, type Ctx, type ExplosionKind, type LoopHandle, type LoopOptions, type PlayOptions } from '../core/contracts';
import { isGuest } from '../core/coop';
import type {
  AmmoState, EnemyInstance, ExplosionSpec, ProjectileSpec, ProjectileTrail, ShotSpec, StruckList, WeaponModifiers,
} from '../core/gameplay';
import { clamp, rand, randomUnit, TAU } from '../core/math';
import { severPower } from '../progression/implants';
import { orbitalMaterials } from '../progression/callins/orbital';
import type { Combat } from './Combat';
import { HIT_STOP, LANCE_OLD, TUNING, WEAPONS, type WeaponDef } from './data';
import { LANCE_MODS, type LanceComboVariant } from './lanceMods';
import { novaBurst, warmNova } from './lanceNova';

export const LANCE_ON = !LANCE_OLD;

const T = TUNING.lance;
const RAIL = T.rail;
const BEAM = T.beam;
const GIANT = T.giant;
const COMBO = T.combo;
const OC = LANCE_MODS.overcharge;
const PRISM = LANCE_MODS.prism;
const STORAGE = LANCE_MODS.storage;
const RAPID = LANCE_MODS.rapid;
const ST = LANCE_MODS.sticky;
const AR = LANCE_MODS.arc;
const IM = LANCE_MODS.implosion;
const CB = LANCE_MODS.combo;
const MAX_GIANTS = 6;
/** The shares of the charge it ticks at, full last. */
export const MARKS: readonly number[] = [...T.marks, 1];
const EPS = 1e-6;
/** Metres back up the beam the bolt to the first body starts from. */
const LEAD = 3;
/** The stretch of a rail shot its own bolt crackles along, in metres from the muzzle. Not from the muzzle itself: there it fills the view. */
const CRACKLE_FROM = 2.5;
const CRACKLE_TO = 11;

// ---------------------------------------------------------------------------------------------
// The charge
// ---------------------------------------------------------------------------------------------

export type LanceMode = 'beam' | 'ball';
export type LanceShot = 'rail' | 'ball' | 'beam' | 'giant' | 'overbeam' | 'overgiant';

/** The last mark a charge of `level` has reached, or -1 under the first. The last mark is full. */
export function markAt(level: number): number {
  let mark = -1;
  for (let i = 0; i < MARKS.length; i++) if (level >= MARKS[i]! - EPS) mark = i;
  return mark;
}

/** What a full charge in `mode` takes from the cell. */
export const fullCost = (mode: LanceMode): number => (mode === 'beam' ? BEAM.cost : GIANT.cost);

/** How far the charge can climb on what the cell holds: to full if it can pay for the big shot, else not at all. */
export function chargeCap(mag: number, mode: LanceMode, bottomless = false): number {
  return bottomless || mag >= fullCost(mode) ? 1 : 0;
}

/** The charge after the trigger has been down `held` seconds. Nothing for the length of a tap, then a line to `cap`. */
export function chargeAfter(held: number, cap = 1, chargeTime: number = T.chargeTime): number {
  return Math.min(cap, clamp((held - T.tapTime) / chargeTime));
}

/** Overcharge progress (0..1) after holding past full charge (`T.tapTime + chargeTime`) with `lanceOvercharge` fitted. */
export function overchargeAfter(held: number, chargeTime: number = T.chargeTime): number {
  return clamp((held - T.tapTime - chargeTime) / OC.chargeTime);
}

/**
 * What letting go fires: the big shot at a full charge, else the tap. A beam mode tap the cell cannot pay for is a ball,
 * as the old gun's last cell was.
 */
export function shotFor(mode: LanceMode, level: number, mag: number, bottomless = false): LanceShot {
  if (level >= 1 - EPS) return mode === 'beam' ? 'beam' : 'giant';
  return mode === 'beam' && (bottomless || mag >= RAIL.cost) ? 'rail' : 'ball';
}

/**
 * How thick the beam is drawn `t` seconds in, as a share of its widths: chunky as it leaves and nearly as chunky for most of
 * its duration, then running out of energy into a thin line over its last `BEAM_FADE`.
 */
export const beamGirth = (t: number, duration: number = BEAM.seconds): number => {
  const k = clamp(t / duration);
  const fade = clamp((k - (1 - BEAM_FADE)) / BEAM_FADE);
  return Math.max(BEAM.thin, BEAM.thick * (1 - 0.3 * k) * (1 - fade) + BEAM.thin * fade);
};
const BEAM_FADE = 0.15;

/**
 * Metres from the line a full beam hurts, the way it is drawn: half the white core's width (`BEAM.width` times the girth,
 * `widthScale` for Overcharge or a Prism beam), never under `floor` (the beam's own `radius`, which only matters in its last
 * fading tenth). A body counts when it stands this far plus its own 0.35 m from the line (`touches`). Was the fixed
 * `radius` alone until 2026-12-02 (0.45 m stock, 0.9 m Overcharge), when the core was drawn 1.27 m and 2.47 m half-wide:
 * troopers stood inside the drawn beam and lived.
 */
export const beamHurtRadius = (t: number, duration: number, widthScale: number, floor: number): number =>
  Math.max(floor, BEAM.width * 0.5 * beamGirth(t, duration) * widthScale);

/** Cells a beam `t` seconds old has paid: one at a time as it goes, the last at its end, so it is never empty mid-beam. */
export const beamPaid = (t: number, duration: number = BEAM.seconds, cost: number = BEAM.cost): number =>
  Math.min(cost, Math.floor((t / duration) * cost + EPS));

/**
 * What the gun in the hands and the HUD show that the charge alone does not: the mode, the world time it last changed,
 * 0..1 while a beam pours out of it, overcharge progress, stored charge fraction, and thermal vent lockout fraction.
 * One Lance is ever in the hands.
 */
export const LANCE_LOOK = { ball: false, toggled: -99, beam: 0, overcharge: 0, stored: 0, vent: 0 };

// ---------------------------------------------------------------------------------------------
// The chain of bursts
// ---------------------------------------------------------------------------------------------

export interface Link {
  live: boolean;
  /** World clock it goes off at. */
  at: number;
  readonly point: THREE.Vector3;
  /** The body before it on the beam, or a little way back up the beam for the first: where the bolt to it jumps from. */
  readonly from: THREE.Vector3;
  /** The line of the beam that left it, for the ring. */
  readonly dir: THREE.Vector3;
  radius: number;
  damage: number;
}

/**
 * Bursts waiting their turn. A fixed pool: a beam books one for each body it struck, `gap` apart, and `drain` hands over
 * the ones that have come due, the earliest first and only a few a frame. Nothing is allocated after the constructor.
 */
export class PlasmaChain {
  private readonly links: Link[] = [];
  private live = 0;

  constructor(size: number = T.chain.max) {
    for (let i = 0; i < size; i++) {
      this.links.push({
        live: false, at: 0, point: new THREE.Vector3(), from: new THREE.Vector3(), dir: new THREE.Vector3(), radius: 0, damage: 0,
      });
    }
  }

  get pending(): number {
    return this.live;
  }

  /**
   * Books a burst at each body in the list from index `from` on. The body at index `i` goes off at `now + first + i * gap`,
   * so a beam that fills its list over several frames still ripples at one pace. Returns how many the pool had room for.
   */
  load(
    struck: StruckList, dir: THREE.Vector3, now: number, radius: number, damage: number,
    first: number = T.chain.first, gap: number = T.chain.gap, from = 0,
  ): number {
    let booked = 0;
    for (let i = from; i < struck.count; i++) {
      const link = this.free();
      if (!link) break;
      link.live = true;
      link.at = now + first + i * gap;
      link.point.copy(struck.points[i]!);
      if (i > 0) link.from.copy(struck.points[i - 1]!);
      else link.from.copy(link.point).addScaledVector(dir, -LEAD);
      link.dir.copy(dir);
      link.radius = radius;
      link.damage = damage;
      this.live++;
      booked++;
    }
    return booked;
  }

  private free(): Link | null {
    for (let i = 0; i < this.links.length; i++) if (!this.links[i]!.live) return this.links[i]!;
    return null;
  }

  /** Sets off every burst due by `now`, earliest first, up to `perFrame`. The rest wait for the next frame. Returns how many went. */
  drain(now: number, fire: (link: Link) => void, perFrame: number = T.chain.perFrame): number {
    let fired = 0;
    while (fired < perFrame && this.live > 0) {
      let next: Link | null = null;
      for (let i = 0; i < this.links.length; i++) {
        const link = this.links[i]!;
        if (link.live && link.at <= now && (!next || link.at < next.at)) next = link;
      }
      if (!next) break;
      // Freed first: what it sets off may fire a gun, and that must find the pool as it will be.
      next.live = false;
      this.live--;
      fired++;
      fire(next);
    }
    return fired;
  }

  clear(): void {
    for (let i = 0; i < this.links.length; i++) this.links[i]!.live = false;
    this.live = 0;
  }
}


// ---------------------------------------------------------------------------------------------
// The trigger
// ---------------------------------------------------------------------------------------------

/** A weapon's slot, as `Weapons` keeps it. */
export interface LanceSlot {
  def: WeaponDef;
  cooldown: number;
  ammo: AmmoState;
}

/** What the Lance needs of the weapon system that holds it. `Weapons` hands these over as closures on its own methods. */
export interface LanceHost {
  readonly modifiers: WeaponModifiers;
  /** Where the last `feedback` put the muzzle, in world space. */
  readonly muzzleAt: THREE.Vector3;
  canShoot(s: LanceSlot): boolean;
  consume(s: LanceSlot, rounds: number): void;
  /** True, once, for a press that is still live: this frame's, or one buffered through a reload, a draw or the last shot's wait. */
  takePress(): boolean;
  /** The trigger on an empty cell: reload, or say so and hand over. */
  dry(): void;
  /**
   * The frame-of-the-shot beats by `def`: flash, sound, recoil, kick, shake, FOV, the `weapon:fired` event. `kind` is which of
   * the Lance's four shots it is, for the other players' screens (co-op).
   */
  feedback(def: WeaponDef, strength: number, kind?: LanceShot): void;
  /** The shared scratch shot, filled for this gun and the perks in force. */
  shot(def: WeaponDef, damage: number): ShotSpec;
  /** The shared scratch projectile, on the eye line and drawn from the muzzle. */
  projectile(kind: ProjectileSpec['kind'], def: WeaponDef, speed: number, damage: number, trail: ProjectileTrail): ProjectileSpec;
  /** Seconds between shots at the rate in force. */
  interval(def: WeaponDef): number;
}

/**
 * Who holds a Lance that is not the player's own: a friend's body in co-op (weapons/watch.ts). Their Lance is this same
 * class, fired from their eye, down their aim and out of their muzzle, its sounds placed in the world, with nothing that
 * belongs to the one who pulled the trigger: no cell, no kick, no screen effects, no hit markers, no shove. It runs under
 * `Combat.watching`, so it hurts nothing: their own game did the damage.
 */
export interface LanceHolder {
  /** Their eye and the way they look, kept current by whoever owns the body. */
  readonly eye: THREE.Vector3;
  readonly forward: THREE.Vector3;
  /** Their gun's muzzle in the world, written into `out`. */
  muzzle(out: THREE.Vector3): THREE.Vector3;
}

const DEF = WEAPONS.lance;
/** The ball's own feedback: the row's numbers are the rail shot's. */
const BALL_DEF: WeaponDef = {
  ...DEF, muzzle: 'plasma', sounds: [{ id: 'lance_plasma', pitchJitter: 0.05 }],
  recoil: T.ball.recoil, kick: T.ball.kick, shake: T.ball.shake, fovPunch: T.ball.fovPunch,
};
/** The beam's first frame. What it does after is its own. */
const BEAM_DEF: WeaponDef = { ...DEF, sounds: [{ id: 'railgun_fire', pitch: 0.8 }], recoil: 1.5, kick: 0.05, shake: 0.12, fovPunch: 0 };
const OVERBEAM_DEF: WeaponDef = { ...DEF, sounds: [{ id: 'railgun_fire', pitch: 0.62 }], recoil: 2.3, kick: 0.08, shake: 0.22, fovPunch: 0 };
const GIANT_DEF: WeaponDef = {
  ...DEF, muzzle: 'plasma', sounds: [{ id: 'lance_giant' }],
  recoil: GIANT.recoil, kick: GIANT.kick, shake: GIANT.shakeFire, fovPunch: GIANT.fovPunch,
};
const OVERGIANT_DEF: WeaponDef = {
  ...DEF, muzzle: 'plasma', sounds: [{ id: 'lance_giant', pitch: 0.72 }],
  recoil: GIANT.recoil * 1.35, kick: GIANT.kick * 1.35, shake: GIANT.shakeFire * 1.4, fovPunch: GIANT.fovPunch * 1.25,
};

/** A rail shot on its way down a line: what it may still do, and where its next ray starts. */
interface Sweep {
  active: boolean;
  readonly origin: THREE.Vector3;
  /** Where the next piece of the drawn line starts. */
  readonly from: THREE.Vector3;
  readonly dir: THREE.Vector3;
  damage: number;
  burstDamage: number;
  /** Bodies it may still strike, walls it may still pass, kills it may still split, metres it may still fly. */
  bodies: number;
  walls: number;
  cleave: number;
  reach: number;
  /** Bodies a ray, which is a frame. */
  perFrame: number;
  kills: number;
  /** World clock at the shot, which the bursts are booked from. */
  at: number;
  first: boolean;
}

/** As far as any ray goes (Combat's MAX_RANGE). */
const RANGE = 800;
const RING = 0x7fdcff;
const BOLT = 0xa8ecff;
const FLASH = 0x9fdcff;
const GREEN = 0x5dff8a;
const OVER_RING = 0xe860ff;
const OVER_BOLT = 0xf09cff;
const OVER_FLASH = 0xe060ff;
/** The charge hum's pitch from nothing to full, as a share of the loop as recorded. */
const HUM_LOW = 0.42;
const HUM_STEPS = 12;
/** Reused, so a charge builds nothing. */
const HUM_START = { pitch: HUM_LOW, volume: 0.3 };
const TICK = { pitch: 1 };
/** The beam's bass: a blast's punch as it leaves, and the Orbital Lance's roar an octave and more down under it while it pours. */
const BEAM_PUNCH = { volume: 0.7, pitch: 0.75 };
const OVER_PUNCH = { volume: 0.95, pitch: 0.56 };
const RUMBLE = { volume: 0.9, pitch: 0.6, fadeIn: 0.03 };
const OVER_RUMBLE = { volume: 1.0, pitch: 0.48, fadeIn: 0.03 };
const MODE_SOUND = { pitch: 1 };
const AT = { position: undefined as THREE.Vector3 | undefined };
/** A friend's Lance: one sound's options with their muzzle put in, reused. */
const HEARD: PlayOptions = {};
const UP = new THREE.Vector3(0, 1, 0);
const BASIS = new THREE.Matrix4();
/**
 * `uMin` of its width at the muzzle and full width `uTaper` metres out (a fifth and 5 m), so it leaves the gun fat but does
 * not fill the view. A Prism beam's is a tenth and 18 m (`PRISM_TAPER`): three beams from one muzzle overlap on the screen
 * of whoever fired them until they are well apart, so each stays thin until it is.
 */
const RIBBON_VERT = /* glsl */ `
uniform float uLen;
uniform float uTaper;
uniform float uMin;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  p.x *= mix(uMin, 1.0, clamp(p.y * uLen / uTaper, 0.0, 1.0));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
/** The Orbital Lance's beam (progression/callins/orbital.ts) across a ribbon: a hot core, a rim colour round it, pulses racing down. */
const RIBBON_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uCore;
uniform vec3 uRim;
uniform float uTime;
uniform float uPower;
uniform float uLen;
uniform float uFade;
varying vec2 vUv;
void main() {
  float x = 1.0 - abs(vUv.x * 2.0 - 1.0);
  float d = vUv.y * uLen;
  float pulse = 0.7 + 0.3 * sin(d * 0.9 - uTime * 46.0) * sin(d * 0.23 + uTime * 17.0);
  // A solid white-hot band down the middle, a blue corona falling away round it. The band takes most of the core's width
  // (it was the middle tenth, 2026-11-16), so the beam reads as a column and not a line.
  // Wider again, and a white-hot centre on top of it (2026-11-17): the middle half burns white, its middle sixth past white.
  vec3 c = uRim * pow(x, 1.2) * pulse + uCore * (smoothstep(0.15, 0.55, x) + 0.3 * pow(x, 2.0) + 1.5 * smoothstep(0.82, 0.97, x));
  // Faded in off the muzzle, where the charge orb is: a ribbon that starts square on is a hard edge across the view.
  gl_FragColor = vec4(c * uPower * smoothstep(0.0, uFade, d), 1.0);
}`;
/**
 * The full beam's outer shell: an open tube round the core, thin at the muzzle and full width `SHELL_TAPER` m out, its wall
 * a turbulent swirl twisting down the line and racing away from the gun. Brightest where the tube is seen edge on, so from
 * behind the gun it is streams of energy converging on the far end.
 */
const SHELL_VERT = /* glsl */ `
uniform float uLen;
uniform float uTaper;
uniform float uMin;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vView;
void main() {
  vUv = uv;
  vec3 p = position;
  p.xz *= mix(uMin * 1.5, 1.0, clamp(p.y * uLen / uTaper, 0.0, 1.0));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vN = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const SHELL_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uCore;
uniform vec3 uRim;
uniform float uTime;
uniform float uPower;
uniform float uLen;
uniform float uFade;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vView;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// Value noise that wraps every \`period\` along x, so the tube has no seam.
float wrapNoise(vec2 p, float period) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float x0 = mod(i.x, period);
  float x1 = mod(i.x + 1.0, period);
  return mix(mix(hash(vec2(x0, i.y)), hash(vec2(x1, i.y)), f.x), mix(hash(vec2(x0, i.y + 1.0)), hash(vec2(x1, i.y + 1.0)), f.x), f.y);
}
void main() {
  float d = vUv.y * uLen;
  float a = vUv.x * 8.0 + d * 0.35 - uTime * 7.0;
  float n = wrapNoise(vec2(a, d * 0.5 - uTime * 34.0), 8.0) * 0.6 + wrapNoise(vec2(a * 2.0, d * 1.3 - uTime * 58.0), 16.0) * 0.4;
  float streak = smoothstep(0.42, 0.9, n);
  float edge = pow(1.0 - abs(dot(normalize(vN), normalize(vView))), 1.4);
  float ends = smoothstep(0.0, uFade * 0.4, d) * (1.0 - smoothstep(uLen - 3.0, uLen, d));
  vec3 c = uRim * (0.18 + streak * 1.3) * edge + uCore * streak * streak * 0.5 * edge;
  gl_FragColor = vec4(c * uPower * ends, 1.0);
}`;
/** A ball of light, white in the middle and its colour at the rim: the charge orb at the muzzle and the bloom where the beam lands. */
const GLOW_VERT = /* glsl */ `
varying vec3 vN;
varying vec3 vView;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;
const GLOW_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uCore;
uniform vec3 uRim;
uniform float uTime;
uniform float uPower;
varying vec3 vN;
varying vec3 vView;
void main() {
  float f = abs(dot(normalize(vN), normalize(vView)));
  float flick = 0.85 + 0.15 * sin(uTime * 53.0 + vN.x * 9.0) * sin(uTime * 31.0 + vN.y * 7.0);
  vec3 c = uRim * pow(f, 1.6) * flick + uCore * pow(f, 5.0);
  gl_FragColor = vec4(c * uPower, 1.0);
}`;
/** The shell's width over the core's, the muzzle orb's radius and the impact bloom's, all times `beamGirth`. Metres. */
const SHELL_WIDTH = 0.62;
/**
 * Metres from the muzzle to a beam's full width, its share of that width at the muzzle (shell: half again), and the metres
 * it fades in over off the muzzle (shell: four tenths of that).
 */
const TAPER = { length: 5, min: 0.2, fade: 2 } as const;
const PRISM_TAPER = { length: 18, min: 0.1, fade: 9 } as const;
const ORB_RADIUS = 0.13;
const BLOOM_RADIUS = 1.5;
/** A strip `segments` long from y 0 to 1, its rows bunched at y 0 (the muzzle), where its taper is drawn. */
function bunched<T extends THREE.BufferGeometry>(geo: T): T {
  const pos = geo.attributes.position!;
  // The walls stay square to the line, so their normals hold.
  for (let i = 0; i < pos.count; i++) pos.setY(i, pos.getY(i) ** 2);
  return geo;
}
/** Newton-seconds a beam tick pushes a body with: it burns, it does not throw. */
const BURN_FORCE = 6;
/** Seconds on the real clock a friend's giant ball waits at a wall for their game to say where it went off (co-op). */
const LAND_WAIT = 0.6;
/** Reused: what the others' screens are told when the player's own beam ends and giant ball goes off (co-op). */
const LOOP_BEAM_OFF = { weapon: 'lance' as const, kind: 'beam' as const, on: false, at: new THREE.Vector3(), normal: null as THREE.Vector3 | null };
const LOOP_GIANT_OFF = { weapon: 'lance' as const, kind: 'giant' as const, on: false, at: new THREE.Vector3(), normal: null as THREE.Vector3 | null };

/** One beam visual rig: core ribbon, outer sheath ribbon, swirling shell tube, and wall impact bloom. */
interface BeamRig {
  column: THREE.Mesh;
  sheath: THREE.Mesh;
  shell: THREE.Mesh;
  bloom: THREE.Mesh;
  colMat: THREE.ShaderMaterial;
  sheathMat: THREE.ShaderMaterial;
  shellMat: THREE.ShaderMaterial;
}

/** One giant plasma orb visual rig: core sphere, outer halo, and its own ShaderMaterial so each orb can carry its mod tint. */
interface GiantRig {
  orb: THREE.Mesh;
  halo: THREE.Mesh;
  mat: THREE.ShaderMaterial;
}

/** The sustained beam while it lasts (1 beam stock/overcharge, or 3 beams in a fixed fan with `lancePrism`). */
interface Beam {
  active: boolean;
  slot: LanceSlot | null;
  /** Seconds on the player's clock since it began, and until the next strike. */
  t: number;
  tickIn: number;
  paid: number;
  damage: number;
  duration: number;
  cost: number;
  radius: number;
  widthScale: number;
  trauma: number;
  push: number;
  overcharged: boolean;
  scoped: boolean;
  count: number;
  readonly from: THREE.Vector3;
  readonly dirs: [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  readonly ends: [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  readonly normals: [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  readonly walls: [boolean, boolean, boolean];
  readonly scorched: [THREE.Vector3, THREE.Vector3, THREE.Vector3];
}

interface Giant {
  active: boolean;
  age: number;
  damage: number;
  blast: number;
  size: number;
  speed: number;
  overcharged: boolean;
  variant: LanceComboVariant;
  sticky: boolean;
  stuck: boolean;
  fuse: number;
  stickEnemy: EnemyInstance | null;
  readonly stickOffset: THREE.Vector3;
  readonly stickNormal: THREE.Vector3;
  hasNormal: boolean;
  arcTick: number;
  landBy: number;
  readonly prevAt: THREE.Vector3;
  readonly at: THREE.Vector3;
  readonly dir: THREE.Vector3;
}

type BeamTier = 'rail' | 'beam' | 'overbeam';
type BallTier = 'tap' | 'giant' | 'overgiant';

/** Live Lance instances with an active giant ball in flight or latched, so any beam (yours or a teammate's) can detonate it. */
const ACTIVE_GIANTS = new Set<Lance>();
const COMBO_V = new THREE.Vector3();
const COMBO_TILT_A = new THREE.Vector3(0.55, 0.78, 0.3).normalize();
const COMBO_TILT_B = new THREE.Vector3(-0.6, 0.72, -0.35).normalize();
const COMBO_CORE = 0xe8ffff;
const COMBO_TEAL = 0x1effcc;
const STICKY_MINT = 0x2eff8a;
const STICKY_LIGHT = 0x90ffb8;
const STICKY_CORE = 0xe8fff0;
const ARC_CYAN = 0x62f2ff;
const ARC_BLUE = 0x3890ff;
const ARC_CORE = 0xffffff;
const IMP_VIOLET = 0xb86eff;
const IMP_INDIGO = 0x7c38ff;
const IMP_CORE = 0xf8e8ff;

const COMBO_PALETTES: Record<LanceComboVariant, { primary: number; secondary: number; accent: number; core: number; arcs: number }> = {
  plain: { primary: COMBO_TEAL, secondary: BOLT, accent: GREEN, core: COMBO_CORE, arcs: 16 },
  sticky: { primary: STICKY_MINT, secondary: STICKY_LIGHT, accent: 0x16d470, core: STICKY_CORE, arcs: 14 },
  arc: { primary: ARC_CYAN, secondary: ARC_BLUE, accent: 0xc8ffff, core: ARC_CORE, arcs: 24 },
  implosion: { primary: IMP_VIOLET, secondary: IMP_INDIGO, accent: ARC_CYAN, core: IMP_CORE, arcs: 20 },
};

/**
 * The look of a Lance beam + plasma ball midair combo, filling its whole blast (`radius`, 16–26 m): a white-hot core that
 * burns on for over a second, a multi-shell shockwave + equatorial corona + floor ring (lanceNova.ts), three-axis rings,
 * variant-tinted lightning whipping out to the blast edge, and the variant's explosion recipe on top.
 * Called on the host/solo trigger AND on guests when the host broadcasts any `lanceCombo*` boom.
 */
export function lanceComboFx(
  ctx: Ctx,
  at: THREE.Vector3,
  radius: number,
  variant: LanceComboVariant = 'plain',
  overcharged = false,
): void {
  const { fx, render, camera, player } = ctx;
  const pal = COMBO_PALETTES[variant];
  novaBurst(ctx, at, radius, variant, overcharged);
  // Shock fronts along three axes, at the full radius (`ring` takes a diameter).
  fx.ring(at, UP, pal.primary, radius * 2.15);
  fx.ring(at, COMBO_TILT_A, pal.secondary, radius * 2.05);
  fx.ring(at, COMBO_TILT_B, pal.accent, radius * 1.95);
  fx.ring(at, UP, pal.core, radius * 1.25);
  if (overcharged) fx.ring(at, UP, OVER_RING, radius * 2.5);
  // Lightning whipping out of the core to the edge of the blast.
  const arcCount = pal.arcs + (overcharged ? 6 : 0);
  for (let i = 0; i < arcCount; i++) {
    randomUnit(COMBO_V).multiplyScalar(rand(0.55, 1.05) * radius).add(at);
    const col = overcharged && i % 4 === 3
      ? OVER_BOLT
      : i % 3 === 0 ? pal.core : i % 3 === 1 ? pal.primary : pal.secondary;
    fx.arc(at, COMBO_V, col, rand(0.28, 0.55), overcharged ? 0.11 : 0.09);
  }
  fx.heatShimmer(at, radius * 1.3, overcharged ? 1.85 : 1.6);
  render.lights.flash(at, overcharged ? OVER_FLASH : pal.primary, overcharged ? 115 : 92, radius * 4.2, 1.15);
  const close = clamp(1 - at.distanceTo(player.position) / (radius * 4.5));
  render.post.flash(overcharged ? OVER_BOLT : pal.core, (overcharged ? 0.52 : 0.45) + 0.6 * close, 0.42);
  render.post.chromatic((overcharged ? 2.6 : 2.2) * close + 0.4, 0.78);
  render.post.radialBlur(0.65 * close + 0.12, 0.58);
  camera.addTrauma(Math.min(1, (overcharged ? 0.55 : 0.45) + 0.55 * close));
  if (close > 0.05) {
    camera.fovPunch((overcharged ? 14 : 12) * close, 0.42);
    camera.kick(0.065 * close, rand(-0.03, 0.03) * close, rand(-0.04, 0.04) * close);
  }
}

/**
 * Co-op guest: whether a `lanceCombo*` boom of `radius` (as the host sent it) came from a giant ball, as the host's
 * `ballTier !== 'tap'`: a tap ball's tier is 1.12 of the combo radius at most, a giant's 1.25 and up (`LANCE_MODS.combo.tiers`).
 */
export function comboFromGiant(variant: LanceComboVariant, radius: number): boolean {
  const mult = variant === 'sticky' ? CB.sticky.radiusMult : variant === 'arc' ? CB.arc.radiusMult : variant === 'implosion' ? CB.implosion.popRadiusMult : 1;
  return radius / (COMBO.radius * mult) > 1.2;
}

/** Co-op guest: silently ends any active giant ball near a host-triggered combo detonation. */
export function clearGiantNear(at: THREE.Vector3, radius: number): void {
  const r2 = radius * radius;
  for (const lance of ACTIVE_GIANTS) lance.clearGiantsNear(at, r2);
}

const SCATTER_BLAST: NonNullable<ProjectileSpec['explosion']> = {
  radius: CB.sticky.scatterRadius, damage: CB.sticky.scatterDamage, kind: 'plasmaBurst', scale: 1.25, mirrored: true,
};
const SCATTER_PROJ: ProjectileSpec = {
  origin: new THREE.Vector3(), velocity: new THREE.Vector3(), kind: 'plasma', team: 'player',
  damage: 45, source: DEF.id, trail: 'plasma', size: 0.24, lifetime: 3.0, gravity: 16,
  sticky: true, fuse: 0.7, noCombo: true, cosmetic: false,
};
const SCATTER_DIR = new THREE.Vector3();

function scatterHash(n: number): number {
  const s = Math.sin(n) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Sticky Cluster Shatter sub-orbs: flings 6–10 emerald sticky plasma sub-orbs radially outward along deterministic paths
 * seeded from `at`, so host (real damage) and every co-op guest (cosmetic copy via `booms.ts`) match without extra packets.
 */
export function spawnLanceStickyScatter(
  projectiles: Combat['projectiles'],
  at: THREE.Vector3,
  overcharged: boolean,
  charged: boolean,
  dmgMult: number,
  cosmetic: boolean,
  noSelfBlast = false,
): void {
  const cs = CB.sticky;
  const count = overcharged ? cs.scatterOver : charged ? cs.scatterCharged : cs.scatterBase;
  const seed = Math.round(at.x * 10) * 73.1 + Math.round(at.y * 10) * 31.7 + Math.round(at.z * 10) * 19.3;
  SCATTER_BLAST.radius = cs.scatterRadius;
  SCATTER_BLAST.damage = cs.scatterDamage * dmgMult;
  SCATTER_BLAST.scale = overcharged ? 1.45 : 1.25;
  SCATTER_BLAST.mirrored = true;
  SCATTER_BLAST.selfDamage = noSelfBlast ? 0 : undefined;
  SCATTER_BLAST.playerPush = noSelfBlast ? 0 : undefined;
  SCATTER_PROJ.damage = 45 * dmgMult;
  SCATTER_PROJ.explosion = SCATTER_BLAST;
  SCATTER_PROJ.cosmetic = cosmetic;
  SCATTER_PROJ.sticky = true;
  SCATTER_PROJ.noCombo = true;
  SCATTER_PROJ.lanceMod = undefined;
  for (let i = 0; i < count; i++) {
    const h0 = scatterHash(seed + i * 17.3 + 1.1);
    const h1 = scatterHash(seed + i * 29.7 + 3.7);
    const h2 = scatterHash(seed + i * 43.1 + 7.3);
    const h3 = scatterHash(seed + i * 61.9 + 11.9);
    const ang = (i / count) * TAU + (h0 * 0.44 - 0.22);
    const elev = i % 2 === 0 ? (0.14 + h1 * 0.34) : (-0.2 + h1 * 0.34);
    const cosE = Math.cos(elev);
    SCATTER_DIR.set(Math.cos(ang) * cosE, Math.sin(elev), Math.sin(ang) * cosE).normalize();
    SCATTER_PROJ.origin.copy(at).addScaledVector(SCATTER_DIR, 0.4);
    SCATTER_PROJ.velocity.copy(SCATTER_DIR).multiplyScalar(cs.scatterSpeed * (0.75 + h2 * 0.47));
    SCATTER_PROJ.fuse = cs.scatterFuseMin + h3 * (cs.scatterFuseMax - cs.scatterFuseMin);
    projectiles.spawn(SCATTER_PROJ, 0);
  }
}

export class Lance {
  /** 0..1, for the HUD and the viewmodel. */
  level = 0;
  /** The mark the charge has reached, -1 under the first. The last is full. */
  stage = -1;
  mode: LanceMode = 'beam';
  readonly chain = new PlasmaChain();
  /** Shots fired, by kind, and the rail shot's bursts, combos & thermal vents: for tests and the lab. */
  readonly fired = { balls: 0, rails: 0, beams: 0, overbeams: 0, giants: 0, overgiants: 0, bursts: 0, combos: 0, vents: 0 };

  private holding = false;
  private heldFor = 0;
  private charging = false;
  /** Overcharge Capacitor (`lanceOvercharge`): stage-3 progress (0..1), ready latch, post-overcharge hold, and lockout. */
  private overcharge = 0;
  private overReady = false;
  private overHeld = 0;
  private overWarned = false;
  private ventLock = 0;
  /** Storage Cell (`lanceStorage`): banked full-charge shot and remaining hold seconds. */
  private storedShot: LanceShot | null = null;
  private storedLeft = 0;
  private hum: LoopHandle | null = null;
  private humStep = -1;
  private fovFrom = Number.NaN;
  private punching = false;
  private punchLeft = 0;
  private punchFrom = 0;
  private punchDeg = 0;
  private inhaleOwed = 0;
  /** Per-instance puppet slot so each co-op teammate's Lance preserves its own fitted mods. */
  private readonly puppetSlot: LanceSlot = { def: WEAPONS.lance, cooldown: 0, ammo: { mag: 99, magSize: 99, reserve: 0, maxReserve: 0 } };

  private readonly struck: StruckList;
  private readonly sweep: Sweep = {
    active: false, origin: new THREE.Vector3(), from: new THREE.Vector3(), dir: new THREE.Vector3(), damage: 0, burstDamage: 0,
    bodies: 0, walls: 0, cleave: 0, reach: 0, perFrame: 0, kills: 0, at: 0, first: true,
  };
  private readonly beamState: Beam = {
    active: false, slot: null, t: 0, tickIn: 0, paid: 0, damage: 0,
    duration: BEAM.seconds, cost: BEAM.cost, radius: BEAM.radius, widthScale: 1, trauma: BEAM.trauma, push: BEAM.push,
    overcharged: false, scoped: false, count: 1,
    from: new THREE.Vector3(),
    dirs: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
    ends: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
    normals: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
    walls: [false, false, false],
    scorched: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
  };
  private readonly giants: Giant[] = Array.from({ length: MAX_GIANTS }, () => ({
    active: false, age: 0, damage: 0, blast: GIANT.blast, size: GIANT.size, speed: GIANT.speed,
    overcharged: false, variant: 'plain' as LanceComboVariant, sticky: false, stuck: false, fuse: 0,
    stickEnemy: null, stickOffset: new THREE.Vector3(), stickNormal: new THREE.Vector3(), hasNormal: false,
    arcTick: 0, landBy: 0, prevAt: new THREE.Vector3(), at: new THREE.Vector3(), dir: new THREE.Vector3(),
  }));
  private beamLoop: LoopHandle | null = null;
  private giantLoop: LoopHandle | null = null;
  private lastSlot: LanceSlot | null = null;
  /** The beam's columns (up to 3 for Prism Splitter) and pooled giant orbs (up to 6). Built on first use. */
  private look: {
    beams: [BeamRig, BeamRig, BeamRig];
    charge: THREE.Mesh;
    giants: GiantRig[];
    glowMat: THREE.ShaderMaterial;
    strip: THREE.BufferGeometry;
    tube: THREE.BufferGeometry;
    ball: THREE.BufferGeometry;
  } | null = null;
  /** The bass under the beam: the Orbital Lance's roar, pitched down. */
  private rumble: LoopHandle | null = null;
  private readonly end = new THREE.Vector3();
  private readonly burst: ExplosionSpec = {
    radius: 0, damage: 0, kind: 'plasmaBurst', source: DEF.id, team: 'player', selfDamage: 0, playerPush: 0,
    scale: T.chain.scale, shake: T.chain.shake,
  };
  private readonly nova: ExplosionSpec = {
    radius: GIANT.blast, damage: 0, kind: 'plasma', source: DEF.id, team: 'player', selfDamage: GIANT.selfDamage,
    playerPush: GIANT.playerPush, scale: GIANT.scale, shake: GIANT.shake, vaporize: true,
  };
  private readonly comboBlast: ExplosionSpec = {
    radius: COMBO.radius, damage: COMBO.damage, kind: 'lanceCombo', source: DEF.id, team: 'player',
    selfDamage: COMBO.selfDamage, playerPush: COMBO.playerPush, scale: COMBO.scale, shake: COMBO.shake, vaporize: true,
  };
  private readonly ballBlast: NonNullable<ProjectileSpec['explosion']> = { radius: T.ball.radius, damage: 0, kind: 'plasmaBurst', scale: T.ball.scale };
  private readonly comboAt = new THREE.Vector3();
  private readonly comboInfo: { variant: LanceComboVariant } = { variant: 'plain' };
  private readonly near = new THREE.Vector3();
  private readonly far = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly fanRight = new THREE.Vector3();
  private readonly fanUp = new THREE.Vector3();
  private readonly beamFrom = new THREE.Vector3();
  private readonly muzzlePos = new THREE.Vector3();
  private readonly list: EnemyInstance[] = [];
  private readonly tickedIds = new Set<number>();
  private readonly fireLink = (link: Link): void => this.setOff(link);
  /** How bright the beam is drawn, 0..1: `LANCE_LOOK.beam` for the player's own. */
  private beamPower = 0;

  /** `holder`: a friend's body in co-op, whose Lance this then is (LanceHolder). Unset, the player's own. */
  constructor(private readonly ctx: Ctx, private readonly host: LanceHost, private readonly holder: LanceHolder | null = null) {
    const points: THREE.Vector3[] = [];
    const enemies: null[] = [];
    for (let i = 0; i < T.chain.max; i++) {
      points.push(new THREE.Vector3());
      enemies.push(null);
    }
    this.struck = { count: 0, walls: 0, points, enemies };
  }

  private get combat(): Combat {
    return this.ctx.combat as Combat;
  }

  /** The player's own Lance. False for a friend's, drawn here. */
  private get self(): boolean {
    return this.holder === null;
  }

  /** The eye and the aim of whoever holds it. */
  private get eye(): THREE.Vector3 {
    return this.holder ? this.holder.eye : this.ctx.player.eye;
  }

  private get aim(): THREE.Vector3 {
    return this.holder ? this.holder.forward : this.ctx.player.forward;
  }

  /** True when the player is aiming down sights (with `lanceScope`), so charge zoom does not fight ADS FOV. */
  private get aiming(): boolean {
    return this.self && ((this.ctx.weapons?.aim ?? 0) > 0.01 || this.ctx.weapons?.scoped === true);
  }

  /** A sound of the gun's: in the player's own ears, or out of a friend's muzzle. */
  private say(id: string, options?: PlayOptions): void {
    if (this.self) {
      this.ctx.audio.play(id, options);
      return;
    }
    HEARD.volume = options?.volume;
    HEARD.pitch = options?.pitch;
    HEARD.position = this.muzzle();
    this.ctx.audio.play(id, HEARD);
  }

  private startLoop(id: string, options?: LoopOptions): LoopHandle | null {
    const { audio } = this.ctx;
    if (this.self) return audio.startLoop?.(id, options) ?? null;
    return audio.startLoop?.(id, { ...options, position: this.muzzle() }) ?? null;
  }

  /** True while a press of this gun's is down. */
  get held(): boolean {
    return this.holding;
  }

  /** True while a rail shot is still on its way down a line. */
  get sweeping(): boolean {
    return this.sweep.active;
  }

  /** True while the sustained beam is pouring out. */
  get beaming(): boolean {
    return this.beamState.active;
  }

  /** Number of active sustained beams (0 idle, 1 stock/overcharge, 3 with Prism Splitter). */
  get beamCount(): number {
    return this.beamState.active ? this.beamState.count : 0;
  }

  /** True when the currently firing sustained beam is Stage-3 Overcharged. */
  get beamOvercharged(): boolean {
    return this.beamState.active && this.beamState.overcharged;
  }

  /** Active sustained beam ray directions (valid for indices `< beamCount`). */
  get beamDirections(): readonly THREE.Vector3[] {
    return this.beamState.dirs;
  }

  /** Stage-3 overcharge progress (0..1) while holding past full charge with `lanceOvercharge`. */
  get overcharging(): number {
    return this.overcharge;
  }

  /** True once Stage-3 overcharge is locked and ready to fire. */
  get overchargeReady(): boolean {
    return this.overReady;
  }

  /** Banked shot held in the Storage Cell (`lanceStorage`), or null. */
  get stored(): LanceShot | null {
    return this.storedShot;
  }

  /** Remaining seconds a banked charge will stay in the Storage Cell. */
  get storedRemaining(): number {
    return this.storedLeft;
  }

  /** Remaining seconds of thermal vent lockout after overholding Overcharge. */
  get ventRemaining(): number {
    return this.ventLock;
  }

  /** The first active giant ball in flight or latched, or null. */
  get giantAt(): THREE.Vector3 | null {
    for (let i = 0; i < this.giants.length; i++) if (this.giants[i]!.active) return this.giants[i]!.at;
    return null;
  }

  /** Number of active giant plasma balls currently in flight or latched (up to 6). */
  get giantCount(): number {
    let n = 0;
    for (let i = 0; i < this.giants.length; i++) if (this.giants[i]!.active) n++;
    return n;
  }

  // -------------------------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------------------------

  /**
   * Every frame, whatever is in hand: a rail shot still on its way strikes its next few bodies, the bursts it has booked go
   * off on the world clock, the beam pours on, any giant balls fly, and storage/vent timers tick down.
   */
  tick(): void {
    // A friend's: every ray, burst and tick of it is for the eye and the ear only.
    const combat = this.combat;
    const watched = !this.self;
    if (watched) combat.watching++;
    try {
      const dt = this.ctx.time.dt;
      if (this.primed > 0 && --this.primed === 0) this.warm(false);
      if (this.punching) this.stepPunch();
      if (this.ventLock > 0 && dt > 0) {
        this.ventLock = Math.max(0, this.ventLock - dt);
        if (this.self) LANCE_LOOK.vent = clamp(this.ventLock / OC.ventLock);
      }
      if (this.storedLeft > 0 && dt > 0) {
        this.storedLeft -= dt;
        if (this.storedLeft <= 0) {
          this.clearStored();
          if (this.self) this.ctx.audio.play('railgun_fizzle', { volume: 0.45 });
        } else if (this.self) {
          LANCE_LOOK.stored = clamp(this.storedLeft / STORAGE.holdSeconds);
        }
      }
      if (this.sweep.active) this.step();
      if (this.chain.pending > 0) this.chain.drain(this.ctx.time.elapsed, this.fireLink);
      if (this.beamState.active) this.stepBeam(dt);
      if (this.giantCount > 0) this.stepGiants(dt);
    } finally {
      if (watched) combat.watching--;
    }
  }

  /**
   * A friend's shot (co-op), as their game fired it: the same shot from their body, drawn and heard here. `replay('beam')`
   * / `replay('overbeam')` pours until `stop()` or its duration is up; giant balls fly until `land()` or their own end.
   * `def` carries their fitted Lance mods (Prism Splitter, Quick Capacitor, Scope, etc.).
   */
  replay(shot: LanceShot, def?: WeaponDef, aimed = false): void {
    if (this.self) return;
    this.puppetSlot.def = def ?? WEAPONS.lance;
    const combat = this.combat;
    combat.watching++;
    try {
      if (shot === 'ball') this.fireBall(this.puppetSlot);
      else if (shot === 'giant') this.fireGiant(this.puppetSlot, false, aimed);
      else if (shot === 'overgiant') this.fireGiant(this.puppetSlot, true, aimed);
      else if (shot === 'beam') this.startBeam(this.puppetSlot, false, aimed);
      else if (shot === 'overbeam') this.startBeam(this.puppetSlot, true, aimed);
      else this.fireRail(this.puppetSlot);
    } finally {
      combat.watching--;
    }
  }

  /** A friend's beam ended early (a switch, a reload, a death). */
  stop(): void {
    if (!this.self) this.endBeam();
  }

  /** A friend's giant ball went off at `at` on their screen: the nearest active copy goes off there too. */
  land(at: THREE.Vector3, normal: THREE.Vector3 | null): void {
    if (this.self) return;
    let best = -1;
    let bestD2 = Infinity;
    for (let i = 0; i < this.giants.length; i++) {
      const g = this.giants[i]!;
      if (!g.active) continue;
      const d2 = g.at.distanceToSquared(at);
      if (d2 < bestD2) { bestD2 = d2; best = i; }
    }
    if (best < 0) return;
    const combat = this.combat;
    combat.watching++;
    try {
      this.giants[best]!.at.copy(at);
      this.detonateGiant(best, normal);
    } finally {
      combat.watching--;
    }
  }

  /** A friend took the Lance in hand: its meshes are built and drawn at nothing for a frame, so their first shot compiles nothing. */
  prime(): void {
    if (this.look) return;
    this.ensureLook();
    this.warm(true);
    this.primed = 2;
  }

  /** A friend's body is gone: everything of their Lance with it. */
  dispose(): void {
    this.endBeam();
    this.endAllGiants();
    this.endSweep();
    this.chain.clear();
    const look = this.look;
    if (!look) return;
    this.look = null;
    for (const r of look.beams) {
      r.column.removeFromParent();
      r.sheath.removeFromParent();
      r.shell.removeFromParent();
      r.bloom.removeFromParent();
      r.colMat.dispose();
      r.sheathMat.dispose();
      r.shellMat.dispose();
    }
    look.charge.removeFromParent();
    for (const gr of look.giants) {
      gr.orb.removeFromParent();
      gr.halo.removeFromParent();
      gr.mat.dispose();
    }
    look.glowMat.dispose();
    look.strip.dispose();
    look.tube.dispose();
    look.ball.dispose();
  }
  private primed = 0;

  /** Every frame the Lance is in hand and free to fire. */
  update(s: LanceSlot, dt: number, held: boolean): void {
    this.lastSlot = s;
    const { input } = this.ctx;
    const h = this.host;
    if (this.ventLock > 0) return;
    if (!this.holding) {
      if (s.cooldown > 0) return;
      if (!h.canShoot(s)) {
        if (input.pressed('fire')) h.dry();
        return;
      }
      if (!h.takePress()) return;
      // Storage Cell: a banked full charge fires immediately on the next trigger press in its matching mode.
      // Switching to the other mode preserves the banked shot so the player can launch a ball, swap back, and beam-combo it!
      if (this.storedShot !== null && this.storedLeft > 0) {
        const stored = this.storedShot;
        const storedIsBeam = stored === 'beam' || stored === 'overbeam';
        if ((this.mode === 'beam') === storedIsBeam) {
          const bottomless = h.modifiers.bottomlessMag;
          let fireShot: LanceShot | null = null;
          if (stored === 'overbeam') {
            if (bottomless || s.ammo.mag >= OC.cost) fireShot = 'overbeam';
            else if (s.ammo.mag >= BEAM.cost) fireShot = 'beam';
          } else if (stored === 'beam') {
            if (bottomless || s.ammo.mag >= BEAM.cost) fireShot = 'beam';
          } else if (stored === 'overgiant') {
            if (bottomless || s.ammo.mag >= OC.giantCost) fireShot = 'overgiant';
            else if (s.ammo.mag >= GIANT.cost) fireShot = 'giant';
          } else if (stored === 'giant') {
            if (bottomless || s.ammo.mag >= GIANT.cost) fireShot = 'giant';
          }
          this.clearStored();
          if (fireShot === 'giant' || fireShot === 'overgiant') {
            const over = fireShot === 'overgiant';
            this.fireGiant(s, over);
            const fov = this.ctx.camera.fov;
            if (!this.aiming && typeof fov === 'number') this.punch(fov, over ? OVERGIANT_DEF.fovPunch : GIANT.fovPunch);
            return;
          }
          if (fireShot === 'beam' || fireShot === 'overbeam') {
            this.startBeam(s, fireShot === 'overbeam');
            return;
          }
        }
      }
      this.holding = true;
      this.heldFor = 0;
    }
    if (!held) {
      this.release(s);
      return;
    }
    this.heldFor += dt;
    const chargeTime = s.def.lance?.capacitor === 'quick' ? LANCE_MODS.quickCap.chargeTime : T.chargeTime;
    const level = chargeAfter(this.heldFor, chargeCap(s.ammo.mag, this.mode, h.modifiers.bottomlessMag), chargeTime);
    if (level <= 0) return;
    this.charge(s, level, dt, chargeTime);
  }

  /**
   * Hold R: toggles beam/ball mode. Cancels an in-progress trigger hold or active beam, but PRESERVES a banked Storage Cell
   * charge so the player can bank a Beam, switch to Ball mode, launch a ball, switch back, and detonate it midair. Also caps
   * post-shot recovery to `CB.modeSwapCooldown` so Ball -> Hold R -> Beam never drops the follow-up shot.
   */
  switchMode(): void {
    if (this.charging) this.ctx.audio.play('railgun_fizzle');
    this.stopCharge();
    if (this.beamState.active) this.endBeam();
    if (this.lastSlot && this.lastSlot.cooldown > CB.modeSwapCooldown) {
      this.lastSlot.cooldown = CB.modeSwapCooldown;
    }
    this.toggle();
    this.ctx.hud.callout?.(this.mode === 'ball' ? 'BALL' : 'BEAM');
  }

  /** Silently clears all active giant balls (legacy helper). */
  clearGiant(): void {
    this.endAllGiants();
  }

  /** Silently clears a specific pooled giant ball slot (used when a combo detonation consumes it). */
  clearGiantAt(index: number): void {
    this.endGiantAt(index);
  }

  /** Co-op guest: silently ends every active giant ball within `r2` (squared metres) of `at`. */
  clearGiantsNear(at: THREE.Vector3, r2: number): void {
    for (let i = 0; i < this.giants.length; i++) {
      const g = this.giants[i]!;
      if (g.active && g.at.distanceToSquared(at) <= r2) this.endGiantAt(i);
    }
  }

  /** Beam to ball and back. */
  toggle(): void {
    this.mode = this.mode === 'beam' ? 'ball' : 'beam';
    LANCE_LOOK.ball = this.mode === 'ball';
    LANCE_LOOK.toggled = this.ctx.time.elapsed;
    MODE_SOUND.pitch = this.mode === 'ball' ? 0.8 : 1.12;
    this.ctx.audio.play('lance_mode', MODE_SOUND);
  }

  private charge(s: LanceSlot, level: number, dt: number, chargeTime: number): void {
    const { audio, camera, viewmodel, fx } = this.ctx;
    const aiming = this.aiming;
    if (!this.charging) {
      this.charging = true;
      this.overcharge = 0;
      this.overReady = false;
      this.overHeld = 0;
      this.overWarned = false;
      this.hum = audio.startLoop?.('railgun_charge_loop', HUM_START) ?? null;
      this.humStep = -1;
      this.inhaleOwed = 0;
      this.ensureLook();
      this.warm(true);
      // Do not fight ADS FOV when aiming through `lanceScope`.
      if (aiming) {
        this.fovFrom = Number.NaN;
      } else {
        // A charge begun while the last shot's punch is still out narrows from the view it is going back to.
        this.fovFrom = this.punching ? this.punchFrom : typeof camera.fov === 'number' ? camera.fov : Number.NaN;
      }
      this.punching = false;
    }
    this.level = level;
    const mark = markAt(level);
    while (this.stage < mark) {
      this.stage++;
      // One tick a mark, each higher than the last, so the charge can be counted by ear.
      TICK.pitch = 1 + this.stage * 0.26;
      audio.play('lance_stage', TICK);
      if (this.stage === MARKS.length - 1) audio.play('railgun_ready');
    }

    // Overcharge Capacitor (`lanceOvercharge`): holding past full in Beam OR Ball mode climbs into Stage 3.
    let oc = 0;
    const ocCost = this.mode === 'beam' ? OC.cost : OC.giantCost;
    const canOver = level >= 1 - EPS
      && s.def.lance?.capacitor === 'overcharge'
      && (this.host.modifiers.bottomlessMag || s.ammo.mag >= ocCost);
    if (canOver) {
      oc = overchargeAfter(this.heldFor, chargeTime);
      this.overcharge = oc;
      if (this.self) LANCE_LOOK.overcharge = oc;
      if (oc >= 1 - EPS) {
        if (!this.overReady) {
          this.overReady = true;
          TICK.pitch = 2.05;
          audio.play('lance_stage', TICK);
          audio.play('railgun_ready', { pitch: 1.35 });
        }
        this.overHeld += dt;
        if (!this.overWarned && this.overHeld >= OC.warnAt) {
          this.overWarned = true;
          TICK.pitch = 2.45;
          audio.play('lance_stage', TICK);
        }
        if (this.overHeld >= OC.ventAfter) {
          this.triggerVent(s);
          return;
        }
      }
    }

    // The hum climbs with the charge itself (and higher through Stage 3 Overcharge).
    this.hum?.setPitch(HUM_LOW + (1 - HUM_LOW) * level + 0.55 * oc, 0.05);
    const step = Math.round((level + oc * 0.5) * HUM_STEPS);
    if (step !== this.humStep) {
      this.humStep = step;
      this.hum?.setVolume(Math.min(1, 0.3 + 0.7 * level + 0.2 * oc), 0.08);
    }
    viewmodel.setCharge(level);
    if (aiming) {
      this.fovFrom = Number.NaN;
    } else if (Number.isFinite(this.fovFrom)) {
      camera.setZoom(this.fovFrom - T.fovPull * (level * level + 0.35 * oc));
    }

    // Energy pulled in from all round the gun, faster and from nearer as it fills, and the view shaking with it.
    const k = T.inhale;
    const color = oc > 0.05 ? OVER_BOLT : this.mode === 'ball' ? GREEN : BOLT;
    const muzzle = this.muzzle();
    this.inhaleOwed += k.rate * (level * level + 0.8 * oc) * dt;
    const n = Math.floor(this.inhaleOwed);
    if (n > 0) {
      this.inhaleOwed -= n;
      fx.inhale?.(muzzle, k.reach * (1 - 0.35 * level), n, color);
    }
    if (Math.random() < k.arcs * (level * level + 1.2 * oc) * dt) {
      randomUnit(this.v).multiplyScalar(rand(0.5, 1.3) * k.reach * 0.6).add(muzzle);
      fx.arc(this.v, muzzle, color, 0.07, 0.008 + 0.006 * oc);
    }
    camera.addTrauma(k.trauma * (level * level * level + 1.15 * oc) * dt);
  }

  /** Overcharge held past `OC.ventAfter`: dumps the charge harmlessly in a thermal vent and briefly locks the Lance. */
  private triggerVent(s: LanceSlot): void {
    const c = this.ctx;
    this.stopCharge();
    this.ventLock = OC.ventLock;
    s.cooldown = Math.max(s.cooldown, OC.ventLock);
    this.fired.vents++;
    if (this.self) {
      LANCE_LOOK.vent = 1;
      const muzzle = this.muzzle();
      c.audio.play('lance_vent');
      c.fx.sparks(muzzle, UP, 18, OVER_BOLT);
      c.fx.smoke?.(muzzle, 0xd8d0e4, 0.45, 0.9);
      c.render.post.flash(OVER_FLASH, 0.25, 0.16);
      c.camera.addTrauma(0.45);
      c.camera.kick(0.04, rand(-0.02, 0.02), rand(-0.02, 0.02));
      c.hud.callout?.('THERMAL VENT');
    }
  }

  /** The muzzle now, in world space, from the gun in the hands. */
  private muzzle(): THREE.Vector3 {
    if (this.holder) return this.holder.muzzle(this.muzzlePos);
    const { player, viewmodel } = this.ctx;
    const out = this.muzzlePos.copy(player.eye).addScaledVector(player.forward, 0.6);
    out.y -= 0.18;
    return viewmodel.muzzle(out, false) ?? out;
  }

  private release(s: LanceSlot): void {
    const level = this.charging ? this.level : 0;
    const wasOver = this.charging && this.overReady;
    const aiming = this.aiming;
    const fov = this.ctx.camera.fov;
    // A tap never narrowed the view, so its punch is thrown from the view as it is. While ADS, skip zoom punch.
    const from = aiming ? Number.NaN : (Number.isFinite(this.fovFrom) ? this.fovFrom : typeof fov === 'number' ? fov : Number.NaN);
    this.stopCharge();
    const shot: LanceShot = wasOver
      ? (this.mode === 'beam' ? 'overbeam' : 'overgiant')
      : shotFor(this.mode, level, s.ammo.mag, this.host.modifiers.bottomlessMag);
    // Storage Cell (`lanceStorage`): releasing a completed full charge banks it so the player can move freely,
    // swap Beam/Ball mode, and fire on the next press in the stored shot's mode.
    if (s.def.lance?.storage && (shot === 'beam' || shot === 'giant' || shot === 'overbeam' || shot === 'overgiant')) {
      this.storedShot = shot;
      this.storedLeft = STORAGE.holdSeconds;
      if (this.self) {
        LANCE_LOOK.stored = 1;
        LANCE_LOOK.overcharge = shot === 'overbeam' || shot === 'overgiant' ? 1 : 0;
        this.ctx.audio.play('railgun_ready', { pitch: 1.15, volume: 0.85 });
        this.ctx.hud.callout?.(shot === 'overbeam' || shot === 'overgiant' ? 'OVERCHARGE STORED' : 'CHARGE STORED');
      }
      return;
    }
    if (shot === 'ball') this.fireBall(s);
    else if (shot === 'giant' || shot === 'overgiant') {
      const over = shot === 'overgiant';
      this.fireGiant(s, over);
      this.punch(from, over ? OVERGIANT_DEF.fovPunch : GIANT.fovPunch);
    } else if (shot === 'beam' || shot === 'overbeam') {
      this.startBeam(s, shot === 'overbeam');
    } else {
      this.fireRail(s);
      this.punch(from, DEF.fovPunch);
    }
  }

  /**
   * A shot's FOV punch, thrown outward from the charge's narrowed view. The camera's own punch sits under the zoom and
   * would be lost in the zoom letting go, so the Lance holds the zoom itself: wide at once by `degrees`, back to `from`
   * over `T.punchTime` on the real clock (the hit-stop does not hold it), then let go where the free view already is.
   */
  private punch(from: number, degrees: number): void {
    if (!Number.isFinite(from) || degrees <= 0 || this.aiming) return;
    this.punching = true;
    this.punchFrom = from;
    this.punchDeg = degrees;
    this.punchLeft = T.punchTime;
    this.ctx.camera.setZoom(from + degrees);
  }

  private stepPunch(): void {
    this.punchLeft -= this.ctx.time.realDt;
    if (this.punchLeft <= 0 || this.aiming) {
      this.endPunch();
      return;
    }
    const k = this.punchLeft / T.punchTime;
    this.ctx.camera.setZoom(this.punchFrom + this.punchDeg * k * k);
  }

  private endPunch(): void {
    if (!this.punching) return;
    this.punching = false;
    this.punchLeft = 0;
    this.ctx.camera.setZoom(null);
  }

  /** Stops the current trigger hold/charge without touching a Storage Cell's banked shot. */
  private stopCharge(): void {
    this.endPunch();
    if (!this.holding && !this.charging) return;
    this.holding = false;
    this.heldFor = 0;
    this.level = 0;
    this.stage = -1;
    this.overcharge = 0;
    this.overReady = false;
    this.overHeld = 0;
    this.overWarned = false;
    if (this.self && !this.beamState.active) LANCE_LOOK.overcharge = 0;
    if (!this.charging) return;
    this.charging = false;
    this.warm(false);
    this.hum?.stop(0.06);
    this.hum = null;
    this.ctx.viewmodel.setCharge(0);
    if (Number.isFinite(this.fovFrom)) this.ctx.camera.setZoom(null);
    this.fovFrom = Number.NaN;
  }

  private clearStored(): void {
    this.storedShot = null;
    this.storedLeft = 0;
    if (this.self) {
      LANCE_LOOK.stored = 0;
      if (!this.charging && !this.beamState.active) LANCE_LOOK.overcharge = 0;
    }
  }

  /**
   * Lets go of a press and whatever it had charged or banked, with nothing fired and nothing spent, and ends a beam where
   * it is: a switch, a reload, a melee, a pause, a death. Bursts already booked still go off, and a giant ball flies on.
   */
  cancel(): void {
    this.stopCharge();
    this.clearStored();
    if (this.beamState.active) this.endBeam();
  }

  /** A new run: nothing held, nothing on its way, nothing waiting to go off, and back in beam mode. */
  reset(): void {
    this.cancel();
    this.ventLock = 0;
    this.endSweep();
    this.chain.clear();
    this.endAllGiants();
    this.mode = 'beam';
    LANCE_LOOK.ball = false;
    LANCE_LOOK.beam = 0;
    LANCE_LOOK.overcharge = 0;
    LANCE_LOOK.stored = 0;
    LANCE_LOOK.vent = 0;
    this.fired.balls = this.fired.rails = this.fired.beams = this.fired.overbeams = this.fired.giants = this.fired.overgiants = this.fired.bursts = this.fired.combos = this.fired.vents = 0;
  }

  // -------------------------------------------------------------------------------------------
  // Shots
  // -------------------------------------------------------------------------------------------

  private fireBall(s: LanceSlot): void {
    const h = this.host;
    const b = T.ball;
    const m = h.modifiers;
    const ballMod = s.def.lance?.ball;
    h.consume(s, b.cost);
    h.feedback(BALL_DEF, 1, 'ball');
    // A friend's ball flies here as every friend's projectile does (Combat.spawnProjectile sends it): only its flash and sound are this.
    if (!this.self) return;
    const p = h.projectile('plasma', s.def, b.speed, b.damage * m.damage, 'plasma');
    p.lifetime = b.life;
    p.force = b.force;
    p.severMult = severPower(m, b.severMult);
    p.killStop = b.killStop;
    p.size = b.size;
    p.sticky = false;
    p.fuse = 0;
    p.lanceMod = undefined;
    // Reused: the pool copies a projectile's blast out of its spec when it spawns.
    if (ballMod === 'sticky') {
      p.sticky = true;
      p.fuse = LANCE_MODS.sticky.fuse;
      this.ballBlast.radius = LANCE_MODS.sticky.radius;
      this.ballBlast.damage = LANCE_MODS.sticky.damage * m.damage;
      this.ballBlast.scale = LANCE_MODS.sticky.scale;
    } else if (ballMod === 'arc') {
      p.lanceMod = 'arc';
      this.ballBlast.radius = b.radius;
      this.ballBlast.damage = b.splash * m.damage;
      this.ballBlast.scale = b.scale;
    } else if (ballMod === 'implosion') {
      p.lanceMod = 'implosion';
      this.ballBlast.radius = LANCE_MODS.implosion.popRadius;
      this.ballBlast.damage = LANCE_MODS.implosion.popDamage * m.damage;
      this.ballBlast.scale = 1.45;
    } else {
      this.ballBlast.radius = b.radius;
      this.ballBlast.damage = b.splash * m.damage;
      this.ballBlast.scale = b.scale;
    }
    p.explosion = this.ballBlast;
    this.combat.spawnProjectile(p);
    s.cooldown = h.interval(s.def);
    this.fired.balls++;
  }

  private fireRail(s: LanceSlot): void {
    const c = this.ctx;
    const h = this.host;
    const def = s.def;
    const m = h.modifiers;
    h.consume(s, RAIL.cost);
    h.feedback(DEF, RAIL.weight, 'rail');
    this.fired.rails++;
    const rapidScale = def.lance?.rapid ? RAPID.recoverScale : 1;
    s.cooldown = (h.interval(def) / def.interval) * T.recover * RAIL.weight * rapidScale;

    // A shot still on its way from the last is finished where it stands: one list, one line.
    this.endSweep();
    const sw = this.sweep;
    sw.active = true;
    sw.origin.copy(this.eye);
    sw.from.copy(h.muzzleAt);
    sw.dir.copy(this.aim);
    sw.damage = def.damage * RAIL.damage * m.damage;
    sw.burstDamage = RAIL.burstDamage * m.damage;
    sw.bodies = RAIL.pierce + 1;
    sw.walls = Math.max(0, RAIL.walls - (def.lance?.capacitor === 'quick' ? LANCE_MODS.quickCap.wallsLost : 0));
    sw.cleave = RAIL.cleave;
    sw.reach = RANGE;
    // A few bodies a frame for the long line. A shot a perk bounces or blows up at its end is one ray as it always was:
    // in pieces it would bounce or burst at the end of every piece.
    sw.perFrame = !m.explosiveRounds && m.ricochet === 0 ? T.sweep.perFrame : sw.bodies;
    sw.kills = 0;
    sw.at = c.time.elapsed;
    sw.first = true;
    this.struck.count = 0;
    this.struck.walls = 0;

    // A clap over the report, the screen pulled along the line and the player shoved back. The world is held on what it
    // strikes, in `step`, and the bursts start when it moves again.
    this.say('lance_thunder');
    if (this.self) {
      c.render.post.chromatic(0.4 * RAIL.weight, 0.16);
      c.render.post.radialBlur(0.22, 0.18);
      c.render.post.flash(FLASH, 0.18, 0.1);
      // Along the ground only: a shot at the floor must not lift the player off it.
      c.player.velocity.x -= sw.dir.x * T.push;
      c.player.velocity.z -= sw.dir.z * T.push;
    }
    this.step();
  }

  /** One ray of the rail shot: the next few bodies in line, the walls between them, and the piece of line that reaches them. */
  private step(): void {
    const h = this.host;
    const sw = this.sweep;
    const combat = this.combat;
    const list = this.struck;
    const want = Math.min(sw.bodies, sw.perFrame);
    const split = sw.perFrame < sw.bodies ? Math.min(sw.cleave, T.sweep.cleave) : sw.cleave;
    // Over unless this ray says otherwise: if a kill's listener throws, the shot must not be fired again every frame after.
    sw.active = false;

    const shot = h.shot(DEF, sw.damage);
    shot.pierce = want - 1;
    shot.tracer = undefined;
    shot.force = DEF.force * RAIL.weight;
    shot.killStop = HIT_STOP.lanceKill;
    // Walls are the Lance's own per-wall rule (penetration.ts): up to `walls` of them, each up to `penetration` thick, of
    // anything, at no cost in damage. Bodies are `pierce`, and free.
    shot.penetrate = sw.walls > 0 ? T.penetration : 0;
    shot.penetrateWalls = sw.walls;
    shot.bodyCost = Infinity;
    shot.penetrateKeep = 1;
    shot.cleave = split;
    // Not stopped by a plate, though tap rail does NOTHING on an active riot shield (`shieldMode: 'lanceTap'`).
    shot.armorPiercing = RAIL.pierces;
    shot.shieldMode = 'lanceTap';
    shot.impactScale = 1 + 0.6 * RAIL.weight;
    shot.maxDistance = sw.reach;
    const before = list.count;
    const walls = list.walls;
    shot.struck = list;
    // Corpses on the first ray only. Ahead of a later one lie the bodies this shot killed a frame before, and the old
    // one-ray gun never struck its own kills a second time.
    shot.skipCorpses = !sw.first;
    let kills = 0;
    let hit = false;
    try {
      const end = combat.fireRay(sw.origin, sw.dir, shot);
      kills = end.kills;
      hit = end.hitEnemy;
      this.end.copy(end.end);
    } finally {
      // The spec is the one every gun fills. The next gun's shot must not write into this list.
      shot.struck = undefined;
      shot.skipCorpses = undefined;
      shot.shieldMode = undefined;
    }
    const got = list.count - before;
    sw.bodies -= got;
    sw.walls -= list.walls - walls;
    sw.cleave -= Math.min(split, kills);
    sw.kills += kills;

    this.drawRail(sw.from, this.end, sw.first);
    this.checkCombo(sw.origin, sw.dir, sw.origin.distanceTo(this.end) + 1.5, CB.hitRadius, 'rail');
    this.chain.load(list, sw.dir, sw.at, RAIL.burst, sw.burstDamage, T.chain.first, T.chain.gap, before);
    const stop = Math.min(HIT_STOP.lanceShot + sw.kills * HIT_STOP.lancePerExtraKill, HIT_STOP.lanceMax);
    if (hit && this.self) combat.feel.stop(stop, true);

    // It struck all it was let, and may strike more: on from the last body next frame. The list keeps that body out of it.
    if (got === want && got > 0 && sw.bodies > 0) {
      const last = list.points[list.count - 1]!;
      sw.reach -= last.distanceTo(sw.origin);
      sw.origin.copy(last);
      sw.from.copy(last);
      sw.first = false;
      if (sw.reach > 0.05) {
        sw.active = true;
        return;
      }
    }
    this.endSweep();
  }

  private endSweep(): void {
    this.sweep.active = false;
    // The pool must not keep a dead enemy reachable.
    const list = this.struck;
    for (let i = 0; i < list.count; i++) list.enemies[i] = null;
  }

  /**
   * The line itself: a core that stays and narrows away, and on its first piece a sheath that is gone in a blink and a bolt
   * crackling along its first few metres. The core is kept thin: seen from the gun it lies along the view, and a wide one
   * would hide the line of bursts it is there to show.
   */
  private drawRail(from: THREE.Vector3, to: THREE.Vector3, first: boolean): void {
    const { fx } = this.ctx;
    fx.beam(from, to, 'rail', RAIL.width, RAIL.linger);
    if (!first) return;
    fx.beam(from, to, 'rail', RAIL.width * T.sheath, 0.12);
    // A bolt's wander grows with its length, so one drawn down the whole line would leave it by metres.
    const reach = from.distanceTo(to);
    if (reach <= CRACKLE_FROM + 1) return;
    const near = this.near.lerpVectors(from, to, CRACKLE_FROM / reach);
    const far = this.far.lerpVectors(from, to, Math.min(1, CRACKLE_TO / reach));
    fx.arc(near, far, BOLT, 0.3, 0.04);
  }

  /** One link of the chain: a bolt down the line to the body it struck, a real blast there, and a ring round the line. */
  private setOff(link: Link): void {
    const { fx } = this.ctx;
    const b = this.burst;
    b.radius = link.radius;
    b.damage = link.damage;
    this.fired.bursts++;
    fx.arc(link.from, link.point, BOLT, 0.16, 0.05);
    fx.ring(link.point, link.dir, RING, link.radius * 1.5);
    this.combat.explode(link.point, b);
  }

  // -------------------------------------------------------------------------------------------
  // The beam
  // -------------------------------------------------------------------------------------------

  private startBeam(s: LanceSlot, overcharged = false, replayAimed = false): void {
    const c = this.ctx;
    const h = this.host;
    const b = this.beamState;
    const prism = s.def.lance?.prism === true;
    const rapidScale = s.def.lance?.rapid ? RAPID.recoverScale : 1;
    h.feedback(overcharged ? OVERBEAM_DEF : BEAM_DEF, 1, overcharged ? 'overbeam' : 'beam');
    this.fired.beams++;
    if (overcharged) this.fired.overbeams++;
    b.overcharged = overcharged;
    b.scoped = (this.aiming || replayAimed) && s.def.lance?.scope === true;
    b.duration = overcharged ? OC.seconds : BEAM.seconds;
    b.cost = overcharged ? OC.cost : BEAM.cost;
    b.radius = (overcharged ? OC.radius : BEAM.radius) * (prism ? PRISM.widthScale : 1);
    b.widthScale = (overcharged ? OC.widthScale : 1) * (prism ? PRISM.widthScale : 1);
    b.trauma = overcharged ? OC.trauma : BEAM.trauma;
    b.push = overcharged ? OC.push : BEAM.push;
    b.count = prism ? PRISM.angles.length : 1;
    s.cooldown = b.duration + (overcharged ? OC.recover : BEAM.recover) * rapidScale;
    b.active = true;
    b.slot = s;
    b.t = 0;
    b.tickIn = 0;
    b.paid = 0;
    b.damage = (overcharged ? OC.dps : BEAM.dps) * BEAM.tick * h.modifiers.damage;
    for (let i = 0; i < b.scorched.length; i++) b.scorched[i]!.set(Infinity, 0, 0);
    this.ensureLook();
    this.warm(false);
    this.applyBeamPalette(overcharged);
    const look = this.look!;
    look.charge.visible = true;
    for (let i = 0; i < look.beams.length; i++) {
      const r = look.beams[i]!;
      const on = i < b.count;
      r.column.visible = r.sheath.visible = r.shell.visible = on;
      r.bloom.visible = false;
    }
    this.say('lance_thunder', overcharged ? { pitch: 0.72, volume: 1.0 } : undefined);
    this.say('orbital_strike', overcharged ? OVER_PUNCH : BEAM_PUNCH);
    this.beamLoop = this.startLoop('lance_beam_loop', overcharged ? { pitch: 0.78 } : undefined);
    this.rumble = this.startLoop('orbital_beam_loop', overcharged ? OVER_RUMBLE : RUMBLE);
    if (this.self) {
      LANCE_LOOK.overcharge = overcharged ? 1 : 0;
      c.render.post.flash(overcharged ? OVER_FLASH : FLASH, overcharged ? 0.68 : 0.5, overcharged ? 0.3 : 0.22);
      c.render.post.chromatic(overcharged ? 1.65 : 1.2, overcharged ? 0.45 : 0.35);
      c.render.post.radialBlur(overcharged ? 0.6 : 0.45, overcharged ? 0.45 : 0.35);
      c.camera.addTrauma(overcharged ? 1.0 : 0.9);
      c.camera.fovPunch(overcharged ? 11 : 8, 0.32);
      c.camera.kick(overcharged ? 0.08 : 0.05, rand(-0.015, 0.015), rand(-0.025, 0.025));
    }
    this.stepBeam(0, true);
  }

  /** Updates the beam shader uniform colors for stock electric blue vs Overcharge orbital magenta-white. */
  private applyBeamPalette(overcharged: boolean): void {
    const look = this.look;
    if (!look) return;
    if (overcharged) {
      for (const r of look.beams) {
        (r.colMat.uniforms.uCore!.value as THREE.Color).set('#ffffff').multiplyScalar(28);
        (r.colMat.uniforms.uRim!.value as THREE.Color).set('#e84dff').multiplyScalar(12);
        (r.sheathMat.uniforms.uCore!.value as THREE.Color).set('#ffd8ff').multiplyScalar(2);
        (r.sheathMat.uniforms.uRim!.value as THREE.Color).set('#b828ff').multiplyScalar(6.5);
        (r.shellMat.uniforms.uCore!.value as THREE.Color).set('#fff0ff').multiplyScalar(3.8);
        (r.shellMat.uniforms.uRim!.value as THREE.Color).set('#d038ff').multiplyScalar(4.5);
      }
      (look.glowMat.uniforms.uCore!.value as THREE.Color).set('#ffffff').multiplyScalar(11);
      (look.glowMat.uniforms.uRim!.value as THREE.Color).set('#e048ff').multiplyScalar(6.5);
    } else {
      for (const r of look.beams) {
        (r.colMat.uniforms.uCore!.value as THREE.Color).set('#f4fbff').multiplyScalar(22);
        (r.colMat.uniforms.uRim!.value as THREE.Color).set('#5ab4ff').multiplyScalar(9);
        (r.sheathMat.uniforms.uCore!.value as THREE.Color).set('#9fd8ff').multiplyScalar(0);
        (r.sheathMat.uniforms.uRim!.value as THREE.Color).set('#2f7bff').multiplyScalar(4.5);
        (r.shellMat.uniforms.uCore!.value as THREE.Color).set('#e8f6ff').multiplyScalar(2.5);
        (r.shellMat.uniforms.uRim!.value as THREE.Color).set('#3f8dff').multiplyScalar(3);
      }
      (look.glowMat.uniforms.uCore!.value as THREE.Color).set('#ffffff').multiplyScalar(8);
      (look.glowMat.uniforms.uRim!.value as THREE.Color).set('#4aa8ff').multiplyScalar(4);
    }
  }

  /**
   * One frame of beam: down the aim (or 3 deterministic fan angles with Prism Splitter) from the muzzle to the first wall,
   * striking every body near the line in ticks, drawn as the Orbital Lance's column, shaking, burning and shoving all the while.
   */
  private stepBeam(dt: number, first = false): void {
    const c = this.ctx;
    const b = this.beamState;
    const s = b.slot!;
    // On the world's clock, so slow motion draws it out with everything else. Held still, it holds where it is.
    if (dt <= 0 && !first) {
      this.drawBeam(this.beamPower);
      return;
    }
    b.t += dt;
    const owed = beamPaid(b.t, b.duration, b.cost);
    if (owed > b.paid) {
      this.host.consume(s, owed - b.paid);
      b.paid = owed;
    }
    const k = b.t / b.duration;
    // Full in a blink, white-hot to its last tenth, then gone.
    const power = Math.min(1, b.t / 0.06 + 0.25) * (1 - clamp((k - 0.9) / 0.1) * 0.7);
    this.beamPower = power;
    const self = this.self;
    if (self) LANCE_LOOK.beam = power;
    const eye = this.eye;
    const aim = this.aim;
    // Scope + Prism: aiming down sights focuses the 3-beam fan from ±9° down to a tight ±3.5° corridor.
    const scopedPrism = s.def.lance?.scope === true && (this.self ? this.aiming : b.scoped);
    const fanAngles = scopedPrism ? PRISM.scopedAngles : PRISM.angles;
    const fanDip = scopedPrism ? PRISM.scopedDip : PRISM.dip;
    if (b.count === 1) {
      b.dirs[0].copy(aim);
    } else {
      this.fanRight.crossVectors(aim, UP);
      if (this.fanRight.lengthSq() < 1e-6) this.fanRight.set(1, 0, 0);
      else this.fanRight.normalize();
      this.fanUp.crossVectors(this.fanRight, aim).normalize();
      for (let i = 0; i < b.count; i++) {
        const a = fanAngles[i]!;
        b.dirs[i]!.copy(aim).multiplyScalar(Math.cos(a)).addScaledVector(this.fanRight, Math.sin(a));
        // The side beams dip a little: three beams level with the eye lie on one line on the firer's screen.
        if (a !== 0) b.dirs[i]!.addScaledVector(this.fanUp, -Math.tan(fanDip));
        b.dirs[i]!.normalize();
      }
    }
    const hurtNow = beamHurtRadius(b.t, b.duration, b.widthScale, b.radius);
    const beamTier: BeamTier = b.overcharged ? 'overbeam' : 'beam';
    for (let i = 0; i < b.count; i++) {
      const dir = b.dirs[i]!;
      const wall = c.physics.raycast(eye, dir, BEAM.range, CG.World);
      b.walls[i] = wall !== null;
      if (wall) {
        b.ends[i]!.copy(wall.point);
        b.normals[i]!.copy(wall.normal);
      } else {
        b.ends[i]!.copy(eye).addScaledVector(dir, BEAM.range);
      }
      // Every frame (60 Hz), sweep each active beam against flying/stuck plasma balls & giant orbs so fast balls never tunnel.
      const reach = eye.distanceTo(b.ends[i]!);
      this.checkCombo(eye, dir, reach + 1.5, hurtNow + CB.hitRadius, beamTier);
    }
    b.from.copy(this.muzzle());
    this.drawBeam(power);

    b.tickIn -= dt;
    let ticks = 0;
    while (b.tickIn <= 0 && ticks < 4) {
      b.tickIn += BEAM.tick;
      ticks++;
      this.beamTick(eye, power);
    }
    if (self) {
      // Trauma is a max and not a sum, so the beam holds it at a level the whole duration, a violent one.
      c.camera.addTrauma(b.trauma * power);
      c.player.velocity.x -= aim.x * b.push * dt;
      c.player.velocity.z -= aim.z * b.push * dt;
    } else {
      // A friend's beam is heard from their gun, wherever it swings to.
      this.beamLoop?.setPosition(b.from);
      this.rumble?.setPosition(b.from);
    }
    this.beamLoop?.setVolume(0.4 + 0.6 * power, 0.05);
    this.rumble?.setVolume((b.overcharged ? OVER_RUMBLE.volume : RUMBLE.volume) * power, 0.05);
    if (b.t >= b.duration) this.endBeam();
  }

  /** What the beam does each tick: every body near any active beam burns or vaporizes, and each end scorches and sparks. */
  private beamTick(eye: THREE.Vector3, power: number): void {
    const c = this.ctx;
    const b = this.beamState;
    const { fx } = c;
    const sparkCol = b.overcharged ? OVER_BOLT : 0xbfeeff;
    const wallSparkCol = b.overcharged ? 0xffd0ff : 0xd8f4ff;
    const ringCol = b.overcharged ? OVER_RING : RING;
    const lightCol = b.overcharged ? OVER_FLASH : 0x8fd8ff;
    const girth = beamGirth(b.t, b.duration) * b.widthScale;
    // What it hurts is what it draws: half the core's width (`beamHurtRadius`).
    const hurt = beamHurtRadius(b.t, b.duration, b.widthScale, b.radius);
    let struck = 0;
    this.tickedIds.clear();

    for (let bi = 0; bi < b.count; bi++) {
      const dir = b.dirs[bi]!;
      const at = b.ends[bi]!;
      const normal = b.normals[bi]!;
      const scorched = b.scorched[bi]!;
      const reach = eye.distanceTo(at);
      const mid = this.near.lerpVectors(eye, at, 0.5);
      const n = c.enemies.query(mid, reach / 2 + 3 + hurt, this.list);
      for (let i = 0; i < n; i++) {
        const e = this.list[i]!;
        if (!e.alive || this.tickedIds.has(e.uid) || !this.touches(e, eye, dir, reach, hurt)) continue;
        this.tickedIds.add(e.uid);
        // Filled for each: a kill can set off a tank, and that blast fills the same scratch.
        const o = this.combat.strikeOptions('fire', DEF.id);
        o.force = BURN_FORCE;
        o.severMult = b.overcharged ? 2.2 : 1.5;
        o.quiet = true;
        o.pierces = true;
        o.vaporize = true;
        o.shieldMode = 'lanceFull';
        const res = this.combat.strike(e, this.far, UP, dir, undefined, 'chest', b.damage, o);
        struck++;
        // A friend's beam sets nobody alight here: whether he burns is the host's word.
        if (this.self && !res.killed && e.alive) c.enemies.afflict(e, 'burn', BEAM.burn);
        fx.sparks(this.far, UP, b.overcharged ? 8 : 5, sparkCol);
        fx.embers(this.far, b.overcharged ? 5 : 3, 0.6);
      }
      this.list.length = 0;

      // The air boils along it, nearest first (center beam, or sole beam).
      const len = b.from.distanceTo(at);
      if (bi === 0 || b.count === 1) {
        for (const k of [0.12, 0.45]) if (len * k > 2) fx.heatShimmer(this.v.lerpVectors(b.from, at, k), 1.4 + len * k * 0.03, 0.2);
      }
      if (b.walls[bi]) {
        fx.sparks(at, normal, b.count > 1 ? 10 : b.overcharged ? 26 : 18, wallSparkCol);
        fx.embers(at, b.count > 1 ? 3 : b.overcharged ? 10 : 6, 1.4);
        fx.heatShimmer(at, b.overcharged ? 3.8 : 2.6, 0.25);
        if (Math.random() < (b.count > 1 ? 0.35 : 0.5)) fx.ring(at, normal, ringCol, 3.2 * girth);
        c.render.lights.flash(at, lightCol, (b.overcharged ? 38 : 26) * power, b.overcharged ? 22 : 16, 0.08);
        if (scorched.distanceToSquared(at) > 0.45 * 0.45) {
          scorched.copy(at);
          c.render.decals.add('scorch', at, normal, b.overcharged ? 3.8 : 2.6, rand(0, TAU));
          c.render.decals.add('crack', at, normal, b.overcharged ? 1.6 : 1.1, rand(0, TAU));
        }
        c.physics.radialImpulse(at, b.overcharged ? 4.0 : 2.5, b.overcharged ? 12 : 6);
      }
      // Energy crackling along it, out to its end, thicker while the beam is.
      if (reach > CRACKLE_FROM + 1) {
        const arcs = b.count > 1 ? 1 : b.overcharged ? 4 : 3;
        for (let i = 0; i < arcs; i++) {
          this.v.lerpVectors(b.from, at, rand(CRACKLE_FROM / reach, 1));
          this.w.copy(this.v).add(randomUnit(this.far).multiplyScalar(rand(0.6, 1.6) * girth));
          fx.arc(this.v, this.w, i === 0 ? 0xffffff : sparkCol, 0.09, 0.03 * girth);
        }
      }
      this.checkCombo(eye, dir, reach + 1.5, hurt + CB.hitRadius, b.overcharged ? 'overbeam' : 'beam');
    }

    if (struck > 0 && this.self) c.hud.hitMarker('body');
    // The gun bucks in the hands every tick: up, and either way, on top of the held shake.
    if (this.self) {
      const k = b.overcharged ? 1.45 : 1;
      c.camera.kick(rand(0.006, 0.014) * power * k, rand(-0.008, 0.008) * power * k, rand(-0.01, 0.01) * power * k);
      c.render.post.chromatic((b.overcharged ? 0.38 : 0.25) * power, 0.08);
    }
  }

  /**
   * Checks whether the beam segment `[origin, origin + dir * reach]` strikes any flying or latched plasma ball (regular or
   * giant, yours or a teammate's). In co-op only the host decides combos; guests receive the authoritative `lanceCombo*` boom.
   */
  private checkCombo(origin: THREE.Vector3, dir: THREE.Vector3, reach: number, radius: number, beamTier: BeamTier): void {
    if (isGuest(this.ctx) || reach <= 0) return;
    const projs = this.combat.projectiles;
    // Regular (and Sticky/Arc/Implosion) plasma balls in flight or latched (local or teammates' cosmetic copies on host).
    while (projs.comboPlasma(origin, dir, reach, radius, this.comboAt, this.comboInfo)) {
      this.triggerCombo(this.comboAt, this.comboInfo.variant, beamTier, 'tap');
    }
    // Giant & Overcharged Giant plasma balls in flight or latched (yours or any teammate's, including Prism 3-orb volleys).
    for (const lance of ACTIVE_GIANTS) {
      if (lance.ctx !== this.ctx) continue;
      for (let i = 0; i < lance.giants.length; i++) {
        const g = lance.giants[i]!;
        if (!g.active) continue;
        const giantR = radius + g.size * CB.giantHitMult;
        const giantR2 = giantR * giantR;
        let matched = false;
        for (let s = 0; s < 3; s++) {
          if (s === 0) this.v.copy(g.at);
          else if (s === 1) this.v.copy(g.prevAt);
          else this.v.lerpVectors(g.prevAt, g.at, 0.5);
          this.w.subVectors(this.v, origin);
          const t = this.w.dot(dir);
          if (t < 0 || t > reach) continue;
          if (this.w.lengthSq() - t * t <= giantR2) { matched = true; break; }
        }
        if (!matched) continue;
        const variant = g.variant;
        const ballTier: BallTier = g.overcharged ? 'overgiant' : 'giant';
        this.comboAt.copy(g.at);
        lance.clearGiantAt(i);
        this.triggerCombo(this.comboAt, variant, beamTier, ballTier);
      }
    }
  }

  /** Selects the scaling tier for a Beam × Plasma Ball combo from the beam tier and ball charge tier. */
  private comboTier(beamTier: BeamTier, ballTier: BallTier) {
    if (beamTier === 'overbeam' && ballTier === 'overgiant') return CB.tiers.overBoth;
    if ((beamTier === 'overbeam' && ballTier === 'giant') || (beamTier === 'beam' && ballTier === 'overgiant')) return CB.tiers.overGiant;
    if (beamTier === 'overbeam' || ballTier === 'overgiant') return CB.tiers.overSingle;
    if (beamTier === 'beam' && ballTier === 'giant') return CB.tiers.giantBeam;
    if (beamTier === 'rail' && ballTier === 'giant') return CB.tiers.giantRail;
    if (beamTier === 'beam') return CB.tiers.tapBeam;
    return CB.tiers.tapRail;
  }

  /**
   * Detonates a Beam × Plasma Ball midair combo authoritatively (damage + broadcast boom on host/solo) with its variant's
   * distinct special explosion:
   * - `plain`: Plasma Supernova (massive cyan-teal-white or magenta-white nova)
   * - `sticky`: Sticky Cluster Shatter (emerald-mint nova + radial spray of sticky plasma sub-orbs)
   * - `arc`: Arc Lightning Storm (electric white-cyan shockburst + hovering lightning supercell)
   * - `implosion`: Super-Singularity (room-wide violet-indigo gravity vortex + crushing ticks + violet-white collapse nova)
   */
  private triggerCombo(at: THREE.Vector3, variant: LanceComboVariant, beamTier: BeamTier, ballTier: BallTier): void {
    const combat = this.combat;
    const tier = this.comboTier(beamTier, ballTier);
    const dmgMult = this.host.modifiers.damage;
    const baseRadius = COMBO.radius * tier.radius;
    const baseDamage = COMBO.damage * tier.damage * dmgMult;
    const prevWatch = combat.watching;
    const remoteOwner = prevWatch > 0;
    // On the host, a guest's beam runs via Watcher under `combat.watching > 0`. Temporarily clear watching so the
    // host-authoritative combo blast deals real damage and broadcasts the `lanceCombo*` boom to every guest.
    combat.watching = 0;
    try {
      if (variant === 'implosion') {
        const ci = CB.implosion;
        const pullTime = tier.over ? ci.pullTimeOver : ballTier !== 'tap' ? ci.pullTimeCharged : ci.pullTime;
        const pullRadius = ci.pullRadius * tier.radius;
        const popRadius = baseRadius * ci.popRadiusMult;
        const popDamage = baseDamage * ci.popDamageMult;
        // Broadcast singularity start now so co-op guests run the matching cosmetic pull + collapse nova on cue.
        this.ctx.coop?.world?.boom?.(at, 'lanceComboImplosion', popRadius, tier.scale);
        this.ctx.audio.play('lance_combo', { position: at });
        combat.projectiles.implosions.spawnEx(at, null, {
          pullTime, pullRadius, enemySpeed: ci.enemySpeed, bodyWake: ci.bodyWake, bodyPull: ci.bodyPull,
          popRadius, popDamage, popImpulse: ci.popImpulse, lift: 0, cosmetic: false,
          superCombo: true, overcharged: tier.over, mirrored: true, noSelfBlast: remoteOwner, fxScale: tier.scale,
        });
      } else {
        const kind: ExplosionKind = variant === 'sticky' ? 'lanceComboSticky' : variant === 'arc' ? 'lanceComboArc' : 'lanceCombo';
        const rMult = variant === 'sticky' ? CB.sticky.radiusMult : variant === 'arc' ? CB.arc.radiusMult : 1;
        const dMult = variant === 'sticky' ? CB.sticky.damageMult : variant === 'arc' ? CB.arc.damageMult : 1;
        const radius = baseRadius * rMult;
        this.comboBlast.kind = kind;
        this.comboBlast.radius = radius;
        this.comboBlast.damage = baseDamage * dMult;
        this.comboBlast.scale = tier.scale;
        this.comboBlast.mirrored = undefined;
        this.comboBlast.selfDamage = remoteOwner ? 0 : COMBO.selfDamage;
        this.comboBlast.playerPush = remoteOwner ? 0 : COMBO.playerPush;
        combat.explode(at, this.comboBlast);
        lanceComboFx(this.ctx, at, radius, variant, tier.over);

        if (variant === 'sticky') {
          spawnLanceStickyScatter(combat.projectiles, at, tier.over, ballTier !== 'tap', dmgMult, false, remoteOwner);
        } else if (variant === 'arc') {
          const ac = CB.arc;
          const stormR = ac.stormRadius * tier.radius;
          const dur = tier.over ? ac.stormDurationOver : ballTier !== 'tap' ? ac.stormDurationCharged : ac.stormDuration;
          const maxT = tier.over ? ac.maxTargetsOver : ballTier !== 'tap' ? ac.maxTargetsCharged : ac.maxTargets;
          const boltDmg = ac.boltDamage * tier.damage * dmgMult;
          combat.projectiles.arcStorms.spawn(at, stormR, dur, boltDmg, maxT, false, tier.over);
        }
      }
    } finally {
      combat.watching = prevWatch;
    }
    this.fired.combos++;
    if (!this.ctx.coop) {
      const close = clamp(1 - at.distanceTo(this.ctx.player.position) / (baseRadius * 4.5));
      if (close > 0.05) this.ctx.time.hitStop(0.065 * close);
    }
  }


  /**
   * True when the body stands within `radius` of the line, plus its own 0.35 m: the body is its upright axis from 0.3 m off
   * the floor to the top of its head, and the line is tested against the nearest point of it (a level beam through his
   * middle is as close as its sideways distance, where three points on him had it further off). A body whose nearest
   * point is behind the eye or past the line's end (a wall) is not touched. `far` is left at that point on the line.
   */
  private touches(e: EnemyInstance, eye: THREE.Vector3, dir: THREE.Vector3, reach: number, radius: number = BEAM.radius): boolean {
    const top = e.char ? e.char.rig.height : 1.8;
    const room = radius + 0.35;
    const h = top - 0.3;
    const px = e.position.x - eye.x;
    const py = e.position.y + 0.3 - eye.y;
    const pz = e.position.z - eye.z;
    // The nearest points of the line and the axis, then each held to its own length.
    const b = dir.y;
    const dw = -(px * dir.x + py * dir.y + pz * dir.z);
    const ew = -py;
    const denom = 1 - b * b;
    let y = denom > 1e-6 ? clamp((ew - b * dw) / denom, 0, h) : h * 0.5;
    let along = px * dir.x + (py + y) * dir.y + pz * dir.z;
    y = clamp(eye.y + dir.y * along - (e.position.y + 0.3), 0, h);
    along = px * dir.x + (py + y) * dir.y + pz * dir.z;
    if (along < 0 || along > reach) return false;
    this.w.set(px, py + y, pz).addScaledVector(dir, -along);
    if (this.w.lengthSq() > room * room) return false;
    this.far.copy(eye).addScaledVector(dir, along);
    return true;
  }

  private endBeam(): void {
    const b = this.beamState;
    if (!b.active) return;
    b.active = false;
    // Whatever was owed is paid, so a beam let go of early costs what a whole one does.
    if (b.slot && b.paid < b.cost) this.host.consume(b.slot, b.cost - b.paid);
    b.slot = null;
    this.beamPower = 0;
    if (this.self) {
      LANCE_LOOK.beam = 0;
      if (!this.charging && this.storedShot !== 'overbeam' && this.storedShot !== 'overgiant') LANCE_LOOK.overcharge = 0;
      // Co-op: the others' copy of it ends with it.
      this.ctx.events.emit('weapon:loop', LOOP_BEAM_OFF);
    }
    if (this.look) {
      this.look.charge.visible = false;
      for (const r of this.look.beams) r.column.visible = r.sheath.visible = r.shell.visible = r.bloom.visible = false;
    }
    this.beamLoop?.stop(0.12);
    this.beamLoop = null;
    this.rumble?.stop(0.4);
    this.rumble = null;
    this.say('railgun_beam');
  }

  /**
   * Each active beam is two ribbons turned to the eye about the line, a white-hot core in a wide sheath, plus a swirling
   * outer tube and wall bloom. Prism Splitter renders all 3 beams in its deterministic fan; Overcharge scales girth up to
   * orbital scale.
   */
  private drawBeam(power: number): void {
    const look = this.look!;
    const b = this.beamState;
    const time = this.ctx.time.elapsed;
    const flicker = 1 + Math.sin(time * 61) * 0.08 + Math.sin(time * 23) * 0.05;
    const girth = beamGirth(b.t, b.duration) * b.widthScale;
    const viewerEye = this.ctx.player.eye;
    const taper = b.count > 1 ? PRISM_TAPER : TAPER;

    for (let i = 0; i < b.count; i++) {
      const rig = look.beams[i]!;
      const to = b.ends[i]!;
      const wallNormal = b.normals[i]!;
      // A Prism's beams leave the splitter a hand's width apart (`PRISM.spread`), so they are three from the first metre.
      const from = this.beamFrom.copy(b.from);
      if (b.count > 1) from.addScaledVector(this.fanRight, Math.sign(PRISM.angles[i]!) * PRISM.spread);
      const len = Math.max(0.1, from.distanceTo(to));
      const dir = this.v.subVectors(to, from).divideScalar(len);
      // Across the line, square to the eye from the middle of it: the eye of whoever is looking, which is this screen's player.
      const side = this.w.copy(from).lerp(to, 0.5).sub(viewerEye).cross(dir);
      if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
      side.normalize();
      const normal = this.near.crossVectors(side, dir);
      BASIS.makeBasis(side, dir, normal);
      for (const [mesh, mat, width] of [
        [rig.column, rig.colMat, BEAM.width],
        [rig.sheath, rig.sheathMat, BEAM.sheath],
      ] as const) {
        mat.uniforms.uTime!.value = time;
        mat.uniforms.uPower!.value = power;
        mat.uniforms.uLen!.value = len;
        mat.uniforms.uTaper!.value = taper.length;
        mat.uniforms.uMin!.value = taper.min;
        mat.uniforms.uFade!.value = taper.fade;
        mesh.position.copy(from);
        mesh.quaternion.setFromRotationMatrix(BASIS);
        mesh.scale.set(width * 2 * flicker * girth, len, 1);
      }
      // The shell is round the line, so it needs no turning to the eye; its seam twists with the swirl.
      const shell = rig.shell;
      rig.shellMat.uniforms.uTime!.value = time;
      rig.shellMat.uniforms.uPower!.value = power;
      rig.shellMat.uniforms.uLen!.value = len;
      rig.shellMat.uniforms.uTaper!.value = taper.length;
      rig.shellMat.uniforms.uMin!.value = taper.min;
      rig.shellMat.uniforms.uFade!.value = taper.fade;
      shell.position.copy(from);
      shell.quaternion.setFromUnitVectors(UP, dir);
      const r = BEAM.width * SHELL_WIDTH * girth * (1 + Math.sin(time * 41) * 0.05);
      shell.scale.set(r, len, r);
      rig.bloom.visible = b.walls[i]!;
      rig.bloom.position.copy(to).addScaledVector(wallNormal, 0.3);
      rig.bloom.scale.setScalar(BLOOM_RADIUS * girth * (1 + Math.sin(time * 29) * 0.12));
    }

    look.glowMat.uniforms.uTime!.value = time;
    look.glowMat.uniforms.uPower!.value = power;
    look.charge.position.copy(b.from);
    const orbScale = ORB_RADIUS * (0.7 + 0.3 * beamGirth(b.t, b.duration) / BEAM.thick) * (b.overcharged ? 1.45 : 1) * flicker;
    look.charge.scale.setScalar(orbScale);
  }

  /**
   * Built the first time the gun charges, and drawn at nothing while it does, so the programs are compiled before the first
   * shot and not on its frame. Pools 3 beam rigs for `lancePrism`.
   */
  private ensureLook(): void {
    if (this.look) return;
    // The combo's light too: its programs compile now, while the gun charges, not on the combo's frame.
    warmNova(this.ctx);
    const { scene } = this.ctx.render;
    const ribbon = (core: string, rim: string, coreGain: number, rimGain: number): THREE.ShaderMaterial => new THREE.ShaderMaterial({
      vertexShader: RIBBON_VERT, fragmentShader: RIBBON_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, toneMapped: false, fog: false,
      uniforms: {
        uCore: { value: new THREE.Color(core).multiplyScalar(coreGain) }, uRim: { value: new THREE.Color(rim).multiplyScalar(rimGain) },
        uTime: { value: 0 }, uPower: { value: 0 }, uLen: { value: 1 }, uTaper: { value: TAPER.length }, uMin: { value: TAPER.min }, uFade: { value: TAPER.fade },
      },
    });
    const makeShellMat = (): THREE.ShaderMaterial => new THREE.ShaderMaterial({
      vertexShader: SHELL_VERT, fragmentShader: SHELL_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide, toneMapped: false, fog: false,
      uniforms: {
        uCore: { value: new THREE.Color('#e8f6ff').multiplyScalar(2.5) }, uRim: { value: new THREE.Color('#3f8dff').multiplyScalar(3) },
        uTime: { value: 0 }, uPower: { value: 0 }, uLen: { value: 1 }, uTaper: { value: TAPER.length }, uMin: { value: TAPER.min }, uFade: { value: TAPER.fade },
      },
    });
    const strip = bunched(new THREE.PlaneGeometry(0.5, 1, 1, 24).translate(0, 0.5, 0));
    const tube = bunched(new THREE.CylinderGeometry(1, 1, 1, 24, 32, true).translate(0, 0.5, 0));
    const glowMat = new THREE.ShaderMaterial({
      // The player's own orb is never behind anything. A friend's can be round a corner, and must not shine through the wall.
      vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, transparent: true, depthWrite: false, depthTest: !this.self,
      blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
      uniforms: {
        uCore: { value: new THREE.Color('#ffffff').multiplyScalar(8) }, uRim: { value: new THREE.Color('#4aa8ff').multiplyScalar(4) },
        uTime: { value: 0 }, uPower: { value: 0 },
      },
    });
    const ball = new THREE.IcosahedronGeometry(1, 3);
    const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.frustumCulled = false;
      m.visible = false;
      scene.add(m);
      return m;
    };
    const makeRig = (): BeamRig => {
      const colMat = ribbon('#f4fbff', '#5ab4ff', 22, 9);
      const sheathMat = ribbon('#9fd8ff', '#2f7bff', 0, 4.5);
      const shellMat = makeShellMat();
      return {
        column: mesh(strip, colMat),
        sheath: mesh(strip, sheathMat),
        shell: mesh(tube, shellMat),
        bloom: mesh(ball, glowMat),
        colMat,
        sheathMat,
        shellMat,
      };
    };
    const makeGiantRig = (): GiantRig => {
      // The Orbital's own shader on a sphere is a glowing orb. Each slot gets its own colour objects for mod/overcharge tinting.
      const mat = orbitalMaterials().column;
      mat.uniforms.uRim!.value = new THREE.Color('#2dff7a').multiplyScalar(3);
      mat.uniforms.uCore!.value = new THREE.Color('#f0fff4').multiplyScalar(6);
      return { orb: mesh(ball, mat), halo: mesh(ball, mat), mat };
    };
    const giants: GiantRig[] = [];
    for (let i = 0; i < MAX_GIANTS; i++) giants.push(makeGiantRig());
    this.look = {
      beams: [makeRig(), makeRig(), makeRig()],
      charge: mesh(ball, glowMat),
      giants,
      glowMat,
      strip,
      tube,
      ball,
    };
  }

  /** While charging: everything the shots draw, drawn at nothing, so its programs are ready. */
  private warm(on: boolean): void {
    const look = this.look;
    if (!look || this.beamState.active || this.giantCount > 0) return;
    const r0 = look.beams[0];
    const g0 = look.giants[0]!;
    for (const m of [r0.column, r0.sheath, r0.shell, look.charge, g0.orb, g0.halo]) {
      m.visible = on;
      if (!on) continue;
      m.position.copy(this.ctx.player.eye);
      m.scale.setScalar(1e-4);
    }
    g0.mat.uniforms.uPower!.value = 0;
    r0.colMat.uniforms.uPower!.value = 0;
    r0.sheathMat.uniforms.uPower!.value = 0;
    r0.shellMat.uniforms.uPower!.value = 0;
    look.glowMat.uniforms.uPower!.value = 0;
  }

  // -------------------------------------------------------------------------------------------
  // The giant ball (pooled up to MAX_GIANTS for Prism 3-orb volleys, Sticky Giant, Arc Giant, Implosion Giant, Overgiant)
  // -------------------------------------------------------------------------------------------

  private giantTint(rig: GiantRig, variant: LanceComboVariant, overcharged: boolean): void {
    const rim = rig.mat.uniforms.uRim!.value as THREE.Color;
    const core = rig.mat.uniforms.uCore!.value as THREE.Color;
    if (overcharged) {
      if (variant === 'implosion') {
        rim.set('#e84dff').multiplyScalar(4.2);
        core.set('#fff0ff').multiplyScalar(8.5);
      } else if (variant === 'arc') {
        rim.set('#c468ff').multiplyScalar(4.0);
        core.set('#e8ffff').multiplyScalar(8.5);
      } else if (variant === 'sticky') {
        rim.set('#6effa8').multiplyScalar(4.0);
        core.set('#ffe8ff').multiplyScalar(8.0);
      } else {
        rim.set('#e84dff').multiplyScalar(4.0);
        core.set('#ffffff').multiplyScalar(8.5);
      }
    } else if (variant === 'implosion') {
      rim.set('#a858ff').multiplyScalar(3.6);
      core.set('#f4e8ff').multiplyScalar(7.0);
    } else if (variant === 'arc') {
      rim.set('#44e8ff').multiplyScalar(3.5);
      core.set('#f4ffff').multiplyScalar(7.2);
    } else if (variant === 'sticky') {
      rim.set('#2eff8a').multiplyScalar(3.4);
      core.set('#ecfff2').multiplyScalar(6.5);
    } else {
      rim.set('#2dff7a').multiplyScalar(3.0);
      core.set('#f0fff4').multiplyScalar(6.0);
    }
  }

  private giantColor(variant: LanceComboVariant, overcharged: boolean): number {
    if (overcharged) return OVER_RING;
    if (variant === 'implosion') return IMP_VIOLET;
    if (variant === 'arc') return ARC_CYAN;
    return GREEN;
  }

  private allocGiantSlot(): number {
    for (let i = 0; i < this.giants.length; i++) if (!this.giants[i]!.active) return i;
    let oldest = 0;
    for (let i = 1; i < this.giants.length; i++) if (this.giants[i]!.age > this.giants[oldest]!.age) oldest = i;
    this.detonateGiant(oldest, null);
    return oldest;
  }

  private fireGiant(s: LanceSlot, overcharged = false, replayAimed = false): void {
    const c = this.ctx;
    const h = this.host;
    const prism = s.def.lance?.prism === true;
    const rapidScale = s.def.lance?.rapid ? RAPID.recoverScale : 1;
    const ballMod = s.def.lance?.ball;
    const variant: LanceComboVariant = ballMod ?? 'plain';
    const sticky = ballMod === 'sticky';
    const scopedPrism = s.def.lance?.scope === true && (this.self ? this.aiming : replayAimed);

    h.consume(s, overcharged ? OC.giantCost : GIANT.cost);
    h.feedback(overcharged ? OVERGIANT_DEF : GIANT_DEF, 1, overcharged ? 'overgiant' : 'giant');
    this.fired.giants++;
    if (overcharged) this.fired.overgiants++;
    s.cooldown = (overcharged ? GIANT.recover * 1.15 : GIANT.recover) * rapidScale;

    this.ensureLook();
    this.warm(false);
    const look = this.look!;

    const aim = this.aim;
    const muzzle = this.muzzle();
    const angles = prism ? (scopedPrism ? PRISM.scopedGiantAngles : PRISM.giantAngles) : [0];
    this.fanRight.crossVectors(aim, UP);
    if (this.fanRight.lengthSq() < 1e-6) this.fanRight.set(1, 0, 0);
    else this.fanRight.normalize();

    const size = (overcharged ? OC.giantSize : GIANT.size) * (prism ? PRISM.giantSizeScale : 1);
    const speed = overcharged ? OC.giantSpeed : GIANT.speed;
    const blast = (overcharged ? OC.giantBlast : GIANT.blast) * (prism ? PRISM.giantBlastScale : 1);
    let damage = (overcharged ? OC.giantDamage : GIANT.damage) * (prism ? PRISM.giantDamageScale : 1) * h.modifiers.damage;
    if (sticky) damage *= ST.giantDamageMult;

    let firstAt: THREE.Vector3 | null = null;
    for (let k = 0; k < angles.length; k++) {
      const a = angles[k]!;
      const idx = this.allocGiantSlot();
      const g = this.giants[idx]!;
      g.active = true;
      g.age = 0;
      g.damage = damage;
      g.blast = blast;
      g.size = size;
      g.speed = speed;
      g.overcharged = overcharged;
      g.variant = variant;
      g.sticky = sticky;
      g.stuck = false;
      g.fuse = ST.giantFuse;
      g.stickEnemy = null;
      g.hasNormal = false;
      g.arcTick = 0;
      g.landBy = 0;
      g.dir.copy(aim).multiplyScalar(Math.cos(a)).addScaledVector(this.fanRight, Math.sin(a)).normalize();
      g.at.copy(muzzle).addScaledVector(g.dir, size * 0.6);
      if (angles.length > 1) g.at.addScaledVector(this.fanRight, Math.sign(a) * PRISM.spread);
      g.prevAt.copy(g.at);
      const rig = look.giants[idx]!;
      this.giantTint(rig, variant, overcharged);
      rig.orb.visible = rig.halo.visible = true;
      this.drawGiantAt(idx);
      if (!firstAt) firstAt = g.at;
    }
    ACTIVE_GIANTS.add(this);
    if (!this.giantLoop && firstAt) {
      AT.position = firstAt;
      this.giantLoop = c.audio.startLoop?.('lance_giant_loop', AT) ?? null;
    }
    if (this.self) {
      const col = this.giantColor(variant, overcharged);
      c.render.post.flash(col, overcharged ? 0.38 : 0.25, overcharged ? 0.22 : 0.15);
      c.render.post.chromatic(overcharged ? 0.95 : 0.6, overcharged ? 0.3 : 0.25);
      c.camera.addTrauma(overcharged ? 0.48 : 0.3);
      const push = T.push * (overcharged ? 1.35 : 1);
      c.player.velocity.x -= aim.x * push;
      c.player.velocity.z -= aim.z * push;
    }
  }

  /** Steps every active giant orb (flight, Arc zaps, Sticky latch/fuse, wall/body hit, and visuals). */
  private stepGiants(dt: number): void {
    const c = this.ctx;
    let soundPos: THREE.Vector3 | null = null;
    for (let i = 0; i < this.giants.length; i++) {
      const g = this.giants[i]!;
      if (!g.active) continue;
      g.age += dt;
      g.prevAt.copy(g.at);
      const r = g.size / 2;

      // Arc Giant: emits heavy lightning bolts at nearby enemies as it drifts through the room.
      if (g.variant === 'arc' && dt > 0) {
        g.arcTick -= dt;
        if (g.arcTick <= 0) {
          g.arcTick = AR.giantTick;
          this.giantArcPulse(g);
        }
      }

      // Sticky Giant latched onto a surface or living enemy: counts down its fuse while staying shootable for a beam combo!
      if (g.stuck) {
        if (g.stickEnemy) {
          if (g.stickEnemy.alive) g.at.copy(g.stickEnemy.center).add(g.stickOffset);
          else g.stickEnemy = null;
        }
        g.fuse -= dt;
        if (g.fuse <= 0) {
          this.detonateGiant(i, g.hasNormal ? g.stickNormal : null, g.stickEnemy);
          continue;
        }
        this.drawGiantAt(i);
        if (Math.random() < 0.45) {
          randomUnit(this.v).multiplyScalar(rand(r * 1.1, r * 2.4)).add(g.at);
          c.fx.arc(g.at, this.v, g.overcharged ? OVER_BOLT : STICKY_MINT, 0.08, 0.03);
        }
        if (!soundPos) soundPos = g.at;
        continue;
      }

      // A friend's ball has met a wall, or run out its time, on their screen: hang briefly for their authoritative `land`.
      if (g.landBy > 0) {
        g.landBy -= c.time.realDt;
        if (g.landBy <= 0) this.detonateGiant(i, null);
        else this.drawGiantAt(i);
        if (g.active && !soundPos) soundPos = g.at;
        continue;
      }

      const move = g.speed * dt;
      const wall = c.physics.raycast(g.at, g.dir, move + r, CG.World);
      // A friend's Sticky Giant latches onto bodies here too (where it goes, not what it does), so its copy sits where the host's
      // beams can still set it off; whether it hurt anyone is the shooter's word.
      const body = this.self || g.sticky ? c.enemies.raycast(g.at, g.dir, move + r) : null;
      if (wall && (!body || wall.distance <= body.distance)) {
        g.at.addScaledVector(g.dir, Math.max(0, wall.distance - r * 0.5));
        if (g.sticky) {
          this.latchGiant(g, null, wall.normal);
          this.drawGiantAt(i);
          if (!soundPos) soundPos = g.at;
        } else if (this.self) {
          this.detonateGiant(i, wall.normal);
        } else {
          g.landBy = LAND_WAIT;
        }
        continue;
      }
      if (body) {
        g.at.copy(body.point);
        if (g.sticky) {
          this.latchGiant(g, body.enemy, null);
          this.drawGiantAt(i);
          if (!soundPos) soundPos = g.at;
        } else {
          this.detonateGiant(i, null, body.enemy);
        }
        continue;
      }
      g.at.addScaledVector(g.dir, move);
      let touchEnemy: EnemyInstance | null = null;
      if (this.self || g.sticky) {
        const n = c.enemies.query(g.at, r + 1.2, this.list);
        for (let j = 0; j < n && !touchEnemy; j++) {
          const e = this.list[j]!;
          if (e.alive && e.center.distanceTo(g.at) < r + 0.6) touchEnemy = e;
        }
        this.list.length = 0;
      }
      if (touchEnemy) {
        if (g.sticky) {
          this.latchGiant(g, touchEnemy, null);
          this.drawGiantAt(i);
          if (!soundPos) soundPos = g.at;
          continue;
        }
        this.detonateGiant(i, null, touchEnemy);
        continue;
      }
      if (g.age >= GIANT.life) {
        if (this.self) this.detonateGiant(i, null);
        else g.landBy = LAND_WAIT;
        continue;
      }
      this.drawGiantAt(i);
      const { fx } = c;
      const col = this.giantColor(g.variant, g.overcharged);
      if (Math.random() < 0.6) {
        randomUnit(this.v).multiplyScalar(rand(r * 1.2, r * 3)).add(g.at);
        fx.arc(g.at, this.v, Math.random() < 0.5 ? col : BOLT, 0.09, g.overcharged ? 0.045 : 0.03);
      }
      fx.sparks(g.at, g.dir, 2, col);
      c.render.lights.flash(g.at, col, g.overcharged ? 15 : 10, g.overcharged ? 14 : 10, 0.06);
      if (!soundPos) soundPos = g.at;
    }
    if (soundPos) this.giantLoop?.setPosition(soundPos);
  }

  /** Sticky Giant latches onto a wall or enemy and arms its focused fuse (remains shootable for Sticky Cluster Shatter). */
  private latchGiant(g: Giant, enemy: EnemyInstance | null, normal: THREE.Vector3 | null): void {
    g.stuck = true;
    // A friend's copy waits for their game to say where it went off (`land`) and only pops by itself if that never comes.
    g.fuse = ST.giantFuse + (this.self ? 0 : LAND_WAIT);
    g.stickEnemy = enemy;
    if (enemy) g.stickOffset.subVectors(g.at, enemy.center);
    if (normal) {
      g.stickNormal.copy(normal);
      g.hasNormal = true;
    } else {
      g.hasNormal = false;
    }
    this.ctx.audio.play('lance_plasma', { position: g.at, volume: 0.72, pitch: 1.15 });
    this.ctx.fx.sparks(g.at, normal ?? UP, 10, STICKY_MINT);
  }

  /** Arc Giant lightning pulse: zaps up to `AR.giantMaxTargets` living enemies within `AR.giantRadius` (wall-checked). */
  private giantArcPulse(g: Giant): void {
    const c = this.ctx;
    const radius = AR.giantRadius * (g.overcharged ? 1.22 : 1);
    const dmg = AR.giantDamage * (g.overcharged ? 1.35 : 1) * this.host.modifiers.damage;
    const n = c.enemies.query(g.at, radius, this.list) || 0;
    let zapped = 0;
    for (let j = 0; j < n && zapped < AR.giantMaxTargets; j++) {
      const e = this.list[j]!;
      if (!e.alive) continue;
      this.far.copy(e.center);
      this.w.subVectors(this.far, g.at);
      const dist = this.w.length();
      if (dist > 0.2) {
        this.w.divideScalar(dist);
        const wall = c.physics.raycast(g.at, this.w, dist - 0.15, CG.World);
        if (wall) continue;
      }
      zapped++;
      c.fx.arc(g.at, this.far, g.overcharged ? OVER_BOLT : ARC_CYAN, 0.13, g.overcharged ? 0.055 : 0.042);
      c.fx.sparks(this.far, UP, 5, ARC_CYAN);
      if (this.self) {
        const o = this.combat.strikeOptions('fire', DEF.id);
        o.force = 18;
        o.severMult = 0.6;
        o.quiet = true;
        this.combat.strike(e, this.far, UP, this.w, undefined, 'chest', dmg, o);
      }
    }
    this.list.length = 0;
    if (zapped > 0) {
      c.audio.play('lance_arc', { position: g.at, pitch: rand(0.85, 1.05), volume: 0.72 });
      if (this.self) c.hud.hitMarker('body');
    }
  }

  private drawGiantAt(index: number): void {
    const look = this.look;
    if (!look) return;
    const g = this.giants[index]!;
    const rig = look.giants[index]!;
    const time = this.ctx.time.elapsed;
    const pulse = g.stuck ? (1 + Math.sin(time * 52) * 0.14) : (1 + Math.sin(time * 37) * 0.06);
    const r = (g.size / 2) * Math.min(1, 0.3 + g.age * 6);
    rig.mat.uniforms.uTime!.value = time;
    rig.mat.uniforms.uPower!.value = g.overcharged ? 1.35 : 1;
    rig.orb.position.copy(g.at);
    rig.orb.scale.setScalar(r * pulse);
    rig.orb.rotation.set(time * 3, time * 5, 0);
    rig.halo.position.copy(g.at);
    rig.halo.scale.setScalar(r * (1.8 + Math.sin(time * 19) * 0.15));
  }

  /** A giant ball ends: Implosion Giants open a big gravity singularity; others detonate in a massive plasma blast. */
  private detonateGiant(index: number, normal: THREE.Vector3 | null, directEnemy: EnemyInstance | null = null): void {
    const c = this.ctx;
    const g = this.giants[index]!;
    if (!g.active) return;
    const at = this.near.copy(g.at);
    const damage = g.damage;
    const blast = g.blast;
    const variant = g.variant;
    const overcharged = g.overcharged;
    const hitDir = this.w.copy(g.dir);
    if (g.stuck && directEnemy && directEnemy.alive) {
      hitDir.subVectors(directEnemy.center, at);
      if (hitDir.lengthSq() > 1e-4) hitDir.normalize();
      else hitDir.set(-Math.sin(directEnemy.yaw), 0, -Math.cos(directEnemy.yaw));
    }
    this.endGiantAt(index);
    // Full-charge Lance giant ball vaporizes a riot shield on direct contact before the nova blast lands.
    if (this.self && directEnemy && directEnemy.alive && (directEnemy as { shield?: boolean }).shield) {
      const o = this.combat.strikeOptions('fire', DEF.id);
      o.force = 0;
      o.quiet = true;
      o.pierces = true;
      o.vaporize = true;
      o.shieldMode = 'lanceFull';
      this.combat.strike(directEnemy, at, UP, hitDir, undefined, 'chest', 0.01, o);
    }
    if (this.self) {
      // Co-op: the others' copy of the ball goes off here, not where it has got to on their screens.
      LOOP_GIANT_OFF.at.copy(at);
      LOOP_GIANT_OFF.normal = normal;
      c.events.emit('weapon:loop', LOOP_GIANT_OFF);
      LOOP_GIANT_OFF.normal = null;
    }
    if (variant === 'implosion') {
      const mult = overcharged ? 1.2 : 1;
      this.combat.projectiles.implosions.spawnEx(at, normal, {
        pullTime: IM.giantPullTime,
        pullRadius: IM.giantPullRadius * mult,
        enemySpeed: IM.giantEnemySpeed,
        bodyWake: IM.giantBodyWake,
        bodyPull: IM.giantBodyPull,
        popRadius: Math.max(blast, IM.giantPopRadius * mult),
        popDamage: damage,
        popImpulse: IM.giantPopImpulse,
        lift: IM.lift,
        cosmetic: !this.self,
        overcharged,
        mirrored: true,
        fxScale: overcharged ? 2.4 : 2.0,
      });
      return;
    }
    const nova = this.nova;
    nova.radius = blast;
    nova.damage = damage;
    nova.scale = overcharged ? GIANT.scale * 1.35 : GIANT.scale;
    nova.normal = normal ?? undefined;
    this.combat.explode(at, nova);
    nova.normal = undefined;
    const { fx, render } = c;
    const col = this.giantColor(variant, overcharged);
    fx.ring(at, UP, col, blast * 2.2);
    fx.ring(at, UP, overcharged ? OVER_BOLT : 0xbfeeff, blast * 1.2);
    fx.ring(at, normal ?? UP, col, blast * 0.8);
    for (let i = 0; i < (overcharged ? 7 : 5); i++) {
      randomUnit(this.v).multiplyScalar(rand(0.3, 0.6) * blast).add(at);
      this.v.y = Math.max(this.v.y, at.y);
      fx.explosion(this.v, { radius: blast * 0.3, kind: 'plasmaBurst', scale: overcharged ? 1.45 : 1.2 });
    }
    fx.heatShimmer(at, blast, overcharged ? 1.15 : 0.9);
    fx.embers(at, overcharged ? 55 : 40, blast * 0.3);
    render.lights.flash(at, col, overcharged ? 55 : 40, blast * 3, 0.5);
    const close = clamp(1 - at.distanceTo(c.player.position) / (blast * 5));
    render.post.flash(col, 0.25 + 0.45 * close, 0.4);
    render.post.chromatic(1.2 * close + 0.2, 0.5);
    render.post.radialBlur(0.3 * close, 0.35);
    c.camera.addTrauma(0.2 + 0.6 * close);
    if (this.self && !c.coop) c.time.hitStop(0.05 * close);
    AT.position = at;
    c.audio.play('lance_nova', AT);
  }

  private endGiantAt(index: number): void {
    const g = this.giants[index]!;
    g.active = false;
    g.stuck = false;
    g.stickEnemy = null;
    g.landBy = 0;
    if (this.look) {
      const rig = this.look.giants[index]!;
      rig.orb.visible = rig.halo.visible = false;
    }
    if (this.giantCount === 0) {
      ACTIVE_GIANTS.delete(this);
      this.giantLoop?.stop(0.1);
      this.giantLoop = null;
    }
  }

  private endAllGiants(): void {
    for (let i = 0; i < this.giants.length; i++) {
      const g = this.giants[i]!;
      g.active = false;
      g.stuck = false;
      g.stickEnemy = null;
      g.landBy = 0;
      if (this.look) {
        const rig = this.look.giants[i]!;
        rig.orb.visible = rig.halo.visible = false;
      }
    }
    ACTIVE_GIANTS.delete(this);
    this.giantLoop?.stop(0.1);
    this.giantLoop = null;
  }
}
