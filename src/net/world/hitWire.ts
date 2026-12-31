/**
 * A hit as it crosses the wire to the screens that only show it (hits.ts): the round's inputs and the host's findings, as
 * ids and whole numbers. Never the gore: each screen feeds this to the same damage model and makes its own.
 *
 * A point is in millimetres (what gore seeds a broken trunk's pieces from, src/gore/torso.ts, so every screen breaks it
 * the same way), a direction in 127ths, an amount and a force in tenths. A round that struck the skin (precise hits) carries
 * its spot on the skin in the body's own bind-space millimetres; a hit sent only to be shown (`hitfx`) then leaves the
 * world point out, and the screen puts it on its own copy of the body (`skinImpactWorld`). The cause is not the whole `DamageInfo` a guest's
 * claim carries (that one the host's damage model has to decide by): only what showing the hit needs.
 */
import * as THREE from 'three';
import type { AmmoLoad, DamageInfo, DamageType, HeadOutcome, SurfaceImpact } from '../../core/contracts';
import { DevFlags } from '../../core/devflags';
import type { ArmourOutcome } from '../../core/gameplay';
import type { BlastOutcome } from '../../enemies/blast';
import { newFacts, type HitFacts, type HitStop, type KillFacts, type PlateTransfer } from '../../enemies/damage';
import type { ReactionLevel } from '../../enemies/reactions';
import { WEAPONS } from '../../weapons/data';
import { skinImpactWorld } from '../../gore/surface';
import { ENEMY_IDS, REGIONS } from './wire';

const TYPES: readonly DamageType[] = ['bullet', 'pellet', 'explosive', 'melee', 'slash', 'fire', 'shock', 'crush', 'true'];
const LOADS: readonly (AmmoLoad | undefined)[] = [undefined, 'ap', 'hp', 'plusP', 'flechette', 'api', 'dragon', 'rubber', 'flash', 'needle', 'pyro'];
const TORSOS: readonly DamageInfo['torso'][] = [undefined, 'crack', 'waist', 'blowout'];
const STOPS: readonly HitStop[] = ['none', 'plate', 'shield', 'ward', 'entrance'];
const ARMOURS: readonly (ArmourOutcome | undefined)[] = [undefined, 'stopped', 'through', 'broken'];
const LEVELS: readonly ReactionLevel[] = ['flinch', 'stagger', 'fall', 'felled', 'thrown'];
/** Index 0 is "none". Order is the wire's: add at the end. */
const BLASTS: readonly (BlastOutcome | null)[] = [null, 'gib', 'waist', 'head', 'limbs', 'armLeg', 'arm', 'burn', 'flesh', 'limb', 'scorch', 'thrown', 'dazed', 'parts', 'sparks'];
/** Sources both ends know by number: every gun, every enemy, and the world's own. Anything else goes as its name. */
const SOURCES: readonly string[] = [
  ...Object.keys(WEAPONS).filter(id => id !== 'fists'), ...ENEMY_IDS, 'bleed', 'burn', 'hazard', 'trample', 'fell', 'crash', 'grenade', 'coop',
  // Kicks and parkour (docs/proposals/kick-parkour.md 4.1): the new kicks, the hop's plant, a body in a wall, a body bowling.
  'kickDash', 'kickVault', 'kickLedge', 'kickBoost', 'kickKnee', 'kickHop', 'wallSplat', 'bodyBowl', 'kickSide', 'fists', 'kickAxe', 'kickSpin',
  'kneeSolo', 'kickLift',
];

const BIT = { gib: 1, pierces: 2, armorPiercing: 4, vaporize: 8, spill: 16, torso: 32 /* two bits */, slice: 128 } as const;

/**
 * [type, bone, region, dx, dy, dz, amount, force, bits, source, load], then for a cut along a plane its normal, then the world
 * point [x, y, z] (left out by `skinPoint`), then the spot struck (`packSurface`) if the round found one. `bone` and `region`
 * are -1 when the hit had none. What follows the plane is told by its length: 3 a point, 5 a spot, 8 both.
 */
