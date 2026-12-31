/**
 * Projectile bodies. One InstancedMesh per shape, so a Warthog run costs the same draw calls as one
 * shell. All unlit and HDR so bloom heats them, per the FX language in DESIGN section 3.
 */
import * as THREE from 'three';
import type { Ctx, TracerKind } from '../core/contracts';
import { clamp } from '../core/math';
import { TUNING } from './data';
import type { ChargeKind } from '../core/gameplay';
import { claymoreAim } from './charges';
import type { Projectile, ProjectileKind } from './Projectiles';
import { CHARGE_WORLD, chargeGeometry } from './viewmodels/models/charges';

const CAPACITY: Record<ProjectileKind, number> = {
  rocket: 96, shell: 64, grenade: 32, bullet: 192, plasma: 64, stake: 24, acid: 48,
};

/** Per tracer kind: enemy bullets and bolts read by colour alone. */
const BULLET_TINT: Partial<Record<TracerKind, number>> = {
  enemy: 0xff2a1a, plasma: 0x35c8ff, heavy: 0xffc040, hellfire: 0xff6a00, bloodthirst: 0xff1020, berserk: 0xff0040, rail: 0x80e0ff,
};

function hdr(hex: number, gain: number): THREE.Color {
  return new THREE.Color(hex).multiplyScalar(gain);
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let vertices = 0;
  let indices = 0;
  for (const g of parts) {
    vertices += g.getAttribute('position').count;
    indices += g.index ? g.index.count : g.getAttribute('position').count;
  }
  const position = new Float32Array(vertices * 3);
  const index = new Uint32Array(indices);
  let vo = 0;
  let io = 0;
  for (const g of parts) {
    const pos = g.getAttribute('position');
    position.set(pos.array as Float32Array, vo * 3);
    const n = g.index ? g.index.count : pos.count;
    for (let i = 0; i < n; i++) index[io + i] = (g.index ? g.index.getX(i) : i) + vo;
    vo += pos.count;
    io += n;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(position, 3));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}

/** Merge geometries preserving vertex normals so lit MeshStandardMaterial projectiles shade cleanly. */
function mergedLit(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let vertices = 0;
  let indices = 0;
  for (const g of parts) {
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    vertices += g.getAttribute('position').count;
    indices += g.index ? g.index.count : g.getAttribute('position').count;
  }
  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const index = new Uint32Array(indices);
  let vo = 0;
  let io = 0;
  for (const g of parts) {
    const pos = g.getAttribute('position');
    const nrm = g.getAttribute('normal');
    position.set(pos.array as Float32Array, vo * 3);
    normal.set(nrm.array as Float32Array, vo * 3);
    const n = g.index ? g.index.count : pos.count;
    for (let i = 0; i < n; i++) index[io + i] = (g.index ? g.index.getX(i) : i) + vo;
    vo += pos.count;
    io += n;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(position, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}

const rotated = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0): THREE.BufferGeometry => {
  if (rx) g.rotateX(rx);
  return g.translate(x, y, z);
};

/** Long interceptor with deployed swept fins and a short second set of steering vanes.
 * One lit instance per missile, including MIRV children. */
function interceptor(): THREE.BufferGeometry {
  const parts = [
    new THREE.CylinderGeometry(0.063, 0.063, 0.52, 12),
    rotated(new THREE.CylinderGeometry(0.038, 0.063, 0.105, 12), 0, 0.3125, 0),
    rotated(new THREE.ConeGeometry(0.038, 0.079, 12), 0, 0.4045, 0),
    rotated(new THREE.CylinderGeometry(0.044, 0.054, 0.042, 12), 0, -0.281, 0),
  ];
  const fin = new THREE.Shape();
  fin.moveTo(0, 0.052);
  fin.lineTo(0.15, 0.052);
  fin.lineTo(0.042, 0.148);
  fin.lineTo(-0.02, 0.148);
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.ExtrudeGeometry(fin, { depth: 0.009, bevelEnabled: false });
    blade.translate(0, 0, -0.0045).rotateZ(Math.PI / 2);
    const angle = i * Math.PI / 2 + Math.PI / 4;
    parts.push(blade.clone().scale(0.74, 0.5, 0.7).translate(0, 0.18, 0).rotateY(angle));
    parts.push(blade.translate(0, -0.25, 0).rotateY(angle));
  }
  return mergedLit(parts);
}

/** Nose along +Y, origin at the centre of mass. */
function rocketBody(): THREE.BufferGeometry {
  const fin = (a: number): THREE.BufferGeometry => {
    const g = new THREE.BoxGeometry(0.012, 0.11, 0.09);
    g.translate(0, -0.13, 0.09);
    g.rotateY(a);
    return g;
  };
  return merged([
    new THREE.CylinderGeometry(0.075, 0.075, 0.34, 6),
    rotated(new THREE.ConeGeometry(0.075, 0.14, 6), 0, 0.24, 0),
    rotated(new THREE.CylinderGeometry(0.05, 0.065, 0.06, 6), 0, -0.2, 0),
    fin(0), fin(Math.PI / 2), fin(Math.PI), fin(-Math.PI / 2),
  ]);
}

