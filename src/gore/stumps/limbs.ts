/**
 * Torn limb stumps, fitted and mounted (gore overhaul 2, stage 2c; docs/notes/stumps.md, "Limb stumps"). `limb.ts`
 * builds the models; this file says which one a hit gives, how big a body's limb is at each joint, and where a stump sits
 * on a body and on the limb that left it.
 *
 *   const joint = limbJointOf(bone)!;                          // 'elbow' for a forearm bone
 *   const tear = chooseLimbTear(damage);                       // the same on every co-op screen
 *   const fit = limbFitFor(char.archetype, char.rig, bone);
 *   const mesh = buildLimbStump(joint, tear, 'body', fit, { patch, look, charred, mirror: limbIsRight(bone) });
 *   placeLimbStump(mesh, char.rig, bone, 'body');              // then char.attachProp(parent, mesh, true)
 *
 * A stump is one mesh, one material, one draw. It carries three levels of detail (`propLodsMap`, which `Character.setLod`
 * reads) and a far-batch copy with its colours painted in (`registerFarPropGeometry`).
 */
import * as THREE from 'three';
import type { DamageInfo } from '../../core/contracts';
import { propLodsMap, registerFarPropGeometry } from '../../characters/Character';
import { HumanoidBone as B, type RigDef } from '../../characters/rig';
import { seedOf } from '../torso';
import { bakeSeenAttributes } from './far';
import { STUMP_FITS } from './index';
import { limbFarSoup, limbSoup, LIMB_JOINTS, LIMB_R, LIMB_TEARS, type LimbDetail, type LimbJoint, type LimbSide, type LimbTear } from './limb';
import { stumpMaterial, stumpMaterialInfo, type StumpPatch } from './material';

export { LIMB_JOINTS, LIMB_TEARS, type LimbJoint, type LimbSide, type LimbTear } from './limb';

const JOINT_OF: Readonly<Record<number, LimbJoint>> = {
  [B.upperArmL]: 'shoulder', [B.upperArmR]: 'shoulder', [B.foreArmL]: 'elbow', [B.foreArmR]: 'elbow', [B.handL]: 'wrist', [B.handR]: 'wrist',
  [B.thighL]: 'hip', [B.thighR]: 'hip', [B.shinL]: 'knee', [B.shinR]: 'knee', [B.footL]: 'ankle', [B.footR]: 'ankle',
};

/** The joint a humanoid's bone comes off at: a forearm bone leaves at the elbow. Null for anything that is not a limb. */
export const limbJointOf = (bone: number): LimbJoint | null => JOINT_OF[bone] ?? null;

/** His right side: the stump is the left's, mirrored. */
export const limbIsRight = (bone: number): boolean => (bone >= B.upperArmR && bone <= B.handR) || (bone >= B.thighR && bone <= B.footR);

/**
 * Which tear a hit leaves. Read only from what crosses the co-op wire with the cut (the type, the gun, the point in
 * millimetres, the amount and the force in tenths), so every screen picks the same one with nothing new sent.
 * A shotgun or a blast shreds; a heavy round snaps the bone; a blade or a club tears across; the rest is by where it hit.
 */
export function chooseLimbTear(d: Pick<DamageInfo, 'type' | 'source' | 'point' | 'amount'> & { force?: number }): LimbTear {
  const h = seedOf(d) % 8;
  if (d.type === 'pellet' || d.type === 'explosive') return h < 6 ? 'shred' : 'flap';
  if (d.type === 'slash' || d.type === 'melee') return h < 5 ? 'flap' : 'pull';
  // As the wire carries them: in tenths.
  const heavy = Math.round(d.amount * 10) >= 1500 || Math.round((d.force ?? 0) * 10) >= 1000;
  if (heavy) return h < 5 ? 'snap' : h < 7 ? 'flap' : 'pull';
  return h < 3 ? 'pull' : h < 5 ? 'snap' : h < 7 ? 'flap' : 'shred';
}

/** A limb at one joint: its half width and half depth in metres across the stump's own frame, and what covers it each side of the cut. */
export interface LimbFit {
  r: readonly [number, number];
  /** The covering on the body's side of the joint, and on the limb's: skin, a sleeve, a glove, a boot. sRGB. */
  body: THREE.ColorRepresentation;
  limb: THREE.ColorRepresentation;
}

type FitRow = readonly [rx: number, rz: number, body: number, limb: number];
type FitRows = Readonly<Record<LimbJoint, FitRow>>;

/**
 * Fits for the humanoid cast of flesh, read off their meshes in the sandbox (`/?sandbox=limbstumps`,
 * `__limbstumps.measureAll()`): the limb's half width and half depth just past each joint, and the colours baked on the
 * vertices each side of it. One row a joint; a body's left and right are the same to within a few millimetres.
 * The Husk's colours are set by hand from its head stump's (its skin is raw red and pale in patches, and their mean is a
 * pink that is neither). Checked by eye on the Trooper and the Husk; the rest are as measured.
 */
