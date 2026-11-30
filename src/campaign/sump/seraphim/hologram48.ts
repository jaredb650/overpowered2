/**
 * 48-City Brine Hologram Engine (`Brine48Hologram`).
 *
 * Implements `docs/notes/sump-models.md` §6.2 & `docs/campaign/sump-script.md` §19:
 *  - Single seeded procedural drawing engine producing BOTH:
 *      1. Kettle wall cylinder band (`4096 × 512` `THREE.CanvasTexture`, `r ≈ 35 m`, `y +4..+26 m`)
 *      2. Visor HUD inset (`512 × 256` 2D canvas)
 *  - Brine's seeded salt-sea coastlines (more water than land, seamless 360° wrap,
 *    zero real-world continents) and 15° latitude/longitude grid in thin Seraphim gold
 *    `#ffe6a0` (NO Bureau grey anywhere).
 *  - 48 deterministic coastal cities with Bureau stencils (`TALLOW · BASIN 4` ringed first,
 *    plus 47 others including `HOLDFAST`, `BRINE-PORT`, `ASHFALL`, `SILT-GATE`, `SURPLUS`,
 *    `OPENMIND`, and `BRN-01..48`), each lit in exact goggle-red `#ff2a22`, drawn as twin
 *    side-by-side goggle lenses on inset and close wall views.
 *  - 12-second cascade sequence (`update(dt)`):
 *      0–2 s:  gold coastlines & 15° grid alone (`00 / 48`)
 *      2–8 s:  Tallow lights first, then all 48 cascade nearest-first (slow at start,
 *              fast at end) with fading `7712-001..048` batch stencils (1 s fade) and
 *              live `XX / 48` counter
 *      8 s+:   all 48 (`48 / 48`) pulse in unison at 1 Hz
 *
 * Headless-safe in Node/Vitest when `document` is undefined.
 */
import * as THREE from 'three';

export const BRINE_WORLD_SEED = 0x77434801;
export const BRINE_CITY_COUNT = 48;

export const HOLOGRAM_WALL_WIDTH = 4096;
export const HOLOGRAM_WALL_HEIGHT = 512;
export const HOLOGRAM_WALL_RADIUS = 35;
export const HOLOGRAM_WALL_Y_MIN = 4;
export const HOLOGRAM_WALL_Y_MAX = 26;
export const HOLOGRAM_WALL_HEIGHT_METERS = HOLOGRAM_WALL_Y_MAX - HOLOGRAM_WALL_Y_MIN; // 22 m
export const HOLOGRAM_WALL_CENTER_Y = (HOLOGRAM_WALL_Y_MIN + HOLOGRAM_WALL_Y_MAX) * 0.5; // 15 m

export const HOLOGRAM_INSET_WIDTH = 512;
export const HOLOGRAM_INSET_HEIGHT = 256;

export const HOLOGRAM_COASTLINE_INTRO_S = 2.0;
export const HOLOGRAM_CASCADE_DURATION_S = 6.0;
export const HOLOGRAM_CASCADE_END_S = HOLOGRAM_COASTLINE_INTRO_S + HOLOGRAM_CASCADE_DURATION_S; // 8.0 s
export const HOLOGRAM_SEQUENCE_DURATION_S = 12.0;
export const HOLOGRAM_STENCIL_FADE_S = 1.0;
export const HOLOGRAM_PULSE_HZ = 1.0;
export const HOLOGRAM_GRID_STEP_DEG = 15;

/** Strict §6.2 palette: Seraphim gold for cartography, goggle-red ONLY for the 48 cities. Zero Bureau grey. */
export const HOLOGRAM_PALETTE = {
  gold: '#ffe6a0',
  goldBright: '#fff7dc',
  goldDim: '#b8943e',
  goggleRed: '#ff2a22',
  goggleGlint: '#ff9c8a',
  goggleBridge: '#290806',
  backdrop: '#080603',
  backdropInset: '#0c0904',
} as const;

export type HologramRenderMode = 'wall' | 'inset';
export type HologramPhase = 'idle' | 'coastlines' | 'cascading' | 'pulsing';

