/** The pose lane. Little endian, bounded and versioned; no browser or account identifiers. */
import type { ModId } from '../core/gameplay';
import { MOD_ORDER, MODS, modsClash } from '../weapons/mods';

export const POSE_HZ = 20;
export const POSE_MS = 1000 / POSE_HZ;
export const INTERPOLATION_MS = 100;
/**
 * `wallrun` is a wall on the left, `wallrunR` on the right. `downed` is co-op's crawl, `revive` kneeling over a friend. `jet` is
 * airborne with Jump Jet burning. `hang` is on a ledge by the hands, `peek` popped up over it, `pipe` on a pipe or column. `roll` is over the shoulder out of
 * a landing, `perch` crouched on the end of a post. New moves go on the end, so the old ones keep their numbers.
 */
export const MOVES = ['walk', 'sprint', 'crouch', 'slide', 'airborne', 'wallrun', 'downed', 'mantle', 'wallrunR', 'revive', 'jet', 'hang', 'peek', 'pipe', 'roll', 'perch'] as const;
export type Move = typeof MOVES[number];
/** Down on the haunches, feet on something: crouched, over the shoulder, or on the end of a post. */
export const isLow = (move: Move): boolean => move === 'crouch' || move === 'roll' || move === 'perch';
export interface Pose {
  seq: number;
  position: [number, number, number];
  velocity: [number, number, number];
  yaw: number;
  pitch: number;
  move: Move;
  weapon: string;
  /** Fitted to this weapon only. An empty list clears the kit. Older peers omit the field. */
  mods?: readonly ModId[];
  /**
   * What they are doing with the gun besides firing it (`DOING`), as bits: states that last, so one lost pose costs nothing
   * and none can stick. Other players draw them (weapons/watch.ts `doing`). Unset reads as 0.
   */
  flags?: number;
}
/** The bits of `Pose.flags`. Bit 1 is aim down sights. Reload has its own event. `guard`: the katana's guard is up; `parry`: parry click window open. */
export const DOING = { ads: 1, stim: 2, laser: 4, charge: 8, ball: 16, shield: 32, guard: 64, parry: 128 } as const;
const STALL_MS = 500;
const LEGACY = 2;
const WITH_MODS = 3;
const MAX_MODS = 16;
// The lobby checks builds before admission. A one-byte index within this weapon's MOD_ORDER
// is enough even when the whole catalogue grows past 255. Berserk also sends the -ak tag.
const byWeapon = new Map<string, ModId[]>();
for (const id of MOD_ORDER) {
  const weapon = MODS[id].weapon;
  if (!byWeapon.has(weapon)) byWeapon.set(weapon, []);
  byWeapon.get(weapon)!.push(id);
}
function catalogue(weapon: string): readonly ModId[] {
  return byWeapon.get(weapon.endsWith('-ak') ? weapon.slice(0, -3) : weapon) ?? [];
}

export function equippedMods(weapon: string, fitted?: ReadonlySet<ModId>): ModId[] {
  return fitted ? catalogue(weapon).filter(id => fitted.has(id)).sort() : [];
}

/** The reliable held event uses the same limits and fit rules as poses. */
export function validMods(weapon: string, mods: unknown): mods is ModId[] {
  if (!Array.isArray(mods) || mods.length > MAX_MODS) return false;
  const allowed = catalogue(weapon);
  for (let i = 0; i < mods.length; i++) {
    const id = mods[i];
    if (!allowed.includes(id)) return false;
    for (let j = 0; j < i; j++) if (id === mods[j] || modsClash(id, mods[j])) return false;
  }
  return true;
}
const HEADER = 41;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

/** Slot is assigned by the host's roster, never claimed by a guest. 41 byte header + weapon id, then in v3 a count and one byte per mod. */
export function encodePose(p: Pose, slot: number): ArrayBuffer {
  const weapon = encoder.encode(p.weapon);
  if (weapon.length > 32 || slot < 0 || slot > 3 || !Number.isInteger(slot)) throw new Error('Invalid pose');
  const mods = p.mods;
  if (mods !== undefined && (!Array.isArray(mods) || mods.length > MAX_MODS)) throw new Error('Invalid pose');
  const end = HEADER + weapon.length;
  const data = new ArrayBuffer(end + (mods ? 1 + mods.length : 0));
  const v = new DataView(data);
  v.setUint8(0, mods ? WITH_MODS : LEGACY);
  v.setUint8(1, slot);
  v.setUint8(2, MOVES.indexOf(p.move));
  v.setUint8(3, weapon.length);
  v.setUint32(4, p.seq, true);
  [...p.position, ...p.velocity, p.yaw, p.pitch].forEach((n, i) => v.setFloat32(8 + i * 4, n, true));
  v.setUint8(40, (p.flags ?? 0) & 255);
  new Uint8Array(data, HEADER).set(weapon);
  if (mods) {
    const allowed = catalogue(p.weapon);
    v.setUint8(end, mods.length);
    for (let i = 0; i < mods.length; i++) {
      const index = allowed.indexOf(mods[i]!);
      if (index < 0 || index > 255) throw new Error('Invalid pose');
      v.setUint8(end + 1 + i, index);
    }
  }
  if (!decodePose(data)) throw new Error('Invalid pose');
  return data;
}