export const LIMB_FITS: Readonly<Record<string, FitRows>> = {
  husk: { shoulder: [0.056, 0.054, 0x8a1a16, 0x8a1a16], elbow: [0.039, 0.040, 0x8a1a16, 0x8a1a16], wrist: [0.037, 0.037, 0x8a1a16, 0x94887b], hip: [0.080, 0.112, 0x614f42, 0x94887b], knee: [0.052, 0.055, 0x94887b, 0x8a1a16], ankle: [0.032, 0.037, 0x8a1a16, 0x94887b] },
  trooper: { shoulder: [0.081, 0.076, 0x232a34, 0x3a4f61], elbow: [0.050, 0.052, 0x323e4e, 0x415064], wrist: [0.032, 0.030, 0x3a4350, 0x252222], hip: [0.091, 0.117, 0x232a34, 0x303b4b], knee: [0.050, 0.065, 0x333e4f, 0x3f4e61], ankle: [0.047, 0.053, 0x333842, 0x121214] },
  gunner: { shoulder: [0.103, 0.097, 0x403126, 0x36312c], elbow: [0.070, 0.074, 0x45392d, 0x41352b], wrist: [0.048, 0.048, 0x3c332a, 0x262323], hip: [0.108, 0.144, 0x3e3328, 0x45392d], knee: [0.055, 0.068, 0x2b2824, 0x312d28], ankle: [0.061, 0.047, 0x362f2d, 0x463a2e] },
  brute: { shoulder: [0.109, 0.137, 0x4b4245, 0x4f2d2b], elbow: [0.079, 0.091, 0x2c3037, 0x2d3036], wrist: [0.043, 0.043, 0x2b2b2e, 0x272424], hip: [0.161, 0.165, 0x232222, 0x2e333a], knee: [0.079, 0.102, 0x2b3036, 0x423032], ankle: [0.051, 0.073, 0x423637, 0x121315] },
  stalker: { shoulder: [0.055, 0.075, 0x3a2b54, 0x262132], elbow: [0.067, 0.067, 0x262232, 0x474455], wrist: [0.033, 0.032, 0x25202f, 0x0e0e0f], hip: [0.093, 0.114, 0x252030, 0x272233], knee: [0.042, 0.069, 0x272233, 0x2f283c], ankle: [0.052, 0.058, 0x27252f, 0x111114] },
  rocketeer: { shoulder: [0.092, 0.077, 0x28302a, 0x3a4742], elbow: [0.054, 0.055, 0x343d39, 0x303834], wrist: [0.032, 0.034, 0x313632, 0x252222], hip: [0.101, 0.114, 0x262c28, 0x333b36], knee: [0.056, 0.071, 0x343d38, 0x3e4d45], ankle: [0.050, 0.051, 0x27272c, 0x111114] },
  sniper: { shoulder: [0.049, 0.086, 0x33382f, 0x3f4436], elbow: [0.053, 0.058, 0x333930, 0x2f3328], wrist: [0.034, 0.033, 0x2c2d26, 0x262323], hip: [0.083, 0.120, 0x23261e, 0x32372e], knee: [0.052, 0.070, 0x343930, 0x31362b], ankle: [0.053, 0.058, 0x232227, 0x121214] },
  riot: { shoulder: [0.103, 0.097, 0x1d2638, 0x232e47], elbow: [0.059, 0.058, 0x1b2230, 0x222e48], wrist: [0.036, 0.035, 0x272e41, 0x262323], hip: [0.115, 0.136, 0x12141a, 0x1c2332], knee: [0.067, 0.075, 0x1c2332, 0x212c44], ankle: [0.049, 0.059, 0x282d3a, 0x111114] },
  leaper: { shoulder: [0.053, 0.064, 0x9e487f, 0x865e69], elbow: [0.040, 0.040, 0x75555e, 0x815c67], wrist: [0.027, 0.028, 0x895a63, 0x7b6976], hip: [0.070, 0.098, 0x865b6b, 0x8d616c], knee: [0.052, 0.058, 0x886a77, 0x886d7a], ankle: [0.032, 0.045, 0x7b525d, 0x8a5d68] },
  bomber: { shoulder: [0.056, 0.075, 0x776c56, 0x605644], elbow: [0.047, 0.048, 0x7c715a, 0x726753], wrist: [0.034, 0.030, 0x8e826b, 0x9f937b], hip: [0.084, 0.107, 0x423915, 0x302d25], knee: [0.053, 0.063, 0x312f25, 0x333127], ankle: [0.049, 0.052, 0x322f27, 0x131212] },
  burner: { shoulder: [0.110, 0.103, 0x39342c, 0x35332f], elbow: [0.080, 0.086, 0x201d17, 0x2e2a21], wrist: [0.038, 0.039, 0x574e3d, 0x463423], hip: [0.127, 0.153, 0x3a3227, 0x353127], knee: [0.088, 0.104, 0x413b30, 0x595140], ankle: [0.049, 0.061, 0x3f3b37, 0x101012] },
  warden: { shoulder: [0.072, 0.084, 0x5b5a55, 0x5e5d55], elbow: [0.054, 0.057, 0x131314, 0x41403e], wrist: [0.040, 0.037, 0x4c4b47, 0x0d0d0f], hip: [0.094, 0.127, 0x16181c, 0x131314], knee: [0.057, 0.074, 0x131314, 0x363534], ankle: [0.052, 0.059, 0x3a393b, 0x121214] },
  juggernaut: { shoulder: [0.180, 0.258, 0x2b2a2a, 0x3a3633], elbow: [0.150, 0.141, 0x212126, 0x36373c], wrist: [0.155, 0.141, 0x393a3f, 0x3e3a35], hip: [0.229, 0.259, 0x1f1d1b, 0x312e2d], knee: [0.190, 0.216, 0x393633, 0x3a3634], ankle: [0.173, 0.196, 0x3b3734, 0x111113] },
  contractor: { shoulder: [0.063, 0.074, 0x2e3136, 0x191a1e], elbow: [0.051, 0.061, 0x181a1d, 0x26282c], wrist: [0.033, 0.033, 0x2e3136, 0x35373d], hip: [0.100, 0.116, 0x202226, 0x1a1b1f], knee: [0.050, 0.066, 0x18191c, 0x2c2e33], ankle: [0.047, 0.056, 0x393b40, 0x121214] },
  bailiff: { shoulder: [0.060, 0.077, 0x27292d, 0x101113], elbow: [0.051, 0.056, 0x2d1516, 0x212327], wrist: [0.033, 0.031, 0x232529, 0x1a1a1c], hip: [0.090, 0.121, 0x393c41, 0x101114], knee: [0.049, 0.069, 0x101114, 0x1e2025], ankle: [0.051, 0.054, 0x171719, 0x0e0e10] },
  bailiffHeavy: { shoulder: [0.099, 0.097, 0x2d1d1f, 0x24262b], elbow: [0.062, 0.060, 0x121013, 0x212327], wrist: [0.036, 0.036, 0x25272c, 0x1a1a1d], hip: [0.117, 0.136, 0x484c52, 0x101113], knee: [0.067, 0.070, 0x101113, 0x1e2024], ankle: [0.050, 0.058, 0x232225, 0x0e0e0f] },
  civilian: { shoulder: [0.063, 0.078, 0x9e9b97, 0x958979], elbow: [0.054, 0.054, 0x9a8d7d, 0x8d8173], wrist: [0.039, 0.039, 0x988c7c, 0xab836a], hip: [0.083, 0.111, 0x584b40, 0x303640], knee: [0.056, 0.064, 0x303641, 0x313742], ankle: [0.048, 0.052, 0x28221f, 0x121111] },
  press: { shoulder: [0.057, 0.089, 0x225bc5, 0x333b48], elbow: [0.051, 0.061, 0x363e4c, 0x343c48], wrist: [0.031, 0.032, 0x6e5954, 0xb27659], hip: [0.088, 0.122, 0x2f3239, 0x46494f], knee: [0.057, 0.068, 0x45484e, 0x45494f], ankle: [0.048, 0.052, 0x26262a, 0x111214] },
  // The seven that came with the Sump and the Bile Spitter, as measured. The Bloater's hips are buried in its girth and read
  // nothing, so they take its knees' size.
  spitter: { shoulder: [0.102, 0.063, 0x937f60, 0xb69d99], elbow: [0.048, 0.049, 0xbbcac7, 0xa0adaa], wrist: [0.032, 0.033, 0x191c21, 0x1a1e23], hip: [0.099, 0.129, 0x4d3e26, 0x1a1d22], knee: [0.064, 0.070, 0x1a1d22, 0x191d22], ankle: [0.050, 0.049, 0x1a1e23, 0x0f1013] },
  butcher: { shoulder: [0.136, 0.131, 0x727b7c, 0xaca9a5], elbow: [0.109, 0.104, 0xb6bdb9, 0x77828b], wrist: [0.092, 0.112, 0x7c8993, 0xbbc9c4], hip: [0.156, 0.176, 0x1c2025, 0x1a1e23], knee: [0.101, 0.122, 0x191d21, 0x1a1e23], ankle: [0.063, 0.068, 0x1a1d22, 0x101113] },
  bloater: { shoulder: [0.137, 0.095, 0xdae2db, 0xcdd8d3], elbow: [0.078, 0.097, 0xd3ddd7, 0xd4ddd7], wrist: [0.053, 0.092, 0xdbe2dc, 0xe4efe8], hip: [0.135, 0.136, 0xe6e5df, 0xe6e5df], knee: [0.135, 0.136, 0xc4cbca, 0xc4cbca], ankle: [0.103, 0.113, 0xbcc2c3, 0xbcc2c4] },
  clone_haywire: { shoulder: [0.093, 0.073, 0x504f4d, 0x7e6b6b], elbow: [0.051, 0.053, 0x9e2320, 0xb37874], wrist: [0.045, 0.039, 0x5f6060, 0xc7d5d0], hip: [0.098, 0.129, 0x1e2024, 0x121516], knee: [0.063, 0.078, 0x111415, 0x1d1f22], ankle: [0.048, 0.054, 0x303236, 0x121315] },
  howler: { shoulder: [0.072, 0.051, 0x996064, 0xb2c1be], elbow: [0.040, 0.043, 0xbececa, 0xaebdb9], wrist: [0.029, 0.028, 0xb1bfbd, 0x9d898a], hip: [0.081, 0.099, 0x1a1d22, 0x1b1f24], knee: [0.067, 0.066, 0x1a1e23, 0x25292d], ankle: [0.034, 0.043, 0x98a1a5, 0xa4adb0] },
  lurker: { shoulder: [0.071, 0.041, 0xf0f2e6, 0xe8eee8], elbow: [0.033, 0.034, 0xeef4ec, 0xe1e6df], wrist: [0.021, 0.021, 0xe3e9e2, 0xb4bab8], hip: [0.066, 0.097, 0x2f3236, 0xc8cdc8], knee: [0.036, 0.049, 0xf4f9f1, 0xeef3eb], ankle: [0.025, 0.029, 0xd4dcda, 0x9ea3a3] },
  turned_bailiff: { shoulder: [0.086, 0.070, 0x40403e, 0x101214], elbow: [0.052, 0.054, 0x101114, 0x212327], wrist: [0.033, 0.032, 0x232429, 0x1a1a1d], hip: [0.090, 0.120, 0x373a3e, 0x101113], knee: [0.048, 0.069, 0x101114, 0x202226], ankle: [0.049, 0.060, 0x181719, 0x0e0e10] },
  // The regular troops' light bodies and the bomb suit, as measured.
  bombSuit: { shoulder: [0.110, 0.117, 0x3f4f43, 0x475a4c], elbow: [0.073, 0.072, 0x415345, 0x415345], wrist: [0.052, 0.049, 0x36453a, 0x29302a], hip: [0.126, 0.156, 0x3d4b3e, 0x3d4f41], knee: [0.084, 0.103, 0x3b4c3f, 0x39493d], ankle: [0.050, 0.060, 0x252a26, 0x0d0d0e] },
  trooperLight: { shoulder: [0.093, 0.067, 0x374150, 0x2e4b56], elbow: [0.047, 0.055, 0x333f4f, 0x2f3948], wrist: [0.031, 0.033, 0x2e333c, 0x262323], hip: [0.093, 0.113, 0x242b35, 0x323d4c], knee: [0.056, 0.072, 0x2d3745, 0x2f3a49], ankle: [0.049, 0.056, 0x26262b, 0x111114] },
  spotterBody: { shoulder: [0.098, 0.071, 0x4a4531, 0x464130], elbow: [0.050, 0.058, 0x3b3a2c, 0x4a4531], wrist: [0.033, 0.035, 0x4c4934, 0x262323], hip: [0.097, 0.117, 0x3a3627, 0x464130], knee: [0.059, 0.075, 0x464130, 0x464130], ankle: [0.050, 0.058, 0x26262b, 0x111114] },
  deadeyeBody: { shoulder: [0.090, 0.066, 0x34313c, 0x2c2933], elbow: [0.045, 0.053, 0x2c2933, 0x2c2933], wrist: [0.031, 0.033, 0x232127, 0x1a1818], hip: [0.090, 0.110, 0x3a3a34, 0x3a3a34], knee: [0.055, 0.070, 0x3a3a34, 0x3a3a34], ankle: [0.049, 0.056, 0x26262b, 0x111114] },
  heavySniperBody: { shoulder: [0.100, 0.074, 0x33313b, 0x33313b], elbow: [0.052, 0.060, 0x33313b, 0x33313b], wrist: [0.034, 0.036, 0x26252c, 0x1a1818], hip: [0.099, 0.120, 0x2a2930, 0x33313b], knee: [0.060, 0.077, 0x33313b, 0x33313b], ankle: [0.050, 0.058, 0x26262b, 0x111114] },
  gunnerLight: { shoulder: [0.094, 0.077, 0x503e2f, 0x50463a], elbow: [0.057, 0.064, 0x504639, 0x4a4035], wrist: [0.035, 0.037, 0x42372c, 0x252222], hip: [0.098, 0.117, 0x392e25, 0x322d27], knee: [0.058, 0.068, 0x332e28, 0x38332d], ankle: [0.051, 0.049, 0x28272c, 0x111113] },
  // Endless Humans: Overtime flesh humanoids.
  outpost_commander: { shoulder: [0.072, 0.076, 0x2f3a36, 0x2f3a36], elbow: [0.050, 0.052, 0x2f3a36, 0x2f3a36], wrist: [0.032, 0.032, 0x121722, 0x16181c], hip: [0.090, 0.115, 0x2f3a36, 0x1d2329], knee: [0.052, 0.064, 0x1d2329, 0x1d2329], ankle: [0.048, 0.054, 0x16181c, 0x16181c] },
  ot_officer: { shoulder: [0.072, 0.076, 0x9b8d69, 0x9b8d69], elbow: [0.050, 0.052, 0x9b8d69, 0x9b8d69], wrist: [0.032, 0.032, 0x2a1f16, 0x2d1b11], hip: [0.090, 0.115, 0x9b8d69, 0x7c7257], knee: [0.052, 0.064, 0x7c7257, 0x7c7257], ankle: [0.048, 0.054, 0x2d1b11, 0x2d1b11] },
  ot_linked: { shoulder: [0.084, 0.082, 0xd8dfe6, 0x141820], elbow: [0.052, 0.054, 0x1c222c, 0xd8dfe6], wrist: [0.033, 0.032, 0xd8dfe6, 0x12161d], hip: [0.092, 0.118, 0x1c222c, 0x141820], knee: [0.054, 0.068, 0xd8dfe6, 0xd8dfe6], ankle: [0.049, 0.054, 0xd8dfe6, 0x11151c] },
  ot_rook: { shoulder: [0.068, 0.072, 0x5e6759, 0x5e6759], elbow: [0.048, 0.050, 0x2a2f2a, 0x5e6759], wrist: [0.031, 0.031, 0x5e6759, 0x1f2224], hip: [0.086, 0.110, 0x5e6759, 0x5e6759], knee: [0.050, 0.062, 0x2a2f2a, 0x5e6759], ankle: [0.046, 0.052, 0x5e6759, 0x1a1715] },
  ot_provost_coat: { shoulder: [0.086, 0.088, 0x4b5563, 0x4b5563], elbow: [0.058, 0.060, 0x4b5563, 0x4b5563], wrist: [0.036, 0.036, 0x4b5563, 0x121418], hip: [0.102, 0.128, 0x4b5563, 0x1d222b], knee: [0.058, 0.070, 0x1d222b, 0x1d222b], ankle: [0.052, 0.058, 0x121418, 0x121418] },
  ot_provost_tunic: { shoulder: [0.082, 0.084, 0x212733, 0x212733], elbow: [0.055, 0.057, 0x212733, 0x212733], wrist: [0.035, 0.035, 0x212733, 0x121418], hip: [0.098, 0.124, 0x212733, 0x181d26], knee: [0.056, 0.068, 0x181d26, 0x181d26], ankle: [0.051, 0.057, 0x121418, 0x121418] },
  ot_mp: { shoulder: [0.099, 0.097, 0x28303c, 0x191e26], elbow: [0.062, 0.060, 0x28303c, 0x28303c], wrist: [0.036, 0.036, 0x28303c, 0x13161c], hip: [0.115, 0.136, 0x191e26, 0x191e26], knee: [0.067, 0.072, 0x28303c, 0x28303c], ankle: [0.050, 0.058, 0x28303c, 0x13161c] },
  // The two swordsmen, the same way.
  ot_retainer: { shoulder: [0.106, 0.086, 0x26242c, 0x2c2228], elbow: [0.059, 0.062, 0x36343c, 0x3c2d36], wrist: [0.043, 0.046, 0x3c363d, 0x141419], hip: [0.107, 0.117, 0x1d1b21, 0x2a2932], knee: [0.070, 0.071, 0x221e25, 0x2d272f], ankle: [0.054, 0.055, 0x282228, 0x111114] },
  ot_incumbent: { shoulder: [0.132, 0.104, 0x23262d, 0x22171c], elbow: [0.072, 0.074, 0x363139, 0x3a2d34], wrist: [0.050, 0.056, 0x3c363e, 0x14141a], hip: [0.122, 0.134, 0x161015, 0x2e2b36], knee: [0.084, 0.086, 0x251e25, 0x2e2730], ankle: [0.061, 0.065, 0x2b262b, 0x111114] },
  // The Elite Troops: `__limbstumps.measure` on their bakes.
  elite_trooper: { shoulder: [0.102, 0.073, 0x262229, 0x191b23], elbow: [0.066, 0.069, 0x340f12, 0x1a1c23], wrist: [0.055, 0.054, 0x1b1d24, 0x18191e], hip: [0.103, 0.137, 0x21242b, 0x151820], knee: [0.062, 0.107, 0x171820, 0x161921], ankle: [0.061, 0.071, 0x18191e, 0x0e0e10] },
  elite_gunner: { shoulder: [0.117, 0.097, 0x262229, 0x1a1c23], elbow: [0.077, 0.083, 0x431415, 0x32363e], wrist: [0.053, 0.053, 0x1d2128, 0x191a1f], hip: [0.121, 0.160, 0x20232a, 0x161820], knee: [0.074, 0.123, 0x161a22, 0x161920], ankle: [0.062, 0.064, 0x19191e, 0x0e0e11] },
  elite_smg: { shoulder: [0.083, 0.061, 0x272128, 0x171b22], elbow: [0.059, 0.053, 0x161a22, 0x1a1a21], wrist: [0.056, 0.045, 0x20232b, 0x1b1c22], hip: [0.081, 0.114, 0x22252c, 0x161a22], knee: [0.061, 0.087, 0x201218, 0x221a20], ankle: [0.045, 0.055, 0x16161b, 0x0e0e10] },
  elite_lmg: { shoulder: [0.111, 0.094, 0x25222a, 0x191b22], elbow: [0.071, 0.078, 0x3c1214, 0x1a1d25], wrist: [0.053, 0.055, 0x1f1f26, 0x1a1b20], hip: [0.117, 0.152, 0x21232a, 0x161820], knee: [0.064, 0.117, 0x161921, 0x171920], ankle: [0.062, 0.062, 0x1a1a1f, 0x0e0e10] },
  elite_brute: { shoulder: [0.181, 0.130, 0x1f1d23, 0x1d1f27], elbow: [0.120, 0.111, 0x521818, 0x393e45], wrist: [0.112, 0.114, 0x24272f, 0x1a1b20], hip: [0.164, 0.199, 0x282c34, 0x171922], knee: [0.112, 0.184, 0x171820, 0x161920], ankle: [0.115, 0.105, 0x191b20, 0x0f0f11] },
  elite_rocketeer: { shoulder: [0.108, 0.093, 0x2c2931, 0x1a1c23], elbow: [0.073, 0.075, 0x43191b, 0x21242c], wrist: [0.045, 0.050, 0x1b1e25, 0x191a1f], hip: [0.109, 0.148, 0x20232a, 0x161921], knee: [0.070, 0.114, 0x181820, 0x171a21], ankle: [0.062, 0.066, 0x191a1e, 0x0e0e11] },
  elite_sniper: { shoulder: [0.092, 0.072, 0x242027, 0x1a1b22], elbow: [0.065, 0.066, 0x161921, 0x191b22], wrist: [0.064, 0.055, 0x23272f, 0x1a1b20], hip: [0.092, 0.105, 0x1f2229, 0x151820], knee: [0.056, 0.097, 0x161922, 0x18181f], ankle: [0.068, 0.066, 0x16161b, 0x0e0e10] },
  elite_riot: { shoulder: [0.133, 0.094, 0x21232b, 0x1b1c24], elbow: [0.089, 0.092, 0x1e2129, 0x252830], wrist: [0.059, 0.056, 0x1e2028, 0x1a1b20], hip: [0.134, 0.168, 0x20232a, 0x18171f], knee: [0.068, 0.139, 0x17171f, 0x171a21], ankle: [0.062, 0.070, 0x1b1d22, 0x0e0e10] },
  elite_warden: { shoulder: [0.103, 0.081, 0x2e262d, 0x171b22], elbow: [0.071, 0.071, 0x151920, 0x181b23], wrist: [0.051, 0.045, 0x1e2028, 0x191a20], hip: [0.102, 0.142, 0x20232a, 0x151921], knee: [0.068, 0.108, 0x161a22, 0x171920], ankle: [0.065, 0.073, 0x17181d, 0x0e0e11] },
  elite_flamer: { shoulder: [0.118, 0.103, 0x27262e, 0x181a22], elbow: [0.091, 0.086, 0x161921, 0x181a22], wrist: [0.054, 0.051, 0x1d2028, 0x1a1b20], hip: [0.123, 0.162, 0x22242b, 0x16171f], knee: [0.079, 0.124, 0x141820, 0x161820], ankle: [0.062, 0.071, 0x191a1e, 0x0e0e10] },
  elite_advisor: { shoulder: [0.106, 0.089, 0x2d1b21, 0x1a1d24], elbow: [0.068, 0.070, 0x262a33, 0x2a2d35], wrist: [0.050, 0.052, 0x1d2027, 0x191a1f], hip: [0.107, 0.137, 0x2f333b, 0x161921], knee: [0.065, 0.112, 0x161921, 0x1b1e26], ankle: [0.049, 0.059, 0x16161b, 0x0e0e10] },
};

