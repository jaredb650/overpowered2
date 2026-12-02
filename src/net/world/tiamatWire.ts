/**
 * TIAMAT's pose on the wire: one fixed binary record, sent by the host 20 times a second on the unreliable `world` lane as a
 * side packet (context.ts `sendSideBytes`, kind `SIDE.tiamat`). Pure: no game imports beyond the record's shape, no
 * allocation once built. Layout (little endian), after the side packet's own 3-byte head:
 *
 *   off  size  field
 *     0     1  version (TIAMAT_POSE_VERSION)
 *     1     4  generation (u32): which deploy this is; a recalled or dead generation never comes back
 *     5     2  sequence (u16, wraps)
 *     7     4  host clock, ms (u32)
 *    11    12  root x, y, z (f32)
 *    23     2  yaw (i16, a half turn is 32767)
 *    25     6  velocity x, y, z (i16, cm/s)
 *    31     2  speed (u16, cm/s)
 *    33     2  flags (presentation.ts POSE_FLAG)
 *    35     1  controller action (TIAMAT_ACTIONS)
 *    36     1  model pose (TIAMAT_CLAW_ACTIONS)
 *    37     2  model pose phase (u16, 0..1)
 *    39     2  seconds into the action (u16, centiseconds)
 *    41     6  health, max health, shield integrity (u16 each)
 *    47    12  six angles (i16): head yaw/pitch, howitzer yaw/pitch, Vulcan yaw/pitch
 *    59    16  sixteen 0..1 model inputs (u8): POSE_UNITS
 *    75     1  beam charge or progress (u8)
 *    76    12  aim point (f32 x3)            only with POSE_FLAG.aim
 *     +     6  throw direction (i16 x3)      only with POSE_FLAG.throwDir
 *     +    24  both beams' far ends (f32 x6) only with POSE_FLAG.beams
 *
 * 76 bytes at rest; 118 with everything. With the 3-byte head: 79 to 121 bytes a packet.
 */
import { POSE_ANGLES, POSE_FLAG, POSE_UNITS, TIAMAT_ACTIONS, TIAMAT_CLAW_ACTIONS, type TiamatPoseState } from '../../allies/tiamat/presentation';

export const TIAMAT_POSE_VERSION = 1;
export const POSE_BASE_BYTES = 76;
export const POSE_MOST_BYTES = POSE_BASE_BYTES + 12 + 6 + 24;
/** Metres from the map's centre past which a position is not believed. */
const WORLD = 20_000;

/** The header of a record: which deploy, which packet, when. */
export interface PoseHead { gen: number; seq: number; at: number }

const toI16 = (x: number, scale: number): number => Math.max(-32767, Math.min(32767, Math.round(x * scale)));
const toU16 = (x: number, scale: number): number => Math.max(0, Math.min(65535, Math.round(x * scale)));
const toU8 = (x: number): number => Math.max(0, Math.min(255, Math.round(x * 255)));
const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const ANGLE = 32767 / Math.PI;

/** Bytes the record for this state takes. */
export function poseBytes(s: TiamatPoseState): number {
  return POSE_BASE_BYTES + (s.flags & POSE_FLAG.aim ? 12 : 0) + (s.flags & POSE_FLAG.throwDir ? 6 : 0) + (s.flags & POSE_FLAG.beams ? 24 : 0);
}

/** Writes the record at `into[at]`; returns the byte after it, or -1 if there is not room. */
export function encodePose(s: TiamatPoseState, head: PoseHead, into: DataView, at: number): number {
  const need = poseBytes(s);
  if (at < 0 || at + need > into.byteLength) return -1;
  let o = at;
  into.setUint8(o, TIAMAT_POSE_VERSION); o += 1;
  into.setUint32(o, head.gen >>> 0, true); o += 4;
  into.setUint16(o, head.seq & 0xffff, true); o += 2;
  into.setUint32(o, Math.max(0, Math.round(head.at)) >>> 0, true); o += 4;
  into.setFloat32(o, s.x, true); into.setFloat32(o + 4, s.y, true); into.setFloat32(o + 8, s.z, true); o += 12;
  into.setInt16(o, toI16(wrapAngle(s.yaw), ANGLE), true); o += 2;
  into.setInt16(o, toI16(s.vx, 100), true); into.setInt16(o + 2, toI16(s.vy, 100), true); into.setInt16(o + 4, toI16(s.vz, 100), true); o += 6;
  into.setUint16(o, toU16(s.speed, 100), true); o += 2;
  into.setUint16(o, s.flags & 0xffff, true); o += 2;
  into.setUint8(o, s.action & 0xff); o += 1;
  into.setUint8(o, s.claw & 0xff); o += 1;
  into.setUint16(o, toU16(Math.max(0, Math.min(1, s.clawPhase)), 65535), true); o += 2;
  into.setUint16(o, toU16(s.actionClock, 100), true); o += 2;
  into.setUint16(o, toU16(s.hp, 1), true); into.setUint16(o + 2, toU16(s.maxHp, 1), true); into.setUint16(o + 4, toU16(s.shield, 1), true); o += 6;
  for (let i = 0; i < POSE_ANGLES.length; i++, o += 2) into.setInt16(o, toI16(wrapAngle(s.angles[i]!), ANGLE), true);
  for (let i = 0; i < POSE_UNITS.length; i++, o += 1) into.setUint8(o, toU8(s.units[i]!));
  into.setUint8(o, toU8(s.beam)); o += 1;
  if (s.flags & POSE_FLAG.aim) { into.setFloat32(o, s.aim.x, true); into.setFloat32(o + 4, s.aim.y, true); into.setFloat32(o + 8, s.aim.z, true); o += 12; }
  if (s.flags & POSE_FLAG.throwDir) {
    into.setInt16(o, toI16(s.throwDir.x, 32767), true); into.setInt16(o + 2, toI16(s.throwDir.y, 32767), true); into.setInt16(o + 4, toI16(s.throwDir.z, 32767), true); o += 6;
  }
  if (s.flags & POSE_FLAG.beams) {
    into.setFloat32(o, s.beamL.x, true); into.setFloat32(o + 4, s.beamL.y, true); into.setFloat32(o + 8, s.beamL.z, true);
    into.setFloat32(o + 12, s.beamR.x, true); into.setFloat32(o + 16, s.beamR.y, true); into.setFloat32(o + 20, s.beamR.z, true); o += 24;
  }
  return o;
}