/** The siege rocket (`rocketSiege`), drawn at `TUNING.rocketSiege.size`: a wide drum of a warhead on a thin motor, fins open. */
function siegeRocketBody(): THREE.BufferGeometry {
  const parts = [
    rotated(new THREE.CylinderGeometry(0.042, 0.042, 0.3, 14), 0, -0.15, 0),
    rotated(new THREE.CylinderGeometry(0.036, 0.052, 0.05, 14), 0, -0.325, 0),
    rotated(new THREE.CylinderGeometry(0.122, 0.042, 0.07, 20), 0, 0.035, 0),
    rotated(new THREE.CylinderGeometry(0.122, 0.122, 0.2, 20), 0, 0.17, 0),
    rotated(new THREE.CylinderGeometry(0.084, 0.122, 0.09, 20), 0, 0.315, 0),
    rotated(new THREE.CylinderGeometry(0.026, 0.084, 0.075, 20), 0, 0.3975, 0),
    rotated(new THREE.CylinderGeometry(0.01, 0.014, 0.06, 10), 0, 0.465, 0),
  ];
  const fin = new THREE.Shape();
  fin.moveTo(0, 0.036);
  fin.lineTo(0.12, 0.036);
  fin.lineTo(0.05, 0.15);
  fin.lineTo(-0.02, 0.15);
  for (let i = 0; i < 6; i++) {
    const blade = new THREE.ExtrudeGeometry(fin, { depth: 0.008, bevelEnabled: false });
    parts.push(blade.translate(0, 0, -0.004).rotateZ(Math.PI / 2).translate(0, -0.29, 0).rotateY(i * Math.PI / 3));
  }
  return mergedLit(parts);
}

/** Its bands, in the warhead's colour. */
function siegeRocketBand(): THREE.BufferGeometry {
  return mergedLit([
    rotated(new THREE.CylinderGeometry(0.1255, 0.1255, 0.02, 20), 0, 0.245, 0),
    rotated(new THREE.CylinderGeometry(0.1255, 0.1255, 0.012, 20), 0, 0.09, 0),
  ]);
}

/**
 * The Rocket's thermobaric round (`rocketThermo`): a fat blunt canister of fuel where the rocket has a pointed nose, a
 * standoff probe ahead of it, a waist behind and the same fins. Nose along +Y, as `rocketBody`.
 */
function thermoRocketBody(): THREE.BufferGeometry {
  const fin = (a: number): THREE.BufferGeometry => {
    const g = new THREE.BoxGeometry(0.012, 0.11, 0.1);
    g.translate(0, -0.15, 0.1);
    g.rotateY(a);
    return g;
  };
  return mergedLit([
    // Motor, waist, canister with a chamfered shoulder at each end, blunt cap.
    rotated(new THREE.CylinderGeometry(0.062, 0.062, 0.2, 12), 0, -0.1, 0),
    rotated(new THREE.CylinderGeometry(0.092, 0.062, 0.04, 12), 0, 0.02, 0),
    rotated(new THREE.CylinderGeometry(0.092, 0.092, 0.2, 12), 0, 0.14, 0),
    rotated(new THREE.CylinderGeometry(0.07, 0.092, 0.035, 12), 0, 0.2575, 0),
    rotated(new THREE.CylinderGeometry(0.045, 0.07, 0.02, 12), 0, 0.285, 0),
    rotated(new THREE.CylinderGeometry(0.05, 0.066, 0.05, 12), 0, -0.225, 0),
    fin(0), fin(Math.PI / 2), fin(Math.PI), fin(-Math.PI / 2),
  ]);
}

/** Its markings and fuze: two hazard bands round the canister and the standoff probe that sets it off short of the wall. */
function thermoRocketBand(): THREE.BufferGeometry {
  return mergedLit([
    rotated(new THREE.CylinderGeometry(0.0945, 0.0945, 0.022, 12), 0, 0.2, 0),
    rotated(new THREE.CylinderGeometry(0.0945, 0.0945, 0.022, 12), 0, 0.08, 0),
    rotated(new THREE.CylinderGeometry(0.011, 0.016, 0.12, 8), 0, 0.355, 0),
    rotated(new THREE.CylinderGeometry(0.022, 0.022, 0.014, 8), 0, 0.42, 0),
  ]);
}

/** Mk-82 / Mk-84 general-purpose aerial iron bomb: streamlined low-drag teardrop body (nose along +Y). */
function bombHeBody(): THREE.BufferGeometry {
  return mergedLit([
    rotated(new THREE.CylinderGeometry(0.21, 0.23, 0.72, 12), 0, 0.08, 0),
    rotated(new THREE.CylinderGeometry(0.115, 0.21, 0.38, 12), 0, 0.63, 0),
    rotated(new THREE.ConeGeometry(0.115, 0.22, 12), 0, 0.93, 0),
    rotated(new THREE.CylinderGeometry(0.23, 0.115, 0.56, 12), 0, -0.56, 0),
    rotated(new THREE.CylinderGeometry(0.115, 0.085, 0.26, 10), 0, -0.97, 0),
  ]);
}

