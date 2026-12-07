/**
 * Stage 7A: The tank, by parachute (docs/proposals/endless-humans-overtime.md sections 2.7 & 5).
 *
 * Strictly gated to Overtime tank / combined machine rounds (round >= 20; never rounds 1–10 or boss rounds).
 *
 * Sequence:
 *   1. Unarmed 4-turboprop cargo plane (AC-130 airframe without guns or stores) is heard 4.0 s before pallet
 *      release (`TANK_DROP.planeHeardBefore`) and crosses high along one of the map's `ApproachMark` lanes.
 *   2. At pallet release (`palletOut`), a true-footprint 4.2 x 8.8 m ground mark (plus 7.0 m blast ring) appears
 *      on the target `TankPad` (read from `marks.ts`, never hard-coded).
 *   3. Heavy pallet (4.2 x 8.8 m) carrying the tank descends for 9.0 s (`TANK_DROP.fallSeconds`) beneath three
 *      9.0 m diameter ribbed cargo canopies on 12.0 m suspension lines (`TANK_DROP`).
 *   4. Each canopy has an independent shootable hitbox (`ExtraTarget` on `VehicleSystem`):
 *        - 1 canopy shot: tank lands hard with its engine on fire (`engineFire`).
 *        - 2 canopies shot: a track comes off and it loses 30% health on impact (`trackOff`).
 *        - All 3 canopies shot: pallet plummets and arrives immediately as a burning wreck (`wreck`), awarding
 *          `DELIVERY REFUSED` feed + full tank kill score.
 *   5. Touchdown blast deals 220 damage in a 7.0 m radius to EVERYTHING (player, props, and enemy soldiers alike).
 *   6. Surviving canopies collapse and drape over the tank hull; 2.5 s after touchdown (`TANK_DROP.fightsAfter`),
 *      the crew cuts them loose and the tank begins fighting from where it landed (stationary, never drives,
 *      no HUD boss bar, no slow motion on death).
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Ctx, ExplosionKind } from '../../../core/contracts';
import type { ExplosionSpec, MissileTarget, VehicleRadarTarget } from '../../../core/gameplay';
import { clamp, wrapAngle } from '../../../core/math';
import { plate } from '../../../progression/callins/ac130Model';
import { Airframe, EngineSound, type AirframeSpec, type EngineSoundPlan, type RotorSpec } from '../../../progression/callins/airframe';
import { ModelBuilder, ModelMaterials } from '../../../progression/modelkit';
import type { Enemy } from '../../Enemy';
import type { EnemyManager } from '../../EnemyManager';
import { TANK } from '../../vehicles/data';
import type { GroundVehicle } from '../../vehicles/ground';
import type { ExtraTarget } from '../../vehicles/index';
import type { GroundModel } from '../../vehicles/models';
import type { CommsLine } from '../events';
import { VOICE_INDEX } from '../chatter/voices';
import { approachFrom } from './marks';
import {
  COMBINED_STAGGER_SECONDS,
  DROP_OUTCOMES,
  TANK_DROP,
  type ApproachMark,
  type CanopyState,
  type DropOutcome,
  type NetPallet,
  type OvertimeMarks,
  type OvertimeRound,
  type Point,
  type TankDropPhase,
  type TankPad,
} from './plan';
import type { SkySlots } from './sky';

// -------------------------------------------------------------------------------------------------
// Constants (all gameplay timing & geometry come straight from TANK_DROP in plan.ts)
// -------------------------------------------------------------------------------------------------

/** Metres the pallet descends under intact canopies over `TANK_DROP.fallSeconds` (9.0 s -> 3.33 m/s). */
export const DROP_ALTITUDE_ABOVE_PAD = 30;
/** Top deck thickness of the 4.2 x 8.8 m heavy airdrop pallet (tank treads sit cleanly on top). */
export const PALLET_DECK_Y = 0.38;
/** Cargo plane cruise speed in m/s (crosses high; 4.0 s inbound = 220 m lead-in). */
const CARGO_SPEED = 55;
/** Seconds the cargo plane keeps flying past the drop point before despawning. */
const CARGO_EXIT_SECONDS = 4.5;
/** Height of the suspension line confluence above the pallet base (clear of the tank turret). */
const CONFLUENCE_Y = PALLET_DECK_Y + 2.85;
/** Horizontal triad offset for the 3 canopies so three 9.0 m domes clear each other with zero overlap. */
const CANOPY_RING_R = 5.4;
/** Vertical lift from confluence to canopy skirt center so exact 3D line length = TANK_DROP.canopyLines (12.0 m). */
const CANOPY_RING_Y = Math.sqrt(TANK_DROP.canopyLines * TANK_DROP.canopyLines - CANOPY_RING_R * CANOPY_RING_R);
/** Health of each individual 9.0 m canopy hitbox (a few rifle shots or one rocket/flak blast tears it). */
export const CANOPY_HEALTH = 80;
/** Free-fall gravity (m/s^2) when all 3 canopies are destroyed. */
const FREEFALL_G = 18;
/** Seconds after cut-away that discarded canopies finish sliding off and fading clear. */
const CUT_SETTLE_SECONDS = 1.6;
const CUT_FADE_AFTER = 8;
/** Lower pitch bound (radians) for stationary dropped tanks so Office car park roof covers windows & plaza >= 14 m away. */
export const DROPPED_TANK_GUN_MIN = -0.65;
/** Feed & mark accent colours. */
const FEED_DELIVERED = '#ff7a30';
const FEED_REFUSED = '#ffba58';

/** Angles (radians) of the three canopies in the pallet's local XZ plane (fore, aft-left, aft-right). */
const CANOPY_ANGLES: readonly number[] = [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3];

/** Deterministic mulberry32 PRNG for co-op-reproducible sway and visual variation from `seed`. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Converts a pad's camera yaw (0 = -Z) to vehicle/pallet model yaw (+Z nose). */
export const padToModelYaw = (padYaw: number): number => wrapAngle(padYaw + Math.PI);

// -------------------------------------------------------------------------------------------------
// Unarmed Cargo Plane Model (AC-130 airframe re-dressed without guns, missiles, or sensor balls)
// -------------------------------------------------------------------------------------------------

type CargoMount = 'ramp';

const CARGO_GREY = '#525951';
const CARGO_LIGHT = '#666e64';
const CARGO_DARK = '#2e342f';
const CARGO_BELLY = '#3c423c';
const CARGO_STEEL = '#20252a';
const CARGO_GLASS = '#0d1216';
const CARGO_STRIPE = '#c79b2e';
const CARGO_ENGINES = [6.4, 12.2, -6.4, -12.2] as const;
const CARGO_ENGINE_Y = 1.86;
const CARGO_HUB_Z = 6.1;

function cargoTube(
  b: ModelBuilder, frontR: number, backR: number, frontZ: number, backZ: number, frontY: number, backY: number, color: string, seg = 16,
): void {
  const dz = frontZ - backZ;
  const dy = frontY - backY;
  b.cyl(frontR, backR, Math.hypot(dz, dy), seg, color, {
    at: [0, (frontY + backY) / 2, (frontZ + backZ) / 2],
    rot: [Math.PI / 2 - Math.atan2(dy, dz), 0, 0],
  });
}