/** A limb's skin stands this far outside the capsule that hits are tested against. */
const SKIN_OVER_CAPSULE: Readonly<Record<LimbJoint, number>> = { shoulder: 1.02, elbow: 0.98, wrist: 0.8, hip: 1.02, knee: 0.9, ankle: 0.82 };

/**
 * The fit of the limb that comes off at `bone`. An archetype with no row is fitted from its rig: the capsule its limb is
 * hit by, and the Trooper's colours.
 */
export function limbFitFor(archetype: string, rig: RigDef, bone: number): LimbFit {
  const joint = limbJointOf(bone);
  const row = joint ? LIMB_FITS[archetype]?.[joint] : undefined;
  if (row) return { r: [row[0], row[1]], body: row[2], limb: row[3] };
  const def = rig.bones[bone];
  const parent = def ? rig.bones[def.parent] : undefined;
  // A hand's and a foot's own capsule is a fist or a boot; the wrist and the ankle are the end of the bone above.
  const capsule = joint === 'wrist' || joint === 'ankle' ? parent?.hit?.radius : def?.hit?.radius;
  const r = (capsule ?? 0.06) * (joint ? SKIN_OVER_CAPSULE[joint] : 1);
  const col = STUMP_FITS[archetype]?.neckColor ?? 0x1e2125;
  return { r: [r, r], body: col, limb: col };
}

