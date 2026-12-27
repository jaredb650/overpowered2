import * as THREE from 'three';
import { clamp, rand } from '../../core/math';
import { THERMOBARIC_SPEED, type ExplosionKind, type ExplosionOptions, type SurfaceKind } from '../../core/contracts';
import type { FxCore } from '../core';
import { SmokeMode } from '../layers/smoke';
import { hot, type Rgb } from '../layers/shared';
import { CHIP, FIRE, SMOKE, SPARK } from '../palette';
import { chipBurst, hellfireBurst, sparkCone } from './bursts';
import { blastMark } from './craters';

interface FirePalette {
  outer: Rgb;
  mid: Rgb;
  inner: Rgb;
  glow: Rgb;
}

const FLAME: FirePalette = { outer: FIRE.red, mid: FIRE.orange, inner: FIRE.yellow, glow: FIRE.glow };
const PLASMA_FIRE: FirePalette = { outer: hot(0x1140ff, 1.1), mid: hot(0x22aaff, 1.2), inner: hot(0xbfeeff, 3), glow: hot(0x2288ff, 0.3) };
const ENEMY_FIRE: FirePalette = { outer: hot(0xee0030, 1.1), mid: hot(0xff2060, 1.15), inner: hot(0xffa0c0, 2.6), glow: hot(0xff1044, 0.3) };
const WHITE_FIRE: FirePalette = { outer: hot(0x8899aa, 0.9), mid: hot(0xccddee, 1.2), inner: hot(0xffffff, 3), glow: hot(0xbfd8ff, 0.24) };
const ACID_FIRE: FirePalette = { outer: hot(0x1db814, 1.1), mid: hot(0x55ff22, 1.35), inner: hot(0xd8ff78, 2.4), glow: hot(0x38e818, 0.42) };
const COMBO_FIRE: FirePalette = { outer: hot(0x00d48a, 1.3), mid: hot(0x38f2ff, 1.6), inner: hot(0xffffff, 3.8), glow: hot(0x1effcc, 0.55) };
const COMBO_EMERALD = hot(0x22ffaa, 1.35);
const COMBO_STICKY_FIRE: FirePalette = { outer: hot(0x00b85c, 1.35), mid: hot(0x38ff90, 1.65), inner: hot(0xf2fff8, 3.8), glow: hot(0x22ff88, 0.6) };
const COMBO_STICKY_SPARK = hot(0x3aff96, 1.45);
const COMBO_ARC_FIRE: FirePalette = { outer: hot(0x1e74ff, 1.35), mid: hot(0x66f0ff, 1.75), inner: hot(0xffffff, 4.2), glow: hot(0x5ae8ff, 0.65) };
const COMBO_ARC_SPARK = hot(0x78f4ff, 1.5);
const COMBO_IMPLOSION_FIRE: FirePalette = { outer: hot(0x5a18cc, 1.4), mid: hot(0xc46eff, 1.75), inner: hot(0xfff0ff, 4.0), glow: hot(0xb86eff, 0.65) };
const COMBO_IMPLOSION_SPARK = hot(0xd078ff, 1.5);

/** The Orbital Lance's: pink and magenta fire with a white heart. */
const LANCE_FIRE: FirePalette = { outer: hot(0xd0186c, 1.5), mid: hot(0xff4fb4, 2.2), inner: hot(0xffe6f6, 4.4), glow: hot(0xff50b0, 0.8) };

export type ExplosionRecipeKind = ExplosionKind | 'howitzer' | 'thermobaric';
export const HOWITZER_EXPLOSION_KIND = 'howitzer' as const;
export const THERMOBARIC_EXPLOSION_KIND = 'thermobaric' as const;

interface Recipe {
  /** Blast radius the spec's numbers were authored against. */
  base: number;
  chips: readonly (readonly [Rgb, number])[];
  hellfire: boolean;
  /** 0 for no shock sphere. Final radius as a fraction of blast radius, at `shockLife`. */
  shockReach: number;
  shockLife: number;
  /** How far along its fade curve the sphere is cut off. Hellfire stops early, so it pops. */
  shockCut: number;
  sparks: number;
  sparkColor: Rgb;
  fire: FirePalette | null;
  fireScale: number;
  /** Optional fireball lifetime multiplier (1 = default crisp flash; >1 = rolling fireball). */
  fireLife?: number;
  /** Optional secondary lingering flame tongues emitted above the crater for a brief moment. */
  lingerFlames?: number;
  /** A fuel-air charge: `fuelAirFire` in place of the fireball, the smoke column and the floor dust. `fireScale` is then the fire's edge in blast radii. */
  fuelAir?: true;
  smoke: number;
  debris: number;
  dust: boolean;
  scorch: number;
  embers: number;
  light: THREE.ColorRepresentation;
  lightGain: number;
  flash: Rgb;
  /** A shell that lands in the ground: a fountain of earth thrown up and out, taking its colour from the floor it struck. */
  fountain?: Fountain;
}

/**
 * A wall of air that travels (layers/shockwall.ts). `speed` is metres a second and must be the kind's
 * `EXPLOSIONS[kind].wave.speed` where the kind has a wave (weapons/pressure.ts throws bodies as it passes; a test holds
 * the two together). `reach` is how far it is drawn, in blast radii.
 */
export interface WallSpec {
  speed: number;
  reach: number;
  /** Radius it is first seen at, in blast radii: the edge of the fireball it comes out of. */
  start: number;
  opacity: number;
  refraction: number;
  /** 0..1, how much of the fireball's colour its first moments carry. */
  warmth: number;
  /** Rings of dust it lifts off the floor on its way out. */
  dustRings: number;
  /** Speed (m/s) that dust is pushed out at. A fifth of the wall's when left out, which at the speed of sound would carry it off. */
  dustOut?: number;
  /** A sharp condensation rim that stays visible as the front clears the fireball. */
  sonic?: boolean;
}

interface Fountain {
  /** Metres a second the middle of the column leaves the ground at, for a blast of the recipe's `base` radius. */
  speed: number;
  /** Puffs of earth in the column and its crown, and thrown chunks. */
  puffs: number;
  chunks: number;
}

const ROCKET: Recipe = {
  base: 8,
  chips: [[CHIP.orange, 50], [CHIP.amber, 30]],
  hellfire: false,
  shockReach: 6.25 / 8,
  shockLife: 0.1,
  shockCut: 0.833,
  sparks: 26,
  sparkColor: SPARK.amber,
  fire: FLAME,
  fireScale: 1,
  smoke: 4,
  debris: 12,
  dust: true,
  scorch: 0.42,
  embers: 12,
  light: 0xff8a3a,
  lightGain: 1,
  flash: FIRE.core,
};

