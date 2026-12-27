/**
 * Stage 4A — Boss 1: The Captured Distraint Frame & Warrant Officer Rook.
 *
 * Spec: `docs/proposals/endless-humans-overtime.md` (§2.8(a), §2.8 "Rules both share", §5 piece 4A)
 * Contracts: `BOSSES.capturedFrame`, `FRAME_PARTS`, `NetBoss` in `src/enemies/outpost/overtime/plan.ts`,
 *            `MechPad` marks in `src/enemies/outpost/overtime/marks.ts`.
 *
 * Reuses the player's Distraint Frame rig (`StandIn` + `ArmRack` + `FrameLoadout`) in repainted army grey
 * over Bureau slate with a stencilled stores number on the chest, W.O. Rook visibly seated inside the
 * armoured canopy with 3 external crack stages, 4 animated shoulder missile hatches, and catalogue arm/shoulder
 * variants on later ordinals (round 30, 42+). Does NOT touch Foreclosure (`rivalFrame.ts`).
 */
import * as THREE from 'three';
import { FrameImpact, touchesPlate } from '../../../../frame/impact';
import { FrameWreckage } from '../../../../frame/wreckage';
import { swapEnemyArchetype } from '../models';
import type RAPIER from '@dimforge/rapier3d-compat';
import { HumanoidBone as B } from '../../../../characters/rig';
import { isGuest } from '../../../../core/coop';
import { CG, type CharacterInstance, type Ctx, type ExplosionKind, type LoopHandle, type RayHit } from '../../../../core/contracts';
import { capturedPlateShare, FrameBalance, frameImpact, type DuelReadout } from '../../../../frame/duel';
import type { ThreatSink } from '../../../../frame/threats';
import type { ExplosionSpec, MissileTarget } from '../../../../core/gameplay';
import { clamp, damp, dampAngle, rand, wrapAngle } from '../../../../core/math';
import { ArmRack } from '../../../../frame/arms';
import { FRAME_PLACES, StandIn } from '../../../../frame/cockpit';
import {
  armPart, defaultLoadout, type ArmKind, type FrameLoadout, type FramePartId, type ShoulderKind,
} from '../../../../frame/loadout';
import { resolvePalette, type CustomFrameColors } from '../../../../frame/models/palette';
import { ModelBuilder, ModelMaterials } from '../../../../progression/modelkit';
import type { OvertimeBossHud, OvertimeBossPip } from '../../../../ui/state';
import { bossHit, EXPLOSIONS } from '../../../../weapons/data';
import { ACTIVE } from '../../../../contracts/select';
import { KH, WALLS as KH_WALLS } from '../../../../world/map/killhouse/plan';
import { B as OFFICE_B, LV as OFFICE_LV, OUTER as OFFICE_OUTER, SKYLIGHTS as OFFICE_SKYLIGHTS } from '../../../../world/map/office/plan';
import type { Enemy } from '../../../Enemy';
import type { EnemyManager } from '../../../EnemyManager';
import type { ExtraTarget, VehicleSystem } from '../../../vehicles';
import type { Outpost } from '../../index';
import { soldierOf, type Soldier } from '../../soldier';
import { marksFor, stands } from '../marks';
import {
  BOSSES, FRAME_PARTS, type FramePart, type FrameWeapon, type MechPad, type NetBoss, type OvertimeRound, type Point,
} from '../plan';

const CFG = BOSSES.capturedFrame;

/** Maximum single-hit damage any Captured Frame attack may inflict on a player on foot (spec: <= 80). */
export const MAX_FRAME_ATTACK_HIT = 80;
/** Per-hit boss damage cap (5% of 4,500 = 225 HP). */
export const MAX_HULL_HIT = Math.round(CFG.hull * CFG.hitCap);
/** Distance inside a 7 m pad (radius 3.5 m) the Frame center may shift while keeping its 1.5 m body strictly clear of walls. */
export const PAD_INNER_MARGIN = 1.75;
/** How fast it comes down with a roof that is shot from under it, m/s. */
const FALL_SPEED = 14;
/** Close-range arm sweep damage (fallback when legs cannot jump or stomp is on cooldown). */
export const ARM_SWEEP_DAMAGE = 55;
export const ARM_SWEEP_TELL = 0.7;
const SWEEP_HALF_ARC = Math.PI * 0.4;
const SALVO_GAP = 0.55;
/** Climb-out duration after hull hits 0 (strictly <= 2.0 s). */
export const ROOK_CLIMB_OUT_S = 1.2;
/** Boss death slow-motion duration when Rook is killed or captured (seconds, real time). */
export const ROOK_SLOWMO_S = 1.8;

/** Repainted army grey over Bureau slate livery. */
export const ARMY_GREY_PAINT: CustomFrameColors = {
  primary: '#7c867b',
  secondary: '#596259',
  accent: '#b4a568',
  glow: '#ff8a24',
};

export interface CapturedFrameVariant {
  readonly leftArm: ArmKind;
  readonly rightArm: ArmKind;
  readonly shoulder: ShoulderKind;
  readonly storesNumber: string;
  readonly callsign: string;
}

const SHOULDER_PART_BY_KIND: Readonly<Record<ShoulderKind, FramePartId>> = {
  pod6: 'pod6',
  storm: 'stormPod',
  mirv: 'mirv',
  wire: 'wireBomb',
  mortar: 'mortarRack',
  fpv: 'fpvHive',
  pointdef: 'pointDefence',
  flares: 'flareRack',
  twinGrenade: 'twinGrenade',
  laserOrbit: 'laserOrbit',
  arcNeedle: 'arcNeedle',
  plasmaMissiles: 'plasmaMissiles',
  shoulderGatling: 'shoulderGatling',
};

/** Catalogue variants: ordinal 1 (R18) wears classic Distraint kit; later ordinals (R30, R42+) swap arms & shoulders. */
export const CAPTURED_FRAME_VARIANTS: readonly CapturedFrameVariant[] = [
  { leftArm: 'rotary', rightArm: 'cannon40', shoulder: 'pod6', storesNumber: '04-01', callsign: 'CAPTURED FRAME · W.O. ROOK' },
  { leftArm: 'vulcan30', rightArm: 'howitzer105', shoulder: 'mirv', storesNumber: '04-02', callsign: 'CAPTURED FRAME · W.O. ROOK' },
  { leftArm: 'rotary', rightArm: 'plasma', shoulder: 'storm', storesNumber: '04-03', callsign: 'CAPTURED FRAME α · W.O. ROOK' },
  { leftArm: 'vulcan30', rightArm: 'rail', shoulder: 'mortar', storesNumber: '04-04', callsign: 'CAPTURED FRAME β' },
  { leftArm: 'shotgun', rightArm: 'cluster', shoulder: 'twinGrenade', storesNumber: '04-05', callsign: 'CAPTURED FRAME α · W.O. ROOK' },
  { leftArm: 'vulcan30', rightArm: 'cannon40', shoulder: 'plasmaMissiles', storesNumber: '04-06', callsign: 'CAPTURED FRAME β' },
];

export function variantForOrdinal(ordinal: number, slotIndex = 0): CapturedFrameVariant {
  const idx = ordinal <= 1 ? 0 : ordinal === 2 ? 1 : 2 + ((ordinal - 3) * 2 + slotIndex) % (CAPTURED_FRAME_VARIANTS.length - 2);
  return CAPTURED_FRAME_VARIANTS[idx]!;
}

export function buildCapturedLoadout(variant: CapturedFrameVariant): FrameLoadout {
  const base = defaultLoadout();
  return {
    ...base,
    leftArm: armPart('left', variant.leftArm),
    rightArm: armPart('right', variant.rightArm),
    shoulders: [SHOULDER_PART_BY_KIND[variant.shoulder]],
    paint: 'paintBureau',
    customPaint: { ...ARMY_GREY_PAINT },
  };
}

export type CapturedFramePhase = 'idle' | 'arriving' | 'active' | 'climbingOut' | 'pilotOnFoot' | 'defeated';
export type CapturedAttackKind = 'none' | 'rotary' | 'cannon' | 'missiles' | 'stomp' | 'sweep';
export type CapturedHitZoneId = FramePart | 'hull';

export interface CapturedPartSnapshot {
  readonly missilePod: number;
  readonly leftArm: number;
  readonly rightArm: number;
  readonly leftLeg: number;
  readonly rightLeg: number;
  readonly canopy: number;
}

interface HitZone {
  readonly id: CapturedHitZoneId;
  readonly local: readonly [number, number, number];
  readonly half: readonly [number, number, number];
  readonly onLegs: boolean;
  readonly collider: RAPIER.Collider;
  readonly center: THREE.Vector3;
}

const ZONE_SPECS: readonly {
  id: CapturedHitZoneId;
  local: readonly [number, number, number];
  half: readonly [number, number, number];
  onLegs: boolean;
}[] = [
  { id: 'hull', local: [0, 4.35, 0.15], half: [1.45, 1.15, 1.35], onLegs: false },
  { id: 'canopy', local: [0, 5.15, -2.05], half: [0.92, 0.62, 0.72], onLegs: false },
  { id: 'missilePod', local: [1.55, 6.05, 0.15], half: [0.68, 0.56, 0.78], onLegs: false },
  { id: 'leftArm', local: [-2.05, 4.05, -1.05], half: [0.68, 0.68, 1.35], onLegs: false },
  { id: 'rightArm', local: [2.05, 4.05, -1.05], half: [0.68, 0.68, 1.35], onLegs: false },
  { id: 'leftLeg', local: [-1.08, 1.85, 0.0], half: [0.68, 1.75, 0.92], onLegs: true },
  { id: 'rightLeg', local: [1.08, 1.85, 0.0], half: [0.68, 1.75, 0.92], onLegs: true },
];

const PART_PIP_LABELS: Readonly<Record<FramePart, string>> = {
  missilePod: 'POD',
  leftArm: 'L ARM',
  rightArm: 'R ARM',
  leftLeg: 'L LEG',
  rightLeg: 'R LEG',
  canopy: 'CANOPY',
};

const HEAVY_SOURCES = /rocket|shell|grenade|cannon|howitzer|autocannon|sabot|rail|lance|plasma|quiver|frame_|mortar|missile|bomb|c4|satchel|launcher|flak|beam|cluster/i;