function cargoBlades(b: ModelBuilder): void {
  b.solid(new THREE.ConeGeometry(0.42, 1.05, 10), CARGO_DARK, { at: [0, 0, 0.3], rot: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    b.box(0.3, 2.05, 0.05, CARGO_STEEL, { at: [Math.sin(a) * 1.1, Math.cos(a) * 1.1, 0], rot: [0.28, 0, -a] });
  }
}

export const CARGO_AIRFRAME: AirframeSpec<CargoMount> = {
  name: 'tank_drop_cargo',
  scale: 1.25,
  build(b) {
    // Fuselage: transport body without gun ports or nose sensor turrets.
    cargoTube(b, 2.25, 2.25, 8.2, -3.2, 0, 0, CARGO_GREY);
    cargoTube(b, 1.75, 2.25, 11.2, 8.2, -0.12, 0, CARGO_GREY);
    cargoTube(b, 0.95, 1.75, 13.0, 11.2, -0.42, -0.12, CARGO_GREY);
    b.solid(new THREE.SphereGeometry(1, 12, 8), CARGO_DARK, { at: [0, -0.44, 13.0], scale: [0.95, 0.9, 1.6] });
    // Upswept tail boom & lowered open rear cargo ramp.
    cargoTube(b, 2.25, 1.38, -3.2, -9.6, 0, 0.85, CARGO_GREY);
    cargoTube(b, 1.38, 0.62, -9.6, -13.2, 0.85, 1.65, CARGO_GREY);
    cargoTube(b, 0.62, 0.18, -13.2, -15.0, 1.65, 2.05, CARGO_DARK);
    // Open cargo bay interior glow & lowered rear loading ramp door.
    b.box(3.2, 0.24, 4.4, CARGO_BELLY, { at: [0, -1.6, -7.8], rot: [-0.28, 0, 0] });
    b.glow(new THREE.PlaneGeometry(2.8, 2.2), '#ffbe66', 2.2, { at: [0, -0.35, -5.6], rot: [0, Math.PI, 0] });
    // Flight deck windows.
    b.box(2.9, 0.75, 2.2, CARGO_LIGHT, { at: [0, 1.5, 10.2], rot: [0.18, 0, 0] });
    b.box(2.5, 0.42, 0.1, CARGO_GLASS, { at: [0, 1.46, 11.28], rot: [0.5, 0, 0] });
    for (const s of [1, -1]) b.box(0.1, 0.4, 1.3, CARGO_GLASS, { at: [s * 1.44, 1.46, 10.4] });
    b.box(0.9, 0.4, 7.0, CARGO_LIGHT, { at: [0, 2.32, -5.4] });
    // Main gear sponsons.
    for (const s of [1, -1]) {
      b.box(1.15, 1.55, 6.2, CARGO_BELLY, { at: [s * 2.28, -1.32, 1.1] });
      b.solid(new THREE.SphereGeometry(0.78, 10, 6), CARGO_BELLY, { at: [s * 2.28, -1.32, 4.2], scale: [0.72, 1, 1.3] });
      b.solid(new THREE.SphereGeometry(0.78, 10, 6), CARGO_BELLY, { at: [s * 2.28, -1.32, -2.0], scale: [0.72, 1, 1.5] });
    }
    // High swept wings, tall tail fin, tailplane, and high-visibility cargo identification bands.
    const span = 20.2;
    b.solid(plate([[-span, 2.5], [0, 3.8], [span, 2.5], [span, 0.3], [0, -1.8], [-span, 0.3]], 0.46), CARGO_GREY, { at: [0, 2.72, 0], rot: [Math.PI / 2, 0, 0] });
    b.box(3.4, 0.85, 6.0, CARGO_GREY, { at: [0, 2.3, 1.0] });
    for (const s of [1, -1]) b.box(1.1, 0.5, 2.6, CARGO_STRIPE, { at: [s * 15.8, 2.52, 1.1] });
    b.solid(plate([[-8.8, 1.8], [-14.2, 1.8], [-16, 9.6], [-13.8, 9.6]], 0.34), CARGO_GREY, { at: [0.17, 0, 0], rot: [0, -Math.PI / 2, 0] });
    b.box(0.42, 0.8, 2.6, CARGO_STRIPE, { at: [0, 7.2, -13.9] });
    b.solid(plate([[-8.3, -14.2], [0, -11.4], [8.3, -14.2], [8.3, -15.8], [0, -16.2], [-8.3, -15.8]], 0.2), CARGO_GREY, { at: [0, 2.72, 0], rot: [Math.PI / 2, 0, 0] });
    // Four turboprop nacelles.
    for (const x of CARGO_ENGINES) {
      b.cyl(0.74, 0.8, 4.7, 12, CARGO_GREY, { at: [x, CARGO_ENGINE_Y, 3.35], rot: [Math.PI / 2, 0, 0] });
      b.cyl(0.72, 0.28, 3.8, 12, CARGO_GREY, { at: [x, 2.08, -0.9], rot: [Math.PI / 2, 0, 0] });
      b.box(0.92, 0.5, 2.3, CARGO_BELLY, { at: [x, CARGO_ENGINE_Y - 0.72, 4.3] });
      b.box(0.3, 0.8, 2.6, CARGO_GREY, { at: [x, 2.42, 2.3] });
      const out = Math.sign(x);
      b.cyl(0.16, 0.2, 0.7, 8, CARGO_STEEL, { at: [x + out * 0.72, CARGO_ENGINE_Y + 0.15, 1.4], rot: [0, 0, Math.PI / 2] });
      b.glow(new THREE.CircleGeometry(0.14, 8), '#ff8a3a', 2.0, { at: [x + out * 1.08, CARGO_ENGINE_Y + 0.15, 1.4], rot: [0, out * Math.PI / 2, 0] });
    }
    // Wingtip nav lights & tail fin beacon.
    b.glow(new THREE.SphereGeometry(0.32, 8, 6), '#ff3434', 2.8, { at: [20.1, 2.5, 1.3] });
    b.glow(new THREE.SphereGeometry(0.32, 8, 6), '#38ff6c', 2.8, { at: [-20.1, 2.5, 1.3] });
    b.glow(new THREE.SphereGeometry(0.28, 8, 6), '#ff3434', 2.6, { at: [0, 9.75, -14.8] });
  },
  mounts: { ramp: [0, -1.6, -9.2] },
  rotors: CARGO_ENGINES.map((x): RotorSpec => ({
    at: [x, CARGO_ENGINE_Y, CARGO_HUB_Z],
    axis: 'z',
    rate: x > 0 ? 40 : -40,
    build: cargoBlades,
    disc: 2.15,
  })),
  strobe: {
    period: 1.05,
    lit: 0.12,
    build(b) {
      b.glow(new THREE.SphereGeometry(0.42, 8, 6), '#ffffff', 3.4, { at: [0, -2.25, 2.4] });
    },
  },
};

const CARGO_ENGINE_SOUND: EngineSoundPlan = {
  near: 240,
  far: 1050,
  layers: [
    { id: 'ac130_prop_loop', volume: 1.45, pitch: 0.90 },
    { id: 'ac130_prop_loop', volume: 0.85, pitch: 0.93 },
  ],
};

// -------------------------------------------------------------------------------------------------
// Procedural Visual Meshes: Heavy Pallet, 9 m Ribbed Canopies, Draped Cloth & Ground Landing Mark
// -------------------------------------------------------------------------------------------------

interface PalletRig {
  root: THREE.Group;
  straps: THREE.Group;
}

/** Builds the exact 4.2 m x 8.8 m heavy airdrop pallet with honeycomb crush pads, steel frame & ratchet straps. */
function buildPalletMesh(materials: ModelMaterials): PalletRig {
  const root = new THREE.Group();
  root.name = 'tank_drop_pallet';
  const W = TANK_DROP.pallet.w; // 4.2 m
  const L = TANK_DROP.pallet.l; // 8.8 m
  const b = new ModelBuilder();

  // Crushable honeycomb cardboard/foam energy-absorbing shock stacks along the underside (y = 0..0.16).
  const padColor = '#bfa065';
  const padDark = '#997d48';
  for (let i = 0; i < 4; i++) {
    const z = -L * 0.37 + i * (L * 0.246);
    b.box(W - 0.34, 0.16, 1.55, i % 2 === 0 ? padColor : padDark, { at: [0, 0.08, z] });
  }
  // Main aluminum-steel ribbed deck plate (y = 0.16..0.38).
  b.box(W - 0.16, 0.22, L - 0.16, '#484e4a', { at: [0, 0.27, 0] });
  // Perimeter welded I-beam frame (exact 4.2 x 8.8 m outer envelope).
  for (const sx of [-1, 1]) {
    b.box(0.18, 0.28, L, '#2c3133', { at: [sx * (W / 2 - 0.09), 0.26, 0] });
    // Tie-down rail lip.
    b.box(0.08, 0.06, L - 0.4, '#5e6562', { at: [sx * (W / 2 + 0.02), 0.36, 0] });
  }
  for (const sz of [-1, 1]) {
    b.box(W, 0.28, 0.2, '#2c3133', { at: [0, 0.26, sz * (L / 2 - 0.1)] });
  }
  // Transverse steel deck ribs & wheel/track guide rails.
  for (let i = -3; i <= 3; i++) {
    b.box(W - 0.3, 0.05, 0.16, '#363b3e', { at: [0, 0.37, i * 1.25] });
  }
  for (const sx of [-1, 1]) {
    b.box(0.12, 0.14, L - 0.6, '#3a403a', { at: [sx * 1.92, 0.44, 0] });
  }
  // Corner yellow/black hazard bumpers & forged shackle plates.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box(0.62, 0.3, 0.62, '#d4a124', { at: [sx * (W / 2 - 0.24), 0.27, sz * (L / 2 - 0.24)] });
      b.cyl(0.1, 0.1, 0.18, 8, '#7e8386', { at: [sx * (W / 2 - 0.12), 0.44, sz * (L / 2 - 0.35)], rot: [0, 0, Math.PI / 2] });
    }
  }
  // Rear extraction drogue latch bar.
  b.box(2.2, 0.14, 0.22, '#7d2a20', { at: [0, 0.32, -L / 2 - 0.08] });

  const solid = b.solidGeometry();
  if (solid) {
    const mesh = new THREE.Mesh(solid, materials.solid);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
  }

  // Heavy amber ratchet tie-down straps anchoring the tank hull down during descent (released on cut-free).
  const straps = new THREE.Group();
  const sb = new ModelBuilder();
  const strapColor = '#c88a24';
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      // Diagonal strap from corner shackle inward toward tank hull flank.
      sb.box(0.11, 0.04, 1.65, strapColor, {
        at: [sx * 1.68, 0.96, sz * 3.15],
        rot: [sz * 0.58, 0, sx * -0.28],
      });
      // Vertical riser webbing up from corner shackles to the central confluence harness.
      const dx = -sx * (W / 2 - 0.15);
      const dy = CONFLUENCE_Y - 0.42;
      const dz = -sz * (L / 2 - 0.35);
      const len = Math.hypot(dx, dy, dz);
      const mid = new THREE.Vector3(sx * (W / 2 - 0.15) + dx * 0.5, 0.42 + dy * 0.5, sz * (L / 2 - 0.35) + dz * 0.5);
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx / len, dy / len, dz / len));
      const euler = new THREE.Euler().setFromQuaternion(quat);
      sb.box(0.08, len, 0.05, '#b8a878', { at: [mid.x, mid.y, mid.z], rot: [euler.x, euler.y, euler.z] });
    }
  }
  // Central forged confluence ring above turret where all 3 parachute risers meet.
  sb.solid(new THREE.TorusGeometry(0.28, 0.06, 6, 14), '#6c7276', { at: [0, CONFLUENCE_Y, 0], rot: [Math.PI / 2, 0, 0] });
  const strapsSolid = sb.solidGeometry();
  if (strapsSolid) {
    const m = new THREE.Mesh(strapsSolid, materials.solid);
    m.castShadow = true;
    straps.add(m);
  }
  root.add(straps);

  return { root, straps };
}

/** Shared geometry & material cache for the 9.0 m G-11 cargo canopies. */
let cachedDomeGeo: THREE.BufferGeometry | null = null;
let cachedDomeMat: THREE.MeshStandardMaterial | null = null;
let cachedLineMat: THREE.LineBasicMaterial | null = null;

/** Builds a detailed 16-gore scalloped 9.0 m diameter heavy cargo dome with apex vent & alternating olive/khaki panels. */
function getCanopyDomeGeometry(): THREE.BufferGeometry {
  if (cachedDomeGeo) return cachedDomeGeo;
  const radius = TANK_DROP.canopyAcross / 2; // 4.5 m -> exact 9.0 m across
  const height = 3.05;
  const ventR = 0.62;
  const gores = 16;
  const rings = 6;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const cOlive = new THREE.Color('#5a6447');
  const cKhaki = new THREE.Color('#807958');
  const cHem = new THREE.Color('#3b4231');
  const cVent = new THREE.Color('#32372b');

  // Build gore by gore with hard-edged panel colors so every gore seam reads cleanly from 40 m.
  let vtx = 0;
  for (let g = 0; g < gores; g++) {
    const a0 = (g / gores) * Math.PI * 2;
    const a1 = ((g + 1) / gores) * Math.PI * 2;
    const aMid = (a0 + a1) * 0.5;
    const baseCol = g % 2 === 0 ? cOlive : cKhaki;

    const grid: number[][] = [];
    for (let r = 0; r <= rings; r++) {
      const t = r / rings; // 0 = skirt rim, 1 = apex vent
      const theta = t * (Math.PI * 0.46);
      const rr = ventR + (radius - ventR) * Math.cos(theta);
      const yy = height * Math.sin(theta);
      const row: number[] = [];
      for (let s = 0; s <= 2; s++) {
        const u = s / 2;
        const ang = a0 + (a1 - a0) * u;
        // Billow each gore outward at its centerline and scallop the bottom skirt slightly.
        const billow = s === 1 ? 0.16 * (1 - t * 0.7) : 0;
        const scallop = r === 0 && s === 1 ? 0.22 : 0;
        const effR = rr + billow;
        positions.push(Math.cos(ang) * effR, yy + scallop, Math.sin(ang) * effR);
        const col = r === 0 ? cHem : r === rings ? cVent : baseCol;
        colors.push(col.r, col.g, col.b);
        row.push(vtx++);
      }
      grid.push(row);
    }
    void aMid;
    for (let r = 0; r < rings; r++) {
      for (let s = 0; s < 2; s++) {
        const i00 = grid[r]![s]!;
        const i10 = grid[r]![s + 1]!;
        const i01 = grid[r + 1]![s]!;
        const i11 = grid[r + 1]![s + 1]!;
        indices.push(i00, i10, i11, i00, i11, i01);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  cachedDomeGeo = geo;
  return geo;
}

function getCanopyMaterial(): THREE.MeshStandardMaterial {
  if (!cachedDomeMat) {
    cachedDomeMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.02,
      side: THREE.DoubleSide,
      flatShading: true,
    });
  }
  return cachedDomeMat;
}

function getLineMaterial(): THREE.LineBasicMaterial {
  if (!cachedLineMat) {
    cachedLineMat = new THREE.LineBasicMaterial({ color: 0xcabfa2 });
  }
  return cachedLineMat;
}

interface CanopyRig {
  /** Pivot at pallet riser confluence `(0, CONFLUENCE_Y, 0)` oriented outward along this canopy's radial axis. */
  pivot: THREE.Group;
  /** Dome mesh sitting at `y = TANK_DROP.canopyLines` (12.0 m) in pivot space. */
  dome: THREE.Mesh;
  /** 12 suspension lines running from `(0, 0, 0)` up to the 9.0 m rim at `y = 12.0 m`. */
  lines: THREE.LineSegments;
  /** World-space direction vector from confluence to canopy center (unit). */
  axis: THREE.Vector3;
  /** Current state. */
  state: CanopyState;
  hp: number;
  maxHp: number;
  collider: RAPIER.Collider | null;
  tearClock: number;
}

function buildCanopyRig(index: number): CanopyRig {
  const angle = CANOPY_ANGLES[index % CANOPY_ANGLES.length]!;
  const pivot = new THREE.Group();
  pivot.position.set(0, CONFLUENCE_Y, 0);

  // Target center in pallet space: distance from confluence = exact 12.0 m (TANK_DROP.canopyLines).
  const dir = new THREE.Vector3(Math.sin(angle) * CANOPY_RING_R, CANOPY_RING_Y, Math.cos(angle) * CANOPY_RING_R).normalize();
  pivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);

  const dome = new THREE.Mesh(getCanopyDomeGeometry(), getCanopyMaterial());
  dome.position.set(0, TANK_DROP.canopyLines, 0);
  dome.castShadow = true;
  pivot.add(dome);

  // 12 suspension cords from confluence `(0, 0, 0)` up to rim at `y = 12.0 m`, radius 4.5 m.
  const rimR = TANK_DROP.canopyAcross / 2;
  const cordCount = 12;
  const linePos = new Float32Array(cordCount * 6);
  for (let i = 0; i < cordCount; i++) {
    const a = (i / cordCount) * Math.PI * 2;
    const o = i * 6;
    linePos[o] = 0;
    linePos[o + 1] = 0;
    linePos[o + 2] = 0;
    linePos[o + 3] = Math.cos(a) * rimR;
    linePos[o + 4] = TANK_DROP.canopyLines + 0.08;
    linePos[o + 5] = Math.sin(a) * rimR;
  }
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  const lines = new THREE.LineSegments(lineGeo, getLineMaterial());
  pivot.add(lines);

  return {
    pivot,
    dome,
    lines,
    axis: dir,
    state: 'open',
    hp: CANOPY_HEALTH,
    maxHp: CANOPY_HEALTH,
    collider: null,
    tearClock: 0,
  };
}

