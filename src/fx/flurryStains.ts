/**
 * Shared per-flurry floor stain budget for Katana Knee Flurry.
 *
 * Spreads up to `KNEE_FLURRY_STAIN_CAP` floor marks across distance bands along the flight path so
 * early metres never starve the mid/far lanes, enforces the 1-in-4 airborne drop stain rate, and
 * reserves room for piece first-landing splashes and growing pools.
 */

/** Share of airborne drops from Knee Flurry trails and the release puff that book a floor stain (1 in 4). */
export const KNEE_FLURRY_DROP_STAIN_RATE = 0.25;

/** Metres of piece travel between path-streak floor stain bookings while a 150 m/s flurry trail runs. */
export const KNEE_FLURRY_STAIN_SPACING = 1.2;

/** Hard cap on total floor marks booked/placed by a single Knee Flurry release. */
export const KNEE_FLURRY_STAIN_CAP = 140;

/** Size multiplier above normal single-drop `half * STAIN_SCALE` so landed flurry drops visibly read on concrete. */
export const KNEE_FLURRY_DROP_STAIN_MULT = 2.15;

/** Horizontal distance (m) edges splitting the 150 m/s flight path into 5 bands from the release point. */
export const KNEE_FLURRY_STAIN_BANDS = [6, 13, 21, 30] as const;
const BAND_EDGES = KNEE_FLURRY_STAIN_BANDS;
const BAND_COUNT = BAND_EDGES.length + 1;

const PATH_WEIGHTS = [0.16, 0.21, 0.22, 0.21, 0.20] as const;
const DROP_WEIGHTS = [0.22, 0.21, 0.20, 0.19, 0.18] as const;

/** Horizontal distance (m) edges splitting ribbon-glob landings across a full 150 m/s runway. */
export const KNEE_FLURRY_RIBBON_BANDS = [12, 28, 50, 80, 120] as const;
const RIBBON_BAND_COUNT = KNEE_FLURRY_RIBBON_BANDS.length + 1;
const RIBBON_WEIGHTS = [0.10, 0.20, 0.25, 0.22, 0.14, 0.09] as const;

function distribute(total: number, weights: readonly number[], out: Uint16Array): number {
  let sum = 0;
  for (let i = 0; i < weights.length; i++) {
    const n = Math.floor(total * weights[i]!);
    out[i] = n;
    sum += n;
  }
  let rem = total - sum;
  for (let i = 0; rem > 0; i = (i + 1) % weights.length) {
    out[i] = (out[i] ?? 0) + 1;
    sum++;
    rem--;
  }
  return sum;
}

export class FlurryStainBudget {
  readonly cap: number;
  readonly dropRate: number;
  readonly originX: number;
  readonly originZ: number;
  readonly pieceCount: number;

  private readonly pathBandCap = new Uint16Array(BAND_COUNT);
  private readonly pathBandUsed = new Uint16Array(BAND_COUNT);
  private readonly dropBandCap = new Uint16Array(BAND_COUNT);
  private readonly dropBandUsed = new Uint16Array(BAND_COUNT);
  private readonly ribbonBandCap = new Uint16Array(RIBBON_BAND_COUNT);
  private readonly ribbonBandUsed = new Uint16Array(RIBBON_BAND_COUNT);
  private readonly ribbonMainBandUsed = new Uint16Array(BAND_COUNT);
  private readonly landCap: number;
  private readonly perEmitterBandCap = new Uint16Array(BAND_COUNT);
  private readonly emitterBandUsed = new Map<number, Uint8Array>();
  private readonly ribbonLastPos = new Map<number, [number, number]>();

  private nextEmitter = 1;
  private dropAccum = 0;
  private _used = 0;
  private _pathUsed = 0;
  private _dropUsed = 0;
  private _ribbonUsed = 0;
  private _landUsed = 0;
  private _dropsSeen = 0;

  constructor(
    originX: number,
    originZ: number,
    pieceCount: number,
    cap = KNEE_FLURRY_STAIN_CAP,
    dropRate = KNEE_FLURRY_DROP_STAIN_RATE,
  ) {
    this.originX = originX;
    this.originZ = originZ;
    this.pieceCount = Math.max(1, Math.floor(pieceCount));
    this.cap = Math.max(0, Math.floor(cap));
    this.dropRate = Math.max(0, Math.min(1, dropRate));

    const pathTotal = Math.floor(this.cap * 0.386);
    const dropTotal = Math.floor(this.cap * 0.186);
    const ribbonTotal = Math.floor(this.cap * 0.286);
    const allocatedPath = distribute(pathTotal, PATH_WEIGHTS, this.pathBandCap);
    const allocatedDrop = distribute(dropTotal, DROP_WEIGHTS, this.dropBandCap);
    const allocatedRibbon = distribute(ribbonTotal, RIBBON_WEIGHTS, this.ribbonBandCap);
    this.landCap = Math.max(0, this.cap - allocatedPath - allocatedDrop - allocatedRibbon);

    for (let b = 0; b < BAND_COUNT; b++) {
      const mul = b === 0 ? 1.0 : 1.9;
      this.perEmitterBandCap[b] = Math.max(b === 0 ? 1 : 2, Math.ceil((this.pathBandCap[b]! * mul) / this.pieceCount));
    }
  }