export function isHeavyOrdnance(source: string, amount: number): boolean {
  return HEAVY_SOURCES.test(source) || amount >= 160;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Pure Pad Selection, Clamping, & Map Overwatch Helpers (exported for unit & geometry verification tests)
// ---------------------------------------------------------------------------------------------------------------------------

/** Picks an unoccupied `MechPad` at least `minDist` metres from every player (falls back to farthest unoccupied pad). */
export function pickArrivalPad(
  pads: readonly MechPad[],
  players: readonly Point[],
  occupied: ReadonlySet<string> = new Set(),
  minDist = CFG.arriveFrom,
  roll: () => number = Math.random,
): MechPad | null {
  const free = pads.filter(p => !occupied.has(p.id));
  if (free.length === 0) return null;

  const minPlayerDist = (pad: MechPad): number => {
    if (players.length === 0) return Infinity;
    let best = Infinity;
    for (const pl of players) {
      const d = Math.hypot(pad.x - pl.x, pad.z - pl.z);
      if (d < best) best = d;
    }
    return best;
  };

  const valid = free.filter(p => minPlayerDist(p) >= minDist);
  if (valid.length > 0) {
    // Prefer pads in the 25..55 m fighting band with slight variety.
    let bestPad = valid[0]!;
    let bestScore = -Infinity;
    for (const p of valid) {
      const d = minPlayerDist(p);
      const band = d <= CFG.ring.far ? 30 : Math.max(0, 30 - (d - CFG.ring.far) * 0.6);
      const score = band + roll() * 14;
      if (score > bestScore) {
        bestScore = score;
        bestPad = p;
      }
    }
    return bestPad;
  }

  // Fallback on small synthetic test maps: pick the farthest unoccupied pad from players.
  let far = free[0]!;
  let farDist = -1;
  for (const p of free) {
    const d = minPlayerDist(p);
    if (d > farDist) {
      farDist = d;
      far = p;
    }
  }
  return far;
}

/** Clamps `pos` strictly inside `pad`'s safe circle (`radius - margin`) and sets `y = pad.y`. */
export function clampToPad(pos: { x: number; y: number; z: number }, pad: MechPad, margin = PAD_INNER_MARGIN): void {
  const maxR = Math.max(0, pad.radius - margin);
  const dx = pos.x - pad.x;
  const dz = pos.z - pad.z;
  const dist = Math.hypot(dx, dz);
  if (dist > maxR && dist > 1e-6) {
    const s = maxR / dist;
    pos.x = pad.x + dx * s;
    pos.z = pad.z + dz * s;
  }
  pos.y = pad.y;
}

/** True if `pos` is standing strictly within `pad`'s clear radius (optionally inset by `margin`). */
export function isOnPad(pos: Point, pad: MechPad, margin = 0): boolean {
  const maxR = Math.max(0, pad.radius - margin);
  return Math.hypot(pos.x - pad.x, pos.z - pad.z) <= maxR + 1e-4 && Math.abs(pos.y - pad.y) <= 0.35;
}

/** True if `pos` stands on any pad in `pads`. */
export function isOnAnyPad(pos: Point, pads: readonly MechPad[], margin = 0): boolean {
  for (const p of pads) if (isOnPad(pos, p, margin)) return true;
  return false;
}

/** 2D segment intersection parameter t in (0, 1) where segment A->B crosses segment C->D, or -1 if none. */
function segIntersectT(
  ax: number, az: number, bx: number, bz: number,
  cx: number, cz: number, dx: number, dz: number,
): { t: number; u: number } | null {
  const rX = bx - ax;
  const rZ = bz - az;
  const sX = dx - cx;
  const sZ = dz - cz;
  const denom = rX * sZ - rZ * sX;
  if (Math.abs(denom) < 1e-8) return null;
  const qpX = cx - ax;
  const qpZ = cz - az;
  const t = (qpX * sZ - qpZ * sX) / denom;
  const u = (qpX * rZ - qpZ * rX) / denom;
  if (t <= 0.001 || t >= 0.999 || u < 0 || u > 1) return null;
  return { t, u };
}

/** True if a point `(x, y, z)` on Kill House is sheltered under one of the 4 catwalk decks (4.5 m high, 4 m wide on ring walls). */
export function isUnderKillHouseDeck(x: number, y: number, z: number): boolean {
  if (y >= KH.deck - 0.1) return false;
  const half = KH.deckW / 2;
  const span = KH.ring + half;
  const onH = Math.abs(x) <= span && (Math.abs(Math.abs(z) - KH.ring) <= half);
  const onV = Math.abs(z) <= span && (Math.abs(Math.abs(x) - KH.ring) <= half);
  return onH || onV;
}

/**
 * Analytic Kill House over-wall LOF test: a 6.2 m Frame shoots over 4.2 m walls into roofless rooms from its
 * overwatch elevation (`weaponY` ~ 5.6–6.0 m). Walls block only when the ray passes below `w.h` outside a door span,
 * or when the target stands under a catwalk deck!
 */
export function hasKillHouseOverwatchLOF(
  from: Point,
  weaponY: number,
  target: Point,
  targetY = target.y + 1.65,
): boolean {
  if (isUnderKillHouseDeck(target.x, target.y, target.z) && weaponY > KH.deck - 0.3) return false;
  for (const w of KH_WALLS) {
    if (w.perimeter) continue;
    const hit = segIntersectT(from.x, from.z, target.x, target.z, w.ax, w.az, w.bx, w.bz);
    if (!hit) continue;
    const rayY = weaponY + (targetY - weaponY) * hit.t;
    if (rayY >= w.h) continue; // Passes cleanly OVER the 4.2 m wall!
    // Check if it passes through a door opening on this wall.
    const wallLen = Math.hypot(w.bx - w.ax, w.bz - w.az);
    const along = hit.u * wallLen;
    let inDoor = false;
    for (const [d0, d1] of w.doors) {
      if (along >= d0 + 0.15 && along <= d1 - 0.15 && rayY < 3.4) {
        inDoor = true;
        break;
      }
    }
    if (!inDoor) return false;
  }
  return true;
}

/** True if `(x, y, z)` is inside The Office building footprint. */
export function isInsideOfficeBuilding(p: Point): boolean {
  return p.x > OFFICE_B.x0 && p.x < OFFICE_B.x1 && p.z > OFFICE_B.z0 && p.z < OFFICE_B.z1 && p.y < OFFICE_LV.roof - 0.2;
}

/** True if the Frame on `pad` can fire through an Office outer window/bay/door or skylight toward `target`. */
export function hasOfficeGeometricLOF(
  from: Point,
  weaponY: number,
  target: Point,
  targetY = target.y + 1.35,
): boolean {
  const indoors = isInsideOfficeBuilding(target);
  if (!indoors) return true;
  // Roof pad looking down into 2nd floor via skylights:
  if (from.y >= OFFICE_LV.roof - 0.5 && target.y >= OFFICE_LV.f2 - 0.5) {
    for (const sky of OFFICE_SKYLIGHTS) {
      const cx = (sky.x0 + sky.x1) * 0.5;
      const cz = (sky.z0 + sky.z1) * 0.5;
      if (Math.hypot(target.x - cx, target.z - cz) <= 10.5) return true;
    }
  }
  // Check intersection with Office outer walls and whether ray hits a window/bay/door hole!
  for (const w of OFFICE_OUTER) {
    const ax = w.axis === 'x' ? w.from : w.at;
    const az = w.axis === 'x' ? w.at : w.from;
    const bx = w.axis === 'x' ? w.to : w.at;
    const bz = w.axis === 'x' ? w.at : w.to;
    const hit = segIntersectT(from.x, from.z, target.x, target.z, ax, az, bx, bz);
    if (!hit) continue;
    const rayY = weaponY + (targetY - weaponY) * hit.t;
    const coord = w.axis === 'x' ? (from.x + (target.x - from.x) * hit.t) : (from.z + (target.z - from.z) * hit.t);
    let throughOpening = false;
    for (const h of w.holes) {
      const y0 = h.y0 ?? 0;
      if (coord >= h.at - h.w * 0.5 && coord <= h.at + h.w * 0.5 && rayY >= y0 && rayY <= h.y1) {
        throughOpening = true;
        break;
      }
    }
    if (throughOpening) return true;
    return false;
  }
  return false;
}

/** True if the Frame should kneel on Office ground pad to align weapons with ground-floor windows (y = 1.0..3.2 m). */
export function shouldKneelForOfficeWindows(pad: MechPad, target: Point): boolean {
  return pad.level === 'ground' && isInsideOfficeBuilding(target) && target.y < 3.4;
}

/** Scores candidate pads and picks the best destination pad for a reposition jump. */
export function selectBestRepositionPad(
  pads: readonly MechPad[],
  currentPadId: string | null,
  target: Point,
  occupied: ReadonlySet<string>,
  hasLofAt: (pad: MechPad) => boolean,
  roll: () => number = Math.random,
): MechPad | null {
  let best: MechPad | null = null;
  let bestScore = -Infinity;
  for (const pad of pads) {
    if (pad.id === currentPadId) continue;
    if (occupied.has(pad.id)) continue;
    const d = Math.hypot(pad.x - target.x, pad.z - target.z);
    const lof = hasLofAt(pad);
    let score = lof ? 120 : 0;
    if (d >= CFG.ring.near && d <= CFG.ring.far) score += 32;
    else if (d < CFG.ring.near) score += Math.max(-18, 12 - (CFG.ring.near - d));
    else score += Math.max(-35, 32 - (d - CFG.ring.far) * 0.8);
    // On Office, prefer elevated roof/car-park pads when player is on the 2nd floor or roof.
    if (target.y >= 3.8 && (pad.level === 'roof' || pad.level === 'carPark')) score += 28;
    // Prefer ground pads when player is on the ground floor so the Frame can kneel outside windows.
    if (target.y < 3.4 && pad.level === 'ground') score += 12;
    score += roll() * 8;
    if (score > bestScore) {
      bestScore = score;
      best = pad;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Visual Hero Helpers: Army-Grey Chest Stores Stencil, Visible W.O. Rook in Canopy, 3 Crack Stages, 4 Missile Hatches
// ---------------------------------------------------------------------------------------------------------------------------

function makeStoresStencilTexture(storesNumber: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const g = canvas.getContext('2d');
  if (!g) return null;

  // Base Bureau slate visible in chipped edges underneath the army-grey overpaint.
  g.fillStyle = '#252b33';
  g.fillRect(0, 0, 512, 256);

  // Matte army grey overpaint leaving weathered slate borders & scrapes.
  g.fillStyle = '#7d877c';
  g.fillRect(14, 12, 484, 232);

  // Subtle weathered Bureau slate scrapes across lower bevel and corner rivets.
  g.fillStyle = '#252b33';
  g.fillRect(28, 212, 118, 22);
  g.fillRect(390, 20, 96, 18);
  g.fillRect(14, 12, 34, 48);

  // Olive-brass tactical frame stripes.
  g.fillStyle = '#c4b472';
  g.fillRect(26, 26, 460, 10);
  g.fillRect(26, 218, 460, 10);

  // Rivet dots.
  g.fillStyle = '#24292e';
  for (const rx of [36, 476]) {
    for (const ry of [52, 202]) {
      g.beginPath();
      g.arc(rx, ry, 7, 0, Math.PI * 2);
      g.fill();
    }
  }

  // Crisp high-contrast military stencil typography.
  g.textAlign = 'center';
  g.textBaseline = 'middle';

  g.fillStyle = '#1e2428';
  g.font = 'bold 26px monospace';
  g.fillText('THEATRE CMD · CAPTURED', 258, 68);
  g.fillStyle = '#f4f6ec';
  g.fillText('THEATRE CMD · CAPTURED', 256, 66);

  g.fillStyle = '#1b2024';
  g.font = '900 88px monospace';
  g.fillText(`ST ${storesNumber}`, 259, 141);
  g.fillStyle = '#fbfcf4';
  g.fillText(`ST ${storesNumber}`, 256, 138);

  g.fillStyle = '#1e2428';
  g.font = 'bold 24px monospace';
  g.fillText('W.O. ROOK // STORES ISSUE', 258, 198);
  g.fillStyle = '#e8ecdc';
  g.fillText('W.O. ROOK // STORES ISSUE', 256, 196);

  // Stencil break bridges (authentic military spray-stencil look).
  g.fillStyle = '#7d877c';
  g.fillRect(252, 92, 4, 92);
  g.fillRect(122, 92, 3, 92);
  g.fillRect(386, 92, 3, 92);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const EXTERIOR_CRACK_SETS: readonly (readonly (readonly [number, number, number, number])[])[] = [
  // Stage 1: upper-right impact star on exterior canopy glass.
  [
    [0.28, 0.14, 0.56, 0.24], [0.28, 0.14, 0.48, -0.02], [0.28, 0.14, 0.12, 0.22],
    [0.28, 0.14, 0.16, -0.04], [0.12, 0.22, -0.02, 0.26], [0.48, -0.02, 0.62, -0.14],
  ],
  // Stage 2: lower-left fracture spreading inward toward Rook's visor.
  [
    [-0.32, -0.10, -0.60, -0.22], [-0.32, -0.10, -0.12, -0.24], [-0.32, -0.10, -0.14, 0.08],
    [-0.32, -0.10, -0.52, 0.08], [-0.14, 0.08, 0.04, 0.12], [-0.52, 0.08, -0.64, 0.22],
  ],
  // Stage 3: heavy cross-canopy spiderweb before shatter.
  [
    [-0.24, 0.16, -0.56, 0.26], [-0.24, 0.16, 0.08, 0.18], [-0.24, 0.16, -0.04, -0.08],
    [0.22, -0.12, 0.58, -0.24], [0.22, -0.12, -0.06, -0.18], [0.22, -0.12, 0.36, 0.06],
    [-0.04, -0.08, 0.22, -0.12], [0.08, 0.18, 0.28, 0.14],
  ],
];

function buildExteriorCrackMesh(segments: readonly (readonly [number, number, number, number])[]): THREE.LineSegments {
  const verts: number[] = [];
  for (const [x1, y1, x2, y2] of segments) {
    verts.push(x1, y1, 0, x2, y2, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  const mat = new THREE.LineBasicMaterial({ color: '#e6f6ff', transparent: true, opacity: 0.92 });
  const lines = new THREE.LineSegments(geo, mat);
  lines.visible = false;
  return lines;
}

interface HeroOverlay {
  readonly root: THREE.Group;
  readonly seatedRook: THREE.Group;
  readonly canopyGlass: THREE.Group;
  readonly canopyFrame: THREE.Group;
  readonly cracks: readonly THREE.LineSegments[];
  readonly missileHatches: readonly THREE.Group[];
  readonly hatchGlow: THREE.Mesh;
  readonly chestTex: THREE.CanvasTexture | null;
  dispose(): void;
}

/** Builds the army-grey overpaint hero details attached to `StandIn.torso` (chest stencil, seated Rook, canopy cracks, missile hatches). */
/** Soft warm dome light in the cockpit, so Rook reads behind the armoured glass at night. Torso space. */
const CABIN_LIGHT_AT = [0, 1.52, -2.20] as const;
const CABIN_LIGHT = { color: 0xffe2b8, intensity: 4, radius: 3.5 } as const;

function buildHeroOverlay(materials: ModelMaterials, storesNumber: string): HeroOverlay {
  const root = new THREE.Group();
  root.name = 'capturedFrame.heroOverlay';

  // 1. Stencilled stores number plate on the lower chest glacis (front faces -Z in StandIn torso space!).
  const chestTex = makeStoresStencilTexture(storesNumber);
  const stencilMat = chestTex
    ? new THREE.MeshStandardMaterial({
      map: chestTex,
      emissiveMap: chestTex,
      emissive: new THREE.Color('#9aa498'),
      emissiveIntensity: 0.48,
      roughness: 0.65,
      metalness: 0.12,
    })
    : new THREE.MeshStandardMaterial({ color: '#7d877c', roughness: 0.65, metalness: 0.12 });
  const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.58, 0.06), stencilMat);
  // Placed proudly on the front chest glacis right under the canopy window, angled slightly upward for ground & catwalk readability.
  chestPlate.position.set(0, 0.62, -2.14);
  chestPlate.rotation.set(0.24, Math.PI, 0);
  root.add(chestPlate);

  // Small matching stores plate on the left shoulder pauldron outer face.
  const pauldronPlate = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.36, 0.05), stencilMat);
  pauldronPlate.position.set(-2.46, 1.54, -0.18);
  pauldronPlate.rotation.set(0, -Math.PI / 2, 0);
  root.add(pauldronPlate);

  // Bureau slate peek-through wear strips (showing original dark slate under army grey paint!).
  const wearB = new ModelBuilder()
    .box(0.42, 0.14, 0.05, '#222831', { at: [0.58, 1.88, -2.06], rot: [-0.14, 0, 0.08] })
    .box(0.36, 0.12, 0.05, '#222831', { at: [-0.62, 0.94, -2.16], rot: [0.22, 0, -0.06] })
    .box(0.18, 0.44, 0.62, '#222831', { at: [2.42, 1.48, -0.25] });
  root.add(materials.group(wearB));

  // 2. Recessed cockpit bay + clearly lit Warrant Officer Rook seated at the controls!
  const bayB = new ModelBuilder()
    // Dark recessed interior cockpit surround.
    .box(1.48, 0.66, 0.44, '#151b20', { at: [0, 1.32, -2.02], rot: [-0.12, 0, 0] })
    // Instrument glare shield & warm green-amber telemetry screens illuminating Rook's face.
    .box(1.26, 0.12, 0.24, '#2a3338', { at: [0, 1.03, -2.13], rot: [0.16, 0, 0] })
    .glow(new THREE.BoxGeometry(0.44, 0.055, 0.04), '#72ffb0', 2.2, { at: [-0.30, 1.08, -2.19] })
    .glow(new THREE.BoxGeometry(0.44, 0.055, 0.04), '#ffaa38', 2.4, { at: [0.30, 1.08, -2.19] })
    // Seat headrest & shoulder bolsters behind Rook.
    .box(0.46, 0.56, 0.12, '#3d4540', { at: [0, 1.36, -1.86] });
  root.add(materials.group(bayB));

  const seatedRook = new THREE.Group();
  seatedRook.name = 'capturedFrame.seatedRook';
  seatedRook.position.set(0, 1.24, -2.12);
  seatedRook.scale.setScalar(1.14);
  const rookB = new ModelBuilder()
    // Flight suit torso & shoulders (army grey-olive flight jacket + high-visibility orange recovery harness straps).
    .box(0.48, 0.34, 0.24, '#6b756b', { at: [0, -0.10, 0.04] })
    .box(0.072, 0.33, 0.27, '#e88228', { at: [-0.14, -0.09, 0.04], rot: [0, 0, 0.1] })
    .box(0.072, 0.33, 0.27, '#e88228', { at: [0.14, -0.09, 0.04], rot: [0, 0, -0.1] })
    // Arms reaching forward to twin flight sticks.
    .box(0.11, 0.11, 0.30, '#5d665d', { at: [-0.27, -0.11, -0.10], rot: [0.22, -0.15, 0] })
    .box(0.11, 0.11, 0.30, '#5d665d', { at: [0.27, -0.11, -0.10], rot: [0.22, 0.15, 0] })
    .cyl(0.028, 0.028, 0.16, 6, '#262b2f', { at: [-0.22, -0.14, -0.22] })
    .cyl(0.028, 0.028, 0.16, 6, '#262b2f', { at: [0.22, -0.14, -0.22] })
    // Head / face catching console light + olive pilot flight helmet & amber flight visor.
    .solid(new THREE.SphereGeometry(0.132, 12, 10), '#e2bfa4', { at: [0, 0.16, -0.02] })
    .solid(new THREE.SphereGeometry(0.156, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), '#687368', { at: [0, 0.19, 0.01] })
    .cyl(0.042, 0.042, 0.045, 8, '#363c3e', { at: [-0.145, 0.16, 0.0], rot: [0, 0, Math.PI / 2] })
    .cyl(0.042, 0.042, 0.045, 8, '#363c3e', { at: [0.145, 0.16, 0.0], rot: [0, 0, Math.PI / 2] })
    .box(0.24, 0.075, 0.08, '#232a2f', { at: [0, 0.20, -0.11] })
    .glow(new THREE.BoxGeometry(0.20, 0.042, 0.03), '#ffb444', 1.8, { at: [0, 0.20, -0.155] })
    // Comms boom mic across left cheek.
    .cyl(0.013, 0.013, 0.14, 6, '#1f2428', { at: [-0.09, 0.12, -0.11], rot: [0, 0, Math.PI / 2 - 0.3] });
  seatedRook.add(materials.group(rookB));
  root.add(seatedRook);

  // 3. Armoured Canopy Frame + Transparent Glass + 3 External Crack Stages.
  const canopyFrame = new THREE.Group();
  canopyFrame.name = 'capturedFrame.canopyFrame';
  canopyFrame.position.set(0, 1.32, -2.28);
  canopyFrame.rotation.x = -0.14;

  const frameB = new ModelBuilder()
    // Heavy army-grey perimeter struts + top/bottom armoured sill.
    .box(1.56, 0.08, 0.10, '#7c867b', { at: [0, 0.31, 0] })
    .box(1.56, 0.08, 0.10, '#7c867b', { at: [0, -0.31, 0] })
    .box(0.10, 0.66, 0.10, '#7c867b', { at: [-0.73, 0, 0] })
    .box(0.10, 0.66, 0.10, '#7c867b', { at: [0.73, 0, 0] })
    // Diagonal corner gussets & orange quick-release canopy bolts (wider so Rook's face is unobstructed).
    .box(0.045, 0.58, 0.07, '#596259', { at: [-0.46, 0, -0.02], rot: [0, 0, -0.12] })
    .box(0.045, 0.58, 0.07, '#596259', { at: [0.46, 0, -0.02], rot: [0, 0, 0.12] })
    .box(0.08, 0.05, 0.08, '#e87a24', { at: [-0.64, 0.26, -0.04] })
    .box(0.08, 0.05, 0.08, '#e87a24', { at: [0.64, 0.26, -0.04] });
  canopyFrame.add(materials.group(frameB));

  const canopyGlass = new THREE.Group();
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#9ec4d4',
    roughness: 0.12,
    metalness: 0.2,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  const glassPane = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.56, 0.03), glassMat);
  glassPane.position.set(0, 0, -0.01);
  canopyGlass.add(glassPane);
  canopyFrame.add(canopyGlass);

  const cracks: THREE.LineSegments[] = [];
  for (let i = 0; i < EXTERIOR_CRACK_SETS.length; i++) {
    const c = buildExteriorCrackMesh(EXTERIOR_CRACK_SETS[i]!);
    c.position.set(0, 0, -0.035 - i * 0.004);
    canopyFrame.add(c);
    cracks.push(c);
  }
  root.add(canopyFrame);

  // 4. Four Animated Missile Pod Hatches on the right shoulder mount (`FRAME_PLACES.shoulders[0]`).
  const podAnchor = FRAME_PLACES.shoulders[0];
  const hatchHolder = new THREE.Group();
  hatchHolder.position.set(podAnchor[0], podAnchor[1] + 0.12, podAnchor[2] - 0.68);
  const missileHatches: THREE.Group[] = [];
  const hatchMat = new THREE.MeshStandardMaterial({ color: '#5c655e', roughness: 0.65, metalness: 0.35 });
  const hatchGeo = new THREE.BoxGeometry(0.32, 0.24, 0.06);
  const offsets: readonly (readonly [number, number])[] = [[-0.20, 0.15], [0.20, 0.15], [-0.20, -0.15], [0.20, -0.15]];
  for (const [ox, oy] of offsets) {
    const pivot = new THREE.Group();
    pivot.position.set(ox, oy, 0);
    const door = new THREE.Mesh(hatchGeo, hatchMat);
    door.position.set(0, oy > 0 ? 0.02 : -0.02, -0.03);
    pivot.add(door);
    hatchHolder.add(pivot);
    missileHatches.push(pivot);
  }
  const hatchGlowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff5a20').multiplyScalar(3.5), toneMapped: false });
  const hatchGlow = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.54, 0.03), hatchGlowMat);
  hatchGlow.position.set(0, 0, 0.02);
  hatchGlow.visible = false;
  hatchHolder.add(hatchGlow);
  root.add(hatchHolder);

  return {
    root,
    seatedRook,
    canopyGlass,
    canopyFrame,
    cracks,
    missileHatches,
    hatchGlow,
    chestTex,
    dispose() {
      chestTex?.dispose();
      stencilMat.dispose();
      glassMat.dispose();
      hatchMat.dispose();
      hatchGeo.dispose();
      hatchGlowMat.dispose();
      for (const c of cracks) {
        c.geometry.dispose();
        (c.material as THREE.Material).dispose();
      }
      root.removeFromParent();
    },
  };
}