const okPoint = (x: number, y: number, z: number): boolean =>
  Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) && Math.abs(x) < WORLD && Math.abs(y) < WORLD && Math.abs(z) < WORLD;

/**
 * Reads a record from `bytes` (another browser's: anything may be in it). Fills `head` and `out` and returns true, or
 * returns false and leaves `out` as it may be (never use it then): wrong version or length, a number out of range, an
 * unknown action or pose.
 */
export function decodePose(bytes: Uint8Array, head: PoseHead, out: TiamatPoseState): boolean {
  if (bytes.byteLength < POSE_BASE_BYTES || bytes.byteLength > POSE_MOST_BYTES) return false;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint8(0) !== TIAMAT_POSE_VERSION) return false;
  const flags = v.getUint16(33, true);
  const want = POSE_BASE_BYTES + (flags & POSE_FLAG.aim ? 12 : 0) + (flags & POSE_FLAG.throwDir ? 6 : 0) + (flags & POSE_FLAG.beams ? 24 : 0);
  if (bytes.byteLength !== want || flags > 0x3fff) return false;
  const action = v.getUint8(35), claw = v.getUint8(36);
  if (action >= TIAMAT_ACTIONS.length || claw >= TIAMAT_CLAW_ACTIONS.length) return false;
  const x = v.getFloat32(11, true), y = v.getFloat32(15, true), z = v.getFloat32(19, true);
  if (!okPoint(x, y, z)) return false;
  const maxHp = v.getUint16(43, true);
  if (maxHp <= 0) return false;
  head.gen = v.getUint32(1, true);
  head.seq = v.getUint16(5, true);
  head.at = v.getUint32(7, true);
  out.x = x; out.y = y; out.z = z;
  out.yaw = v.getInt16(23, true) / ANGLE;
  out.vx = v.getInt16(25, true) / 100; out.vy = v.getInt16(27, true) / 100; out.vz = v.getInt16(29, true) / 100;
  out.speed = v.getUint16(31, true) / 100;
  out.flags = flags;
  out.action = action;
  out.claw = claw;
  out.clawPhase = v.getUint16(37, true) / 65535;
  out.actionClock = v.getUint16(39, true) / 100;
  out.hp = Math.min(v.getUint16(41, true), maxHp);
  out.maxHp = maxHp;
  out.shield = v.getUint16(45, true);
  let o = 47;
  for (let i = 0; i < POSE_ANGLES.length; i++, o += 2) out.angles[i] = v.getInt16(o, true) / ANGLE;
  for (let i = 0; i < POSE_UNITS.length; i++, o += 1) out.units[i] = v.getUint8(o) / 255;
  out.beam = v.getUint8(o) / 255; o += 1;
  if (flags & POSE_FLAG.aim) {
    const ax = v.getFloat32(o, true), ay = v.getFloat32(o + 4, true), az = v.getFloat32(o + 8, true);
    if (!okPoint(ax, ay, az)) return false;
    out.aim.set(ax, ay, az); o += 12;
  }
  if (flags & POSE_FLAG.throwDir) {
    out.throwDir.set(v.getInt16(o, true) / 32767, v.getInt16(o + 2, true) / 32767, v.getInt16(o + 4, true) / 32767);
    if (out.throwDir.lengthSq() < 1e-6) out.throwDir.set(0, 0, 1); else out.throwDir.normalize();
    o += 6;
  }
  if (flags & POSE_FLAG.beams) {
    const lx = v.getFloat32(o, true), ly = v.getFloat32(o + 4, true), lz = v.getFloat32(o + 8, true);
    const rx = v.getFloat32(o + 12, true), ry = v.getFloat32(o + 16, true), rz = v.getFloat32(o + 20, true);
    if (!okPoint(lx, ly, lz) || !okPoint(rx, ry, rz)) return false;
    out.beamL.set(lx, ly, lz); out.beamR.set(rx, ry, rz);
  }
  return true;
}

/** True when sequence `a` is newer than `b`, across the u16 wrap. */
export const seqNewer = (a: number, b: number): boolean => ((a - b) & 0xffff) !== 0 && ((a - b) & 0xffff) < 0x8000;