const RECIPES: Record<ExplosionRecipeKind, Recipe> = {
  rocket: ROCKET,
  /**
   * The siege rocket (`rocketSiege`): a rocket's fire at more than twice the size, rolling up out of a column of whatever
   * it landed on, with a fast shock front ahead of it (`SHOCK_WALLS.siege`, drawn only).
   */
  siege: {
    ...ROCKET,
    base: 18,
    chips: [[CHIP.yellow, 50], [CHIP.orange, 70], [CHIP.amber, 40]],
    shockReach: 0.85,
    shockLife: 0.17,
    sparks: 70,
    fireScale: 0.92,
    fireLife: 1.9,
    lingerFlames: 14,
    smoke: 8,
    debris: 40,
    scorch: 0.6,
    embers: 44,
    lightGain: 1.8,
    fountain: { speed: 27, puffs: 30, chunks: 80 },
  },
  grenade: {
    ...ROCKET,
    base: 6,
    chips: [[CHIP.orange, 30], [CHIP.amber, 20], [CHIP.grey, 14]],
    sparks: 34,
    debris: 16,
    fireScale: 0.85,
    smoke: 3,
    embers: 6,
  },
  hellfire: {
    ...ROCKET,
    base: 20,
    chips: [[CHIP.yellow, 120], [CHIP.amber, 100], [CHIP.orange, 80], [CHIP.red, 60]],
    hellfire: true,
    shockReach: 15.25 / 20,
    shockLife: 0.15,
    shockCut: 0.508,
    sparks: 90,
    sparkColor: SPARK.yellow,
    fireScale: 1.05,
    smoke: 6,
    debris: 34,
    scorch: 0.45,
    embers: 50,
    lightGain: 1.3,
  },
  hellfireBullet: {
    ...ROCKET,
    base: 2,
    chips: [[CHIP.orange, 12], [CHIP.amber, 8]],
    shockReach: 0,
    sparks: 8,
    fireScale: 1.3,
    smoke: 1,
    debris: 3,
    dust: false,
    scorch: 0.55,
    embers: 2,
    lightGain: 0.28,
  },
  shell: {
    ...ROCKET,
    base: 5,
    chips: [[CHIP.yellow, 25], [CHIP.amber, 15]],
    shockReach: 3.25 / 5,
    sparks: 20,
    sparkColor: SPARK.yellow,
    fireScale: 0.8,
    smoke: 2,
    debris: 6,
    embers: 4,
    lightGain: 0.6,
  },
  plasma: {
    ...ROCKET,
    base: 6,
    chips: [[CHIP.cyan, 40], [CHIP.blueWhite, 24]],
    sparks: 30,
    sparkColor: SPARK.cyan,
    fire: PLASMA_FIRE,
    smoke: 0,
    debris: 0,
    dust: false,
    scorch: 0.3,
    embers: 0,
    light: 0x55bbff,
    lightGain: 0.9,
    flash: hot(0xdff4ff, 24),
  },
  // The Lance's burst: a plasma ball landing, or one link of the chain a beam leaves. Small and all light: a white-blue
  // core, a short fireball, a shock sphere and a floor ring, a scorch, and few enough pieces that twenty in a second are
  // about what one rocket puts out.
  plasmaBurst: {
    ...ROCKET,
    base: 2.8,
    chips: [[CHIP.cyan, 12], [CHIP.blueWhite, 8]],
    shockReach: 0.85,
    sparks: 12,
    sparkColor: SPARK.cyan,
    fire: PLASMA_FIRE,
    fireScale: 0.5,
    smoke: 0,
    debris: 0,
    dust: false,
    scorch: 0.5,
    embers: 0,
    light: 0x66ccff,
    lightGain: 0.75,
    flash: hot(0xdff4ff, 26),
  },
  // Lance beam + flying plasma ball combo. Its body of light (core, shock shells, floor ring) is lanceNova.ts; this is the
  // plasma fire that fills the blast and lingers, the spark streaks and the floor dust. No chips: square chips by the
  // hundred read as confetti (2026-12-02), and its orange debris was off its colour.
  lanceCombo: {
    ...ROCKET,
    base: 16,
    chips: [],
    hellfire: false,
    shockReach: 1.0,
    shockLife: 0.34,
    shockCut: 0.6,
    sparks: 150,
    sparkColor: COMBO_EMERALD,
    fire: COMBO_FIRE,
    fireScale: 0.36,
    fireLife: 3.2,
    lingerFlames: 26,
    smoke: 0,
    debris: 0,
    dust: true,
    scorch: 0.52,
    embers: 0,
    light: 0x44ffee,
    lightGain: 2.4,
    flash: hot(0xe6ffff, 34),
  },
  // Sticky Plasma + Beam combo: vivid emerald-mint shatter blast preceding radial sticky sub-charges.
  lanceComboSticky: {
    ...ROCKET,
    base: 14,
    chips: [],
    hellfire: false,
    shockReach: 1.0,
    shockLife: 0.32,
    shockCut: 0.6,
    sparks: 140,
    sparkColor: COMBO_STICKY_SPARK,
    fire: COMBO_STICKY_FIRE,
    fireScale: 0.34,
    fireLife: 2.8,
    lingerFlames: 22,
    smoke: 0,
    debris: 0,
    dust: true,
    scorch: 0.48,
    embers: 0,
    light: 0x28ff90,
    lightGain: 2.3,
    flash: hot(0xeafff2, 34),
  },
  // Arc Ball + Beam combo: blinding electric cyan-white storm ignition.
  lanceComboArc: {
    ...ROCKET,
    base: 14,
    chips: [],
    hellfire: false,
    shockReach: 1.0,
    shockLife: 0.28,
    shockCut: 0.58,
    sparks: 170,
    sparkColor: COMBO_ARC_SPARK,
    fire: COMBO_ARC_FIRE,
    fireScale: 0.3,
    fireLife: 2.2,
    lingerFlames: 16,
    smoke: 0,
    debris: 0,
    dust: true,
    scorch: 0.42,
    embers: 0,
    light: 0x62f0ff,
    lightGain: 2.6,
    flash: hot(0xf4ffff, 38),
  },
  // Implosion Ball + Beam combo: violet-indigo super-singularity collapse annihilation.
  lanceComboImplosion: {
    ...ROCKET,
    base: 16,
    chips: [],
    hellfire: false,
    shockReach: 1.05,
    shockLife: 0.36,
    shockCut: 0.62,
    sparks: 180,
    sparkColor: COMBO_IMPLOSION_SPARK,
    fire: COMBO_IMPLOSION_FIRE,
    fireScale: 0.4,
    fireLife: 3.4,
    lingerFlames: 28,
    smoke: 0,
    debris: 0,
    dust: true,
    scorch: 0.58,
    embers: 0,
    light: 0xc46eff,
    lightGain: 2.6,
    flash: hot(0xf8e8ff, 38),
  },
  // The Orbital Lance going off, and the bursts that roll out of it. All fire: its body of light and its shock are lanceNova.ts's.
  orbital: {
    ...ROCKET,
    base: 10,
    chips: [],
    shockReach: 0,
    sparks: 36,
    sparkColor: hot(0xff9ad8, 1.6),
    fire: LANCE_FIRE,
    fireScale: 0.95,
    fireLife: 2.1,
    lingerFlames: 6,
    smoke: 2,
    debris: 4,
    scorch: 0.4,
    embers: 8,
    light: 0xff60b8,
    lightGain: 1.1,
    flash: hot(0xffe0f4, 22),
  },
  enemy: {
    ...ROCKET,
    base: 5,
    chips: [[CHIP.red, 36], [CHIP.magenta, 16], [CHIP.orange, 14]],
    sparks: 18,
    sparkColor: SPARK.red,
    fire: ENEMY_FIRE,
    fireScale: 0.9,
    smoke: 2,
    debris: 6,
    embers: 4,
    light: 0xff3050,
    lightGain: 0.7,
  },
  barrel: {
    ...ROCKET,
    base: 7,
    chips: [[CHIP.orange, 50], [CHIP.amber, 34], [CHIP.yellow, 16]],
    sparks: 40,
    fireScale: 1.15,
    smoke: 5,
    debris: 28,
    scorch: 0.5,
    embers: 24,
    lightGain: 1.3,
  },
  finisher: {
    ...ROCKET,
    base: 8,
    chips: [[CHIP.white, 60], [CHIP.greyLight, 40], [CHIP.grey, 30]],
    sparks: 30,
    sparkColor: SPARK.white,
    fire: WHITE_FIRE,
    fireScale: 0.7,
    smoke: 2,
    debris: 8,
    dust: true,
    scorch: 0.3,
    embers: 0,
    light: 0xcfe4ff,
    lightGain: 1,
  },
  /**
   * 105 mm high explosive (the Howitzer in hand and on the mech arm, the AC-130's, TIAMAT's, the batteries'): an
   * artillery shell landing, not a fire. A white flash gone in a few frames and a small quick fireball, then the ground it
   * struck thrown up in a column and out in a crown (`fountain`: earth on dirt, grey dust and chips on anything else), a
   * ring of dust along the floor and a fast shock front (`SHOCK_WALLS.howitzer`, drawn only).
   */
  howitzer: {
    ...ROCKET,
    base: 13.5,
    chips: [[CHIP.amber, 12], [CHIP.orange, 8]],
    hellfire: false,
    shockReach: 0.78,
    shockLife: 0.14,
    shockCut: 0.75,
    sparks: 30,
    sparkColor: SPARK.amber,
    fire: FLAME,
    fireScale: 0.3,
    fireLife: 0.8,
    smoke: 4,
    debris: 18,
    dust: true,
    scorch: 0.5,
    embers: 8,
    light: 0xffb878,
    lightGain: 1.25,
    flash: FIRE.core,
    fountain: { speed: 33, puffs: 44, chunks: 110 },
  },
  /**
   * BLU-121/B thermobaric ("fuel-air") bomb: all its fire is there within a few frames, out to the blast radius, behind a
   * wall of air at the speed of sound, then burns and smokes where it stands. Never uses the `megaBlast` dome.
   */
  thermobaric: {
    ...ROCKET,
    base: 28,
    chips: [[CHIP.yellow, 150], [CHIP.amber, 130], [CHIP.orange, 120], [CHIP.red, 95]],
    hellfire: false,
    shockReach: 0,
    sparks: 120,
    sparkColor: SPARK.yellow,
    fire: FLAME,
    fuelAir: true,
    fireScale: 1,
    fireLife: 1.35,
    lingerFlames: 20,
    smoke: 16,
    debris: 56,
    dust: true,
    scorch: 0.85,
    embers: 96,
    light: 0xff7a22,
    lightGain: 2.4,
    flash: FIRE.core,
  },
  /**
   * The Rocket's thermobaric round (`rocketThermo`): the bomb's blast at a rocket's size. The fire stops just inside the
   * radius and the wall of air (`SHOCK_WALLS.thermoRocket`) goes on.
   */
  thermoRocket: {
    ...ROCKET,
    base: 13,
    chips: [[CHIP.amber, 30], [CHIP.orange, 22], [CHIP.greyLight, 18]],
    shockReach: 0,
    sparks: 40,
    fuelAir: true,
    fireScale: 0.95,
    fireLife: 1,
    lingerFlames: 14,
    smoke: 12,
    debris: 14,
    scorch: 0.3,
    embers: 30,
    light: 0xffa050,
    lightGain: 2,
  },
  nuke: { ...ROCKET, base: 60, hellfire: true },
  acid: {
    ...ROCKET,
    base: 4.5,
    chips: [[CHIP.acid, 44], [CHIP.acidBright, 26]],
    hellfire: false,
    shockReach: 0.72,
    shockLife: 0.14,
    shockCut: 0.8,
    sparks: 26,
    sparkColor: SPARK.acid,
    fire: ACID_FIRE,
    fireScale: 0.78,
    smoke: 0,
    debris: 0,
    dust: false,
    scorch: 0,
    embers: 0,
    light: 0x55ff22,
    lightGain: 0.95,
    flash: hot(0xc8ff66, 20),
  },
};