/** Builds a flat world-space ground warning ring for the 3.0 s arrival and jet-stomp landing tells. */
function buildWarningRing() {
  const group = new THREE.Group();
  const outerGeo = new THREE.RingGeometry(0.86, 1.0, 36);
  outerGeo.rotateX(-Math.PI / 2);
  const matOuter = new THREE.MeshBasicMaterial({ color: '#ff5024', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });
  const sector = new THREE.RingGeometry(0.95, 1, 40, 1, Math.PI / 2 - SWEEP_HALF_ARC, 2 * SWEEP_HALF_ARC);
  const sectorFill = new THREE.CircleGeometry(1, 40, Math.PI / 2 - SWEEP_HALF_ARC, 2 * SWEEP_HALF_ARC);
  sector.rotateX(-Math.PI / 2);
  sectorFill.rotateX(-Math.PI / 2);
  const outer = new THREE.Mesh(outerGeo, matOuter);
  group.add(outer);

  const fillGeo = new THREE.CircleGeometry(1.0, 36);
  fillGeo.rotateX(-Math.PI / 2);
  const matFill = new THREE.MeshBasicMaterial({ color: '#ff8a24', transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false });
  const fill = new THREE.Mesh(fillGeo, matFill);
  // This offset is scaled by the 11–12 m radius. Keep the fill above the floor.
  fill.position.y = -0.001;
  group.add(fill);
  group.visible = false;

  return {
    group,
    fill,
    matOuter,
    matFill,
    sweep(yaw: number | null) {
      outer.geometry = yaw === null ? outerGeo : sector;
      fill.geometry = yaw === null ? fillGeo : sectorFill;
      group.rotation.y = yaw ?? 0;
      group.scale.setScalar(yaw === null ? CFG.weapons.stomp.radius : CFG.closeIn);
    },
    dispose() {
      sector.dispose();
      sectorFill.dispose();
      outerGeo.dispose();
      fillGeo.dispose();
      matOuter.dispose();
      matFill.dispose();
      group.removeFromParent();
    },
  };
}

/** Dresses Warrant Officer Rook when she climbs out on foot (flight helmet, amber visor, pilot harness over grey flight suit). */
export function dressWarrantOfficerRook(e: Enemy, ctx?: Ctx | null): void {
  if (swapEnemyArchetype(e, ctx, 'ot_rook', { clearPlates: true })) return;
  const char = e.char as unknown as (CharacterInstance & {
    attachProp?(bone: number, object: THREE.Object3D, untilReset?: boolean): void;
  }) | undefined;
  if (!char?.attachProp) return;
  if (char.archetype === 'ot_rook') return;
  const mat = new ModelMaterials(ctx ?? (null as unknown as Ctx));

  const helmetB = new ModelBuilder()
    .solid(new THREE.SphereGeometry(0.155, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.64), '#545d54', { at: [0, 0.04, 0] })
    .box(0.24, 0.075, 0.08, '#1e2428', { at: [0, 0.06, 0.12] })
    .glow(new THREE.BoxGeometry(0.20, 0.045, 0.03), '#ffaa34', 2.4, { at: [0, 0.06, 0.155] })
    .cyl(0.048, 0.048, 0.05, 8, '#282d30', { at: [-0.14, 0.01, 0], rot: [0, 0, Math.PI / 2] })
    .cyl(0.048, 0.048, 0.05, 8, '#282d30', { at: [0.14, 0.01, 0], rot: [0, 0, Math.PI / 2] })
    .cyl(0.012, 0.012, 0.13, 6, '#1a1e22', { at: [0.09, -0.03, 0.10], rot: [0, 0, Math.PI / 2 + 0.25] });
  const helmet = mat.group(helmetB, mat.nearby);
  helmet.position.set(0, 0.04, 0);
  char.attachProp(B.head, helmet, true);

  const suitB = new ModelBuilder()
    .box(0.40, 0.44, 0.30, '#5a635b', { at: [0, 0.02, 0.004] })
    .box(0.055, 0.42, 0.315, '#d97a26', { at: [-0.12, 0.02, 0.006] })
    .box(0.055, 0.42, 0.315, '#d97a26', { at: [0.12, 0.02, 0.006] })
    .box(0.32, 0.06, 0.32, '#2d3338', { at: [0, -0.14, 0.006] })
    .box(0.07, 0.04, 0.02, '#e2c458', { at: [0, -0.14, 0.168] });
  const suit = mat.group(suitB, mat.nearby);
  suit.position.set(0, 0.03, 0);
  char.attachProp(B.chest, suit, true);
}

// ---------------------------------------------------------------------------------------------------------------------------
// Scratch Vectors (zero hot-loop allocations)
// ---------------------------------------------------------------------------------------------------------------------------

const _up = new THREE.Vector3(0, 1, 0);
const _down = new THREE.Vector3(0, -1, 0);
const _p = new THREE.Vector3();
const _p2 = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _rayHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

// ---------------------------------------------------------------------------------------------------------------------------
// CapturedFrame Instance
// ---------------------------------------------------------------------------------------------------------------------------

export interface CapturedFrameOptions {
  readonly ordinal: number;
  readonly slotIndex?: number;
  readonly pads?: readonly MechPad[];
  readonly occupiedPads?: () => ReadonlySet<string>;
  readonly onRookSpawn?: (frame: CapturedFrame, pos: THREE.Vector3) => Enemy | null;
  readonly onRadio?: (flags: Record<string, boolean>, important?: boolean) => void;
  readonly onBossEvent?: (state: 'arrived' | 'part' | 'pilotOut', part: FramePart | null) => void;
  readonly roll?: () => number;
  /** Co-op guest mirror mode: renders host state and forwards shots instead of running local AI or damage. */
  readonly remoteMode?: boolean;
  readonly onRemoteHit?: (part: CapturedHitZoneId, point: THREE.Vector3, amount: number, source: string, kind?: ExplosionKind) => void;
}

/** Compact host-to-guest state snapshot for one Captured Frame (Stage 4N). */
export interface RemoteFrameState {
  readonly id: number;
  readonly ordinal: number;
  readonly slotIndex: number;
  readonly phase: CapturedFramePhase;
  readonly pos: [number, number, number];
  readonly legYaw: number;
  readonly torsoYaw: number;
  readonly hull: number;
  readonly parts: [number, number, number, number, number, number];
  readonly attack: CapturedAttackKind;
  readonly sweepClock?: number;
  readonly strain?: number;
  readonly stagger?: number;
  readonly boost?: number;
  readonly sweepYaw?: number;
  readonly kneeling: boolean;
  readonly jumpInAir: boolean;
  readonly hatchOpen: number;
  readonly rookUid: number;
  readonly rookHp?: number;
  readonly ring?: [number, number, number, number];
}

export class CapturedFrame implements ExtraTarget {
  readonly ordinal: number;
  readonly slotIndex: number;
  readonly variant: CapturedFrameVariant;
  readonly loadout: FrameLoadout;
  readonly position = new THREE.Vector3();
  readonly remoteMode: boolean;

  phase: CapturedFramePhase = 'idle';
  hull: number = CFG.hull;
  readonly maxHull: number = CFG.hull;
  readonly parts: Record<FramePart, number> = {
    missilePod: CFG.parts.missilePod,
    leftArm: CFG.parts.leftArm,
    rightArm: CFG.parts.rightArm,
    leftLeg: CFG.parts.leftLeg,
    rightLeg: CFG.parts.rightLeg,
    canopy: CFG.parts.canopy,
  };

  currentPad: MechPad | null = null;
  targetPad: MechPad | null = null;
  legYaw = 0;
  torsoYaw = 0;
  kneeling = false;
  kneelBlend = 0;
  collapseBlend = 0;
  attack: CapturedAttackKind = 'none';
  hasLineOfFire = false;
  unseenSeconds = 0;
  jumpCount = 0;
  wallClipFrames = 0;
  /** False when spawned in Lab with AI off so testers can inspect/shoot parts in peace. */
  aiEnabled = true;

  /** Live on-foot W.O. Rook enemy once she climbs out (null before climb-out or after end). */
  rookEnemy: Enemy | null = null;
  rookSoldier: Soldier | null = null;
  rookOutcome: 'none' | 'dead' | 'captured' = 'none';
  climbOutLeft = 0;
  private pilotCallIn = 2.2;
  private pilotHurt = false;
  private pilotYielded = false;
  /** Guest mirror: replicated W.O. Rook uid & last synced health for the compact HUD bar. */
  remoteRookUid = 0;
  remoteRookHp: number = CFG.pilot.health;

  private readonly materials: ModelMaterials;
  private readonly wreckage: FrameWreckage;
  private readonly impact: FrameImpact;
  private readonly body: StandIn;
  private readonly rack: ArmRack;
  private readonly overlay: HeroOverlay;
  /** A slot in the shared pool. A light of his own would rebuild every lit shader the moment he arrived. */
  private readonly cabinLight: number | undefined;
  private readonly warningRing: ReturnType<typeof buildWarningRing>;
  private readonly zones: HitZone[] = [];
  private readonly byId = new Map<CapturedHitZoneId, HitZone>();
  private readonly byHandle = new Map<number, HitZone>();
  private readonly paintCenter = new THREE.Vector3();
  private readonly paintTarget: MissileTarget;
  private readonly highlightList: THREE.Object3D[] = [];
  private readonly pads: readonly MechPad[];
  private readonly occupiedPads: () => ReadonlySet<string>;
  private readonly onRookSpawn?: (frame: CapturedFrame, pos: THREE.Vector3) => Enemy | null;
  private readonly onBossEvent?: (state: 'arrived' | 'part' | 'pilotOut', part: FramePart | null) => void;
  private readonly onRemoteHit?: (part: CapturedHitZoneId, point: THREE.Vector3, amount: number, source: string, kind?: ExplosionKind) => void;
  private readonly roll: () => number;

  private readonly netTargetPos = new THREE.Vector3();
  private netTargetLegYaw = 0;
  private netTargetTorsoYaw = 0;
  private netSynced = false;

  private readonly arrivalStart = new THREE.Vector3();
  private readonly arrivalEnd = new THREE.Vector3();
  private arrivalElapsed = 0;
  private readonly jumpStart = new THREE.Vector3();
  private readonly jumpEnd = new THREE.Vector3();
  private jumpElapsed = 0;
  private jumpDuration = 1.15;
  private jumpInAir = false;
  private jumpIsStomp = false;

  readonly balance = new FrameBalance(1.18, 1.55);
  private boost = 0;
  private boostCooldown = 0;
  private flinch = 0;
  private recoilSide = 1;
  private stride = 0;
  private strafeDir = 1;
  private strafeFlipIn = 3.5;
  private attackClock = 0;
  private sweepYaw = 0;
  private missilesFired = 0;
  private splitVolley = false;
  private readonly radio?: (flags: Record<string, boolean>, important?: boolean) => void;
  private rotaryShotIn = 0;
  private rotaryCooldown = 1.6;
  private cannonCooldown = 3.2;
  private missileCooldown = 6.5;
  private closeCooldown = 4.5;
  private readonly cannonAim = new THREE.Vector3();
  private hatchOpenBlend = 0;
  private lofCheckIn = 0;
  private smokeIn = 0;
  private canopyFlyVel = new THREE.Vector3();
  private canopyBlown = false;
  private canopyBlowElapsed = 0;
  private hudUnmark: (() => void) | null = null;
  private jetLoop: LoopHandle | null = null;
  private readonly standInVisors: THREE.Object3D[] = [];
  private readonly mapId: string;

  constructor(
    private readonly ctx: Ctx,
    private readonly vehicles: VehicleSystem | null,
    opts: CapturedFrameOptions,
  ) {
    this.ordinal = opts.ordinal;
    this.slotIndex = opts.slotIndex ?? 0;
    this.remoteMode = opts.remoteMode === true;
    this.variant = variantForOrdinal(this.ordinal, this.slotIndex);
    this.loadout = buildCapturedLoadout(this.variant);
    this.mapId = ACTIVE.map;
    this.pads = opts.pads ?? marksFor(ACTIVE.map)?.mechPads ?? [];
    this.occupiedPads = opts.occupiedPads ?? (() => new Set());
    this.onRookSpawn = opts.onRookSpawn;
    this.onBossEvent = opts.onBossEvent;
    this.radio = opts.onRadio;
    this.onRemoteHit = opts.onRemoteHit;
    this.roll = opts.roll ?? Math.random;

    this.materials = new ModelMaterials(ctx);
    this.wreckage = new FrameWreckage(ctx, this.materials);
    this.impact = new FrameImpact(ctx, this.byHandle, 0.66);
    const scene = ctx.render.scene;
    this.body = new StandIn(this.materials, scene);
    this.body.setLoadout(this.loadout);

    this.rack = new ArmRack(this.materials, scene, [
      ['left', this.variant.leftArm],
      ['right', this.variant.rightArm],
    ]);
    this.rack.setPalette(resolvePalette('bureau', this.loadout.customPaint));

    this.overlay = buildHeroOverlay(this.materials, this.variant.storesNumber);
    // Collect StandIn's opaque glowing front visor slits (y ≈ 1.32, z ≈ -2.24) BEFORE adding our overlay so Rook is clearly visible inside!
    this.body.torso.traverse(o => {
      if ((o as THREE.Mesh).isMesh && Math.abs(o.position.y - 1.32) < 0.08 && Math.abs(o.position.z + 2.24) < 0.08) {
        this.standInVisors.push(o);
        o.visible = false;
      }
    });
    this.body.torso.add(this.overlay.root);
    this.cabinLight = ctx.render.lights.addFixture?.({ ...CABIN_LIGHT, position: this.position, intensity: 0 });

    this.warningRing = buildWarningRing();
    scene.add(this.warningRing.group);

    for (const spec of ZONE_SPECS) {
      const center = new THREE.Vector3();
      const collider = ctx.physics.addStaticBox(new THREE.Vector3(0, -1000, 0), new THREE.Vector3(...spec.half), null, 'metal');
      const zone: HitZone = { id: spec.id, local: spec.local, half: spec.half, onLegs: spec.onLegs, collider, center };
      this.zones.push(zone);
      this.byId.set(zone.id, zone);
      this.byHandle.set(collider.handle, zone);
    }

    const self = this;
    this.paintTarget = {
      center: this.paintCenter,
      ownsCollider: collider => this.byHandle.has(collider.handle),
      duel: () => this.duelReadout(),
      get alive() { return self.alive; },
      // Track the center of mass. A buckled chassis drops the sight onto the canopy.
      get aimLift() { return self.balance.stagger > 0 ? 0.94 : -0.18; },
      paintRadius: 2.8,
    };

    this.body.torso.traverse(o => { if ((o as THREE.Mesh).isMesh) this.highlightList.push(o); });
    this.body.legs.traverse(o => { if ((o as THREE.Mesh).isMesh) this.highlightList.push(o); });

    this.body.hide();
    this.rack.hideAll();
    this.vehicles?.addExtra(this);
  }

  private duelReadout(): DuelReadout {
    const b = this.balance;
    const cue = b.stagger > 0 ? 'OPEN · HIT CANOPY'
      : this.attack === 'stomp' ? 'STOMP · JET UP'
      : this.attack === 'sweep' ? 'SWEEP · GET BEHIND'
      : this.attack === 'missiles' ? 'SALVO · BREAK AWAY'
      : this.attack === 'cannon' ? 'CANNON · DASH'
      : this.attack === 'rotary' ? 'BURST · STRAFE'
      : this.canopyBreached ? 'PILOT EXPOSED'
      : b.guard > 0 ? 'BRACED' : 'BUILD STRAIN';
    return { name: 'ROOK', cue, strain: b.strain, open: b.open };
  }

  get alive(): boolean {
    return this.phase === 'active' && this.hull > 0;
  }

  get active(): boolean {
    return this.phase !== 'idle' && this.phase !== 'defeated';
  }

  /** Canopy crack stage 0..3 (3 = cracked through, W.O. Rook directly exposed for 2x hull damage). */
  get canopyStage(): number {
    if (this.parts.canopy <= 0) return CFG.canopyStages;
    const step = CFG.parts.canopy / CFG.canopyStages; // 300
    return clamp(Math.floor((CFG.parts.canopy - this.parts.canopy) / step), 0, CFG.canopyStages - 1);
  }

  get canopyBreached(): boolean {
    return this.parts.canopy <= 0;
  }

  get brokenLegs(): number {
    return (this.parts.leftLeg <= 0 ? 1 : 0) + (this.parts.rightLeg <= 0 ? 1 : 0);
  }

  get canJump(): boolean {
    return this.brokenLegs === 0;
  }

  get speedScale(): number {
    const b = this.brokenLegs;
    return b === 0 ? 1 : b === 1 ? 0.5 : 0;
  }

  get limpSide(): -1 | 0 | 1 {
    if (this.parts.leftLeg <= 0 && this.parts.rightLeg > 0) return -1;
    if (this.parts.rightLeg <= 0 && this.parts.leftLeg > 0) return 1;
    return 0;
  }

  /** Open ground spot in front of the Frame's sightline for Stage 2C's platoon to herd players into. */
  get herdTarget(): Point | null {
    if (this.phase !== 'active' && this.phase !== 'arriving') return null;
    const pad = this.currentPad ?? this.targetPad;
    const cx = pad ? pad.x : this.position.x;
    const cy = pad ? pad.y : this.position.y;
    const cz = pad ? pad.z : this.position.z;
    // Project 16 m ahead of the Frame's facing (-sin yaw, -cos yaw), biasing toward map center so squads herd into open sightlines.
    const fwdX = -Math.sin(this.torsoYaw);
    const fwdZ = -Math.cos(this.torsoYaw);
    return { x: cx + fwdX * 16, y: cy, z: cz + fwdZ * 16 };
  }

  /** Weapon elevation in world Y (standing over-wall elevation vs kneeling window-raking elevation). */
  get weaponElevationY(): number {
    return this.position.y + (this.kneeling || this.brokenLegs >= 2 ? 2.55 : 5.65);
  }

  /** Collider lookup for tests & inspection. */
  colliderFor(id: CapturedHitZoneId): RAPIER.Collider | null {
    return this.zones.find(z => z.id === id)?.collider ?? null;
  }