  get used(): number {
    return this._used;
  }

  get pathUsed(): number {
    return this._pathUsed;
  }

  get dropUsed(): number {
    return this._dropUsed;
  }

  get ribbonUsed(): number {
    return this._ribbonUsed;
  }

  get landUsed(): number {
    return this._landUsed;
  }

  get dropsSeen(): number {
    return this._dropsSeen;
  }

  /** Assigns a unique emitter id for per-lane fairness inside each distance band. */
  registerEmitter(): number {
    return this.nextEmitter++;
  }

  bandFor(x: number, z: number): number {
    const d = Math.hypot(x - this.originX, z - this.originZ);
    for (let i = 0; i < BAND_EDGES.length; i++) {
      if (d < BAND_EDGES[i]!) return i;
    }
    return BAND_COUNT - 1;
  }

  private ribbonBandFor(x: number, z: number): number {
    const d = Math.hypot(x - this.originX, z - this.originZ);
    for (let i = 0; i < KNEE_FLURRY_RIBBON_BANDS.length; i++) {
      if (d < KNEE_FLURRY_RIBBON_BANDS[i]!) return i;
    }
    return RIBBON_BAND_COUNT - 1;
  }

  /** Attempts to reserve one path-streak floor stain at `(x, z)` for `emitterId`. */
  tryBookPath(x: number, z: number, emitterId: number): boolean {
    if (this._used >= this.cap) return false;
    const band = this.bandFor(x, z);
    if (this.pathBandUsed[band]! >= this.pathBandCap[band]!) return false;
    let per = this.emitterBandUsed.get(emitterId);
    if (!per) {
      per = new Uint8Array(BAND_COUNT);
      this.emitterBandUsed.set(emitterId, per);
    }
    if (per[band]! >= this.perEmitterBandCap[band]!) return false;
    per[band] = per[band]! + 1;
    this.pathBandUsed[band] = this.pathBandUsed[band]! + 1;
    this._pathUsed++;
    this._used++;
    return true;
  }

  /**
   * Reserves one floor stain when a falling blood ribbon glob hits the floor at `(x, z)`.
   * Spreads marks evenly across full-runway distance bands (`KNEE_FLURRY_RIBBON_BANDS`) with minimum
   * per-ribbon spacing (`1.4 m`) so globs paint continuous red lanes along the entire flight path without
   * exceeding `KNEE_FLURRY_STAIN_CAP`.
   */
  tryBookRibbon(x: number, z: number, ribbonId = 0): boolean {
    if (this._used >= this.cap) return false;
    if (ribbonId !== 0) {
      const prev = this.ribbonLastPos.get(ribbonId);
      if (prev && Math.hypot(x - prev[0], z - prev[1]) < 1.4) return false;
    }
    const rBand = this.ribbonBandFor(x, z);
    if (this.ribbonBandUsed[rBand]! >= this.ribbonBandCap[rBand]!) return false;
    this.ribbonBandUsed[rBand] = this.ribbonBandUsed[rBand]! + 1;
    const mainBand = this.bandFor(x, z);
    this.ribbonMainBandUsed[mainBand] = this.ribbonMainBandUsed[mainBand]! + 1;
    if (ribbonId !== 0) this.ribbonLastPos.set(ribbonId, [x, z]);
    this._ribbonUsed++;
    this._used++;
    return true;
  }

  /**
   * Registers one airborne drop emitted by a flurry trail or release puff. Books a floor stain at the
   * exact `dropRate` (default 1 in 4) while within the band quota and overall flurry cap.
   */
  tryBookDrop(x: number, z: number): boolean {
    this._dropsSeen++;
    this.dropAccum += this.dropRate;
    if (this.dropAccum + 1e-9 < 1) return false;
    this.dropAccum -= 1;
    if (this._used >= this.cap) return false;
    const band = this.bandFor(x, z);
    if (this.dropBandUsed[band]! >= this.dropBandCap[band]!) return false;
    this.dropBandUsed[band] = this.dropBandUsed[band]! + 1;
    this._dropUsed++;
    this._used++;
    return true;
  }

  /**
   * Reserves floor marks for a piece's first ground landing (`cost = 2`: one impact splash + one growing pool).
   * Falls back to `cost = 1` if only 1 slot remains so the last landing still leaves a mark within the cap.
   */
  tryBookLanding(cost = 2): boolean {
    if (this._used >= this.cap || this._landUsed >= this.landCap) return false;
    const take = Math.min(cost, this.cap - this._used, this.landCap - this._landUsed);
    if (take <= 0) return false;
    this._landUsed += take;
    this._used += take;
    return true;
  }

  /** Snapshot of per-band path + drop + ribbon usage for diagnostics/tests. */
  bandTotals(): number[] {
    const out: number[] = [];
    for (let i = 0; i < BAND_COUNT; i++) {
      out.push(this.pathBandUsed[i]! + this.dropBandUsed[i]! + this.ribbonMainBandUsed[i]!);
    }
    return out;
  }

  /** Snapshot of per-runway-band ribbon-glob stain usage (`KNEE_FLURRY_RIBBON_BANDS`). */
  ribbonBandTotals(): number[] {
    return Array.from(this.ribbonBandUsed);
  }
}