/**
 * Draped/collapsed parachute cloth over the landed tank hull (for the 0..2.5 s cut-away window and 6 m close-up).
 * Renders rumpled olive & khaki canvas blankets draped over the turret, rear engine deck, and hull flanks,
 * plus slack rigging lines spilling onto the pallet.
 */
interface DrapeRig {
  root: THREE.Group;
  blankets: THREE.Group[];
  materials: THREE.MeshStandardMaterial[];
}

function buildDrapedCanopies(): DrapeRig {
  const root = new THREE.Group();
  root.name = 'tank_drop_drape';
  root.visible = false;
  const blankets: THREE.Group[] = [];
  const materials: THREE.MeshStandardMaterial[] = [];

  // Create a crumpled cloth sheet over a curved profile so it reads unmistakably as collapsed parachute fabric.
  const makeClothSheet = (
    w: number, l: number, archH: number, colorHex: string, seed: number,
  ): { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial } => {
    const segX = 12;
    const segZ = 14;
    const geo = new THREE.PlaneGeometry(w, l, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const rng = mulberry32(seed);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const nx = x / (w * 0.5);
      const nz = z / (l * 0.5);
      // Drape over hull crown in the middle, falling steeply down the flanks toward the pallet deck.
      const crown = Math.max(0, 1 - nx * nx * 0.85) * Math.max(0.15, 1 - nz * nz * 0.55);
      const folds = Math.sin(x * 3.1 + z * 1.7 + seed) * 0.14 + Math.cos(z * 2.6 - x * 2.0) * 0.1;
      const jitter = (rng() - 0.5) * 0.08;
      pos.setY(i, crown * archH + folds * (0.4 + 0.6 * (1 - crown)) + jitter);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.DoubleSide,
      flatShading: true,
      transparent: true,
      opacity: 1,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return { mesh, mat };
  };

  // Three separate canopy blankets corresponding to canopies 0, 1, 2 (only surviving canopies are shown!).
  const specs: readonly { pos: [number, number, number]; rotY: number; w: number; l: number; arch: number; color: string; slideDir: [number, number] }[] = [
    // 0: Draped over turret crown & forward glacis.
    { pos: [0.1, PALLET_DECK_Y + 0.65, 1.35], rotY: 0.18, w: 4.5, l: 4.6, arch: 2.35, color: '#6b7052', slideDir: [2.8, 1.2] },
    // 1: Draped over left turret cheek & left engine deck flank.
    { pos: [1.35, PALLET_DECK_Y + 0.35, -1.3], rotY: -0.32, w: 3.8, l: 4.8, arch: 2.05, color: '#7d7757', slideDir: [3.4, -1.1] },
    // 2: Draped over right rear hull & trailing off the back of the pallet.
    { pos: [-1.25, PALLET_DECK_Y + 0.35, -1.55], rotY: 0.28, w: 3.9, l: 4.9, arch: 2.0, color: '#586246', slideDir: [-3.4, -1.3] },
  ];

  for (let i = 0; i < specs.length; i++) {
    const s = specs[i]!;
    const g = new THREE.Group();
    g.position.set(...s.pos);
    g.rotation.y = s.rotY;
    g.userData.basePos = new THREE.Vector3(...s.pos);
    g.userData.slideDir = new THREE.Vector2(...s.slideDir);
    const { mesh, mat } = makeClothSheet(s.w, s.l, s.arch, s.color, 710 + i * 97);
    g.add(mesh);

    // Slack rigging cord loop hanging from the blanket down onto the pallet edge.
    const cordPts = new Float32Array([
      0, s.arch * 0.45, 0,
      s.slideDir[0] * 0.42, 0.1, s.slideDir[1] * 0.55,
      s.slideDir[0] * 0.42, 0.1, s.slideDir[1] * 0.55,
      s.slideDir[0] * 0.68, -0.2, s.slideDir[1] * 0.72,
    ]);
    const cordGeo = new THREE.BufferGeometry();
    cordGeo.setAttribute('position', new THREE.BufferAttribute(cordPts, 3));
    g.add(new THREE.LineSegments(cordGeo, getLineMaterial()));

    blankets.push(g);
    materials.push(mat);
    root.add(g);
  }

  return { root, blankets, materials };
}

/** True-footprint 4.2 x 8.8 m ground landing mark with animated descent box and 7.0 m blast radius warning ring. */
interface GroundMarkRig {
  root: THREE.Group;
  fillMat: THREE.MeshBasicMaterial;
  innerFrame: THREE.LineLoop;
  blastMat: THREE.MeshBasicMaterial;
}

function buildGroundMark(): GroundMarkRig {
  const root = new THREE.Group();
  root.name = 'tank_drop_ground_mark';
  const W = TANK_DROP.pallet.w; // 4.2 m
  const L = TANK_DROP.pallet.l; // 8.8 m
  const hw = W / 2;
  const hl = L / 2;

  // Translucent red-amber footprint fill.
  const fillMat = new THREE.MeshBasicMaterial({
    color: 0xff4020,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const fill = new THREE.Mesh(new THREE.PlaneGeometry(W, L), fillMat);
  fill.rotation.x = -Math.PI / 2;
  fill.position.y = 0.05;
  root.add(fill);

  // Crisp outer footprint perimeter (exact 4.2 x 8.8 m).
  const borderGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-hw, 0.07, -hl),
    new THREE.Vector3(hw, 0.07, -hl),
    new THREE.Vector3(hw, 0.07, hl),
    new THREE.Vector3(-hw, 0.07, hl),
  ]);
  const borderMat = new THREE.LineBasicMaterial({ color: 0xffb840 });
  root.add(new THREE.LineLoop(borderGeo, borderMat));

  // Corner L-chevrons + forward direction arrow so tank facing is readable from above and ground.
  const chevMat = new THREE.MeshBasicMaterial({ color: 0xffcc44, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
  const barLen = 1.2;
  const barW = 0.16;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const hx = new THREE.Mesh(new THREE.PlaneGeometry(barLen, barW), chevMat);
      hx.rotation.x = -Math.PI / 2;
      hx.position.set(sx * (hw - barLen / 2), 0.075, sz * (hl - barW / 2));
      root.add(hx);
      const hz = new THREE.Mesh(new THREE.PlaneGeometry(barW, barLen), chevMat);
      hz.rotation.x = -Math.PI / 2;
      hz.position.set(sx * (hw - barW / 2), 0.075, sz * (hl - barLen / 2));
      root.add(hz);
    }
  }
  // Forward nose chevron (+Z in pallet model space).
  const noseGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-1.1, 0.08, hl - 1.5),
    new THREE.Vector3(0, 0.08, hl - 0.5),
    new THREE.Vector3(1.1, 0.08, hl - 1.5),
  ]);
  root.add(new THREE.Line(noseGeo, borderMat));

  // Converging inner drop progress frame (scales from 1.0 down to 0.12 as pallet approaches pad).
  const innerFrame = new THREE.LineLoop(borderGeo.clone(), new THREE.LineBasicMaterial({ color: 0xff5a2a }));
  innerFrame.position.y = 0.02;
  root.add(innerFrame);

  // Outer 7.0 m landing blast warning ring (`TANK_DROP.landingRadius`).
  const blastMat = new THREE.MeshBasicMaterial({
    color: 0xff3b20,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const blastRing = new THREE.Mesh(
    new THREE.RingGeometry(TANK_DROP.landingRadius - 0.18, TANK_DROP.landingRadius, 48),
    blastMat,
  );
  blastRing.rotation.x = -Math.PI / 2;
  blastRing.position.y = 0.04;
  root.add(blastRing);

  return { root, fillMat, innerFrame, blastMat };
}

// -------------------------------------------------------------------------------------------------
// Scheduled Radio Line & Drop State Types
// -------------------------------------------------------------------------------------------------

interface PendingRadio {
  inSeconds: number;
  speaker: string;
  squad: string;
  text: string;
  ally: boolean;
  voice: number;
  position: THREE.Vector3;
}

/** Deterministic snapshot of a tank drop for co-op replication (Stage 7N) and test inspection. */
export interface TankDropSnapshot {
  readonly id: number;
  readonly pad: string;
  readonly label: string;
  readonly seed: number;
  readonly phase: TankDropPhase;
  readonly at: Point;
  readonly altitude: number;
  readonly canopies: readonly CanopyState[];
  readonly canopiesShot: number;
  readonly outcome: DropOutcome | null;
  readonly groundMarkVisible: boolean;
  readonly planeActive: boolean;
  readonly path: {
    readonly from: Point;
    readonly to: Point;
    readonly yaw: number;
    readonly altitude: number;
  };
}

/** Compact wire record for Stage 7N Tank Drop co-op replication. */
export interface TankDropWireRecord {
  readonly id: number;
  readonly padId: string;
  readonly label: string;
  readonly padPos: readonly [number, number, number];
  readonly padYaw: number;
  readonly approachYaw: number;
  readonly approachAlt: number;
  readonly seed: number;
  readonly phase: TankDropPhase;
  readonly elapsed: number;
  readonly descentElapsed: number;
  readonly landedElapsed: number;
  readonly palletY: number;
  readonly fallVelocity: number;
  /** 2 bits per canopy: 0=open, 1=shot, 2=collapsed, 3=cut. */
  readonly canopyMask: number;
  readonly canopiesShot: number;
  readonly outcome: DropOutcome | null;
}

const CANOPY_STATE_TO_BITS: Record<CanopyState, number> = { open: 0, shot: 1, collapsed: 2, cut: 3 };
const BITS_TO_CANOPY_STATE: readonly CanopyState[] = ['open', 'shot', 'collapsed', 'cut'];

export function packCanopyMask(states: readonly CanopyState[]): number {
  let mask = 0;
  for (let i = 0; i < Math.min(3, states.length); i++) {
    mask |= (CANOPY_STATE_TO_BITS[states[i]!] & 3) << (i * 2);
  }
  return mask;
}

export function unpackCanopyMask(mask: number): [CanopyState, CanopyState, CanopyState] {
  return [
    BITS_TO_CANOPY_STATE[mask & 3] ?? 'open',
    BITS_TO_CANOPY_STATE[(mask >> 2) & 3] ?? 'open',
    BITS_TO_CANOPY_STATE[(mask >> 4) & 3] ?? 'open',
  ];
}

interface ScheduledDrop {
  delay: number;
  pad: TankPad;
  approach: ApproachMark;
  seed: number;
}

interface ActiveDrop {
  readonly id: number;
  readonly pad: TankPad;
  readonly approach: ApproachMark;
  readonly seed: number;
  readonly modelYaw: number;
  readonly planeFrom: THREE.Vector3;
  readonly planeTo: THREE.Vector3;
  readonly planeY: number;
  readonly dropStartY: number;
  readonly rng: () => number;
  readonly remote?: boolean;

  phase: TankDropPhase;
  elapsed: number;
  descentElapsed: number;
  landedElapsed: number;
  fallVelocity: number;
  canopiesShot: number;
  outcome: DropOutcome | null;
  planeActive: boolean;
  groundMarkVisible: boolean;
  downedEmitted: boolean;
  swayPhase: number;
  targetPalletY?: number;
  remoteTouchdownDone?: boolean;
  remoteCutDone?: boolean;
  remoteOnCanopyHit?: (dropId: number, canopyIndex: number, amount: number, point: THREE.Vector3) => void;

  palletPos: THREE.Vector3;
  planePos: THREE.Vector3;

  // Visual rigs (optional in pure-logic headless tests without a VehicleSystem fleet).
  plane: Airframe<CargoMount> | null;
  planeSound: EngineSound | null;
  palletRig: PalletRig | null;
  descentTank: GroundModel | null;
  canopies: CanopyRig[];
  drape: DrapeRig | null;
  groundMark: GroundMarkRig | null;

  /** Live spawned tank after touchdown (null if 3 canopies shot -> immediate wreck). */
  tank: GroundVehicle | null;
}

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

// -------------------------------------------------------------------------------------------------
// TankDropSystem
// -------------------------------------------------------------------------------------------------

export class TankDropSystem implements ExtraTarget {
  /** Stage 7N co-op host callback fired on drop creation, phase changes, canopy sever, and touchdown. */
  onDropSync: ((rec: TankDropWireRecord, reason: 'start' | 'phase' | 'canopy' | 'land') => void) | null = null;

  private readonly drops: ActiveDrop[] = [];
  private readonly scheduled: ScheduledDrop[] = [];
  private readonly pendingRadio: PendingRadio[] = [];
  private readonly canopyColliders = new Map<number, { drop: ActiveDrop; index: number }>();
  private readonly materials: ModelMaterials | null;
  private nextId = 1;
  private openingSaid = false;
  private registered = false;

  constructor(
    private readonly ctx: Ctx,
    private readonly manager: EnemyManager,
    private readonly sky: SkySlots | null,
    private readonly marks: OvertimeMarks | null,
  ) {
    this.materials = ctx.render?.scene ? new ModelMaterials(ctx) : null;
    this.ensureExtraRegistered();
  }

  private ensureExtraRegistered(): void {
    if (this.registered || !this.manager.vehicles) return;
    this.manager.vehicles.addExtra(this);
    this.registered = true;
  }

  /** True while any scheduled drop, descending pallet, cut-away tank, or live dropped tank still holds round clear. */
  get holdsClear(): boolean {
    if (this.scheduled.length > 0) return true;
    for (const d of this.drops) {
      if (d.phase === 'planeInbound' || d.phase === 'palletOut' || d.phase === 'falling' || d.phase === 'landed' || d.phase === 'cutFree') {
        return true;
      }
      if (d.phase === 'fighting' && d.tank && d.tank.alive && !d.tank.retired) {
        return true;
      }
    }
    return false;
  }

  /** True if any dropped tank in this round was destroyed or refused in the air (all 3 canopies cut). */
  get anyDowned(): boolean {
    for (const d of this.drops) {
      if (d.outcome === 'wreck') return true;
      if (d.tank && (!d.tank.alive || d.tank.retired)) return true;
    }
    return false;
  }

  /** Number of active drops (including fighting tanks and recently wrecked drops from this round). */
  get activeCount(): number {
    return this.drops.length;
  }

  /** Returns live `NetPallet` records (matching `plan.ts`) for Stage 7N co-op replication. */
  getNetPallets(): NetPallet[] {
    const out: NetPallet[] = [];
    for (const d of this.drops) {
      out.push({
        id: d.id,
        pad: d.pad.id,
        at: { x: d.palletPos.x, y: d.palletPos.y, z: d.palletPos.z },
        phase: d.phase,
        canopies: d.canopies.map(c => c.state),
      });
    }
    return out;
  }

  private snapshotOf(d: ActiveDrop): TankDropSnapshot {
    return {
      id: d.id,
      pad: d.pad.id,
      label: d.pad.label,
      seed: d.seed,
      phase: d.phase,
      at: { x: d.palletPos.x, y: d.palletPos.y, z: d.palletPos.z },
      altitude: Math.max(0, d.palletPos.y - d.pad.y),
      canopies: d.canopies.map(c => c.state),
      canopiesShot: d.canopiesShot,
      outcome: d.outcome,
      groundMarkVisible: d.groundMarkVisible,
      planeActive: d.planeActive,
      path: {
        from: { x: d.planeFrom.x, y: d.planeFrom.y, z: d.planeFrom.z },
        to: { x: d.planeTo.x, y: d.planeTo.y, z: d.planeTo.z },
        yaw: d.approach.yaw,
        altitude: d.planeY,
      },
    };
  }

  /** Emits `overtime:tankDrop` carrying both the plan.ts fields and Stage 7N co-op replication fields (path, seed, canopies, altitude). */
  private emitTankDrop(d: ActiveDrop): void {
    const payload = this.snapshotOf(d);
    this.ctx.events.emit('overtime:tankDrop', payload);
  }

  /** Returns full deterministic snapshots (including path, seed, altitude) for co-op & tests. */
  getSnapshots(): TankDropSnapshot[] {
    return this.drops.map(d => this.snapshotOf(d));
  }

  /** Returns the live `GroundVehicle` spawned by drop `id` (or the latest drop if omitted). */
  getTank(id?: number): GroundVehicle | null {
    const d = id !== undefined ? this.drops.find(x => x.id === id) : this.drops[this.drops.length - 1];
    return d?.tank ?? null;
  }

  /**
   * Called by `OvertimeLoop.begin(n)`. Strictly gated: schedules tank drops ONLY when `r.miniBoss && r.miniBoss.tanks > 0`
   * (round >= 20 tank or combined arms rounds; never rounds 1–10 or boss rounds).
   */
  onRoundStart(r: OvertimeRound, roll: () => number = Math.random): number {
    this.clearCompletedVisuals();
    this.scheduled.length = 0;
    if (!r.miniBoss || r.miniBoss.tanks <= 0 || r.boss !== null) return 0;
    const marks = this.marks;
    if (!marks || marks.pads.length === 0 || marks.approaches.length === 0) return 0;

    const count = r.miniBoss.tanks;
    const baseDelay = r.miniBoss.kind === 'combined' ? COMBINED_STAGGER_SECONDS : 0.5;
    for (let i = 0; i < count; i++) {
      const pad = marks.pads[Math.min(i, marks.pads.length - 1)]!;
      const approach = marks.approaches[Math.floor(roll() * marks.approaches.length)]!;
      const seed = (Math.floor(roll() * 0x7fffffff) ^ (r.round * 2654435761 + i * 97)) >>> 0;
      const delay = baseDelay + i * 14;
      this.scheduled.push({ delay, pad, approach, seed });
    }
    return count;
  }

  /**
   * Immediately launches a tank drop onto `pad` (or `marks.pads[padIndex]` if omitted).
   * Used both by scheduled Overtime rounds and by the Dev Lab / Test Range trigger.
   */
  triggerDrop(opts?: {
    pad?: TankPad;
    padIndex?: number;
    approach?: ApproachMark;
    seed?: number;
  }): TankDropSnapshot | null {
    this.ensureExtraRegistered();
    const pad = opts?.pad ?? this.marks?.pads[opts?.padIndex ?? 0] ?? null;
    if (!pad) return null;
    const approach = opts?.approach ?? this.marks?.approaches[0] ?? { id: 'from-e', yaw: Math.PI / 2, altitude: 30 };
    const seed = opts?.seed ?? ((this.nextId * 2654435761) >>> 0);
    const drop = this.startDrop(pad, approach, seed);
    return this.getSnapshots().find(s => s.id === drop.id) ?? null;
  }

  /** Converts an ActiveDrop into a compact Stage 7N wire record. */
  private wireRecordOf(d: ActiveDrop): TankDropWireRecord {
    return {
      id: d.id,
      padId: d.pad.id,
      label: d.pad.label,
      padPos: [d.pad.x, d.pad.y, d.pad.z],
      padYaw: d.pad.yaw,
      approachYaw: d.approach.yaw,
      approachAlt: d.approach.altitude,
      seed: d.seed,
      phase: d.phase,
      elapsed: d.elapsed,
      descentElapsed: d.descentElapsed,
      landedElapsed: d.landedElapsed,
      palletY: d.palletPos.y,
      fallVelocity: d.fallVelocity,
      canopyMask: packCanopyMask(d.canopies.map(c => c.state)),
      canopiesShot: d.canopiesShot,
      outcome: d.outcome,
    };
  }

  /** Stage 7N host: returns compact wire records for all active non-remote drops (for 10 Hz sync & catch-up). */
  getNetDropRecords(): TankDropWireRecord[] {
    const out: TankDropWireRecord[] = [];
    for (const d of this.drops) {
      if (!d.remote) out.push(this.wireRecordOf(d));
    }
    return out;
  }

  /** Stage 7N host: applies authoritative canopy damage from a guest hit claim (`otcanopyhit`). */
  applyRemoteCanopyHit(dropId: number, canopyIndex: number, amount: number, point?: THREE.Vector3): boolean {
    const drop = this.drops.find(d => d.id === dropId && !d.remote);
    if (!drop || drop.phase !== 'falling') return false;
    return this.damageCanopy(canopyIndex, amount, dropId, point);
  }

  /** Directly damages canopy `canopyIndex` (0..2) on drop `dropId` (or latest active drop). Returns true if hit. */
  damageCanopy(canopyIndex: number, amount: number, dropId?: number, point?: THREE.Vector3): boolean {
    const drop = dropId !== undefined ? this.drops.find(d => d.id === dropId) : this.drops[this.drops.length - 1];
    if (!drop || drop.phase !== 'falling') return false;
    const c = drop.canopies[canopyIndex];
    if (!c || c.state !== 'open') return false;
    c.hp -= amount;
    const hitPt = point ?? this.canopyWorldCenter(drop, canopyIndex, _p);
    this.ctx.fx?.chips?.(hitPt, 0x807958, 12);
    if (c.hp <= 0) {
      this.destroyCanopy(drop, canopyIndex, hitPt);
      this.ctx.hud?.hitMarker?.('armorBroken');
    } else {
      this.ctx.hud?.hitMarker?.('body');
    }
    return true;
  }

  /**
   * Stage 7N guest: creates or updates a visual + canopy-shootable mirror of a host tank drop.
   * NEVER spawns a duplicate local GroundVehicle or applies local touchdown blast damage!
   */
  receiveRemoteDrop(
    rec: TankDropWireRecord,
    onCanopyHit: (dropId: number, canopyIndex: number, amount: number, point: THREE.Vector3) => void,
  ): void {
    this.ensureExtraRegistered();
    let drop = this.drops.find(d => d.id === rec.id && d.remote);
    if (!drop) {
      const pad: TankPad = {
        id: rec.padId,
        label: rec.label,
        x: rec.padPos[0],
        y: rec.padPos[1],
        z: rec.padPos[2],
        yaw: rec.padYaw,
        level: 'ground',
      };
      const approach: ApproachMark = { id: 'net', yaw: rec.approachYaw, altitude: rec.approachAlt };
      drop = this.createDropInstance(rec.id, pad, approach, rec.seed, true);
      drop.remoteOnCanopyHit = onCanopyHit;
      this.drops.push(drop);
      this.emitTankDrop(drop);
    }

    drop.remoteOnCanopyHit = onCanopyHit;
    drop.elapsed = rec.elapsed;
    drop.descentElapsed = rec.descentElapsed;
    drop.landedElapsed = rec.landedElapsed;
    drop.fallVelocity = rec.fallVelocity;
    drop.canopiesShot = rec.canopiesShot;
    drop.outcome = rec.outcome;
    drop.targetPalletY = rec.palletY;

    // Position cargo plane cleanly for current elapsed (handles mid-drop catch-up too).
    const totalPlaneTime = TANK_DROP.planeHeardBefore + CARGO_EXIT_SECONDS;
    drop.planeActive = drop.elapsed < totalPlaneTime;
    if (drop.planeActive) {
      const travelX = -Math.sin(drop.approach.yaw);
      const travelZ = -Math.cos(drop.approach.yaw);
      const distPastPad = (drop.elapsed - TANK_DROP.planeHeardBefore) * CARGO_SPEED;
      drop.planePos.set(drop.pad.x + travelX * distPastPad, drop.planeY, drop.pad.z + travelZ * distPastPad);
      drop.plane?.fly(drop.planePos, _dir.set(travelX, 0, travelZ), 0);
    } else {
      drop.plane?.hide();
      drop.planeSound?.stop(0.2);
    }

    // Reconcile pallet height within <= 0.35 m immediately.
    if (rec.phase === 'falling' || rec.phase === 'palletOut') {
      if (Math.abs(drop.palletPos.y - rec.palletY) > 0.35 || drop.phase === 'planeInbound') {
        drop.palletPos.y = rec.palletY;
      }
    } else if (rec.phase === 'landed' || rec.phase === 'cutFree' || rec.phase === 'fighting' || rec.phase === 'wrecked') {
      drop.palletPos.y = drop.pad.y;
    }

    // Apply canopy mask transitions (open -> shot FX, collider attach/remove).
    this.syncRemoteCanopies(drop, rec.canopyMask, rec.phase === 'falling' || rec.phase === 'palletOut');

    const prevPhase = drop.phase;
    drop.phase = rec.phase;

    if (rec.phase === 'palletOut' || rec.phase === 'falling') {
      drop.groundMarkVisible = true;
      if (drop.palletRig) {
        drop.palletRig.root.position.copy(drop.palletPos);
        drop.palletRig.root.visible = true;
      }
      if (drop.groundMark) drop.groundMark.root.visible = true;
      if (prevPhase === 'planeInbound') {
        this.ctx.audio?.play?.('veh_hit_light', { position: drop.palletPos, volume: 0.55, pitch: 0.65 });
      }
    } else if ((rec.phase === 'landed' || rec.phase === 'wrecked' || rec.phase === 'cutFree' || rec.phase === 'fighting') && !drop.remoteTouchdownDone) {
      this.remoteTouchdown(drop, rec);
    }

    if ((rec.phase === 'cutFree' || rec.phase === 'fighting') && !drop.remoteCutDone) {
      drop.remoteCutDone = true;
      if (drop.palletRig) drop.palletRig.straps.visible = false;
      this.ctx.audio?.play?.('track_snap', { position: drop.palletPos, volume: 0.65, pitch: 1.5 });
    }

    if (prevPhase !== rec.phase) {
      this.emitTankDrop(drop);
    }
  }

  /** Stage 7N guest: lightweight 10 Hz descent update keeping guest pallet <= 1 m from host. */
  updateRemoteDropPos(
    id: number,
    palletY: number,
    fallVelocity: number,
    descentElapsed: number,
    canopyMask: number,
    canopiesShot: number,
  ): void {
    const drop = this.drops.find(d => d.id === id && d.remote);
    if (!drop || drop.phase !== 'falling') return;
    drop.targetPalletY = palletY;
    drop.fallVelocity = fallVelocity;
    drop.descentElapsed = descentElapsed;
    drop.canopiesShot = canopiesShot;
    if (Math.abs(drop.palletPos.y - palletY) > 0.35) {
      drop.palletPos.y = palletY;
    }
    this.syncRemoteCanopies(drop, canopyMask, true);
  }

  /** Stage 7N guest: advances cosmetic visuals & canopy hitboxes for all remote drops every frame. */
  tickRemote(dt: number): void {
    if (dt <= 0) return;
    for (const drop of this.drops) {
      if (!drop.remote) continue;
      drop.elapsed += dt;

      if (drop.planeActive) {
        const totalPlaneTime = TANK_DROP.planeHeardBefore + CARGO_EXIT_SECONDS;
        const travelX = -Math.sin(drop.approach.yaw);
        const travelZ = -Math.cos(drop.approach.yaw);
        const distPastPad = (drop.elapsed - TANK_DROP.planeHeardBefore) * CARGO_SPEED;
        drop.planePos.set(drop.pad.x + travelX * distPastPad, drop.planeY, drop.pad.z + travelZ * distPastPad);
        if (drop.plane) {
          drop.plane.fly(drop.planePos, _dir.set(travelX, 0, travelZ), 0);
          drop.plane.update(dt);
        }
        drop.planeSound?.update(drop.planePos, 1, dt);
        if (drop.elapsed >= totalPlaneTime) {
          drop.planeActive = false;
          drop.plane?.hide();
          drop.planeSound?.stop(0.6);
        }
      }

      if (drop.phase === 'falling') {
        drop.descentElapsed += dt;
        const nextY = Math.max(drop.pad.y, drop.palletPos.y - drop.fallVelocity * dt);
        if (drop.targetPalletY !== undefined) {
          // Smoothly track host pallet height so guest stays tightly within << 1 m throughout descent.
          const err = drop.targetPalletY - nextY;
          drop.palletPos.y = Math.abs(err) > 0.45 ? drop.targetPalletY : nextY + err * Math.min(1, dt * 10);
        } else {
          drop.palletPos.y = nextY;
        }
        this.animateDescentVisuals(drop, dt);
      } else if (drop.phase === 'landed') {
        drop.landedElapsed += dt;
        if (drop.drape) {
          const settle = clamp(drop.landedElapsed / 0.5, 0, 1);
          drop.drape.root.scale.set(1, 1.35 - 0.35 * settle, 1);
        }
      } else if (drop.phase === 'cutFree' || drop.phase === 'fighting') {
        this.updatePostCut(drop, dt);
      }
    }
  }

  /** Stage 7N guest: removes all remote drop visuals and canopy colliders on disconnect/reset. */
  clearRemoteDrops(): void {
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]!;
      if (!d.remote) continue;
      this.disposeDropVisuals(d);
      this.drops.splice(i, 1);
    }
  }

  private syncRemoteCanopies(drop: ActiveDrop, mask: number, attachOpenColliders: boolean): void {
    const states = unpackCanopyMask(mask);
    for (let i = 0; i < drop.canopies.length; i++) {
      const c = drop.canopies[i]!;
      const next = states[i] ?? 'open';
      const prev = c.state;
      if (next === 'open' && attachOpenColliders && !c.collider) {
        this.attachCanopyCollider(drop, i);
      } else if (next !== 'open' && c.collider) {
        this.removeCanopyCollider(c);
      }
      if (prev === 'open' && next === 'shot') {
        c.state = 'shot';
        c.hp = 0;
        c.tearClock = 0;
        const hitPt = this.canopyWorldCenter(drop, i, _p);
        this.ctx.fx?.chips?.(hitPt, 0x706c50, 36);
        this.ctx.fx?.smoke?.(hitPt, '#b8b298', 3.4, 1.4);
        this.ctx.audio?.play?.('track_snap', { position: hitPt, volume: 0.85, pitch: 1.35 });
        const label = drop.canopiesShot >= TANK_DROP.canopies
          ? 'ALL CANOPIES GONE'
          : `CANOPY SHOT (${drop.canopiesShot}/${TANK_DROP.canopies})`;
        this.ctx.hud?.floatText?.(hitPt, label, FEED_REFUSED);
        this.ctx.events.emit('overtime:canopy', { owner: 'pallet', id: drop.id, canopy: i, state: 'shot' });
      } else {
        c.state = next;
        if (next === 'shot') c.hp = 0;
      }
    }
  }

  private remoteTouchdown(drop: ActiveDrop, rec: TankDropWireRecord): void {
    drop.remoteTouchdownDone = true;
    drop.palletPos.set(drop.pad.x, drop.pad.y, drop.pad.z);
    drop.groundMarkVisible = false;
    for (const c of drop.canopies) this.removeCanopyCollider(c);
    if (drop.groundMark) drop.groundMark.root.visible = false;
    if (drop.palletRig) {
      drop.palletRig.root.position.copy(drop.palletPos);
      drop.palletRig.root.rotation.set(0, drop.modelYaw, 0);
      drop.palletRig.root.visible = true;
      for (const c of drop.canopies) c.pivot.visible = false;
    }
    if (drop.descentTank) {
      drop.descentTank.root.visible = false;
      drop.descentTank.root.removeFromParent();
      drop.descentTank = null;
    }
    // Cosmetic-only touchdown shockwave on guest: ZERO local damage (host applies 220 dmg authoritatively).
    const guestWreck = rec.outcome === 'wreck' || rec.phase === 'wrecked';
    if (rec.landedElapsed < 0.5) {
      this.applyLandingBlast(drop.palletPos, true, guestWreck);
    }
    if (rec.outcome === 'wreck' || rec.phase === 'wrecked') {
      if (drop.palletRig) drop.palletRig.straps.visible = false;
      this.ctx.hud?.feed?.('DELIVERY REFUSED', FEED_REFUSED);
      this.ctx.events.emit('overtime:machine', { kind: 'tank', id: drop.id, state: 'downed' });
    } else {
      if (drop.drape) {
        drop.drape.root.visible = true;
        for (let i = 0; i < drop.drape.blankets.length; i++) {
          drop.drape.blankets[i]!.visible = drop.canopies[i]?.state === 'collapsed' || drop.canopies[i]?.state === 'cut';
        }
      }
      if (rec.landedElapsed < 0.5) {
        this.ctx.hud?.feed?.(`MAIN BATTLE TANK DELIVERED · ${drop.pad.label}`, FEED_DELIVERED);
      }
    }
  }

  // -----------------------------------------------------------------------------------------------
  // ExtraTarget (VehicleSystem bullet / rocket / blast hitboxes for the 3 shootable canopies)
  // -----------------------------------------------------------------------------------------------

  shot(collider: RAPIER.Collider, point: THREE.Vector3, amount: number, _source: string): boolean {
    const entry = this.canopyColliders.get(collider.handle);
    if (!entry) return false;
    if (entry.drop.remote) {
      this.ctx.fx?.chips?.(point, 0x807958, 12);
      this.ctx.hud?.hitMarker?.('body');
      entry.drop.remoteOnCanopyHit?.(entry.drop.id, entry.index, amount, point);
      return true;
    }
    return this.damageCanopy(entry.index, amount, entry.drop.id, point);
  }

  direct(collider: RAPIER.Collider, point: THREE.Vector3, amount: number, _kind: ExplosionKind, _source: string): boolean {
    const entry = this.canopyColliders.get(collider.handle);
    if (!entry) return false;
    const dmg = Math.max(amount, CANOPY_HEALTH);
    if (entry.drop.remote) {
      this.ctx.fx?.chips?.(point, 0x807958, 18);
      this.ctx.hud?.hitMarker?.('armorBroken');
      entry.drop.remoteOnCanopyHit?.(entry.drop.id, entry.index, dmg, point);
      return true;
    }
    return this.damageCanopy(entry.index, dmg, entry.drop.id, point);
  }

  blast(center: THREE.Vector3, spec: ExplosionSpec): number {
    if (spec.team !== 'player') return 0;
    let hit = 0;
    const reach = spec.radius + TANK_DROP.canopyAcross * 0.5;
    for (const drop of this.drops) {
      if (drop.remote || drop.phase !== 'falling') continue;
      for (let i = 0; i < drop.canopies.length; i++) {
        if (drop.canopies[i]!.state !== 'open') continue;
        this.canopyWorldCenter(drop, i, _p);
        const dist = _p.distanceTo(center);
        if (dist > reach) continue;
        const falloff = clamp(1 - (dist / Math.max(0.5, reach)) * 0.65, 0.35, 1);
        const dmg = spec.instakill ? CANOPY_HEALTH : Math.max(spec.damage * falloff, CANOPY_HEALTH * 0.65);
        this.damageCanopy(i, dmg, drop.id, _p);
        hit++;
      }
    }
    return hit;
  }

  radarTargets(out: VehicleRadarTarget[]): void {
    for (const drop of this.drops) {
      if (drop.phase !== 'falling') continue;
      out.push({
        id: 70000 + drop.id,
        kind: 'tank',
        label: 'TANK DROP',
        position: drop.palletPos.clone().setY(drop.palletPos.y + 2),
        velocity: new THREE.Vector3(0, -drop.fallVelocity, 0),
        airborne: true,
      });
    }
  }

  paintable(out: MissileTarget[]): void {
    void out;
  }

  // -----------------------------------------------------------------------------------------------
  // Lifecycle: start, update, touchdown, cut-away, reset
  // -----------------------------------------------------------------------------------------------

  private createDropInstance(id: number, pad: TankPad, approach: ApproachMark, seed: number, remote = false): ActiveDrop {
    const rng = mulberry32(seed);
    const modelYaw = padToModelYaw(pad.yaw);
    const planeY = Math.max(approach.altitude, pad.y + DROP_ALTITUDE_ABOVE_PAD + 2);
    const dropStartY = pad.y + DROP_ALTITUDE_ABOVE_PAD;

    // Approach travels along (-sin(yaw), 0, -cos(yaw)); plane starts 4.0 s back so rear ramp crosses pad at t = 4.0 s.
    const leadDist = CARGO_SPEED * TANK_DROP.planeHeardBefore;
    const exitDist = CARGO_SPEED * CARGO_EXIT_SECONDS;
    const fromRaw = approachFrom(approach, pad.x, pad.z, leadDist);
    const planeFrom = new THREE.Vector3(fromRaw.x, planeY, fromRaw.z);
    const travelX = -Math.sin(approach.yaw);
    const travelZ = -Math.cos(approach.yaw);
    const planeTo = new THREE.Vector3(pad.x + travelX * exitDist, planeY, pad.z + travelZ * exitDist);

    const scene = this.ctx.render?.scene ?? null;
    let plane: Airframe<CargoMount> | null = null;
    let planeSound: EngineSound | null = null;
    let palletRig: PalletRig | null = null;
    let descentTank: GroundModel | null = null;
    let drape: DrapeRig | null = null;
    let groundMark: GroundMarkRig | null = null;

    const canopies: CanopyRig[] = [];
    for (let i = 0; i < TANK_DROP.canopies; i++) {
      canopies.push(buildCanopyRig(i));
    }

    if (scene && this.materials) {
      plane = new Airframe(this.materials, scene, CARGO_AIRFRAME);
      plane.fly(planeFrom, _dir.set(travelX, 0, travelZ), 0);

      planeSound = new EngineSound(this.ctx, CARGO_ENGINE_SOUND);
      planeSound.start(0.6);

      palletRig = buildPalletMesh(this.materials);
      palletRig.root.visible = false;
      palletRig.root.position.set(pad.x, dropStartY, pad.z);
      palletRig.root.rotation.set(0, modelYaw, 0);
      for (const c of canopies) palletRig.root.add(c.pivot);
      scene.add(palletRig.root);

      // Visual tank model carried on the pallet during the 9.0 s descent.
      if (this.manager.vehicles?.fleet) {
        descentTank = this.manager.vehicles.fleet.ground('tank');
        descentTank.root.position.set(0, PALLET_DECK_Y, 0);
        descentTank.root.rotation.set(0, 0, 0);
        descentTank.root.visible = true;
        palletRig.root.add(descentTank.root);
      }

      drape = buildDrapedCanopies();
      drape.root.position.set(pad.x, pad.y, pad.z);
      drape.root.rotation.set(0, modelYaw, 0);
      scene.add(drape.root);

      groundMark = buildGroundMark();
      groundMark.root.visible = false;
      groundMark.root.position.set(pad.x, pad.y, pad.z);
      groundMark.root.rotation.set(0, modelYaw, 0);
      scene.add(groundMark.root);
    }

    return {
      id,
      pad,
      approach,
      seed,
      modelYaw,
      planeFrom,
      planeTo,
      planeY,
      dropStartY,
      rng,
      remote,
      phase: 'planeInbound',
      elapsed: 0,
      descentElapsed: 0,
      landedElapsed: 0,
      fallVelocity: DROP_ALTITUDE_ABOVE_PAD / TANK_DROP.fallSeconds,
      canopiesShot: 0,
      outcome: null,
      planeActive: true,
      groundMarkVisible: false,
      downedEmitted: false,
      swayPhase: rng() * Math.PI * 2,
      palletPos: new THREE.Vector3(pad.x, dropStartY, pad.z),
      planePos: planeFrom.clone(),
      plane,
      planeSound,
      palletRig,
      descentTank,
      canopies,
      drape,
      groundMark,
      tank: null,
    };
  }

  private startDrop(pad: TankPad, approach: ApproachMark, seed: number): ActiveDrop {
    const id = this.nextId++;
    const drop = this.createDropInstance(id, pad, approach, seed, false);

    this.drops.push(drop);
    this.sky?.add('cargo', () => drop.planeActive);

    this.ctx.events.emit('overtime:machine', { kind: 'tank', id: drop.id, state: 'inbound' });
    this.emitTankDrop(drop);
    this.onDropSync?.(this.wireRecordOf(drop), 'start');

    // Whitcombe's opening tank-drop announcement (first tank drop of the run).
    if (!this.openingSaid) {
      this.openingSaid = true;
      this.queueRadio(
        0.3,
        'Theatre Command',
        'Theatre',
        'Armour goes in by air. The roads are his. The sky is mine.',
        false,
        VOICE_INDEX.gwhit,
        new THREE.Vector3(pad.x, pad.y, pad.z),
      );
    }

    return drop;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.ensureExtraRegistered();

    // Launch scheduled round drops when their stagger timers expire.
    for (let i = this.scheduled.length - 1; i >= 0; i--) {
      const s = this.scheduled[i]!;
      s.delay -= dt;
      if (s.delay <= 0) {
        this.scheduled.splice(i, 1);
        this.startDrop(s.pad, s.approach, s.seed);
      }
    }

    // Drain staggered radio dialogue lines.
    for (let i = this.pendingRadio.length - 1; i >= 0; i--) {
      const r = this.pendingRadio[i]!;
      r.inSeconds -= dt;
      if (r.inSeconds <= 0) {
        this.pendingRadio.splice(i, 1);
        this.emitRadio(r);
      }
    }

    // Step each active host-authoritative tank drop (remote drops step via `tickRemote`).
    for (const drop of this.drops) {
      if (drop.remote) continue;
      this.updateDrop(drop, dt);
    }
  }

  private updateDrop(drop: ActiveDrop, dt: number): void {
    drop.elapsed += dt;

    // 1. Cargo plane flyover (active from t = 0 until CARGO_EXIT_SECONDS past release).
    if (drop.planeActive) {
      const totalPlaneTime = TANK_DROP.planeHeardBefore + CARGO_EXIT_SECONDS;
      const travelX = -Math.sin(drop.approach.yaw);
      const travelZ = -Math.cos(drop.approach.yaw);
      const distPastPad = (drop.elapsed - TANK_DROP.planeHeardBefore) * CARGO_SPEED;
      drop.planePos.set(drop.pad.x + travelX * distPastPad, drop.planeY, drop.pad.z + travelZ * distPastPad);
      if (drop.plane) {
        drop.plane.fly(drop.planePos, _dir.set(travelX, 0, travelZ), 0);
        drop.plane.update(dt);
      }
      drop.planeSound?.update(drop.planePos, 1, dt);
      if (drop.elapsed >= totalPlaneTime) {
        drop.planeActive = false;
        drop.plane?.hide();
        drop.planeSound?.stop(0.6);
      }
    }

    // 2. Phase state machine.
    if (drop.phase === 'planeInbound') {
      if (drop.elapsed >= TANK_DROP.planeHeardBefore) {
        this.releasePallet(drop);
      }
      return;
    }

    if (drop.phase === 'falling') {
      this.updateDescent(drop, dt);
      return;
    }

    if (drop.phase === 'landed') {
      this.updateLanded(drop, dt);
      return;
    }

    if (drop.phase === 'cutFree' || drop.phase === 'fighting') {
      this.updatePostCut(drop, dt);
      // Monitor when the live dropped tank is destroyed.
      if (drop.tank && (!drop.tank.alive || drop.tank.retired) && !drop.downedEmitted) {
        drop.downedEmitted = true;
        this.ctx.events.emit('overtime:machine', { kind: 'tank', id: drop.id, state: 'downed' });
      }
    }
  }

  private releasePallet(drop: ActiveDrop): void {
    drop.phase = 'palletOut';
    drop.groundMarkVisible = true;
    drop.descentElapsed = 0;
    drop.palletPos.set(drop.pad.x, drop.dropStartY, drop.pad.z);

    if (drop.palletRig) {
      drop.palletRig.root.position.copy(drop.palletPos);
      drop.palletRig.root.visible = true;
    }
    if (drop.groundMark) {
      drop.groundMark.root.visible = true;
    }

    this.emitTankDrop(drop);

    // Deploy all 3 canopies and register their shootable hitboxes.
    for (let i = 0; i < drop.canopies.length; i++) {
      const c = drop.canopies[i]!;
      c.state = 'open';
      this.attachCanopyCollider(drop, i);
      this.ctx.events.emit('overtime:canopy', { owner: 'pallet', id: drop.id, canopy: i, state: 'open' });
    }

    drop.phase = 'falling';
    this.emitTankDrop(drop);
    this.onDropSync?.(this.wireRecordOf(drop), 'phase');
    this.ctx.audio?.play?.('veh_hit_light', { position: drop.palletPos, volume: 0.55, pitch: 0.65 });
  }

  private animateDescentVisuals(drop: ActiveDrop, dt: number): void {
    const heightLeft = drop.palletPos.y - drop.pad.y;
    const progress = clamp(1 - heightLeft / DROP_ALTITUDE_ABOVE_PAD, 0, 1);

    // Gentle pendulum sway (damps smoothly to level near touchdown; tilts asymmetrically when canopies are shot).
    const dampNearGround = clamp(heightLeft / 6, 0, 1);
    const swayAmp = (0.045 + drop.canopiesShot * 0.055) * dampNearGround;
    const t = drop.descentElapsed * 1.15 + drop.swayPhase;
    const tiltX = Math.sin(t) * swayAmp + (drop.canopiesShot === 3 ? 0.22 * dampNearGround : 0);
    const tiltZ = Math.cos(t * 0.85) * swayAmp * 1.2;

    if (drop.palletRig) {
      drop.palletRig.root.position.copy(drop.palletPos);
      drop.palletRig.root.rotation.set(tiltX, drop.modelYaw, tiltZ);
      drop.palletRig.root.updateMatrixWorld(true);
    }

    // Animate canopies (subtle billow on open ones, collapse/flutter on shot ones) and sync their Rapier hitboxes.
    for (let i = 0; i < drop.canopies.length; i++) {
      const c = drop.canopies[i]!;
      if (c.state === 'open') {
        const pulse = 1 + Math.sin(drop.descentElapsed * 2.2 + i * 2.1) * 0.018;
        c.dome.scale.set(pulse, 1 / Math.sqrt(pulse), pulse);
        this.syncCanopyCollider(drop, i);
      } else if (c.state === 'shot') {
        c.tearClock += dt;
        const k = clamp(1 - c.tearClock * 2.4, 0.08, 1);
        c.dome.scale.set(k * 0.55, 1 + (1 - k) * 0.9, k * 0.55);
        c.dome.position.y = TANK_DROP.canopyLines + c.tearClock * 4.5;
        // Snapped rigging collapses quickly instead of holding rigid lines into empty sky.
        const lk = clamp(1 - c.tearClock * 4.5, 0, 1);
        c.lines.scale.set(lk * 0.45, lk, lk * 0.45);
        if (lk <= 0.02) c.lines.visible = false;
        if (c.tearClock > 0.75) {
          c.dome.visible = false;
          c.lines.visible = false;
        }
      }
    }

    // Animate ground landing mark pulse and converging drop indicator.
    if (drop.groundMark) {
      const pulse = 0.2 + 0.14 * Math.sin(drop.descentElapsed * 7.5);
      drop.groundMark.fillMat.opacity = pulse;
      drop.groundMark.blastMat.opacity = 0.35 + 0.2 * Math.sin(drop.descentElapsed * 7.5);
      const s = clamp(1 - progress * 0.88, 0.12, 1);
      drop.groundMark.innerFrame.scale.set(s, 1, s);
    }
  }

  private updateDescent(drop: ActiveDrop, dt: number): void {
    drop.descentElapsed += dt;

    // Descent rate scales with remaining intact canopies (0 shot = exact 9.0 s fall; 3 shot = ballistic free-fall).
    const baseRate = DROP_ALTITUDE_ABOVE_PAD / TANK_DROP.fallSeconds;
    if (drop.canopiesShot >= TANK_DROP.canopies) {
      drop.fallVelocity += FREEFALL_G * dt;
    } else if (drop.canopiesShot === 2) {
      drop.fallVelocity = baseRate * 1.95;
    } else if (drop.canopiesShot === 1) {
      drop.fallVelocity = baseRate * 1.35;
    } else {
      drop.fallVelocity = baseRate;
    }

    drop.palletPos.y = Math.max(drop.pad.y, drop.palletPos.y - drop.fallVelocity * dt);
    this.animateDescentVisuals(drop, dt);

    if (drop.palletPos.y <= drop.pad.y + 1e-4) {
      this.touchdown(drop);
    }
  }

  private destroyCanopy(drop: ActiveDrop, index: number, hitPt: THREE.Vector3): void {
    const c = drop.canopies[index];
    if (!c || c.state !== 'open') return;
    c.state = 'shot';
    c.hp = 0;
    c.tearClock = 0;
    drop.canopiesShot = Math.min(TANK_DROP.canopies, drop.canopiesShot + 1);
    this.removeCanopyCollider(c);

    this.ctx.fx?.chips?.(hitPt, 0x706c50, 36);
    this.ctx.fx?.smoke?.(hitPt, '#b8b298', 3.4, 1.4);
    this.ctx.audio?.play?.('track_snap', { position: hitPt, volume: 0.85, pitch: 1.35 });
    const label = drop.canopiesShot >= TANK_DROP.canopies
      ? 'ALL CANOPIES GONE'
      : `CANOPY SHOT (${drop.canopiesShot}/${TANK_DROP.canopies})`;
    this.ctx.hud?.floatText?.(hitPt, label, FEED_REFUSED);

    this.ctx.events.emit('overtime:canopy', { owner: 'pallet', id: drop.id, canopy: index, state: 'shot' });
    this.onDropSync?.(this.wireRecordOf(drop), 'canopy');
  }

  private touchdown(drop: ActiveDrop): void {
    drop.palletPos.set(drop.pad.x, drop.pad.y, drop.pad.z);
    drop.landedElapsed = 0;
    drop.groundMarkVisible = false;

    // Clear all canopy hitboxes & hide ground mark.
    for (const c of drop.canopies) this.removeCanopyCollider(c);
    if (drop.groundMark) drop.groundMark.root.visible = false;

    // Level pallet solidly on the pad.
    if (drop.palletRig) {
      drop.palletRig.root.position.copy(drop.palletPos);
      drop.palletRig.root.rotation.set(0, drop.modelYaw, 0);
      // Hide airborne risers/domes cleanly; surviving canopies switch to draped cloth over the tank hull!
      for (const c of drop.canopies) c.pivot.visible = false;
    }
    if (drop.descentTank) {
      drop.descentTank.root.visible = false;
      drop.descentTank.root.removeFromParent();
      drop.descentTank = null;
    }

    // 1. Determine outcome from canopies shot (0: clean, 1: engineFire, 2: trackOff + -30% HP, 3: wreck).
    const outcome: DropOutcome = DROP_OUTCOMES[Math.min(drop.canopiesShot, DROP_OUTCOMES.length - 1)]!;
    drop.outcome = outcome;

    // 2. Touchdown impact shockwave: 220 damage in 7.0 m radius to EVERYTHING (player, props, enemy soldiers).
    // Intact drops land with a heavy dust wave & metallic thud; only a 3-canopy wreck plays a fiery explosion.
    this.applyLandingBlast(drop.palletPos, false, outcome === 'wreck');

    // 3. Spawn real tank (or immediate burning wreck on 3 canopies shot).
    const vehicles = this.manager.vehicles;
    if (outcome === 'wreck') {
      if (drop.palletRig) drop.palletRig.straps.visible = false;
      if (vehicles) {
        const tank = vehicles.spawnGround('tank', {
          x: drop.pad.x,
          y: drop.pad.y + PALLET_DECK_Y,
          z: drop.pad.z,
          route: [],
          tag: null,
          crew: [],
          crewTag: null,
          holds: true,
          holdYaw: drop.modelYaw,
          parked: true,
          stationary: true,
          silentSpawn: true,
        });
        tank.wreckOnImpact(drop.palletPos);
        drop.tank = tank;
      }
      drop.phase = 'wrecked';
      drop.downedEmitted = true;

      // Award DELIVERY REFUSED + full tank kill score (no boss bar, no slow motion).
      this.ctx.progression?.award?.(TANK.score, 'DELIVERY REFUSED', drop.palletPos);
      this.ctx.hud?.feed?.('DELIVERY REFUSED', FEED_REFUSED);
      this.emitTankDrop(drop);
      this.onDropSync?.(this.wireRecordOf(drop), 'land');
      this.ctx.events.emit('overtime:machine', { kind: 'tank', id: drop.id, state: 'downed' });

      this.queueRadio(0.6, 'Theatre Command', 'Theatre', 'Airframe clear. Write off the hull.', false, VOICE_INDEX.gwhit, drop.palletPos);
      this.queueRadio(3.2, 'Council Dispatch', 'Council', 'Delivery refused. No parking charge applies.', true, -1, drop.palletPos);
      return;
    }

    // Live tank landing (0, 1, or 2 canopies shot): stationary turret posture, dormant for 2.5 s while crew cuts canopies.
    if (vehicles) {
      const tank = vehicles.spawnGround('tank', {
        x: drop.pad.x,
        y: drop.pad.y + PALLET_DECK_Y,
        z: drop.pad.z,
        route: [],
        tag: null,
        crew: [],
        crewTag: null,
        holds: true,
        holdYaw: drop.modelYaw,
        parked: false,
        stationary: true,
        dormantFor: TANK_DROP.fightsAfter,
        gunMin: DROPPED_TANK_GUN_MIN,
        silentSpawn: true,
      });
      if (outcome === 'engineFire') {
        tank.igniteEngine(drop.palletPos);
      } else if (outcome === 'trackOff') {
        tank.loseTrack('left', drop.palletPos);
        tank.take(Math.round(TANK.health * TANK_DROP.twoGoneHealthLoss), null, 'tank_drop_impact', drop.palletPos);
      }
      drop.tank = tank;
    }

    // Surviving canopies collapse & drape over the hull.
    for (let i = 0; i < drop.canopies.length; i++) {
      const c = drop.canopies[i]!;
      if (c.state === 'open') {
        c.state = 'collapsed';
        this.ctx.events.emit('overtime:canopy', { owner: 'pallet', id: drop.id, canopy: i, state: 'collapsed' });
      }
    }
    if (drop.drape) {
      drop.drape.root.visible = true;
      for (let i = 0; i < drop.drape.blankets.length; i++) {
        drop.drape.blankets[i]!.visible = drop.canopies[i]?.state === 'collapsed';
      }
    }

    drop.phase = 'landed';
    this.ctx.hud?.feed?.(`MAIN BATTLE TANK DELIVERED · ${drop.pad.label}`, FEED_DELIVERED);
    this.emitTankDrop(drop);
    this.onDropSync?.(this.wireRecordOf(drop), 'land');

    // Map-specific radio exchanges (section 2.7).
    if (drop.pad.level === 'carPark') {
      this.queueRadio(0.4, 'Tank Commander', 'Armour', 'Command, we are on a roof.', false, VOICE_INDEX.gwhit, drop.palletPos);
      this.queueRadio(3.0, 'Theatre Command', 'Theatre', 'You are where I put you. You have the first floor and the plaza.', false, VOICE_INDEX.gwhit, drop.palletPos);
      this.queueRadio(6.8, 'Council Dispatch', 'Council', 'A vehicle has been left on Level 2 without a ticket. The contractor is authorised to remove it.', true, -1, drop.palletPos);
    } else if (this.marks?.map === 'killhouse') {
      this.queueRadio(1.2, 'Council Dispatch', 'Council', 'Deliveries are asked to use the gate.', true, -1, drop.palletPos);
    }
  }

  /** Touchdown shockwave: 220 damage in 7.0 m radius to EVERYTHING (player, props, enemy soldiers, allies). */
  private applyLandingBlast(at: THREE.Vector3, cosmeticOnly = false, isWreck = false): void {
    const radius = TANK_DROP.landingRadius; // 7.0 m
    const damage = TANK_DROP.landingDamage; // 220
    const { audio, camera, fx, player, render } = this.ctx;

    // 1. Visuals & audio: dust shockwave + heavy steel slam on intact drops; fiery explosion only when all 3 canopies were shot.
    if (isWreck) {
      fx?.ring?.(at, _up, 0xffa040, radius);
      fx?.dust?.(at, _up, 7);
      fx?.sparks?.(at, _up, 42, 0xffc864);
      fx?.smoke?.(at, '#7d776a', 5.2, 2.2);
      render?.decals?.add?.('scorch', at, _up, 8.5, 0);
      audio?.play?.('veh_destroyed', { position: at, volume: 0.95, pitch: 0.78 });
      audio?.play?.('veh_hit_heavy', { position: at, volume: 1.0, pitch: 0.65 });
    } else {
      fx?.ring?.(at, _up, 0xc2bab0, radius);
      fx?.dust?.(at, _up, 10);
      fx?.sparks?.(at, _up, 12, 0xffe0a0);
      fx?.smoke?.(at, '#8e887a', 4.4, 1.9);
      audio?.play?.('veh_hit_heavy', { position: at, volume: 1.0, pitch: 0.56 });
    }

    if (player && camera?.addTrauma) {
      const near = clamp(1 - player.position.distanceTo(at) / 65, 0, 1);
      if (near > 0) camera.addTrauma(0.85 * near * near);
    }

    // Co-op guests play visuals, audio, and camera trauma only; host applies all 220 dmg authoritatively.
    if (cosmeticOnly) return;

    // 2. Player (and co-op host players if present).
    const hostPlayers = this.ctx.coop?.world?.hostPlayers?.();
    const players = hostPlayers && hostPlayers.length > 0 ? hostPlayers : (player ? [player] : []);
    for (const p of players) {
      if (!p.alive || p.parked) continue;
      const dist = p.position.distanceTo(at);
      if (dist <= radius) {
        p.takeDamage({ amount: damage, from: at, type: 'crush', source: 'tank_drop' });
        _dir.subVectors(p.position, at).setY(0.45);
        if (_dir.lengthSq() < 1e-4) _dir.set(1, 0.45, 0);
        _dir.normalize().multiplyScalar(14);
        p.launch?.(_dir);
      }
    }

    // 3. Enemy soldiers (flattens its own men underneath too!).
    const alive = [...(this.manager.alive ?? [])];
    for (const e of alive) {
      if (!e.alive) continue;
      const targetPos = (e as Enemy).center ?? e.position;
      const dist = targetPos.distanceTo(at);
      if (dist > radius) continue;
      _dir.subVectors(targetPos, at).setY(0.8);
      if (_dir.lengthSq() < 1e-4) _dir.set(0, 1, 0);
      _dir.normalize();
      this.manager.applyDamage(e as Enemy, {
        amount: damage,
        type: 'explosive',
        point: targetPos,
        dir: _dir,
        force: 18,
        source: 'tank_drop',
        blastKind: 'rocket',
        reach: 1.0,
      });
    }

    // 4. Destructible props & world objects.
    this.ctx.world?.objects?.damageExplosivesInRadius?.(at, radius, damage, 'tank_drop');

    // 5. Friendly allies / friendly AI vehicles.
    this.manager.vehicles?.damageFriendlyAt?.(at, radius, damage, 'tank_drop');
  }

  private updateLanded(drop: ActiveDrop, dt: number): void {
    drop.landedElapsed += dt;

    // Settle draped canopies smoothly onto the hull over the first 0.5 s.
    if (drop.drape) {
      const settle = clamp(drop.landedElapsed / 0.5, 0, 1);
      drop.drape.root.scale.set(1, 1.35 - 0.35 * settle, 1);
    }

    if (drop.landedElapsed >= TANK_DROP.fightsAfter) {
      // Crew cuts canopies loose at exact 2.5 s -> tank begins fighting!
      if (drop.palletRig) drop.palletRig.straps.visible = false;
      for (let i = 0; i < drop.canopies.length; i++) {
        const c = drop.canopies[i]!;
        if (c.state === 'collapsed') {
          c.state = 'cut';
          this.ctx.events.emit('overtime:canopy', { owner: 'pallet', id: drop.id, canopy: i, state: 'cut' });
        }
      }
      this.ctx.audio?.play?.('track_snap', { position: drop.palletPos, volume: 0.65, pitch: 1.5 });

      drop.phase = 'cutFree';
      this.emitTankDrop(drop);

      drop.phase = 'fighting';
      this.emitTankDrop(drop);
      this.onDropSync?.(this.wireRecordOf(drop), 'phase');
      this.ctx.events.emit('overtime:machine', { kind: 'tank', id: drop.id, state: 'engaged' });
    }
  }

  private updatePostCut(drop: ActiveDrop, dt: number): void {
    drop.landedElapsed += dt;
    if (!drop.drape || !drop.drape.root.visible) return;
    const sinceCut = drop.landedElapsed - TANK_DROP.fightsAfter;
    const slideT = clamp(sinceCut / CUT_SETTLE_SECONDS, 0, 1);
    const ease = 1 - (1 - slideT) * (1 - slideT);

    for (let i = 0; i < drop.drape.blankets.length; i++) {
      const g = drop.drape.blankets[i]!;
      if (!g.visible) continue;
      const base = g.userData.basePos as THREE.Vector3;
      const slide = g.userData.slideDir as THREE.Vector2;
      g.position.set(
        base.x + slide.x * ease,
        Math.max(0.06, base.y * (1 - ease) + 0.08 * ease),
        base.z + slide.y * ease,
      );
      g.scale.set(1 + 0.15 * ease, Math.max(0.18, 1 - 0.82 * ease), 1 + 0.15 * ease);
    }

    if (sinceCut > CUT_FADE_AFTER) {
      const alpha = clamp(1 - (sinceCut - CUT_FADE_AFTER) / 3, 0, 1);
      for (const m of drop.drape.materials) m.opacity = alpha;
      if (alpha <= 0.01) drop.drape.root.visible = false;
    }
  }

  // -----------------------------------------------------------------------------------------------
  // Canopy Physics Colliders
  // -----------------------------------------------------------------------------------------------

  private canopyWorldCenter(drop: ActiveDrop, index: number, out: THREE.Vector3): THREE.Vector3 {
    const c = drop.canopies[index]!;
    out.copy(c.axis).multiplyScalar(TANK_DROP.canopyLines + 1.1);
    out.y += CONFLUENCE_Y;
    _q.setFromAxisAngle(_up, drop.modelYaw);
    return out.applyQuaternion(_q).add(drop.palletPos);
  }

  private attachCanopyCollider(drop: ActiveDrop, index: number): void {
    const physics = this.ctx.physics;
    if (!physics?.addStaticBox) return;
    const c = drop.canopies[index]!;
    this.removeCanopyCollider(c);
    const center = this.canopyWorldCenter(drop, index, _p);
    const r = TANK_DROP.canopyAcross / 2; // 4.5 m
    const collider = physics.addStaticBox(
      center,
      _dir.set(r, 1.65, r),
      null,
      'dirt',
    );
    c.collider = collider;
    this.canopyColliders.set(collider.handle, { drop, index });
  }

  private syncCanopyCollider(drop: ActiveDrop, index: number): void {
    const c = drop.canopies[index]!;
    if (!c.collider) return;
    const center = this.canopyWorldCenter(drop, index, _p);
    c.collider.setTranslation({ x: center.x, y: center.y, z: center.z });
  }

  private removeCanopyCollider(c: CanopyRig): void {
    if (!c.collider) return;
    this.canopyColliders.delete(c.collider.handle);
    this.ctx.physics?.world?.removeCollider?.(c.collider, true);
    c.collider = null;
  }

  // -----------------------------------------------------------------------------------------------
  // Radio Helper
  // -----------------------------------------------------------------------------------------------

  private queueRadio(
    inSeconds: number,
    speaker: string,
    squad: string,
    text: string,
    ally: boolean,
    voice: number,
    position: THREE.Vector3,
  ): void {
    this.pendingRadio.push({
      inSeconds,
      speaker,
      squad,
      text,
      ally,
      voice,
      position: position.clone(),
    });
  }

  private emitRadio(r: PendingRadio): void {
    const line: CommsLine = {
      kind: r.ally ? 'ally' : 'order',
      text: r.text,
      squad: r.squad,
      speaker: r.speaker,
      enemy: null,
      position: r.position.clone(),
      row: -1,
      name: -1,
      dead: -1,
      slots: null,
      why: 'overtime:tankDrop',
      voice: r.voice,
      clip: null,
      radio: true,
      ally: r.ally,
    };
    this.ctx.events.emit('comms:line', line);
  }

  // -----------------------------------------------------------------------------------------------
  // Cleanup & Reset
  // -----------------------------------------------------------------------------------------------

  private disposeDropVisuals(d: ActiveDrop): void {
    d.planeActive = false;
    d.planeSound?.stop(0.1);
    if (d.plane) {
      d.plane.hide();
      d.plane.root.removeFromParent();
      d.plane = null;
    }
    if (d.palletRig) {
      d.palletRig.root.removeFromParent();
      d.palletRig = null;
    }
    if (d.descentTank) {
      d.descentTank.root.removeFromParent();
      d.descentTank = null;
    }
    if (d.drape) {
      d.drape.root.removeFromParent();
      d.drape = null;
    }
    if (d.groundMark) {
      d.groundMark.root.removeFromParent();
      d.groundMark = null;
    }
    for (const c of d.canopies) this.removeCanopyCollider(c);
  }

  private clearCompletedVisuals(): void {
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]!;
      const done = d.phase === 'wrecked' || (d.phase === 'fighting' && (!d.tank || !d.tank.alive || d.tank.retired));
      if (!done) continue;
      this.disposeDropVisuals(d);
      this.drops.splice(i, 1);
    }
  }

  reset(): void {
    this.scheduled.length = 0;
    this.pendingRadio.length = 0;
    this.openingSaid = false;
    for (const d of this.drops) {
      this.disposeDropVisuals(d);
      if (d.tank && d.tank.alive && !d.tank.retired) d.tank.remove();
    }
    this.drops.length = 0;
    this.canopyColliders.clear();
  }
}
