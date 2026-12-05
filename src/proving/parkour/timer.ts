import { PARKOUR_SPEC } from '../../world/map/proving/plan';

export const PARKOUR_STORAGE_KEY = 'op2.proving.parkour.v1';

interface Feet { readonly x: number; readonly y: number; readonly z: number }
interface Volume { readonly min: Feet; readonly max: Feet }

function volume(at: readonly [number, number, number], x0: number, x1: number, y0: number, y1: number, halfZ: number): Volume {
  const [x, y, z] = at;
  return { min: { x: x + x0, y: y + y0, z: z - halfZ }, max: { x: x + x1, y: y + y1, z: z + halfZ } };
}

const P = PARKOUR_SPEC;
const START = volume(P.startGate, -0.8, 0.8, -0.2, 5.15, 3.7);

export const PARKOUR_START = {
  x: P.startGate[0] - 6,
  y: P.startGate[1],
  z: P.startGate[2],
  yaw: -Math.PI / 2,
};

/** Section exits measured from their plan anchors against the built obstacles in south.ts. */
export const PARKOUR_SPLITS = [
  { name: 'Vault', box: volume(P.vaultLine, 21.5, 23, -0.2, 3.8, 4) }, // Past the fourth barrier.
  { name: 'Slide', box: volume(P.slideTunnel, 18, 19.7, -0.2, 0.45, 3.6) }, // Under the last tunnel's exit lip.
  { name: 'Wall-Run', box: volume(P.wallRunGaps, 35.5, 42, 1.5, 7.2, 3.6) }, // Raised landing deck.
  { name: 'Climb Tower', box: volume(P.climbTower, -5.5, 5.5, 13.9, 17.5, 5.5) }, // Crown of the core.
  { name: 'Bunny-Hop', box: volume(P.bunnyHopStrip, -24.6, -19.4, 0.75, 4.8, 2.8) }, // Seventh stone.
  { name: 'Jump-Jet', box: volume(P.jumpJetTower, -5.6, 5.6, 23.9, 28, 5.6) }, // Top landing pad.
  { name: 'Finish', box: volume(P.finishGate, -0.8, 0.8, -0.2, 5.15, 3.7) },
] as const;

export function inParkourArea(x: number, z: number): boolean {
  const { x0, x1, z0, z1 } = P.area;
  return x >= x0 && x <= x1 && z >= z0 && z <= z1;
}

function contains({ min, max }: Volume, p: Feet): boolean {
  return p.x >= min.x && p.x <= max.x && p.y >= min.y && p.y <= max.y && p.z >= min.z && p.z <= max.z;
}

/** Segment against an axis-aligned box. Sampling both ends would miss thin gates on a fast frame. */
function enters(box: Volume, from: Feet, to: Feet): boolean {
  if (contains(box, from)) return false;
  let enter = 0;
  let leave = 1;
  for (const axis of AXES) {
    const start = from[axis];
    const d = to[axis] - start;
    const lo = box.min[axis];
    const hi = box.max[axis];
    if (d === 0) {
      if (start < lo || start > hi) return false;
      continue;
    }
    const a = (lo - start) / d;
    const b = (hi - start) / d;
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
    if (enter > leave) return false;
  }
  return true;
}

const AXES = ['x', 'y', 'z'] as const;

interface Records {
  readonly bestMs: number | null;
  readonly bestSplits: readonly (number | null)[];
  readonly completedRuns: number;
}

interface CompletedRun {
  readonly timeMs: number;
  readonly splits: readonly number[];
  readonly deltaMs: number | null;
  readonly newBest: boolean;
}

const EMPTY_RECORDS: Records = { bestMs: null, bestSplits: PARKOUR_SPLITS.map(() => null), completedRuns: 0 };

function localStore(): Storage | undefined {
  try { return globalThis.localStorage; } catch { return undefined; }
}

