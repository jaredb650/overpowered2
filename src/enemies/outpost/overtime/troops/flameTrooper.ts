/**
 * Endless Humans: Overtime — Stage 3A: Flame Trooper (`TROOPS.flameTrooper`).
 *
 * Built on the `trooper` body (height within 2 % of a plain trooper):
 *  - Quilted matte-grey fire-retardant coat + welder's hood with narrow horizontal viewing slot.
 *  - Two tall thin back tanks standing >= 15 cm above the shoulder line so he reads by silhouette alone at 25 m.
 *  - Corrugated fuel hose from the right tank manifold to a long industrial flame lance with a small blue pilot light
 *    (the ONLY emissive highlight, < 2 % of his outline).
 *
 * Combat & mechanics:
 *  - Reuses the Burner's flame attack tuning unchanged (10 m reach; hoses rooms/doorways and leaves brief fire denial).
 *  - Walks in behind a shield/point man in his squad without modifying squad.ts, planner.ts, or cover.ts.
 *  - Rear-only back-tank weak point: rear hits burst the tanks, igniting and damaging him and anyone within 6 m.
 *  - Tracks living Flame Troopers and emits `overtime:fact` (`ourFlamer`) + `overtime:troop` (`arrived` / `dead` / `captured`).
 *  - Does not touch any fear-of-fire rules (`chatter/fire.ts` / `fireFear.ts`).
 */
import * as THREE from 'three';
import { panel, shell } from '../plating';
import { HumanoidBone as B, humanoidRig, type RigDef } from '../../../../characters/rig';
import type { WeaponGrip } from '../../../../characters/animation/HumanoidAnimator';
import { CG, type CharacterInstance, type Ctx } from '../../../../core/contracts';
import type { EnemyInstance, KillEvent } from '../../../../core/gameplay';
import { randomUnit } from '../../../../core/math';
import { ModelBuilder } from '../../../../progression/modelkit';
import type { AiWorld } from '../../../aiWorld';
import { flamer, hasGun, muzzleOf, type FlameTuning } from '../../../attacks';
import { advance, engage } from '../../../behaviours';
import type { AttackDef, Behaviour } from '../../../brain';
import { ENEMIES, type EnemyDef } from '../../../data';
import type { Enemy } from '../../../Enemy';
import { SOLDIER_BEHAVIOURS } from '../../behaviours';
import type { RoleDef } from '../../doctrine';
import type { Outpost } from '../../index';
import { pose, soldierOf, terrified, type Soldier } from '../../soldier';
import { TROOPS } from '../plan';
import { registerTroop } from '../troops';

// ---------------------------------------------------------------------------------------------------------------------------
// Exact spec constants (derived directly from plan.ts & Burner tuning)
// ---------------------------------------------------------------------------------------------------------------------------

export const FLAME_TROOPER_SHEET = TROOPS.flameTrooper;
export const FLAME_TROOPER_REACH = FLAME_TROOPER_SHEET.numbers.reach; // 10 m
export const FLAME_TROOPER_BURST_RADIUS = FLAME_TROOPER_SHEET.numbers.burstRadius; // 6 m
export const FLAME_TROOPER_TANKS_ABOVE_SHOULDER_MIN = FLAME_TROOPER_SHEET.numbers.tanksAboveShoulder; // 0.15 m
export const FLAME_TROOPER_HEIGHT_TOLERANCE = FLAME_TROOPER_SHEET.numbers.heightTolerance; // 0.02 (2 %)
export const FLAME_TROOPER_PILOT_MAX_OUTLINE = FLAME_TROOPER_SHEET.numbers.pilotLightMaxOutline; // 0.02 (2 %)

/** Exact Burner flame attack tuning reused unchanged (10 m effective reach from muzzle). */
export const BURNER_FLAME_TUNING: FlameTuning = {
  name: 'flame',
  range: [0.5, 10.5],
  damage: 5,
  duration: 2.2,
  windup: 0.6,
  cooldown: [2.4, 3.4],
};

/** Back-tank weak point: rear-only chest/abdomen hit bursts with 6 m radius. */
export const FLAME_TROOPER_TANK: NonNullable<EnemyDef['tank']> = {
  regions: ['chest', 'abdomen'],
  rearOnly: true,
  radius: FLAME_TROOPER_BURST_RADIUS,
  damage: ENEMIES.burner.tank?.damage ?? 140,
  onDeath: ENEMIES.burner.tank?.onDeath ?? 0.5,
};

/** Derived EnemyDef for Flame Trooper: trooper body, NOT fireproof (so his burst burns him), with rear bursting tanks. */
export const FLAME_TROOPER_DEF: EnemyDef = {
  ...ENEMIES.trooper,
  name: 'Flame Trooper',
  fireproof: false,
  muzzleBone: B.handR,
  muzzleForward: 0.96,
  tank: FLAME_TROOPER_TANK,
};

/** Squad role tuning: close-quarters breacher who moves with the shield and fires on the move. */
export const FLAME_TROOPER_ROLE: RoleDef = {
  near: 3,
  far: FLAME_TROOPER_REACH,
  mag: 120,
  mags: 4,
  reload: 2.8,
  morale: 115,
  firesOnTheMove: true,
  base: false,
  twoHanded: true,
  sidearm: false,
};

// ---------------------------------------------------------------------------------------------------------------------------
// Visual kit (quilted grey coat, welder's hood, twin tall back tanks, hose, flame lance + blue pilot light)
// ---------------------------------------------------------------------------------------------------------------------------

/** Matte quilted fire-retardant cloth palette (zero emissive). */
const COAT_MAIN = 0x484e54;
const COAT_LIGHT = 0x575e66;
const COAT_SHADE = 0x393e44;
const COAT_TRIM = 0x24282e;
const HOOD_SHELL = 0x434950;
const HOOD_PLATE = 0x363b42;
const HOOD_SLOT_FRAME = 0x16191e;
const HOOD_SLOT_GLASS = 0x080a0e;
const WEBBING = 0x1e2228;
const HOSE_RUBBER = 0x171a1e;
const HOSE_BAND = 0x454b52;

/** Industrial metal palette for tanks and lance (zero emissive). */
const TANK_BODY = 0x4d565e;
const TANK_STRIPE = 0xb4945d;
const TANK_STEEL = 0x2d333a;
const TANK_VALVE = 0x7e858c;
const LANCE_BARREL = 0x282d34;
const LANCE_SHROUD = 0x454c54;
const LANCE_PIPE = 0x596068;
const LANCE_NOZZLE = 0x1a1e23;

/** The ONLY emissive highlight on the entire trooper: a small crisp blue pilot light. */
const PILOT_BLUE = 0x38b2ff;
const PILOT_RADIUS = 0.017;

