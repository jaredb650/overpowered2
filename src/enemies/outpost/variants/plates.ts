/**
 * What each subtype wears as armour: his own baked pieces (`PlateSpec.prop`), so what the player sees is what stops the round and
 * what comes off when it breaks. A plate's strength is a share of the man's health, as every plate's is (wounds/armour.ts).
 */
import { HumanoidBone as B, type GoreRegion } from '../../../characters/rig';
import type { VariantId } from '../../../characters/variants/looks';
import type { PlatePaint, PlateSpec } from '../../armor';
import { HELMET } from '../../wounds/armour';

const BLUE: PlatePaint = { body: 0x3c4a5c, rib: 0x27313f, edge: 0x5b6d82, bolt: 0x9aa4ae, stripe: 0x22d6c4 };
const IRON: PlatePaint = { body: 0x4a4238, rib: 0x3b352e, edge: 0x6b6154, bolt: 0xa09a90, stripe: 0xffb020 };
const RED: PlatePaint = { body: 0x4a2420, rib: 0x24262a, edge: 0x6c4a44, bolt: 0x9aa2aa, stripe: 0xc02a18 };
const PALE: PlatePaint = { body: 0xb4b7b4, rib: 0x6d7276, edge: 0xd6d8d4, bolt: 0x9aa4ae, stripe: 0x1fae86 };
const DRAB: PlatePaint = { body: 0x5e5a40, rib: 0x3b3a2c, edge: 0x837d5e, bolt: 0x9a9a8c, stripe: 0x9a5cff };
const SLATE: PlatePaint = { body: 0x43414c, rib: 0x26252c, edge: 0x6a6776, bolt: 0x9c9aa6, stripe: 0x9a5cff };
const GREEN: PlatePaint = { body: 0x394a42, rib: 0x2a3128, edge: 0x5f7368, bolt: 0x8f9a92, stripe: 0x10ffb0 };

/** `size` and `offset` are the piece's own, for the shards it breaks into. */
const piece = (
  prop: string, bone: number, regions: readonly GoreRegion[], hp: number, paint: PlatePaint,
  size: PlateSpec['size'], offset: PlateSpec['offset'], over: Partial<PlateSpec> = {},
): PlateSpec => ({ prop, bone, regions, hp, paint, size, offset, shape: 'slab', ...over });

/** A helmet by its model: the ordinary one's strength unless he paid for more. */
const helmet = (prop: string, paint: PlatePaint, hp = HELMET.hp): PlateSpec => ({ ...HELMET, prop, paint, hp });
const HELMETS = new Map<string, PlateSpec>();
/** A trooper's helmet, whichever of the shells he drew: one spec each, so a pooled body keeps its shards. */
export function trooperHelmet(model: string): PlateSpec {
  let spec = HELMETS.get(model);
  if (!spec) HELMETS.set(model, (spec = model === 'trooperHelmet' ? HELMET : helmet(model, BLUE)));
  return spec;
}

const sides = (make: (side: 'L' | 'R') => PlateSpec): PlateSpec[] => [make('L'), make('R')];
const LIMB = {
  upper: { L: B.upperArmL, R: B.upperArmR }, fore: { L: B.foreArmL, R: B.foreArmR }, thigh: { L: B.thighL, R: B.thighR }, shin: { L: B.shinL, R: B.shinR },
} as const;

const HEAVY: readonly PlateSpec[] = [
  piece('heavyChest', B.chest, ['chest'], 0.62, BLUE, [0.36, 0.34, 0.09], [0, 0.09, 0.13], { facing: 'front' }),
  helmet('heavyHelmet', BLUE, 0.42),
  ...sides(s => piece(`heavyShoulder${s}`, LIMB.upper[s], [`arm${s}`], 0.16, BLUE, [0.2, 0.2, 0.06], [0, -0.03, 0])),
  ...sides(s => piece(`heavyForearm${s}`, LIMB.fore[s], [`forearm${s}`], 0.14, BLUE, [0.13, 0.22, 0.05], [0, -0.13, 0])),
  ...sides(s => piece(`heavyThigh${s}`, LIMB.thigh[s], [`leg${s}`], 0.2, BLUE, [0.17, 0.28, 0.06], [0, -0.18, 0.08], { facing: 'front' })),
  ...sides(s => piece(`heavyShin${s}`, LIMB.shin[s], [`shin${s}`], 0.16, BLUE, [0.14, 0.32, 0.06], [0, -0.14, 0.07], { facing: 'front' })),
];

/** Steel strapped on over the bomb suit. The suit itself is no plate: it is `EnemyDef.suit`, and it stays. */
const BOMB: readonly PlateSpec[] = [
  piece('bombPlate', B.chest, ['chest'], 0.62, GREEN, [0.34, 0.34, 0.09], [0, 0.06, 0.22], { facing: 'front' }),
  ...sides(s => piece(`bombShoulder${s}`, LIMB.upper[s], [`arm${s}`], 0.24, GREEN, [0.26, 0.24, 0.07], [0, -0.02, 0])),
  ...sides(s => piece(`bombThigh${s}`, LIMB.thigh[s], [`leg${s}`], 0.24, GREEN, [0.18, 0.3, 0.06], [0, -0.2, 0.12], { facing: 'front' })),
];