/** How far a shoulder's wound is turned out from the way the arm hung, as a share added to that direction. */
const SHOULDER_OUT = 0.75;
/**
 * How far along its own axis the limb's torn end sits from the joint, in limb radii. An upper arm carries the ball of the
 * shoulder with it, which reaches past the joint, and the end must stand out of that.
 */
const END_OUT: Readonly<Partial<Record<LimbJoint, number>>> = { shoulder: 0.5 };
const _own = new THREE.Vector3();
const _par = new THREE.Vector3();

/**
 * A stump's frame in the bind pose, in the frame of the bone it is mounted on (every bone's is the body's: the rig binds
 * with no turn). `y` is the stump's axis, out of what is left: on the body, down the limb that has gone (the bone above
 * continued, or at a shoulder or hip the way the limb hung); on the limb, back toward the body. `z` is as near the
 * body's front as that leaves, and `x` is square to both.
 */
export function limbFrame(rig: RigDef, bone: number, side: LimbSide, x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3): void {
  const def = rig.bones[bone]!;
  const joint = limbJointOf(bone);
  const kid = rig.bones.find(b => b.parent === bone);
  if (kid) _own.set(kid.offset[0], kid.offset[1], kid.offset[2]);
  else if (def.hit) _own.set(def.hit.to[0] - def.hit.from[0], def.hit.to[1] - def.hit.from[1], def.hit.to[2] - def.hit.from[2]);
  else _own.set(0, -1, 0);
  _own.normalize();
  _par.set(def.offset[0], def.offset[1], def.offset[2]).normalize();
  const root = joint === 'shoulder' || joint === 'hip';
  const end = joint === 'wrist' || joint === 'ankle';
  // An arm tears off a shoulder sideways as much as downward: the wound faces out from the trunk, between the two.
  if (joint === 'shoulder') _own.x += Math.sign(def.offset[0] || 1) * SHOULDER_OUT;
  _own.normalize();
  if (side === 'body') y.copy(root ? _own : _par);
  else y.copy(end ? _par : _own).negate();
  z.set(0, 0, 1).addScaledVector(y, -y.z);
  if (z.lengthSq() < 0.04) z.set(1, 0, 0).addScaledVector(y, -y.x);
  z.normalize();
  x.crossVectors(y, z).normalize();
}

