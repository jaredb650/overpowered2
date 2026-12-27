/**
 * Generic head and neck stumps: what is left on any humanoid's neck when part of the head, or all of it, is gone.
 * Five partial decapitations and one neck hole, built in code once and fitted to a body by a handful of numbers.
 * Not wired into the game yet: docs/notes/stumps.md says how.
 *
 *   const mesh = buildStump('brainpan', fitFor('trooper'), ctx.render.materials.patch);
 *   char.standIn(headBone, mesh);                 // the five partial stumps sit on the head bone
 *
 * Space: metres on a body of scale 1, +Y up the neck, +Z the way he faces, +X his left. The five partial stumps have
 * their origin at the head joint (the `head` bone); the neck hole has its at the neck joint (the `neck` bone).
 */
import * as THREE from 'three';
import { registerFarPropGeometry } from '../../characters/Character';
import { sstep, type Soup } from './kit';
import { stumpMaterial, stumpMaterialInfo, type StumpPatch } from './material';
import { brainpan, jaw, neckhole, shear, shell, spike } from './models';
import { NECK_R } from './neck';
import { bakeSeenAttributes, farSoup } from './far';

export { stumpMaterial, type StumpLook, type StumpPatch } from './material';

export type PartialStumpKind = 'brainpan' | 'jaw' | 'shear' | 'shell' | 'spike';
export type StumpKind = PartialStumpKind | 'neckhole';
export const PARTIAL_STUMP_KINDS: readonly PartialStumpKind[] = ['brainpan', 'jaw', 'shear', 'shell', 'spike'];
export const STUMP_KINDS: readonly StumpKind[] = ['brainpan', 'jaw', 'shear', 'shell', 'spike', 'neckhole'];

/** The bone a stump is mounted on: its origin is that bone's joint. */
export const stumpSeat = (kind: StumpKind): 'head' | 'neck' => (kind === 'neckhole' ? 'neck' : 'head');

/** The head every stump is modelled on: half width, height of the crown over the head joint, half depth. */
export const UNIT_HEAD: readonly [number, number, number] = [0.092, 0.208, 0.108];
/** And its neck: a round column of this radius whose axis is `NECK_Z` behind the head joint. */
export const UNIT_NECK = NECK_R;
export const NECK_Z = -0.015;
const HEAD_Z = -0.004;

/** How a stump is fitted to one body. */
export interface StumpFit {
  /** The body's scale (`ArchetypeDef.proportions.scale`): the mesh is scaled by it. */
  scale: number;
  /** The neck at the cut, at scale 1: half width (x) and half depth (z). */
  neck: readonly [number, number];
  /** The head at scale 1: half width, height of the crown over the head joint, half depth. */
  head: readonly [number, number, number];
  /** What covers the neck, and the head: skin, or the hood over it. sRGB. */
  neckColor: THREE.ColorRepresentation;
  headColor: THREE.ColorRepresentation;
  /** 'dead' is dried dark flesh, for the Husk. */
  look?: 'fresh' | 'dead';
  /**
   * How far the neck hole stands higher than it is modelled, metres at scale 1, on a body whose collar or shoulders rise
   * over its neck joint and would bury it (the Juggernaut). Its foot stays where it was, inside the body.
   */
  rise?: number;
}

const builders: Record<StumpKind, () => Soup> = {
  brainpan, jaw, shear, shell, spike, neckhole,
};

const soups = new Map<StumpKind, Soup>();
const soup = (kind: StumpKind): Soup => {
  let s = soups.get(kind);
  if (!s) soups.set(kind, (s = builders[kind]()));
  return s;
};

/** Triangles in a stump. */
export const stumpTriangles = (kind: StumpKind): number => soup(kind).triangles;

const geometries = new Map<string, THREE.BufferGeometry>();
const geometryMeta = new WeakMap<THREE.BufferGeometry, { kind: StumpKind; fit: Pick<StumpFit, 'neck' | 'head' | 'rise'> }>();
const farGeometries = new Map<string, THREE.BufferGeometry>();

