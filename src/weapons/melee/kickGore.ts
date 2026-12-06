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
 * boost kick the limbs. A body this kills is also marked to gib on the first wall it meets at speed (kickKills.ts).
 *
 * Co-op: the host's roll is sent with the kill (`packKickGore`, net/world/hits.ts `kg`), so every screen does the same to
 * him. The roll is drawn from the man's uid (`kickGoreRoll`), so a guest's own guess at a death it plays ahead of the host's
 * word comes out the same as the host's.
 */
import type { GoreRegion } from '../../characters/rig';

export type KickGoreKind = 'limbs' | 'head' | 'chest' | 'mix';

/** On the wire by index + 1 (0 is none): add at the end only. */
export const KICK_GORE_KINDS: readonly KickGoreKind[] = ['limbs', 'head', 'chest', 'mix'];

/** The limbs a kick can rip off, bit i of `KickGore.limbs` for entry i. On the wire: add at the end only. */
export const KICK_GORE_LIMBS: readonly GoreRegion[] = ['armL', 'armR', 'legL', 'legR'];

/** The kicks whose kill tears the man apart: every airborne or launching kick (damage sources). */
export const FLYING_KILL_SOURCES: ReadonlySet<string> = new Set([
  'diveKick', 'sideKick', 'flyingKnee', 'tornado', 'wallKick', 'kickDash', 'kickBoost', 'kickVault',
]);

/** Weights of [limbs, head, chest, mix] by damage source; the rest take `default` (the owner's 35 / 25 / 25 / 15). */
export const KICK_GORE_WEIGHTS: Readonly<Record<string, readonly [number, number, number, number]>> = {
  default: [35, 25, 25, 15],
  flyingKnee: [15, 35, 40, 10],
  diveKick: [15, 35, 40, 10],
  sideKick: [55, 15, 15, 15],
  kickBoost: [55, 15, 15, 15],
};

/** Chance that `limbs` takes two limbs rather than one. */
export const TWO_LIMBS = 0.45;

/** What a flying kick's kill does to the body. */
export interface KickGore {
  kind: KickGoreKind;
  /** Bit i: `KICK_GORE_LIMBS[i]` comes off. Empty for `head` and `chest`. */
  limbs: number;
}

/** True for a damage source whose kill tears the man apart. */
export const tearsOnKill = (source: string): boolean => FLYING_KILL_SOURCES.has(source);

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

/** The outcome from the wire, or null for none or anything malformed. */
export function unpackKickGore(wire: unknown): KickGore | null {
  if (typeof wire !== 'number' || !Number.isInteger(wire) || wire <= 0 || wire >= 128) return null;
  const kind = KICK_GORE_KINDS[(wire & 7) - 1];
  if (!kind) return null;
  const limbs = (wire >> 3) & 15;
  // Only the kinds that take limbs carry any.
  if ((kind === 'limbs' || kind === 'mix') !== (limbs !== 0)) return null;
  return { kind, limbs };
}

/** The regions a mask names, in `KICK_GORE_LIMBS` order. */
export function limbsOf(mask: number, out: GoreRegion[] = []): GoreRegion[] {
  out.length = 0;
  for (let i = 0; i < KICK_GORE_LIMBS.length; i++) if (mask & (1 << i)) out.push(KICK_GORE_LIMBS[i]!);
  return out;
}