  /** Starts the 3.0 s jet arrival descent onto a `MechPad` `>= 25 m` from every player. */
  arrive(players: readonly Point[], forcedPad?: MechPad): MechPad | null {
    const pad = forcedPad ?? pickArrivalPad(this.pads, players, this.occupiedPads(), CFG.arriveFrom, this.roll);
    if (!pad) return null;
    this.stopJetLoop();
    this.resetCombatState();
    this.currentPad = pad;
    this.targetPad = pad;
    this.arrivalEnd.set(pad.x, pad.y, pad.z);
    this.arrivalStart.set(pad.x, pad.y + 26, pad.z);
    this.position.copy(this.arrivalStart);
    this.arrivalElapsed = 0;
    this.phase = 'arriving';

    const aimTarget = players[0];
    const yaw = aimTarget ? Math.atan2(-(aimTarget.x - pad.x), -(aimTarget.z - pad.z)) : 0;
    this.legYaw = yaw;
    this.torsoYaw = yaw;

    this.warningRing.group.position.set(pad.x, pad.y + 0.08, pad.z);
    this.warningRing.sweep(null);
    this.warningRing.fill.scale.setScalar(0.05);
    this.warningRing.group.visible = true;

    this.hudUnmark?.();
    this.hudUnmark = this.ctx.hud.follow(this.paintCenter, this.variant.callsign, '#ff7828', false, false, 'mech');
    this.ctx.hud.feed('CAPTURED FRAME INBOUND — CLEAR THE LANDING ZONE', '#ff8a28');
    this.ctx.audio.play('missile_incoming', { position: this.arrivalEnd, pitch: 0.78, volume: 0.9 });
    this.jetLoop = this.ctx.audio.startLoop('flame_loop', { fadeIn: 0.08, pitch: 0.65, volume: 0.85, position: this.position });
    this.syncVisuals(0);
    return pad;
  }

  /** Spawns immediately on a chosen pad or world point (used by Test Range Lab button and visual staging). */
  spawnImmediate(at: Point | MechPad, yaw = 0): void {
    this.stopJetLoop();
    this.resetCombatState();
    const pad: MechPad = 'id' in at ? at : { id: 'lab-pad', level: 'ground', x: at.x, y: at.y, z: at.z, radius: 3.5 };
    this.currentPad = pad;
    this.targetPad = pad;
    this.position.set(pad.x, pad.y, pad.z);
    this.legYaw = yaw;
    this.torsoYaw = yaw;
    this.phase = 'active';
    this.warningRing.group.visible = false;
    this.hudUnmark?.();
    this.hudUnmark = this.ctx.hud.follow(this.paintCenter, this.variant.callsign, '#ff7828', false, false, 'mech');
    this.syncVisuals(0);
    this.syncColliders();
    this.onBossEvent?.('arrived', null);
  }

  private resetCombatState(): void {
    this.balance.reset();
    this.impact.clear();
    this.wreckage.clear();
    this.boost = this.boostCooldown = this.flinch = 0;
    this.hull = CFG.hull;
    this.parts.missilePod = CFG.parts.missilePod;
    this.parts.leftArm = CFG.parts.leftArm;
    this.parts.rightArm = CFG.parts.rightArm;
    this.parts.leftLeg = CFG.parts.leftLeg;
    this.parts.rightLeg = CFG.parts.rightLeg;
    this.parts.canopy = CFG.parts.canopy;
    this.kneeling = false;
    this.kneelBlend = 0;
    this.collapseBlend = 0;
    this.attack = 'none';
    this.attackClock = 0;
    this.rotaryCooldown = 1.4;
    this.cannonCooldown = 2.8;
    this.missileCooldown = 5.5;
    this.closeCooldown = 3.5;
    this.hasLineOfFire = false;
    this.unseenSeconds = 0;
    this.jumpCount = 0;
    this.jumpInAir = false;
    this.jumpIsStomp = false;
    this.wallClipFrames = 0;
    this.rookEnemy = null;
    this.rookSoldier = null;
    this.rookOutcome = 'none';
    this.climbOutLeft = 0;
    this.pilotCallIn = 2.2;
    this.pilotHurt = this.pilotYielded = false;
    this.canopyBlown = false;
    this.canopyBlowElapsed = 0;
    this.hatchOpenBlend = 0;
    this.overlay.seatedRook.visible = true;
    this.overlay.canopyGlass.visible = true;
    this.overlay.canopyFrame.visible = true;
    this.overlay.canopyFrame.position.set(0, 1.32, -2.26);
    this.overlay.canopyFrame.rotation.set(-0.14, 0, 0);
    for (const c of this.overlay.cracks) c.visible = false;
    this.overlay.hatchGlow.visible = false;
  }

  /** Per-frame update. */
  update(dt: number): void {
    this.wreckage.update(dt);
    if (this.phase === 'idle' || this.phase === 'defeated') return;

    if (this.canopyBlown && this.canopyBlowElapsed < 1.5) {
      this.canopyBlowElapsed += dt;
      this.overlay.canopyFrame.position.addScaledVector(this.canopyFlyVel, dt);
      this.canopyFlyVel.y -= 14 * dt;
      this.overlay.canopyFrame.rotation.x -= 2.4 * dt;
      this.overlay.canopyFrame.rotation.z += 1.6 * dt;
      if (this.canopyBlowElapsed >= 1.5) this.overlay.canopyFrame.visible = false;
    }

    if (this.phase === 'arriving') {
      this.updateArrival(dt);
      return;
    }

    if (this.phase === 'climbingOut') {
      this.collapseBlend = damp(this.collapseBlend, 1, 5, dt);
      this.syncVisuals(dt);
      this.emitWreckSmoke(dt, 0.22);
      this.climbOutLeft -= dt;
      if (this.climbOutLeft <= 0) this.completeRookClimbOut();
      return;
    }

    if (this.phase === 'pilotOnFoot') {
      const rook = this.rookEnemy;
      if (rook?.alive && this.radio && !this.pilotYielded) {
        this.pilotCallIn -= dt;
        if (this.rookSoldier?.surrendered) {
          this.pilotYielded = true;
          this.radio({ surrendering: true }, true);
        } else if (!this.rookSoldier || this.rookSoldier.fighting) {
          if (!this.pilotHurt && rook.health <= rook.maxHealth * 0.35) {
            this.pilotHurt = true;
            this.pilotCallIn = 15;
            this.radio({ onFoot: true, lowHp: true }, true);
          } else if (this.pilotCallIn <= 0) {
            this.pilotCallIn = 15;
            this.radio({ onFoot: true });
          }
        }
      }
      this.collapseBlend = damp(this.collapseBlend, 1, 5, dt);
      this.syncVisuals(dt);
      this.emitWreckSmoke(dt, 0.38);
      return;
    }

    this.balance.tick(dt);
    // Neither the jump landing nor the advertised sweep sector may drift.
    const sliding = this.impact.step(this.position, dt, this.attack === 'stomp' || this.attack === 'sweep');
    if (sliding && this.currentPad) {
      this.boost = 0;
      clampToPad(this.position, this.currentPad);
    }
    this.flinch *= Math.exp(-11 * dt);
    this.boostCooldown = Math.max(0, this.boostCooldown - dt);
    if (!this.aiEnabled || this.balance.stagger > 0) {
      const wantKneel = this.brokenLegs >= 2 || this.kneeling;
      this.kneelBlend = damp(this.kneelBlend, wantKneel ? 1 : 0, 5.5, dt);
      this.syncVisuals(dt);
      this.syncColliders();
      return;
    }

    // Active mech combat!
    const target = this.pickTargetPlayer();
    const toX = target.x - this.position.x;
    const toZ = target.z - this.position.z;
    const dist = Math.hypot(toX, toZ);
    const aimYaw = Math.atan2(-toX, -toZ);

    this.rotaryCooldown = Math.max(0, this.rotaryCooldown - dt);
    this.cannonCooldown = Math.max(0, this.cannonCooldown - dt);
    this.missileCooldown = Math.max(0, this.missileCooldown - dt);
    this.closeCooldown = Math.max(0, this.closeCooldown - dt);

    // Smooth torso tracking toward target player.
    this.torsoYaw = dampAngle(this.torsoYaw, this.attack === 'sweep' ? this.sweepYaw : aimYaw, 4.2, dt);

    // Office window-raking kneel or both-legs-broken forced kneel.
    const wantKneel = this.brokenLegs >= 2 || (
      this.mapId === 'office'
      && this.currentPad !== null
      && !this.jumpInAir
      && shouldKneelForOfficeWindows(this.currentPad, target)
    );
    if (wantKneel && !this.kneeling && this.brokenLegs < 2) this.radio?.({ officeMap: true });
    this.kneeling = wantKneel;
    this.kneelBlend = damp(this.kneelBlend, wantKneel ? 1 : 0, 5.5, dt);

    // Line-of-fire check (~5 Hz) and unseen timer for 8 s reposition jump rule.
    this.lofCheckIn -= dt;
    if (this.lofCheckIn <= 0) {
      this.lofCheckIn = 0.2;
      this.hasLineOfFire = this.checkLineOfFireFrom(this.position, this.weaponElevationY, target);
    }
    if (this.hasLineOfFire) this.unseenSeconds = 0;
    else this.unseenSeconds += dt;

    // Active attack or pad movement/reposition.
    if (this.attack === 'stomp') {
      this.updateJetJump(dt, target);
    } else {
      // Trigger reposition jump whenever no LOF for >= 8 s and legs can jump.
      if (!sliding && this.unseenSeconds >= CFG.jumpAfterUnseen && this.canJump && this.attack === 'none') {
        const dest = selectBestRepositionPad(
          this.pads,
          this.currentPad?.id ?? null,
          target,
          this.occupiedPads(),
          pad => this.checkLineOfFireFrom(pad, pad.y + (shouldKneelForOfficeWindows(pad, target) ? 2.55 : 5.65), target),
          this.roll,
        );
        if (dest) {
          this.startJetJumpTo(dest, false);
        } else {
          this.unseenSeconds = 0;
        }
      }
      // The map was put back: it is up on its roof again, not under it.
      const whole = this.currentPad && !this.ctx.world.lostFloors ? marksFor(ACTIVE.map)?.mechPads.find(p => p.id === this.currentPad!.id) : undefined;
      if (whole && whole.y > this.currentPad!.y) {
        this.currentPad = whole;
        this.position.y = whole.y;
      }
      // The roof went from under it: it comes down with it, and fights on from the ruins until it jumps clear.
      if (this.currentPad && !stands(this.currentPad, this.ctx.world)) {
        this.currentPad = { ...this.currentPad, y: this.ctx.world.nav.groundHeight(this.position.x, this.position.y, this.position.z) || 0 };
      }

      if (!this.jumpInAir) {
        if (!sliding && this.attack !== 'sweep') this.updatePadLocomotion(dt, toX, toZ, dist);
        if (this.attack === 'rotary') this.updateRotary(dt, target);
        else if (this.attack === 'cannon') this.updateCannon(dt, target);
        else if (this.attack === 'missiles') this.updateMissiles(dt, target);
        else if (this.attack === 'sweep') this.updateArmSweep(dt);
        else if (!sliding && target.alive) this.chooseAttack(dist, target);
      }
    }

    // Pad-strict invariant + wall-clipping check.
    if (!this.jumpInAir && this.currentPad) {
      clampToPad(this.position, this.currentPad, PAD_INNER_MARGIN);
      if (this.position.y > this.currentPad.y) this.position.y = Math.max(this.currentPad.y, this.position.y - FALL_SPEED * dt);
      if (!isOnPad(this.position, this.currentPad, 0)) this.wallClipFrames++;
    }

    this.emitBrokenPartSmoke(dt);
    this.syncVisuals(dt);
    this.syncColliders();
  }

  private updateArrival(dt: number): void {
    this.arrivalElapsed += dt;
    const t = clamp(this.arrivalElapsed / CFG.arrivalRing);

    // 3.0 s ground warning ring fills steadily and pulses brightly before touchdown.
    this.warningRing.group.visible = true;
    this.warningRing.fill.scale.setScalar(Math.max(0.05, t));
    this.warningRing.matOuter.opacity = 0.65 + 0.35 * Math.sin(this.arrivalElapsed * 16);
    this.warningRing.matFill.opacity = 0.16 + 0.28 * t;

    // Frame drops from sky over the final 1.6 s of the 3.0 s warning with heavy retro-jet burn.
    const dropStart = Math.max(0, CFG.arrivalRing - 1.6);
    const dropT = clamp((this.arrivalElapsed - dropStart) / (CFG.arrivalRing - dropStart));
    const eased = 1 - Math.pow(1 - dropT, 2.2);
    this.position.lerpVectors(this.arrivalStart, this.arrivalEnd, eased);
    this.jetLoop?.setPosition(this.position);

    if (dropT > 0.05 && dropT < 0.98) {
      this.smokeIn -= dt;
      if (this.smokeIn <= 0) {
        this.smokeIn = 0.05;
        this.ctx.fx.smoke(_p.copy(this.position).addScaledVector(_up, 1.5), 0xd8dce0, 1.8, 1.4);
        this.ctx.fx.embers(_p, 5, 1.2);
      }
    }

    this.syncVisuals(dt, dropT > 0.02);

    if (this.arrivalElapsed >= CFG.arrivalRing) {
      this.position.copy(this.arrivalEnd);
      this.warningRing.group.visible = false;
      this.stopJetLoop();
      this.phase = 'active';
      this.applyStompImpact(this.position);
      this.syncVisuals(dt, false);
      this.syncColliders();
      this.ctx.hud.feed(`${this.variant.callsign} — TOUCHDOWN`, '#ff7828');
      this.onBossEvent?.('arrived', null);
    }
  }

  private updatePadLocomotion(dt: number, toX: number, toZ: number, dist: number): void {
    if (!this.currentPad || this.speedScale <= 0) {
      this.legYaw = dampAngle(this.legYaw, this.torsoYaw, 2.0, dt);
      return;
    }

    const dueling = !!this.ctx.progression?.pilotedWalker;
    // Reverse across the pad on jet power when pressed. A leg kill or committing to heavy fire denies the dodge.
    if (dueling && !this.brokenLegs && !this.boostCooldown && this.balance.strain >= 0.28
        && (this.attack === 'none' || this.attack === 'rotary')) {
      this.boost = 0.36;
      this.boostCooldown = 3.4;
      const across = (this.position.z - this.currentPad.z) * toX - (this.position.x - this.currentPad.x) * toZ;
      this.strafeDir = Math.abs(across) > 0.1 ? -Math.sign(across) : -this.strafeDir;
      this.strafeFlipIn = 1.45;
      this.ctx.audio.play('frame_boost', { position: this.position, pitch: 1.12, volume: 0.85 });
      this.ctx.fx.dust(this.position, _up, 1.8);
    }
    this.boost = Math.max(0, this.boost - dt);
    this.strafeFlipIn -= dt;
    if (this.strafeFlipIn <= 0) {
      this.strafeFlipIn = 2.6 + this.roll() * 2.8;
      this.strafeDir = -this.strafeDir;
    }

    const invD = dist > 0.01 ? 1 / dist : 0;
    const fwdX = toX * invD;
    const fwdZ = toZ * invD;
    const sideX = -fwdZ * this.strafeDir;
    const sideZ = fwdX * this.strafeDir;

    const pace = this.attack === 'cannon' ? 0.25 : this.attack === 'rotary' ? 0.55 : 1;
    const burst = Math.sin(Math.PI * this.boost / 0.36);
    const baseSpeed = this.speedScale * ((dueling ? 6.8 : 4.2) * pace + 22 * burst);
    const prevX = this.position.x;
    const prevZ = this.position.z;

    // Strafe inside the surveyed pad. Keep enough space to turn the weapons onto a rushing suit.
    let vx = sideX * baseSpeed;
    let vz = sideZ * baseSpeed;
    if (dueling && dist < 11) {
      vx -= fwdX * baseSpeed * 0.68;
      vz -= fwdZ * baseSpeed * 0.68;
    } else if (dist > CFG.ring.near) {
      vx += fwdX * baseSpeed * 0.45;
      vz += fwdZ * baseSpeed * 0.45;
    }
    this.position.x += vx * dt;
    this.position.z += vz * dt;
    clampToPad(this.position, this.currentPad, PAD_INNER_MARGIN);

    const moved = Math.hypot(this.position.x - prevX, this.position.z - prevZ);
    if (dueling && moved < dt * baseSpeed * 0.32 && this.strafeFlipIn < 1.9) {
      this.strafeFlipIn = 0;
    }
    if (moved > 0.01) {
      this.stride += moved * 0.48;
      const moveYaw = Math.atan2(-(this.position.x - prevX), -(this.position.z - prevZ));
      this.legYaw = dampAngle(this.legYaw, moveYaw, 3.0, dt);
    } else {
      this.legYaw = dampAngle(this.legYaw, this.torsoYaw, 2.4, dt);
    }
  }