export const EXPLOSION_RECIPES: Readonly<Record<ExplosionRecipeKind, Recipe>> = RECIPES;

/**
 * The blasts that are seen to send a wall of air out. The thermobaric rocket's and the fuel-air bomb's throw bodies as
 * they pass (their `speed`, that of sound, is the gameplay wave's); the 105's is a fast front that is only drawn.
 */
export const SHOCK_WALLS: Readonly<Partial<Record<ExplosionRecipeKind, WallSpec>>> = {
  thermoRocket: { speed: THERMOBARIC_SPEED, reach: 1.75, start: 0, opacity: 1, refraction: 1, warmth: 0.55, dustRings: 5, dustOut: 5, sonic: true },
  thermobaric: { speed: THERMOBARIC_SPEED, reach: 1.9, start: 0, opacity: 1, refraction: 1.15, warmth: 0.7, dustRings: 6, dustOut: 7, sonic: true },
  siege: { speed: 105, reach: 1.7, start: 0.14, opacity: 0.8, refraction: 1, warmth: 0.6, dustRings: 4 },
  howitzer: { speed: 120, reach: 1.5, start: 0.1, opacity: 0.5, refraction: 0.8, warmth: 0.3, dustRings: 3 },
};

/**
 * The flying knee's pressure shockwave (`kneeBoom`): violently expands from 0 to ~4.5 m across (radius 2.25 m) in 0.12 s
 * on an ease-out curve, then fades out by 0.25 s. Strong air refraction, thin bright cold-white rim with a hint of warmth.
 * When the contact is within 1.2 m of the floor, 2 dust rings race outward along the floor. Visual only.
 */
export const KNEE_BOOM = {
  preset: 'kneeBoom',
  /** Radius at full expansion (m): 2.25 m radius = 4.5 m across. */
  reach: 2.25,
  start: 0,
  /** Time (s) to blast from 0 to `reach` on an ease-out curve. */
  expand: 0.12,
  /** Total life (s) until completely faded out. */
  life: 0.25,
  opacity: 1.05,
  refraction: 1.2,
  warmth: 0.2,
  /** Contact height above floor (m) within which floor dust rings fire. */
  floorMax: 1.2,
  dustRings: 2,
} as const;

export function hasExplosionRecipe(kind: string): kind is ExplosionRecipeKind {
  return kind in RECIPES;
}

const RAY = hot(0xffd070, 5);
/** The white heat a fuel-air charge lights its surroundings with, for a few frames. */
const FUEL_GLOW = hot(0xffd9a8, 1.4);
/** Pulverised concrete, not bonfire smoke: lighter and more neutral than anything else in the game. */
const NUKE_SMOKE = hot(0xb4bac2, 0.92);
const NUKE_DARK = hot(0x8e949e, 0.9);