export type WireHit = (number | string)[];

const int = (value: number, scale: number, most: number): number => Math.max(-most, Math.min(most, Math.round(value * scale)));

/**
 * `skinPoint`: a hit sent only to be shown leaves its world point out when the round struck skin: the screen that shows it
 * puts the point on its own copy of the body from the skin spot, which also lands it on that copy instead of where the
 * host's body stood. Anything else (a kill, a cut, a strip in a bone's frame) keeps its point.
 */
export function packHit(d: DamageInfo, skinPoint = false): WireHit {
  const source = SOURCES.indexOf(d.source);
  const surface = d.surface;
  const onSkin = skinPoint && surface?.part === -1;
  const out: WireHit = [
    TYPES.indexOf(d.type), d.bone ?? -1, d.region ? REGIONS.indexOf(d.region) : -1,
    int(d.dir.x, 127, 127), int(d.dir.y, 127, 127), int(d.dir.z, 127, 127),
    int(d.amount, 10, 1e7), int(d.force, 10, 1e7),
    (d.gib ? BIT.gib : 0) | (d.pierces ? BIT.pierces : 0) | (d.armorPiercing ? BIT.armorPiercing : 0) | (d.vaporize ? BIT.vaporize : 0)
      | (d.spill ? BIT.spill : 0) | Math.max(0, TORSOS.indexOf(d.torso)) * BIT.torso | (d.slicePlaneNormal ? BIT.slice : 0),
    source >= 0 ? source : d.source.slice(0, 32),
    Math.max(0, LOADS.indexOf(d.load)),
  ];
  const n = d.slicePlaneNormal;
  if (n) out.push(int(n.x, 127, 127), int(n.y, 127, 127), int(n.z, 127, 127));
  if (!onSkin) out.push(int(d.point.x, 1000, 1e8), int(d.point.y, 1000, 1e8), int(d.point.z, 1000, 1e8));
  if (surface) out.push(...packSurface(surface));
  return out;
}

