import { describe, expect, it } from 'vitest';
import { MODS } from '../weapons/mods';
import { decodePose, DOING, encodePose, MOVES, PoseBuffer, type Pose } from './pose';
const pose = (seq = 1, x = 0): Pose => ({ seq, position: [x, 1, 2], velocity: [3, -4, 5], yaw: 0.5, pitch: -0.25, move: 'walk', weapon: 'pistol' });

describe('pose wire format', () => {
  it('round trips all locomotion states, fields, slots and uint32 wrap', () => {
    for (const move of MOVES) for (let slot = 0; slot < 4; slot++) {
      // The doing bits ride along: a stim, the laser, a charge and its mode (DOING).
      const p = { ...pose(0xffffffff), move, flags: (slot * 7 + 1) & 31 };
      const bytes = encodePose(p, slot);
      expect(bytes.byteLength).toBe(47);
      expect(decodePose(bytes)).toEqual({ slot, pose: p });
      const offset = new Uint8Array(bytes.byteLength + 12);
      offset.set(new Uint8Array(bytes), 7);
      expect(decodePose(offset.subarray(7, 7 + bytes.byteLength))).toEqual({ slot, pose: p });
    }
  });
  it('uses one count and one byte per valid mod, including empty kits and akimbo', () => {
    expect(DOING.ads).toBe(1);
    const p: Pose = { ...pose(), weapon: 'smg-ak', mods: ['smgAkimbo', 'suppressor', 'smgLight'], flags: DOING.ads | DOING.stim };
    const data = new Uint8Array(encodePose(p, 1));
    expect(data.length).toBe(41 + p.weapon.length + 4);
    const packet = new Uint8Array(data.length + 9);
    packet.set(data, 3);
    expect(decodePose(packet.subarray(3, 3 + data.length))).toEqual({ slot: 1, pose: p });
    expect(decodePose(encodePose({ ...p, mods: [] }, 1))!.pose.mods).toEqual([]);
    expect(decodePose(encodePose(pose(), 1))!.pose.mods).toBeUndefined();
    for (const { id, weapon } of Object.values(MODS)) {
      expect(decodePose(encodePose({ ...pose(), weapon, mods: [id] }, 0))!.pose.mods).toEqual([id]);
    }
  });
  it('refuses unknown, repeated, incompatible and excessive mods and corrupt kit lengths', () => {
    const p: Pose = { ...pose(), weapon: 'awl', mods: ['awlCan', 'awlBarrel'] };
    for (const mods of [['smgLight'], ['bogus'], ['awlAp', 'awlHp'], ['awlCan', 'awlCan'], Array(17).fill('awlCan')]) {
      expect(() => encodePose({ ...p, mods } as Pose, 0)).toThrow('Invalid pose');
    }
    const data = new Uint8Array(encodePose(p, 0));
    expect(decodePose(data.subarray(0, -1))).toBeNull();
    expect(decodePose(new Uint8Array([...data, 0]))).toBeNull();
    data[data.length - 1] = data[data.length - 2]!;
    expect(decodePose(data)).toBeNull();
    data[data.length - 1] = 255;
    expect(decodePose(data)).toBeNull();
    data[0] = 2;
    expect(decodePose(data)).toBeNull();
  });
  it('carries the katana guard and parry bits, alone and beside the others', () => {
    expect(DOING.guard).toBe(64);
    expect(DOING.parry).toBe(128);
    // New bits on the end: none of the older ones moved.
    expect(Object.values(DOING).filter(b => b !== DOING.guard && b !== DOING.parry).every(b => b < DOING.guard)).toBe(true);
    for (const flags of [DOING.guard, DOING.guard | DOING.parry, DOING.guard | DOING.stim | DOING.shield]) {
      const p = { ...pose(), weapon: 'sword', flags };
      const back = decodePose(encodePose(p, 2))!;
      expect(back.pose.flags).toBe(flags);
      expect((back.pose.flags! & DOING.guard) !== 0).toBe(true);
    }
    expect(decodePose(encodePose({ ...pose(), weapon: 'sword', flags: DOING.stim }, 1))!.pose.flags! & DOING.guard).toBe(0);
    expect(decodePose(encodePose({ ...pose(), weapon: 'sword', flags: DOING.guard }, 1))!.pose.flags! & DOING.parry).toBe(0);
  });
  it('drops malformed, truncated, wrong version, impossible and non-finite packets', () => {
    for (const data of [null, {}, 'pose', new ArrayBuffer(40), new ArrayBuffer(100)]) expect(decodePose(data)).toBeNull();
    for (const [byte, value] of [[0, 1], [1, 4], [2, MOVES.length], [3, 0]]) {
      const bytes = encodePose(pose(), 0);
      new DataView(bytes).setUint8(byte!, value!);
      expect(decodePose(bytes)).toBeNull();
    }
    for (const value of [NaN, Infinity, -Infinity, 10001]) {
      const bytes = encodePose(pose(), 0);
      new DataView(bytes).setFloat32(8, value, true);
      expect(decodePose(bytes)).toBeNull();
    }
    expect(() => encodePose({ ...pose(), weapon: 'x'.repeat(33) }, 0)).toThrow();
    expect(() => encodePose({ ...pose(), move: 'hack' as Pose['move'] }, 0)).toThrow();
  });
});