const _p = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function randomInBall(radius: number): void {
  do {
    _p.set(rand(-1, 1), rand(-1, 1), rand(-1, 1));
  } while (_p.lengthSq() > 1);
  _p.multiplyScalar(radius);
}

/**
 * The flash leads the expanding outer lobes. The hot, compact heart burns out first.
 */
export function fireball(
  core: FxCore, x: number, y: number, z: number, R: number, pal: FirePalette, floor: number, density = 1, lifeScale = 1,
): void {
  const b = core.birth;
  const s = core.smoke;
  const push = 2.4;
  const mode = pal === FLAME ? SmokeMode.Fire : SmokeMode.Energy;

  s.begin(pal.glow, 1, b, 0.22 * lifeScale, 0.8 * R, 1.05 * R, 7, 0, 0.75, SmokeMode.Glow);
  s.add(x, y, z, 0, 0, 0, 0);
  // Lobes sit well apart, so as each one erodes toward its own centre the ball breaks up instead of
  // staying a solid disc in front of the target.
  s.begin(pal.outer, 1, b, 0.28 * lifeScale, 0.14 * R, 0.37 * R, 7, 0.6, 0.03, mode);
  lobes(s, x, y, z, R, Math.ceil(8 * density), 0.34, push, 0.4, floor + 0.23 * R);
  s.begin(pal.mid, 1, b, 0.21 * lifeScale, 0.17 * R, 0.32 * R, 7, 0.4, 0.03, mode);
  lobes(s, x, y, z, R, Math.ceil(6 * density), 0.22, push, 0.3, floor + 0.175 * R);
  s.begin(pal.inner, 1, b, 0.135 * lifeScale, 0.15 * R, 0.25 * R, 7, 0, 0.03, mode);
  lobes(s, x, y, z, R, Math.ceil(4 * density), 0.11, push * 1.6, 0, floor + 0.105 * R);
}

/** Drag on a fuel-air blast's fire and smoke: thrown nearly all its way in 0.1 s, then stopped dead. */
const FUEL_DRAG = 30;

// Distances, size and rise are fractions of the fire radius. Share the profiles across impacts.
const FUEL_SMOKE = {
  near: 0.4, far: 1, minSize: 0.24, maxSize: 0.38, rise: 0.12, spin: 0.3,
  mode: SmokeMode.Backlit, primary: SMOKE.mid, secondary: SMOKE.dark,
};
const FUEL_EDGE = {
  near: 0.78, far: 1.06, minSize: 0.17, maxSize: 0.3, rise: 0.03, spin: 1.6,
  mode: SmokeMode.Fire, primary: FIRE.amber, secondary: FIRE.orange,
};
const FUEL_BODY = { ...FUEL_EDGE, near: 0.35, far: 0.8, minSize: 0.22, maxSize: 0.34, rise: 0.06, spin: 1.2 };
const FUEL_CORE = {
  near: 0.3, far: 0.6, minSize: 0.2, maxSize: 0.3, rise: 0, spin: 1,
  mode: SmokeMode.Fire, primary: FIRE.yellow, secondary: FIRE.yellow,
};

/** Scatter by the golden angle. Launch from a quarter of the way out, then let drag stop each lobe at its own edge. */
function fuelLobes(
  core: FxCore, x: number, y: number, z: number, R: number, floor: number, nearFloor: boolean,
  profile: typeof FUEL_EDGE, count: number, span: number,
): void {
  const { near, far, minSize, maxSize, rise, spin, mode, primary, secondary } = profile;
  const smoke = mode === SmokeMode.Backlit;
  const kick = 0.75 * FUEL_DRAG;
  const n = Math.ceil(count);
  for (let i = 0; i < n; i++) {
    const size = rand(minSize, maxSize) * R;
    const a = i * 2.39996 + rand(-0.4, 0.4);
    const up = nearFloor ? rand(0, 0.85) * ((i % 3) / 2) : rand(-0.9, 0.9);
    const flat = Math.sqrt(1 - up * up);
    const d = Math.max(0, R * rand(near, far) - size);
    const dx = Math.cos(a) * flat * d, dy = up * d, dz = Math.sin(a) * flat * d;
    core.smoke.begin(i % 2 ? primary : secondary, smoke ? 0.55 : 1, core.birth, rand(0.75, 1.25) * span,
      size * 0.8, size, FUEL_DRAG, rise * R * FUEL_DRAG, smoke ? 0.5 : 0.03, mode);
    core.smoke.add(x + dx * 0.25, Math.max(y + dy * 0.25, floor + size * 0.4), z + dz * 0.25,
      dx * kick, dy * kick, dz * kick, rand(-spin, spin));
  }
}

/** The front stops expanding in a few frames. Behind it the fire rolls in place and smoke climbs out of the burn. */
function fuelAirFire(core: FxCore, x: number, y: number, z: number, R: number, r: Recipe, floor: number, nearFloor: boolean, density: number): void {
  const b = core.birth;
  const s = core.smoke;
  const k = Math.min(density, 1.6);
  const life = r.fireLife ?? 1;
  // Back to front: smoke, the edge of the fire, its body, its heart.
  fuelLobes(core, x, y, z, R, floor, nearFloor, FUEL_SMOKE, r.smoke * k, 2.5 * life);
  s.begin(FUEL_GLOW, 1, b, 0.3, 1.1 * R, 1.3 * R, 7, 0, 0.75, SmokeMode.Glow);
  s.add(x, y, z, 0, 0, 0, 0);
  fuelLobes(core, x, y, z, R, floor, nearFloor, FUEL_EDGE, 18 * k, 0.6 * life);
  fuelLobes(core, x, y, z, R, floor, nearFloor, FUEL_BODY, 12 * k, 1.05 * life);
  fuelLobes(core, x, y, z, R, floor, nearFloor, FUEL_CORE, 6 * k, 0.2);

  // What is left burning: tongues rooted where the fire reached, and wisps of fuel hanging over them.
  let n = Math.ceil((r.lingerFlames ?? 0) * k);
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + rand(-0.4, 0.4);
    const d = R * 0.92 * Math.sqrt((i + 0.5) / n);
    const size = rand(0.06, 0.12) * R;
    s.begin(i % 2 ? FIRE.orange : FIRE.amber, 1, b + rand(0.02, 0.1), rand(1.1, 1.9) * life, size * 0.7, size, 4, 0.1 * R, 0.03, SmokeMode.Flame);
    s.add(x + Math.cos(a) * d, nearFloor ? floor + 0.05 : y + rand(-0.4, 0.4) * R, z + Math.sin(a) * d, 0, 0, 0, rand(-1.5, 1.5));
  }
  const st = core.streaks.begin(SPARK.ember, b + 0.03, 1, 0, -1e6, 0.06, 0.4, 2, 0.5);
  n = Math.ceil(r.embers * k);
  for (let i = 0; i < n; i++) {
    const a = rand(0, 6.2832);
    const d = R * 0.95 * Math.sqrt(Math.random());
    st.setLife(rand(0.9, 2) * life);
    st.add(x + Math.cos(a) * d, (nearFloor ? floor : y) + rand(0.02, 0.4) * R, z + Math.sin(a) * d,
      rand(-1, 1), rand(0.5, 2.5), rand(-1, 1), rand(0.02, 0.045));
  }
}

/**
 * A few low lobes hold the point of impact. The rest rise into the smoke.
 */