/** Fallback handR socket transform matching `handSocket(sk, -1)` in tools/bake/parts/sockets.ts. */
const FALLBACK_HAND_POS = new THREE.Vector3(-0.022, -0.09, 0);
const FALLBACK_HAND_QUAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));

const UP = new THREE.Vector3(0, 1, 0);
const _muzzle = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _rand = new THREE.Vector3();
const _spill = new THREE.Vector3();
const _behind = new THREE.Vector3();
const _side = new THREE.Vector3();
const _desired = new THREE.Vector3();

/** Bone-space geometry layout of the Flame Trooper's kit. */
export interface FlameTrooperParts {
  chestCoat: THREE.Group;
  tanks: THREE.Group;
  hose: THREE.Group;
  spineCoat: THREE.Group;
  hipsSkirt: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  hood: THREE.Group;
  lance: THREE.Group;
  muzzle: THREE.Object3D;
  pilotMesh: THREE.Mesh;
}

export interface FlameTrooperMaterials {
  cloth: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  pilot: THREE.MeshBasicMaterial;
}

const matCache = new WeakMap<object, FlameTrooperMaterials>();

function getMaterials(ctx?: Ctx): FlameTrooperMaterials {
  if (ctx?.render?.materials) {
    const cached = matCache.get(ctx.render.materials);
    if (cached) return cached;
    const mats: FlameTrooperMaterials = {
      cloth: ctx.render.materials.patch(
        new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.14, roughness: 0.86 }),
      ),
      metal: ctx.render.materials.patch(
        new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.56, roughness: 0.44 }),
      ),
      pilot: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false }),
    };
    matCache.set(ctx.render.materials, mats);
    return mats;
  }
  return {
    cloth: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.14, roughness: 0.86 }),
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.56, roughness: 0.44 }),
    pilot: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false }),
  };
}

