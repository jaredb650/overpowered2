/**
 * A flying kick that kills tears the man apart (owner, 2026-12-06: "the sound for killing someone with a kick is super
 * violent, but then you see their body and it's pretty much untouched. They should rip apart as they fly").
 *
 * When a flying move kills (`FLYING_KILL_SOURCES`: the dive kick, the flying side kick, the flying knee, the tornado, the
 * wall kick, the dash kick, the boost kick and the vault kick), the damage model (enemies/damage.ts `kill`) always throws a
 * thick blood puff at the boot and leaves a blood trail off the body while it flies (enemies/kickKills.ts), and does one of:
 *
 * - `limbs`: one or two limbs ripped off and flung along the kick with him;
 * - `head`: his head bursts;
 * - `chest`: a hole punched through his chest front to back along the kick (gore `blowOut`: ribs, a lung or the heart out
 *   of the back, the inside open to the spine);
 * - `mix`: one limb off and the chest hole.
 *
 * Weights by move in `KICK_GORE_WEIGHTS`: the knee and the dive kick favour the chest hole and the head, the side kick and the
 * boost kick the limbs.
 *
 * Wall splat (owner, 2026-12-06): when a kick-killed body hits a wall, or a wall splat kills a live man, it never gibs into
 * organs/giblets. Instead it leaves a big speed-scaled blood splatter on the wall (`wallSplatterSize`: 1.0 m at 10 m/s to
 * 2.5 m at 40+ m/s), a short blood spray burst off the wall, and speed-scaled extra damage (`rollSplatGore`) using only what
 * the body still has:
 * - v < 12 m/s: splatter only;
 * - 12 <= v < 28 m/s: 45% head burst if head is still on, else one remaining limb (preferring the wall-facing side);
 * - v >= 28 m/s: head burst if head is still on, plus 1–2 remaining limbs knocked off (or 15% waist split instead of limbs).
 *
 * Co-op: the host's roll is sent on the wire (`packKickGore`, `packSplatGore`, `packKickWire`, net/world/hits.ts `kg` on
 * `kill` and `ksplat`), so every screen applies the host's exact outcome.
 */
import type { GoreRegion } from '../../characters/rig';

export type KickGoreKind = 'limbs' | 'head' | 'chest' | 'mix';

/** On the wire by index + 1 (0 is none): add at the end only. */
export const KICK_GORE_KINDS: readonly KickGoreKind[] = ['limbs', 'head', 'chest', 'mix'];

/** The limbs a kick can rip off, bit i of `KickGore.limbs` / `KickSplatGore.limbs` for entry i. On the wire: add at the end only. */
export const KICK_GORE_LIMBS: readonly GoreRegion[] = ['armL', 'armR', 'legL', 'legR'];

/** The kicks whose kill tears the man apart: every airborne or launching kick (damage sources). */
export const FLYING_KILL_SOURCES: ReadonlySet<string> = new Set([
  'diveKick', 'sideKick', 'flyingKnee', 'kneeSolo', 'tornado', 'wallKick', 'kickDash', 'kickBoost', 'kickVault',
]);

/** Weights of [limbs, head, chest, mix] by damage source; the rest take `default` (the owner's 35 / 25 / 25 / 15). */
export const KICK_GORE_WEIGHTS: Readonly<Record<string, readonly [number, number, number, number]>> = {
  default: [35, 25, 25, 15],
  flyingKnee: [15, 35, 40, 10],
  kneeSolo: [15, 35, 40, 10],
  diveKick: [15, 35, 40, 10],
  sideKick: [55, 15, 15, 15],
  kickBoost: [55, 15, 15, 15],
};

/** Chance that `limbs` takes two limbs rather than one. */
export const TWO_LIMBS = 0.45;

/** Wall splat speed bands (m/s) and probabilities. */
export const SPLAT_MED_SPEED = 12;
export const SPLAT_HIGH_SPEED = 28;
export const SPLAT_MED_HEAD_CHANCE = 0.45;
export const SPLAT_HIGH_SPLIT_CHANCE = 0.15;
export const SPLAT_HIGH_TWO_LIMBS = 0.5;
/** Wall splatter diameter (m): 1.0 m at 10 m/s, 2.5 m at 40 m/s and above. */
export const SPLAT_SIZE_MIN = 0.85;
export const SPLAT_SIZE_AT_10 = 1.0;
export const SPLAT_SIZE_AT_40 = 2.5;
/** Wall splat `DamageInfo.force` carries impact speed in tenths of m/s (120 = 12 m/s, 600 = 60 m/s). */
export const SPLAT_FORCE_PER_SPEED = 10;

/** What a flying kick's kill does to the body. */
export interface KickGore {
  kind: KickGoreKind;
  /** Bit i: `KICK_GORE_LIMBS[i]` comes off. Empty for `head` and `chest`. */
  limbs: number;
}