function lobes(
  s: FxCore['smoke'], x: number, y: number, z: number, R: number, count: number, spread: number, push: number, rise: number, minY: number,
): void {
  for (let i = 0; i < count; i++) {
    randomInBall(spread * R);
    // Start tightly grouped. Uneven radial kicks pull the silhouette apart as the core burns out.
    const drive = push * rand(1.35, 2.15);
    const lift = Math.abs(_p.y);
    const height = minY + _p.y * 0.31;
    s.add(x + _p.x * 0.62, Math.max(y + _p.y * 0.72, height), z + _p.z * 0.62,
      _p.x * drive, lift * drive + rise * R, _p.z * drive, rand(-2.4, 2.4));
  }
}

/** The smoke catches the first flash on thermal blasts, then disperses within two seconds. */
export function smokeColumn(core: FxCore, x: number, y: number, z: number, R: number, count: number, hotFront = false): void {
  const b = core.birth;
  const s = core.smoke;
  const n = Math.min(count, 10);
  for (let i = 0; i < n; i++) {
    // Keep the roots together and separate the tops. The last wisps arrive after the flash.
    const a = i * 2.4 + rand(-0.5, 0.5);
    const k = rand(0.68, 1.15);
    const dx = Math.cos(a) * R, dz = Math.sin(a) * R;
    s.begin(i % 3 ? SMOKE.mid : SMOKE.dark, (hotFront ? 0.47 : 0.32) / k, b + i * 0.028, rand(0.8, 1.55),
      0.10 * R, (hotFront ? 0.44 : 0.34) * R * k, 2.5, 1.1 + 0.1 * R, 0.51, hotFront ? SmokeMode.Backlit : SmokeMode.Lit);
    s.add(x + dx * 0.08, y + 0.11 * R, z + dz * 0.08, dx * 0.6 * k, rand(0.62, 1.44) * R, dz * 0.6 * k, rand(-1, 1));
  }
}

/** Blast wave kicking dust out along the floor, under everything else. */
export function groundDust(core: FxCore, x: number, floorY: number, z: number, R: number, count: number): void {
  const s = core.smoke;
  const b = core.birth;
  const n = Math.min(count, 16);
  const speed = 2.3 * R;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.2832 + rand(-0.2, 0.2);
    const c = Math.cos(a);
    const d = Math.sin(a);
    const size = R * rand(0.13, 0.23);
    const out = speed * rand(0.74, 1.12);
    s.begin(i % 3 ? SMOKE.dust : SMOKE.mid, 0.23, b + rand(0, 0.055), rand(0.45, 0.86),
      size * 0.42, size, 4, 0.5, 0.56, SmokeMode.Soot);
    s.add(x + c * 0.16 * R, floorY + size * 0.42, z + d * 0.16 * R, c * out, size * rand(0.5, 1.4), d * out, rand(-1.6, 1.6));
  }
}

export function embers(core: FxCore, x: number, y: number, z: number, spread: number, count: number, color: Rgb = SPARK.ember): void {
  const s = core.streaks.begin(color, core.birth, 1, 3.2, -1e6, 0.03, 0.22, 1.6, 0.5);
  for (let i = 0; i < count; i++) {
    s.setLife(rand(1, 2));
    s.add(x + rand(-spread, spread) * 0.5, y + rand(0, spread) * 0.4, z + rand(-spread, spread) * 0.5,
      rand(-spread, spread) * 2.2, rand(0.5, 2) * spread, rand(-spread, spread) * 2.2, rand(0.012, 0.03));
  }
}

function debrisStreaks(core: FxCore, x: number, y: number, z: number, count: number, speed: number, floor: number): void {
  const s = core.streaks.begin(SPARK.orange, core.birth, 0.5, -20, floor, 0.028, 1.85);
  for (let i = 0; i < count; i++) {
    const v = speed * rand(0.55, 1);
    const a = rand(0, 6.2832);
    const up = rand(0.05, 1);
    const h = Math.sqrt(1 - up * up);
    s.add(x, y, z, Math.cos(a) * h * v, up * v, Math.sin(a) * h * v, rand(0.013, 0.032));
  }
}

function darkDebris(core: FxCore, x: number, y: number, z: number, count: number, speed: number, floor: number): void {
  const c = core.chips.begin('shard', CHIP.debris, core.birth, 1, -20, floor, 0.3, 0.55);
  const h = 5.5 * speed;
  const v = 11 * speed;
  for (let i = 0; i < count; i++) {
    c.add(x, y, z, rand(-h, h), rand(1, v), rand(-h, h), rand(0.08, 0.2) * Math.max(speed, 0.8), rand(-12, 12), rand(-12, 12), rand(-12, 12));
  }
}

/** A few coherent fingers of debris break through the flash. Smaller knots follow the leading shard. */
function ejecta(core: FxCore, x: number, floor: number, z: number, R: number, scale: number, face?: THREE.Vector3): void {
  const n = Math.min(6, Math.ceil(4 * scale));
  const size = Math.min(12, R);
  const turn = rand(0, Math.PI * 2);
  const s = core.smoke;
  const c = core.chips.begin('shard', CHIP.debris, core.birth, 1.4, -20, floor, 0.25, 0.5);
  for (let i = 0; i < n; i++) {
    const a = turn + (i + rand(-0.23, 0.23)) * 6.2832 / n;
    const vx = (Math.cos(a) + (face?.x ?? 0)) * size;
    const vz = (Math.sin(a) + (face?.z ?? 0)) * size;
    const vy = rand(0.72, 1.55) * size;
    c.add(x, floor + 0.15, z, vx * 1.6, vy * 1.8, vz * 1.6, size * 0.028, rand(-13, 13), 8, -11);
    for (let j = 0; j < 3; j++) {
      const drive = 2.35 - j * 0.61;
      const width = size * (0.105 + j * 0.042);
      s.begin(j === 0 ? SMOKE.dark : SMOKE.mid, 0.44 - j * 0.08, core.birth + 0.012 * j,
        rand(0.36, 0.61), width * 0.32, width, 4.2, -4.5, 0.46, SmokeMode.Backlit);
      s.add(x, floor + width * 0.44, z, vx * drive, vy * drive, vz * drive, rand(-2, 2));
    }
  }
}

/** Wireframe shock sphere: life and reach taken straight from the spec, reaching ~75% of the blast. */
function shockSphere(core: FxCore, x: number, y: number, z: number, radius: number, r: Recipe): void {
  const white = core.shockColor;
  core.shock.add(x, y, z, white, core.now, r.shockLife, 0.4, radius * r.shockReach, r.fire === FLAME ? 0.52 : 0.85, r.shockCut);
}

/** Pale dust the wall lifts, and what a shell throws up from a floor that is not earth. */
const WALL_DUST = hot(0xb4b6b8, 0.95);
export const EARTH = { puff: hot(0x8a7964, 0.95), dark: hot(0x5e5246, 0.95), pale: hot(0xa29684, 0.95), chunk: CHIP.dirt, grit: hot(0x7a6a55, 0.8) };
export const RUBBLE = { puff: hot(0xa3aab2, 0.95), dark: hot(0x747c86, 0.95), pale: hot(0xbcc2c8, 0.95), chunk: CHIP.debris, grit: CHIP.grey };

