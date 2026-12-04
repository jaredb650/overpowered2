import { describe, expect, it } from 'vitest';
import { PARKOUR_SPEC } from '../../world/map/proving/plan';
import { PARKOUR_SPLITS, PARKOUR_START, PARKOUR_STORAGE_KEY, ParkourTimer } from './timer';

const [sx, , sz] = PARKOUR_SPEC.startGate;
const insideStart = { x: sx, y: 0.05, z: sz };
const beyondStart = { x: sx + 6, y: 0.05, z: sz };

const checkpoints = [
  { x: 310, y: 0.05, z: 124 }, // Fourth vault exit
  { x: 367, y: 0.05, z: 124 }, // Third slide tunnel
  { x: 448, y: 2, z: 124 }, // Wall-run landing deck
  { x: 486, y: 14, z: 148 }, // Climb Tower crown
  { x: 386, y: 0.9, z: 188 }, // Last bunny-hop pad
  { x: 348, y: 24, z: 188 }, // Jump-Jet roof
  { x: 288, y: 0.05, z: 188 }, // Finish arch
] as const;

function makeStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
    removeItem: k => { data.delete(k); },
    key: i => Array.from(data.keys())[i] ?? null,
    clear: () => data.clear(),
  };
}

function start(timer: ParkourTimer, revision = 0): void {
  timer.update(1 / 60, PARKOUR_START, revision);
  timer.update(1 / 60, beyondStart, revision);
  expect(timer.status).toBe('Running');
  expect(timer.elapsedMs).toBe(0);
}

function complete(timer: ParkourTimer, seconds: readonly number[]): void {
  for (const [i, point] of checkpoints.entries()) {
    timer.update(seconds[i], point);
    expect(timer.sectionIndex).toBe(i + 1);
  }
}

describe('Parkour timer', () => {
  it('starts from zero on a swept gate crossing and restarts on re-entry', () => {
    const timer = new ParkourTimer();
    timer.update(0.05, { ...insideStart, y: 8 });
    timer.update(0.05, { ...beyondStart, y: 8 });
    expect(timer.status).toBe('Idle');
    start(timer);
    timer.update(0.125, beyondStart);
    expect(timer.elapsedMs).toBe(125);
    timer.update(0.05, insideStart);
    expect(timer.status).toBe('Running');
    expect(timer.elapsedMs).toBe(0);
    timer.update(0.05, insideStart);
    expect(timer.elapsedMs).toBe(50);
  });

  it('requires visits in order and ignores tower bases, a tunnel roof and a premature finish', () => {
    const timer = new ParkourTimer();
    start(timer);
    timer.update(1, checkpoints[1]);
    expect(timer.sectionIndex).toBe(1); // The sweep cleared Vault only.
    timer.update(1, checkpoints[6]);
    expect(timer.sectionIndex).toBe(1);
    timer.update(1, { ...checkpoints[1], z: 130, y: 2.25 });
    timer.update(1, { ...checkpoints[1], y: 2.25 });
    expect(timer.sectionIndex).toBe(1);
    timer.update(1, { ...checkpoints[1], z: 130 });
    timer.update(1, checkpoints[1]);
    timer.update(1, checkpoints[2]);
    expect(timer.sectionIndex).toBe(3);
    timer.update(1, { ...checkpoints[3], y: 0.05 });
    expect(timer.sectionIndex).toBe(3);
    timer.update(1, checkpoints[3]);
    timer.update(1, checkpoints[4]);
    timer.update(1, { ...checkpoints[5], y: 18 });
    expect(timer.sectionIndex).toBe(5);
    timer.update(1, checkpoints[5]);
    expect(timer.sectionIndex).toBe(6);
    expect(timer.status).toBe('Running');
    timer.update(1, checkpoints[6]);
    expect(timer.sectionIndex).toBe(PARKOUR_SPLITS.length);
    expect(timer.status).toBe('Finished');
  });

  it('locks the finish time, keeps the best run and each fastest section, and reloads the saved record', () => {
    const storage = makeStorage();
    const timer = new ParkourTimer(storage);
    start(timer);
    complete(timer, [1, 2, 3, 4, 5, 6, 7]);
    expect(timer.lastRun).toEqual({ timeMs: 28_000, splits: [1000, 2000, 3000, 4000, 5000, 6000, 7000], deltaMs: null, newBest: true });
    timer.update(0.375, checkpoints[6]);
    expect(timer.elapsedMs).toBe(28_000);
    start(timer);
    timer.update(0.75, checkpoints[0]);
    expect(timer.splitDeltaMs).toBe(-250);
    timer.update(2.5, checkpoints[1]);
    expect(timer.splitDeltaMs).toBe(500);
    for (const [i, point] of checkpoints.entries()) if (i > 1) timer.update(i + 1, point);
    expect(timer.lastRun).toMatchObject({ timeMs: 28_250, deltaMs: 250, newBest: false });
    const records = { bestMs: 28_000, bestSplits: [750, 2000, 3000, 4000, 5000, 6000, 7000], completedRuns: 2 };
    expect(JSON.parse(storage.getItem(PARKOUR_STORAGE_KEY)!)).toEqual(records);
    expect(new ParkourTimer(storage).records).toEqual(records);
  });

  it('cancels or refuses runs in a vehicle and at any teleport, even within the gate', () => {
    const timer = new ParkourTimer();
    timer.update(0.05, PARKOUR_START, 0, true);
    timer.update(0.05, insideStart, 0, true);
    timer.update(0.05, insideStart);
    expect(timer.status).toBe('Idle');
    start(timer);
    timer.update(0.05, beyondStart, 0, true);
    expect(timer.status).toBe('Idle');
    timer.update(0.05, insideStart, 1);
    expect(timer.status).toBe('Idle');
    start(timer, 1);
    timer.update(0.05, beyondStart, 2);
    expect(timer.status).toBe('Idle');
    expect(timer.lastRun).toBeNull();
  });

  it('clears storage on reset and tolerates missing, corrupt, or blocked storage', () => {
    const storage = makeStorage();
    storage.setItem(PARKOUR_STORAGE_KEY, 'not JSON');
    const timer = new ParkourTimer(storage);
    expect(timer.records.bestMs).toBeNull();
    start(timer);
    complete(timer, [1, 1, 1, 1, 1, 1, 1]);
    timer.resetPersonalBest();
    expect(storage.getItem(PARKOUR_STORAGE_KEY)).toBeNull();
    expect(timer.records).toEqual({ bestMs: null, bestSplits: Array(7).fill(null), completedRuns: 0 });
    expect(timer.lastRun?.timeMs).toBe(7000);

    const blocked = makeStorage();
    const deny = () => { throw new Error('storage blocked'); };
    blocked.getItem = blocked.setItem = blocked.removeItem = deny;
    const session = new ParkourTimer(blocked);
    start(session);
    complete(session, [1, 1, 1, 1, 1, 1, 1]);
    expect(session.records.bestMs).toBe(7000);
    session.resetPersonalBest();
    expect(session.records.bestMs).toBeNull();
  });

  it('returns to a clear east-facing approach that requires a fresh crossing', () => {
    const timer = new ParkourTimer();
    start(timer);
    timer.resetAttempt();
    timer.update(0.05, PARKOUR_START, 1);
    expect(PARKOUR_START).toEqual({ x: sx - 6, y: 0, z: sz, yaw: -Math.PI / 2 });
    expect(timer.status).toBe('Idle');
    expect(timer.elapsedMs).toBe(0);
    timer.update(0.05, beyondStart, 1);
    expect(timer.status).toBe('Running');
  });
});