/** Mk-82 / Mk-84 dark steel hardware: nose impact fuze, dorsal suspension lugs, cruciform fins, and box-tail shroud. */
function bombHeFins(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    rotated(new THREE.CylinderGeometry(0.032, 0.052, 0.16, 8), 0, 1.07, 0),
    rotated(new THREE.CylinderGeometry(0.075, 0.075, 0.035, 8), 0, 1.01, 0),
    rotated(new THREE.BoxGeometry(0.05, 0.09, 0.08), 0, 0.26, 0.23),
    rotated(new THREE.BoxGeometry(0.05, 0.09, 0.08), 0, -0.14, 0.24),
  ];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const fin = new THREE.BoxGeometry(0.034, 0.54, 0.34);
    fin.translate(0, -0.84, 0.20);
    fin.rotateY(a);
    parts.push(fin);

    // Box-tail stabilizer shroud plate connecting adjacent fin tips.
    const plate = new THREE.BoxGeometry(0.51, 0.19, 0.032);
    plate.translate(0, -0.96, 0.255);
    plate.rotateY(a + Math.PI / 4);
    parts.push(plate);
  }
  return mergedLit(parts);
}

/** Mk-82 / Mk-84 ordnance yellow high-explosive warhead bands. */
function bombHeBand(): THREE.BufferGeometry {
  return mergedLit([
    rotated(new THREE.CylinderGeometry(0.184, 0.214, 0.12, 12), 0, 0.52, 0),
    rotated(new THREE.CylinderGeometry(0.228, 0.232, 0.06, 12), 0, 0.22, 0),
  ]);
}

/** BLU-27 incendiary napalm firebomb canister: brushed aluminum tank, blunt tapered cones, stub tail strakes. */
function bombNapalmBody(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(0.23, 0.23, 1.34, 12),
    rotated(new THREE.CylinderGeometry(0.095, 0.23, 0.38, 12), 0, 0.86, 0),
    rotated(new THREE.ConeGeometry(0.095, 0.16, 10), 0, 1.13, 0),
    rotated(new THREE.CylinderGeometry(0.23, 0.095, 0.38, 12), 0, -0.86, 0),
    rotated(new THREE.CylinderGeometry(0.095, 0.055, 0.14, 10), 0, -1.12, 0),
    rotated(new THREE.CylinderGeometry(0.065, 0.065, 0.05, 8), 0, 0.15, 0.24, Math.PI / 2),
  ];
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.BoxGeometry(0.028, 0.34, 0.20);
    fin.translate(0, -0.92, 0.17);
    fin.rotateY((i * Math.PI) / 2);
    parts.push(fin);
  }
  return mergedLit(parts);
}

/** BLU-27 napalm canister bright red-orange incendiary hazard stripes & igniter collar. */
function bombNapalmBand(): THREE.BufferGeometry {
  return mergedLit([
    rotated(new THREE.CylinderGeometry(0.236, 0.236, 0.18, 12), 0, 0.46, 0),
    rotated(new THREE.CylinderGeometry(0.236, 0.236, 0.16, 12), 0, -0.44, 0),
    rotated(new THREE.CylinderGeometry(0.115, 0.145, 0.08, 12), 0, 0.98, 0),
  ]);
}

/** BLU-121/B Thermobaric ("Fuel-Air") heavy warhead: massive matte-charcoal pressure hull + reinforced cruciform tail. */
function bombThermoBody(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    rotated(new THREE.CylinderGeometry(0.29, 0.30, 1.18, 14), 0, 0.04, 0),
    rotated(new THREE.CylinderGeometry(0.16, 0.29, 0.42, 14), 0, 0.84, 0),
    rotated(new THREE.ConeGeometry(0.16, 0.28, 12), 0, 1.19, 0),
    rotated(new THREE.CylinderGeometry(0.055, 0.08, 0.16, 8), 0, 1.38, 0), // nose proximity probe
    rotated(new THREE.CylinderGeometry(0.30, 0.16, 0.54, 14), 0, -0.82, 0),
    rotated(new THREE.CylinderGeometry(0.16, 0.12, 0.28, 12), 0, -1.22, 0),
  ];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const fin = new THREE.BoxGeometry(0.045, 0.62, 0.42);
    fin.translate(0, -1.04, 0.26);
    fin.rotateY(a);
    parts.push(fin);
    const shroud = new THREE.BoxGeometry(0.64, 0.22, 0.04);
    shroud.translate(0, -1.20, 0.33);
    shroud.rotateY(a + Math.PI / 4);
    parts.push(shroud);
  }
  return mergedLit(parts);
}