/** What a wall splat adds to the body (never a full gib). */
export interface KickSplatGore {
  head: boolean;
  /** Bit i: `KICK_GORE_LIMBS[i]` comes off. Always 0 when `split` is true. */
  limbs: number;
  /** Whole-body split in half at the waist (`sever('abdomen')`), replacing limbs. */
  split: boolean;
}

/** What parts the body still has when it strikes a wall. */
export interface SplatBodyState {
  hasHead: boolean;
  /** Bitmask of remaining limbs in `KICK_GORE_LIMBS` order (bits 0..3). */
  limbs: number;
  /** Remaining limb index (0..3) on the side that struck the wall, or -1 if none / no preference. */
  preferredLimb?: number;
  /** Whether the torso can be split in half at the waist (non-machine, abdomen intact). */
  canSplit?: boolean;
}

/** True for a damage source whose kill tears the man apart. */
export const tearsOnKill = (source: string): boolean => FLYING_KILL_SOURCES.has(source);

/** Wall blood splatter size (metres across) for an impact speed (m/s): 1.0 m at 10 m/s, 2.5 m at 40+ m/s. */
export function wallSplatterSize(speed: number): number {
  const s = SPLAT_SIZE_AT_10 + ((speed - 10) / 30) * (SPLAT_SIZE_AT_40 - SPLAT_SIZE_AT_10);
  return Math.min(SPLAT_SIZE_AT_40, Math.max(SPLAT_SIZE_MIN, s));
}

/** Impact speed (m/s) carried by a `wallSplat` hit's `force` (tenths of m/s). */
export const splatSpeedOfForce = (force: number): number => Math.max(0, force / SPLAT_FORCE_PER_SPEED);