function makeWarp(kind: StumpKind, fit: Pick<StumpFit, 'neck' | 'head' | 'rise'>): (p: THREE.Vector3) => void {
  const onNeck = stumpSeat(kind) === 'neck';
  const rise = onNeck ? fit.rise ?? 0 : 0;
  const nx = fit.neck[0] / UNIT_NECK, nz = fit.neck[1] / UNIT_NECK;
  const hx = fit.head[0] / UNIT_HEAD[0], hy = fit.head[1] / UNIT_HEAD[1], hz = fit.head[2] / UNIT_HEAD[2];
  return p => {
    if (onNeck) {
      p.x *= nx; p.z *= nz;
      p.y += rise * sstep(-0.05, -0.02, p.y);
      return;
    }
    // Neck below the head joint, head above it, blended over the first few centimetres.
    const w = 1 - sstep(0, 0.05, p.y);
    const x = p.x * (hx + (nx - hx) * w);
    const zn = (p.z - NECK_Z) * nz + NECK_Z, zh = (p.z - HEAD_Z) * hz + HEAD_Z;
    p.set(x, p.y > 0 ? p.y * hy : p.y, zh + (zn - zh) * w);
  };
}

/** The geometry of `kind` fitted to a neck and head of these sizes. Built on first use and kept: call it at load. */
export function stumpGeometry(kind: StumpKind, fit: Pick<StumpFit, 'neck' | 'head' | 'rise'>): THREE.BufferGeometry {
  const onNeck = stumpSeat(kind) === 'neck';
  const rise = onNeck ? fit.rise ?? 0 : 0;
  const key = `${kind}|${fit.neck.join(',')}|${fit.head.join(',')}|${rise}`;
  let g = geometries.get(key);
  if (g) return g;
  g = soup(kind).geometry(makeWarp(kind, fit));
  g.name = `stump:${kind}`;
  geometries.set(key, g);
  geometryMeta.set(g, { kind, fit: { neck: fit.neck, head: fit.head, rise } });
  return g;
}

/**
 * Compact far-batch geometry (~60-150 triangles) for `kind` fitted to `fit`, with `aColor` (sRGB bytes) and `aMat`
 * already baked in for `Character.bakeFar` / `SeveredPart.bakeFar`. Cached by kind, size, colours, look and char.
 */
export function stumpFarGeometry(
  kind: StumpKind,
  fit: Pick<StumpFit, 'neck' | 'head' | 'rise' | 'neckColor' | 'headColor' | 'look'>,
  charred = false,
): THREE.BufferGeometry {
  const onNeck = stumpSeat(kind) === 'neck';
  const rise = onNeck ? fit.rise ?? 0 : 0;
  const neckCol = new THREE.Color(fit.neckColor);
  const headCol = new THREE.Color(fit.headColor);
  const look = fit.look ?? 'fresh';
  const key = `${kind}|${fit.neck.join(',')}|${fit.head.join(',')}|${rise}|${neckCol.getHexString()}|${headCol.getHexString()}|${look}|${charred ? 1 : 0}`;
  let g = farGeometries.get(key);
  if (g) return g;
  const s = farSoup(kind);
  g = s.geometry(makeWarp(kind, fit));
  const { aColor, aMat } = bakeSeenAttributes(s, neckCol, headCol, look, charred);
  g.setAttribute('aColor', aColor);
  g.setAttribute('aMat', aMat);
  g.name = `stumpFar:${kind}`;
  farGeometries.set(key, g);
  return g;
}

registerFarPropGeometry(mesh => {
  const gMeta = geometryMeta.get(mesh.geometry);
  if (!gMeta) return null;
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const mMeta = mat ? stumpMaterialInfo(mat) : undefined;
  if (!mMeta) return null;
  return stumpFarGeometry(gMeta.kind, {
    ...gMeta.fit,
    neckColor: mMeta.neck,
    headColor: mMeta.head,
    look: mMeta.look,
  }, mMeta.charred);
});

/**
 * A stump's colours as they are seen, sRGB in bytes with the body's own colours and the blood over them painted in: what
 * `Character.bakeFar` wants as `aColor` when a corpse is written into the far batch, where the stump's own shader is
 * not there to do it.
 */