const whole = (value: unknown, least: number, most: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most;

/**
 * The damage back from the wire, or null for anything that is not one. `bones` is how many the struck rig has. `body`: the
 * copy a hit sent without its world point (`skinPoint`) is put on; without one such a hit is refused.
 */
export function unpackHit(wire: unknown, bones = 256, body?: { readonly mesh?: THREE.SkinnedMesh; readonly bones: readonly THREE.Bone[] }): DamageInfo | null {
  if (!Array.isArray(wire) || wire.length < 11 || wire.length > 22) return null;
  const [type, bone, region, dx, dy, dz, amount, force, bits, source, load] = wire as unknown[];
  if (!whole(type, 0, TYPES.length - 1) || !whole(bone, -1, 255) || !whole(region, -1, REGIONS.length - 1) || !whole(bits, 0, 255)
    || !whole(load, 0, LOADS.length - 1) || !whole(amount, 0, 1e7) || !whole(force, 0, 1e7)) return null;
  for (const axis of [dx, dy, dz]) if (!whole(axis, -127, 127)) return null;
  const name = typeof source === 'string' ? source.slice(0, 32) : whole(source, 0, SOURCES.length - 1) ? SOURCES[source]! : null;
  if (name === null) return null;
  const sliced = (bits & BIT.slice) !== 0;
  const tail = wire.length - 11 - (sliced ? 3 : 0);
  if (tail !== 3 && tail !== SURFACE_LENGTH && tail !== 3 + SURFACE_LENGTH) return null;
  const onSkin = tail === SURFACE_LENGTH, struck = tail !== 3;
  let at = 11;
  let normal: THREE.Vector3 | undefined;
  if (sliced) {
    const [nx, ny, nz] = wire.slice(at, at += 3) as unknown[];
    if (!whole(nx, -127, 127) || !whole(ny, -127, 127) || !whole(nz, -127, 127)) return null;
    normal = new THREE.Vector3(nx, ny, nz);
    if (normal.lengthSq() < 1) return null;
  }
  const point = new THREE.Vector3();
  if (!onSkin) {
    const [x, y, z] = wire.slice(at, at += 3) as unknown[];
    if (!whole(x, -1e8, 1e8) || !whole(y, -1e8, 1e8) || !whole(z, -1e8, 1e8)) return null;
    point.set(x / 1000, y / 1000, z / 1000);
  }
  const surface = struck ? unpackSurface(wire.slice(at)) : undefined;
  if (struck && !surface) return null;
  if (onSkin) {
    // On this screen's copy of the body: the spot on the skin, carried by the bone it was struck on.
    if (!body || !whole(bone, 0, bones - 1) || surface!.part !== -1 || !skinImpactWorld(body.mesh, body.bones[bone], bone, surface!.point, point)) return null;
  }
  const dir = new THREE.Vector3(dx as number, dy as number, dz as number);
  if (dir.lengthSq() < 1) dir.set(0, 1, 0);
  const d: DamageInfo = { amount: amount / 10, type: TYPES[type]!, point, dir: dir.normalize(), force: force / 10, source: name };
  if (bone >= 0 && bone < bones) d.bone = bone;
  if (region >= 0) d.region = REGIONS[region];
  if (bits & BIT.gib) d.gib = true;
  if (bits & BIT.pierces) d.pierces = true;
  if (bits & BIT.armorPiercing) d.armorPiercing = true;
  if (bits & BIT.vaporize) d.vaporize = true;
  if (bits & BIT.spill) d.spill = true;
  d.torso = TORSOS[(bits >> 5) & 3];
  d.load = LOADS[load];
  if (normal) d.slicePlaneNormal = normal.normalize();
  if (DevFlags.preciseHits && surface) d.surface = surface;
  return d;
}

/** How many numbers `packSurface` writes. */
const SURFACE_LENGTH = 5;

/** A full skin hit and its compact picture or full sibling. A guest prediction
 * cannot know the host's final gore flags, but must match every other input. */
export function sameSkinHit(full: WireHit, other: WireHit, prediction = false): boolean {
  const skip = full.length - other.length;
  if (skip !== 0 && skip !== 3) return false;
  for (let i = 0; i < other.length; i++) {
    const n = full[i < other.length - SURFACE_LENGTH ? i : i + skip];
    if (n === other[i]) continue;
    const candidate = other[i];
    if (i !== 8 || !prediction || typeof n !== 'number' || typeof candidate !== 'number') return false;
    if ((n ^ candidate) & (BIT.pierces | BIT.armorPiercing | BIT.vaporize | BIT.slice)) return false;
  }
  return true;
}

/** The skin's region bits a struck triangle can carry (Character's `WoundRegion`: one region, or all of them). */
const MASKS = [1, 2, 4, 8, 16, 31] as const;
/** Steps a side in the normal's octahedral square: as fine as 127ths a component (a third of a degree on average). */
const OCT = 512;

/**
 * The spot a round struck: [x, y, z, normal, what], the point in millimetres (bind space on skin, the piece's own on armour),
 * the normal folded onto an octahedron as one number (`OCT` steps a side), and what was struck as one number: on skin the
 * index of its region bits in `MASKS` (0 to 5), a worn helmet 6, plate `k` 7 + k.
 */
export function packSurface(surface: SurfaceImpact): number[] {
  const { point, normal, part, mask } = surface;
  const what = part === -1 ? Math.max(0, MASKS.indexOf(mask as typeof MASKS[number])) : part === -2 ? 6 : 7 + part;
  return [int(point.x, 1000, 12000), int(point.y, 1000, 12000), int(point.z, 1000, 12000), packNormal(normal), what];
}

export function unpackSurface(value: unknown): SurfaceImpact | undefined {
  if (!Array.isArray(value) || value.length !== SURFACE_LENGTH) return undefined;
  const [x, y, z, folded, what] = value as unknown[];
  if (!whole(x, -12000, 12000) || !whole(y, -12000, 12000) || !whole(z, -12000, 12000)
    || !whole(folded, 0, OCT * OCT - 1) || !whole(what, 0, 7 + 31)) return undefined;
  const part = what < MASKS.length ? -1 : what === 6 ? -2 : what - 7;
  return { point: new THREE.Vector3(x / 1000, y / 1000, z / 1000), normal: unpackNormal(folded, new THREE.Vector3()), part, mask: part === -1 ? MASKS[what]! : 0 };
}

const sign = (v: number): number => (v < 0 ? -1 : 1);

/** A unit vector as one whole number: folded onto an octahedron and that square cut in `OCT` steps a side. */
export function packNormal(v: THREE.Vector3): number {
  const s = Math.abs(v.x) + Math.abs(v.y) + Math.abs(v.z) || 1;
  let u = v.x / s, w = v.y / s;
  if (v.z < 0) { const fu = (1 - Math.abs(w)) * sign(u), fw = (1 - Math.abs(u)) * sign(w); u = fu; w = fw; }
  const step = (t: number): number => Math.max(0, Math.min(OCT - 1, Math.round((t + 1) / 2 * (OCT - 1))));
  return step(u) * OCT + step(w);
}

export function unpackNormal(folded: number, out: THREE.Vector3): THREE.Vector3 {
  let u = Math.floor(folded / OCT) / (OCT - 1) * 2 - 1, w = (folded % OCT) / (OCT - 1) * 2 - 1;
  const z = 1 - Math.abs(u) - Math.abs(w);
  if (z < 0) { const fu = (1 - Math.abs(w)) * sign(u), fw = (1 - Math.abs(u)) * sign(w); u = fu; w = fw; }
  return out.set(u, w, z).normalize();
}

/**
 * Optional on hit, ack and kill events. Keep the original facts and kill numbers readable by older guests.
 * Plate index in five bits, broken in the sixth, then the fraction of the round that got in, in thousandths.
 */
export function packTransfer(t: PlateTransfer): number {
  return (Math.max(1, Math.min(1000, Math.round(t.share * 1000))) << 6) | (t.broke ? 32 : 0) | t.plate;
}

export function unpackTransfer(wire: unknown): PlateTransfer | undefined {
  if (!whole(wire, 64, (1000 << 6) + 63)) return;
  return { plate: wire & 31, broke: (wire & 32) !== 0, share: (wire >> 6) / 1000 };
}

/** The host's findings about a hit: [amount, bits, plate, strength]. Strength is in hundredths. */
export type WireFacts = [number, number, number, number];

/** stop 3 bits, armour 2, broke, headshot, level 3, knockout, tripped, blast 4. */
export function packFacts(f: HitFacts): WireFacts {
  const bits = STOPS.indexOf(f.stop) | Math.max(0, ARMOURS.indexOf(f.armour)) << 3 | (f.broke ? 32 : 0) | (f.headshot ? 64 : 0)
    | LEVELS.indexOf(f.level) << 7 | (f.knockout ? 1024 : 0) | (f.tripped ? 2048 : 0) | Math.max(0, BLASTS.indexOf(f.blast)) << 12;
  return [int(f.amount, 10, 1e7), bits, f.plate, int(f.strength, 100, 100)];
}

export function unpackFacts(wire: unknown, out: HitFacts = newFacts(), transfer?: unknown): HitFacts | null {
  if (!Array.isArray(wire) || wire.length !== 4) return null;
  const [amount, bits, plate, strength] = wire as unknown[];
  if (!whole(amount, 0, 1e7) || !whole(bits, 0, 0xffff) || !whole(plate, -1, 31) || !whole(strength, 0, 100)) return null;
  const stop = STOPS[bits & 7];
  const level = LEVELS[(bits >> 7) & 7];
  const blast = BLASTS[(bits >> 12) & 15];
  if (stop === undefined || level === undefined || blast === undefined) return null;
  out.transfer = stop === 'none' ? unpackTransfer(transfer) : undefined;
  out.amount = amount / 10;
  out.stop = stop;
  out.armour = ARMOURS[(bits >> 3) & 3];
  out.broke = (bits & 32) !== 0;
  out.headshot = (bits & 64) !== 0;
  out.level = level;
  out.knockout = (bits & 1024) !== 0;
  out.tripped = (bits & 2048) !== 0;
  out.blast = blast;
  out.plate = plate;
  out.strength = strength / 100;
  return out;
}

/**
 * What the host found about a kill, in one number: the blast's roll (4 bits), frozen (bit 4), a very damaging round to the
 * head (bit 5), the rolled head outcome (bits 6..8), and above those the health the killing hit took, in tenths (its wound's size).
 */
const HEAD_OUTCOMES: readonly (HeadOutcome | undefined)[] = [undefined, 'hole', 'partial', 'burst', 'off'];

export const packKill = (k: KillFacts): number =>
  (Math.max(0, BLASTS.indexOf(k.blast))
    | (k.shatter ? 16 : 0)
    | (k.heavyHead ? 32 : 0)
    | (Math.max(0, HEAD_OUTCOMES.indexOf(k.headOutcome)) << 6))
  + int(Math.max(0, k.wound ?? 0), 10, 1e7) * 512;

export function unpackKill(wire: unknown): KillFacts {
  const all = whole(wire, 0, 512e7 + 511) ? wire : 0;
  const bits = all % 512;
  const out: KillFacts = {
    blast: BLASTS[bits & 15] ?? null,
    shatter: (bits & 16) !== 0,
    heavyHead: (bits & 32) !== 0,
    wound: Math.floor(all / 512) / 10,
  };
  const headOutcome = HEAD_OUTCOMES[(bits >> 6) & 7];
  if (headOutcome !== undefined) out.headOutcome = headOutcome;
  return out;
}

/**
 * Why the host did not apply a claim, by number on the wire (add at the end only): `gone` (the enemy was already dead on the
 * host: the death is on its way or has come), then the validator's reasons (authority.ts `RejectReason`), then `spared`
 * (the hop's plant on a man out of the fight, which does nothing at all: damage.ts `hopSpares`).
 */
export const NACK_REASONS = ['gone', 'shape', 'down', 'eye', 'range', 'point', 'rate', 'hits', 'flood', 'sight', 'replay', 'spared'] as const;
export type NackReason = typeof NACK_REASONS[number];
/** The host's "no" to a guest's hit: [the hit's number (`DamageInfo.claim`), the enemy, why]. */
export type WireNack = [number, number, number];

export const packNack = (claim: number, uid: number, why: NackReason): WireNack => [claim, uid, Math.max(0, NACK_REASONS.indexOf(why))];

export function unpackNack(wire: unknown): { claim: number; uid: number; why: NackReason } | null {
  if (!Array.isArray(wire) || wire.length !== 3) return null;
  const [claim, uid, why] = wire as unknown[];
  if (!whole(claim, 1, 0xffff) || !whole(uid, 0, Number.MAX_SAFE_INTEGER) || !whole(why, 0, NACK_REASONS.length - 1)) return null;
  return { claim, uid, why: NACK_REASONS[why]! };
}

/** Optional on a kill or a guest's claim. Keep the positional hit tuple readable by older clients. */
export function nuclearBand(d: DamageInfo, value: unknown, speed?: unknown, stand?: unknown): void {
  if (DevFlags.nukeBodies && d.source === 'nuke' && d.type === 'true' &&
      (value === 'A' || value === 'B' || value === 'C' || value === 'D' || value === 'E')) {
    d.nukeBand = value;
    if (value === 'B' && stand === true) d.nukeStand = true;
    if (typeof speed === 'number' && speed >= 0 && speed <= 46.01) d.nukeSpeed = speed;
  }
}