function isMs(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function readRecords(storage?: Storage): Records {
  try {
    const raw = storage?.getItem(PARKOUR_STORAGE_KEY);
    if (!raw) return EMPTY_RECORDS;
    const data = JSON.parse(raw);
    return {
      bestMs: isMs(data?.bestMs) ? data.bestMs : null,
      bestSplits: PARKOUR_SPLITS.map((_, i) => Array.isArray(data?.bestSplits) && isMs(data.bestSplits[i]) ? data.bestSplits[i] : null),
      completedRuns: isMs(data?.completedRuns) ? data.completedRuns : 0,
    };
  } catch {
    return EMPTY_RECORDS;
  }
}

export class ParkourTimer {
  private readonly previous = { x: 0, y: 0, z: 0 };
  private sampled = false;
  private teleportRevision = 0;
  private seconds = 0;
  private readonly splits: number[] = new Array(PARKOUR_SPLITS.length).fill(0);
  private state: 'Idle' | 'Running' | 'Finished' = 'Idle';
  private nextSplit = 0;
  private splitDelta: number | null = null;
  private pb: Records;
  private last: CompletedRun | null = null;

  constructor(private readonly storage = localStore()) {
    this.pb = readRecords(storage);
  }

  get status() { return this.state; }
  get elapsedMs(): number { return Math.round(this.seconds * 1000); }
  /** Index of the next required checkpoint. */
  get sectionIndex(): number { return this.nextSplit; }
  /** Latest section duration minus its best duration as of the start of this attempt. */
  get splitDeltaMs(): number | null { return this.splitDelta; }
  get records() { return this.pb; }
  get lastRun() { return this.last; }

  /** A seat, death or transport suppresses entries until there is a fresh on-foot sample. */
  update(dt: number, feet: Feet, revision = 0, blocked = false): void {
    if (blocked || revision !== this.teleportRevision) {
      if (this.state === 'Running') this.abort();
    } else if (this.sampled) {
      if (enters(START, this.previous, feet)) {
        this.abort();
        this.state = 'Running';
      } else if (this.state === 'Running') {
        this.seconds += dt;
        if (enters(PARKOUR_SPLITS[this.nextSplit].box, this.previous, feet)) this.split();
      }
    }
    this.previous.x = feet.x;
    this.previous.y = feet.y;
    this.previous.z = feet.z;
    this.teleportRevision = revision;
    this.sampled = !blocked;
  }

  abort(): void {
    this.state = 'Idle';
    this.seconds = 0;
    this.nextSplit = 0;
    this.splitDelta = null;
  }

  /** A new game, or a teleport back to the approach, also drops the swept segment. */
  resetAttempt(): void {
    this.abort();
    this.sampled = false;
  }

  resetPersonalBest(): void {
    this.pb = EMPTY_RECORDS;
    this.splitDelta = null;
    try { this.storage?.removeItem(PARKOUR_STORAGE_KEY); } catch { /* Session records still reset. */ }
  }

  private split(): void {
    const i = this.nextSplit;
    const ms = this.elapsedMs;
    this.splits[i] = ms;
    const duration = ms - (i === 0 ? 0 : this.splits[i - 1]);
    const old = this.pb.bestSplits[i];
    this.splitDelta = old === null ? null : duration - old;
    this.nextSplit++;
    if (this.nextSplit < PARKOUR_SPLITS.length) return;

    const prior = this.pb;
    const deltaMs = prior.bestMs === null ? null : ms - prior.bestMs;
    const newBest = deltaMs === null || deltaMs < 0;
    const splits = this.splits.map((end, j) => end - (j === 0 ? 0 : this.splits[j - 1]));
    this.last = { timeMs: ms, splits, deltaMs, newBest };
    this.state = 'Finished';
    this.pb = {
      bestMs: newBest ? ms : prior.bestMs,
      bestSplits: splits.map((value, j) => Math.min(value, prior.bestSplits[j] ?? value)),
      completedRuns: prior.completedRuns + 1,
    };
    try { this.storage?.setItem(PARKOUR_STORAGE_KEY, JSON.stringify(this.pb)); } catch { /* Keep the session records. */ }
  }
}