export function stumpSeenColors(kind: StumpKind, fit: Pick<StumpFit, 'neckColor' | 'headColor' | 'look'>): THREE.BufferAttribute {
  return bakeSeenAttributes(soup(kind), fit.neckColor, fit.headColor, fit.look ?? 'fresh', false).aColor;
}

/**
 * A stump as a mesh, ready to mount: on the head bone for the five partial stumps, at the neck joint for the neck hole.
 * Geometry and material are shared; the mesh is the only thing made per call. `patch` is `ctx.render.materials.patch`.
 */
export function buildStump(kind: StumpKind, fit: StumpFit, patch?: StumpPatch): THREE.Mesh {
  const mesh = new THREE.Mesh(stumpGeometry(kind, fit), stumpMaterial({ neck: fit.neckColor, head: fit.headColor, look: fit.look }, patch));
  mesh.name = `stump:${kind}`;
  mesh.scale.setScalar(fit.scale);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Fits for the humanoid cast of flesh, read off their meshes in the sandbox (`__stumps.measure`: the neck's width just
 * under the head joint, the head's width at the brow and its height, and the colour baked on the neck's and the head's
 * vertices, lifted as the character shader lifts it; the Civilian's neck is his skin, not his white collar). `rise` is set
 * by eye where a collar buried the neck hole. The machines (Titan, TIAMAT, Skitter, Drone) have none: their stumps spark.
 */
export const STUMP_FITS: Readonly<Record<string, StumpFit>> = {
  husk: { scale: 1, neck: [0.067, 0.069], head: [0.091, 0.202, 0.107], neckColor: 0x7c3530, headColor: 0x94887b, look: 'dead' },
  trooper: { scale: 1, neck: [0.074, 0.076], head: [0.094, 0.207, 0.110], neckColor: 0x1e2125, headColor: 0x1a272b },
  gunner: { scale: 1.04, neck: [0.088, 0.091], head: [0.094, 0.207, 0.110], neckColor: 0x2b2722, headColor: 0x121214, rise: 0.03 },
  brute: { scale: 1.22, neck: [0.088, 0.090], head: [0.097, 0.200, 0.114], neckColor: 0x282728, headColor: 0x3f2727, rise: 0.07 },
  stalker: { scale: 1.06, neck: [0.062, 0.064], head: [0.102, 0.222, 0.116], neckColor: 0xa18b86, headColor: 0x3e2d55 },
  rocketeer: { scale: 1.02, neck: [0.079, 0.082], head: [0.095, 0.206, 0.112], neckColor: 0x2e3432, headColor: 0x1a352e },
  sniper: { scale: 1.1, neck: [0.088, 0.091], head: [0.102, 0.215, 0.116], neckColor: 0x2b2e27, headColor: 0x303230 },
  riot: { scale: 1.06, neck: [0.088, 0.091], head: [0.094, 0.207, 0.110], neckColor: 0x1e1d21, headColor: 0x121214 },
  leaper: { scale: 0.96, neck: [0.068, 0.070], head: [0.086, 0.195, 0.104], neckColor: 0x8b5a64, headColor: 0x8f7578 },
  bomber: { scale: 0.98, neck: [0.075, 0.078], head: [0.097, 0.210, 0.114], neckColor: 0x928977, headColor: 0x8c8271 },
  burner: { scale: 1.04, neck: [0.088, 0.091], head: [0.102, 0.222, 0.116], neckColor: 0x927f72, headColor: 0x746457, rise: 0.015 },
  warden: { scale: 1.08, neck: [0.062, 0.064], head: [0.096, 0.222, 0.112], neckColor: 0x2e2a2e, headColor: 0x675a44, rise: 0.025 },
  juggernaut: { scale: 1.72, neck: [0.088, 0.090], head: [0.090, 0.198, 0.106], neckColor: 0x212022, headColor: 0x453832, rise: 0.05 },
  contractor: { scale: 1, neck: [0.070, 0.072], head: [0.102, 0.222, 0.116], neckColor: 0x645752, headColor: 0x554a48 },
  bailiff: { scale: 1.04, neck: [0.078, 0.080], head: [0.102, 0.222, 0.116], neckColor: 0x141517, headColor: 0x181718, rise: 0.02 },
  bailiffHeavy: { scale: 1.08, neck: [0.078, 0.080], head: [0.102, 0.222, 0.116], neckColor: 0x1a1b1e, headColor: 0x181718, rise: 0.04 },
  civilian: { scale: 0.98, neck: [0.074, 0.076], head: [0.086, 0.221, 0.104], neckColor: 0x8a6a58, headColor: 0x795b4a },
  press: { scale: 1, neck: [0.062, 0.064], head: [0.086, 0.220, 0.104], neckColor: 0x373f4c, headColor: 0x614b41 },
  // The seven that came with the Sump and the Bile Spitter, measured as the rest were and held inside the cast's range (a
  // neck 0.8 to 1.35 and a head 0.9 to 1.15 of the unit's, so a stump's warp stays plain). The Bloater has no neck of its own
  // to read (its head sits on its shoulders), so it takes the Brute's; its colours, and the Lurker's pale ones, may want a nudge.
  spitter: { scale: 0.98, neck: [0.090, 0.092], head: [0.098, 0.211, 0.110], neckColor: 0x7d6839, headColor: 0x614b49 },
  butcher: { scale: 1.19, neck: [0.085, 0.087], head: [0.097, 0.205, 0.100], neckColor: 0xbe7d7a, headColor: 0x606768 },
  bloater: { scale: 1.05, neck: [0.088, 0.090], head: [0.090, 0.198, 0.100], neckColor: 0xbdc5c2, headColor: 0xbdc5c2 },
  clone_haywire: { scale: 1, neck: [0.090, 0.092], head: [0.104, 0.225, 0.120], neckColor: 0x877d7d, headColor: 0x5b6063 },
  howler: { scale: 1.05, neck: [0.090, 0.092], head: [0.093, 0.203, 0.101], neckColor: 0xaab7b5, headColor: 0x64686e },
  lurker: { scale: 1.15, neck: [0.060, 0.062], head: [0.086, 0.213, 0.109], neckColor: 0xe6e9df, headColor: 0xe2e5db },
  turned_bailiff: { scale: 1.04, neck: [0.070, 0.072], head: [0.104, 0.229, 0.115], neckColor: 0x7b7e7e, headColor: 0x474947 },
  // The regular troops' light bodies (docs/notes/troop-variants.md). The Trooper's own hood, and his neck with nothing over it.
  trooperLight: { scale: 1, neck: [0.074, 0.076], head: [0.094, 0.206, 0.110], neckColor: 0x1e2125, headColor: 0x1a2528 },
  spotterBody: { scale: 1.03, neck: [0.076, 0.078], head: [0.094, 0.206, 0.110], neckColor: 0x1e2022, headColor: 0x1b1c20 },
  deadeyeBody: { scale: 1.06, neck: [0.074, 0.076], head: [0.098, 0.212, 0.112], neckColor: 0x1e2022, headColor: 0x2c2933 },
  heavySniperBody: { scale: 1.07, neck: [0.078, 0.080], head: [0.094, 0.206, 0.110], neckColor: 0x1e2022, headColor: 0x1b1c20 },
  bombSuit: { scale: 1.08, neck: [0.09, 0.092], head: [0.105, 0.236, 0.123], neckColor: 0x232c26, headColor: 0x394a42 },
  gunnerLight: { scale: 1.04, neck: [0.082, 0.084], head: [0.095, 0.208, 0.112], neckColor: 0x292622, headColor: 0x1a1916 },
  // Endless Humans: Overtime flesh humanoids (ot_item9 is `stumps: 'machine'` and sparks instead).
  outpost_commander: { scale: 1.01, neck: [0.072, 0.074], head: [0.088, 0.214, 0.106], neckColor: 0xa68066, headColor: 0x9b765c },
  ot_officer: { scale: 1.01, neck: [0.072, 0.074], head: [0.088, 0.214, 0.106], neckColor: 0xa68066, headColor: 0x9b765c },
  ot_linked: { scale: 1.02, neck: [0.078, 0.080], head: [0.102, 0.222, 0.116], neckColor: 0x1c222c, headColor: 0xd8dfe6, rise: 0.025 },
  ot_rook: { scale: 0.99, neck: [0.070, 0.072], head: [0.098, 0.216, 0.114], neckColor: 0x565f52, headColor: 0x4b5347, rise: 0.015 },
  ot_provost_coat: { scale: 1.10, neck: [0.080, 0.082], head: [0.102, 0.222, 0.116], neckColor: 0x4b5563, headColor: 0xe2e8ee, rise: 0.035 },
  ot_provost_tunic: { scale: 1.10, neck: [0.078, 0.080], head: [0.102, 0.222, 0.116], neckColor: 0x212733, headColor: 0xe2e8ee, rise: 0.025 },
  ot_mp: { scale: 1.06, neck: [0.084, 0.086], head: [0.098, 0.216, 0.112], neckColor: 0x28303c, headColor: 0x191e26, rise: 0.035 },
  // The two swordsmen (docs/notes/duelists.md), under their armour.
  ot_retainer: { scale: 1.07, neck: [0.080, 0.082], head: [0.096, 0.206, 0.112], neckColor: 0x473738, headColor: 0x402223, rise: 0.02 },
  ot_incumbent: { scale: 1.2, neck: [0.088, 0.090], head: [0.100, 0.214, 0.114], neckColor: 0x442f30, headColor: 0x443a40, rise: 0.03 },
  // The Elite Troops: measured off their bakes (`__stumps.measure`), the neck taken inside their collars and `rise` to clear them.
  elite_trooper: { scale: 1.02, neck: [0.084, 0.086], head: [0.096, 0.210, 0.112], neckColor: 0x180f11, headColor: 0x251b1f, rise: 0.03 },
  elite_gunner: { scale: 1.05, neck: [0.090, 0.092], head: [0.096, 0.210, 0.112], neckColor: 0x1b0406, headColor: 0x3a2625, rise: 0.03 },
  elite_smg: { scale: 0.99, neck: [0.070, 0.072], head: [0.092, 0.205, 0.106], neckColor: 0x281b1d, headColor: 0x482c2e, rise: 0.02 },
  elite_lmg: { scale: 1.05, neck: [0.090, 0.092], head: [0.096, 0.210, 0.112], neckColor: 0x171517, headColor: 0x21171a, rise: 0.03 },
  elite_brute: { scale: 1.3, neck: [0.092, 0.093], head: [0.096, 0.210, 0.112], neckColor: 0x1e0f12, headColor: 0x262122, rise: 0.07 },
  elite_rocketeer: { scale: 1.04, neck: [0.084, 0.086], head: [0.096, 0.210, 0.112], neckColor: 0x180e10, headColor: 0x332424, rise: 0.03 },
  elite_sniper: { scale: 1.11, neck: [0.074, 0.076], head: [0.100, 0.215, 0.115], neckColor: 0x240405, headColor: 0x1c161a, rise: 0.02 },
  elite_riot: { scale: 1.1, neck: [0.092, 0.093], head: [0.096, 0.210, 0.112], neckColor: 0x1a0d11, headColor: 0x322222, rise: 0.06 },
  elite_warden: { scale: 1.09, neck: [0.072, 0.074], head: [0.092, 0.200, 0.108], neckColor: 0x392021, headColor: 0x46292b, rise: 0.025 },
  elite_flamer: { scale: 1.06, neck: [0.092, 0.093], head: [0.102, 0.222, 0.116], neckColor: 0x1b0d10, headColor: 0x251a1c, rise: 0.05 },
  elite_advisor: { scale: 1.08, neck: [0.078, 0.080], head: [0.096, 0.206, 0.112], neckColor: 0x251516, headColor: 0x513a3b, rise: 0.045 },
};

/** The fit for an archetype. One with no entry gets the Trooper's proportions at `scale`. */
export function fitFor(archetype: string, scale = 1): StumpFit {
  return STUMP_FITS[archetype] ?? { ...STUMP_FITS.trooper!, scale };
}

export {
  buildFaceDent, eyeballGibAsset, faceDentFarGeometry, faceDentGeometry, leftEyeSocket, rightEyePivot,
} from './faceDent';
export { buildKneeStump, kneeStumpFarGeometry, kneeStumpGeometry } from './kneeStump';