/**
 * The wall on the Gun-Shield Brute's gun. A round meets it where it really is, so what shows past it can be shot; a blade or a
 * boot from his front meets it as well.
 */
export const WALL: PlateSpec = piece('gunShield', B.handR, ['handR', 'forearmR', 'armR', 'chest', 'abdomen'], 1.5, RED, [0.76, 0.92, 0.06], [0, 0.1, 0.3],
  { facing: 'front', tough: true, over: true });

/** Every subtype's plates, beyond what his base man wears of his own. The Brutes' suits are `ENEMIES.brute.plates`. */
export const VARIANT_PLATES: Partial<Record<VariantId, readonly PlateSpec[]>> = {
  heavyRifleman: HEAVY,
  machineGunner: [trooperHelmet('coveredHelmet')],
  lightGrenadier: [
    trooperHelmet('plainHelmet'),
    piece('shellBelt', B.chest, ['chest'], 0.17, BLUE, [0.2, 0.34, 0.06], [0, 0.09, 0.15], { facing: 'front', cookOff: 'blast' }),
  ],
  runner: [],
  doubleBarrel: [piece('facePlate', B.head, ['head'], 0.2, IRON, [0.2, 0.2, 0.05], [0, 0.09, 0.1], { facing: 'front' })],
  slugGunner: [
    piece('apronChest', B.chest, ['chest'], 0.5, IRON, [0.34, 0.35, 0.06], [0, 0.05, 0.2], { facing: 'front' }),
    helmet('gunnerHelmet', IRON),
    piece('apronHips', B.hips, ['abdomen'], 0.26, IRON, [0.36, 0.27, 0.05], [0, -0.06, 0.2], { facing: 'front' }),
  ],
  drumGunner: [
    piece('drumChest', B.chest, ['chest'], 0.72, IRON, [0.38, 0.36, 0.08], [0, 0.07, 0.19], { facing: 'front' }),
    helmet('drumHelmet', IRON, 0.42),
    ...sides(s => piece(`drumShoulder${s}`, LIMB.upper[s], [`arm${s}`], 0.2, IRON, [0.24, 0.22, 0.07], [0, -0.03, 0])),
  ],
  gunShieldBrute: [WALL],
  cannonBrute: [piece('shellRack', B.chest, ['chest'], 0.07, RED, [0.42, 0.5, 0.1], [0, 0.22, -0.36], { facing: 'back', cookOff: 'blast' })],
  heavyGrenadier: [
    piece('shellCross', B.chest, ['chest'], 0.15, GREEN, [0.3, 0.36, 0.06], [0, 0.09, 0.19], { facing: 'front', cookOff: 'blast' }),
    helmet('blastHelmet', GREEN, 0.36),
    piece('shellBeltHeavy', B.chest, ['chest'], 0.5, GREEN, [0.38, 0.4, 0.08], [0, 0.06, 0.15], { facing: 'front' }),
  ],
  smokeMan: [piece('smokeRack', B.chest, ['chest'], 0.2, GREEN, [0.3, 0.42, 0.09], [0, 0.08, -0.23], { facing: 'back', cookOff: 'smoke' })],
  flasher: [
    piece('flashRig', B.chest, ['chest'], 0.22, GREEN, [0.3, 0.26, 0.06], [0, 0.06, 0.16], { facing: 'front', cookOff: 'flash' }),
    helmet('flashHelmet', GREEN),
  ],
  combatMedic: [helmet('medicHelmet', PALE)],
  // A bodyguard: his front takes a magazine, and his back, where the scope is, takes nothing.
  sniperSpotter: [
    piece('spotterChest', B.chest, ['chest'], 0.62, DRAB, [0.36, 0.34, 0.09], [0, 0.09, 0.14], { facing: 'front' }),
    helmet('spotterHelmet', DRAB, 0.42),
    ...sides(s => piece(`spotterShoulder${s}`, LIMB.upper[s], [`arm${s}`], 0.18, DRAB, [0.2, 0.2, 0.06], [0, -0.03, 0])),
    ...sides(s => piece(`spotterThigh${s}`, LIMB.thigh[s], [`leg${s}`], 0.2, DRAB, [0.17, 0.28, 0.06], [0, -0.18, 0.08], { facing: 'front' })),
    ...sides(s => piece(`spotterShin${s}`, LIMB.shin[s], [`shin${s}`], 0.16, DRAB, [0.14, 0.32, 0.06], [0, -0.14, 0.07], { facing: 'front' })),
  ],
  heavySniper: [
    piece('recoilPlate', B.chest, ['chest'], 0.5, SLATE, [0.34, 0.32, 0.08], [0, 0.08, 0.14], { facing: 'front' }),
    helmet('cyclopsHelmet', SLATE, 0.4),
    piece('recoilShoulder', B.upperArmR, ['armR'], 0.26, SLATE, [0.24, 0.24, 0.08], [0, -0.02, 0]),
  ],
  ultraGrenadier: BOMB,
  ultraCannon: BOMB,
};
