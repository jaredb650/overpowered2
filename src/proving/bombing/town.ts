/**
 * The Sandbox's Mock Town (docs/notes/proving-ground.md, "Bombing Range"): the plan of a shanty and light-industrial village on the
 * bombing range's empty lot (`BOMBING_RANGE_SPEC.mockTownLot`, 282 x 176 m), built from the game's own destructible buildings
 * (src/world/destruction.ts and the Endless War buildings). Three east-west streets and four cross streets cut the lot into blocks;
 * each block's frontage is lined with buildings facing the street, with a back row of sheds, shacks and towers in the yards behind.
 * West is shanty, the middle is town, east is industrial. Where the garrison stands (roofs, decks, upper floors, doorways, the
 * streets) and where the parked target vehicles go are planned here too.
 *
 * Plain maths and plain specs, no three.js scene: the tests read it as the game does, and the same seed always gives the same town.
 */
import * as THREE from 'three';
import type { EnemyId } from '../../core/gameplay';
import {
  buildBarracksCluster,
  buildCanneryCluster,
  buildContainerCluster,
  buildMarketHallCluster,
  buildMunitionsShedCluster,
  buildPillboxCluster,
  buildShantyHouseCluster,
  buildWatchtowerCluster,
  type StructuralClusterSpec,
} from '../../world/destruction';
import {
  buildFieldWatchtowerCluster,
  buildTimberShackCluster,
  buildWarHouseCluster,
  buildWarOfficeCluster,
} from '../../world/map/endlessWar/buildings';
/** The lot, as the plan gives it (world metres). */
export interface Rect {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
}

export type TownKind =
  | 'houseBrick'
  | 'houseWood'
  | 'office'
  | 'market'
  | 'shack'
  | 'shanty'
  | 'fieldTower'
  | 'watchtower'
  | 'barracks'
  | 'shed'
  | 'pillbox'
  | 'container'
  | 'cannery';

/** One building of the town. `yaw` 0 faces +Z (south), PI faces -Z (north): every building fronts a street. */
export interface TownPiece {
  readonly index: number;
  readonly kind: TownKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  /** Shanty houses only: their own size and paint. */
  readonly w?: number;
  readonly d?: number;
  readonly h?: number;
  readonly color?: number;
  /** Houses only: the render or timber tint (cold: the world is blue, warm is the player's). */
  readonly tint?: readonly [number, number, number];
}

/** Where one garrison soldier stands. `node`: the piece of the building under the feet (a roof, a deck, a floor), or null on the ground. */
export interface GarrisonSpot {
  /** The building's index, or -1 for a street. */
  readonly piece: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly node: string | null;
  readonly enemy: EnemyId;
}

export type TargetVehicleKind = 'humvee' | 'truck' | 'tank';

/** A parked target vehicle. `yaw` as the enemy vehicles take it: forward is (sin, cos). */
export interface TargetSpot {
  readonly kind: TargetVehicleKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly where: 'town' | 'ring';
}

