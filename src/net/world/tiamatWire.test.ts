/**
 * TIAMAT's pose record (tiamatWire.ts): every variant round-trips at the wire's precision, from any offset of any buffer,
 * at the sizes the notes give; anything else another browser might send is refused without throwing.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createPoseState, POSE_FLAG, TIAMAT_ACTIONS, TIAMAT_CLAW_ACTIONS, type TiamatPoseState } from '../../allies/tiamat/presentation';
import { decodePose, encodePose, POSE_BASE_BYTES, POSE_MOST_BYTES, poseBytes, seqNewer, TIAMAT_POSE_VERSION, type PoseHead } from './tiamatWire';

function sample(flags: number): TiamatPoseState {
  const s = createPoseState();
  s.x = 123.25; s.y = -4.5; s.z = -987.75; s.yaw = 2.5;
  s.vx = 6.8; s.vy = -12.34; s.vz = 0.01; s.speed = 10.8;
  s.flags = flags; s.action = TIAMAT_ACTIONS.indexOf('car_hold'); s.claw = TIAMAT_CLAW_ACTIONS.indexOf('car_hold');
  s.clawPhase = 0.4321; s.actionClock = 1.23; s.hp = 4321; s.maxHp = 6500; s.shield = 987; s.beam = 0.75;
  for (let i = 0; i < s.units.length; i++) s.units[i] = i / (s.units.length - 1);
  for (let i = 0; i < s.angles.length; i++) s.angles[i] = -1.4 + i * 0.5;
  s.aim.set(10, 20, 30); s.throwDir.set(0, 0.6, 0.8); s.beamL.set(-50.5, 1, 2); s.beamR.set(51, 2, -3);
  return s;
}

const near = (a: number, b: number, eps: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(eps);

describe('TIAMAT pose wire', () => {
  for (const [name, flags] of [
    ['at rest', POSE_FLAG.grounded | POSE_FLAG.alive],
    ['aiming', POSE_FLAG.grounded | POSE_FLAG.alive | POSE_FLAG.aim],
    ['throwing', POSE_FLAG.alive | POSE_FLAG.throwDir],
    ['firing his beams', POSE_FLAG.alive | POSE_FLAG.beams | POSE_FLAG.beamFire | POSE_FLAG.beamWall],
    ['everything', 0x3fff],
  ] as const) {
    it(`round-trips ${name}, at the wire's precision, from an odd offset`, () => {
      const s = sample(flags);
      const buffer = new ArrayBuffer(POSE_MOST_BYTES + 37);
      const view = new DataView(buffer);
      const end = encodePose(s, { gen: 0xfffffffe, seq: 0xffff, at: 0xfffffff0 }, view, 13);
      expect(end - 13).toBe(poseBytes(s));
      const head: PoseHead = { gen: 0, seq: 0, at: 0 };
      const out = createPoseState();
      expect(decodePose(new Uint8Array(buffer, 13, end - 13), head, out)).toBe(true);
      expect(head).toEqual({ gen: 0xfffffffe, seq: 0xffff, at: 0xfffffff0 });
      expect([out.x, out.y, out.z]).toEqual([s.x, s.y, s.z]);
      near(out.yaw, s.yaw, 1e-4);
      near(out.vx, s.vx, 0.01); near(out.vy, s.vy, 0.01); near(out.speed, s.speed, 0.01);
      expect(out.flags).toBe(flags);
      expect([out.action, out.claw, out.hp, out.maxHp, out.shield]).toEqual([s.action, s.claw, s.hp, s.maxHp, s.shield]);
      near(out.clawPhase, s.clawPhase, 1e-4); near(out.actionClock, s.actionClock, 0.01); near(out.beam, s.beam, 1 / 255);
      for (let i = 0; i < s.units.length; i++) near(out.units[i]!, s.units[i]!, 1 / 255);
      for (let i = 0; i < s.angles.length; i++) near(out.angles[i]!, s.angles[i]!, 1e-4);
      if (flags & POSE_FLAG.aim) expect(out.aim.toArray()).toEqual([10, 20, 30]);
      if (flags & POSE_FLAG.throwDir) { near(out.throwDir.y, 0.6, 1e-3); near(out.throwDir.z, 0.8, 1e-3); }
      if (flags & POSE_FLAG.beams) { expect(out.beamL.toArray()).toEqual([-50.5, 1, 2]); expect(out.beamR.toArray()).toEqual([51, 2, -3]); }
    });
  }

  it('is 76 bytes at rest and 118 with everything (79 and 121 with the side packet head)', () => {
    expect(POSE_BASE_BYTES).toBe(76);
    expect(POSE_MOST_BYTES).toBe(118);
    expect(poseBytes(sample(0))).toBe(76);
    expect(poseBytes(sample(0x3fff))).toBe(118);
  });

  it('refuses a short buffer to write into', () => {
    const view = new DataView(new ArrayBuffer(40));
    expect(encodePose(sample(0), { gen: 1, seq: 1, at: 1 }, view, 0)).toBe(-1);
  });

  it('refuses another version, a wrong length, an unknown action or pose, no max health, a place off the map', () => {
    const good = (): Uint8Array => {
      const buffer = new ArrayBuffer(POSE_MOST_BYTES);
      const end = encodePose(sample(POSE_FLAG.aim), { gen: 3, seq: 4, at: 5 }, new DataView(buffer), 0);
      return new Uint8Array(buffer, 0, end);
    };
    const head: PoseHead = { gen: 0, seq: 0, at: 0 };
    const out = createPoseState();
    expect(decodePose(good(), head, out)).toBe(true);
    const bad = (edit: (b: Uint8Array, v: DataView) => Uint8Array | void) => {
      const b = good();
      const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
      return decodePose(edit(b, v) ?? b, head, out);
    };
    expect(bad(b => { b[0] = TIAMAT_POSE_VERSION + 1; })).toBe(false);
    expect(bad(b => b.subarray(0, b.byteLength - 1))).toBe(false);
    expect(bad((_b, v) => { v.setUint16(33, 0, true); })).toBe(false); // the aim's bytes are still there
    expect(bad(b => { b[35] = TIAMAT_ACTIONS.length; })).toBe(false);
    expect(bad(b => { b[36] = 255; })).toBe(false);
    expect(bad((_b, v) => { v.setUint16(43, 0, true); })).toBe(false);
    expect(bad((_b, v) => { v.setFloat32(11, NaN, true); })).toBe(false);
    expect(bad((_b, v) => { v.setFloat32(76, 1e9, true); })).toBe(false);
    expect(decodePose(new Uint8Array(0), head, out)).toBe(false);
  });

  it('never throws and never lets out a number off its range, whatever the bytes', () => {
    fc.assert(fc.property(fc.uint8Array({ minLength: 0, maxLength: 140 }), bytes => {
      const head: PoseHead = { gen: 0, seq: 0, at: 0 };
      const out = createPoseState();
      if (bytes.byteLength > 0) bytes[0] = TIAMAT_POSE_VERSION;
      const ok = decodePose(bytes, head, out);
      if (!ok) return;
      expect(out.action).toBeLessThan(TIAMAT_ACTIONS.length);
      expect(out.claw).toBeLessThan(TIAMAT_CLAW_ACTIONS.length);
      expect(out.hp).toBeLessThanOrEqual(out.maxHp);
      for (const v of [out.x, out.y, out.z]) expect(Math.abs(v)).toBeLessThan(20000);
      for (const u of out.units) expect(u >= 0 && u <= 1).toBe(true);
    }), { numRuns: 4000 });
  });

  it('round-trips any state the host can hold', () => {
    const f = (lim: number) => fc.float({ min: Math.fround(-lim), max: Math.fround(lim), noNaN: true });
    fc.assert(fc.property(f(9000), f(9000), f(9000), f(Math.PI), fc.integer({ min: 0, max: 0x3fff }), fc.integer({ min: 0, max: 0xffffffff }), (x, y, z, yaw, flags, gen) => {
      const s = sample(flags);
      s.x = x; s.y = y; s.z = z; s.yaw = yaw;
      const buffer = new ArrayBuffer(POSE_MOST_BYTES);
      const end = encodePose(s, { gen, seq: gen & 0xffff, at: gen }, new DataView(buffer), 0);
      const head: PoseHead = { gen: 0, seq: 0, at: 0 };
      const out = createPoseState();
      expect(decodePose(new Uint8Array(buffer, 0, end), head, out)).toBe(true);
      expect(head.gen).toBe(gen);
      expect([out.x, out.y, out.z]).toEqual([Math.fround(x), Math.fround(y), Math.fround(z)]);
      expect(Math.abs(Math.atan2(Math.sin(out.yaw - yaw), Math.cos(out.yaw - yaw)))).toBeLessThan(2e-4);
    }), { numRuns: 1000 });
  });

  it('orders sequence numbers across the wrap', () => {
    expect(seqNewer(1, 0xffff)).toBe(true);
    expect(seqNewer(0xffff, 1)).toBe(false);
    expect(seqNewer(5, 5)).toBe(false);
    expect(seqNewer(0x8000 + 4, 5)).toBe(true);
  });
});