export interface CoastSegment {
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

export interface BrineCity {
  /** 0-based index (`0..47`); `0` is always `TALLOW · BASIN 4`. */
  readonly index: number;
  /** Canonical Bureau stencil ID (`BRN-01` .. `BRN-48`). */
  readonly id: string;
  /** Fictional Brine city name (zero real-world names). */
  readonly name: string;
  /** Full stencil label rendered on the map (`TALLOW · BASIN 4`, `HOLDFAST`, etc.). */
  readonly label: string;
  /** Clone batch stencil (`7712-001` .. `7712-048`) flashed for 1 s on activation. */
  readonly batchStencil: string;
  /** Longitude in `[-180, 180)`. */
  readonly lon: number;
  /** Latitude in `[-72, 72]`. */
  readonly lat: number;
  /** Normalized horizontal map coordinate `[0, 1)`. */
  readonly u: number;
  /** Normalized vertical map coordinate `[0, 1]` (0 = north, 1 = south). */
  readonly v: number;
  readonly isTallow: boolean;
  /** Wrapped distance from Tallow in normalized map space (`0` for Tallow). */
  readonly distanceFromTallow: number;
  /** 0..47 activation rank (`0` = Tallow, sorted nearest-first). */
  readonly activationOrder: number;
  /** Time in seconds within `[2.0, 8.0]` when this city ignites. */
  readonly activationTime: number;
  /** Highlighted lore hubs connected by golden lines back to Tallow once pulsing. */
  readonly isStoryHub: boolean;
}

export interface BrineWorldData {
  readonly seed: number;
  readonly coastSegments: readonly CoastSegment[];
  readonly cities: readonly BrineCity[];
}

export interface Brine48HologramOptions {
  seed?: number;
  wallCanvas?: HTMLCanvasElement | null;
  insetCanvas?: HTMLCanvasElement | null;
  wallCtx?: CanvasRenderingContext2D | null;
  insetCtx?: CanvasRenderingContext2D | null;
  /** Optional minimum redraw interval in seconds to throttle 4096×512 wall updates. Default `0` (redraw every update). */
  wallRedrawInterval?: number;
}

/**
 * 48 fictional Brine city names (index 0 is always Tallow; zero real-world names).
 * Every city also carries its canonical Bureau stencil `BRN-01..48`.
 */
export const BRINE_CITY_NAMES: readonly string[] = [
  'TALLOW',
  'HOLDFAST',
  'BRINE-PORT',
  'ASHFALL',
  'SILT-GATE',
  'SURPLUS',
  'OPENMIND',
  'HALCYON',
  'VALKEN',
  'CAUSTIC',
  'SALT-REACH',
  'DREDGE-9',
  'MARROW',
  'KILN-WELL',
  'SLAG-POINT',
  'VAPOR-LOCK',
  'CINDER-QUAY',
  'ALKALI-6',
  'PELAGIC-3',
  'RED-WEIR',
  'SULPHUR-BAY',
  'COLD-SLUICE',
  'BASIN-1',
  'BASIN-2',
  'BASIN-7',
  'SCALDER',
  'BRACK-HEAD',
  'CHALK-SPIT',
  'LIME-YARD',
  'DRIFT-MARK',
  'SCOUR-FEN',
  'IRON-SHOAL',
  'TIDE-LOCK',
  'FLUE-PORT',
  'KETTLE-EAST',
  'BITTER-CUT',
  'VATS-NORTH',
  'GREASE-BAR',
  'SUMP-WEST',
  'CRUST-PIER',
  'DROSS-CAPE',
  'TARN-HOLD',
  'PIKE-BASIN',
  'SHALE-DOCK',
  'GUTTER-4',
  'SPOIL-END',
  'PAN-SEVEN',
  'RIM-WARD',
] as const;

const STORY_HUB_NAMES = new Set<string>(['HOLDFAST', 'SURPLUS', 'OPENMIND']);

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Deterministic Mulberry32 PRNG. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic 3D integer hash in `[-1, 1]` for periodic cylindrical noise. */
function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647) + Math.imul(seed, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function valueNoise3D(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fy = fade(y - iy);
  const fz = fade(z - iz);

  const n000 = hash3(ix, iy, iz, seed);
  const n100 = hash3(ix + 1, iy, iz, seed);
  const n010 = hash3(ix, iy + 1, iz, seed);
  const n110 = hash3(ix + 1, iy + 1, iz, seed);
  const n001 = hash3(ix, iy, iz + 1, seed);
  const n101 = hash3(ix + 1, iy, iz + 1, seed);
  const n011 = hash3(ix, iy + 1, iz + 1, seed);
  const n111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  const nx00 = lerp(n000, n100, fx);
  const nx10 = lerp(n010, n110, fx);
  const nx01 = lerp(n001, n101, fx);
  const nx11 = lerp(n011, n111, fx);

  const nxy0 = lerp(nx00, nx10, fy);
  const nxy1 = lerp(nx01, nx11, fy);
  return lerp(nxy0, nxy1, fz);
}

/**
 * Evaluates seamless periodic elevation on Brine's salt-sea cylinder.
 * Returns values roughly in `[-1, 1]`; sea level is `+0.16` so Brine is ~65% salt sea.
 */
function sampleBrineElevation(u: number, v: number, seed: number): number {
  const theta = u * Math.PI * 2;
  const lat = (0.5 - v) * Math.PI; // -pi/2 .. +pi/2
  const cosLat = Math.cos(lat);
  const sx = Math.cos(theta) * cosLat;
  const sy = Math.sin(lat);
  const sz = Math.sin(theta) * cosLat;

  let sum = 0;
  let amp = 0.56;
  let freq = 2.3;
  for (let oct = 0; oct < 4; oct++) {
    sum += amp * valueNoise3D(sx * freq + 11.3, sy * freq - 4.7, sz * freq + 7.1, seed + oct * 97);
    freq *= 2.05;
    amp *= 0.5;
  }

  // Taper near extreme poles so bands frame navigable equatorial/temperate salt seas.
  const poleFade = Math.max(0, Math.abs(v - 0.5) - 0.36) * 2.4;
  return sum - poleFade;
}

const SEA_LEVEL = 0.14;

/** Marching-squares lookup table for edge pairs per cell bitmask (0..15). */
const MS_EDGES: readonly (readonly [number, number])[][] = [
  [],
  [[3, 2]],
  [[2, 1]],
  [[3, 1]],
  [[0, 1]],
  [[3, 0], [2, 1]],
  [[0, 2]],
  [[3, 0]],
  [[0, 3]],
  [[0, 2]],
  [[0, 1], [3, 2]],
  [[0, 1]],
  [[3, 1]],
  [[2, 1]],
  [[3, 2]],
  [],
];

/** Extracts deterministic salt-sea coastline segments via wrapped marching squares. */
function generateCoastlines(seed: number): CoastSegment[] {
  const cols = 128;
  const rows = 36;
  const grid = new Float32Array((cols + 1) * (rows + 1));

  for (let r = 0; r <= rows; r++) {
    const v = 0.06 + (r / rows) * 0.88;
    for (let c = 0; c <= cols; c++) {
      const u = (c % cols) / cols;
      grid[r * (cols + 1) + c] = sampleBrineElevation(u, v, seed);
    }
  }

  const segments: CoastSegment[] = [];
  const interp = (a: number, b: number): number => {
    const d = b - a;
    if (Math.abs(d) < 1e-6) return 0.5;
    return clamp((SEA_LEVEL - a) / d, 0.05, 0.95);
  };

  for (let r = 0; r < rows; r++) {
    const v0 = 0.06 + (r / rows) * 0.88;
    const v1 = 0.06 + ((r + 1) / rows) * 0.88;
    for (let c = 0; c < cols; c++) {
      const u0 = c / cols;
      const u1 = (c + 1) / cols;

      const tl = grid[r * (cols + 1) + c]!;
      const tr = grid[r * (cols + 1) + c + 1]!;
      const br = grid[(r + 1) * (cols + 1) + c + 1]!;
      const bl = grid[(r + 1) * (cols + 1) + c]!;

      const mask =
        (tl >= SEA_LEVEL ? 8 : 0) |
        (tr >= SEA_LEVEL ? 4 : 0) |
        (br >= SEA_LEVEL ? 2 : 0) |
        (bl >= SEA_LEVEL ? 1 : 0);

      const pairs = MS_EDGES[mask]!;
      if (pairs.length === 0) continue;

      const edgePt = (edge: number): [number, number] => {
        if (edge === 0) return [lerp(u0, u1, interp(tl, tr)), v0];
        if (edge === 1) return [u1, lerp(v0, v1, interp(tr, br))];
        if (edge === 2) return [lerp(u0, u1, interp(bl, br)), v1];
        return [u0, lerp(v0, v1, interp(tl, bl))];
      };

      for (const [eA, eB] of pairs) {
        const [au, av] = edgePt(eA);
        const [bu, bv] = edgePt(eB);
        segments.push({ u0: au, v0: av, u1: bu, v1: bv });
      }
    }
  }

  return segments;
}

/** Wrapped horizontal distance on the Brine cylinder map. */
function wrappedMapDistance(uA: number, vA: number, uB: number, vB: number): number {
  let du = Math.abs(uA - uB);
  if (du > 0.5) du = 1 - du;
  const dv = (vA - vB) * 0.65;
  return Math.hypot(du, dv);
}

/**
 * Activation time curve in `[2.0, 8.0]`: slow at the start, accelerating rapidly at the end.
 * Strictly increasing for `order = 0..47`, hitting `2.0` at Tallow and `8.0` at city 48.
 */
export function computeCityActivationTime(activationOrder: number, total = BRINE_CITY_COUNT): number {
  if (total <= 1 || activationOrder <= 0) return HOLOGRAM_COASTLINE_INTRO_S;
  const u = clamp(activationOrder / (total - 1), 0, 1);
  // Concave-down progress curve: large dt between early cities (slow start), tiny dt at end (fast cascade).
  const shaped = 0.25 * u + 0.75 * (1 - (1 - u) * (1 - u));
  return HOLOGRAM_COASTLINE_INTRO_S + HOLOGRAM_CASCADE_DURATION_S * shaped;
}

export function formatCityCounter(litCount: number, total = BRINE_CITY_COUNT): string {
  const clamped = clamp(Math.floor(litCount), 0, total);
  return `${String(clamped).padStart(2, '0')} / ${total}`;
}

/**
 * Deterministically builds Brine's salt-sea coastlines and all 48 coastal cities.
 * Index 0 is always `TALLOW · BASIN 4` (ringed first); remaining 47 sort nearest-first.
 */
export function generateBrineWorld(seed = BRINE_WORLD_SEED): BrineWorldData {
  const coastSegments = generateCoastlines(seed);
  const rng = mulberry32(seed ^ 0x48b1c7a5);

  // Build candidate coastal vertices strictly inside safe vertical framing `[0.12, 0.88]`.
  const candidates: { u: number; v: number }[] = [];
  for (const seg of coastSegments) {
    const mu = (seg.u0 + seg.u1) * 0.5;
    const mv = (seg.v0 + seg.v1) * 0.5;
    if (mv >= 0.12 && mv <= 0.88) {
      candidates.push({ u: ((mu % 1) + 1) % 1, v: mv });
    }
  }

  // Deterministic Fisher-Yates shuffle of candidates for natural global spread.
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = candidates[i]!;
    candidates[i] = candidates[j]!;
    candidates[j] = tmp;
  }

  // 1. Place Tallow (`index 0`) on the coastal candidate closest to map center `(0.5, 0.5)`.
  let tallowPos = { u: 0.5, v: 0.5 };
  let bestTallowDist = Number.POSITIVE_INFINITY;
  for (const pt of candidates) {
    const d = wrappedMapDistance(pt.u, pt.v, 0.5, 0.5);
    if (d < bestTallowDist) {
      bestTallowDist = d;
      tallowPos = pt;
    }
  }

  const chosen: { u: number; v: number }[] = [tallowPos];

  // 2. Greedily select 47 more well-spaced coastal cities with progressively relaxed spacing if needed.
  let minSpacing = 0.068;
  while (chosen.length < BRINE_CITY_COUNT && minSpacing > 0.008) {
    for (const pt of candidates) {
      if (chosen.length >= BRINE_CITY_COUNT) break;
      let tooClose = false;
      for (const existing of chosen) {
        if (wrappedMapDistance(pt.u, pt.v, existing.u, existing.v) < minSpacing) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) chosen.push(pt);
    }
    minSpacing *= 0.78;
  }

  // Fallback synthetic coastal archipelago slots if a custom degenerate seed yielded fewer than 48.
  let fallbackStep = 0;
  while (chosen.length < BRINE_CITY_COUNT) {
    const u = ((0.05 + fallbackStep * 0.61803398875) % 1 + 1) % 1;
    const v = 0.16 + ((fallbackStep * 0.381966) % 0.68);
    chosen.push({ u, v });
    fallbackStep++;
  }

  // 3. Sort the 47 non-Tallow cities nearest-first from Tallow to match §6.2 cascade order.
  const others = chosen.slice(1).map((pos) => ({
    ...pos,
    dist: wrappedMapDistance(pos.u, pos.v, tallowPos.u, tallowPos.v),
  }));
  others.sort((a, b) => a.dist - b.dist || a.u - b.u || a.v - b.v);

  const orderedPositions = [
    { u: tallowPos.u, v: tallowPos.v, dist: 0 },
    ...others,
  ];

  // 4. Assemble typed `BrineCity` descriptors.
  const cities: BrineCity[] = orderedPositions.map((pos, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const batchNum = String(idx + 1).padStart(3, '0');
    const name = BRINE_CITY_NAMES[idx] ?? `BRN-${num}`;
    const isTallow = idx === 0;
    const id = `BRN-${num}`;
    const label = isTallow ? 'TALLOW · BASIN 4' : `${name} · ${id}`;
    const lon = pos.u * 360 - 180;
    const lat = (0.5 - pos.v) * 180;

    return {
      index: idx,
      id,
      name,
      label,
      batchStencil: `7712-${batchNum}`,
      lon,
      lat,
      u: pos.u,
      v: pos.v,
      isTallow,
      distanceFromTallow: pos.dist,
      activationOrder: idx,
      activationTime: computeCityActivationTime(idx, BRINE_CITY_COUNT),
      isStoryHub: STORY_HUB_NAMES.has(name),
    };
  });

  return { seed, coastSegments, cities };
}