export interface Box {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface TownPlan {
  readonly lot: Rect;
  readonly center: { readonly x: number; readonly z: number };
  readonly pieces: readonly TownPiece[];
  /** Kept clear of every building (the parked vehicles and street soldiers stand in them). */
  readonly streets: readonly Box[];
  readonly garrison: readonly GarrisonSpot[];
  readonly vehicles: readonly TargetSpot[];
}

/** The same town every time unless asked for another. */
export const TOWN_SEED = 7;
/** Soldiers in a full garrison, at most (the map's enemy cap is 72). */
export const GARRISON_CAP = 32;
/** Metres kept clear inside the lot's painted edge. */
export const LOT_MARGIN = 4;
/** Metres between neighbouring buildings, at least. */
export const PIECE_GAP = 2;

// --- The lot's streets, in metres from the lot's centre (u east, v south) ---------------------------------------------------

/** East-west streets: [v0, v1]. The main street is the widest. */
const EW_STREETS: readonly (readonly [number, number])[] = [[-48, -40], [-7, 7], [40, 48]];
/** North-south cross streets: centre u, 8 m wide. */
const CROSS_U: readonly number[] = [-100, -34, 34, 100];
const CROSS_HALF = 4;

/**
 * The building rows: the street edge they front (v), which way their fronts face (+1 south, -1 north), how deep they may reach (v),
 * the setback from the street and which palette. Back rows sit in the yards behind the street rows of the outer bands.
 */
interface Row {
  readonly edge: number;
  readonly face: 1 | -1;
  readonly limit: number;
  readonly setback: number;
  readonly back: boolean;
}

const ROWS: readonly Row[] = [
  { edge: -48, face: 1, limit: -62, setback: 1.5, back: false },
  { edge: -64, face: 1, limit: -84, setback: 0, back: true },
  { edge: -40, face: -1, limit: -24, setback: 1.5, back: false },
  { edge: -7, face: 1, limit: -23, setback: 1.5, back: false },
  { edge: 7, face: -1, limit: 23, setback: 1.5, back: false },
  { edge: 40, face: 1, limit: 24, setback: 1.5, back: false },
  { edge: 48, face: -1, limit: 62, setback: 1.5, back: false },
  { edge: 64, face: -1, limit: 84, setback: 0, back: true },
];

/** Districts west to east (one per segment between cross streets): front-row and back-row kinds. */
const DISTRICTS: readonly { readonly front: readonly TownKind[]; readonly back: readonly TownKind[] }[] = [
  { front: ['shanty', 'shack', 'shanty', 'fieldTower', 'shack'], back: ['shack', 'watchtower', 'shanty', 'pillbox'] },
  { front: ['houseWood', 'shanty', 'houseWood', 'shack'], back: ['shack', 'container', 'watchtower', 'shanty'] },
  { front: ['office', 'houseBrick', 'market', 'houseBrick'], back: ['shed', 'container', 'fieldTower', 'shed'] },
  { front: ['houseBrick', 'barracks', 'houseWood', 'shanty'], back: ['shed', 'pillbox', 'container', 'watchtower'] },
  { front: ['barracks', 'shed', 'container', 'shed'], back: ['cannery', 'container', 'shed', 'watchtower'] },
];

/** Cold renders for the brick houses and weathered timber for the wooden ones (their builder's own tints read orange at night). */
const HOUSE_RENDER: readonly (readonly [number, number, number])[] = [[0.44, 0.47, 0.52], [0.50, 0.51, 0.53], [0.40, 0.44, 0.47], [0.47, 0.46, 0.45]];
const HOUSE_TIMBER: readonly (readonly [number, number, number])[] = [[0.36, 0.38, 0.41], [0.33, 0.36, 0.36], [0.40, 0.39, 0.38]];

function tintOf(piece: TownPiece, list: readonly (readonly [number, number, number])[]): [number, number, number] {
  const t = piece.tint ?? list[0]!;
  return [t[0], t[1], t[2]];
}

/** Faded paints for the shanty houses: cold, dusty, never warm enough to read as the player's. */
const SHANTY_PAINTS: readonly number[] = [0x7f8a94, 0x8c8577, 0x6f7f86, 0x94907f, 0x7a7c84, 0x86796c, 0x6c7a72];

// --- Specs and their footprints -------------------------------------------------------------------------------------------------

/** The destructible spec of `piece` (its cluster), tagged `tag`. */
export function clusterFor(piece: TownPiece, tag: string): StructuralClusterSpec {
  const { x, z, yaw } = piece;
  const at: [number, number, number] = [x, 0, z];
  const id = `${tag}.c`;
  let spec: StructuralClusterSpec;
  switch (piece.kind) {
    case 'houseBrick': spec = buildWarHouseCluster(id, x, z, yaw, { style: 'brick', tint: tintOf(piece, HOUSE_RENDER), label: 'MOCK HOUSE' }); break;
    case 'houseWood': spec = buildWarHouseCluster(id, x, z, yaw, { style: 'wood', tint: tintOf(piece, HOUSE_TIMBER), label: 'MOCK HOUSE' }); break;
    case 'office': spec = buildWarOfficeCluster(id, x, z, yaw, 2, { label: 'MOCK OFFICE' }); break;
    case 'market': spec = buildMarketHallCluster(at, { yaw, label: 'MOCK MARKET HALL' }); break;
    case 'shack': spec = buildTimberShackCluster(id, x, z, yaw); break;
    case 'shanty': spec = buildShantyHouseCluster(at, { w: piece.w ?? 7, d: piece.d ?? 6, h: piece.h ?? 3, yaw, color: piece.color, label: 'MOCK SHANTY' }); break;
    case 'fieldTower': spec = buildFieldWatchtowerCluster(id, x, z, yaw); break;
    case 'watchtower': spec = buildWatchtowerCluster(at, { yaw, label: 'MOCK WATCHTOWER' }); break;
    case 'barracks': spec = buildBarracksCluster(at, { yaw, label: 'MOCK BARRACKS' }); break;
    case 'shed': spec = buildMunitionsShedCluster(at, { yaw, label: 'MOCK FUEL SHED' }); break;
    case 'pillbox': spec = buildPillboxCluster(at, { yaw, label: 'MOCK PILLBOX' }); break;
    case 'container': spec = buildContainerCluster(at, { yaw, color: piece.color, label: 'MOCK CONTAINER' }); break;
    case 'cannery': spec = buildCanneryCluster(at, { yaw, label: 'MOCK WORKSHOP' }); break;
  }
  // Our own id and tag (the Endless War builders name the cluster from `id`): the manager finds each building by its tag.
  return { ...spec, id: undefined, tag };
}

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();

/** The world-space box round every node of `spec` (rotations included), and its top. */
export function footprint(spec: StructuralClusterSpec): Box & { top: number } {
  const b = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity, top: -Infinity };
  for (const n of spec.nodes) {
    _q.setFromEuler(_e.set(n.pitch ?? 0, n.yaw ?? 0, n.roll ?? 0, 'YXZ'));
    const p = n.pos as readonly number[] | THREE.Vector3;
    const h = n.half as readonly number[] | THREE.Vector3;
    const [px, py, pz] = Array.isArray(p) ? p : [(p as THREE.Vector3).x, (p as THREE.Vector3).y, (p as THREE.Vector3).z];
    const [hx, hy, hz] = Array.isArray(h) ? h : [(h as THREE.Vector3).x, (h as THREE.Vector3).y, (h as THREE.Vector3).z];
    for (let i = 0; i < 8; i++) {
      _v.set(i & 1 ? hx! : -hx!, i & 2 ? hy! : -hy!, i & 4 ? hz! : -hz!).applyQuaternion(_q);
      const x = px! + _v.x;
      const y = py! + _v.y;
      const z = pz! + _v.z;
      if (x < b.x0) b.x0 = x;
      if (x > b.x1) b.x1 = x;
      if (z < b.z0) b.z0 = z;
      if (z > b.z1) b.z1 = z;
      if (y > b.top) b.top = y;
    }
  }
  return b;
}