/** Small Quiver heads already fire a shell. Add only its pressure front, without a second explosion or impulse. */
export function thermoPulse(core: FxCore, position: THREE.Vector3, radius: number): void {
  const { x, y, z } = position;
  const w = SHOCK_WALLS.thermoRocket!;
  // A Nano crosses its whole reach in 13 ms. A full frame of pre-roll would skip the expansion.
  core.walls.add(x, y, z, core.now - 0.004, w.speed, radius * w.reach, core.floorAt(x, y, z), 0.9, 0.65, 0, w.warmth, true);
}

/**
 * The wall of air leaving a blast: one thin shell (the layer draws the bending and the faint haze) and low rings of dust
 * that each start when the wall gets to them. No line along the floor: where the shell meets the ground is only the
 * shell's own low haze and this dust. All of it is booked here, on the frame of the blast, and runs on the world clock.
 */
function shockWall(core: FxCore, x: number, y: number, z: number, R: number, floor: number, nearFloor: boolean, w: WallSpec): void {
  const now = w.sonic ? core.birth : core.now;
  const reach = R * w.reach;
  const start = R * w.start;
  core.walls.add(x, y, z, now, w.speed, reach, floor, w.opacity, w.refraction, start, w.warmth, w.sonic);
  if (!nearFloor) return;
  const s = core.smoke;
  for (let j = 0; j < w.dustRings; j++) {
    const r = start + (reach - start) * ((j + 0.6) / w.dustRings);
    const birth = now + (r - start) / w.speed;
    // Fewer and bigger the further out, so every ring costs about the same and the far ones still close.
    const n = Math.min(40, Math.max(8, Math.round(r * 1.5)));
    // Thinner the further out, as the wall is.
    const fade = 1 - 0.7 * (j / w.dustRings);
    // A bomb's rings are a hundred metres round: its puffs are fewer to the metre and bigger for it.
    const size = Math.max(0.5, 0.05 * R + 0.022 * r) * (1 + Math.max(0, r - 26) * 0.012);
    const out = (w.dustOut ?? w.speed * 0.2) * fade;
    const turn = rand(0, 6.2832);
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * 6.2832 + rand(-0.18, 0.18);
      const c = Math.cos(a);
      const d = Math.sin(a);
      // Low, wide and very soft: a skirt of dust the eye sees through, not a row of balls. Lifted clear of the floor by
      // half its size so the ground does not cut a flat bottom on it.
      const k = rand(0.6, 1.25);
      s.begin(WALL_DUST, 0.11 * fade * w.opacity, birth, rand(0.4, 0.8), size * 0.5 * k, size * 1.45 * k, 3.4, 0.4, 0.55, SmokeMode.Lit);
      s.add(x + c * r, floor + size * 0.45 * k, z + d * r, c * out, rand(0.2, 0.9), d * out, rand(-1, 1));
    }
  }
}

/**
 * The flying knee's shockwave (`KNEE_BOOM`): one ease-out refracting pressure wall centred on the contact point
 * (0 to ~4.5 m across in 0.12 s, fading out by 0.25 s) plus 2 dust rings racing out along the floor when the hit is
 * within 1.2 m of the floor. The spinning heel leaves the floor dust off.
 */
export function kneeBoom(core: FxCore, position: THREE.Vector3, floorDust = true): void {
  const { x, y, z } = position;
  const floor = core.floorAt(x, y, z);
  const K = KNEE_BOOM;
  // Real-time clock: the shockwave blasts out violently over 0.12 s even while world time is snapped to 0.01x.
  const bReal = core.realNow - 0.006;
  core.realWalls.addEaseOut(x, y, z, bReal, K.expand, K.life, K.reach, floor, K.opacity, K.refraction, K.start, K.warmth);
  if (!floorDust) return;
  const b = core.now - 0.006;
  const above = y - floor;
  if (floor <= -1e5 || above > K.floorMax || above < -0.3) return;
  const s = core.smoke;
  for (let j = 0; j < K.dustRings; j++) {
    const r = j === 0 ? K.reach * 0.32 : K.reach * 0.64;
    const delay = j === 0 ? 0.008 : 0.036;
    const n = 14 + j * 6;
    const fade = 1 - 0.28 * j;
    const size = 0.36 + 0.14 * j;
    const out = (13.0 - 3.0 * j) * fade;
    const turn = rand(0, 6.2832);
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * 6.2832 + rand(-0.18, 0.18);
      const c = Math.cos(a);
      const d = Math.sin(a);
      const k = rand(0.65, 1.25);
      s.begin(WALL_DUST, 0.28 * fade, b + delay, rand(0.32, 0.56), size * 0.5 * k, size * 1.6 * k, 4.2, 0.35, 0.55, SmokeMode.Lit);
      s.add(x + c * r, floor + size * 0.42 * k, z + d * r, c * out, rand(0.2, 0.75), d * out, rand(-1.2, 1.2));
    }
  }
}

/**
 * What a shell landing throws up: a column of earth straight up, a crown rolling out of its top, and chunks on long
 * arcs. Brown where the floor is dirt, grey dust and broken stone on anything else. Gone inside three seconds.
 */
function fountain(core: FxCore, x: number, z: number, floor: number, R: number, scale: number, f: Fountain, base: number, surface: SurfaceKind): void {
  const pal = surface === 'dirt' ? EARTH : RUBBLE;
  const b = core.birth;
  const s = core.smoke;
  const k = Math.sqrt(clamp(R / base, 0.5, 2)) * Math.sqrt(Math.min(scale, 2));
  const up = f.speed * k;
  const w = 0.11 * R;
  const puffs = Math.min(72, Math.ceil(f.puffs * Math.min(scale, 1.6)));
  for (let i = 0; i < puffs; i++) {
    const t = i / puffs;
    // The first two thirds climb as the column, the last third leans out as the crown and falls sooner.
    const crown = t > 0.66;
    const a = rand(0, 6.2832);
    const lean = crown ? rand(0.4, 0.9) : rand(0, 0.2);
    const v = up * (crown ? rand(0.5, 0.8) : rand(0.35, 1.15));
    const life = crown ? rand(1.4, 2.2) : rand(1.6, 2.9);
    // Wisps, not balls: a wide spread of sizes (small dense knots among big thin veils), the bigger the thinner, three
    // tones, and a soft edge so the outline frays instead of cutting a round silhouette against the sky.
    const grow = rand(0.55, 1.35);
    const tone = i % 3 === 0 ? pal.dark : i % 3 === 1 ? pal.puff : pal.pale;
    s.begin(tone, 0.44 / (0.45 + grow * 0.55), b + t * 0.07, life, w * rand(0.5, 1.1) * grow, w * rand(1.9, 3.5) * grow, 1.9, -5.5, rand(0.42, 0.62), SmokeMode.Lit);
    s.add(
      x + Math.cos(a) * w * rand(0, 0.8), floor + w * 0.5, z + Math.sin(a) * w * rand(0, 0.8),
      Math.cos(a) * v * lean, v, Math.sin(a) * v * lean, rand(-0.8, 0.8),
    );
  }
  // Chunks: thrown higher than they go out, so they hang over the hole and rain back round it.
  const n = Math.min(180, Math.ceil(f.chunks * Math.min(scale, 1.6)));
  const big = core.chips.begin('shard', pal.chunk, b, 3.2, -20, floor, 0.22, 0.5);
  for (let i = 0; i < n; i++) {
    const a = rand(0, 6.2832);
    const out = rand(1.5, 9) * k;
    big.add(x, floor + 0.2, z, Math.cos(a) * out, rand(11, 32) * k, Math.sin(a) * out, rand(0.08, 0.3) * k, rand(-12, 12), rand(-12, 12), rand(-12, 12));
  }
  const grit = core.chips.begin('gem', pal.grit, b, 1.8, -20, floor, 0.2, 0.5);
  for (let i = 0; i < n; i++) {
    const a = rand(0, 6.2832);
    const out = rand(2, 13) * k;
    grit.add(x, floor + 0.2, z, Math.cos(a) * out, rand(6, 24) * k, Math.sin(a) * out, rand(0.04, 0.11) * k, rand(-9, 9), rand(-9, 9), rand(-9, 9));
  }
  // The haze the column leaves standing over the hole.
  for (let i = 0; i < 6; i++) {
    s.begin(i % 2 ? pal.puff : pal.pale, 0.16, b + 0.25 + i * 0.08, rand(2.2, 3.2), w * rand(1.3, 1.9), w * rand(3, 4.2), 1.2, 0.5, 0.6, SmokeMode.Lit);
    randomInBall(w * 1.6);
    s.add(x + _p.x, floor + w * (1 + i * 0.5), z + _p.z, _p.x * 0.6, rand(0.4, 1.2), _p.z * 0.6, rand(-0.4, 0.4));
  }
}

