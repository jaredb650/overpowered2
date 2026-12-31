import * as THREE from 'three';
import { Gore6 } from '../../core/gore6';
import { rand } from '../../core/math';
import type { MuzzleKind, MuzzleOptions, TracerKind } from '../../core/contracts';
import type { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import type { FlashLayer } from '../layers/flashes';
import { hot, type Rgb } from '../layers/shared';
import { SMOKE, SPARK } from '../palette';
import type { HeatSlugKind } from './heatSlug';
import { frameBlast } from './frameBlast';
import { augerTracer } from './augerTracer';
import { wake, wakeMuzzle } from './sabot';
import { DARTS, dart, isDartKind } from './dart';
import { PILEDRIVER_BRAKE } from '../../weapons/piledriver';
import { SUPERSONIC, isSupersonic, supersonic } from './supersonic';

interface MuzzleFx {
  color: Rgb;
  /** Flash envelope radius, in meters. */
  size: number;
  /** Flame petals along the barrel. */
  petals: number;
  petalLength: number;
  /** Seconds. Two frames at 60 fps by default: on, then gone. */
  life: number;
  light: THREE.ColorRepresentation;
  lightPower: number;
  lightRadius: number;
  /** Size of the wisp left at the muzzle, 0 for none. */
  wisp: number;
  sparks: number;
}

const FLASH = 0.03;

const MUZZLES: Record<MuzzleKind, MuzzleFx> = {
  smg: {
    color: hot(0xffb260, 2), size: 0.2, petals: 1, petalLength: 0.5, life: FLASH,
    light: 0xffd070, lightPower: 4, lightRadius: 7, wisp: 0.05, sparks: 0,
  },
  rifle: {
    color: hot(0xffac50, 2.2), size: 0.26, petals: 2, petalLength: 0.7, life: FLASH,
    light: 0xffc060, lightPower: 5, lightRadius: 9, wisp: 0.07, sparks: 0,
  },
  shotgun: {
    color: hot(0xffaa00, 2), size: 0.42, petals: 3, petalLength: 0.9, life: FLASH * 1.4,
    light: 0xffa850, lightPower: 8, lightRadius: 11, wisp: 0.18, sparks: 9,
  },
  rocket: {
    color: hot(0xff6600, 1.9), size: 0.5, petals: 2, petalLength: 1.1, life: 0.05,
    light: 0xff8840, lightPower: 8, lightRadius: 12, wisp: 0.34, sparks: 12,
  },
  autocannon: {
    color: hot(0xffaa00, 2.2), size: 0.86, petals: 3, petalLength: 2.45, life: 0.062,
    light: 0xffb050, lightPower: 13, lightRadius: 15, wisp: 0.3, sparks: 10,
  },
  plasma: {
    color: hot(0x33ddff, 2.2), size: 0.3, petals: 1, petalLength: 0.6, life: 0.05,
    light: 0x55ccff, lightPower: 5, lightRadius: 9, wisp: 0, sparks: 5,
  },
  railgun: {
    color: hot(0xbfe8ff, 3), size: 0.55, petals: 1, petalLength: 1.4, life: 0.06,
    light: 0x99ddff, lightPower: 13, lightRadius: 16, wisp: 0.14, sparks: 8,
  },
  minigun: {
    color: hot(0xffb04c, 2), size: 0.24, petals: 1, petalLength: 0.78, life: 0.026,
    light: 0xffd070, lightPower: 3, lightRadius: 6, wisp: 0, sparks: 0,
  },
  revolver: {
    color: hot(0xffcc55, 2.4), size: 0.36, petals: 2, petalLength: 0.8, life: FLASH * 1.3,
    light: 0xffc070, lightPower: 8, lightRadius: 11, wisp: 0.12, sparks: 5,
  },
  flame: {
    color: hot(0xff8822, 2), size: 0.14, petals: 0, petalLength: 0, life: 0.05,
    light: 0xff7a30, lightPower: 2, lightRadius: 6, wisp: 0, sparks: 0,
  },
  enemy: {
    color: hot(0xff5522, 1.9), size: 0.3, petals: 1, petalLength: 0.6, life: FLASH,
    light: 0xff6030, lightPower: 3, lightRadius: 6, wisp: 0, sparks: 0,
  },
  // Suppressors keep a faint ignition and a thin curl.
  suppressed: {
    color: hot(0xffd890, 1.3), size: 0.08, petals: 0, petalLength: 0, life: FLASH,
    light: 0xffc070, lightPower: 0.8, lightRadius: 3, wisp: 0.02, sparks: 0,
  },
  // Harrow. A wider spread than the SMG.
  carbine: {
    color: hot(0xffe0a0, 2.4), size: 0.3, petals: 3, petalLength: 0.85, life: FLASH,
    light: 0xffd090, lightPower: 6, lightRadius: 10, wisp: 0.08, sparks: 3,
  },
  // The short Harrow moves the brightest jets out to the flanks.
  carbineShort: {
    color: hot(0xffbc58, 2.5), size: 0.26, petals: 2, petalLength: 0.6, life: FLASH * 1.2,
    light: 0xffb860, lightPower: 14, lightRadius: 15, wisp: 0.07, sparks: 10,
  },
  // Rivet: a small tight pop, gone in a frame.
  pistol: {
    color: hot(0xfff0b0, 2.2), size: 0.15, petals: 1, petalLength: 0.32, life: FLASH * 0.8,
    light: 0xffd890, lightPower: 3, lightRadius: 6, wisp: 0.04, sparks: 0,
  },
  // The SPRIG uses this wider spread in full auto from the hip.
  sprigAuto: {
    color: hot(0xfff0b0, 2.2), size: 0.22, petals: 3, petalLength: 0.6, life: FLASH * 1.1,
    light: 0xffd890, lightPower: 9, lightRadius: 10, wisp: 0.04, sparks: 6,
  },
  // Quiver: one tube's ignition. Smaller than the ROCKET's and over in a blink, so four in 0.3 s read as four, not one smear.
  quiver: {
    color: hot(0xff7a20, 2), size: 0.34, petals: 2, petalLength: 0.8, life: 0.04,
    light: 0xff8a40, lightPower: 6, lightRadius: 10, wisp: 0.26, sparks: 8,
  },
  // Sabot: a cold blue-white lance of a flash. No fireball, because nothing in the round burns.
  sabot: {
    color: hot(0xbfe0ff, 2.6), size: 0.5, petals: 2, petalLength: 2.1, life: 0.05,
    light: 0xa8d0ff, lightPower: 12, lightRadius: 15, wisp: 0.22, sparks: 14,
  },
  // The Sabot's own: a thin white spike gone in two frames, two slivers out of the arrowhead's sides (`BRAKES.sabotStd`, `sabotBrake`).
  // A marksman's flash: it never hides the man it was fired at.
  dart: {
    color: hot(0xffe2b8, 2.9), size: 0.2, petals: 1, petalLength: 1.7, life: 0.034,
    light: 0xffd8a8, lightPower: 14, lightRadius: 14, wisp: 0.07, sparks: 7,
  },
  // The enemy Sniper's: the Sabot's lance in his laser's crimson, so an incoming round reads as his.
  snipe: {
    color: hot(0xff3050, 2.6), size: 0.45, petals: 2, petalLength: 1.8, life: 0.05,
    light: 0xff4060, lightPower: 10, lightRadius: 14, wisp: 0.18, sparks: 8,
  },
  // The spinning jets add to this core. Only the cooling trail persists between shots.
  rotary: {
    color: hot(0xffa820, 2.2), size: 0.36, petals: 2, petalLength: 1.2, life: 0.034,
    light: 0xffb050, lightPower: 9, lightRadius: 12, wisp: 0, sparks: 3,
  },
  // The heavy machine gun pairs a broad core with long side jets.
  hmg: {
    color: hot(0xffc060, 2.4), size: 0.59, petals: 2, petalLength: 1.8, life: 0.042,
    light: 0xffb860, lightPower: 12, lightRadius: 14, wisp: 0.2, sparks: 9,
  },
  // Hyper Mag Rebarrel: a hand cannon's blast kept small at the muzzle, so the target shows through it. A tight pulse and two
  // short tongues for two frames, and one fire ring (`HYPER_FLASH`) that opens to a hand's width and is gone in four.
  hypermag: {
    color: hot(0xff8c1a, 2.9), size: 0.17, petals: 2, petalLength: 0.4, life: FLASH,
    light: 0xff9230, lightPower: 11, lightRadius: 14, wisp: 0.06, sparks: 6,
  },
  // The same shot through the Hyper Mag's compensator: no ring. A smaller pulse at the bore, and the fire leaves through the
  // ports (`HYPER_FLASH.jet`): a tongue out of each flank and two up off the top, at each of its two chambers.
  hypercomp: {
    color: hot(0xff8c1a, 2.9), size: 0.11, petals: 1, petalLength: 0.2, life: FLASH,
    light: 0xff9230, lightPower: 11, lightRadius: 14, wisp: 0.05, sparks: 4,
  },
  // The Mattock follows this broad ignition with a second pulse in mattockBlast.
  mattock: {
    color: hot(0xff9800, 2.5), size: 0.78, petals: 4, petalLength: 1.55, life: FLASH * 1.9,
    light: 0xffa040, lightPower: 22, lightRadius: 19, wisp: 0.3, sparks: 24,
  },
  // Sawn-off: the fattest fireball, short tongues spread wide.
  mattockSawn: {
    color: hot(0xff8c00, 2.6), size: 1.02, petals: 5, petalLength: 0.95, life: FLASH * 2.1,
    light: 0xff9838, lightPower: 26, lightRadius: 20, wisp: 0.34, sparks: 30,
  },
  // Long barrel: a narrower pulse and a long jet of fire down the line of the shot.
  mattockLong: {
    color: hot(0xffa400, 2.5), size: 0.6, petals: 2, petalLength: 2.6, life: FLASH * 1.9,
    light: 0xffa848, lightPower: 20, lightRadius: 18, wisp: 0.36, sparks: 20,
  },
  // Through the duckbill choke: a compact pulse and the fire spread across in a flat fan out of the slot (`MATTOCK_DUCKBILL_FLASH`).
  mattockDuckbill: {
    color: hot(0xff9800, 2.6), size: 0.42, petals: 0, petalLength: 0, life: FLASH * 1.8,
    light: 0xffa040, lightPower: 21, lightRadius: 19, wisp: 0.26, sparks: 18,
  },
  // Through the Pound of Flesh choke: a tight pulse and one long narrow jet down the line of the shot, a white-hot core inside it
  // (`MATTOCK_POUND_FLASH`): the beam's fire.
  mattockPound: {
    color: hot(0xffa400, 2.6), size: 0.3, petals: 1, petalLength: 2.9, life: FLASH * 1.8,
    light: 0xffa848, lightPower: 20, lightRadius: 18, wisp: 0.24, sparks: 14,
  },
  // The AUGER's harmonica brake: a small pulse at the bore with a short spike down the shot, the fire thrown out of both sides
  // through its ports (`AUGER_BRAKE_FLASH`, the Mattock brake's at 1.3 times) and a grey burst of smoke (`AUGER_BLAST`).
  auger: {
    color: hot(0xffb048, 2.6), size: 0.39, petals: 1, petalLength: 0.55, life: FLASH * 1.7,
    light: 0xffb860, lightPower: 24, lightRadius: 18, wisp: 0.32, sparks: 12,
  },
  // Through its muzzle brake: a small pulse at the bore and the fire thrown sideways out of the ports (`MATTOCK_BRAKE_FLASH`).
  mattockBrake: {
    color: hot(0xff9800, 2.6), size: 0.3, petals: 1, petalLength: 0.4, life: FLASH * 1.7,
    light: 0xffa040, lightPower: 20, lightRadius: 18, wisp: 0.3, sparks: 10,
  },
};

/**
 * The Hyper Mag's fire. `ring`: the ring's final radius and its life (it was 0.54 m and 0.145 s, with a 0.56 m pulse, and hid the
 * target: owner's playtest). `jet`: the compensator's tongues, their length to the side and up, their half width and life, and
 * where its ports are from the muzzle point (ultramag.ts `hyperCompBody` at the built size): how far back each chamber is,
 * half the block's width, and the deck's height over the bore. All in metres before the view-model scale. `splay`: which way
 * the two top tongues go, to the side and up; the Heat Slug's wake leaves along them too (heatSlug.ts).
 */
export const HYPER_FLASH = {
  ring: { radius: 0.115, life: 0.07 },
  jet: { side: 0.26, up: 0.19, width: 0.06, life: 0.045, back: [0.025, 0.052], half: 0.0275, deck: 0.0095, splay: [0.57, 0.82] },
} as const;

/**
 * The Mattock brake's fire: a tongue out of each of its `ports` a flank, `back` m behind the muzzle point (viewmodels/models/
 * mattock.ts `brake`), `length` long and `width` wide, thrown a little forward and up. Metres before the view-model scale.
 */
export const MATTOCK_BRAKE_FLASH = { back: [0.012, 0.034, 0.056], half: 0.03, length: 0.62, width: 0.1, life: 0.06 } as const;
/** The AUGER's harmonica brake: the Mattock brake's tongues at 1.3 times, out of five ports a side along a longer brake. */
export const AUGER_BRAKE_FLASH = {
  back: [0.016, 0.038, 0.06, 0.082, 0.104], half: 0.039, length: 0.62 * 1.3, width: 0.13, life: 0.065,
} as const;
/** The rest of the AUGER's flash (`mattockBlast`'s, out of the ports): a whiter second pulse, no ring, a grey burst of smoke. */
export const AUGER_BLAST = { second: 0.45, ring: 0, ringLife: 0, puffs: 6, throw: 6, lightLife: 0.09 } as const;
/**
 * The duckbill's fire: `tongues` flames out of its slot mouth, fanned evenly across `fan` radians each side of the shot in the
 * level plane, the middle ones longest (`length` m, falling to `edge` of it at the ends), `width` wide. Metres before the
 * view-model scale. The pattern it throws is as flat (mods.ts `MATTOCK_DUCKBILL`).
 */
/** The Pound of Flesh's white-hot core: a jet `length` m long and `width` wide inside the main one, for `life` s. Before scale. */
export const MATTOCK_POUND_FLASH = { length: 1.9, width: 0.055, life: 0.055 } as const;
export const MATTOCK_DUCKBILL_FLASH = { tongues: 7, fan: 0.62, length: 1.15, edge: 0.55, width: 0.11, life: 0.06 } as const;
/**
 * Unsuppressed short-barrel Harrow side blast: wide twin concussive tongues out to the flanks (0.46 m, was 0.42: the punch moved
 * off the sight line and into them) + a brief hollow shock ring at the stub muzzle (0.12 m, was 0.135).
 */
export const CARBINE_SHORT_FLASH = { length: 0.46, width: 0.085, life: 0.052, ring: 0.12, ringLife: 0.065 } as const;

/**
 * The rest of the Mattock's blast, per kind: a second, whiter pulse a frame later (`second`, its size against the first), a
 * ring of fire off the muzzle (`ring` m, gone in `ringLife` s; none through the brake), and a burst of `puffs` smoke and fire
 * puffs thrown `throw` m/s down the shot (out of the ports through the brake). The light stays on `lightLife` s.
 */
export const MATTOCK_BLAST = {
  mattock: { second: 0.62, ring: 0.2, ringLife: 0.08, puffs: 5, throw: 9, lightLife: 0.09 },
  mattockSawn: { second: 0.75, ring: 0.3, ringLife: 0.095, puffs: 6, throw: 7, lightLife: 0.1 },
  mattockLong: { second: 0.5, ring: 0.14, ringLife: 0.07, puffs: 4, throw: 11, lightLife: 0.09 },
  mattockBrake: { second: 0.45, ring: 0, ringLife: 0, puffs: 6, throw: 6, lightLife: 0.08 },
  mattockDuckbill: { second: 0.5, ring: 0, ringLife: 0, puffs: 5, throw: 8, lightLife: 0.09 },
  mattockPound: { second: 0.42, ring: 0.09, ringLife: 0.06, puffs: 3, throw: 14, lightLife: 0.08 },
} as const;
type MattockKind = keyof typeof MATTOCK_BLAST;
/** One row of `MATTOCK_BLAST` (or `AUGER_BLAST`): what `mattockBlast` draws past the ignition. */
interface BlastFx { readonly second: number; readonly ring: number; readonly ringLife: number; readonly puffs: number; readonly throw: number; readonly lightLife: number }
const MATTOCK_SECOND = hot(0xffe08a, 3.2);
const MATTOCK_RING = hot(0xff6a10, 3.4);
const MATTOCK_FIRE = hot(0xff7a18, 1.8);

const _side = new THREE.Vector3();
const AUTOCANNON_SECOND = hot(0xffb66d, 1.6);
const HYPER_RING_OUTER = hot(0xff5208, 3.6);
const HYPER_RING_INNER = hot(0xffd25a, 4.6);

function stack(
  layer: FlashLayer, f: MuzzleFx, x: number, y: number, z: number, dx: number, dy: number, dz: number, birth: number, scale: number,
): void {
  // Keep the ignition compact. The stretched sheets carry most of the silhouette from the side.
  layer.star(x, y, z, f.color, f.size * scale * rand(0.72, 1.05), birth, f.life, 0, 0, 1.18, 0.5, 5);
  for (let i = 0; i < f.petals; i++) {
    // Break the symmetry between shots, including single-jet profiles.
    const a = (i - (f.petals - 1) / 2) * 0.2 + rand(-0.055, 0.055);
    _side.set(dx + a * dz, dy + rand(-0.08, 0.08), dz - a * dx).normalize();
    layer.petal(x, y, z, _side.x, _side.y, _side.z, f.color, f.petalLength * scale * rand(0.78, 1.16), f.size * scale * 0.41, birth, f.life, 1.22, 0.5, 3);
  }
}

// Flash layouts follow the silhouettes of the fitted models. The HMG and cannon
// also use their stock layouts when fired by a vehicle or a remote actor.
const BRAKES = {
  brake: { back: [0.018, 0.043], half: 0.022, length: 0.49, width: 0.082, life: 0.046 },
  figure8: { back: [0.018, 0.052], half: 0.025, length: 0.58, width: 0.096, life: 0.047 },
  comp: { back: [0.019], half: 0.016, length: 0.23, width: 0.05, life: 0.044 },
  sabotStd: { back: [0.034, 0.066], half: 0.032, length: 0.52, width: 0.055, life: 0.034 },
  sabotBrake: { back: [0.034, 0.072, 0.112], half: 0.046, length: 0.86, width: 0.075, life: 0.04 },
  piledriver: { ...PILEDRIVER_BRAKE, length: 0.915, width: 0.128, life: 0.052 },
  awl50: { back: [0.028, 0.074], half: 0.046, length: 1.22, width: 0.178, life: 0.064 },
  hmg: { back: [0.023, 0.056, 0.089], half: 0.047, length: 0.84, width: 0.117, life: 0.05 },
  autocannon: { back: [0.03, 0.07, 0.11, 0.15, 0.19], half: 0.072, length: 1.32, width: 0.19, life: 0.068 },
  longBrake: { back: [0.03, 0.07, 0.11, 0.15, 0.19, 0.23, 0.27], half: 0.072, length: 1.48, width: 0.18, life: 0.065 },
  howitzer: { back: [0.05, 0.11, 0.17, 0.23], half: 0.11, length: 2.22, width: 0.35, life: 0.089 },
  auger: AUGER_BRAKE_FLASH,
  mattockBrake: MATTOCK_BRAKE_FLASH,
} as const;
type Brake = keyof typeof BRAKES;
const GAS = hot(0xff8d39, 2.3);
const DRUM = hot(0xffa54a, 2.7);
const VENT_SMOKE = hot(0xb2b4b8, 0.76);

function brakeOf(kind: MuzzleKind, pattern: MuzzleOptions['pattern']): Brake | undefined {
  if (kind === 'suppressed' || kind === 'hypercomp') return;
  if (pattern && pattern !== 'trommel12') return pattern;
  if (kind === 'mattockBrake' || kind === 'auger' || kind === 'autocannon' || kind === 'hmg') return kind;
}

const _axis = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _jet = new THREE.Vector3();

function axes(dx: number, dy: number, dz: number): void {
  _axis.set(dx, dy, dz).normalize();
  _right.set(-dz, 0, dx);
  if (_right.lengthSq() < 1e-8) _right.set(1, 0, 0);
  else _right.normalize();
  _up.crossVectors(_right, _axis);
}

/** The rear ports light first. The front jets peel forward while the rear pair opens
 * sideways, then two cooler clouds carry on past the fire. */
function vent(core: FxCore, layer: FlashLayer, brake: Brake, color: Rgb, world: THREE.Vector3, dir: THREE.Vector3,
  x: number, y: number, z: number, scale: number, birth: number): void {
  const j = BRAKES[brake];
  const comp = brake === 'comp';
  // The rig socket is in model metres. FOV compensation applies to flame size only.
  const portScale = brake === 'piledriver' ? 1 : scale;
  const count = j.back.length;
  for (let i = count - 1; i >= 0; i--) {
    const front = (count - 1 - i) / Math.max(1, count - 1);
    const delay = front * j.life * 0.24;
    const reach = j.length * scale * (1.08 - 0.31 * front);
    for (let side = -1; side <= 1; side += 2) {
      const up = comp ? 1.24 : brake === 'figure8' ? (i ? 0.39 : -0.24) : 0.05;
      _jet.copy(_right).multiplyScalar(side).addScaledVector(_axis, 0.03 + front * 0.45)
        .addScaledVector(_up, up + rand(-0.075, 0.075)).normalize();
      _side.set(x, y, z).addScaledVector(_axis, -j.back[i]! * portScale).addScaledVector(_right, side * j.half * portScale);
      layer.petal(_side.x, _side.y, _side.z, _jet.x, _jet.y, _jet.z, color, reach * rand(0.86, 1.14),
        j.width * scale, birth + delay, j.life - delay, 1.48, 0.5, count > 3 ? 2.5 : 4);
    }
  }
  // Large blasts break into two rolling lobes just after the ports open.
  if (j.length >= 1.1) {
    for (let side = -1; side <= 1; side += 2) {
      _side.set(x, y, z).addScaledVector(_right, side * j.length * scale * 0.31)
        .addScaledVector(_axis, j.width * scale * 0.35);
      layer.star(_side.x, _side.y, _side.z, color, j.width * scale * 1.62, birth + 0.014, j.life * 0.82, 0, 0, 1.62, 0.4, 1.28);
    }
  }
  // The passing flash may be in view space. Release smoke in world space.
  axes(dir.x, dir.y, dir.z);
  for (let side = -1; side <= 1; side += 2) {
    _jet.copy(_right).multiplyScalar(side).addScaledVector(_axis, 0.23).addScaledVector(_up, comp ? 1 : 0.13);
    _side.copy(world).addScaledVector(_jet, j.half);
    _jet.multiplyScalar(2.4 + j.length * 3.4);
    core.smoke.begin(VENT_SMOKE, comp ? 0.12 : 0.18, core.now + 0.012, 0.24 + j.life * 2,
      j.width * 0.56, j.width * 2.6, 5.7, 0.86, 0.3, SmokeMode.Soot)
      .add(_side.x, _side.y, _side.z, _jet.x, _jet.y, _jet.z, side * 1.3);
  }
}

/** A spinning fan around a hot axial pulse. Short, unequal jets trade places
 * around the drum between shots. The outer flame trails the core by a frame. */
function rotary(layer: FlashLayer, x: number, y: number, z: number, scale: number, birth: number, heavy: boolean): void {
  const phase = birth * 42 + rand(-0.18, 0.18);
  for (let i = 0; i < 3; i++) {
    const angle = phase + i * 2.0944;
    _side.copy(_right).multiplyScalar(Math.cos(angle)).addScaledVector(_up, Math.sin(angle));
    _jet.copy(_axis).addScaledVector(_side, 0.36 + i * 0.12).normalize();
    layer.petal(x, y, z, _jet.x, _jet.y, _jet.z, i ? GAS : DRUM,
      scale * rand(0.72, 1.04) * (1 - 0.18 * i), scale * (heavy ? 0.135 : 0.11),
      birth + i * 0.004, heavy ? 0.042 : 0.03, 1.37, 0.48, 2.8);
  }
}

/** Inside this range the shooter is the camera, and the flash must draw over the viewmodel. */
const OWN_GUN = 3;

const _v = new THREE.Vector3();
const _d = new THREE.Vector3();

export function muzzleFlash(core: FxCore, position: THREE.Vector3, dir: THREE.Vector3, kind: MuzzleKind, view: boolean, opts?: MuzzleOptions): void {
  if (opts?.frame) return frameBlast(core, position, dir, opts.frame);
  const f = MUZZLES[kind];
  if (opts?.sight) {
    // Magnified six or twelve times, the flash is a white screen over the shooter's own hit. Only its light is let through.
    core.ctx.render.lights.flash(position, f.light, f.lightPower * 0.22, f.lightRadius, 0.05);
    return;
  }
  const { x, y, z } = position;
  const birth = core.playerNow;
  const r = core.ctx.render;
  let layer = core.muzzle;
  let px = x, py = y, pz = z, dx = dir.x, dy = dir.y, dz = dir.z, scale = 1;
  let inView = false;

  if (core.muzzleView && !opts?.world) {
    if (view) {
      layer = core.muzzleView;
      inView = true;
    } else if (r.camera.position.distanceToSquared(position) < OWN_GUN * OWN_GUN) {
      // The viewmodel is drawn in its own depth slice, so a world-space flash at the muzzle would be
      // hidden by the gun that fired it. The two cameras share an eye and a depth axis, so only x and
      // y differ, by the ratio of their FOV tangents.
      const k = Math.tan((r.camera.fov * Math.PI) / 360) / Math.tan((r.viewCamera.fov * Math.PI) / 360);
      _v.copy(position).applyMatrix4(r.camera.matrixWorldInverse);
      _v.x /= k;
      _v.y /= k;
      _v.applyMatrix4(r.viewCamera.matrixWorld);
      _d.copy(dir).transformDirection(r.camera.matrixWorldInverse);
      _d.x /= k;
      _d.y /= k;
      _d.transformDirection(r.viewCamera.matrixWorld);
      layer = core.muzzleView;
      px = _v.x; py = _v.y; pz = _v.z;
      dx = _d.x; dy = _d.y; dz = _d.z;
      scale = 1 / k;
      inView = true;
    }
  }
  scale *= opts?.size ?? 1;
  // Cap the head-on footprint of large blasts near the sight. Preserve the reach
  // of the lateral jets and the complete silhouette for other players.
  const follow = inView && opts?.source && opts.source === core.ctx.viewmodel && core.ctx.viewmodel.viewMuzzle && !core.ctx.player.parked;
  if (follow) core.viewFlashes.begin(core, opts, px, py, pz);
  const brake = brakeOf(kind, opts?.pattern);
  const heavy = kind === 'autocannon' || kind === 'hmg' || kind.startsWith('mattock') || kind === 'auger';
  const cap = inView ? Math.min(1, (heavy ? 0.51 : 0.34) / f.size) : 1;
  const faceScale = brake === 'piledriver' ? cap * 1.12 : cap;
  stack(layer, f, px, py, pz, dx, dy, dz, birth, scale * faceScale);

  if (brake) {
    axes(dx, dy, dz);
    vent(core, layer, brake, opts?.pattern === 'awl50' ? GAS : f.color, position, dir, px, py, pz, scale, birth);
  }
  if (kind === 'rotary' || kind === 'minigun') {
    axes(dx, dy, dz);
    const big = opts?.pattern === 'trommel12';
    const size = big ? 1.62 : kind === 'minigun' ? 1.07 : 1.35;
    const reach = size * scale * 0.38;
    layer.star(px + dx * reach, py + dy * reach, pz + dz * reach, DRUM, 0.23 * size * scale,
      birth + 0.006, big ? 0.037 : 0.031, 0, 0, 1.3, 0.5, 3.6);
    rotary(layer, px, py, pz, scale * size, birth, big);
  }

  // A second pulse blooms downrange as the first collapses.
  if (kind === 'autocannon') {
    const siege = brake === 'howitzer';
    const ahead = (siege ? 0.78 : 0.45) * scale;
    layer.star(px + dx * ahead, py + dy * ahead, pz + dz * ahead, AUTOCANNON_SECOND,
      (siege ? 0.88 : 0.59) * scale, birth + 0.024, siege ? 0.077 : 0.051, 0, 0, 1.48, 0.4, 2.2);
  }
  if (kind === 'hypermag') {
    // One fire ring off the muzzle face, with a hotter one inside it: small, and gone before the round lands.
    const rings = inView && core.muzzleRingsView ? core.muzzleRingsView : core.muzzleRings;
    const dl = Math.hypot(dx, dy, dz) || 1;
    const nx = dx / dl, ny = dy / dl, nz = dz / dl;
    const { radius, life } = HYPER_FLASH.ring;
    const ahead = 0.03 * scale;
    rings.add(px + nx * ahead, py + ny * ahead, pz + nz * ahead, nx, ny, nz, HYPER_RING_OUTER, 0.18, birth, life, radius * scale, 0.72, 1, -0.32);
    rings.add(px, py, pz, nx, ny, nz, HYPER_RING_INNER, 0.13, birth, life * 0.7, radius * 0.6 * scale, 0.8, 1, -0.25);
  } else if (kind === 'hypercomp') {
    // Out of the compensator's ports: sideways out of each flank and up off the top in a V, clear of the sight line.
    const j = HYPER_FLASH.jet;
    const dl = Math.hypot(dx, dy, dz) || 1;
    const nx = dx / dl, ny = dy / dl, nz = dz / dl;
    // The gun's right (the bore across straight up) and its up.
    const sl = Math.hypot(nx, nz);
    const sx = sl > 1e-4 ? -nz / sl : 1;
    const sz = sl > 1e-4 ? nx / sl : 0;
    const ux = -sz * ny, uy = sz * nx - sx * nz, uz = sx * ny;
    for (let i = 0; i < j.back.length; i++) {
      const back = j.back[i]!;
      // The chamber nearer the breech takes the gas first and throws the longer flame.
      const k = (i === 0 ? 0.8 : 1) * scale;
      const cx = px - nx * back, cy = py - ny * back, cz = pz - nz * back;
      for (const side of [-1, 1]) {
        const ox = sx * side, oz = sz * side;
        layer.petal(cx + ox * j.half, cy, cz + oz * j.half, ox + nx * 0.2, ny * 0.2, oz + nz * 0.2, HYPER_RING_OUTER, j.side * k * rand(0.85, 1.15), j.width * k, birth + (1 - i) * 0.009, j.life, 1.32, 0.5, 3.6);
        layer.petal(
          cx + ux * j.deck + ox * 0.007, cy + uy * j.deck, cz + uz * j.deck + oz * 0.007,
          ux * j.splay[1] + ox * j.splay[0], uy * j.splay[1], uz * j.splay[1] + oz * j.splay[0], HYPER_RING_INNER, j.up * k * rand(0.85, 1.15), j.width * 0.8 * k, birth + (1 - i) * 0.009, j.life, 1.32, 0.5, 3.6,
        );
      }
    }
  }

  if (kind === 'carbineShort' && !brake) {
    const j = CARBINE_SHORT_FLASH;
    const dl = Math.hypot(dx, dy, dz) || 1;
    const nx = dx / dl, ny = dy / dl, nz = dz / dl;
    const sl = Math.hypot(nx, nz);
    const sx = sl > 1e-4 ? -nz / sl : 1;
    const sz = sl > 1e-4 ? nx / sl : 0;
    for (let side = -1; side <= 1; side += 2) {
      const ox = sx * side, oz = sz * side;
      layer.petal(
        px + ox * 0.02 * scale, py, pz + oz * 0.02 * scale, ox + nx * 0.35, ny * 0.35 + 0.06, oz + nz * 0.35,
        f.color, j.length * scale * rand(0.88, 1.16), j.width * scale, birth, j.life, 0.85, 0.5, 5,
      );
    }
    const rings = inView && core.muzzleRingsView ? core.muzzleRingsView : core.muzzleRings;
    rings.add(px + nx * 0.035 * scale, py + ny * 0.035 * scale, pz + nz * 0.035 * scale, nx, ny, nz, HYPER_RING_OUTER, 0.16, birth, j.ringLife, j.ring * scale, 0.72, 1, -0.3);
  }

  if (kind === 'mattockPound') {
    // The core of the jet: white-hot, thin, straight down the shot.
    const j = MATTOCK_POUND_FLASH;
    const dl = Math.hypot(dx, dy, dz) || 1;
    layer.petal(px, py, pz, dx / dl, dy / dl, dz / dl, MATTOCK_SECOND, j.length * scale * rand(0.9, 1.1), j.width * scale, birth, j.life, 0.85, 0.5, 5);
  }

  if (kind === 'mattockDuckbill') {
    // A flat fan of fire out of the slot, level across the shot: the sight line over it stays clear.
    const j = MATTOCK_DUCKBILL_FLASH;
    const dl = Math.hypot(dx, dy, dz) || 1;
    const nx = dx / dl, ny = dy / dl, nz = dz / dl;
    const sl = Math.hypot(nx, nz);
    const sx = sl > 1e-4 ? -nz / sl : 1;
    const sz = sl > 1e-4 ? nx / sl : 0;
    for (let i = 0; i < j.tongues; i++) {
      const u = (i / (j.tongues - 1)) * 2 - 1;
      const a = u * j.fan;
      const c = Math.cos(a), s = Math.sin(a);
      const k = (1 - (1 - j.edge) * Math.abs(u)) * scale;
      layer.petal(
        px, py, pz, nx * c + sx * s, ny * c, nz * c + sz * s,
        f.color, j.length * k * rand(0.85, 1.12), j.width * k, birth + Math.abs(u) * 0.012, j.life, 1.17, 0.5, 5,
      );
    }
  }

  const blast: BlastFx | undefined = kind === 'auger' ? AUGER_BLAST : (MATTOCK_BLAST as Partial<Record<MuzzleKind, BlastFx>>)[kind];
  if (blast) mattockBlast(core, layer, inView, f, blast, kind === 'mattockBrake' || kind === 'auger', x, y, z, px, py, pz, dx, dy, dz, birth, scale * faceScale);

  if (follow) layer.ring.setAllocTag(0);
  if (!opts?.externalLight) r.lights.flash(position, f.light, f.lightPower, f.lightRadius, blast ? blast.lightLife : kind === 'hypermag' || kind === 'hypercomp' ? 0.07 : 0.06);
  if (kind === 'sabot' || kind === 'snipe') wakeMuzzle(core, position, dir, kind);

  if (f.wisp > 0 && !(opts?.size && opts.size < 1)) {
    const s = core.smoke;
    s.begin(SMOKE.light, 0.19, core.birth, rand(0.28, 0.46), f.wisp * 0.6, f.wisp * 2.8, 4.5, 1.2, 0.2, inView && core.contacts ? SmokeMode.ViewWisp : SmokeMode.Soot);
    s.add(x + dir.x * 0.1, y + dir.y * 0.1, z + dir.z * 0.1, dir.x * 2.2, dir.y * 2.2 + 0.2, dir.z * 2.2, rand(-1, 1));
  }
  if (f.sparks > 0) {
    const viewSpark = inView && !!core.contacts && Gore6.clarity;
    const s = core.streaks.begin(SPARK.amber, core.birth, 0.135, -11, -1e6, 0.009, 0.35);
    for (let i = 0; i < Math.ceil(f.sparks * 0.4); i++) {
      const v = rand(12, 28);
      s.add(x, y, z, dir.x * v + rand(-3.5, 3.5), dir.y * v + rand(-3.5, 3.5), dir.z * v + rand(-3.5, 3.5), rand(0.002, 0.005), viewSpark);
    }
  }
}

/**
 * The Mattock's blast past the ignition `stack` draws: a whiter second pulse a frame later, a ring of fire off the muzzle, and a burst
 * of smoke with fire in it thrown down the shot (or out of the brake's ports, to either flank). `x, y, z` is the muzzle in the
 * world (smoke and fire live there), `px, py, pz` where the flash layer draws it.
 */
function mattockBlast(
  core: FxCore, layer: FlashLayer, inView: boolean, f: MuzzleFx, b: BlastFx, ports: boolean,
  x: number, y: number, z: number, px: number, py: number, pz: number, dx: number, dy: number, dz: number, birth: number, scale: number,
): void {
  layer.star(px, py, pz, MATTOCK_SECOND, f.size * b.second * scale, birth + 0.019, 0.046, 0, 0, 1.3, 0.4, 2);
  const dl = Math.hypot(dx, dy, dz) || 1;
  const nx = dx / dl, ny = dy / dl, nz = dz / dl;
  if (b.ring > 0) {
    const rings = inView && core.muzzleRingsView ? core.muzzleRingsView : core.muzzleRings;
    const ahead = 0.05 * scale;
    rings.add(px + nx * ahead, py + ny * ahead, pz + nz * ahead, nx, ny, nz, MATTOCK_RING, 0.17, birth, b.ringLife, b.ring * scale, 0.72, 1, -0.28);
  }
  // The burst: smoke with fire in it, thrown down the shot, or out of the ports to either side.
  const sl = Math.hypot(nx, nz);
  const sx = sl > 1e-4 ? -nz / sl : 1;
  const sz = sl > 1e-4 ? nx / sl : 0;
  // Thin and quick: it must not hang across the shooter's view between shots (a 0.9 m, 1 s cloud did).
  const smoke = core.smoke.begin(SMOKE.light, 0.2, core.birth, rand(0.4, 0.6), 0.12, 0.5, 2.4, 0.5, 0.25, SmokeMode.Soot);
  for (let i = 0; i < b.puffs; i++) {
    const side = ports ? (i % 2 ? 1 : -1) : rand(-0.35, 0.35);
    const v = b.throw * rand(0.6, 1.1);
    const fx = ports ? sx * side * 0.9 + nx * 0.3 : nx + sx * side;
    const fz = ports ? sz * side * 0.9 + nz * 0.3 : nz + sz * side;
    smoke.add(x + nx * 0.12, y + ny * 0.12, z + nz * 0.12, fx * v, ny * v * (ports ? 0.3 : 1) + rand(0.1, 0.6), fz * v, rand(-1.5, 1.5));
  }
  const fire = core.streaks.begin(MATTOCK_FIRE, core.birth, 0.105, -4, -1e6, 0.012, 0.45);
  for (let i = 0; i < b.puffs; i++) {
    const side = ports ? (i % 2 ? 1 : -1) : rand(-0.5, 0.5);
    const v = b.throw * rand(1.2, 2.4);
    const fx = ports ? sx * side + nx * 0.25 : nx + sx * side * 0.4 + rand(-0.2, 0.2);
    const fz = ports ? sz * side + nz * 0.25 : nz + sz * side * 0.4 + rand(-0.2, 0.2);
    fire.add(x, y, z, fx * v, ny * v + rand(-0.6, 0.8), fz * v, rand(0.004, 0.011));
  }
}

interface TracerFx {
  color: Rgb;
  width: number;
  speed: number;
  length: number;
  core: number;
  minPx: number;
}

/** The Heat Slug's three are not a line with a tail: recipes/heatSlug.ts draws them. */
export type LineTracerKind = Exclude<TracerKind, HeatSlugKind>;

interface PelletWake {
  color: Rgb;
  heat: Rgb;
  speed: number;
  width: number;
  life: number;
  alpha: number;
  wander: number;
}

export const TRACERS = {
  bullet: { color: hot(0xffbd72, 1.6), width: 0.007, speed: 520, length: 8, core: 3, minPx: 0.75 },
  heavy: { color: hot(0xffab57, 2.2), width: 0.018, speed: 340, length: 12, core: 4, minPx: 1.1 },
  hellfire: { color: hot(0xff5a10, 3), width: 0.036, speed: 340, length: 12, core: 4.5, minPx: 1.6 },
  bloodthirst: { color: hot(0xff1020, 3), width: 0.022, speed: 520, length: 14, core: 3.5, minPx: 1.3 },
  berserk: { color: hot(0xff22aa, 3), width: 0.026, speed: 520, length: 15, core: 4, minPx: 1.4 },
  plasma: { color: hot(0x33ddff, 3), width: 0.05, speed: 180, length: 5, core: 6, minPx: 1.6 },
  rail: { color: hot(0x88ccff, 3), width: 0.05, speed: 1600, length: 90, core: 8, minPx: 2 },
  enemy: { color: hot(0xff3020, 3), width: 0.022, speed: 170, length: 6, core: 3.5, minPx: 1.4 },
  carbine: { color: hot(0xffcb83, 1.8), width: 0.011, speed: 700, length: 12, core: 3.5, minPx: 0.85 },
  pistol: { color: hot(0xffc381, 1.5), width: 0.006, speed: 480, length: 5, core: 3, minPx: 0.7 },
  // 12 km/s: a 240 m shot crosses in 20 ms, a frame or so, so the dart reads as instant and every segment past each wall lands together.
  piledriver: SUPERSONIC.piledriver.bolt,
  piledriverRaufoss: SUPERSONIC.piledriverRaufoss.bolt,
  // The Sabot's three are drawn by recipes/dart.ts.
  dart: DARTS.dart.bolt, dartFast: DARTS.dartFast.bolt, dartPyro: DARTS.dartPyro.bolt,
  sabot: { color: hot(0x9fd0ff, 3.4), width: 0.05, speed: 12000, length: 120, core: 9, minPx: 2 },
  // The Awl's and every long barrel's are drawn by recipes/supersonic.ts (a bolt and torn air); these rows are not used.
  scout: { color: hot(0xd6e1eb, 1.5), width: 0.006, speed: 900, length: 24, core: 3, minPx: 0.6 },
  scoutLong: { color: hot(0xe6f1ff, 2.4), width: 0.008, speed: 2600, length: 70, core: 5, minPx: 0.9 },
  snipe: { color: hot(0xff1040, 3.4), width: 0.035, speed: 12000, length: 120, core: 6, minPx: 2 },
  // The ammo mods' (mods.ts): AP a cold blue-white streak, quick and thin; HP a short dull red.
  ap: { color: hot(0xb8dcff, 3), width: 0.016, speed: 760, length: 18, core: 6, minPx: 1.2 },
  hp: { color: hot(0xff5030, 3), width: 0.02, speed: 460, length: 8, core: 4.5, minPx: 1.2 },
  plusP: { color: hot(0xffeed6, 2), width: 0.013, speed: 600, length: 11, core: 5, minPx: 1.1 },
  // Flechettes: a swarm of needles, cold steel, thin and quicker than buckshot. API: AP's streak, red. Raufoss: fatter and
  // whiter-hot than the Piledriver's ball.
  flechette: { color: hot(0xe6f2ff, 3.4), width: 0.008, speed: 640, length: 12, core: 7, minPx: 1.1 },
  api: { color: hot(0xff0c0c, 2), width: 0.024, speed: 760, length: 22, core: 3, minPx: 1.5 },
  dragon: { color: hot(0xff7818, 4.4), width: 0.036, speed: 220, length: 10, core: 6.5, minPx: 1.8 },
  raufoss: { color: hot(0xffc860, 4.2), width: 0.05, speed: 400, length: 26, core: 9, minPx: 2 },
  // The Tacker's shredder needles: a hair-thin white-hot steel streak, four times the pistol tracer's speed and five its length.
  needle: { color: hot(0xf2f6ff, 3.8), width: 0.0055, speed: 1900, length: 30, core: 8, minPx: 0.8 },
  // One travelling ribbon per pellet. The hot core cools into translucent, drifting
  // fragments that outlive the muzzle flash. Keep the 140-dart swarm particularly fine.
  mattockBuck: { color: hot(0xffd1a0), heat: hot(0xffae56, 2.4), speed: 440, width: 0.01, life: 0.23, alpha: 0.46, wander: 0.18 },
  mattockDart: { color: hot(0xe1eaff), heat: hot(0xc7dbff, 1.8), speed: 640, width: 0.005, life: 0.18, alpha: 0.34, wander: 0.12 },
  mattockSlug: { color: hot(0xff9a50, 1.05), heat: hot(0xff7a24, 3.8), speed: 380, width: 0.045, life: 0.52, alpha: 0.68, wander: 0.205 },
  mattockRubber: { color: hot(0xb7c3cc), heat: hot(0xb7c3cc, 0.8), speed: 240, width: 0.011, life: 0.2, alpha: 0.46, wander: 0.14 },
  mattockFlash: { color: hot(0xfff2d8), heat: hot(0xfff2d8, 3), speed: 380, width: 0.01, life: 0.21, alpha: 0.6, wander: 0.15 },
  mattockDragon: { color: hot(0xff862c), heat: hot(0xff5614, 4.2), speed: 220, width: 0.017, life: 0.25, alpha: 0.54, wander: 0.23 },
  // The AUGER's 20 mm shot is drawn by recipes/augerTracer.ts (braided helical vapor trail, Mach rings, refraction wake);
  // this row is unused. Its fragments stay short dull-orange hot-metal streaks with a faint 0.18 s path.
  auger: { color: hot(0xffd9a0, 3.2), width: 0.045, speed: 9000, length: 60, core: 8, minPx: 2 },
  augerSpall: { color: hot(0xff8a3a, 1.6), width: 0.01, speed: 300, length: 1.2, core: 3, minPx: 0.7 },
  // The Trommel's tracer belt, one round in five: five times as fat as the plain round's streak, twice as long, red where
  // that is amber (a low core keeps it from burning out to white), and slower, so there is always one on its way.
  trommelTracer: { color: hot(0xff1604, 5), width: 0.095, speed: 220, length: 26, core: 2.2, minPx: 4 },
} satisfies Record<LineTracerKind, TracerFx | PelletWake>;

const SPALL_TRAIL = hot(0xff9a4a, 0.5);
/** The burning round's afterglow down its path, and the embers it leaves where it lands. */
const BURN_TRAIL = hot(0xff1a06, 1.5);
const BURN_EMBER = hot(0xff2a0a, 6);

// Conventional rounds in bullet time leave a short, cold wake. Energy weapons,
// incendiaries and the Auger's authored vortex keep their distinct effects.
const BALLISTIC = new Set<LineTracerKind>([
  'bullet', 'heavy', 'enemy', 'carbine', 'pistol', 'scout', 'scoutLong', 'piledriver', 'piledriverRaufoss', 'snipe', 'sabot', 'dart', 'dartFast',
  'ap', 'hp', 'plusP', 'flechette', 'needle', 'mattockBuck', 'mattockDart', 'mattockSlug',
]);
const MIST = hot(0xd4dcea, 0.9);
const NO_HEAT = hot(0, 0);

export function tracer(core: FxCore, from: THREE.Vector3, to: THREE.Vector3, kind: LineTracerKind): void {
  if (BALLISTIC.has(kind) && core.ctx.time.slowmo < 0.75) {
    const f = TRACERS[kind];
    const thin = kind === 'mattockBuck' || kind === 'mattockDart' || kind === 'flechette';
    const seed = to.x * 7 + to.y * 13 + to.z * 3 + core.now;
    core.vapor.add(from, to, core.now, f.speed, 0.15, MIST, thin ? 0.28 : 0.52,
      thin ? 0.009 : Math.max(0.014, f.width), 0.065, NO_HEAT, seed);
    return;
  }
  if (kind === 'auger') {
    augerTracer(core, from, to);
    return;
  }
  if (isDartKind(kind)) {
    dart(core, from, to, kind);
    return;
  }
  if (isSupersonic(kind)) {
    supersonic(core, from, to, kind);
    return;
  }
  const f = TRACERS[kind];
  if ('wander' in f) {
    // Vary breakup across a blast without drawing from gameplay's spread RNG.
    const seed = to.x * 7 + to.y * 13 + to.z * 3 + core.now;
    const speed = kind === 'mattockSlug' ? f.speed : f.speed * (1 + 0.12 * Math.sin(seed * 4.7));
    core.vapor.add(from, to, core.birth, speed, f.life, f.color, f.alpha, f.width, f.wander, f.heat, seed, 0, true);
    return;
  }
  core.lines.tracer(from, to, f.color, f.width, core.birth, f.speed, f.length, f.core, f.minPx);
  if (kind === 'trommelTracer') {
    core.lines.wake(from, to, BURN_TRAIL, 0.03, core.birth, 0.34, f.speed, 1.2, 1.6);
    const reach = from.distanceTo(to);
    // Past this nobody sees a spark; a round into the sky lands nowhere.
    if (reach < 160) {
      const s = core.streaks.begin(BURN_EMBER, core.birth + reach / f.speed, 0.6, -14, -1e6, 0.022, 0.6);
      const back = 1 / Math.max(reach, 0.01);
      for (let i = 0; i < 6; i++) {
        const v = rand(1.5, 5);
        s.add(to.x, to.y, to.z, (from.x - to.x) * back * v + rand(-3, 3), (from.y - to.y) * back * v + rand(0, 4), (from.z - to.z) * back * v + rand(-3, 3), rand(0.014, 0.026));
      }
    }
  }
  if (kind === 'augerSpall') core.lines.beam(from, to, SPALL_TRAIL, 0.005, core.birth, 0.18, 1.5, 0.5);
  if (kind === 'sabot' || kind === 'snipe') wake(core, from, to, kind);
}