interface GeometryMeta { joint: LimbJoint; tear: LimbTear; side: LimbSide }
const geometries = new Map<string, THREE.BufferGeometry>();
const geometryMeta = new WeakMap<THREE.BufferGeometry, GeometryMeta>();
const farGeometries = new Map<string, THREE.BufferGeometry>();

/** Find the paired cut even on a parent carrying two different torn limbs. */
export function mountedStump(parent: THREE.Object3D, side: LimbSide, bone?: number): THREE.Mesh | undefined {
  for (let i = parent.children.length - 1; i >= 0; i--) {
    const mesh = parent.children[i]!;
    const at = mesh.userData[LIMB_STUMP_TAG];
    if (at === undefined || (bone !== undefined && at !== bone)) continue;
    if (mesh instanceof THREE.Mesh && geometryMeta.get(mesh.geometry)?.side === side) return mesh;
  }
}

export const stumpTear = (mesh: THREE.Mesh): LimbTear | undefined => geometryMeta.get(mesh.geometry)?.tear;

/** How a stump is drawn by distance: up close, a few metres off, and far. `Character.setLod` picks. */
export const LIMB_LODS = 3;

/** One stump's geometry at a level of detail (0 up close, 1 a few metres off, 2 far). Built on first use and kept. */
export function limbStumpGeometry(joint: LimbJoint, tear: LimbTear, side: LimbSide, lod = 0): THREE.BufferGeometry {
  const level = Math.max(0, Math.min(LIMB_LODS - 1, lod));
  const key = `${joint}|${tear}|${side}|${level}`;
  let g = geometries.get(key);
  if (g) return g;
  g = (level === 2 ? limbFarSoup(joint, tear, side) : limbSoup(joint, tear, side, level as LimbDetail)).geometry();
  mendNormals(g);
  g.name = `stump:limb:${joint}:${tear}:${side}:${level}`;
  geometries.set(key, g);
  geometryMeta.set(g, { joint, tear, side });
  return g;
}