/** A kind's own box at the origin facing south, made once per kind and size. */
const localBoxes = new Map<string, Box>();
function localBox(kind: TownKind, w?: number, d?: number, h?: number): Box {
  const key = `${kind}:${w ?? ''}:${d ?? ''}:${h ?? ''}`;
  let b = localBoxes.get(key);
  if (!b) {
    b = footprint(clusterFor({ index: 0, kind, x: 0, z: 0, yaw: 0, w, d, h }, 'probe'));
    localBoxes.set(key, b);
  }
  return b;
}

// --- The plan -----------------------------------------------------------------------------------------------------------------

/** A small seeded generator (mulberry32): the same seed, the same town. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The segments of a row between the cross streets (u0, u1), inside the margin. */
function segments(halfW: number): [number, number][] {
  const out: [number, number][] = [];
  let a = -halfW + LOT_MARGIN;
  for (const u of CROSS_U) {
    out.push([a, u - CROSS_HALF - 1]);
    a = u + CROSS_HALF + 1;
  }
  out.push([a, halfW - LOT_MARGIN]);
  return out;
}

/** The town on `lot`. */
export function planTown(lot: Rect, seed = TOWN_SEED): TownPlan {
  const cx = (lot.x0 + lot.x1) / 2;
  const cz = (lot.z0 + lot.z1) / 2;
  const halfW = (lot.x1 - lot.x0) / 2;
  const halfD = (lot.z1 - lot.z0) / 2;
  const rand = rng(seed);
  const pieces: TownPiece[] = [];
  const segs = segments(halfW);

  for (const row of ROWS) {
    // A row never reaches past the lot's margin.
    const limit = row.face === 1 ? Math.max(row.limit, -halfD + LOT_MARGIN) : Math.min(row.limit, halfD - LOT_MARGIN);
    const depthRoom = Math.abs(limit - row.edge) - row.setback;
    segs.forEach(([a, b], si) => {
      const district = DISTRICTS[si]!;
      const palette = row.back ? district.back : district.front;
      let cursor = a + (row.back ? 3 + rand() * 6 : 0.5 + rand() * 2);
      let k = Math.floor(rand() * palette.length);
      for (let guard = 0; guard < 40; guard++) {
        // Try the next kind in the palette, then the rest, for one that fits what is left of the segment.
        let placed = false;
        for (let tries = 0; tries < palette.length && !placed; tries++) {
          const kind = palette[(k + tries) % palette.length]!;
          const shanty = kind === 'shanty';
          const w = shanty ? 6 + Math.round(rand() * 3) : undefined;
          const d = shanty ? 5 + Math.round(rand() * 2) : undefined;
          const h = shanty ? 2.8 + Math.round(rand() * 3) * 0.2 : undefined;
          const box = localBox(kind, w, d, h);
          const width = box.x1 - box.x0;
          const depth = box.z1 - box.z0;
          if (cursor + width > b || depth > depthRoom) continue;
          // Facing south (yaw 0) the local box maps straight; facing north (yaw PI) it turns over in both axes.
          const yaw = row.face === 1 ? 0 : Math.PI;
          const x = row.face === 1 ? cx + cursor - box.x0 : cx + cursor + box.x1;
          const front = row.edge - row.face * row.setback;
          const z = row.face === 1 ? cz + front - box.z1 : cz + front + box.z1;
          const color = shanty ? SHANTY_PAINTS[Math.floor(rand() * SHANTY_PAINTS.length)] : kind === 'container' ? CONTAINER_PAINTS[Math.floor(rand() * CONTAINER_PAINTS.length)] : undefined;
          const tint = kind === 'houseBrick' ? HOUSE_RENDER[Math.floor(rand() * HOUSE_RENDER.length)] : kind === 'houseWood' ? HOUSE_TIMBER[Math.floor(rand() * HOUSE_TIMBER.length)] : undefined;
          pieces.push({ index: pieces.length, kind, x, z, yaw, w, d, h, color, tint });
          cursor += width + PIECE_GAP + (row.back ? 6 + rand() * 14 : 2 + rand() * 7);
          k = (k + tries + 1) % palette.length;
          placed = true;
        }
        if (!placed) break;
      }
    });
  }

  const streets: Box[] = [
    ...EW_STREETS.map(([v0, v1]) => ({ x0: lot.x0, z0: cz + v0, x1: lot.x1, z1: cz + v1 })),
    ...CROSS_U.map(u => ({ x0: cx + u - CROSS_HALF, z0: lot.z0, x1: cx + u + CROSS_HALF, z1: lot.z1 })),
  ];

  return { lot, center: { x: cx, z: cz }, pieces, streets, garrison: planGarrison(pieces, cx, cz), vehicles: townVehicles(cx, cz) };
}