export function decodePose(data: unknown): { slot: number; pose: Pose } | null {
  // trystero receives binary actions as Uint8Array, including slices into a larger backing buffer.
  const bytes = data instanceof ArrayBuffer ? new Uint8Array(data)
    : data instanceof Uint8Array ? data : null;
  if (!bytes || bytes.byteLength < HEADER || bytes.byteLength > HEADER + 32 + 1 + MAX_MODS) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = v.getUint8(0), length = v.getUint8(3), end = HEADER + length;
  if (v.getUint8(1) > 3 || v.getUint8(2) >= MOVES.length || length < 1 || length > 32) return null;
  if (version === WITH_MODS) {
    if (end >= bytes.length || bytes[end]! > MAX_MODS || bytes.length !== end + 1 + bytes[end]!) return null;
  } else if (version !== LEGACY || bytes.length !== end) return null;
  const n = Array.from({ length: 8 }, (_, i) => v.getFloat32(8 + i * 4, true));
  if (n.some(x => !Number.isFinite(x)) || n.slice(0, 3).some(x => Math.abs(x) > 10000)
    || n.slice(3, 6).some(x => Math.abs(x) > 1000) || Math.abs(n[6]!) > Math.PI * 2 + 0.01 || Math.abs(n[7]!) > Math.PI) return null;
  let weapon: string;
  try { weapon = decoder.decode(bytes.subarray(HEADER, end)); } catch { return null; }
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(weapon)) return null;
  let mods: ModId[] | undefined;
  if (version === WITH_MODS) {
    const allowed = catalogue(weapon);
    mods = [];
    for (let i = end + 1; i < bytes.length; i++) {
      const id = allowed[bytes[i]!];
      if (!id) return null;
      mods.push(id);
    }
    if (!validMods(weapon, mods)) return null;
  }
  return { slot: v.getUint8(1), pose: { seq: v.getUint32(4, true), position: n.slice(0, 3) as Pose['position'],
    velocity: n.slice(3, 6) as Pose['velocity'], yaw: n[6]!, pitch: n[7]!, move: MOVES[v.getUint8(2)]!, weapon, ...(mods ? { mods } : {}), ...(v.getUint8(40) ? { flags: v.getUint8(40) } : {}) } };
}

/** Arrival-time timeline: no assumption that peers' performance.now clocks agree. Never extrapolates a stale player. */
export class PoseBuffer {
  private frames: { at: number; pose: Pose }[] = [];
  private stopped: Pose | null = null;
  push(pose: Pose, at: number): boolean {
    if (!Number.isFinite(at)) return false;
    const last = this.frames.at(-1);
    // A peer that reloaded starts its sequence over at 0. Otherwise only advance, even across wrap.
    if (last && !(at - last.at > 2000 && pose.seq < 16)) {
      const delta = (pose.seq - last.pose.seq) >>> 0;
      if (delta === 0 || delta >= 0x80000000) return false;
    }
    this.stopped = null;
    // A resumed stream must not blend through a frozen interval or keep the old gun and guard.
    if (last && at - last.at > STALL_MS) {
      this.frames = [{ at, pose }];
      return true;
    }
    // Teleports snap instead of drawing a body through walls; allow fast dashes (~26 m/s) across brief packet loss.
    const snap = last ? Math.max(10, 35 * Math.min(1, Math.max(0, at - last.at) / 1000)) : 10;
    if (last && Math.hypot(...pose.position.map((n, i) => n - last.pose.position[i]!) as [number, number, number]) > snap) this.frames = [];
    this.frames.push({ at: last ? Math.max(at, last.at + 0.01) : at, pose });
    if (this.frames.length > 32) this.frames.shift();
    return true;
  }
  /** Nothing new for `ms`: a frozen tab, a dropped link. The body is hidden rather than left standing as a statue. */
  stale(now: number, ms = 3000): boolean {
    const last = this.frames.at(-1);
    return !last || now - last.at > ms;
  }

  /** The newest pose and when it arrived, untouched by the playback delay. Null before the first. */
  latest(): { at: number; pose: Pose } | null {
    return this.frames.at(-1) ?? null;
  }

  sample(now: number): Pose | null {
    // Hold the last location during a stall. Stop running in place, burning a jet or aiming
    // until the next packet. Leave latest() untouched for sequence and hit checks.
    const last = this.frames.at(-1);
    if (last && now - last.at > STALL_MS) {
      const move = last.pose.move;
      const resting = move === 'downed' || move === 'crouch' || move === 'hang' || move === 'pipe' || move === 'perch';
      return this.stopped ??= { ...last.pose, velocity: [0, 0, 0], move: resting ? move : 'walk', flags: 0 };
    }
    const target = now - INTERPOLATION_MS;
    while (this.frames.length > 2 && this.frames[1]!.at <= target) this.frames.shift();
    const a = this.frames[0];
    if (!a) return null;
    const b = this.frames[1];
    if (!b || target <= a.at) return a.pose;
    if (target >= b.at) return b.pose;
    const t = (target - a.at) / (b.at - a.at);
    const lerp = (x: number, y: number) => x + (y - x) * t;
    const angle = Math.atan2(Math.sin(b.pose.yaw - a.pose.yaw), Math.cos(b.pose.yaw - a.pose.yaw));
    return { ...(t < 0.5 ? a.pose : b.pose), position: a.pose.position.map((x, i) => lerp(x, b.pose.position[i]!)) as Pose['position'],
      velocity: a.pose.velocity.map((x, i) => lerp(x, b.pose.velocity[i]!)) as Pose['velocity'],
      yaw: a.pose.yaw + angle * t, pitch: lerp(a.pose.pitch, b.pose.pitch) };
  }
}