export function explosion(core: FxCore, position: THREE.Vector3, options: Omit<ExplosionOptions, 'kind'> & { kind?: ExplosionRecipeKind }): void {
  const kind: ExplosionRecipeKind = options.kind ?? 'rocket';
  if (kind === 'nuke') {
    nuke(core, position, options as ExplosionOptions);
    return;
  }
  const r = RECIPES[kind] ?? ROCKET;
  const R = options.radius;
  const scale = options.scale ?? 1;
  const { x, y, z } = position;
  const floor = core.floorAt(x, y, z);
  const reach = clamp(R / r.base, 0.4, 2.5);

  // Thin overlapping secondary particles, keeping flash, light, shock radius, duration and crater intact.
  const density = scale * core.blastDetail(R);
  if (r.smoke && !r.fuelAir) smokeColumn(core, x, y, z, R * (r.hellfire ? 0.62 : 1), Math.ceil(r.smoke * density), r.fire === FLAME);
  const nearFloor = y - floor < R * 0.75;
  if (r.dust && nearFloor && !r.fuelAir) groundDust(core, x, floor, z, R, Math.ceil(12 * density));
  if (r.fountain && nearFloor) {
    fountain(core, x, z, floor, R, density, r.fountain, r.base, core.surfaceAt(x, y, z));
    groundDust(core, x, floor, z, R * 1.5, 16);
  }
  const wall = SHOCK_WALLS[kind];
  if (wall) shockWall(core, x, y, z, R, floor, nearFloor, wall);

  if (r.fuelAir) {
    fuelAirFire(core, x, y, z, R * r.fireScale, r, floor, nearFloor, density);
  } else if (r.fire) {
    // Leave room for Hellfire's chip storm around the fireball.
    const fireR = (r.hellfire ? 0.61 : 1) * R * r.fireScale * Math.sqrt(scale);
    fireball(core, x, y, z, fireR, r.fire, floor, density, r.fireLife ?? 1);
    if (r.lingerFlames) {
      const s = core.smoke;
      const birth = core.birth;
      const mode = r.fire === FLAME ? SmokeMode.Flame : SmokeMode.Energy;
      const count = Math.ceil(r.lingerFlames * Math.min(density, 1.6));
      for (let i = 0; i < count; i++) {
        const t = i / count;
        const pick = Math.random();
        const col = pick < 0.55 ? r.fire.outer : r.fire.mid;
        s.begin(col, 1, birth + 0.06 + t * 0.22, rand(0.45, 0.95), 0.08 * fireR, 0.17 * fireR, 2.4, 0.24 * fireR, 0.03, mode);
        randomInBall(0.34 * fireR);
        s.add(
          x + _p.x,
          Math.max(y + Math.abs(_p.y) * 0.5, floor + 0.12 * fireR),
          z + _p.z,
          _p.x * 1.35,
          rand(0.55, 1.15) * fireR * 0.45,
          _p.z * 1.35,
          rand(-1.5, 1.5),
        );
      }
    }
  }

  // Chips land where the blast happened; speed follows the radius, so reach still matches the blast.
  // Keep the faceted debris and its counts, but let the bright core read between the pieces.
  const speed = Math.sqrt(reach) * 1.45;
  const sizeK = Math.sqrt(scale);
  for (const [color, count] of r.chips) {
    const n = Math.round(count * density);
    if (r.hellfire) hellfireBurst(core, x, y, z, color, n, floor, speed, sizeK * 0.15);
    else chipBurst(core, x, y, z, color, n, floor, speed, sizeK * 0.92);
  }
  if (r.debris) {
    darkDebris(core, x, y, z, Math.ceil(r.debris * density), speed, floor);
    if (r.fire === FLAME && !r.fountain && nearFloor && y - floor < R * 0.25 && R >= 3) ejecta(core, x, floor, z, R, density, options.normal);
    debrisStreaks(core, x, y, z, Math.ceil(r.debris * 1.4 * density), 34 * speed, floor);
  }
  if (r.sparks) {
    const s = core.streaks.begin(r.sparkColor, core.birth, 0.5, -20, floor, 0.028, 1.3);
    const n = Math.round(r.sparks * density);
    const h = 18 * speed;
    const v = 25 * speed;
    for (let i = 0; i < n; i++) s.add(x, y, z, rand(-h, h), rand(0, v), rand(-h, h), rand(0.02, 0.04));
  }
  if (r.embers && !r.fuelAir) embers(core, x, y, z, Math.max(1, R * 0.3), Math.ceil(r.embers * density));

  if (r.shockReach > 0) shockSphere(core, x, y, z, R, r);

  // Frame one: hard white core and thin rays. Gone in three frames, it is the "crack" of the envelope.
  const coreR = R * 0.27 * (r.hellfire ? 0.62 : 1) * Math.sqrt(scale);
  const b = core.now;
  core.flashes.star(x, y, z, r.flash, coreR, b, r.lingerFlames ? 0.1 : 0.067, 0, 0, 0.45, 0.6, 30);
  core.flashes.star(x, y, z, RAY, coreR * 3.8, b, 0.05, 13, 0.07, 0.75, 0.3, 12);
  if (r.lingerFlames) {
    core.flashes.star(x, y, z, FIRE.amber, coreR * 2.2, b, 0.14, 10, 0.06, 0.65, 0.4, 18);
  }

  // A fuel-air charge kicks: a jagged white star over half the blast, two frames of it even at 30 fps.
  if (r.fuelAir) core.flashes.star(x, y, z, r.flash, R * 0.5, b, 0.06, 11, 0.5, 0.5, 0.7, 30);

  if (r.shockReach > 0 && nearFloor) {
    core.waves.add(x, floor + 0.06, z, 0, 1, 0, core.waveColor, r.fire === FLAME ? 0.13 : 0.23, b, r.shockLife * 1.6, R, 0.006, 1, 0);
  }

  const render = core.ctx.render;
  render.lights.flash(position, r.light, 7 * r.lightGain, Math.max(R * 3, 6), kind === 'thermobaric' ? 0.85 : r.lingerFlames ? 0.55 : 0.32);

  // The lasting mark (craters.ts): on the face it struck, or the ground under it. Only a blast too small for one, or a
  // renderer without them, still leaves the old flat scorch.
  if (r.scorch > 0 && blastMark(core.ctx, position, R, kind, options.normal)) {
    // Laid.
  } else if (r.scorch > 0 && nearFloor && R > 1) {
    _p.set(x, floor + 0.02, z);
    render.decals.add('scorch', _p, UP, R * r.scorch, rand(0, 6.2832));
  } else if (options.normal && r.scorch > 0) {
    render.decals.add('scorch', position, options.normal, Math.max(R * r.scorch, 0.5), rand(0, 6.2832));
  }

  const cam = render.camera.position;
  const near = clamp(1 - cam.distanceTo(position) / (R * 3.5));
  if (near > 0) {
    render.post.chromatic(0.012 * near, 0.14);
    render.post.radialBlur(0.05 * near, 0.12);
    core.shimmer.add(x, y, z, R * 0.7, core.now, 0.8, 1, 0);
    core.shimmer.add(x, y, z, R * 1.1, core.now, 0.2, 1, 1);
  }
}