/**
 * A torn edge that passes exactly through a point of its grid leaves triangles of no area there, and a vertex only they
 * use has no normal to speak of. Such a vertex is given one straight out from the limb's axis.
 */
function mendNormals(g: THREE.BufferGeometry): void {
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
  for (let i = 0; i < nor.count; i++) {
    if (Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i)) > 0.5) continue;
    const x = pos.getX(i), z = pos.getZ(i), l = Math.hypot(x, z);
    if (l > 1e-6) nor.setXYZ(i, x / l, 0, z / l);
    else nor.setXYZ(i, 0, 1, 0);
  }
}

/** Triangles in a stump at a level of detail. */
export const limbStumpTriangles = (joint: LimbJoint, tear: LimbTear, side: LimbSide, lod = 0): number =>
  (lod >= 2 ? limbFarSoup(joint, tear, side) : limbSoup(joint, tear, side, lod as LimbDetail)).triangles;

/**
 * The far-batch copy: the far model with its colours painted in as they are seen (`aColor`, `aMat`), for
 * `Character.bakeFar` and `SeveredPart.bakeFar`, where the stump's own shader is not there to do it.
 */
export function limbStumpFarGeometry(joint: LimbJoint, tear: LimbTear, side: LimbSide, color: THREE.ColorRepresentation, look: 'fresh' | 'dead' = 'fresh', charred = false): THREE.BufferGeometry {
  const col = new THREE.Color(color);
  const key = `${joint}|${tear}|${side}|${col.getHexString()}|${look}|${charred ? 1 : 0}`;
  let g = farGeometries.get(key);
  if (g) return g;
  const s = limbFarSoup(joint, tear, side);
  g = s.geometry();
  mendNormals(g);
  const { aColor, aMat } = bakeSeenAttributes(s, col, WHITE, look, charred);
  g.setAttribute('aColor', aColor);
  g.setAttribute('aMat', aMat);
  g.name = `stumpFar:limb:${joint}:${tear}:${side}`;
  farGeometries.set(key, g);
  return g;
}