/** BLU-121/B Thermobaric bright orange/gold triple fuel-air hazard bands & collar. */
function bombThermoBand(): THREE.BufferGeometry {
  return mergedLit([
    rotated(new THREE.CylinderGeometry(0.298, 0.302, 0.16, 14), 0, 0.48, 0),
    rotated(new THREE.CylinderGeometry(0.304, 0.304, 0.12, 14), 0, 0.16, 0),
    rotated(new THREE.CylinderGeometry(0.304, 0.304, 0.14, 14), 0, -0.36, 0),
    rotated(new THREE.CylinderGeometry(0.18, 0.22, 0.09, 12), 0, 0.96, 0),
  ]);
}

export function stakeBody(): THREE.BufferGeometry {
  return mergedLit([
    new THREE.CylinderGeometry(0.018, 0.018, 0.86, 5),
    rotated(new THREE.ConeGeometry(0.03, 0.12, 5), 0, 0.49, 0),
    rotated(new THREE.CylinderGeometry(0.032, 0.032, 0.05, 5), 0, -0.4, 0),
  ]);
}

/** 40mm sticky bomb: flat magnetic base at -Y, chunky ribbed canister, dome nose at +Y. */
function stickyBody(): THREE.BufferGeometry {
  return merged([
    rotated(new THREE.CylinderGeometry(0.095, 0.105, 0.035, 8), 0, -0.03, 0),
    rotated(new THREE.CylinderGeometry(0.072, 0.082, 0.12, 8), 0, 0.045, 0),
    rotated(new THREE.CylinderGeometry(0.052, 0.072, 0.04, 8), 0, 0.12, 0),
  ]);
}

/** Snake-Eye high-drag retarded bomb cruciform parachute canopy (trailing behind -Y tail). */
function bombChuteCanopy(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    // Flared cruciform nylon drag canopy dome + cross arms
    rotated(new THREE.CylinderGeometry(0.18, 0.72, 0.56, 10, 1, true), 0, -2.55, 0),
    rotated(new THREE.BoxGeometry(1.58, 0.34, 0.52), 0, -2.72, 0),
    rotated(new THREE.BoxGeometry(0.52, 0.34, 1.58), 0, -2.72, 0),
    rotated(new THREE.CylinderGeometry(0.72, 0.62, 0.14, 10), 0, -2.86, 0),
  ];
  return mergedLit(parts);
}

/** Four taut suspension shroud cords connecting the Snake-Eye tail pack to the deployed drag chute. */
function bombChuteLines(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const cord = new THREE.CylinderGeometry(0.018, 0.018, 1.65, 5);
    cord.rotateZ(0.26);
    cord.translate(0.24, -1.78, 0);
    cord.rotateY(a);
    parts.push(cord);
  }
  return mergedLit(parts);
}

interface Layer {
  mesh: THREE.InstancedMesh;
  count: number;
}

function layer(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number): Layer {
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return { mesh, count: 0 };
}

const basic = (color: THREE.Color, extra: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({ color, toneMapped: false, ...extra });

const metal = (color: number, roughness: number, metalness: number, emissive = 0x000000): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive });

/** Built once however many games are made: shading one takes some milliseconds. */
const chargeModels = new Map<ChargeKind | 'plain', THREE.BufferGeometry>();
function charge(kind: ChargeKind | 'plain'): Layer {
  let g = chargeModels.get(kind);
  if (!g) chargeModels.set(kind, (g = chargeGeometry(kind)));
  const shine = kind === 'shaped' ? 0.55 : 0.18;
  return layer(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: kind === 'shaped' ? 0.36 : 0.56, metalness: shine, emissive: 0x0b0d08 }), TUNING.satchel.maxOut * 4);
}

interface StuckStake {
  position: THREE.Vector3;
  rotation: THREE.Quaternion;
  until: number;
}

const Y = new THREE.Vector3(0, 1, 0);
const WHITE = new THREE.Color(1, 1, 1);

export class ProjectileVisuals {
  private readonly layers: Record<
    ProjectileKind
    | 'flare' | 'blink'
    | 'sticky' | 'stickyLed' | 'satchel' | 'satchelLed' | ChargeKind
    | 'bombHeBody' | 'bombHeFins' | 'bombHeBand'
    | 'bombNapalmBody' | 'bombNapalmBand'
    | 'bombThermoBody' | 'bombThermoBand'
    | 'thermoRocket' | 'thermoRocketBand' | 'siegeRocket' | 'siegeRocketBand' | 'siegeFlare' | 'interceptor'
    | 'bombChuteCanopy' | 'bombChuteLines',
    Layer
  >;
  private readonly layerList: Layer[];
  private readonly tints = new WeakMap<Projectile, THREE.Color>();
  private readonly stuck: StuckStake[] = [];
  private stuckHead = 0;
  private stuckDirty = false;
  private stuckActive = 0;
  private stuckNextExpire = Infinity;
  private prevStakeLive = 0;
  private hadLive = false;
  private warmed = false;

  private readonly matrix = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly spin = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private readonly pos = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();