/**
 * The top of the ladder. A white frame, a real fireball that climbs on a stem, a ground wave that
 * rolls past the player, and enough chips to make everything before it look small.
 */
function nuke(core: FxCore, position: THREE.Vector3, options: ExplosionOptions): void {
  const R = options.radius;
  const scale = options.scale ?? 1;
  const { x, y, z } = position;
  const floor = core.floorAt(x, y, z);
  const b = core.birth;
  const n = core.now;
  const s = core.smoke;

  const render = core.ctx.render;
  if (!options.externalFront) {
    render.post.flash(0xffffff, 2.4, 1.5);
    render.post.chromatic(0.03, 0.7);
    render.post.radialBlur(0.12, 0.6);
  }
  render.lights.flash(position, 0xffe2b0, 40, R * 4, 2.2);

  const reveal = options.revealBodies;
  groundDust(core, x, floor, z, R * (reveal ? 0.14 : 1.6), 40);
  if (reveal) s.blast.set(x, y, z, b + 1);

  // Stem first, so everything hot later draws over it.
  for (let i = 0; i < 38; i++) {
    const t = i / 38;
    s.begin(i % 2 ? NUKE_DARK : NUKE_SMOKE, 0.42, b + t * 0.5, rand(5, 8), 0.09 * R, 0.2 * R, 0.5, 0.05 * R, 0.24, SmokeMode.Soot);
    s.add(x + rand(-0.09, 0.09) * R, y + t * 0.16 * R, z + rand(-0.09, 0.09) * R, rand(-1, 1), (0.12 + t * 0.4) * R, rand(-1, 1), rand(-0.3, 0.3));
  }
  // Cap: a dome that rolls outward as it climbs. Rim puffs rise slower than the crown.
  for (let i = 0; i < 64; i++) {
    const a = rand(0, 6.2832);
    const rim = Math.sqrt(Math.random());
    const c = Math.cos(a) * rim * 0.5 * R;
    const d = Math.sin(a) * rim * 0.5 * R;
    s.begin(i % 3 ? NUKE_SMOKE : NUKE_DARK, 0.42, b + 0.2, rand(5, 8.5), 0.12 * R, 0.25 * R, 0.55, 0.05 * R, 0.24, SmokeMode.Soot);
    s.add(x + c * 0.5, y + 0.34 * R, z + d * 0.5, c * 0.5, (0.72 - rim * 0.3) * R, d * 0.5, rand(-0.25, 0.25));
  }

  // Fire layers on a slower clock than a rocket's: this is the one explosion allowed to linger.
  fireball(core, x, y + 0.1 * R, z, R * 0.9, FLAME, floor, 4, 7);
  for (let i = 0; i < 30; i++) {
    const t = i / 30;
    const r = Math.random();
    s.begin(r < 0.3 ? FIRE.red : r < 0.75 ? FIRE.orange : FIRE.amber, 1, b + 0.03 * i, rand(1.6, 3), 0.1 * R, 0.2 * R, 0.55, 0.05 * R, 0.03, SmokeMode.Fire);
    s.add(x + rand(-0.2, 0.2) * R, y + (0.1 + t * 0.25) * R, z + rand(-0.2, 0.2) * R, rand(-3, 3), (0.4 + t * 0.26) * R, rand(-3, 3), rand(-1, 1));
  }

  if (reveal) s.blast.w = 0;
  const chipSpeed = reveal ? 1 : 2.6;
  const counts = reveal ? 60 : Math.round(420 * Math.min(scale, 2));
  hellfireBurst(core, x, y, z, CHIP.yellow, counts, floor, chipSpeed, 0.24);
  hellfireBurst(core, x, y, z, CHIP.amber, counts, floor, chipSpeed, 0.24);
  hellfireBurst(core, x, y, z, CHIP.orange, counts, floor, chipSpeed, 0.24);
  hellfireBurst(core, x, y, z, CHIP.red, counts, floor, chipSpeed, 0.24);
  sparkCone(core, x, y, z, 0, 1, 0, SPARK.yellow, reveal ? 48 : 400, floor, reveal ? 28 : 70, 0.8, 0.09, 1.4);
  embers(core, x, y + 0.2 * R, z, R * (reveal ? 0.07 : 0.4), reveal ? 80 : 300);

  if (!options.externalFront) {
    core.shock.add(x, y, z, core.shockColor, n, 0.5, 0.5, R * 1.2, 1, 0.5);
    core.shock.add(x, y, z, core.shockColor, n + 0.14, 0.7, 0.5, R * 2.2, 0.8, 0.8);
    core.waves.add(x, floor + 0.1, z, 0, 1, 0, core.waveColor, 0.6, n, 1.1, R * 2.6, 0.01, 1, 0);
    core.waves.add(x, floor + 0.1, z, 0, 1, 0, CHIP.amber, 0.7, n + 0.12, 1.5, R * 2, 0.012, 1, 0);
  }

  core.flashes.star(x, y, z, FIRE.core, R * 0.8, n, 0.3, 0, 0, 0.6, 0.7, 60);
  core.flashes.star(x, y, z, FIRE.amber, R * 2, n, 0.16, 16, 0.05, 0.7, 0.4, 20);

  if (!blastMark(core.ctx, position, R, 'nuke')) {
    _p.set(x, floor + 0.02, z);
    render.decals.add('scorch', _p, UP, R * 0.6, rand(0, 6.2832));
  }
  core.shimmer.add(x, y, z, reveal ? R * 0.15 : R, core.now, 3, 1.2, 0);
  core.shimmer.add(x, y, z, R * (reveal ? 0.15 : 1.6), core.now, 0.6, 1.6, 1);
}