const WHITE = new THREE.Color(0xffffff);
const _cover = new THREE.Color();
const COVER_SHADE = 0.82;

registerFarPropGeometry(mesh => {
  const meta = geometryMeta.get(mesh.geometry);
  if (!meta) return null;
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const info = mat ? stumpMaterialInfo(mat) : undefined;
  if (!info) return null;
  return limbStumpFarGeometry(meta.joint, meta.tear, meta.side, info.neck, info.look, info.charred);
});

export interface LimbStumpOptions {
  /** `ctx.render.materials.patch`: the game's light. */
  patch?: StumpPatch;
  /** 'dead' is the Husk's dried dark flesh. */
  look?: 'fresh' | 'dead';
  /**
   * The charred look (gore overhaul 2, stage 3): burnt black and dry, no blood, no shine. Pass true for a stump made on a
   * body already burnt. A stump already on a body when it chars is switched by `charKit`, as every prop is.
   */
  charred?: boolean;
  /** His right side: the model is the left's, mirrored. */
  mirror?: boolean;
}

/** Tags a mesh as the stump of the limb that left at `bone`, so that a limb put back takes it off again (`Character.restoreLimb`). */
export const LIMB_STUMP_TAG = 'limbStumpOf';

/**
 * A limb stump as a mesh, scaled to the limb, ready to place (`placeLimbStump`) and mount. Geometry and material are
 * shared; the mesh is the only thing made per call.
 */