function makeGroup(b: ModelBuilder, mat: THREE.Material, pilotMat?: THREE.Material): { group: THREE.Group; pilotMesh: THREE.Mesh | null } {
  const g = new THREE.Group();
  const solid = b.solidGeometry();
  if (solid) {
    const mesh = new THREE.Mesh(solid, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  }
  let pilotMesh: THREE.Mesh | null = null;
  const glow = b.glowGeometry();
  if (glow && pilotMat) {
    pilotMesh = new THREE.Mesh(glow, pilotMat);
    pilotMesh.name = 'flame_pilot_light';
    pilotMesh.castShadow = false;
    pilotMesh.receiveShadow = false;
    g.add(pilotMesh);
  }
  return { group: g, pilotMesh };
}

/**
 * Builds every Flame Trooper gear sub-assembly in bone-local coordinates.
 * Pure THREE geometry — usable both in-game (with patched renderer materials) and in headless Vitest geometry checks.
 */
export function buildFlameTrooperParts(ctx?: Ctx): FlameTrooperParts {
  const mats = getMaterials(ctx);

  // 1. Quilted grey fire-retardant coat (chest, collar, shoulders, harness straps) — covers trooper cuirass & cyan chest bar.
  const chestB = new ModelBuilder();
  shell(chestB, [[-.105,.184,.153,0],[.02,.213,.164,0],[.19,.241,.17,0],[.27,.204,.136,0],[.314,.129,.113,0]], COAT_MAIN);
  for (let i = 0; i < 4; i++) {
    const y = -.094 + i * .082, r = .202 + i * .011;
    shell(chestB, [[y,r,.157,.008],[y+.018,r+.009,.17,.008],[y+.061,r+.014,.17,.008],[y+.079,r+.006,.16,.008]],
      i % 2 ? COAT_MAIN : COAT_SHADE);
  }
  shell(chestB, [[.232,.181,.161,.006],[.27,.179,.158,.006],[.331,.15,.137,.006]], COAT_TRIM);
  for (const side of [-1,1]) {
    const rot: [number, number, number] = [0,side*.36,-side*.14];
    panel(chestB,[[-.024,-.16],[.024,-.16],[.026,.151],[.016,.186],[-.02,.195]],.023,.005,WEBBING,
      {at:[side*.128,.082,.139],rot});
    for (const y of [.03,.166]) {
      panel(chestB,[[-.031,-.024],[.031,-.024],[.031,.023],[-.031,.023]],.012,.003,TANK_VALVE,
        {at:[side*(.132+(y-.08)*.14),y,.165],rot});
    }
  }
  panel(chestB,[[-.036,-.082],[.036,-.082],[.036,.217],[0,.262],[-.036,.217]],.012,.004,COAT_TRIM,{at:[0,0,.177]});
  for (const y of [-.04,.04,.12,.20]) chestB.cyl(.009,.009,.012,8,TANK_VALVE,{at:[0,y,.191],rot:[Math.PI/2,0,0]});
  panel(chestB,[[-.18,-.118],[.18,-.118],[.18,.186],[.12,.279],[-.12,.279],[-.18,.186]],.097,.014,TANK_STEEL,{at:[0,0,-.227]});
  const chestCoat = makeGroup(chestB, mats.cloth).group;
  chestCoat.name = 'flamer_chest_coat';

  // 2. Two tall thin tanks on his back standing >= 15 cm above the shoulder line.
  // Chest bone world Y = 1.25 m; shoulder bone world Y = 1.485 m (coat shoulder top ~1.535 m).
  // Spaced wide enough (x = ±0.136, outer edge ±0.198) to flank the welder's hood cleanly even from dead-front at 25 m!
  // Tank cylinders run local y = -0.14..0.50 (world 1.11..1.75 m), domed caps to 0.562 (world 1.812 m),
  // valve necks & handwheels to 0.618 (world 1.868 m -> +0.97 % of 1.85 m trooper height, within 2 % budget,
  // and +0.383 m above shoulder bone / +0.333 m above coat shoulder!).
  const tankB = new ModelBuilder();
  const tankX = 0.136;
  const tankZ = -0.255;
  const tankR = 0.062;
  for (const s of [-1, 1] as const) {
    const x = s * tankX;
    // Main tall thin bottle body (height 0.64 m, radius 0.062 m).
    tankB.cyl(tankR, tankR, 0.64, 12, TANK_BODY, { at: [x, 0.18, tankZ] });
    // Muted stencilled identification band around upper barrel (non-emissive weathered ochre-grey).
    tankB.cyl(tankR + 0.0025, tankR + 0.0025, 0.075, 12, TANK_STRIPE, { at: [x, 0.37, tankZ] });
    // Domed upper shoulder of bottle (world 1.75..1.812 m).
    tankB.solid(new THREE.SphereGeometry(tankR, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), TANK_BODY, { at: [x, 0.50, tankZ] });
    // Bottom rounded cap (world 1.05..1.11 m).
    tankB.solid(new THREE.SphereGeometry(tankR, 10, 6, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), TANK_STEEL, { at: [x, -0.14, tankZ] });
    // Valve collar + tall pressure stem + valve handwheel (reaches local y = 0.618 -> world 1.868 m).
    tankB.cyl(0.021, 0.026, 0.044, 8, TANK_VALVE, { at: [x, 0.580, tankZ] });
    tankB.cyl(0.032, 0.032, 0.014, 8, TANK_STEEL, { at: [x, 0.611, tankZ] });
    // Three dark steel retention clamps strapping the twin bottles to the back frame.
    for (const bandY of [-0.03, 0.17, 0.41]) {
      tankB.cyl(tankR + 0.006, tankR + 0.006, 0.024, 12, TANK_STEEL, { at: [x, bandY, tankZ] });
    }
  }
  // Cross-bar frame struts & upper manifold bridge linking the two tanks.
  for (const strutY of [-0.03, 0.17, 0.41]) {
    tankB.box(tankX * 2 + 0.04, 0.028, 0.05, TANK_STEEL, { at: [0, strutY, tankZ + 0.05] });
  }
  tankB.box(tankX * 2 + 0.02, 0.024, 0.024, TANK_VALVE, { at: [0, 0.578, tankZ] });
  // Central regulator block + pressure gauge housing between the tanks.
  tankB.box(0.072, 0.085, 0.058, TANK_STEEL, { at: [0, 0.27, tankZ - 0.025] });
  tankB.cyl(0.025, 0.025, 0.018, 10, TANK_VALVE, { at: [0, 0.27, tankZ - 0.058], rot: [Math.PI / 2, 0, 0] });
  // Lower outlet manifold feeding the right-side fuel hose.
  tankB.box(tankX * 2, 0.036, 0.04, TANK_VALVE, { at: [0, -0.10, tankZ] });
  const tanks = makeGroup(tankB, mats.metal).group;
  tanks.name = 'flamer_back_tanks';
  tanks.userData.flamerTanks = true;

  // 3. Corrugated dark rubber fuel hose running from right tank manifold (-X side) under right arm into the flame lance breech.
  const hoseB = new ModelBuilder();
  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-tankX, -0.10, tankZ),
    new THREE.Vector3(-0.22, -0.145, -0.17),
    new THREE.Vector3(-0.245, -0.135, -0.01),
    new THREE.Vector3(-0.23, -0.085, 0.15),
    new THREE.Vector3(-0.18, -0.005, 0.26),
    new THREE.Vector3(-0.115, 0.085, 0.30),
  ]);
  hoseB.solid(new THREE.TubeGeometry(hoseCurve, 22, 0.019, 8, false), HOSE_RUBBER);
  // Metal hose couplings & corrugated ribbing collars.
  for (let i = 1; i <= 9; i++) {
    const t = i / 10;
    const pt = hoseCurve.getPoint(t);
    hoseB.solid(new THREE.SphereGeometry(0.023, 8, 6), HOSE_BAND, { at: [pt.x, pt.y, pt.z] });
  }
  const hose = makeGroup(hoseB, mats.metal).group;
  hose.name = 'flamer_fuel_hose';

  // 4. Quilted waist / spine section + heavy fire belt.
  const spineB = new ModelBuilder();
  shell(spineB, [[-.071,.184,.151,0],[.061,.194,.156,0],[.148,.183,.14,0]],COAT_SHADE);
  shell(spineB, [[-.061,.2,.16,0],[.013,.202,.168,0]], WEBBING);
  panel(spineB,[[-.05,-.049],[.05,-.049],[.05,.012],[-.05,.012]],.018,.004,TANK_VALVE,{at:[0,0,.162]});
  const spineCoat = makeGroup(spineB, mats.cloth).group;
  spineCoat.name = 'flamer_spine_coat';

  // 5. Split quilted coat skirt panels on hips (reaches mid-thigh without blocking leg animation).
  const hipsB = new ModelBuilder();
  shell(hipsB, [[-.233,.242,.17,-.015],[-.193,.236,.174,-.012],[-.053,.213,.17,0],[.086,.188,.148,0]], COAT_MAIN);
  shell(hipsB, [[-.222,.245,.175,-.015],[-.206,.243,.178,-.015]], COAT_TRIM);
  for (const side of [-1,1]) {
    const rot: [number, number, number] = [0,.42*side,0];
    panel(hipsB,[[-.077,.012],[.071,.012],[.094,-.214],[.056,-.26],[-.061,-.245]],.026,.008,COAT_SHADE,
      {at:[side*.105,0,.131],rot});
    panel(hipsB,[[-.074,-.176],[.079,-.176],[.082,-.198],[-.072,-.198]],.008,.002,TANK_STRIPE,
      {at:[side*.118,0,.157],rot});
  }
  const hipsSkirt = makeGroup(hipsB, mats.cloth).group;
  hipsSkirt.name = 'flamer_hips_skirt';

  // 6. Quilted insulated sleeves + shoulder caps on upper arms (completely covering the base trooper's cyan pauldron bands).
  const makeSleeve = (side: 1 | -1) => {
    const b = new ModelBuilder();
    const tilt = side * 0.34;
    // Domed fireproof shoulder cap enveloping the trooper's original blue/cyan pauldron.
    b.solid(new THREE.SphereGeometry(0.106, 10, 8), COAT_MAIN, { at: [side * 0.008, 0.005, 0], scale: [1.04, 0.92, 1.06] });
    b.cyl(0.102, 0.096, 0.045, 10, COAT_SHADE, { at: [side * 0.015, -0.038, 0], rot: [0, 0, tilt * 0.6] });
    b.cyl(0.088, 0.076, 0.25, 8, COAT_MAIN, { at: [side * 0.05, -0.135, 0], rot: [0, 0, tilt] });
    b.cyl(0.094, 0.092, 0.048, 8, COAT_LIGHT, { at: [side * 0.032, -0.085, 0], rot: [0, 0, tilt] });
    b.cyl(0.086, 0.084, 0.048, 8, COAT_SHADE, { at: [side * 0.072, -0.19, 0], rot: [0, 0, tilt] });
    const g = makeGroup(b, mats.cloth).group;
    g.name = side > 0 ? 'flamer_sleeve_l' : 'flamer_sleeve_r';
    return g;
  };
  const armL = makeSleeve(1);
  const armR = makeSleeve(-1);

  // 7. Welder's hood with narrow horizontal slot (on B.head, bone world Y = 1.62 m -> crown at 1.62 + 0.222 = 1.842 m).
  const hoodB = new ModelBuilder();
  // Pressed steel brow and smoked slot over a pleated respirator.
  shell(hoodB,[[-.041,.158,.134,-.012],[.04,.145,.134,-.01],[.154,.138,.136,0],[.195,.117,.11,0],[.224,.067,.069,0]], HOOD_SHELL);
  const face = [[-.114,.161],[-.079,.201],[.079,.201],[.114,.161],[.095,.048],[.05,-.04],[-.05,-.04],[-.095,.048]] as const;
  panel(hoodB, face,.044,.009,HOOD_PLATE,{at:[0,0,.111],rot:[-.095,0,0]});
  panel(hoodB,[[-.113,.157],[-.092,.179],[.092,.179],[.113,.157],[.087,.078],[-.087,.078]],.022,.005,
    HOOD_SLOT_FRAME,{at:[0,0,.153],rot:[-.09,0,0]});
  panel(hoodB,[[-.089,.141],[.089,.141],[.079,.103],[-.079,.103]],.01,.002,HOOD_SLOT_GLASS,{at:[0,0,.168]});
  panel(hoodB,[[-.09,.152],[.09,.152],[.107,.164],[-.107,.164]],.013,.002,TANK_STRIPE,{at:[0,0,.17]});
  for (let i = 0; i < 5; i++) {
    const x = (i - 2)*.018;
    hoodB.cyl(.006,.006,.062-Math.abs(x)*.46,6,HOOD_SLOT_FRAME,{at:[x,.025,.161],rot:[-.095,0,-x*4]});
  }
  for (const side of [-1,1]) {
    hoodB.cyl(.05,.048,.056,10,WEBBING,{at:[side*.098,.015,.101],rot:[Math.PI/2,side*.74,0]});
    hoodB.cyl(.044,.044,.023,12,TANK_STRIPE,{at:[side*.121,.015,.127],rot:[Math.PI/2,side*.74,0]});
    hoodB.cyl(.034,.034,.026,12,TANK_STEEL,{at:[side*.123,.015,.13],rot:[Math.PI/2,side*.74,0]});
    hoodB.cyl(.044,.044,.036,10,TANK_STEEL,{at:[side*.133,.115,.011],rot:[0,0,Math.PI/2]});
    hoodB.cyl(.021,.021,.039,8,TANK_VALVE,{at:[side*.135,.115,.011],rot:[0,0,Math.PI/2]});
  }
  const hood = makeGroup(hoodB, mats.cloth).group;
  hood.name = 'flamer_welders_hood';

  // 8. Long industrial flame lance (in handR weapon socket space: grip at origin, barrel along +Z, up along +Y).
  const lanceB = new ModelBuilder();
  // Pistol grip & trigger housing.
  lanceB.box(0.034, 0.11, 0.044, HOSE_RUBBER, { at: [0, -0.025, -0.01] });
  // Rear receiver + pressurized hose coupler behind grip.
  lanceB.box(0.058, 0.072, 0.26, LANCE_BARREL, { at: [0, 0.052, 0.04] });
  lanceB.cyl(0.024, 0.024, 0.09, 8, TANK_VALVE, { at: [0, 0.04, -0.12], rot: [Math.PI / 2, 0, 0] });
  // Vertical foregrip matching SMG foregrip socket (z ~ 0.26) so left hand IK wraps naturally.
  lanceB.cyl(0.016, 0.014, 0.105, 8, HOSE_RUBBER, { at: [0, -0.025, 0.26] });
  // Long main pressure barrel extending out to z = 0.90.
  lanceB.cyl(0.021, 0.023, 0.76, 10, LANCE_BARREL, { at: [0, 0.058, 0.52], rot: [Math.PI / 2, 0, 0] });
  // Ventilated heat shroud over mid-barrel.
  lanceB.cyl(0.032, 0.032, 0.44, 8, LANCE_SHROUD, { at: [0, 0.058, 0.40], rot: [Math.PI / 2, 0, 0] });
  // Lower fuel feed pipe running parallel under the barrel to the igniter nozzle.
  lanceB.cyl(0.012, 0.012, 0.74, 8, LANCE_PIPE, { at: [0, 0.020, 0.50], rot: [Math.PI / 2, 0, 0] });
  // Three clamp rings tying barrel and lower fuel line together.
  for (const cz of [0.22, 0.52, 0.80]) {
    lanceB.box(0.054, 0.064, 0.022, TANK_STEEL, { at: [0, 0.042, cz] });
  }
  // Flared steel nozzle bell + under-slung pilot igniter wand at tip.
  lanceB.cyl(0.036, 0.022, 0.085, 10, LANCE_NOZZLE, { at: [0, 0.058, 0.925], rot: [Math.PI / 2, 0, 0] });
  lanceB.box(0.016, 0.014, 0.08, TANK_VALVE, { at: [0, 0.024, 0.935] });
  lanceB.box(0.014, 0.032, 0.014, TANK_VALVE, { at: [0, 0.036, 0.972] });
  // Small blue pilot light: the ONLY emissive/glow mesh on the entire character (< 2 % of outline).
  lanceB.glow(new THREE.SphereGeometry(PILOT_RADIUS, 10, 8), PILOT_BLUE, 3.8, { at: [0, 0.054, 0.985] });

  const builtLance = makeGroup(lanceB, mats.metal, mats.pilot);
  const lance = builtLance.group;
  lance.name = 'flamer_lance';
  const muzzle = new THREE.Object3D();
  muzzle.name = 'flamer_muzzle';
  muzzle.position.set(0, 0.058, 0.99);
  lance.add(muzzle);

  return {
    chestCoat,
    tanks,
    hose,
    spineCoat,
    hipsSkirt,
    armL,
    armR,
    hood,
    lance,
    muzzle,
    pilotMesh: builtLance.pilotMesh!,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Pure geometry measurements (for unit tests and visual invariants)
// ---------------------------------------------------------------------------------------------------------------------------

export interface FlameTrooperGeometryMetrics {
  plainTrooperHeight: number;
  flameTrooperHeight: number;
  heightRatioDiff: number;
  shoulderLineY: number;
  tanksTopY: number;
  tanksAboveShoulder: number;
  pilotProjectedArea: number;
  silhouetteProjectedArea: number;
  pilotOutlineFraction: number;
  emissiveMeshCount: number;
}

/**
 * Computes exact world-space rest-pose geometry metrics for the Flame Trooper's kit mounted on the `trooper` rig.
 * Used in unit tests to verify height tolerance (<= 2 %), tank height (>= 0.15 m above shoulders),
 * pilot light outline share (< 2 %), and single-emissive-highlight discipline.
 */
export function measureFlameTrooperGeometry(rig: RigDef = humanoidRig('trooper')): FlameTrooperGeometryMetrics {
  const parts = buildFlameTrooperParts();
  // Compute rest world bone positions directly from the rig hierarchy.
  const worldPos: THREE.Vector3[] = [];
  for (let i = 0; i < rig.bones.length; i++) {
    const b = rig.bones[i]!;
    const p = new THREE.Vector3(b.offset[0], b.offset[1], b.offset[2]);
    if (b.parent >= 0) p.add(worldPos[b.parent]!);
    worldPos.push(p);
  }
  const chestPos = worldPos[B.chest]!;
  const headPos = worldPos[B.head]!;
  const shoulderY = worldPos[B.upperArmL]!.y;

  const boxOf = (obj: THREE.Object3D, at: THREE.Vector3): THREE.Box3 => {
    const g = new THREE.Group();
    g.position.copy(at);
    g.add(obj.clone(true));
    g.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(g);
  };

  const tankBox = boxOf(parts.tanks, chestPos);
  const hoodBox = boxOf(parts.hood, headPos);
  const coatBox = boxOf(parts.chestCoat, chestPos);

  const tanksTopY = tankBox.max.y;
  const flameTrooperHeight = Math.max(rig.height, hoodBox.max.y, tanksTopY);
  const plainTrooperHeight = rig.height;
  const heightRatioDiff = Math.abs(flameTrooperHeight - plainTrooperHeight) / plainTrooperHeight;
  const tanksAboveShoulder = tanksTopY - shoulderY;

  // Projected area of the blue pilot light sphere vs standing silhouette width * height.
  const pilotBox = new THREE.Box3().setFromObject(parts.pilotMesh);
  const pilotSize = pilotBox.getSize(new THREE.Vector3());
  const pilotRadius = Math.max(pilotSize.x, pilotSize.y, pilotSize.z) * 0.5;
  const pilotProjectedArea = Math.PI * pilotRadius * pilotRadius;
  const bodyWidth = Math.max(0.46, coatBox.max.x - coatBox.min.x);
  const silhouetteProjectedArea = bodyWidth * flameTrooperHeight;
  const pilotOutlineFraction = pilotProjectedArea / silhouetteProjectedArea;

  // Verify ONLY the pilot light uses an emissive/unlit glow material.
  const allGroups = [parts.chestCoat, parts.tanks, parts.hose, parts.spineCoat, parts.hipsSkirt, parts.armL, parts.armR, parts.hood, parts.lance];
  let emissiveMeshCount = 0;
  for (const grp of allGroups) {
    grp.traverse(o => {
      const m = (o as THREE.Mesh).material;
      if (!m) return;
      const mats = Array.isArray(m) ? m : [m];
      for (const mat of mats) {
        if ((mat as THREE.MeshBasicMaterial).isMeshBasicMaterial) {
          emissiveMeshCount++;
        } else if ((mat as THREE.MeshStandardMaterial).emissive) {
          const em = (mat as THREE.MeshStandardMaterial).emissive;
          if (em.r > 0 || em.g > 0 || em.b > 0) emissiveMeshCount++;
        }
      }
    });
  }

  return {
    plainTrooperHeight,
    flameTrooperHeight,
    heightRatioDiff,
    shoulderLineY: shoulderY,
    tanksTopY,
    tanksAboveShoulder,
    pilotProjectedArea,
    silhouetteProjectedArea,
    pilotOutlineFraction,
    emissiveMeshCount,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Dressing & clean pool reuse on CharacterInstance
// ---------------------------------------------------------------------------------------------------------------------------

interface DressedRecord {
  prevGrip: WeaponGrip | null;
  prevMuzzle: THREE.Object3D | null;
  hiddenOriginals: THREE.Object3D[];
  tanks: THREE.Group;
  lance: THREE.Group;
}

/** The animator of a body with hands (a test's stand-in has none). */
const gripping = (char: CharacterInstance): { grip: WeaponGrip | null; setGrip(grip: WeaponGrip | null): void } | undefined => {
  const anim = char.anim as unknown as { grip: WeaponGrip | null; setGrip?(grip: WeaponGrip | null): void } | undefined;
  return anim?.setGrip ? anim as { grip: WeaponGrip | null; setGrip(grip: WeaponGrip | null): void } : undefined;
};
type MutableChar = CharacterInstance & { muzzle?: THREE.Object3D | null; reset?: () => void };

const dressedByChar = new WeakMap<CharacterInstance, DressedRecord>();
const resetHooked = new WeakSet<CharacterInstance>();

/**
 * Mounts the Flame Trooper's visual gear onto a `trooper` character using `attachProp(..., true)` (`untilReset = true`),
 * hides the default trooper SMG/helmet, and points `char.muzzle` at the flame lance tip.
 *
 * Pool reuse safety: `Character.reset()` automatically removes all `untilReset` props and restores permanent props'
 * visibility, and the wrapped `reset()` hook restores `char.muzzle` back to the original SMG muzzle.
 */
export function dressFlameTrooperChar(char: CharacterInstance, ctx?: Ctx): FlameTrooperParts {
  // If this pooled character was previously dressed as a Flame Trooper without an intervening restore, clean up first.
  restoreFlameTrooperChar(char);

  const parts = buildFlameTrooperParts(ctx);
  const hiddenOriginals: THREE.Object3D[] = [];

  // Locate existing handR weapon prop (SMG) to inherit its exact hand socket transform, then hide it.
  const handR = char.bones[B.handR];
  let copiedSocket = false;
  if (handR) {
    for (const child of handR.children) {
      if ((child as THREE.Bone).isBone) continue;
      if (!copiedSocket) {
        parts.lance.position.copy(child.position);
        parts.lance.quaternion.copy(child.quaternion);
        parts.lance.scale.copy(child.scale);
        copiedSocket = true;
      }
      if (child.visible) {
        child.visible = false;
        hiddenOriginals.push(child);
      }
    }
  }
  if (!copiedSocket) {
    parts.lance.position.copy(FALLBACK_HAND_POS);
    parts.lance.quaternion.copy(FALLBACK_HAND_QUAT);
  }

  // Hide the baked trooper helmet on B.head (cyan antenna / yellow stripe) so the welder's hood reads cleanly.
  const head = char.bones[B.head];
  if (head) {
    for (const child of head.children) {
      if ((child as THREE.Bone).isBone) continue;
      if (child.visible) {
        child.visible = false;
        hiddenOriginals.push(child);
      }
    }
  }

  // Attach all Flame Trooper kit with `untilReset = true` so `char.reset()` cleanly detaches everything on pool reuse.
  const attach = (bone: number, obj: THREE.Object3D) => {
    if (char.attachProp) {
      char.attachProp(bone, obj, true);
    } else if (char.bones[bone]) {
      char.bones[bone]!.add(obj);
    }
  };
  attach(B.chest, parts.chestCoat);
  attach(B.chest, parts.tanks);
  attach(B.chest, parts.hose);
  attach(B.spine, parts.spineCoat);
  attach(B.hips, parts.hipsSkirt);
  attach(B.upperArmL, parts.armL);
  attach(B.upperArmR, parts.armR);
  attach(B.head, parts.hood);
  attach(B.handR, parts.lance);

  const mc = char as MutableChar;
  const prevMuzzle = mc.muzzle ?? null;
  mc.muzzle = parts.muzzle;
  // His hands know the gun they hold: how far it reaches (it hangs clear of the floor) and what they put down when he cowers.
  const anim = gripping(char);
  const prevGrip = anim?.grip ?? null;
  if (prevGrip) anim!.setGrip({ ...prevGrip, prop: parts.lance, reach: parts.muzzle.position.z * parts.lance.scale.z });
  dressedByChar.set(char, { prevMuzzle, prevGrip, hiddenOriginals, tanks: parts.tanks, lance: parts.lance });

  if (!resetHooked.has(char) && typeof mc.reset === 'function') {
    resetHooked.add(char);
    const baseReset = mc.reset.bind(mc);
    mc.reset = () => {
      const own = dressedByChar.get(char)?.prevGrip;
      restoreFlameTrooperChar(char);
      baseReset();
      if (own) gripping(char)?.setGrip(own); // after the reset, which hands a disarmed man back whatever he dropped
    };
  }
  return parts;
}

/** Restores `char.muzzle` and any hidden default props (called automatically on `char.reset()` for pool reuse). */
export function restoreFlameTrooperChar(char: CharacterInstance): void {
  const rec = dressedByChar.get(char);
  if (!rec) return;
  dressedByChar.delete(char);
  (char as MutableChar).muzzle = rec.prevMuzzle;
  if (rec.prevGrip) gripping(char)?.setGrip(rec.prevGrip);
  for (const obj of rec.hiddenOriginals) obj.visible = true;
}

/** Restores only `char.muzzle` when a Flame Trooper leaves play so his corpse keeps its gear until pooled reset. */
function releaseMuzzleOnly(char: CharacterInstance): void {
  const rec = dressedByChar.get(char);
  if (rec) (char as MutableChar).muzzle = rec.prevMuzzle;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Flame attack (reuses Burner's `flamer` numbers unchanged + doorway fire denial + Outpost soldier targeting)
// ---------------------------------------------------------------------------------------------------------------------------

const BURNER_BASE_FLAME = flamer(BURNER_FLAME_TUNING);

const atFoe = (s: Soldier): boolean => s.foe !== null && s.foe.alive;

function canFlame(e: Enemy): boolean {
  if (!hasGun(e)) return false;
  const s = soldierOf(e);
  if (!s) return true;
  if (!s.fighting || s.silent || s.weapon !== 'primary' || !s.exposed) return false;
  if (s.squad.outpost.captives.stopsFire(s)) return false;
  return s.sees || s.suppressing || s.blind || atFoe(s);
}

function flameTargetOf(e: Enemy, w: AiWorld, out: THREE.Vector3): THREE.Vector3 {
  const s = soldierOf(e);
  if (s) {
    if (atFoe(s)) return out.copy(s.foe!.center);
    if (!s.sees) return out.copy(s.aim);
  }
  return out.copy(w.player.chest);
}

/** Brief napalm denial puddle where the flame stream hits a doorway/floor/wall within 10 m reach. */
function layDoorwayFire(e: Enemy, w: AiWorld, origin: THREE.Vector3, dir: THREE.Vector3): void {
  const fire = w.ctx.world.objects?.fire;
  if (!fire?.spillFuel) return;
  const hit = w.ctx.physics?.raycast(origin, dir, FLAME_TROOPER_REACH, CG.World);
  if (hit) {
    _spill.copy(hit.point);
    // Drop slightly to floor if we hit a low doorway jamb, so the puddle burns across the threshold.
    const ground = w.ctx.world.nav?.groundHeight(_spill.x, _spill.y + 0.6, _spill.z);
    if (ground !== undefined && !Number.isNaN(ground) && Math.abs(_spill.y - ground) < 1.6) _spill.y = ground;
  } else {
    // Open stream: lay fire near the mid-far floor along the hose path (doorways & room thresholds).
    const dist = Math.min(FLAME_TROOPER_REACH * 0.72, Math.max(2.5, e.dist * 0.85));
    _spill.copy(origin).addScaledVector(dir, dist);
    const ground = w.ctx.world.nav?.groundHeight(_spill.x, _spill.y + 1.5, _spill.z);
    _spill.y = ground !== undefined && !Number.isNaN(ground) ? ground : e.position.y;
  }
  fire.spillFuel(_spill, UP, 1.4, 'napalm', 0.45);
}

/**
 * Flame Trooper attack: reuses Burner's `flamer` numbers unchanged (range [0.5, 10.5] / 10 m reach, damage 5, duration 2.2 s,
 * windup 0.6 s, cooldown [2.4, 3.4], rate 12, speed 22, lifetime 0.55, gravity 2), adapted for Outpost squads & doorway denial.
 */
export const FLAME_TROOPER_ATTACK: AttackDef = {
  ...BURNER_BASE_FLAME,
  los: false,
  requires: canFlame,
  begin(e, w) {
    const s = soldierOf(e);
    if (s && atFoe(s)) {
      e.face = 'lock';
      e.yaw = Math.atan2(s.foe!.center.x - e.position.x, s.foe!.center.z - e.position.z);
    } else if (s && !s.sees) {
      e.face = 'lock';
      e.yaw = Math.atan2(s.aim.x - e.position.x, s.aim.z - e.position.z);
    } else {
      e.face = 'player';
    }
    muzzleOf(e, _muzzle);
    w.telegraphs.glint(_muzzle, 0xff7010, 1.4, e.attackWindup);
    flameTargetOf(e, w, _dir);
    e.aimDir.subVectors(_dir, _muzzle).normalize();
  },
  activeTick(e, w, dt) {
    muzzleOf(e, _muzzle);
    flameTargetOf(e, w, _dir);
    _dir.sub(_muzzle).normalize();
    // Walk the stream across a doorway, then reverse. Crossing behind his
    // leading edge buys a gap instead of fighting a continuous tracking beam.
    const sweep = Math.sin(e.attackClock * 4.4) * .23 * e.side;
    _dir.applyAxisAngle(UP, sweep);
    e.aimDir.lerp(_dir, 1 - Math.exp(-6 * dt)).normalize();
  },
  fire(e, w, index) {
    if (index === 0) e.attackLoop = w.ctx.audio.startLoop('burner_flame_loop', { position: e.center });
    const s = soldierOf(e);
    if (s) s.firedAt = w.now;
    muzzleOf(e, _muzzle);
    _dir.copy(e.aimDir);
    randomUnit(_rand);
    _dir.addScaledVector(_rand, 0.09).normalize();
    _vel.copy(_dir).multiplyScalar(22).addScaledVector(e.velocity, 0.5);
    w.ctx.combat.spawnProjectile({
      origin: _muzzle,
      velocity: _vel,
      kind: 'flame',
      team: 'enemy',
      damage: index % 3 === 0 ? BURNER_FLAME_TUNING.damage * e.damageMul : 0,
      source: e.id,
      lifetime: 0.55,
      gravity: 2,
    });
    if (index % 6 === 0) layDoorwayFire(e, w, _muzzle, _dir);
  },
};

export const FLAME_TROOPER_ATTACKS: AttackDef[] = [FLAME_TROOPER_ATTACK];

// ---------------------------------------------------------------------------------------------------------------------------
// Squad shield-follow behaviour (walks in behind a shield/point man without touching squad.ts / planner.ts / cover.ts)
// ---------------------------------------------------------------------------------------------------------------------------

/** Finds the squad's living shield man (preferred) or advancing point man ahead of the Flame Trooper. */
function findLeadMan(s: Soldier, w: AiWorld): Soldier | null {
  const members = s.squad?.members;
  if (!members || members.length < 2) return null;
  let shield: Soldier | null = null;
  let shieldDistSq = Infinity;
  let point: Soldier | null = null;
  let pointDistSq = Infinity;
  const threat = s.sees ? w.player.position : s.squad.watch;
  const myThreatDistSq = s.e.position.distanceToSquared(threat);

  for (const m of members) {
    if (m === s || !m.fighting || !m.e.alive) continue;
    const dSq = s.e.position.distanceToSquared(m.e.position);
    if (dSq > 18 * 18) continue;
    if (m.role === 'shield' && dSq < shieldDistSq) {
      shieldDistSq = dSq;
      shield = m;
    } else if (m.e.position.distanceToSquared(threat) + 1.5 < myThreatDistSq && dSq < pointDistSq) {
      pointDistSq = dSq;
      point = m;
    }
  }
  return shield ?? point;
}

const SHIELD_FOLLOW_GAP = 2.3;
const SHIELD_FOLLOW_TOL = 0.85;

/**
 * Walks in behind his squad's shield man (or advancing point man) with the lance up, ready to hose doorways at <= 10 m.
 * Priority 1.6 sits above `hold` (1) and `move` (1.4), and cleanly below every survival/reaction state (`aid` 3 .. `downed` 9).
 */
export const followShieldBehaviour: Behaviour = {
  name: 'flamerFollowShield',
  score(e, w) {
    const s = soldierOf(e);
    if (!s || !s.fighting || s.silent || s.downed || s.fate !== 'none' || terrified(s)) return 0;
    const lead = findLeadMan(s, w);
    if (!lead) return 0;
    // Stay tucked behind the shield man while closing into flame range; yield once already in close pocket.
    const d = e.position.distanceTo(lead.e.position);
    return d > SHIELD_FOLLOW_GAP - SHIELD_FOLLOW_TOL ? 1.6 : 0;
  },
  enter(e) {
    e.mode = 'point';
    e.face = 'move';
    e.pace = 0.82;
    pose(e, 'stand');
  },
  frame(e, w) {
    const s = soldierOf(e);
    if (!s) return;
    const lead = findLeadMan(s, w);
    if (!lead) return;
    const threat = s.sees ? w.player.position : s.squad.watch;
    _behind.subVectors(lead.e.position, threat).setY(0);
    if (_behind.lengthSq() < 1e-4) _behind.set(-Math.sin(lead.e.yaw), 0, -Math.cos(lead.e.yaw));
    else _behind.normalize();
    _side.set(-_behind.z, 0, _behind.x);
    _desired.copy(lead.e.position).addScaledVector(_behind, SHIELD_FOLLOW_GAP).addScaledVector(_side, 0.55 * e.side);
    const nav = w.ctx.world.nav;
    if (nav?.nearest) nav.nearest(_desired, 3, _desired);
    e.moveTarget.copy(_desired);
    const distToSpot = Math.hypot(_desired.x - e.position.x, _desired.z - e.position.z);
    e.pace = distToSpot > 3.5 ? 1.0 : 0.78;
    // Keep weapon ready so he can hose doorways & rooms while walking in behind the shield.
    s.exposed = true;
    s.blind = false;
    e.face = s.sees || e.dist <= FLAME_TROOPER_REACH + 2 ? 'player' : 'move';
  },
};

export const FLAME_TROOPER_BEHAVIOURS: Behaviour[] = [...SOLDIER_BEHAVIOURS, followShieldBehaviour];

// ---------------------------------------------------------------------------------------------------------------------------
// Active registry, `ourFlamer` fact lifecycle, and 6 m back-tank burst ignition
// ---------------------------------------------------------------------------------------------------------------------------

interface ActiveFlameTrooper {
  e: Enemy;
  uid: number;
  ctx: Ctx;
  outpost: Outpost | null;
}

const activeTroopers = new Map<number, ActiveFlameTrooper>();
const wiredBuses = new WeakSet<object>();
let ourFlamerState = false;

/** True while at least one enlisted Flame Trooper is alive (mirrors the `ourFlamer` chatter fact). */
export function isOurFlamerActive(): boolean {
  pruneDead();
  return ourFlamerState;
}

/** Number of living Flame Troopers currently tracked. */
export function activeFlameTrooperCount(): number {
  pruneDead();
  return activeTroopers.size;
}

/** True if `e` is currently enlisted as a Flame Trooper. */
export function isFlameTrooper(e: Enemy | EnemyInstance): boolean {
  const rec = activeTroopers.get(e.uid);
  return !!rec && rec.e === e && e.alive;
}

/** Co-op host snapshot of active Flame Troopers and their tank state. */
export function snapshotFlameTroopers(): { uid: number; tanksBurst: boolean }[] {
  pruneDead();
  const out: { uid: number; tanksBurst: boolean }[] = [];
  for (const [uid, rec] of activeTroopers) {
    out.push({ uid, tanksBurst: Boolean(rec.e.tankBlown) });
  }
  return out;
}

/** Co-op guest helper: toggle twin fuel tanks visibility on a Flame Trooper replica (hidden after rear tank burst). */
export function setFlameTrooperTanksVisible(char: CharacterInstance | null | undefined, visible: boolean): void {
  if (!char) return;
  const dressed = dressedByChar.get(char);
  if (dressed) dressed.tanks.visible = visible;
}

/** Co-op guest helper: strip default trooper plates and dress a Flame Trooper replica with quilted coat, tanks, hood & lance. */
export function dressFlameTrooperReplica(e: Enemy, ctx?: Ctx): FlameTrooperParts {
  stripDefaultPlates(e);
  return dressFlameTrooperChar(e.char, ctx);
}

/** Resets active Flame Trooper tracking (for tests and run resets). */
export function resetFlameTroopers(events?: Ctx['events']): void {
  const wasOn = ourFlamerState;
  activeTroopers.clear();
  ourFlamerState = false;
  if (wasOn && events) events.emit('overtime:fact', { fact: 'ourFlamer', on: false });
}

function syncOurFlamer(events?: Ctx['events']): void {
  const next = activeTroopers.size > 0;
  if (next === ourFlamerState) return;
  ourFlamerState = next;
  events?.emit('overtime:fact', { fact: 'ourFlamer', on: next });
}

function pruneDead(events?: Ctx['events']): void {
  let bus = events;
  for (const [uid, rec] of activeTroopers) {
    if (!rec.e.alive || rec.e.uid !== uid) {
      bus ??= rec.ctx.events;
      activeTroopers.delete(uid);
      releaseMuzzleOnly(rec.e.char);
    }
  }
  syncOurFlamer(bus);
}

/**
 * Handles the aftermath of a Flame Trooper's rear back-tank burst:
 * ignites him, ignites every living enemy within 6 m, spills a burning napalm pool, hides the intact tank mesh,
 * and triggers the squad's Overtime burst reaction line (`overtimeNet.burst`).
 */
export function handleTankBurst(rec: ActiveFlameTrooper): void {
  const { e, ctx, outpost } = rec;
  const center = e.center;
  const radius = FLAME_TROOPER_BURST_RADIUS;
  const rSq = radius * radius;

  // Hide the intact twin tanks on the corpse so the burst reads visually.
  const dressed = dressedByChar.get(e.char);
  if (dressed) dressed.tanks.visible = false;

  // Ignite the Flame Trooper himself (he is NOT fireproof).
  e.burning = Math.max(e.burning, 6);
  e.char?.setBurn?.(1);

  // Ignite every living enemy within 6 m of the burst.
  const alive = ctx.enemies?.alive;
  if (alive) {
    for (let i = 0; i < alive.length; i++) {
      const other = alive[i]!;
      if (other === e || !other.alive) continue;
      const distSq = other.center.distanceToSquared(center);
      if (distSq <= rSq) {
        ctx.enemies.afflict?.(other, 'burn', 6);
      }
    }
  }

  // Spill burning fuel at the burst site so the 6 m zone burns briefly.
  ctx.world?.objects?.fire?.spillFuel?.(center, UP, 2.4, 'napalm', 0.85);

  // Tell OvertimeNet so nearby squadmates say their burst reaction ("I told him. I told all of them.").
  outpost?.overtimeNet?.burst(center);
}

function wireBus(ctx: Ctx): void {
  const events = ctx.events;
  if (!events || wiredBuses.has(events)) return;
  wiredBuses.add(events);

  events.on('enemy:killed', (k: KillEvent) => {
    const enemy = k.enemy as Enemy;
    const rec = activeTroopers.get(enemy.uid);
    if (!rec || rec.e !== enemy) {
      pruneDead(events);
      return;
    }
    if (enemy.tankBlown) handleTankBurst(rec);
    activeTroopers.delete(enemy.uid);
    releaseMuzzleOnly(enemy.char);
    events.emit('overtime:troop', { troop: 'flameTrooper', id: enemy.uid, state: 'dead' });
    syncOurFlamer(events);
  });

  events.on('prisoner:secured', p => {
    const enemy = p.enemy as Enemy;
    const rec = activeTroopers.get(enemy.uid);
    if (!rec || rec.e !== enemy) return;
    activeTroopers.delete(enemy.uid);
    releaseMuzzleOnly(enemy.char);
    events.emit('overtime:troop', { troop: 'flameTrooper', id: enemy.uid, state: 'captured' });
    syncOurFlamer(events);
  });

  events.on('enemy:escaped', ev => {
    const enemy = ev.enemy as Enemy;
    const rec = activeTroopers.get(enemy.uid);
    if (!rec || rec.e !== enemy) return;
    activeTroopers.delete(enemy.uid);
    releaseMuzzleOnly(enemy.char);
    syncOurFlamer(events);
  });

  events.on('game:state', g => {
    if (g.to === 'menu') resetFlameTroopers(events);
  });
}

function stripDefaultPlates(e: Enemy): void {
  if (!e.plates || e.plates.length === 0) return;
  for (const plate of e.plates) {
    if (plate.mesh) plate.mesh.visible = false;
  }
  e.plates.length = 0;
  e.armor = 0;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Enlistment (Overtime waves + Test Range lab spawn)
// ---------------------------------------------------------------------------------------------------------------------------

/**
 * Turns a freshly-spawned Outpost `Soldier` (built on the `trooper` body) into an Overtime Flame Trooper.
 * Registered with `registerTroop({ id: 'flameTrooper', enlist })`.
 */
export function enlistFlameTrooper(s: Soldier): void {
  const e = s.e;
  const outpost = s.squad?.outpost ?? null;
  const ctx = outpost?.w?.ctx;

  s.def = FLAME_TROOPER_ROLE;
  s.mag = FLAME_TROOPER_ROLE.mag;
  s.reserve = FLAME_TROOPER_ROLE.mag * FLAME_TROOPER_ROLE.mags;
  s.morale = s.baseMorale = Math.max(s.baseMorale, FLAME_TROOPER_ROLE.morale);
  s.grenades = 0;

  e.def = FLAME_TROOPER_DEF;
  e.attacks = FLAME_TROOPER_ATTACKS;
  e.behaviours = FLAME_TROOPER_BEHAVIOURS;
  e.tankBlown = false;
  stripDefaultPlates(e);
  dressFlameTrooperChar(e.char, ctx);

  if (ctx) {
    wireBus(ctx);
    pruneDead(ctx.events);
    activeTroopers.set(e.uid, { e, uid: e.uid, ctx, outpost });
    ctx.events.emit('overtime:troop', { troop: 'flameTrooper', id: e.uid, state: 'arrived' });
    syncOurFlamer(ctx.events);
  }
}

/**
 * Equips any `trooper` Enemy as a Flame Trooper (used by the Test Range / Dev Panel spawn button,
 * working both on Test Range without Outpost and on Kill House with Outpost).
 */
export function equipFlameTrooper(e: Enemy, ctx: Ctx, ai: 'off' | 'patrol' | 'on' = 'on'): Enemy {
  const s = soldierOf(e);
  if (s) {
    enlistFlameTrooper(s);
    if (ai !== 'on') e.attacks = [];
    return e;
  }
  e.def = FLAME_TROOPER_DEF;
  e.tankBlown = false;
  stripDefaultPlates(e);
  dressFlameTrooperChar(e.char, ctx);
  if (ai === 'on') {
    e.attacks = FLAME_TROOPER_ATTACKS;
    e.behaviours = [advance(1, 0), engage({ engage: 10.5, hold: 7, backOff: 0 }, 0.9), ...ENEMIES.burner.behaviours.slice(2)];
  }
  wireBus(ctx);
  pruneDead(ctx.events);
  activeTroopers.set(e.uid, { e, uid: e.uid, ctx, outpost: null });
  ctx.events.emit('overtime:troop', { troop: 'flameTrooper', id: e.uid, state: 'arrived' });
  syncOurFlamer(ctx.events);
  return e;
}

registerTroop({
  id: 'flameTrooper',
  enlist: enlistFlameTrooper,
});