  private chooseAttack(dist: number, target: { x: number; y: number; z: number; alive: boolean }): void {
    if (this.boost > 0) return;
    // 1. Close range (<= 12 m): jet hop stomp or arm sweep!
    if (dist <= CFG.closeIn && this.closeCooldown <= 0) {
      if (this.canJump && this.currentPad) {
        this.startJetJumpTo(this.currentPad, true);
        this.closeCooldown = 7.5;
        return;
      }
      if (this.parts.leftArm > 0 || this.parts.rightArm > 0) {
        this.attack = 'sweep';
        this.radio?.({ weaponStomp: true });
        this.sweepYaw = Math.atan2(this.position.x - target.x, this.position.z - target.z);
        this.warningRing.sweep(this.sweepYaw);
        this.warningRing.group.position.copy(this.position);
        this.warningRing.group.position.y += 0.08;
        this.warningRing.fill.scale.setScalar(0.1);
        this.warningRing.group.visible = true;
        this.attackClock = 0;
        this.closeCooldown = 4.5;
        this.ctx.audio.play('enemy_swing', { position: this.position, pitch: 0.45, volume: 0.9 });
        this.ctx.hud.feed('CAPTURED FRAME — ARM SWEEP · GET BEHIND IT!', '#ffae33');
        return;
      }
    }

    // 2. Shoulder Missile Pod (4 arcing missiles; works even over walls/skylights when LOF is blocked!).
    if (this.parts.missilePod > 0 && this.missileCooldown <= 0 && dist < 110) {
      this.attack = 'missiles';
      this.radio?.({ weaponMissiles: true });
      this.splitVolley = this.hull <= this.maxHull / 2;
      this.missilesFired = 0;
      this.attackClock = 0;
      this.ctx.audio.play('missile_incoming', { position: this.position, pitch: 1.05, volume: 0.75 });
      this.ctx.hud.feed(this.splitVolley ? 'CAPTURED FRAME — TWO MISSILE SALVOS!' : 'CAPTURED FRAME — MISSILE POD HATCHES OPEN!', '#ff6a28');
      return;
    }

    if (!this.hasLineOfFire) return;

    // 3. Heavy Cannon (0.9 s laser tell -> 70 dmg, 6.5 m radius).
    if (this.parts.rightArm > 0 && this.cannonCooldown <= 0 && dist < 120) {
      this.attack = 'cannon';
      this.radio?.({ weaponCannon: true });
      this.attackClock = 0;
      this.cannonAim.set(target.x, target.y + 1.35, target.z);
      this.ctx.audio.play('sniper_charge', { position: this.armMuzzleWorld(true, _p), pitch: 0.74, volume: 0.9 });
      this.ctx.hud.feed('CAPTURED FRAME — HEAVY CANNON LASER LOCK!', '#ffae33');
      return;
    }

    // 4. Rotary Gun (0.65 s spin-up whine tell -> 1.45 s sweeping burst, 9 dmg/round).
    if (this.parts.leftArm > 0 && this.rotaryCooldown <= 0 && dist < 105) {
      this.attack = 'rotary';
      this.radio?.({ weaponRotary: true });
      this.attackClock = 0;
      this.rotaryShotIn = 0;
      this.ctx.audio.play('minigun_spinup', { position: this.armMuzzleWorld(false, _p), pitch: 0.88, volume: 0.85 });
    }
  }

  private updateRotary(dt: number, target: { x: number; y: number; z: number }): void {
    const w = CFG.weapons.rotary;
    this.attackClock += dt;
    if (this.parts.leftArm <= 0) {
      this.attack = 'none';
      return;
    }
    this.rack.gun('left', this.variant.leftArm).turn(28 * dt);
    if (this.attackClock < w.tell) return;

    if (this.attackClock >= w.tell + w.burst) {
      this.attack = 'none';
      this.rotaryCooldown = 3.6 + this.roll() * 1.2;
      this.ctx.audio.play('minigun_spindown', { position: this.armMuzzleWorld(false, _p), pitch: 0.9, volume: 0.55 });
      return;
    }

    this.rotaryShotIn -= dt;
    if (this.rotaryShotIn > 0) return;
    this.rotaryShotIn = 0.095;

    const muzzle = this.armMuzzleWorld(false, _p);
    // Gentle sweeping oscillation so moving to cover dodges while standing in the open takes lethal fire.
    const sweep = Math.sin((this.attackClock - w.tell) * 4.6) * 0.9;
    _p2.set(
      target.x + Math.cos(this.torsoYaw) * sweep + rand(-0.45, 0.45),
      Math.max(0.5, target.y + 1.25 + rand(-0.35, 0.35)),
      target.z - Math.sin(this.torsoYaw) * sweep + rand(-0.45, 0.45),
    );
    _dir.subVectors(_p2, muzzle).normalize();
    const { leftArm } = this.variant;
    this.ctx.fx.muzzleFlash(muzzle, _dir, 'rotary', { frame: leftArm === 'vulcan30' || leftArm === 'shotgun' ? leftArm : 'rotary' });
    this.ctx.audio.play('cannon_burst', { position: muzzle, pitch: 1.22 + rand(-0.06, 0.06), volume: 0.5 });
    this.ctx.combat.spawnProjectile({
      origin: muzzle.clone(),
      velocity: _dir.clone().multiplyScalar(118),
      kind: 'bullet',
      team: 'enemy',
      shooter: this.paintTarget,
      damage: Math.min(MAX_FRAME_ATTACK_HIT, w.damage),
      source: 'captured_frame_rotary',
      tracer: 'heavy',
      lifetime: 1.5,
    });
  }

  private updateCannon(dt: number, target: { x: number; y: number; z: number; vx: number; vy: number; vz: number }): void {
    const w = CFG.weapons.cannon;
    this.attackClock += dt;
    if (this.parts.rightArm <= 0) {
      this.attack = 'none';
      return;
    }
    const muzzle = this.armMuzzleWorld(true, _p);

    // Track target with visible laser during the 0.9 s tell, locking final 0.18 s so side-step/cover escapes cleanly!
    if (this.attackClock < w.tell - 0.18) {
      const dist = muzzle.distanceTo(_p2.set(target.x, target.y + 1.2, target.z));
      const flight = clamp(dist / 72, 0.08, 0.85);
      this.cannonAim.set(
        target.x + target.vx * flight * 0.45,
        Math.max(0.5, target.y + 1.15 + target.vy * flight * 0.15),
        target.z + target.vz * flight * 0.45,
      );
    }
    this.ctx.fx.beam(muzzle, this.cannonAim, 'laser', 0.09, 0.08);

    if (this.attackClock >= w.tell) {
      const dmg = Math.min(MAX_FRAME_ATTACK_HIT, w.damage);
      _dir.subVectors(this.cannonAim, muzzle).normalize();
      const { rightArm } = this.variant;
      this.rack.gun('right', rightArm).recoil(0.55);
      this.ctx.fx.muzzleFlash(muzzle, _dir, 'autocannon', { frame: rightArm === 'howitzer105' || rightArm === 'cluster' ? rightArm : 'cannon40' });
      this.ctx.fx.smoke(muzzle, 0xd8c8a8, 1.6, 1.1);
      this.ctx.audio.play('tank_cannon', { position: muzzle, pitch: 0.96, volume: 0.92 });
      this.ctx.combat.spawnProjectile({
        origin: muzzle.clone(),
        velocity: _dir.clone().multiplyScalar(72),
        kind: 'rocket',
        team: 'enemy',
        shooter: this.paintTarget,
        damage: dmg,
        source: 'captured_frame_cannon',
        gravity: 3.0,
        lifetime: 3.2,
        trail: 'smoke',
        tracer: 'heavy',
        explosion: { radius: w.radius, damage: dmg, kind: 'shell', scale: 1.35 },
      });
      this.attack = 'none';
      this.cannonCooldown = 5.4 + this.roll() * 1.4;
    }
  }

  private updateMissiles(dt: number, target: { x: number; y: number; z: number }): void {
    const w = CFG.weapons.missiles;
    this.attackClock += dt;
    if (this.parts.missilePod <= 0) {
      this.attack = 'none';
      this.hatchOpenBlend = 0;
      this.overlay.hatchGlow.visible = false;
      return;
    }

    // Open all 4 hatches visibly over the 0.5 s tell!
    this.hatchOpenBlend = clamp(this.attackClock / w.tell);
    this.overlay.hatchGlow.visible = true;
    if (this.attackClock < w.tell + (this.missilesFired ? SALVO_GAP : 0)) return;

    const dueling = !!this.ctx.progression?.pilotedWalker;
    // Start outside the pod's own box, in the rotating launch rack's local frame.
    const podWorld = this.body.place(FRAME_PLACES.shoulders[0], _p);
    podWorld.add(_p2.set(0, 0.2, -1.15).applyAxisAngle(_up, this.torsoYaw));
    this.ctx.audio.play('enemy_rocket_fire', { position: podWorld, pitch: 1.06, volume: 0.92 });
    this.ctx.fx.muzzleFlash(podWorld, _up, 'rocket');
    this.ctx.fx.smoke(podWorld, 0xd6d8dc, 2.0, 1.8);

    // On Office when targeting indoors from roof/outside, arc toward nearest skylight or window opening!
    let aimX = target.x;
    let aimY = target.y + 1.2;
    let aimZ = target.z;
    if (this.mapId === 'office' && isInsideOfficeBuilding(target) && this.position.y >= OFFICE_LV.roof - 0.5) {
      let bestSky = OFFICE_SKYLIGHTS[0]!;
      let bestD = Infinity;
      for (const sky of OFFICE_SKYLIGHTS) {
        const cx = (sky.x0 + sky.x1) * 0.5;
        const cz = (sky.z0 + sky.z1) * 0.5;
        const d = Math.hypot(target.x - cx, target.z - cz);
        if (d < bestD) { bestD = d; bestSky = sky; }
      }
      aimX = (bestSky.x0 + bestSky.x1) * 0.5;
      aimY = OFFICE_LV.f2 + 1.4;
      aimZ = (bestSky.z0 + bestSky.z1) * 0.5;
    }

    const dmg = Math.min(MAX_FRAME_ATTACK_HIT, w.damage);
    // Reacquire between pairs. Destroying the pod during the pause cancels the second pair.
    const count = this.splitVolley ? w.count / 2 : w.count;
    for (let n = 0; n < count; n++) {
      const i = this.missilesFired + n;
      const fan = (n - (count - 1) * 0.5) * 0.22;
      _dir.set(aimX - podWorld.x, aimY - podWorld.y, aimZ - podWorld.z).normalize();
      _dir.applyAxisAngle(_up, fan);
      _dir.y = dueling
        ? clamp(_dir.y + 0.18 + (i % 2) * 0.05, -0.2, 0.65)
        : clamp(_dir.y + 0.44 + (i % 2) * 0.08, 0.22, 0.82);
      _dir.normalize();
      this.ctx.combat.spawnProjectile({
        origin: podWorld.clone().add(_p2.set((i - 1.5) * 0.28, 0, 0).applyAxisAngle(_up, this.torsoYaw)),
        velocity: _dir.clone().multiplyScalar(28),
        kind: 'rocket',
        team: 'enemy',
        shooter: this.paintTarget,
        damage: dmg,
        source: 'captured_frame_missile',
        gravity: 3.2,
        homing: dueling ? 2.35 : 1.25,
        lifetime: 5.5,
        trail: 'smoke',
        tracer: 'heavy',
        explosion: { radius: w.radius, damage: dmg, kind: 'rocket', scale: 0.95 },
      });
    }

    this.missilesFired += count;
    if (this.missilesFired < w.count) return;
    this.attack = 'none';
    this.missileCooldown = 10.5 + this.roll() * 2.0;
    this.overlay.hatchGlow.visible = false;
  }

  private clearImpactPath(from: THREE.Vector3, to: THREE.Vector3, d: number): boolean {
    if (d < 0.2) return true;
    // Trace from the victim so a shin collider cannot hide a wall behind it.
    _p.copy(to);
    _p.y += 1;
    _dir.subVectors(from, to).normalize();
    const blocked = this.ctx.physics.raycastInto(_p, _dir, d, CG.World, _rayHit);
    return !blocked || this.zones.some(zone => zone.collider === _rayHit.collider);
  }

  private updateArmSweep(dt: number): void {
    const before = this.attackClock;
    this.attackClock += dt;
    if (before >= ARM_SWEEP_TELL) {
      if (this.attackClock >= ARM_SWEEP_TELL + 0.35) this.attack = 'none';
      return;
    }
    this.warningRing.fill.scale.setScalar(clamp(this.attackClock / ARM_SWEEP_TELL, 0.1, 1));
    if (this.attackClock < ARM_SWEEP_TELL) return;
    this.warningRing.group.visible = false;

    const reach = CFG.closeIn;
    this.ctx.fx.ring(_p.set(this.position.x, this.position.y + 1.2, this.position.z), _up, '#ff9838', reach * 0.75);
    this.ctx.audio.play('slam_impact', { position: this.position, pitch: 0.72, volume: 0.9 });
    const players = this.ctx.coop?.world?.hostPlayers?.() ?? [this.ctx.player];
    const dmg = Math.min(MAX_FRAME_ATTACK_HIT, ARM_SWEEP_DAMAGE);
    for (const p of players) {
      if (!p.alive) continue;
      const d = Math.hypot(p.position.x - this.position.x, p.position.z - this.position.z);
      const forward = (this.position.x - p.position.x) * Math.sin(this.sweepYaw)
        + (this.position.z - p.position.z) * Math.cos(this.sweepYaw);
      const feet = p === this.ctx.player ? this.ctx.progression?.pilotedWalker?.feet ?? p.position : p.position;
      if (d <= reach && forward >= d * Math.cos(SWEEP_HALF_ARC)
        && Math.abs(feet.y - this.position.y) <= 2.5 && this.clearImpactPath(this.position, feet, d)) {
        p.takeDamage({ amount: dmg, from: this.position, type: 'crush', source: 'captured_frame_sweep' });
        _dir.set(p.position.x - this.position.x, 0.35, p.position.z - this.position.z).normalize().multiplyScalar(15);
        p.push(_dir);
        if (p === this.ctx.player) this.ctx.camera.addTrauma(0.55);
      }
    }
  }

  /** Initiates a jet jump from the current pad onto `dest` (always a valid `MechPad`!). */
  startJetJumpTo(dest: MechPad, isCloseStomp: boolean): void {
    if (!this.canJump) return;
    this.attack = 'stomp';
    this.radio?.(isCloseStomp ? { weaponStomp: true } : { unseen: true, reposition: true });
    this.attackClock = 0;
    this.jumpElapsed = 0;
    this.jumpInAir = false;
    this.jumpIsStomp = isCloseStomp;
    this.targetPad = dest;
    this.jumpStart.copy(this.position);
    this.jumpEnd.set(dest.x, dest.y, dest.z);
    if (isCloseStomp && this.ctx.progression?.pilotedWalker) {
      this.jumpEnd.copy(this.ctx.progression.pilotedWalker.feet);
      clampToPad(this.jumpEnd, dest, PAD_INNER_MARGIN);
    }
    this.jumpDuration = isCloseStomp ? 0.95 : 1.2;
    this.unseenSeconds = 0;
    this.jumpCount++;

    // Show landing ring tell immediately at destination pad!
    this.warningRing.group.position.copy(this.jumpEnd).y += 0.08;
    this.warningRing.sweep(null);
    this.warningRing.fill.scale.setScalar(0.1);
    this.warningRing.group.visible = true;

    this.ctx.audio.play('steam_burst', { position: this.position, pitch: 0.82, volume: 0.85 });
    this.ctx.hud.feed(isCloseStomp ? 'CAPTURED FRAME — JUMP THE IMPACT!' : 'CAPTURED FRAME — JUMPING TO NEW PAD', '#ffae33');
  }

  private updateJetJump(dt: number, target: { x: number; y: number; z: number }): void {
    this.attackClock += dt;
    const windup = 0.35;

    if (this.attackClock < windup) {
      this.kneelBlend = damp(this.kneelBlend, 0.45, 10, dt);
      this.warningRing.fill.scale.setScalar(0.1 + 0.2 * (this.attackClock / windup));
      return;
    }

    if (!this.jumpInAir) {
      this.jumpInAir = true;
      this.ctx.audio.play('titan_charge', { position: this.position, pitch: 1.12, volume: 0.9 });
      this.ctx.fx.dust(this.position, _up, 2.2);
      this.ctx.fx.smoke(this.position, 0xd8dce0, 2.4, 1.5);
    }

    this.jumpElapsed += dt;
    const t = clamp(this.jumpElapsed / this.jumpDuration);
    const x = THREE.MathUtils.lerp(this.jumpStart.x, this.jumpEnd.x, t);
    const z = THREE.MathUtils.lerp(this.jumpStart.z, this.jumpEnd.z, t);
    const baseY = THREE.MathUtils.lerp(this.jumpStart.y, this.jumpEnd.y, t);
    // Parabolic arc peaking cleanly over walls & roofs while staying under the 33 m sky ceiling.
    const apexExtra = this.jumpIsStomp ? 7.0 : Math.min(10.5, Math.max(6.5, 25 - Math.max(this.jumpStart.y, this.jumpEnd.y)));
    const arcY = 4 * apexExtra * t * (1 - t);
    this.position.set(x, baseY + arcY, z);

    this.warningRing.fill.scale.setScalar(0.3 + 0.7 * t);
    this.legYaw = dampAngle(this.legYaw, Math.atan2(-(this.jumpEnd.x - this.jumpStart.x), -(this.jumpEnd.z - this.jumpStart.z)), 6, dt);

    if (t >= 1) {
      this.position.copy(this.jumpEnd);
      this.currentPad = this.targetPad;
      this.jumpInAir = false;
      this.warningRing.group.visible = false;
      this.attack = 'none';
      this.applyStompImpact(this.position);
      this.hasLineOfFire = this.checkLineOfFireFrom(this.position, this.weaponElevationY, target);
    }
  }

