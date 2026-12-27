/**
 * The two swordsmen of Overtime (docs/notes/duelists.md): the Retainer, the light one, and the Incumbent, the heavy one.
 * Pure data, read by the baker, the character library and the game.
 */
import { HumanoidBone as B, type GoreRegion } from '../rig';

export const BLADE_IDS = ['ot_retainer', 'ot_incumbent'] as const;
export type BladeId = (typeof BLADE_IDS)[number];
export const isBladeId = (id: string): id is BladeId => id === 'ot_retainer' || id === 'ot_incumbent';

/** Both bodies' proportions, as `archetypes.ts` has them and the armour is cut to. */
export const BLADE_BODY = {
  ot_retainer: { scale: 1.07, bulk: 1.06, reach: 1.04 },
  /** Wide at the shoulder and narrow at the hip: heavy, never fat. */
  ot_incumbent: { scale: 1.2, bulk: 1.36, reach: 1.04, neck: 1.3, hips: 0.84 },
} as const;

/**
 * Every piece that comes off by itself: the bone it rides, the part of him it covers, and its strength in health points.
 * A bullet spends the piece it strikes and nothing behind it is hurt until that piece has gone, so these numbers are what
 * "hard to shoot down" is made of. The knight wears more pieces, and each is worth two to three of the samurai's.
 */
type Row = readonly [bone: number, region: GoreRegion, hp: number, facing?: 'front' | 'back'];

const RETAINER = {
  kabuto: [B.head, 'head', 210],
  menpo: [B.head, 'head', 90, 'front'],
  doFront: [B.chest, 'chest', 270, 'front'],
  doBack: [B.chest, 'chest', 170, 'back'],
  waist: [B.spine, 'abdomen', 200],
  sodeL: [B.upperArmL, 'armL', 130],
  sodeR: [B.upperArmR, 'armR', 130],
  koteL: [B.foreArmL, 'forearmL', 90],
  koteR: [B.foreArmR, 'forearmR', 90],
  handL: [B.handL, 'handL', 45],
  handR: [B.handR, 'handR', 45],
  skirtFront: [B.hips, 'abdomen', 90, 'front'],
  skirtL: [B.hips, 'abdomen', 80],
  skirtR: [B.hips, 'abdomen', 80],
  skirtBack: [B.hips, 'abdomen', 80, 'back'],
  thighL: [B.thighL, 'legL', 90, 'front'],
  thighR: [B.thighR, 'legR', 90, 'front'],
  shinL: [B.shinL, 'shinL', 90, 'front'],
  shinR: [B.shinR, 'shinR', 90, 'front'],
  footL: [B.footL, 'footL', 40],
  footR: [B.footR, 'footR', 40],
} as const satisfies Record<string, Row>;

const INCUMBENT = {
  helm: [B.head, 'head', 1000],
  bevor: [B.neck, 'head', 380, 'front'],
  breast: [B.chest, 'chest', 1700, 'front'],
  backplate: [B.chest, 'chest', 1100, 'back'],
  plackart: [B.spine, 'abdomen', 1100],
  faulds: [B.hips, 'abdomen', 480],
  tassetL: [B.hips, 'abdomen', 210],
  tassetR: [B.hips, 'abdomen', 210],
  pauldronL: [B.upperArmL, 'armL', 340],
  pauldronR: [B.upperArmR, 'armR', 300],
  rerebraceL: [B.upperArmL, 'armL', 180],
  rerebraceR: [B.upperArmR, 'armR', 180],
  couterL: [B.foreArmL, 'forearmL', 150],
  couterR: [B.foreArmR, 'forearmR', 150],
  vambraceL: [B.foreArmL, 'forearmL', 210],
  vambraceR: [B.foreArmR, 'forearmR', 210],
  gauntletL: [B.handL, 'handL', 120],
  gauntletR: [B.handR, 'handR', 120],
  cuisseL: [B.thighL, 'legL', 280],
  cuisseR: [B.thighR, 'legR', 280],
  poleynL: [B.shinL, 'shinL', 150],
  poleynR: [B.shinR, 'shinR', 150],
  greaveL: [B.shinL, 'shinL', 240],
  greaveR: [B.shinR, 'shinR', 240],
  sabatonL: [B.footL, 'footL', 110],
  sabatonR: [B.footR, 'footR', 110],
} as const satisfies Record<string, Row>;

export type RetainerSlot = keyof typeof RETAINER;
export type IncumbentSlot = keyof typeof INCUMBENT;
export type BladeSlot = RetainerSlot | IncumbentSlot;

export const BLADE_SLOTS: { readonly [K in BladeId]: Readonly<Record<string, Row>> } = { ot_retainer: RETAINER, ot_incumbent: INCUMBENT };
export const bladeSlots = (id: BladeId): BladeSlot[] => Object.keys(BLADE_SLOTS[id]) as BladeSlot[];