export function buildLimbStump(joint: LimbJoint, tear: LimbTear, side: LimbSide, fit: LimbFit, o: LimbStumpOptions = {}): THREE.Mesh {
  const lods = [limbStumpGeometry(joint, tear, side, 0), limbStumpGeometry(joint, tear, side, 1), limbStumpGeometry(joint, tear, side, 2)];
  // A shade under what was measured: the stump's skin is smoother than the cloth it continues, and reads lighter beside it.
  const cover = _cover.set(side === 'body' ? fit.body : fit.limb).multiplyScalar(COVER_SHADE);
  const material = stumpMaterial({ neck: cover, head: WHITE, look: o.look, charred: o.charred, limb: true }, o.patch);
  const mesh = new THREE.Mesh(lods[0], material);
  mesh.name = `stump:limb:${joint}:${tear}:${side}`;
  propLodsMap.set(mesh, lods);
  // Never so lopsided that the bone in it is a blade.
  const mean = (fit.r[0] + fit.r[1]) / 2;
  const rx = Math.min(Math.max(fit.r[0], mean * 0.8), mean * 1.2), rz = Math.min(Math.max(fit.r[1], mean * 0.8), mean * 1.2);
  mesh.scale.set((o.mirror ? -1 : 1) * rx / LIMB_R, mean / LIMB_R, rz / LIMB_R);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _m = new THREE.Matrix4();

/**
 * Puts a stump where it belongs in the frame of the bone it will hang on: for the body's side, the bone above the cut
 * (`rig.bones[bone].parent`), at the joint; for the limb's, the limb's own first bone (`bone`), at its origin.
 */
export function placeLimbStump(mesh: THREE.Object3D, rig: RigDef, bone: number, side: LimbSide): void {
  limbFrame(rig, bone, side, _x, _y, _z);
  mesh.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
  const def = rig.bones[bone]!;
  if (side === 'body') mesh.position.set(def.offset[0], def.offset[1], def.offset[2]);
  else mesh.position.copy(_y).multiplyScalar((END_OUT[limbJointOf(bone) ?? 'elbow'] ?? 0) * Math.abs(mesh.scale.y) * LIMB_R);
  mesh.userData[LIMB_STUMP_TAG] = bone;
  mesh.updateMatrix();
}

const _eye = new THREE.Vector3();
const _at = new THREE.Vector3();

/**
 * Lets a stump that hangs on something with no level of detail of its own (a loose limb) pick its own: up close within
 * `near` metres of the camera it is drawn from, the far model past `far`, the middle one between. It looks each time it
 * is drawn and changes for the next frame.
 */
export function limbStumpAutoLod(mesh: THREE.Mesh, near = 6, far = 24): void {
  const lods = propLodsMap.get(mesh);
  if (!lods) return;
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    const d = _eye.setFromMatrixPosition(camera.matrixWorld).distanceToSquared(_at.setFromMatrixPosition(mesh.matrixWorld));
    const want = lods[d < near * near ? 0 : d < far * far ? 1 : 2]!;
    if (mesh.geometry !== want) mesh.geometry = want;
  };
}

/** Builds one joint's limb stump meshes across tears, sides, and LODs into the geometry cache. */
export function warmLimbStumpsForJoint(joint: LimbJoint): void {
  for (const tear of LIMB_TEARS) for (const side of ['body', 'limb'] as const) {
    for (let lod = 0; lod < LIMB_LODS; lod++) limbStumpGeometry(joint, tear, side, lod);
  }
}

/** Builds every model at every level of detail, so that no cut waits for one. A few hundred milliseconds: call it at load. */
export function warmLimbStumps(): void {
  for (const joint of LIMB_JOINTS) warmLimbStumpsForJoint(joint);
}