describe('100ms interpolation buffer', () => {
  it('holds the first and last poses, and interpolates position, velocity and pitch on receiver time', () => {
    const b = new PoseBuffer();
    expect(b.sample(0)).toBeNull();
    b.push(pose(1, 0), 1000);
    b.push({ ...pose(2, 4), pitch: 0.25, velocity: [7, 0, 1] }, 1100);
    expect(b.sample(1000)?.position[0]).toBe(0);
    expect(b.sample(1150)).toMatchObject({ position: [2, 1, 2], velocity: [5, -2, 3], pitch: 0 });
    expect(b.sample(10000)?.position[0]).toBe(4);
  });
  it('takes the short path around yaw wrap and drops duplicate/out of order poses', () => {
    const b = new PoseBuffer();
    b.push({ ...pose(0xfffffffe), yaw: Math.PI - 0.1 }, 0);
    expect(b.push(pose(0xfffffffe), 20)).toBe(false);
    expect(b.push(pose(0xfffffffd), 30)).toBe(false);
    expect(b.push({ ...pose(0), yaw: -Math.PI + 0.1 }, 100)).toBe(true);
    expect(b.sample(150)?.yaw).toBeCloseTo(Math.PI);
  });
  it('snaps teleports and keeps working across long streams and equal arrival times', () => {
    const b = new PoseBuffer();
    b.push(pose(1), 0);
    b.push(pose(2, 100), 50);
    expect(b.sample(50)?.position[0]).toBe(100);
    for (let i = 3; i < 100; i++) b.push(pose(i, 100 + i / 100), 50);
    expect(Number.isFinite(b.sample(151)?.position[0])).toBe(true);
    expect(b.sample(1000)?.seq).toBe(99);
  });
  it('switches weapon, mods and flags together and snaps to the first fresh pose after a stall', () => {
    const b = new PoseBuffer();
    const sword: Pose = { ...pose(1), weapon: 'sword', mods: ['swordEnergy'], flags: DOING.guard };
    const gun: Pose = { ...pose(2), weapon: 'smg', mods: ['smgLight'], flags: DOING.ads };
    b.push(sword, 0);
    expect(b.push(gun, NaN)).toBe(false);
    b.push(gun, 100);
    expect(b.sample(110)).toMatchObject(sword);
    expect(b.sample(180)).toMatchObject(gun);
    expect(b.sample(650)).toMatchObject({ weapon: 'smg', flags: 0, velocity: [0, 0, 0], position: gun.position });
    expect(b.latest()?.pose).toEqual(gun);
    expect(b.push({ ...sword, seq: 3, position: [8, 1, 2] }, 1100)).toBe(true);
    expect(b.sample(1100)).toMatchObject({ weapon: 'sword', flags: DOING.guard, position: [8, 1, 2] });
  });
  it('recovers when a reconnected peer resets its sequence number after a stale gap', () => {
    const b = new PoseBuffer();
    b.push(pose(500, 10), 1000);
    // Out-of-order within the live window is still dropped.
    expect(b.push(pose(1, 20), 1500)).toBe(false);
    // After a >2s silence (e.g. peer reloaded and restarted seq at 1), accept and snap cleanly.
    expect(b.push(pose(1, 20), 3600)).toBe(true);
    expect(b.sample(3700)).toMatchObject({ seq: 1, position: [20, 1, 2] });
  });
});