  constructor(private readonly ctx: Ctx) {
    this.layers = {
      interceptor: layer(interceptor(), metal(0xe3e9ed, 0.42, 0.3, 0x202834), CAPACITY.rocket),
      rocket: layer(rocketBody(), basic(hdr(0xc8d0d8, 0.9)), CAPACITY.rocket),
      // The thermobaric rocket: a dark blunt canister with amber hazard bands, so it reads as another round on any screen.
      thermoRocket: layer(thermoRocketBody(), metal(0x2a3038, 0.5, 0.5, 0x0c0e11), CAPACITY.rocket),
      thermoRocketBand: layer(thermoRocketBand(), basic(hdr(0xffa020, 1.9)), CAPACITY.rocket),
      siegeRocket: layer(siegeRocketBody(), metal(0x6d7048, 0.35, 0.5, 0x14150d), 16),
      siegeRocketBand: layer(siegeRocketBand(), basic(hdr(0xffa020, 1.5)), 16),
      // Seen from behind for its whole flight: round, with a white-hot heart inside the orange.
      siegeFlare: layer(mergedLit([
        rotated(new THREE.ConeGeometry(0.052, 0.5, 24, 1, true), 0, 0, 0), rotated(new THREE.ConeGeometry(0.03, 0.34, 20, 1, true), 0, -0.08, 0),
        rotated(new THREE.ConeGeometry(0.017, 0.2, 16, 1, true), 0, -0.15, 0),
      ]), basic(hdr(0xffa030, 2.6), { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }), 16),
      flare: layer(new THREE.ConeGeometry(0.1, 0.5, 6), basic(hdr(0xffa030, 5), { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }), CAPACITY.rocket),
      shell: layer(new THREE.CylinderGeometry(0.019, 0.033, 0.9, 8), basic(hdr(0xffce8a, 3)), CAPACITY.shell),
      grenade: layer(new THREE.IcosahedronGeometry(0.11, 1), basic(hdr(0x3a4a3a, 1)), CAPACITY.grenade),
      bullet: layer(new THREE.CapsuleGeometry(0.035, 1, 2, 6), basic(WHITE.clone()), CAPACITY.bullet),
      plasma: layer(new THREE.IcosahedronGeometry(0.2, 0), basic(WHITE.clone()), CAPACITY.plasma),
      acid: layer(
        merged([
          new THREE.IcosahedronGeometry(0.22, 1),
          rotated(new THREE.IcosahedronGeometry(0.14, 1), 0.04, -0.22, 0.03),
          rotated(new THREE.IcosahedronGeometry(0.09, 0), -0.05, -0.38, -0.02),
        ]),
        basic(hdr(0x62ff24, 2.3)),
        CAPACITY.acid,
      ),
      stake: layer(stakeBody(), basic(hdr(0x9aa4ad, 1)), CAPACITY.stake + TUNING.stake.maxStuck),
      // An exploding bolt's light, on its tail, lit with each beep.
      blink: layer(new THREE.IcosahedronGeometry(0.07, 1), basic(hdr(0xff1008, 4)), CAPACITY.stake),
      // Milkor MGL sticky bomb: chunky olive-steel 40mm canister + pulsing red-amber armed LED.
      sticky: layer(stickyBody(), basic(hdr(0x4b5642, 1.05)), CAPACITY.shell),
      stickyLed: layer(new THREE.IcosahedronGeometry(0.048, 1), basic(hdr(0xff4210, 5.5)), CAPACITY.shell),
      // The satchel charge, and the red light on top of it and of every other charge.
      satchel: charge('plain'),
      satchelLed: layer(new THREE.IcosahedronGeometry(0.058, 1), basic(hdr(0xff1e12, 7.5)), CAPACITY.shell),
      // The satchel's charge mods: the very models that are in the hand (viewmodels/models/charges.ts).
      demo: charge('demo'), mine: charge('mine'), claymore: charge('claymore'), shaped: charge('shaped'), tankmine: charge('tankmine'), ied: charge('ied'),
      // Modeled aircraft gravity bombs (Mk-82 / Mk-84 HE, BLU-27 Napalm, BLU-121/B Thermobaric, & Snake-Eye drag parachute).
      bombHeBody: layer(bombHeBody(), metal(0x4a563d, 0.58, 0.28, 0x0b0e08), CAPACITY.shell),
      bombHeFins: layer(bombHeFins(), metal(0x282e36, 0.44, 0.62, 0x07090b), CAPACITY.shell),
      bombHeBand: layer(bombHeBand(), metal(0xf2c62c, 0.46, 0.16, 0x3a2b04), CAPACITY.shell),
      bombNapalmBody: layer(bombNapalmBody(), metal(0xaeb8c2, 0.34, 0.72, 0x161a1e), CAPACITY.shell),
      bombNapalmBand: layer(bombNapalmBand(), metal(0xe83b1c, 0.42, 0.18, 0x3b0c04), CAPACITY.shell),
      bombThermoBody: layer(bombThermoBody(), metal(0x1f242b, 0.42, 0.64, 0x090b0e), CAPACITY.shell),
      bombThermoBand: layer(bombThermoBand(), metal(0xff8e1c, 0.32, 0.24, 0x6e2d04), CAPACITY.shell),
      bombChuteCanopy: layer(
        bombChuteCanopy(),
        new THREE.MeshStandardMaterial({ color: 0xf4ece0, roughness: 0.82, metalness: 0.04, emissive: 0x3a2612, side: THREE.DoubleSide }),
        CAPACITY.shell,
      ),
      bombChuteLines: layer(bombChuteLines(), metal(0x3a3f46, 0.72, 0.25, 0x0a0c0e), CAPACITY.shell),
    };
    this.layerList = Object.values(this.layers);
    for (const k of ['bullet', 'plasma'] as const) {
      this.layers[k].mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY[k] * 3), 3);
      this.layers[k].mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    for (let i = 0; i < TUNING.stake.maxStuck; i++) {
      this.stuck.push({ position: new THREE.Vector3(), rotation: new THREE.Quaternion(), until: 0 });
    }
  }

  init(): void {
    const scene = this.ctx.render.scene;
    for (let i = 0; i < this.layerList.length; i++) scene.add(this.layerList[i]!.mesh);
  }

  clear(): void {
    for (const s of this.stuck) s.until = 0;
    this.stuckDirty = true;
    this.stuckNextExpire = Infinity;
  }

  /** Remembers the colour a projectile draws in. Called once at spawn, so no per-frame lookup logic. */
  tint(p: Projectile, tracer: TracerKind | undefined): void {
    if (p.kind !== 'bullet' && p.kind !== 'plasma') return;
    let color = this.tints.get(p);
    if (!color) this.tints.set(p, (color = new THREE.Color()));
    if (p.kind === 'plasma') {
      if (p.lanceMod === 'implosion') { color.setHex(0xb86eff).multiplyScalar(4.4); return; }
      if (p.lanceMod === 'arc') { color.setHex(0x7ff4ff).multiplyScalar(4.6); return; }
      if (p.sticky) { color.setHex(0x5dff8a).multiplyScalar(4.4); return; }
    }
    const hex = (tracer && BULLET_TINT[tracer]) ?? (p.kind === 'plasma' ? 0x35c8ff : 0xffee60);
    color.setHex(hex).multiplyScalar(p.kind === 'plasma' ? 4 : 3.2);
  }

  /** A stake in a wall outlives the fight. Oldest out when the cap is reached. */
  stick(point: THREE.Vector3, dir: THREE.Vector3, seconds: number): void {
    const s = this.stuck[this.stuckHead]!;
    this.stuckHead = (this.stuckHead + 1) % this.stuck.length;
    // Sunk nose-first with most of the shaft showing.
    s.position.copy(point).addScaledVector(dir, -0.28);
    s.rotation.setFromUnitVectors(Y, dir);
    s.until = this.ctx.time.elapsed + seconds;
    this.stuckDirty = true;
    if (s.until < this.stuckNextExpire) this.stuckNextExpire = s.until;
  }

  draw(live: readonly Projectile[], dt: number): void {
    const now = this.ctx.time.elapsed;
    const expired = now >= this.stuckNextExpire;
    if (this.warmed && live.length === 0 && !this.hadLive && !this.stuckDirty && !expired) return;

    const L = this.layers;
    const list = this.layerList;
    for (let i = 0; i < list.length; i++) list[i]!.count = 0;
    for (let i = 0; i < live.length; i++) this.place(live[i]!, dt);

    const stakes = L.stake;
    const liveStakes = stakes.count;
    const writeStakes = liveStakes > 0 || this.prevStakeLive > 0 || this.stuckDirty || expired;
    if (writeStakes) {
      let active = 0;
      let nextExpire = Infinity;
      const maxStakes = stakes.mesh.instanceMatrix.count;
      for (let i = 0; i < this.stuck.length; i++) {
        const s = this.stuck[i]!;
        if (s.until <= now) continue;
        if (s.until < nextExpire) nextExpire = s.until;
        if (stakes.count >= maxStakes) continue;
        this.scale.set(1, 1, 1);
        this.matrix.compose(s.position, s.rotation, this.scale);
        stakes.mesh.setMatrixAt(stakes.count++, this.matrix);
        active++;
      }
      this.stuckActive = active;
      this.stuckNextExpire = nextExpire;
      this.stuckDirty = false;
      this.prevStakeLive = liveStakes;
    } else {
      stakes.count = this.stuckActive;
    }

    for (let i = 0; i < list.length; i++) {
      const l = list[i]!;
      l.mesh.count = l.count;
      l.mesh.visible = l.count > 0;
      if (l.count === 0 || (l === stakes && !writeStakes)) continue;
      l.mesh.instanceMatrix.clearUpdateRanges();
      l.mesh.instanceMatrix.addUpdateRange(0, l.count * 16);
      l.mesh.instanceMatrix.needsUpdate = true;
      if (l.mesh.instanceColor) {
        l.mesh.instanceColor.clearUpdateRanges();
        l.mesh.instanceColor.addUpdateRange(0, l.count * 3);
        l.mesh.instanceColor.needsUpdate = true;
      }
    }
    this.warmed = true;
    this.hadLive = live.length > 0;
  }

  private put(l: Layer, position: THREE.Vector3, rotation: THREE.Quaternion, sx: number, sy: number, sz: number): number {
    const at = l.count;
    if (at >= l.mesh.instanceMatrix.count) return -1;
    this.scale.set(sx, sy, sz);
    this.matrix.compose(position, rotation, this.scale);
    l.mesh.setMatrixAt(at, this.matrix);
    l.count++;
    return at;
  }

  /** A satchel's charge: tumbling through the air, then sitting on its base, a claymore on its legs with its face the way it looks. */
  private placeCharge(p: Projectile, kind: ChargeKind | 'plain', pos: THREE.Vector3, dt: number): void {
    const W = CHARGE_WORLD[kind];
    const led = this.led.set(W.led[0], W.led[1], W.led[2]);
    let glow = 0.5;
    if (p.resting) {
      const stands = kind === 'claymore';
      // `position` is 5.5 cm off what it lies on (Projectiles.stickCharge); the model's base goes back down onto it.
      const lift = W.base * W.size - 0.055;
      if (stands) {
        const face = claymoreAim(p, this.face);
        // Out of a wall the plate stands on its edge, upright; on a floor on that floor's own up.
        const up = Math.abs(face.y) > 0.9 ? this.up.set(1, 0, 0) : this.dir.y >= 0.55 ? this.up.copy(this.dir) : this.up.copy(Y).addScaledVector(face, -face.y).normalize();
        this.basis.makeBasis(this.side.crossVectors(face, up).normalize(), up, this.back.copy(face).negate());
        this.spin.setFromRotationMatrix(this.basis);
        if (this.dir.y >= 0.55) pos.addScaledVector(up, lift);
      } else {
        this.spin.copy(this.quat);
        pos.addScaledVector(this.dir, lift);
      }
      // The plain ones are waited for and set off by hand: their beacon is the big one.
      glow = kind === 'plain' || kind === 'demo' ? (p.blink > 0 ? 1.3 : 0.5) : p.blink > 0 ? 0.62 : 0.2;
    } else {
      p.spin += dt * 7.5;
      this.spin.setFromAxisAngle(this.dir.set(0.85, 0.2, 0.48).normalize(), p.spin);
    }
    this.put(this.layers[kind === 'plain' ? 'satchel' : kind], pos, this.spin, W.size, W.size, W.size);
    this.put(this.layers.satchelLed, led.multiplyScalar(W.size).applyQuaternion(this.spin).add(pos), this.spin, glow, glow, glow);
  }

  private readonly led = new THREE.Vector3();
  private readonly face = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly back = new THREE.Vector3();
  private readonly basis = new THREE.Matrix4();

  private place(p: Projectile, dt: number): void {
    const L = this.layers;
    const pos = this.pos.copy(p.position);
    if (p.visualHold > 0) {
      p.visualHold -= dt;
      pos.addScaledVector(p.visualOffset, clamp(p.visualHold / 0.12));
    }
    const speed = p.velocity.length();
    if (speed > 1e-3) this.dir.copy(p.velocity).divideScalar(speed);
    else this.dir.set(0, 1, 0);
    this.quat.setFromUnitVectors(Y, this.dir);

    switch (p.kind) {
      case 'rocket': {
        const k = p.size;
        if (p.quiver.active && p.quiver.round.sam) {
          this.put(L.interceptor, pos, this.quat, k, k, k);
          this.put(L.thermoRocketBand, pos, this.quat, k * 0.69, k, k * 0.69);
        } else if (p.siege) {
          this.put(L.siegeRocket, pos, this.quat, k, k, k);
          this.put(L.siegeRocketBand, pos, this.quat, k, k, k);
        } else if (p.thermo) {
          this.put(L.thermoRocket, pos, this.quat, k, k, k);
          this.put(L.thermoRocketBand, pos, this.quat, k, k, k);
        } else if (p.tandem) {
          this.put(L.rocket, pos, this.quat, k * 0.96, k * 1.24, k * 0.96);
          this.put(L.thermoRocketBand, pos, this.quat, k * 0.72, k * 0.65, k * 0.72);
        } else if (p.bunker) {
          this.put(L.rocket, pos, this.quat, k * 1.18, k * 1.06, k * 1.18);
        } else {
          this.put(L.rocket, pos, this.quat, k, k, k);
        }
        if (p.tripwire && p.resting) {
          // Stuck tripwire rocket: no motor flare, pulsing red-amber laser emitter LED at nose tip.
          const led = p.tripArmed ? (p.blink > 0 ? 1.35 : 0.68) : (p.blink > 0 ? 1.1 : 0.4);
          this.put(L.stickyLed, pos.addScaledVector(this.dir, 0.36 * k), this.quat, led * k, led * k, led * k);
          break;
        }
        // The flare points back along the path, flickering only through its length.
        this.spin.setFromUnitVectors(Y, this.dir.negate());
        this.put(p.siege ? L.siegeFlare : L.flare, pos.addScaledVector(this.dir, (p.siege ? 0.58 : 0.4) * k), this.spin, k, (0.8 + Math.random() * 0.7) * k, k);
        break;
      }
      case 'shell':
        if (p.sticky && p.source === 'satchel') {
          this.placeCharge(p, p.charge ?? 'plain', pos, dt);
          break;
        }
        if (p.sticky) {
          this.put(L.sticky, pos, this.quat, 1, 1, 1);
          // Pulsing red-amber armed LED on top of the canister: bright while blinking, dim ember between pulses.
          const ledScale = p.resting ? (p.blink > 0 ? 1.15 : 0.48) : 0.85;
          this.put(L.stickyLed, pos.addScaledVector(this.dir, 0.145), this.quat, ledScale, ledScale, ledScale);
          break;
        }
        if (p.bomb) {
          const k = p.size || 1;
          // Gentle axial roll around the bomb's velocity axis as gravity pitches the nose downward.
          p.spin += dt * (p.chute ? 0.55 : p.thermobaric ? 0.85 : 1.4);
          this.spin.setFromAxisAngle(Y, p.spin);
          this.quat.multiply(this.spin);
          if (p.thermobaric) {
            this.put(L.bombThermoBody, pos, this.quat, k, k, k);
            this.put(L.bombThermoBand, pos, this.quat, k, k, k);
          } else if (p.napalm) {
            this.put(L.bombNapalmBody, pos, this.quat, k, k, k);
            this.put(L.bombNapalmBand, pos, this.quat, k, k, k);
          } else {
            this.put(L.bombHeBody, pos, this.quat, k, k, k);
            this.put(L.bombHeFins, pos, this.quat, k, k, k);
            this.put(p.cluster || p.aerialCluster ? L.bombNapalmBand : L.bombHeBand, pos, this.quat, k, k, k);
            if (p.chute && p.age > 0.1) {
              const open = clamp((p.age - 0.1) / 0.16, 0.08, 1);
              const ck = k * open;
              this.put(L.bombChuteCanopy, pos, this.quat, ck * 1.15, k * (0.45 + 0.55 * open), ck * 1.15);
              this.put(L.bombChuteLines, pos, this.quat, ck, k * (0.45 + 0.55 * open), ck);
            }
          }
          break;
        }
        {
          const k = p.size || 1;
          this.put(L.shell, pos, this.quat, k * 0.85, k * 1.35, k * 0.85);
        }
        break;
      case 'grenade':
        p.spin += speed * dt * 2;
        this.spin.setFromAxisAngle(this.dir.set(0.6, 0.2, 0.77), p.spin);
        this.put(L.grenade, pos, this.spin, 1, 1, 1);
        break;
      case 'stake':
        this.put(L.stake, pos, this.quat, 1, 1, 1);
        if (p.blink > 0) this.put(L.blink, pos.addScaledVector(this.dir, -0.4), this.quat, 1, 1, 1);
        break;
      case 'bullet': {
        const at = this.put(L.bullet, pos, this.quat, 1, clamp(speed / 60, 0.2, 1.6), 1);
        if (at >= 0) L.bullet.mesh.setColorAt(at, this.tints.get(p) ?? WHITE);
        break;
      }
      case 'plasma': {
        // The Lance's ball sets its own size. Anything else is 1.
        const k = p.size;
        let at: number;
        if (p.sticky && p.resting) {
          const frac = clamp(p.age / (p.fuse > 0 ? p.fuse : 1));
          const pulse = 1 + (p.blink > 0 ? 0.28 : -0.05) + 0.35 * frac;
          at = this.put(L.plasma, pos, this.quat, k * pulse, k * pulse, k * pulse);
        } else if (p.lanceMod === 'implosion') {
          p.spin += dt * 11;
          this.spin.setFromAxisAngle(this.dir.set(0.45, 0.78, 0.42).normalize(), p.spin);
          at = this.put(L.plasma, pos, this.spin, k * 1.18, k * 1.18, k * 1.18);
        } else {
          at = this.put(L.plasma, pos, this.quat, k, 1.6 * k, k);
        }
        if (at >= 0) L.plasma.mesh.setColorAt(at, this.tints.get(p) ?? WHITE);
        break;
      }
      case 'acid': {
        const k = p.size || 1;
        p.spin += dt * 9;
        const stretch = 1 + Math.sin(p.spin) * 0.14;
        this.put(L.acid, pos, this.quat, k * (1.05 / stretch), k * 1.25 * stretch, k * (1.05 / stretch));
        break;
      }
    }
  }
}