  private applyStompImpact(at: THREE.Vector3): void {
    const stomp = CFG.weapons.stomp;
    const { audio, camera, fx, player } = this.ctx;
    fx.slam(at, 2.8);
    fx.dust(at, _up, 3.0);
    fx.chips(at, 0xd8c8a0, 20);
    fx.ring(_p.set(at.x, at.y + 0.15, at.z), _up, '#ffc46a', stomp.radius);
    audio.play('titan_stomp', { position: at, pitch: 0.84, volume: 1 });
    audio.play('explosion_debris', { position: at, volume: 0.72 });

    const players = this.ctx.coop?.world?.hostPlayers?.() ?? [player];
    let localHit = false;
    for (const p of players) {
      if (!p.alive) continue;
      const d = Math.hypot(p.position.x - at.x, p.position.z - at.z);
      const feet = p === player ? this.ctx.progression?.pilotedWalker?.feet ?? p.position : p.position;
      if (d <= stomp.radius && Math.abs(feet.y - at.y) <= 1.05 && this.clearImpactPath(at, feet, d)) {
        const falloff = clamp(1 - d / (stomp.radius + 2), 0.45, 1);
        const dmg = Math.min(MAX_FRAME_ATTACK_HIT, stomp.damage * falloff);
        p.takeDamage({ amount: dmg, from: at, type: 'crush', source: 'captured_frame_stomp' });
        _dir.set(p.position.x - at.x, 0.35, p.position.z - at.z).normalize().multiplyScalar(14);
        p.push(_dir);
        if (p === player) {
          localHit = true;
          camera.addTrauma(0.7);
        }
      }
    }
    if (!localHit) {
      const d = Math.hypot(player.position.x - at.x, player.position.z - at.z);
      if (d < 35) camera.addTrauma(0.32 * (1 - d / 35));
    }
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // Damage & Six Breakable Parts (`ExtraTarget`)
  // -------------------------------------------------------------------------------------------------------------------------

  shot(collider: RAPIER.Collider, point: THREE.Vector3, amount: number, source: string): boolean {
    const zone = this.byHandle.get(collider.handle);
    if (!zone) return false;
    if (!this.alive) return true;
    if (this.remoteMode) {
      this.ctx.fx.sparks(point, _up, 6, 0xffd080);
      this.ctx.audio.play('metal_clang', { position: point, pitch: 1.15, volume: 0.5 });
      this.ctx.hud.hitMarker(zone.id === 'canopy' && this.parts.canopy <= 0 ? 'armorThrough' : 'body');
      if (isHeavyOrdnance(source, amount)) this.markArmor(zone.id, point, source, amount, false);
      this.onRemoteHit?.(zone.id, point, amount, source);
      return true;
    }
    const heavy = isHeavyOrdnance(source, amount);
    this.applyHit(zone.id, amount, point, source, heavy);
    return true;
  }

  direct(collider: RAPIER.Collider, point: THREE.Vector3, amount: number, kind: ExplosionKind, source: string): boolean {
    const zone = this.byHandle.get(collider.handle);
    if (!zone) return false;
    if (!this.alive) return true;
    if (this.remoteMode) {
      this.ctx.fx.chips(point, 0xffaa40, 10);
      this.ctx.hud.hitMarker('armorThrough');
      this.markArmor(zone.id, point, source, amount, false);
      this.onRemoteHit?.(zone.id, point, amount, source, kind);
      return true;
    }
    this.applyHit(zone.id, amount, point, source, true);
    return true;
  }

  blast(center: THREE.Vector3, spec: ExplosionSpec): number {
    if (this.remoteMode) return 0;
    if (!this.alive || spec.team !== 'player') return 0;
    const def = EXPLOSIONS[spec.kind];
    // Find the closest zone to the blast center so rockets aimed at legs/arms/pod break parts cleanly.
    let closest = this.zones[0]!;
    let bestD = Infinity;
    for (const z of this.zones) {
      const d = Math.max(0, z.center.distanceTo(center) - 1.6);
      if (d < bestD) { bestD = d; closest = z; }
    }
    if (bestD > spec.radius) return 0;
    const falloff = 1 - (bestD / spec.radius) * (1 - def.edgeDamage);
    const raw = spec.instakill ? 9999 : spec.damage * falloff;
    this.applyHit(closest.id, raw, center, spec.source, true);
    return 1;
  }

  /** The hatches are open, or it is lining up the second pair. `missile_incoming` has called it already. */
  frameThreats(sink: ThreatSink): void {
    if (this.alive && this.attack === 'missiles') sink.add(this.paintTarget.center, false, true);
  }

  paintable(out: MissileTarget[]): void {
    if (this.alive) out.push(this.paintTarget);
  }

  frameBlow(at: THREE.Vector3, radius: number, damage: number, dir: THREE.Vector3 | null, source: string): number {
    if (!this.alive || source === 'frame_howitzer') return 0;
    const hullZ = this.zones[0]!;
    let zone: CapturedHitZoneId = 'hull';
    if (source === 'frame_bunker_charged' || source === 'frame_bunker_jab') {
      for (const z of this.zones) {
        if (z.id === 'hull' || (z.id !== 'canopy' && this.parts[z.id] <= 0)) continue;
        if (touchesPlate(z, at, 0.12, z.onLegs ? this.legYaw : this.torsoYaw)) {
          zone = z.id;
          break;
        }
      }
    }
    if (zone === 'hull' && hullZ.center.distanceTo(at) > radius + 2.8) return 0;
    // A low stomp can take the legs out. A kick catches the weapon-side coupling.
    if (source === 'frame_stomp' || source === 'frame_kick') {
      const right = (at.x - this.position.x) * Math.cos(this.torsoYaw) - (at.z - this.position.z) * Math.sin(this.torsoYaw) > 0;
      const limb = source === 'frame_stomp' ? (right ? 'rightLeg' : 'leftLeg') : (right ? 'rightArm' : 'leftArm');
      if (this.parts[limb] > 0) zone = limb;
    }
    this.applyHit(zone, damage, at, source || 'frame_melee', true, dir);
    return 1;
  }

  highlightMeshes(out: THREE.Object3D[]): void {
    if (!this.alive) return;
    if (this.ctx.progression?.pilotedWalker) {
      // Leave the armor legible through vehicle vision. Mark the exposed weak points.
      if (this.overlay.canopyGlass.visible) out.push(this.overlay.canopyGlass);
      if (this.overlay.hatchGlow.visible) out.push(this.overlay.hatchGlow);
      return;
    }
    for (const m of this.highlightList) out.push(m);
  }

  private markArmor(partId: CapturedHitZoneId, point: THREE.Vector3, source: string, force: number,
    threshold: boolean, dir?: THREE.Vector3 | null): void {
    const zone = this.byId.get(partId)!;
    const root = zone.onLegs ? this.body.legs
      : partId === 'leftArm' && this.parts.leftArm > 0 ? this.rack.gun('left', this.variant.leftArm).root
      : partId === 'rightArm' && this.parts.rightArm > 0 ? this.rack.gun('right', this.variant.rightArm).root
      : this.body.torso;
    const severity = this.impact.hit(root, zone.center, point, source, force, threshold, dir);
    this.flinch = Math.max(this.flinch, severity);
  }

  /**
   * Resolves a hit against `partId` using exact `BOSSES.capturedFrame` rules:
   * - `bossHit` clamps instakill values (`9999` -> `900`), then capped to `<= 5%` of max hull (`225` HP).
   * - Small-arms bullets damage `canopy`, `leftLeg`, and `rightLeg` at `0.25×` (`bulletShare`), glancing off heavy hull/arm/pod plates.
   * - Once `canopy` is cracked through (`parts.canopy <= 0`), hits on `canopy` strike W.O. Rook directly for `2×` hull damage (still capped at `<= 5%`).
   * - Breaking a part applies its immediate tactical consequence and emits `overtime:boss` (`state: 'part'`).
   * - Reaching `hull === 0` blows the canopy, awards `2,000` score, and starts Rook's climb-out — with NO slow motion!
   */
  applyHit(
    partId: CapturedHitZoneId,
    rawAmount: number,
    point: THREE.Vector3 = this.paintCenter,
    source = 'weapon',
    heavy = isHeavyOrdnance(source, rawAmount),
    dir?: THREE.Vector3 | null,
  ): { hullDealt: number; partDealt: number; broke: FramePart | null; pilotCrit: boolean; bounced: boolean; hullDestroyed: boolean } {
    if (!this.alive || rawAmount <= 0) {
      return { hullDealt: 0, partDealt: 0, broke: null, pilotCrit: false, bounced: false, hullDestroyed: false };
    }
    if (this.remoteMode) {
      if (heavy) this.markArmor(partId, point, source, rawAmount, false, dir);
      this.onRemoteHit?.(partId, point, rawAmount, source, heavy ? 'rocket' : undefined);
      return { hullDealt: 0, partDealt: 0, broke: null, pilotCrit: false, bounced: false, hullDestroyed: false };
    }

    const { audio, fx, hud } = this.ctx;
    // Clamp instakill weapons through `bossHit` first.
    const clampedBase = bossHit(true, rawAmount);

    // Small arms only penetrate canopy (and exposed pilot) + leg joints at 25% (`bulletShare`); heavy plates bounce them.
    const isBulletWeakspot = partId === 'canopy' || partId === 'leftLeg' || partId === 'rightLeg';
    if (!heavy && !isBulletWeakspot) {
      fx.sparks(point, _up, 6, 0xffd080);
      audio.play('metal_clang', { position: point, pitch: 1.3, volume: 0.45 });
      return { hullDealt: 0, partDealt: 0, broke: null, pilotCrit: false, bounced: true, hullDestroyed: false };
    }

    const exposedPilot = partId === 'canopy' && this.parts.canopy <= 0;
    const share = (heavy || exposedPilot) ? 1 : CFG.bulletShare;
    // Infantry-tuned boss health would otherwise disappear in one Vulcan burst.
    // Separate the force of a round from the portion that penetrates the plate.
    const impact = clampedBase * share;
    const pressure = frameImpact(source, impact);
    const penetration = capturedPlateShare(source);
    const effective = impact * penetration;

    let broke: FramePart | null = null;
    let partDealt = 0;
    let pilotCrit = false;

    if (partId === 'canopy') {
      if (this.parts.canopy > 0) {
        const beforeStage = this.canopyStage;
        partDealt = Math.min(this.parts.canopy, Math.min(effective, MAX_HULL_HIT));
        this.parts.canopy = Math.max(0, this.parts.canopy - partDealt);
        const afterStage = this.canopyStage;
        if (afterStage > beforeStage) {
          this.radio?.({ canopyCrack: true, [`canopyStage${afterStage}`]: true }, true);
          audio.play('glass_break', { position: point, pitch: 0.95, volume: 0.85 });
          fx.chips(point, 0xa8d8ee, 14);
        }
        if (this.parts.canopy <= 0) {
          broke = 'canopy';
          this.overlay.canopyGlass.visible = false;
          hud.feed('CAPTURED FRAME — CANOPY SHATTERED! PILOT EXPOSED (2×)', '#ffc14a');
          this.onBossEvent?.('part', 'canopy');
        }
      } else {
        // Canopy already cracked through -> direct hit on W.O. Rook deals 2× hull damage!
        pilotCrit = true;
      }
    } else if (partId !== 'hull') {
      if (this.parts[partId] > 0) {
        partDealt = Math.min(this.parts[partId], Math.min(effective, MAX_HULL_HIT));
        this.parts[partId] = Math.max(0, this.parts[partId] - partDealt);
        if (this.parts[partId] <= 0) {
          broke = partId;
          this.onPartBroken(partId, point);
        }
      }
    }

    // Apply hull damage with pilot 2× multiplier, strictly capped at <= 5% of max hull (225 HP)!
    const open = this.balance.stagger > 0;
    // Piercing an exposed cockpit and breaking stance are alternatives, never multiplicative.
    const armor = pressure && !open && !pilotCrit
      ? (partId === 'hull' ? 0.32 : 0.5) : 1;
    const rawHull = effective * (pilotCrit ? CFG.pilotHitHull : open ? 1.55 : armor);
    const hullDealt = Math.min(this.hull, Math.min(MAX_HULL_HIT, rawHull));
    const before = this.hull;
    this.hull = Math.max(0, this.hull - hullDealt);
    if (this.hull > 0) {
      const threshold = Math.ceil(before * 3 / this.maxHull) > Math.ceil(this.hull * 3 / this.maxHull);
      this.markArmor(partId, point, source, impact, threshold, dir);
    }
    const hullDestroyed = this.hull <= 0;

    fx.chips(point, pilotCrit ? 0xff3b28 : 0xffaa40, pilotCrit ? 14 : 8);
    hud.hitMarker(hullDestroyed ? 'kill' : pilotCrit || broke ? 'armorThrough' : 'body');
    audio.play(hullDestroyed ? 'plate_destroyed' : pilotCrit ? 'armour_through' : 'hit_marker', { pitch: pilotCrit ? 1.2 : 0.95 });

    if (hullDestroyed) {
      this.onHullDestroyed();
    } else if (pressure > 0) {
      this.flinch = Math.max(this.flinch, Math.min(1, pressure * 2));
      this.recoilSide = (point.x - this.position.x) * Math.cos(this.torsoYaw)
        - (point.z - this.position.z) * Math.sin(this.torsoYaw) > 0 ? 1 : -1;
      if (this.balance.hit(pressure * (penetration < 1 ? 0.55 : 1), this.attack === 'stomp')) {
        if (this.attack === 'rotary') this.rotaryCooldown = 1.4;
        if (this.attack === 'cannon') this.cannonCooldown = 1.8;
        if (this.attack === 'missiles') this.missileCooldown = 3;
        this.attack = 'none';
        this.boost = 0;
        this.warningRing.group.visible = false;
        this.overlay.hatchGlow.visible = false;
        audio.play('frame_breaker', { position: this.position, pitch: 0.82 });
        fx.sparks(this.paintCenter, _up, 26, '#ffbc65');
        hud.floatText(this.paintCenter, 'STAGGERED', '#ffcd74');
      }
    }

    return { hullDealt, partDealt, broke, pilotCrit, bounced: false, hullDestroyed };
  }

  private onPartBroken(part: FramePart, point: THREE.Vector3): void {
    const { audio, fx, hud } = this.ctx;
    fx.explosion(point, { radius: 3.0, kind: 'rocket', scale: 0.95 });
    fx.sparks(point, _up, 24, 0xffaa38);
    audio.play('plate_destroyed', { position: point, pitch: 0.9, volume: 0.95 });

    switch (part) {
      case 'missilePod':
        if (this.attack === 'missiles') this.attack = 'none';
        this.overlay.hatchGlow.visible = false;
        hud.feed('CAPTURED FRAME — MISSILE POD DESTROYED', '#ffc14a');
        break;
      case 'leftArm':
        if (this.attack === 'rotary') this.attack = 'none';
        this.wreckage.arm(this.rack.gun('left', this.variant.leftArm).root, -1, this.torsoYaw);
        this.rack.gun('left', this.variant.leftArm).hide();
        hud.feed('CAPTURED FRAME — LEFT ARM DISARMED', '#ffc14a');
        break;
      case 'rightArm':
        if (this.attack === 'cannon') this.attack = 'none';
        this.wreckage.arm(this.rack.gun('right', this.variant.rightArm).root, 1, this.torsoYaw);
        this.rack.gun('right', this.variant.rightArm).hide();
        hud.feed('CAPTURED FRAME — RIGHT ARM DISARMED', '#ffc14a');
        break;
      case 'leftLeg':
      case 'rightLeg':
        this.radio?.({ partLeg: true, partBreak: true, [this.brokenLegs === 1 ? 'brokenLeg1' : 'brokenLeg2']: true }, true);
        if (this.brokenLegs >= 2) {
          this.kneeling = true;
          hud.feed('CAPTURED FRAME — BOTH LEGS CRIPPLED · IMMOBILISED', '#ffc14a');
        } else {
          hud.feed('CAPTURED FRAME — LEG CRIPPLED · JUMP JETS OFFLINE', '#ffc14a');
        }
        break;
      case 'canopy':
        break;
    }
    if (this.attack === 'sweep' && this.parts.leftArm <= 0 && this.parts.rightArm <= 0) {
      this.warningRing.group.visible = false;
      this.attack = 'none';
    }
    this.onBossEvent?.('part', part);
  }

  /** At hull 0: blows canopy off, awards 2,000 score, NO slow motion, starts W.O. Rook climb-out (<= 2.0 s). */
  private onHullDestroyed(): void {
    const { audio, camera, fx, hud, progression, render } = this.ctx;
    this.stopJetLoop();
    this.hull = 0;
    this.attack = 'none';
    this.jumpInAir = false;
    this.warningRing.group.visible = false;
    this.overlay.hatchGlow.visible = false;
    if (this.currentPad) clampToPad(this.position, this.currentPad, PAD_INNER_MARGIN);

    const cockpitWorld = this.body.place(FRAME_PLACES.eye, _p);
    fx.explosion(cockpitWorld, { radius: 7.0, kind: 'rocket', scale: 1.75 });
    fx.chips(cockpitWorld, 0xff9430, 42);
    fx.embers(cockpitWorld, 36, 4.2);
    render.lights.flash(cockpitWorld, 0xffa040, 28, 54, 0.55);
    audio.play('veh_destroyed', { position: this.position, volume: 1 });
    audio.play('plate_destroyed', { position: cockpitWorld, pitch: 0.85, volume: 1 });
    camera.addTrauma(0.8);

    // Award 2,000 for the Frame itself (Rook's 1,000 kill / 2,000 capture is awarded when she ends).
    progression.award(CFG.score, 'CAPTURED FRAME', cockpitWorld);
    hud.feed('CAPTURED FRAME DISABLED — W.O. ROOK CLIMBING OUT!', '#ffc14a');

    this.breakApart();
    // Blow canopy off & hide seated pilot dummy as Rook climbs out.
    this.canopyBlown = true;
    this.canopyBlowElapsed = 0;
    this.canopyFlyVel.set(rand(-1.2, 1.2), 7.5, -5.8);
    this.overlay.canopyGlass.visible = false;
    this.overlay.seatedRook.visible = false;
    this.parkColliders();

    this.phase = 'climbingOut';
    this.climbOutLeft = ROOK_CLIMB_OUT_S;
    this.hudUnmark?.();
    this.hudUnmark = null;
    this.onBossEvent?.('pilotOut', null);
  }

  private breakApart(): void {
    this.balance.reset();
    this.flinch = this.boost = 0;
    this.wreckage.dent(this.body.torso, this.paintCenter, 1);
    this.wreckage.burst(this.position, this.body.finish.plate, this.body.finish.accent);
    if (this.parts.leftArm > 0) this.wreckage.arm(this.rack.gun('left', this.variant.leftArm).root, -1, this.torsoYaw);
    if (this.parts.rightArm > 0) this.wreckage.arm(this.rack.gun('right', this.variant.rightArm).root, 1, this.torsoYaw);
  }

  private completeRookClimbOut(): void {
    this.phase = 'pilotOnFoot';
    // Place Rook on navigable ground just ahead of the kneeling wreck.
    const fwdX = -Math.sin(this.torsoYaw);
    const fwdZ = -Math.cos(this.torsoYaw);
    const spawnPos = new THREE.Vector3(
      this.position.x + fwdX * 2.4,
      this.position.y,
      this.position.z + fwdZ * 2.4,
    );
    const ground = this.ctx.world?.nav?.groundHeight?.(spawnPos.x, spawnPos.y + 1.5, spawnPos.z);
    if (typeof ground === 'number' && !Number.isNaN(ground)) spawnPos.y = ground;

    const rook = this.onRookSpawn?.(this, spawnPos) ?? null;
    this.rookEnemy = rook;
    if (rook) {
      this.rookSoldier = soldierOf(rook) ?? null;
      this.ctx.hud.feed('W.O. ROOK ON FOOT — KILL OR CAPTURE!', '#ffae33');
    } else {
      // Fallback if enemy manager could not spawn (e.g. cap reached in a degenerate test).
      this.phase = 'defeated';
    }
  }

  // -------------------------------------------------------------------------------------------------------------------------
  // LOF, Target Picking, Visual Sync, & Net/HUD Snapshots
  // -------------------------------------------------------------------------------------------------------------------------

  private pickTargetPlayer(): { x: number; y: number; z: number; vx: number; vy: number; vz: number; alive: boolean } {
    const coopPlayers = this.ctx.coop?.world?.hostPlayers?.();
    if (coopPlayers && coopPlayers.length > 0) {
      let best = coopPlayers[0]!;
      let bestD = Infinity;
      for (const p of coopPlayers) {
        if (!p.alive) continue;
        const d = Math.hypot(p.position.x - this.position.x, p.position.z - this.position.z);
        if (d < bestD) { bestD = d; best = p; }
      }
      return {
        x: best.position.x, y: best.position.y, z: best.position.z,
        vx: best.velocity?.x ?? 0, vy: best.velocity?.y ?? 0, vz: best.velocity?.z ?? 0,
        alive: best.alive,
      };
    }
    const p = this.ctx.player;
    const velocity = this.ctx.progression?.pilotedWalker?.velocity ?? p.velocity;
    return {
      x: p.position.x, y: p.position.y, z: p.position.z,
      vx: velocity?.x ?? 0, vy: velocity?.y ?? 0, vz: velocity?.z ?? 0,
      alive: p.alive,
    };
  }

  /** Line of fire check from `(from.x, weaponY, from.z)` to `target`: uses physics raycast + map overwatch geometry. */
  checkLineOfFireFrom(from: Point, weaponY: number, target: Point): boolean {
    const ty = target.y + 1.35;
    _p.set(from.x, weaponY, from.z);
    _p2.set(target.x, ty, target.z);
    const dist = _p.distanceTo(_p2);
    if (dist < 0.5) return true;
    _dir.subVectors(_p2, _p).multiplyScalar(1 / dist);

    const phys = this.ctx.physics;
    if (phys && typeof phys.raycastInto === 'function') {
      const blocked = phys.raycastInto(_p, _dir, Math.max(0.1, dist - 0.5), CG.World, _rayHit);
      if (!blocked) return true;
      // The shoulder-height ray can start inside our own hull. Still respect the wall beyond it.
      if (_rayHit.collider && this.byHandle.has(_rayHit.collider.handle)
          && !phys.raycast(_p, _dir, dist - 0.5, CG.World, c => !this.byHandle.has(c.handle))) return true;
    } else if (phys && typeof phys.raycast === 'function') {
      const hit = phys.raycast(_p, _dir, Math.max(0.1, dist - 0.5), CG.World);
      if (!hit) return true;
    }

    // Analytic fallback for Kill House over-wall & Office window/skylight geometry.
    if (this.mapId === 'killhouse') return hasKillHouseOverwatchLOF(from, weaponY, target, ty);
    if (this.mapId === 'office') return hasOfficeGeometricLOF(from, weaponY, target, ty);
    return false;
  }

  private armMuzzleWorld(right: boolean, out: THREE.Vector3): THREE.Vector3 {
    const gun = this.rack.gun(right ? 'right' : 'left', right ? this.variant.rightArm : this.variant.leftArm);
    return gun.muzzle(out);
  }

  private syncVisuals(dt: number, jetsBurning = false): void {
    const burning = jetsBurning || this.jumpInAir || this.boost > 0;
    const open = this.balance.open;
    const buckle = Math.min(1, (1 - open) * 5, open * 3);
    const jolt = this.flinch;
    const stage = this.canopyStage;
    this.body.setPoseState(this.kneelBlend, this.collapseBlend, stage, this.limpSide, this.parts.missilePod <= 0);
    this.body.pose(
      this.position,
      this.legYaw,
      this.torsoYaw,
      this.stride,
      this.phase === 'active' && !open && !this.jumpInAir && this.speedScale > 0 ? 0.65 : 0,
      this.impact.lift - 0.68 * buckle,
      this.recoilSide * (jolt * 0.13 + buckle * 0.24),
      false,
      _eye,
      { dt, jets: burning, charging: this.boost > 0, dashDirX: this.strafeDir, cracks: stage, parked: this.phase === 'climbingOut' || this.phase === 'pilotOnFoot' },
    );
    this.body.torso.rotation.x += buckle * 0.24 - jolt * 0.2;
    this.body.torso.rotation.z += this.recoilSide * (jolt * 0.14 + buckle * 0.21);
    // Keep StandIn's opaque visor bar hidden so our transparent canopy & seated W.O. Rook read clearly.
    for (const v of this.standInVisors) v.visible = false;

    // Sync exterior canopy crack stages (visible from outside on glass until shattered at stage 3).
    if (!this.canopyBreached) {
      for (let i = 0; i < this.overlay.cracks.length; i++) {
        this.overlay.cracks[i]!.visible = i < stage;
      }
    } else {
      for (const c of this.overlay.cracks) c.visible = false;
    }

    // Animate 4 missile pod hatches smoothly.
    const wantHatch = this.attack === 'missiles' && this.parts.missilePod > 0 ? 1 : 0;
    this.hatchOpenBlend = damp(this.hatchOpenBlend, wantHatch, 14, dt || 1 / 60);
    for (let i = 0; i < this.overlay.missileHatches.length; i++) {
      const h = this.overlay.missileHatches[i]!;
      const top = i < 2;
      h.rotation.x = (top ? 1 : -1) * this.hatchOpenBlend * 1.35;
    }

    // Pose surviving arm guns on StandIn torso hardpoints.
    const target = this.pickTargetPlayer();
    const leftGun = this.rack.gun('left', this.variant.leftArm);
    const rightGun = this.rack.gun('right', this.variant.rightArm);
    const arms: readonly (readonly [boolean, typeof leftGun, readonly [number, number, number]])[] = [
      [this.parts.leftArm > 0, leftGun, this.body.places.leftArm],
      [this.parts.rightArm > 0, rightGun, this.body.places.rightArm],
    ];
    for (const [intact, gun, local] of arms) {
      if (!intact || this.canopyBlown) {
        gun.hide();
        continue;
      }
      this.body.place(local, _p);
      const pitch = this.phase === 'active'
        ? clamp(Math.atan2((target.y + 1.2) - _p.y, Math.max(2, Math.hypot(target.x - _p.x, target.z - _p.z))), -0.65, 0.45)
        : -0.4;
      if (this.attack === 'sweep') {
        // Pull back, cross the marked sector at impact, then ease the arms back to guard.
        const t = this.attackClock - ARM_SWEEP_TELL;
        const draw = clamp(this.attackClock / 0.35);
        const arc = Math.sin(clamp(t / 0.16, -1, 1) * Math.PI / 2) * draw * clamp((0.35 - t) / 0.19);
        gun.point(_p, this.torsoYaw + arc * SWEEP_HALF_ARC, pitch - 0.36 * draw, dt || 1 / 60);
      } else gun.point(_p, this.torsoYaw, pitch - 0.84 * buckle + 0.28 * jolt, dt || 1 / 60);
    }

    if (this.cabinLight !== undefined) {
      this.ctx.render.lights.setFixtureIntensity?.(this.cabinLight, CABIN_LIGHT.intensity, this.body.place(CABIN_LIGHT_AT, _p));
    }

    this.paintCenter.set(this.position.x, this.position.y + 4.0 + this.impact.lift - this.kneelBlend * 1.2 - 0.68 * buckle, this.position.z);
  }

  private syncColliders(): void {
    if (!this.alive) {
      this.parkColliders();
      return;
    }
    for (const z of this.zones) {
      const yaw = z.onLegs ? this.legYaw : this.torsoYaw;
      const yOffset = z.onLegs ? 0 : this.paintCenter.y - this.position.y - 4 - this.kneelBlend * 0.15;
      _q.setFromAxisAngle(_up, yaw);
      z.center.set(z.local[0], z.local[1] + yOffset, z.local[2]).applyAxisAngle(_up, yaw).add(this.position);
      z.collider.setTranslation(z.center);
      z.collider.setRotation(_q);
    }
  }

  private parkColliders(): void {
    _p.set(0, -1000, 0);
    for (const z of this.zones) z.collider.setTranslation(_p);
  }

  private emitBrokenPartSmoke(dt: number): void {
    this.smokeIn -= dt;
    if (this.smokeIn > 0) return;
    this.smokeIn = 0.28;
    for (const part of FRAME_PARTS) {
      if (this.parts[part] > 0) continue;
      const z = this.zones.find(k => k.id === part);
      if (z) this.ctx.fx.smoke(z.center, 0x26282a, 1.0, 1.2);
    }
  }

  private emitWreckSmoke(dt: number, rate: number): void {
    this.smokeIn -= dt;
    if (this.smokeIn > 0) return;
    this.smokeIn = rate;
    this.body.place(FRAME_PLACES.eye, _p);
    this.ctx.fx.smoke(_p, 0x1d1c1a, 2.2, 2.6);
    if (this.roll() < 0.35) this.ctx.fx.embers(_p, 5, 1.4);
  }

  private stopJetLoop(): void {
    this.jetLoop?.stop(0.15);
    this.jetLoop = null;
  }

  /** HUD boss bar snapshot (hull + 6 part pips while Frame fights; compact Rook bar once on foot). */
  hudState(): OvertimeBossHud | null {
    if (this.phase === 'arriving' || this.phase === 'active') {
      const pips: OvertimeBossPip[] = FRAME_PARTS.map(part => {
        const health = this.parts[part];
        const maxHealth = CFG.parts[part];
        const broken = health <= 0;
        const stage = part === 'canopy' && !broken && this.canopyStage > 0 ? `${this.canopyStage}/${CFG.canopyStages}` : undefined;
        return { id: part, label: PART_PIP_LABELS[part], health, maxHealth, broken, stage };
      });
      return {
        id: `capturedFrame:${this.ordinal}:${this.slotIndex}`,
        name: this.variant.callsign,
        health: Math.ceil(this.hull),
        maxHealth: this.maxHull,
        compact: false,
        pips,
      };
    }
    if (this.phase === 'climbingOut' || this.phase === 'pilotOnFoot') {
      if (this.remoteMode) {
        let hp = Math.ceil(this.remoteRookHp);
        if (this.phase === 'pilotOnFoot' && this.remoteRookUid > 0) {
          const rep = (this.ctx.coop?.world as { replicas?: Map<number, { enemy?: Enemy }> } | undefined)?.replicas?.get(this.remoteRookUid)?.enemy;
          if (rep) {
            if (!rep.alive) return null;
            hp = Math.ceil(rep.health);
          }
        }
        return {
          id: `capturedFrame:rook:${this.ordinal}:${this.slotIndex}`,
          name: 'W.O. ROOK',
          health: Math.max(0, hp),
          maxHealth: CFG.pilot.health,
          compact: true,
          pips: [],
        };
      }
      if (this.phase === 'climbingOut' || this.rookEnemy?.alive) {
        const hp = this.rookEnemy ? Math.ceil(this.rookEnemy.health) : CFG.pilot.health;
        return {
          id: `capturedFrame:rook:${this.ordinal}:${this.slotIndex}`,
          name: 'W.O. ROOK',
          health: hp,
          maxHealth: CFG.pilot.health,
          compact: true,
          pips: [],
        };
      }
    }
    return null;
  }

  /** Compact Stage 4N host-to-guest wire snapshot for this Frame. */
  getWireSnapshot(id: number): RemoteFrameState {
    const r = this.warningRing.group.visible
      ? [
          Math.round(this.warningRing.group.position.x * 100) / 100,
          Math.round(this.warningRing.group.position.y * 100) / 100,
          Math.round(this.warningRing.group.position.z * 100) / 100,
          Math.round(this.warningRing.fill.scale.x * 100) / 100,
        ] as [number, number, number, number]
      : undefined;
    return {
      id,
      ordinal: this.ordinal,
      slotIndex: this.slotIndex,
      phase: this.phase,
      pos: [
        Math.round(this.position.x * 100) / 100,
        Math.round(this.position.y * 100) / 100,
        Math.round(this.position.z * 100) / 100,
      ],
      legYaw: Math.round(this.legYaw * 1000) / 1000,
      torsoYaw: Math.round(this.torsoYaw * 1000) / 1000,
      hull: Math.ceil(this.hull),
      parts: [
        Math.ceil(this.parts.missilePod),
        Math.ceil(this.parts.leftArm),
        Math.ceil(this.parts.rightArm),
        Math.ceil(this.parts.leftLeg),
        Math.ceil(this.parts.rightLeg),
        Math.ceil(this.parts.canopy),
      ],
      attack: this.attack,
      ...(this.balance.strain ? { strain: this.balance.strain } : {}),
      ...(this.balance.stagger ? { stagger: this.balance.stagger } : {}),
      ...(this.boost ? { boost: this.boost } : {}),
      ...(this.attack === 'sweep' ? { sweepClock: Math.round(this.attackClock * 100) / 100, sweepYaw: this.sweepYaw } : {}),
      kneeling: this.kneeling,
      jumpInAir: this.jumpInAir,
      hatchOpen: Math.round(this.hatchOpenBlend * 100) / 100,
      rookUid: this.rookEnemy?.uid ?? 0,
      rookHp: this.rookEnemy?.alive ? Math.ceil(this.rookEnemy.health) : undefined,
      ...(r ? { ring: r } : {}),
    };
  }

  /** Co-op guest: applies a host `otframe` state snapshot and mirrors part breaks / canopy blow FX cleanly. */
  applyRemoteState(s: RemoteFrameState): void {
    const prevPhase = this.phase;
    const prevParts: Record<FramePart, number> = { ...this.parts };
    const prevCanopyStage = this.canopyStage;

    this.netTargetPos.set(s.pos[0], s.pos[1], s.pos[2]);
    this.netTargetLegYaw = s.legYaw;
    this.netTargetTorsoYaw = s.torsoYaw;
    if (!this.netSynced || this.position.distanceTo(this.netTargetPos) > 14) {
      this.position.copy(this.netTargetPos);
      this.legYaw = s.legYaw;
      this.torsoYaw = s.torsoYaw;
      this.netSynced = true;
    }

    this.phase = s.phase;
    this.hull = clamp(s.hull, 0, this.maxHull);
    for (let i = 0; i < FRAME_PARTS.length; i++) {
      const key = FRAME_PARTS[i]!;
      this.parts[key] = clamp(s.parts[i] ?? 0, 0, CFG.parts[key]);
    }
    this.attack = s.attack;
    this.balance.strain = clamp(s.strain ?? 0);
    this.balance.stagger = clamp(s.stagger ?? 0, 0, this.balance.duration);
    this.boost = clamp(s.boost ?? 0, 0, 0.36);
    this.attackClock = s.sweepClock ?? 0;
    this.kneeling = s.kneeling;
    this.jumpInAir = s.jumpInAir;
    this.hatchOpenBlend = clamp(s.hatchOpen, 0, 1);
    this.overlay.hatchGlow.visible = this.hatchOpenBlend > 0.1 && this.parts.missilePod > 0;
    this.remoteRookUid = s.rookUid;
    if (typeof s.rookHp === 'number' && Number.isFinite(s.rookHp)) this.remoteRookHp = s.rookHp;

    if (s.ring) {
      this.warningRing.group.position.set(s.ring[0], s.ring[1], s.ring[2]);
      this.warningRing.sweep(s.attack === 'sweep' ? s.sweepYaw ?? s.torsoYaw : null);
      this.warningRing.fill.scale.setScalar(clamp(s.ring[3], 0.05, 1));
      this.warningRing.group.visible = true;
    } else {
      this.warningRing.group.visible = false;
    }

    // Mirror HUD follow marker while Frame is active/arriving
    if ((this.phase === 'arriving' || this.phase === 'active') && !this.hudUnmark) {
      this.hudUnmark = this.ctx.hud.follow(this.paintCenter, this.variant.callsign, '#ff7828', false, false, 'mech');
    } else if (this.phase !== 'arriving' && this.phase !== 'active' && this.hudUnmark) {
      this.hudUnmark();
      this.hudUnmark = null;
    }

    // Mirror canopy cracking & shattering
    if (this.canopyStage > prevCanopyStage && prevPhase !== 'idle') {
      const cockpitWorld = this.body.place(FRAME_PLACES.eye, _p);
      this.ctx.audio.play('glass_break', { position: cockpitWorld, pitch: 0.95, volume: 0.85 });
      this.ctx.fx.chips(cockpitWorld, 0xa8d8ee, 14);
    }
    this.overlay.canopyGlass.visible = this.parts.canopy > 0 && !this.canopyBlown;

    // Mirror part breaks within 1 tick of host breaking them
    for (const part of FRAME_PARTS) {
      if (prevParts[part] > 0 && this.parts[part] <= 0 && prevPhase !== 'idle') {
        const z = this.zones.find(zone => zone.id === part);
        const pt = z ? z.center : this.paintCenter;
        if (part === 'canopy') {
          this.ctx.hud.feed('CAPTURED FRAME — CANOPY SHATTERED! PILOT EXPOSED (2×)', '#ffc14a');
        } else {
          this.onPartBroken(part, pt);
        }
      }
    }
    if (this.parts.leftArm <= 0) this.rack.gun('left', this.variant.leftArm).hide();
    if (this.parts.rightArm <= 0) this.rack.gun('right', this.variant.rightArm).hide();

    // Mirror canopy blow & wreck collapse when hull reaches 0
    if ((this.phase === 'climbingOut' || this.phase === 'pilotOnFoot' || this.phase === 'defeated') && !this.canopyBlown) {
      this.canopyBlown = true;
      this.canopyBlowElapsed = 0;
      this.canopyFlyVel.set(0.4, 7.5, -5.8);
      this.overlay.canopyGlass.visible = false;
      this.overlay.seatedRook.visible = false;
      this.parkColliders();
      if (prevPhase === 'active') {
        this.breakApart();
        const cockpitWorld = this.body.place(FRAME_PLACES.eye, _p);
        this.ctx.fx.explosion(cockpitWorld, { radius: 7.0, kind: 'rocket', scale: 1.75 });
        this.ctx.fx.chips(cockpitWorld, 0xff9430, 36);
        this.ctx.audio.play('veh_destroyed', { position: this.position, volume: 1 });
        this.ctx.hud.feed('CAPTURED FRAME DISABLED — W.O. ROOK CLIMBING OUT!', '#ffc14a');
      }
    }

    this.syncVisuals(0);
    if (this.phase === 'active' || this.phase === 'arriving') this.syncColliders();
    else this.parkColliders();
  }

  /** Co-op guest: smooth interpolation and visual FX update each frame. */
  animateRemote(dt: number): void {
    if (!this.remoteMode || !this.netSynced || this.phase === 'idle') return;
    this.wreckage.update(dt);
    // Guest hits leave local scuffs. Only the host snapshot moves the chassis.
    this.impact.step(this.position, dt, true);
    this.flinch *= Math.exp(-11 * dt);
    if (this.attack === 'sweep') this.attackClock += dt;
    const rate = 18;
    const dist = this.position.distanceTo(this.netTargetPos);
    if (dist > 14) {
      this.position.copy(this.netTargetPos);
    } else if (dist > 0.001) {
      this.position.x = damp(this.position.x, this.netTargetPos.x, rate, dt);
      this.position.y = damp(this.position.y, this.netTargetPos.y, rate, dt);
      this.position.z = damp(this.position.z, this.netTargetPos.z, rate, dt);
    }
    this.legYaw = dampAngle(this.legYaw, this.netTargetLegYaw, rate, dt);
    this.torsoYaw = dampAngle(this.torsoYaw, this.netTargetTorsoYaw, rate, dt);

    if (this.canopyBlown && this.canopyBlowElapsed < 1.5) {
      this.canopyBlowElapsed += dt;
      this.overlay.canopyFrame.position.addScaledVector(this.canopyFlyVel, dt);
      this.canopyFlyVel.y -= 14 * dt;
      this.overlay.canopyFrame.rotation.x -= 2.4 * dt;
      this.overlay.canopyFrame.rotation.z += 1.6 * dt;
      if (this.canopyBlowElapsed >= 1.5) this.overlay.canopyFrame.visible = false;
    }

    if (this.phase === 'climbingOut' || this.phase === 'pilotOnFoot' || this.phase === 'defeated') {
      this.collapseBlend = damp(this.collapseBlend, 1, 2.2, dt);
      this.emitWreckSmoke(dt, this.phase === 'defeated' ? 0.5 : 0.22);
    } else if (this.hull < this.maxHull * 0.45) {
      this.emitWreckSmoke(dt, 0.35);
    }
    this.syncVisuals(dt);
    if (this.phase === 'active' || this.phase === 'arriving') this.syncColliders();
    else this.parkColliders();
  }

  /** Wire snapshot matching `NetBoss` in `plan.ts` (for Stage 4N co-op sync). */
  netState(): Extract<NetBoss, { kind: 'capturedFrame' }> {
    const pose = this.jumpInAir ? 'jet'
      : this.attack === 'stomp' ? 'stomp'
      : (this.kneeling || this.brokenLegs >= 2 || this.collapseBlend > 0.3) ? 'kneel'
      : this.speedScale > 0 && this.phase === 'active' ? 'walk'
      : 'stand';
    const weapon: FrameWeapon | null = this.attack === 'rotary' ? 'rotary'
      : this.attack === 'cannon' ? 'cannon'
      : this.attack === 'missiles' ? 'missiles'
      : this.attack === 'stomp' ? 'stomp'
      : null;
    return {
      kind: 'capturedFrame',
      ordinal: this.ordinal,
      hull: Math.ceil(this.hull),
      parts: FRAME_PARTS.map(p => Math.ceil(this.parts[p])),
      canopyStage: this.canopyStage,
      at: { x: this.position.x, y: this.position.y, z: this.position.z },
      yaw: this.legYaw,
      torsoYaw: this.torsoYaw,
      pose,
      weapon,
      pilotOut: this.phase === 'climbingOut' || this.phase === 'pilotOnFoot' || this.phase === 'defeated',
    };
  }

  /** Force pose helpers for visual review scripts (non-destructive). */
  setPreviewPose(opts: { kneel?: number; cracks?: number; hatchesOpen?: boolean; blowCanopy?: boolean }): void {
    if (opts.kneel !== undefined) {
      this.kneeling = opts.kneel > 0.5;
      this.kneelBlend = clamp(opts.kneel);
    }
    if (opts.cracks !== undefined) {
      const stage = clamp(opts.cracks, 0, 3);
      this.parts.canopy = stage >= 3 ? 0 : CFG.parts.canopy - stage * 300;
      this.overlay.canopyGlass.visible = stage < 3;
    }
    if (opts.hatchesOpen !== undefined) {
      this.attack = opts.hatchesOpen ? 'missiles' : 'none';
      this.hatchOpenBlend = opts.hatchesOpen ? 1 : 0;
      this.overlay.hatchGlow.visible = opts.hatchesOpen;
    }
    if (opts.blowCanopy) {
      this.hull = 0;
      this.onHullDestroyed();
    }
    this.syncVisuals(0.016);
    this.syncColliders();
  }

  dispose(): void {
    this.impact.clear();
    this.wreckage.clear();
    this.stopJetLoop();
    this.vehicles?.removeExtra(this);
    this.hudUnmark?.();
    this.hudUnmark = null;
    for (const z of this.zones) this.ctx.physics.world.removeCollider(z.collider, true);
    this.body.hide();
    this.body.cockpit.removeFromParent();
    this.body.torso.removeFromParent();
    this.body.legs.removeFromParent();
    this.rack.hideAll();
    this.overlay.dispose();
    if (this.cabinLight !== undefined) this.ctx.render.lights.removeFixture?.(this.cabinLight);
    this.warningRing.dispose();
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// CapturedFrameController — Manages round 18/30/42+ spawning, W.O. Rook foot phase, payouts, slow-mo, & Lab spawns
// ---------------------------------------------------------------------------------------------------------------------------

/**
 * Triggers boss-death slow motion ONLY when W.O. Rook is killed or captured (never at mech hull 0).
 * Respects co-op's team slow-motion notice path (`no unannounced co-op slow-mo`).
 */
export function triggerRookEndSlowMo(ctx: Ctx, how: 'dead' | 'captured', rookUid = 0): boolean {
  // Co-op guests NEVER start local slow motion; they wait for the host's announced `slowstate`.
  if (isGuest(ctx)) return false;
  // In co-op hosting, ONLY push `bossDeath` when the co-op slow-motion notice gate is active so every screen gets the notice naming who did it!
  const coopWorld = ctx.coop?.world as {
    canSlowBoss?(): boolean;
    killerSlot?(uid: number): number;
    captorSlot?(uid: number): number;
    noteBossSlow?(slot: number, label: string): void;
  } | undefined;
  if (coopWorld) {
    if (!ctx.time.gate || (coopWorld.canSlowBoss && !coopWorld.canSlowBoss())) return false;
    const rawSlot = how === 'captured'
      ? (coopWorld.captorSlot?.(rookUid) ?? -1)
      : (coopWorld.killerSlot?.(rookUid) ?? -1);
    const slot = rawSlot >= 0 ? rawSlot : 0;
    coopWorld.noteBossSlow?.(slot, how === 'captured' ? 'captured:W.O. ROOK' : 'W.O. ROOK');
  }

  ctx.audio.play('boss_death');
  ctx.time.hitStop?.(0.14, 0.03);
  ctx.time.pushScale('bossDeath', 0.4, 0.05, 0.5);
  ctx.render.post?.flash?.(how === 'captured' ? 0xc0ffe0 : 0xffe0c0, 0.5, 0.2);
  ctx.camera.addTrauma(0.55);
  return true;
}

export class CapturedFrameController {
  readonly frames: CapturedFrame[] = [];
  /** True while spawning Warrant Officer Rook so OvertimeLoop does not count her as an unbound squad soldier. */
  spawningRook = false;
  private readonly rookByUid = new Map<number, CapturedFrame>();
  private slowMoRemaining = 0;
  private slowMoActive = false;
  private readonly unsubs: (() => void)[] = [];

  constructor(
    private readonly ctx: Ctx,
    private readonly outpost: Outpost | null,
    private readonly manager: EnemyManager,
  ) {
    this.unsubs.push(
      ctx.events.on('enemy:killed', ev => this.onEnemyKilled(ev.enemy as Enemy)),
      ctx.events.on('prisoner:secured', ev => this.onPrisonerSecured(ev.enemy as Enemy)),
    );
  }

  /** Spawns 1 Captured Frame on round 18/30 (`ordinal < 3`) or 2 Captured Frames from round 42 (`ordinal >= 3`). */
  onBossRound(r: OvertimeRound): CapturedFrame[] {
    if (!r.boss || r.boss.kind !== 'capturedFrame') return [];
    const count = r.boss.ordinal >= CFG.twoFromOrdinal ? 2 : 1;
    const players = this.allPlayers();
    const spawned: CapturedFrame[] = [];
    for (let i = 0; i < count; i++) {
      const frame = this.createFrame(r.boss.ordinal, i);
      const pad = frame.arrive(players);
      if (pad) {
        this.frames.push(frame);
        spawned.push(frame);
      } else {
        frame.dispose();
      }
    }
    return spawned;
  }

  /** Spawns a standalone Captured Frame immediately at `at` (for Test Range / Dev Lab button). */
  spawnLab(at: Point | MechPad, yaw = 0, ordinal = 1, aiEnabled = true): CapturedFrame {
    const frame = this.createFrame(ordinal, this.frames.length);
    frame.aiEnabled = aiEnabled;
    frame.spawnImmediate(at, yaw);
    this.frames.push(frame);
    return frame;
  }

  /** True while any Captured Frame or W.O. Rook is still live, or boss-end slow-mo is finishing. */
  holdsClear(): boolean {
    if (this.slowMoActive) return true;
    for (const f of this.frames) {
      if (f.active) return true;
    }
    return false;
  }

  /** Open-ground herd target for Stage 2C's platoon to push players into the Frame's line of fire. */
  get herdTarget(): Point | null {
    for (const f of this.frames) {
      const t = f.herdTarget;
      if (t) return t;
    }
    return null;
  }

  /** Active HUD boss bar snapshot (Frame hull + 6 part pips, or compact W.O. Rook bar). */
  hudState(): OvertimeBossHud | null {
    for (const f of this.frames) {
      const h = f.hudState();
      if (h) return h;
    }
    return null;
  }

  update(dt: number): void {
    // Tick Rook-end slow-motion timer using unscaled/real time so it always pops reliably after ~1.8 s.
    if (this.slowMoActive) {
      const rawDt = (this.ctx.time as { rawDt?: number }).rawDt ?? dt;
      this.slowMoRemaining -= Math.max(dt, rawDt);
      if (this.slowMoRemaining <= 0) {
        this.slowMoActive = false;
        this.ctx.time.popScale('bossDeath');
      }
    }

    for (const f of this.frames) {
      f.update(dt);
      // Detect if Rook died or vanished without firing an event (e.g., withdrawn on reset).
      if (f.phase === 'pilotOnFoot' && f.rookEnemy && !f.rookEnemy.alive && f.rookOutcome === 'none') {
        this.finishRook(f, 'dead', f.rookEnemy.position);
      }
    }
  }

  /** Clears all Frames and cancels any active boss-end slow motion. */
  reset(): void {
    if (this.slowMoActive) {
      this.slowMoActive = false;
      this.ctx.time.popScale('bossDeath');
    }
    this.rookByUid.clear();
    for (const f of this.frames) f.dispose();
    this.frames.length = 0;
  }

  dispose(): void {
    this.reset();
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
  }

  private createFrame(ordinal: number, slotIndex: number): CapturedFrame {
    return new CapturedFrame(this.ctx, this.manager.vehicles, {
      ordinal,
      slotIndex,
      occupiedPads: () => {
        const s = new Set<string>();
        for (const f of this.frames) {
          if (f.phase === 'active' || f.phase === 'arriving') {
            if (f.currentPad) s.add(f.currentPad.id);
            if (f.targetPad) s.add(f.targetPad.id);
          }
        }
        for (const p of marksFor(ACTIVE.map)?.mechPads ?? []) if (!stands(p, this.ctx.world)) s.add(p.id);
        return s;
      },
      onRookSpawn: (frame, pos) => this.spawnRookFor(frame, pos),
      onRadio: (flags, important) => this.outpost?.overtimeNet?.bossCue('capturedFrame', flags, important),
      onBossEvent: (state, part) => {
        this.ctx.events.emit('overtime:boss', {
          kind: 'capturedFrame',
          ordinal,
          state,
          part,
          segment: null,
        });
      },
    });
  }

  private spawnRookFor(frame: CapturedFrame, pos: THREE.Vector3): Enemy | null {
    let e: Enemy | null = null;
    this.spawningRook = true;
    try {
      if (this.outpost) {
        const squad = this.outpost.muster(1, pos);
        e = this.outpost.enlistInto(squad, 'trooper', pos);
      } else {
        e = this.manager.spawn('trooper', pos);
      }
    } finally {
      this.spawningRook = false;
    }
    if (!e) return null;

    e.health = CFG.pilot.health;
    e.maxHealth = CFG.pilot.health;
    e.displayName = CFG.pilot.name;
    // Deliberately NOT flagged `isBoss = true` so EnemyManager doesn't run Juggernaut gib death or duplicate BossBar.
    e.isBoss = false;
    dressWarrantOfficerRook(e, this.ctx);

    const s = soldierOf(e);
    if (s) {
      s.rank = 'elite';
      s.bounty = CFG.pilot.captureScore;
      // Wounded & alone after climbing out of her wrecked Frame: fights smartly, and can surrender under normal prisoner rules.
      s.morale = 48;
      s.baseMorale = 55;
      s.holdout = false;
      s.fakeRolled = true;
    }
    this.rookByUid.set(e.uid, frame);
    return e;
  }

  private onEnemyKilled(e: Enemy): void {
    if (!e) return;
    const frame = this.rookByUid.get(e.uid);
    if (!frame || frame.rookOutcome !== 'none') return;
    this.finishRook(frame, 'dead', e.position);
  }

  private onPrisonerSecured(e: Enemy): void {
    if (!e) return;
    const frame = this.rookByUid.get(e.uid);
    if (!frame || frame.rookOutcome !== 'none') return;
    this.finishRook(frame, 'captured', e.position);
  }

  private finishRook(frame: CapturedFrame, how: 'dead' | 'captured', at: THREE.Vector3): void {
    frame.rookOutcome = how;
    frame.phase = 'defeated';
    const rookUid = frame.rookEnemy?.uid ?? 0;
    if (frame.rookEnemy) this.rookByUid.delete(frame.rookEnemy.uid);

    const payout = how === 'captured' ? CFG.pilot.captureScore : CFG.pilot.killScore;
    const label = how === 'captured' ? 'W.O. ROOK CAPTURED' : 'W.O. ROOK ELIMINATED';
    this.ctx.progression.award(payout, label, at);
    this.ctx.hud.feed(`${label} (+${payout})`, how === 'captured' ? '#7ee787' : '#ffc14a');

    this.ctx.events.emit('overtime:boss', {
      kind: 'capturedFrame',
      ordinal: frame.ordinal,
      state: how,
      part: null,
      segment: null,
    });

    if (triggerRookEndSlowMo(this.ctx, how, rookUid)) {
      this.slowMoActive = true;
      this.slowMoRemaining = ROOK_SLOWMO_S;
    }
  }

  private allPlayers(): Point[] {
    const out: Point[] = [];
    const coop = this.ctx.coop?.world?.hostPlayers?.();
    if (coop && coop.length > 0) {
      for (const p of coop) if (p.alive) out.push(p.position);
    }
    if (out.length === 0 && this.ctx.player) out.push(this.ctx.player.position);
    return out;
  }
}

/** Active standalone/lab controller reference so EnemyManager ticks Lab-spawned Captured Frames on every map. */
const standaloneByManager = new WeakMap<EnemyManager, CapturedFrameController>();

export function getStandaloneFrameController(ctx: Ctx, manager: EnemyManager): CapturedFrameController {
  let ctrl = standaloneByManager.get(manager);
  if (!ctrl) {
    ctrl = new CapturedFrameController(ctx, manager.outpost, manager);
    standaloneByManager.set(manager, ctrl);
  }
  return ctrl;
}

export function peekStandaloneFrameController(manager: EnemyManager): CapturedFrameController | undefined {
  return standaloneByManager.get(manager);
}