/** Convenience helper returning the 48 deterministic Brine cities directly. */
export function generateBrine48Cities(seed = BRINE_WORLD_SEED): readonly BrineCity[] {
  return generateBrineWorld(seed).cities;
}

/** Draws twin side-by-side red Contractor goggle lenses (`#ff2a22`) centered at `(x, y)`. */
function drawTwinGoggleLenses(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  pulseBoost: number,
): void {
  const lensRx = 2.4 * scale;
  const lensRy = 1.65 * scale;
  const offset = 2.65 * scale;

  // Soft goggle-red halo.
  ctx.save();
  ctx.globalAlpha = 0.32 + 0.28 * pulseBoost;
  ctx.fillStyle = HOLOGRAM_PALETTE.goggleRed;
  ctx.beginPath();
  ctx.ellipse(x, y, offset + lensRx * 1.6, lensRy * 2.1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Thin dark nose bridge tying the pair into unmistakable Contractor goggles.
  ctx.fillStyle = HOLOGRAM_PALETTE.goggleBridge;
  ctx.fillRect(x - offset - lensRx * 0.4, y - lensRy * 0.45, (offset + lensRx * 0.4) * 2, lensRy * 0.9);

  // Left & right twin goggle lenses in exact Bureau red `#ff2a22`.
  for (const side of [-1, 1] as const) {
    const lx = x + side * offset;
    ctx.fillStyle = HOLOGRAM_PALETTE.goggleRed;
    ctx.beginPath();
    ctx.ellipse(lx, y, lensRx, lensRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // Inner crimson specular glint.
    ctx.fillStyle = HOLOGRAM_PALETTE.goggleGlint;
    ctx.beginPath();
    ctx.ellipse(lx - lensRx * 0.2, y - lensRy * 0.2, lensRx * 0.35, lensRy * 0.35, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Single procedural 48-city Brine hologram engine driving both the Kettle wall cylinder
 * texture (`4096 × 512`) and the visor HUD inset (`512 × 256`).
 */
export class Brine48Hologram {
  readonly world: BrineWorldData;
  readonly wallCanvas: HTMLCanvasElement | null;
  readonly insetCanvas: HTMLCanvasElement | null;
  readonly wallTexture: THREE.CanvasTexture | null;

  private readonly wallCtx: CanvasRenderingContext2D | null;
  private readonly insetCtx: CanvasRenderingContext2D | null;
  private readonly wallRedrawInterval: number;
  private wallRedrawAccum = 0;

  private active = false;
  private elapsed = 0;
  private wallMesh: THREE.Mesh | null = null;
  private wallGeometry: THREE.CylinderGeometry | null = null;
  private wallMaterial: THREE.MeshBasicMaterial | null = null;

  constructor(opts?: Brine48HologramOptions) {
    this.world = generateBrineWorld(opts?.seed ?? BRINE_WORLD_SEED);
    this.wallRedrawInterval = Math.max(0, opts?.wallRedrawInterval ?? 0);

    // Wall canvas (4096 × 512).
    if (opts?.wallCtx) {
      this.wallCanvas = opts.wallCanvas ?? null;
      this.wallCtx = opts.wallCtx;
    } else if (opts?.wallCanvas) {
      this.wallCanvas = opts.wallCanvas;
      this.wallCtx = opts.wallCanvas.getContext('2d');
    } else if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = HOLOGRAM_WALL_WIDTH;
      c.height = HOLOGRAM_WALL_HEIGHT;
      this.wallCanvas = c;
      this.wallCtx = c.getContext('2d');
    } else {
      this.wallCanvas = null;
      this.wallCtx = null;
    }

    // Inset canvas (512 × 256).
    if (opts?.insetCtx) {
      this.insetCanvas = opts.insetCanvas ?? null;
      this.insetCtx = opts.insetCtx;
    } else if (opts?.insetCanvas) {
      this.insetCanvas = opts.insetCanvas;
      this.insetCtx = opts.insetCanvas.getContext('2d');
    } else if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = HOLOGRAM_INSET_WIDTH;
      c.height = HOLOGRAM_INSET_HEIGHT;
      this.insetCanvas = c;
      this.insetCtx = c.getContext('2d');
    } else {
      this.insetCanvas = null;
      this.insetCtx = null;
    }

    // Three.js CanvasTexture wrapping the Kettle wall band.
    if (this.wallCanvas) {
      const tex = new THREE.CanvasTexture(this.wallCanvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      this.wallTexture = tex;
    } else {
      this.wallTexture = null;
    }
  }

  get cities(): readonly BrineCity[] {
    return this.world.cities;
  }

  get coastSegments(): readonly CoastSegment[] {
    return this.world.coastSegments;
  }

  get isActive(): boolean {
    return this.active;
  }

  get elapsedSeconds(): number {
    return this.elapsed;
  }

  get phase(): HologramPhase {
    if (!this.active) return 'idle';
    if (this.elapsed < HOLOGRAM_COASTLINE_INTRO_S) return 'coastlines';
    if (this.elapsed < HOLOGRAM_CASCADE_END_S) return 'cascading';
    return 'pulsing';
  }

  get sequenceComplete(): boolean {
    return this.active && this.elapsed >= HOLOGRAM_SEQUENCE_DURATION_S;
  }

  /** Number of cities currently ignited (`0..48`). */
  get litCount(): number {
    if (!this.active || this.elapsed < HOLOGRAM_COASTLINE_INTRO_S) return 0;
    if (this.elapsed >= HOLOGRAM_CASCADE_END_S) return BRINE_CITY_COUNT;
    let count = 0;
    for (const city of this.world.cities) {
      if (this.elapsed >= city.activationTime) count++;
    }
    return count;
  }

  /** Live `XX / 48` counter string. */
  get counterText(): string {
    return formatCityCounter(this.litCount, BRINE_CITY_COUNT);
  }

  /** Unison 1 Hz pulse envelope in `[0, 1]` once all 48 cities are lit (`t >= 8 s`). */
  get unisonPulse(): number {
    if (!this.active || this.elapsed < HOLOGRAM_CASCADE_END_S) return 0;
    const t = this.elapsed - HOLOGRAM_CASCADE_END_S;
    return 0.5 + 0.5 * Math.sin(t * Math.PI * 2 * HOLOGRAM_PULSE_HZ);
  }

  /** Returns remaining `[0, 1]` opacity of a city's `7712-001..048` batch stencil (fades over 1 s). */
  getCityStencilAlpha(city: BrineCity): number {
    if (!this.active || this.elapsed < city.activationTime) return 0;
    const age = this.elapsed - city.activationTime;
    if (age >= HOLOGRAM_STENCIL_FADE_S) return 0;
    return 1 - age / HOLOGRAM_STENCIL_FADE_S;
  }

  /** Starts (or restarts) the 12-second hologram projection sequence from `t = 0`. */
  start(): void {
    this.active = true;
    this.elapsed = 0;
    this.wallRedrawAccum = 0;
    this.redrawAll(true);
  }

  /** Stops and clears the hologram projection. */
  stop(): void {
    this.active = false;
    this.elapsed = 0;
    if (this.wallMesh) this.wallMesh.visible = false;
  }

  /** Resets timeline to `0` while keeping active state false. */
  reset(): void {
    this.active = false;
    this.elapsed = 0;
    this.wallRedrawAccum = 0;
  }

  /** Advances the 12-second cascade sequence and redraws both canvases when active. */
  update(dt: number): void {
    if (!this.active || !Number.isFinite(dt) || dt <= 0) return;
    this.elapsed += dt;
    this.wallRedrawAccum += dt;

    const shouldRedrawWall =
      this.wallRedrawInterval <= 0 || this.wallRedrawAccum >= this.wallRedrawInterval;
    if (shouldRedrawWall) this.wallRedrawAccum = 0;

    this.redrawAll(shouldRedrawWall);
  }

  /** Immediately redraws the inset canvas and (optionally) the 4096×512 Kettle wall texture. */
  redrawAll(redrawWall = true): void {
    if (this.insetCtx) {
      this.drawToContext(this.insetCtx, HOLOGRAM_INSET_WIDTH, HOLOGRAM_INSET_HEIGHT, 'inset');
    }
    if (redrawWall && this.wallCtx) {
      this.drawToContext(this.wallCtx, HOLOGRAM_WALL_WIDTH, HOLOGRAM_WALL_HEIGHT, 'wall');
      if (this.wallTexture) {
        this.wallTexture.needsUpdate = true;
      }
    }
  }

  /**
   * Creates (or returns existing) open-ended cylinder mesh wrapping the Kettle interior wall
   * at `r = 35 m`, `y = +4..+26 m` (`center y = 15 m`), using `wallTexture`.
   */
  createWallMesh(): THREE.Mesh {
    if (this.wallMesh) return this.wallMesh;
    this.wallGeometry = new THREE.CylinderGeometry(
      HOLOGRAM_WALL_RADIUS,
      HOLOGRAM_WALL_RADIUS,
      HOLOGRAM_WALL_HEIGHT_METERS,
      96,
      1,
      true,
    );
    // Flip horizontal UV so text/map reads left-to-right from inside the Kettle cylinder.
    this.wallGeometry.scale(-1, 1, 1);

    this.wallMaterial = new THREE.MeshBasicMaterial({
      map: this.wallTexture,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.FrontSide,
    });

    const mesh = new THREE.Mesh(this.wallGeometry, this.wallMaterial);
    mesh.name = 'seraphim_48_cities_wall';
    mesh.position.set(0, HOLOGRAM_WALL_CENTER_Y, 0);
    mesh.visible = this.active;
    this.wallMesh = mesh;
    return mesh;
  }

  /**
   * Single unified drawing routine for BOTH the Kettle wall cylinder (`4096 × 512`) and
   * the visor HUD inset (`512 × 256`). Uses ONLY Seraphim gold `#ffe6a0` and goggle-red
   * `#ff2a22` (plus dark translucent ground) — ZERO Bureau grey.
   */
  drawToContext(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    mode: HologramRenderMode,
  ): void {
    const isWall = mode === 'wall';
    const pulse = this.unisonPulse;
    const introFade = this.active ? clamp(this.elapsed / 0.6, 0, 1) : 1;

    ctx.save();

    // 1. Background (dark translucent gold-black on inset; transparent/dark on wall band).
    if (isWall) {
      if (typeof ctx.clearRect === 'function') {
        ctx.clearRect(0, 0, width, height);
      }
      ctx.fillStyle = HOLOGRAM_PALETTE.backdrop;
      ctx.globalAlpha = 0.55 * introFade;
      ctx.fillRect(0, 0, width, height);
    } else {
      ctx.fillStyle = HOLOGRAM_PALETTE.backdropInset;
      ctx.globalAlpha = 0.92;
      ctx.fillRect(0, 0, width, height);
    }

    // 2. Faint 15-degree latitude/longitude grid in thin Seraphim gold `#ffe6a0`.
    ctx.globalAlpha = (isWall ? 0.22 : 0.2) * introFade;
    ctx.strokeStyle = HOLOGRAM_PALETTE.gold;
    ctx.lineWidth = isWall ? 1.2 : 0.75;

    // 24 meridians every 15 degrees.
    for (let deg = -180; deg < 180; deg += HOLOGRAM_GRID_STEP_DEG) {
      const x = ((deg + 180) / 360) * width;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    // 11 parallels every 15 degrees (-75° to +75°).
    for (let deg = -75; deg <= 75; deg += HOLOGRAM_GRID_STEP_DEG) {
      const y = ((90 - deg) / 180) * height;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // 3. Brine's seeded salt-sea coastlines — thin `#ffe6a0` vector lines only, no land fill.
    ctx.globalAlpha = (isWall ? 0.82 : 0.88) * introFade;
    ctx.strokeStyle = HOLOGRAM_PALETTE.gold;
    ctx.lineWidth = isWall ? 2.2 : 1.15;
    ctx.beginPath();
    for (const seg of this.world.coastSegments) {
      // Guard wrap-around jump across u = 0 / 1 seam.
      if (Math.abs(seg.u1 - seg.u0) > 0.5) continue;
      ctx.moveTo(seg.u0 * width, seg.v0 * height);
      ctx.lineTo(seg.u1 * width, seg.v1 * height);
    }
    ctx.stroke();

    // 4. Golden connection lines from Holdfast, Surplus, and OpenMind back to Tallow once pulsing.
    const tallow = this.world.cities[0]!;
    const tx = tallow.u * width;
    const ty = tallow.v * height;
    if (this.elapsed >= HOLOGRAM_CASCADE_END_S) {
      const linkAlpha = clamp((this.elapsed - HOLOGRAM_CASCADE_END_S) / 1.2, 0, 1) * (0.45 + 0.25 * pulse);
      ctx.save();
      ctx.globalAlpha = linkAlpha;
      ctx.strokeStyle = HOLOGRAM_PALETTE.gold;
      ctx.lineWidth = isWall ? 1.8 : 0.95;
      for (const city of this.world.cities) {
        if (!city.isStoryHub) continue;
        const cx = city.u * width;
        const cy = city.v * height;
        if (Math.abs(city.u - tallow.u) <= 0.5) {
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(cx, cy);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 5. 48 coastal city marks in exact goggle-red `#ff2a22`.
    const goggleScale = isWall ? 1.85 : 1.0;
    const fontFamily = '"JetBrains Mono", monospace';

    for (const city of this.world.cities) {
      const cx = city.u * width;
      const cy = city.v * height;
      const isLit = this.active && this.elapsed >= city.activationTime;

      if (!isLit) continue;

      const justLitAge = this.elapsed - city.activationTime;
      const flashBoost = justLitAge < 0.35 ? 1 - justLitAge / 0.35 : 0;
      const pulseBoost = this.elapsed >= HOLOGRAM_CASCADE_END_S ? pulse : flashBoost;

      // Twin side-by-side goggle lenses on inset AND wall (readable as twin lenses close up, crisp red dot afar).
      drawTwinGoggleLenses(ctx, cx, cy, city.isTallow ? goggleScale * 1.2 : goggleScale, pulseBoost);

      // Ring Tallow (`TALLOW · BASIN 4`) in Seraphim gold so the player sees where they stand.
      if (city.isTallow) {
        ctx.save();
        ctx.strokeStyle = HOLOGRAM_PALETTE.gold;
        ctx.lineWidth = isWall ? 2.4 : 1.3;
        ctx.globalAlpha = 0.78 + 0.22 * pulseBoost;
        const ringR = (isWall ? 22 : 11) + pulseBoost * (isWall ? 4 : 2);
        ctx.beginPath();
        ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Fading batch stencil (`7712-001` .. `7712-048`) for 1.0 s on ignition, plus persistent Tallow/hub stencil.
      const stencilAlpha = this.getCityStencilAlpha(city);
      const showLabel = city.isTallow || (isWall && city.isStoryHub) || stencilAlpha > 0.02;

      if (showLabel && typeof ctx.fillText === 'function') {
        ctx.save();
        ctx.font = isWall ? `600 16px ${fontFamily}` : `600 9px ${fontFamily}`;
        ctx.fillStyle = HOLOGRAM_PALETTE.goldBright;
        const dx = isWall ? 14 : 8;
        const dy = isWall ? -10 : -6;
        const textX = clamp(cx + dx, 4, width - (isWall ? 180 : 96));
        const textY = clamp(cy + dy, isWall ? 22 : 12, height - (isWall ? 12 : 8));

        if (city.isTallow) {
          ctx.globalAlpha = 0.95;
          ctx.fillText(city.label, textX, textY);
          if (stencilAlpha > 0.02) {
            ctx.globalAlpha = stencilAlpha;
            ctx.fillText(city.batchStencil, textX, textY + (isWall ? 18 : 10));
          }
        } else if (stencilAlpha > 0.02) {
          ctx.globalAlpha = stencilAlpha;
          ctx.fillText(`${city.id} · ${city.batchStencil}`, textX, textY);
        } else if (isWall && city.isStoryHub) {
          ctx.globalAlpha = 0.78;
          ctx.fillText(city.label, textX, textY);
        }
        ctx.restore();
      }
    }

    // 6. Corner frame border & live `XX / 48` counter in Seraphim gold `#ffe6a0`.
    ctx.globalAlpha = 0.92 * introFade;
    ctx.strokeStyle = HOLOGRAM_PALETTE.gold;
    ctx.lineWidth = isWall ? 2 : 1.2;
    ctx.strokeRect(1, 1, width - 2, height - 2);

    if (typeof ctx.fillText === 'function') {
      ctx.fillStyle = HOLOGRAM_PALETTE.goldBright;
      ctx.font = isWall ? `700 28px ${fontFamily}` : `700 13px ${fontFamily}`;
      const padX = isWall ? 36 : 12;
      const padY = isWall ? 42 : 20;
      ctx.fillText(`BRINE // ACTIVE PRINTS: ${this.counterText}`, padX, padY);

      if (isWall) {
        // Mirror counter at opposite wall side (180° around the Kettle) so the player always sees it.
        ctx.fillText(`BRINE // ACTIVE PRINTS: ${this.counterText}`, width * 0.5 + padX, padY);
      }
    }

    ctx.restore();
  }

  dispose(): void {
    this.stop();
    this.wallTexture?.dispose();
    this.wallGeometry?.dispose();
    this.wallMaterial?.dispose();
    this.wallMesh = null;
    this.wallGeometry = null;
    this.wallMaterial = null;
  }
}