/** Faded container paints. */
const CONTAINER_PAINTS: readonly number[] = [0x3d5b74, 0x5b6470, 0x6e5a4a, 0x46605a];

// --- The garrison -------------------------------------------------------------------------------------------------------------

/** Where a kind puts its soldiers, in its own frame (front +Z): on a roof, deck or floor (the node), or on the ground. */
const KIND_SPOTS: Readonly<Record<TownKind, readonly { lx: number; ly: number; lz: number; node: string | null }[]>> = {
  houseBrick: [{ lx: -2, ly: 3.6, lz: 1.6, node: 'h_floor_s' }, { lx: 1.5, ly: 0, lz: 0.5, node: null }],
  houseWood: [{ lx: 2, ly: 3.6, lz: 1.6, node: 'h_floor_s' }, { lx: -1.5, ly: 0, lz: 0.5, node: null }],
  office: [{ lx: 4, ly: 7.2, lz: 2, node: 'slab_f2_e' }, { lx: -4, ly: 7.2, lz: 3, node: 'slab_f2_wf' }, { lx: 4, ly: 3.6, lz: -2, node: 'slab_f1_e' }],
  market: [{ lx: -3.5, ly: 5.8, lz: 1, node: 'canopy_w' }, { lx: 2, ly: 0, lz: 2, node: null }],
  shack: [{ lx: 0, ly: 0, lz: 0, node: null }],
  shanty: [{ lx: 0, ly: NaN, lz: 0, node: 'roof' }],
  fieldTower: [{ lx: 0, ly: 3.6, lz: 0.4, node: 'deck' }],
  watchtower: [{ lx: 0, ly: 5.92, lz: 0.6, node: 'deck' }],
  barracks: [{ lx: -2.5, ly: 4.36, lz: 0, node: 'roof_left' }, { lx: 0, ly: 0, lz: 6, node: null }],
  shed: [{ lx: 1.5, ly: 0, lz: 4.2, node: null }],
  pillbox: [{ lx: 0, ly: 0, lz: -3.6, node: null }],
  container: [{ lx: -3, ly: 2.6, lz: 0, node: 'half_a' }],
  cannery: [{ lx: 0, ly: 0, lz: 7.5, node: null }],
};

