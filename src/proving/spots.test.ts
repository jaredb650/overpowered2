/** The Sandbox's vehicle terminals (spots.ts, drive/manager.ts `spawnCapped`): where vehicles go, and the cap of 12. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../core/contracts';
import { DRIVE_VEHICLES } from '../vehicles/drive/data';
import { DriveableManager } from '../vehicles/drive/manager';
import type { DriveVehicleId } from '../vehicles/drive/types';
import { AIRFIELD_SPEC, HELIPAD_SPEC } from '../world/map/proving/plan';
import { BAY_CLEARANCE, BAY_SPOTS, bayFor, pickFreeSpot, pickSpot, TERMINAL_VEHICLE_CAP, vehiclesFor } from './spots';

describe('vehicle spawn spots', () => {
  it('sends every player vehicle to exactly one terminal: ground to the Motor Pool, jets to the Hangar, rotorcraft to the Helipad', () => {
    const all = [...vehiclesFor('motor_pool', DRIVE_VEHICLES), ...vehiclesFor('hangar', DRIVE_VEHICLES), ...vehiclesFor('helipad', DRIVE_VEHICLES)];
    expect(all.sort()).toEqual((Object.keys(DRIVE_VEHICLES) as DriveVehicleId[]).sort());
    for (const id of vehiclesFor('hangar', DRIVE_VEHICLES)) expect(DRIVE_VEHICLES[id].category).toBe('jet');
    for (const id of vehiclesFor('helipad', DRIVE_VEHICLES)) expect(DRIVE_VEHICLES[id].category).toBe('helicopter');
    expect(vehiclesFor('motor_pool', DRIVE_VEHICLES)).toEqual(expect.arrayContaining(['quad', 'jackal', 'bastion', 'aegis', 'moto', 'viper']));
    expect(bayFor('tracked')).toBe('motor_pool');
  });

  it('puts the first jet on the runway takeoff spot facing down the runway, and the first helicopter on a pad', () => {
    const jet = BAY_SPOTS.hangar[0]!;
    expect([jet.x, jet.z]).toEqual([AIRFIELD_SPEC.runway.takeoffSpawn[0], AIRFIELD_SPEC.runway.takeoffSpawn[2]]);
    expect(jet.yaw).toBe(AIRFIELD_SPEC.runway.takeoffYaw);
    const heli = BAY_SPOTS.helipad[0]!;
    expect([heli.x, heli.z]).toEqual([HELIPAD_SPEC.pads[0].at[0], HELIPAD_SPEC.pads[0].at[2]]);
  });

  it('skips a taken spot, and steps aside when every one is taken', () => {
    const spots = BAY_SPOTS.helipad;
    const c = BAY_CLEARANCE.helipad;
    expect(pickSpot(spots, c, [])).toBe(spots[0]);
    expect(pickSpot(spots, c, [{ x: spots[0]!.x + 1, z: spots[0]!.z }])).toBe(spots[1]);
    const all = spots.map(s => ({ x: s.x, z: s.z }));
    const s = pickSpot(spots, c, all);
    for (const t of all) expect(Math.hypot(t.x - s.x, t.z - s.z)).toBeGreaterThanOrEqual(c);
  });
});

/** A manager whose vehicles are stand-ins: `spawn` is the real one's contract (push and return), without three.js models. */
function fakeManager(): { m: DriveableManager; disposed: string[] } {
  const ctx = { events: { on: () => () => {} }, player: { alive: true } } as unknown as Ctx;
  const seats = { occupied: false } as never;
  const m = new DriveableManager(ctx, {} as never, seats, () => {});
  const disposed: string[] = [];
  let n = 0;
  (m as unknown as { spawn: unknown }).spawn = (id: DriveVehicleId) => {
    const tag = `${id}#${n++}`;
    const v = { tag, occupied: false, alive: true, dispose: () => disposed.push(tag), board: () => { v.occupied = true; return true; } };
    m.vehicles.push(v as never);
    return v;
  };
  return { m, disposed };
}

describe('terminal vehicle cap', () => {
  it('keeps 12: the 13th removes the oldest', () => {
    const { m, disposed } = fakeManager();
    const at = new THREE.Vector3();
    for (let i = 0; i < TERMINAL_VEHICLE_CAP; i++) m.spawnCapped('quad', at, 0, TERMINAL_VEHICLE_CAP);
    expect(m.cappedCount).toBe(12);
    expect(disposed).toEqual([]);
    m.spawnCapped('aegis', at, 0, TERMINAL_VEHICLE_CAP);
    expect(m.cappedCount).toBe(12);
    expect(disposed).toEqual(['quad#0']);
    expect(m.vehicles.map(v => (v as unknown as { tag: string }).tag)).not.toContain('quad#0');
  });

  it('never removes the one the player is in, and forgets vehicles cleared some other way', () => {
    const { m, disposed } = fakeManager();
    const at = new THREE.Vector3();
    m.spawnCapped('quad', at, 0, 3, true);
    expect((m.vehicles[0] as unknown as { occupied: boolean }).occupied).toBe(true);
    m.spawnCapped('moto', at, 0, 3);
    m.spawnCapped('moto', at, 0, 3);
    m.spawnCapped('jackal', at, 0, 3);
    expect(disposed).toEqual(['moto#1']);
    m.vehicles.length = 0;
    expect(m.cappedCount).toBe(0);
    m.spawnCapped('quad', at, 0, 3);
    expect(m.cappedCount).toBe(1);
  });
});

describe('pickFreeSpot (Opposition vehicles)', () => {
  const spots = [{ at: [0, 0, 0] }, { at: [50, 0, 0] }, { at: [100, 0, 0] }] as const;

  it('picks among the free spots only, by the roll', () => {
    const taken = [{ x: 51, z: 0 }];
    expect(pickFreeSpot(spots, 10, taken, 0)).toBe(0);
    expect(pickFreeSpot(spots, 10, taken, 0.99)).toBe(2);
  });

  it('is -1 with every spot taken', () => {
    expect(pickFreeSpot(spots, 10, [{ x: 0, z: 3 }, { x: 48, z: 0 }, { x: 100, z: -9 }], 0.5)).toBe(-1);
  });

  it('treats a vehicle at the clearance as clear', () => {
    expect(pickFreeSpot(spots.slice(0, 1), 10, [{ x: 10, z: 0 }], 0)).toBe(0);
  });
});