/** A small seeded generator (mulberry32): the same numbers for the same seed on every screen. */
export function kickGoreRoll(seed: number): () => number {
  let a = (Math.imul(seed | 0, 0x9e3779b1) ^ 0x6b1f2c3d) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The outcome of a flying kick's kill by `source`, or null for a source that does not tear (`tearsOnKill`). `force`, a kind's
 * name, makes it that kind (the lab's `DevFlags.kickGore`); anything else is ignored.
 */
export function rollKickGore(source: string, rnd: () => number, force = ''): KickGore | null {
  if (!tearsOnKill(source)) return null;
  const w = KICK_GORE_WEIGHTS[source] ?? KICK_GORE_WEIGHTS.default!;
  const total = w[0] + w[1] + w[2] + w[3];
  let r = rnd() * total;
  let i = 0;
  while (i < 3 && r >= w[i]!) {
    r -= w[i]!;
    i++;
  }
  const forced = KICK_GORE_KINDS.indexOf(force as KickGoreKind);
  if (forced >= 0) i = forced;
  const kind = KICK_GORE_KINDS[i]!;
  let limbs = 0;
  const count = kind === 'limbs' ? (rnd() < TWO_LIMBS ? 2 : 1) : kind === 'mix' ? 1 : 0;
  while (bitCount(limbs) < count) limbs |= 1 << Math.min(KICK_GORE_LIMBS.length - 1, Math.floor(rnd() * KICK_GORE_LIMBS.length));
  return { kind, limbs };
}

/**
 * Extra damage dealt by a wall splat at impact speed `speed` (m/s), using only what `body` still has.
 * - v < 12 m/s: splatter only (`head: false, limbs: 0, split: false`).
 * - 12 <= v < 28 m/s: exactly one extra wound (45% head burst if head is on, else one remaining limb, preferring wall side).
 * - v >= 28 m/s: head burst if head is on, plus 15% torso waist split instead of limbs, else 1 or 2 remaining limbs.
 */
export function rollSplatGore(speed: number, body: SplatBodyState, rnd: () => number): KickSplatGore {
  if (speed < SPLAT_MED_SPEED) return { head: false, limbs: 0, split: false };
  const avail = body.limbs & 15;
  const pref = body.preferredLimb !== undefined && body.preferredLimb >= 0 && body.preferredLimb < KICK_GORE_LIMBS.length
    && (avail & (1 << body.preferredLimb)) !== 0
    ? body.preferredLimb
    : -1;

  if (speed < SPLAT_HIGH_SPEED) {
    if (body.hasHead && rnd() < SPLAT_MED_HEAD_CHANCE) return { head: true, limbs: 0, split: false };
    return { head: false, limbs: pickRemainingLimbs(avail, pref, 1, rnd), split: false };
  }

  const head = body.hasHead;
  if (body.canSplit && rnd() < SPLAT_HIGH_SPLIT_CHANCE) return { head, limbs: 0, split: true };
  const want = rnd() < SPLAT_HIGH_TWO_LIMBS ? 2 : 1;
  return { head, limbs: pickRemainingLimbs(avail, pref, want, rnd), split: false };
}

function pickRemainingLimbs(avail: number, preferred: number, count: number, rnd: () => number): number {
  let pool = avail & 15;
  let picked = 0;
  for (let n = 0; n < count && pool !== 0; n++) {
    if (n === 0 && preferred >= 0 && (pool & (1 << preferred)) !== 0) {
      picked |= 1 << preferred;
      pool &= ~(1 << preferred);
      continue;
    }
    const left = bitCount(pool);
    let pick = Math.min(left - 1, Math.floor(rnd() * left));
    for (let i = 0; i < KICK_GORE_LIMBS.length; i++) {
      if ((pool & (1 << i)) === 0) continue;
      if (pick === 0) {
        picked |= 1 << i;
        pool &= ~(1 << i);
        break;
      }
      pick--;
    }
  }
  return picked;
}

function bitCount(n: number): number {
  let c = 0;
  for (let b = n; b !== 0; b &= b - 1) c++;
  return c;
}

/** One whole number for the wire: 0 none, else the kind's index + 1 in bits 0..2 and the limb mask in bits 3..6. */
export function packKickGore(g: KickGore | null | undefined): number {
  if (!g) return 0;
  const kind = KICK_GORE_KINDS.indexOf(g.kind);
  if (kind < 0) return 0;
  return (kind + 1) | ((g.limbs & 15) << 3);
}

/** The kill-time outcome from the wire, or null for none or anything malformed. */
export function unpackKickGore(wire: unknown): KickGore | null {
  if (typeof wire !== 'number' || !Number.isInteger(wire) || wire <= 0 || wire >= 8192) return null;
  const hi = (wire >> 7) & 63;
  if (hi !== 0 && !unpackSplatGore(hi)) return null;
  const lo = wire & 127;
  if (lo === 0) return null;
  const kind = KICK_GORE_KINDS[(lo & 7) - 1];
  if (!kind) return null;
  const limbs = (lo >> 3) & 15;
  // Only the kinds that take limbs carry any.
  if ((kind === 'limbs' || kind === 'mix') !== (limbs !== 0)) return null;
  return { kind, limbs };
}

/** Splat outcome in 6 bits (0..63): bit 0 head, bits 1..4 limbs mask, bit 5 waist split. 0 = splatter only. */
export function packSplatGore(s: KickSplatGore | null | undefined): number {
  if (!s) return 0;
  const limbs = s.split ? 0 : (s.limbs & 15);
  return (s.head ? 1 : 0) | (limbs << 1) | (s.split ? 32 : 0);
}

/** Splat outcome from 6 bits (0..63), or null if malformed. 0 reads as splatter-only (no extra wounds). */
export function unpackSplatGore(wire: unknown): KickSplatGore | null {
  if (typeof wire !== 'number' || !Number.isInteger(wire) || wire < 0 || wire >= 64) return null;
  if (wire === 0) return { head: false, limbs: 0, split: false };
  const head = (wire & 1) !== 0;
  const limbs = (wire >> 1) & 15;
  const split = (wire & 32) !== 0;
  if (split && limbs !== 0) return null;
  if (bitCount(limbs) > 2) return null;
  return { head, limbs, split };
}

/** Combined kill + splat gore on `kill.kg`: kill gore in bits 0..6, splat outcome in bits 7..12. */
export function packKickWire(kill: KickGore | null | undefined, splat?: KickSplatGore | null): number {
  return packKickGore(kill) | (packSplatGore(splat) << 7);
}

/** Unpacks combined `kill.kg`, returning null if malformed (0 / undefined return `{ kill: null, splat: null }`). */
export function unpackKickWire(wire: unknown): { kill: KickGore | null; splat: KickSplatGore | null } | null {
  if (wire === undefined || wire === 0) return { kill: null, splat: null };
  if (typeof wire !== 'number' || !Number.isInteger(wire) || wire < 0 || wire >= 8192) return null;
  const lo = wire & 127;
  const hi = (wire >> 7) & 63;
  const kill = lo === 0 ? null : unpackKickGore(lo);
  if (lo !== 0 && !kill) return null;
  const splat = hi === 0 ? null : unpackSplatGore(hi);
  if (hi !== 0 && !splat) return null;
  return { kill, splat };
}

/** Extracts the splat outcome from a `kill.kg` wire value (defaults to splatter-only when absent/0; null if malformed). */
export function unpackSplatFromWire(wire: unknown): KickSplatGore | null {
  const parsed = unpackKickWire(wire);
  if (!parsed) return null;
  return parsed.splat ?? { head: false, limbs: 0, split: false };
}

/** The regions a mask names, in `KICK_GORE_LIMBS` order. */
export function limbsOf(mask: number, out: GoreRegion[] = []): GoreRegion[] {
  out.length = 0;
  for (let i = 0; i < KICK_GORE_LIMBS.length; i++) if (mask & (1 << i)) out.push(KICK_GORE_LIMBS[i]!);
  return out;
}