/** Soldiers in the streets, in metres from the lot's centre. */
const STREET_SPOTS: readonly (readonly [number, number])[] = [[-70, -3], [-12, 4], [52, -4], [118, 3], [-60, -44], [70, 44]];

function planGarrison(pieces: readonly TownPiece[], cx: number, cz: number): GarrisonSpot[] {
  const high: GarrisonSpot[] = [];
  const low: GarrisonSpot[] = [];
  for (const p of pieces) {
    const c = Math.cos(p.yaw);
    const s = Math.sin(p.yaw);
    for (const sp of KIND_SPOTS[p.kind]) {
      const ly = Number.isNaN(sp.ly) ? (p.h ?? 3) : sp.ly;
      const raised = ly > 0.5;
      const spot: GarrisonSpot = {
        piece: p.index,
        x: p.x + sp.lx * c + sp.lz * s,
        y: ly,
        z: p.z - sp.lx * s + sp.lz * c,
        yaw: p.yaw,
        node: sp.node,
        enemy: raised ? (high.length % 3 === 2 ? 'rocketeer' : 'gunner') : 'trooper',
      };
      (raised ? high : low).push(spot);
    }
  }
  const out: GarrisonSpot[] = [];
  // The roofs and decks first, spread over the whole town (every other one), then doorways, then the streets.
  const take = (list: readonly GarrisonSpot[], n: number) => {
    const count = Math.min(n, list.length);
    const step = list.length / Math.max(1, count);
    for (let j = 0; j < count && out.length < GARRISON_CAP; j++) out.push(list[Math.floor(j * step)]!);
  };
  take(high, 14);
  take(low, GARRISON_CAP - STREET_SPOTS.length - out.length);
  for (const [u, v] of STREET_SPOTS) {
    if (out.length >= GARRISON_CAP) break;
    out.push({ piece: -1, x: cx + u, y: 0, z: cz + v, yaw: v < 0 ? 0 : Math.PI, node: null, enemy: 'trooper' });
  }
  return out;
}

// --- Target vehicles ----------------------------------------------------------------------------------------------------------

/** Parked in the town's streets: a technical and a truck on the main street, a tank in the middle, one on each lane. */
function townVehicles(cx: number, cz: number): TargetSpot[] {
  const east = Math.PI / 2;
  return [
    { kind: 'humvee', x: cx - 64, z: cz + 3, yaw: east, where: 'town' },
    { kind: 'tank', x: cx + 2, z: cz - 1, yaw: -east, where: 'town' },
    { kind: 'truck', x: cx + 68, z: cz - 3, yaw: -east, where: 'town' },
    { kind: 'humvee', x: cx + 4, z: cz - 44, yaw: east, where: 'town' },
    { kind: 'truck', x: cx - 64, z: cz + 44, yaw: -east, where: 'town' },
  ];
}

/** Parked on the two bullseyes: a tank on the centre, a truck and a technical on the 48 m ring. */
export function ringVehicles(rings: readonly { readonly center: readonly [number, number]; readonly radii: readonly number[] }[]): TargetSpot[] {
  const out: TargetSpot[] = [];
  for (const r of rings) {
    const [x, z] = r.center;
    const mid = r.radii[1]!;
    out.push({ kind: 'tank', x, z, yaw: 0.6, where: 'ring' });
    out.push({ kind: 'truck', x: x + mid, z, yaw: 0, where: 'ring' });
    out.push({ kind: 'humvee', x: x - mid * 0.7, z: z + mid * 0.7, yaw: Math.PI * 0.75, where: 'ring' });
  }
  return out;
}

/** True when two boxes overlap, with `gap` metres kept between them. */
export function boxesOverlap(a: Box, b: Box, gap = 0): boolean {
  return a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.z0 < b.z1 + gap && b.z0 < a.z1 + gap;
}
