/**
 * How a living body answers a hit that does not kill it. One rule for every enemy, read from three things: how much
 * damage, where it landed, and how hard the weapon pushes. Hits add up in `Enemy.shock`, which fades in about a second,
 * so sustained fire topples what one round would not.
 *
 * This only decides. `DamageModel` carries it out. Section 14's wounds sit on top: a wound that puts a man down overrules
 * this answer through `mustFall`, and everything else a wound does happens on his own time, in src/enemies/wounds.
 */
import { KNOCK_PASS } from '../gore/muscles';
import { STRUGGLE_PASS } from '../gore/reflex';
import { rigInfo } from '../gore/rigInfo';
import type { GoreRegion } from '../characters/rig';
import type { DamageInfo } from '../core/contracts';
import type { EnemyId } from '../core/gameplay';
import { clamp, smoothstep } from '../core/math';
import { DevFlags } from '../core/devflags';
import { newTemper, temper, type Condition } from '../gore/between';
import type { Enemy } from './Enemy';
import { limbPoolSize, usesJointLimbPools } from './limbPools';
import { ELITE_IDS, isLightElite } from './outpost/elite/plan';
import { soldierOf } from './outpost/soldier';
import { HEAVY_ROUND } from './wounds/rules';

export interface ReactionProfile {
  /** Shock at which it staggers, and at which a stagger is a fall. Chance rises either side of these. */
  stagger: number;
  fall: number;
  /** Shock from a blast that takes it off its feet. */
  thrown: number;
  /** Metres per second of the first catch step, before strength. */
  reel: number;
  /** Chance of tripping on a shot leg at a run. */
  trip: number;
  /** Seconds on the floor, least and most. */
  lie: readonly [number, number];
  /** Seconds to get up. */
  rise: number;
  /** 0 feels nothing, 1 feels everything. Anything under `ReflexTuning.painFrom` never clutches a wound. */
  pain: number;
  /** Seconds it stands there afterwards at full strength. */
  daze: number;
  /** Seconds before it can be staggered again. Otherwise an SMG holds a body in place for as long as the magazine lasts. */
  cooldown: number;
  /** Times the push a head hit needs to put it on the floor (`HEAD_KNOCK_FORCE`). Left out: 1. */
  headStout?: number;
}

const FLESH: ReactionProfile = {
  stagger: 0.75, fall: 1.7, thrown: 1, reel: 1.5, trip: 0.7, lie: [0.7, 1.9], rise: 2.5, pain: 1, daze: 1.5, cooldown: 0.9,
};
/** Zombie types: they feel nothing, so they shrug off what would stop a person, and they are up again at once. */
const UNDEAD: ReactionProfile = {
  stagger: 1.15, fall: 2.6, thrown: 1.25, reel: 1, trip: 0.4, lie: [0.1, 0.35], rise: 1.05, pain: 0, daze: 0, cooldown: 1.3,
};
const NIMBLE: ReactionProfile = { ...FLESH, reel: 1.9, lie: [0.2, 0.6], rise: 1.15, daze: 0.4, cooldown: 1.2 };
const HEAVY: ReactionProfile = {
  stagger: 0.8, fall: 2, thrown: 1.1, reel: 0.8, trip: 0.3, lie: [0.8, 1.6], rise: 3, pain: 0.8, daze: 0.9, cooldown: 1.6,
};

/** Elite Troops (outpost/elite): cybernetic. Little pain, hard to put down, up again quickly. */
const CYBER: ReactionProfile = {
  stagger: 1.05, fall: 2.3, thrown: 1.2, reel: 1, trip: 0.35, lie: [0.35, 0.8], rise: 1.4, pain: 0.2, daze: 0.4, cooldown: 1.3,
};
/** In full plate: it takes a big hit, or several quickly, to have him off his feet, and a light round to the helmet only rocks him. */
const PLATED: ReactionProfile = { ...CYBER, stagger: 0.95, fall: 2.6, thrown: 1.5, reel: 0.7, trip: 0.15, headStout: 2.5 };
const CYBER_HEAVY: ReactionProfile = { ...PLATED, reel: 0.6, trip: 0.1, rise: 1.9, cooldown: 1.7, headStout: 4 };

const BODIES: Partial<Record<EnemyId, ReactionProfile>> = {
  // The dog lies long enough to be walked up to and finished (enemies/hound).
  hound: { ...FLESH, lie: [2, 3], rise: 0.9, daze: 0 },
  husk: UNDEAD, leaper: UNDEAD, bomber: UNDEAD, stalker: NIMBLE, brute: HEAVY,
  ...Object.fromEntries(ELITE_IDS.map(id => [id, id === 'elite_brute' || id === 'elite_riot' ? CYBER_HEAVY : isLightElite(id) ? CYBER : PLATED])),
};

/** Null for anything that is not a person falling over: bosses and machines stagger by `poise`, the old way. */
export function profileOf(e: Enemy): ReactionProfile | null {
  if (e.isBoss || e.def.machine) return null;
  return BODIES[e.id] ?? FLESH;
}

const _condition: Condition = { hurt: 0, woozy: 0 };
const _temper = newTemper();

/**
 * What shape he is in, for a body that gets over hits by its condition (`DevFlags.recovery` 'between', gore/between.ts): his
 * health under 85%, all of it gone at 30%; what he bleeds a second, a gut wound's 1.2% a third of the way, 3.5% all of it;
 * dying on his feet, all of it; and concussed or dazed. Null for one that feels nothing: zombies, bosses and machines.
 */
export function conditionOf(e: Enemy, out: Condition = _condition): Condition | null {
  const pain = profileOf(e)?.pain ?? 0;
  if (pain <= 0) return null;
  const mortal = soldierOf(e)?.injuries.condition === 'mortal' ? 1 : 0;
  out.hurt = pain * Math.max(mortal, clamp((0.85 - e.health / e.maxHealth) / 0.55), clamp(e.bleed / e.maxHealth / 0.035));
  out.woozy = clamp((e.char.anim as { dazed?: number }).dazed ?? 0);
  return out;
}

/** How much a hit's shock counts toward putting him down: his condition's, in between; today it is the dice alone. */
function brittle(e: Enemy): number {
  const c = DevFlags.recovery === 'between' ? conditionOf(e) : null;
  return c ? temper(c, _temper).brittle : 1;
}

/**
 * In between, a standing man on his muscles goes down only when his own legs cannot reach or hold him (gore/legs.ts): no
 * roll here or in his wounds (wounds/index.ts) drops him. One who kneels, squats or cowers has no step to take.
 */
export function legsDecide(e: Enemy): boolean {
  return DevFlags.recovery === 'between' && e.physical && !(e.char.anim as { low?: boolean }).low && conditionOf(e) !== null;
}

/**
 * On legs his body can be kept on. A leg wound makes `maim.legs` 1, and today that hands him back to his animation; in
 * between he stays on it as long as both legs are still his: he is the one who has to struggle.
 */
export function onLegs(e: Enemy): boolean {
  if (e.maim.legs === 2) return true;
  if (e.maim.legs < 1 || DevFlags.recovery !== 'between' || !conditionOf(e)) return false;
  for (const r of LEG_REGIONS) if (e.char.severed.has(r)) return false;
  return true;
}
const LEG_REGIONS = ['legL', 'legR', 'shinL', 'shinR', 'footL', 'footR'] as const;

/** How much of a hit reaches balance. An arm can take it. A leg is what the body was standing on. */
const REGION_SHOCK: Record<GoreRegion, number> = {
  head: 1.2, chest: 1, abdomen: 1.15, armL: 0.5, armR: 0.5, forearmL: 0.35, forearmR: 0.35, legL: 1, legR: 1, shinL: 0.9, shinR: 0.9, handL: 0.35, handR: 0.35, footL: 0.9, footR: 0.9,
};
/** Shock per metre per second the hit would give the whole body, and per share of health it took. */
const SHOCK_PER_SPEED = 1;
const SHOCK_PER_HEALTH = 1.1;
/** Slowest a body can be going and still trip over a shot leg. */
const TRIP_SPEED = 2.2;
/** Share of a leg's pool gone before it starts to give way under a body that is only standing on it. */
const LEG_FAILS_FROM = 0.45;

/**
 * The gore update's R3b (`DevFlags.aimspoil`, `?aimspoil=0`): a hit spoils his aim. A round leaves a body that feels
 * `shaken`, 0..1, which is gone again in `seconds` at most. A round in the gun arm shakes it fully; any other by its flinch's
 * size over `from` (`perSize` each) and by the share of health it took (`perShare`), half of that when a plate stopped it.
 * Shaken fully, what he fires in that time misses by `wide` times his usual radius plus `angle` radians, and a wind-up he was
 * in is put back by up to `late` seconds, once an attack. Only the machine that decides hits sets it (solo, a co-op host):
 * the shots it spoils and the attack it delays reach the other screens as every shot and attack does. Zombies, bosses and
 * machines are not shaken: the first feel nothing and the others answer hits by `poise`.
 */
export const SPOIL = { seconds: 0.35, from: 0.9, perSize: 1, perShare: 1.2, wide: 3, angle: 0.05, late: 0.2 };

/** What a round adds to `Enemy.shaken`: see `SPOIL`. `size` is its flinch's (`flinchSize`), `share` the health it took. */
export function shakenBy(gunArm: boolean, size: number, share: number, stopped: boolean): number {
  if (gunArm) return 1;
  return (Math.max(0, size - SPOIL.from) * SPOIL.perSize + share * SPOIL.perShare) * (stopped ? 0.5 : 1);
}

/** The miss radius in metres at `range` metres, as a body this shaken makes it. */
export function spoiled(e: { shaken: number }, miss: number, range: number): number {
  return e.shaken <= 0 ? miss : miss * (1 + (SPOIL.wide - 1) * e.shaken) + range * SPOIL.angle * e.shaken;
}

/** `felled` goes over on this frame with no steps to catch itself, where `fall` staggers first. */
export type ReactionLevel = 'flinch' | 'stagger' | 'fall' | 'felled' | 'thrown';

export interface Reaction {
  level: ReactionLevel;
  /** 0..1, how hard it plays. */
  strength: number;
  /** A shot leg took it out from under a moving body, so it goes the way it was going, not the way the shot was. */
  tripped: boolean;
  /** Felled by a shotgun or a heavy round to the head: knocked cold, it goes over like a sack (`KnockdownOptions.knockout`). */
  knockout: boolean;
}

const _out: Reaction = { level: 'flinch', strength: 0, tripped: false, knockout: false };

/**
 * How hard a head hit that puts a body down plays, at the least: a shotgun or a heavy round, which knock it cold, and any
 * other real round, which tips it over at 1.7 m/s.
 */
const HEAD_KNOCK = 0.7;
const HEAD_KNOCK_LIGHT = 0.5;
/**
 * Newton-seconds from which any round to the head that does not kill puts the body on the floor. The owner's rule: every
 * non-fatal head hit from a real gun, so the SMG (20) counts, and the Buzzsaw (6) and the Kiln (1) only rattle. Above 20 it
 * leaves the SMG out again, and at Infinity only a shotgun or a heavy round floors a body, as with `?knock=0`.
 */
export const HEAD_KNOCK_FORCE = KNOCK_PASS ? 15 : Infinity;
/**
 * Blade cuts (`type: 'slash'`) slice flesh rather than delivering blunt/ballistic knockdown momentum: scale their shock
 * contribution so ordinary non-lethal katana/knife swings flinch and stagger standing enemies instead of constantly dumping
 * them into ragdolls, while heavy charged cleaves/overheads (`force >= SLASH_HEAD_KNOCK_FORCE`) still knock them down.
 */
export const SLASH_SHOCK_SCALE = 0.52;
export const SLASH_HEAD_KNOCK_FORCE = KNOCK_PASS ? 140 : Infinity;
/** At least how hard a body knocked down on its way up goes over, from the pose the clip had it in. */
const RISE_KNOCK = 0.4;

/** A wound decided it: he is going over, cooldown or no cooldown, and a blast throws him there. */
export function mustFall(r: Reaction, d: DamageInfo): void {
  if (r.level !== 'thrown' && r.level !== 'felled') r.level = d.type === 'explosive' ? 'thrown' : 'fall';
  r.strength = Math.max(r.strength, 0.6);
}

/**
 * A head hit it lives through that puts it on the floor: a shotgun, a heavy round, or anything else that pushes with
 * `HEAD_KNOCK_FORCE` (blunt melee and guns). Light blade cuts (`slash` below `SLASH_HEAD_KNOCK_FORCE`) stagger on their
 * feet rather than auto-felling; heavy cleaves/overheads still floor. A helmet stops the metal and none of the rest. In
 * the Campaign a clean head hit always kills, so this only ever meets glances and helmets there.
 */
function knocksOut(d: DamageInfo, region: GoreRegion, force: number, stout = 1): boolean {
  if (region !== 'head' || d.type === 'explosive') return false;
  if (d.type === 'slash') return force >= SLASH_HEAD_KNOCK_FORCE;
  return knocksCold(d) || force >= HEAD_KNOCK_FORCE * stout;
}

/** The ones that knock it cold. */
function knocksCold(d: DamageInfo): boolean {
  return d.type === 'pellet' || d.amount >= HEAVY_ROUND;
}

function isLeg(region: GoreRegion): boolean {
  return region.startsWith('leg') || region.startsWith('shin') || region.startsWith('foot');
}

function legGone(e: Enemy, region: GoreRegion): number {
  const left = e.limbHp.get(region);
  const whole = e.maxHealth * e.def.limbFrac * (usesJointLimbPools(e) ? limbPoolSize(e, region) : 1);
  return left === undefined ? 0 : smoothstep(LEG_FAILS_FROM, 1, 1 - left / whole);
}

/**
 * One of a hit's rolls (`which`: 0 the trip, 1 the fall, 2 the stagger), 0 to 1. With no seed it is `Math.random`, as it
 * always was. In co-op a guest's own hit carries a seed that both the guest (drawing the hit now) and the host (deciding it a
 * moment later) get from the hit's own number (`reactionSeed`), so the two roll the same and the body does the same thing on
 * both screens. With two sets of dice a guest's copy was on the floor whenever either machine rolled a fall, about twice as
 * often as the host's body, and out of the line of fire that much longer: the same gun did less work for a guest.
 */
function dice(seed: number, which: number): number {
  if (seed === 0) return Math.random();
  let h = (seed ^ Math.imul(which + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The seed of a claimed hit's rolls: from the hit's own number (`DamageInfo.claim`) and the enemy it is on. Never 0. */
export function reactionSeed(claim: number, uid: number): number {
  return (Math.imul(claim, 0x01000193) ^ Math.imul(uid, 0x9e3779b1)) >>> 0 || 1;
}

/**
 * Adds the hit to the body's shock and says what it does about it. `seed`: see `dice` (0: this machine's own dice). `force` is what the hit pushes with, and `now` is
 * the world clock. A level above a flinch starts the cooldown, so the caller can take it at its word.
 */
export function chooseReaction(e: Enemy, d: DamageInfo, profile: ReactionProfile, region: GoreRegion, amount: number, force: number, now: number, seed = 0): Reaction {
  const area = d.type === 'explosive';
  const speed = force / rigInfo(e.char.rig).mass;
  const share = amount / e.maxHealth;
  const typeScale = d.type === 'slash' ? SLASH_SHOCK_SCALE : 1;
  const power = (speed * SHOCK_PER_SPEED + share * SHOCK_PER_HEALTH) * (area ? 1 : REGION_SHOCK[region]) * typeScale;
  e.shock += power;
  const out = _out;
  out.level = 'flinch';
  out.strength = clamp(e.shock / profile.fall);
  out.tripped = false;
  out.knockout = false;
  // A body with no legs has nothing left to fall off. It flinches and keeps crawling.
  if (e.maim.legs === 0) return out;
  if (knocksOut(d, region, force, profile.headStout)) {
    out.level = 'felled';
    out.knockout = KNOCK_PASS && knocksCold(d);
    out.strength = Math.max(out.strength, knocksCold(d) ? HEAD_KNOCK : HEAD_KNOCK_LIGHT);
    return out;
  }
  // On its way up only a hard hit puts it back down, a shotgun's pellets together or a heavy round: one SMG round rocks it.
  // With `?struggle=0` nothing but a head hit, a blast or being run into does.
  if (e.rising > 0 && !area) {
    if (STRUGGLE_PASS && e.shock >= profile.fall) {
      out.level = 'felled';
      out.strength = Math.max(out.strength, RISE_KNOCK);
    }
    return out;
  }
  if (area && e.shock >= profile.thrown) {
    out.level = 'thrown';
    return out;
  }
  if ((d.ragdollTorque ?? 0) > 0) {
    out.level = 'thrown';
    out.strength = Math.max(out.strength, 0.95);
    return out;
  }
  if (now < e.reactAt) return out;
  if (isLeg(region)) {
    const running = Math.hypot(e.velocity.x, e.velocity.z);
    const trip = running >= TRIP_SPEED && d.type !== 'slash' ? profile.trip : 0;
    if (dice(seed, 0) < Math.max(trip, legGone(e, region) * profile.trip)) {
      const own = legsDecide(e);
      out.level = own ? 'stagger' : 'fall';
      out.tripped = !own && running >= TRIP_SPEED;
      out.strength = Math.max(out.strength, 0.5);
      return out;
    }
  }
  if (dice(seed, 1) < smoothstep(profile.fall * 0.75, profile.fall * 1.25, e.shock * brittle(e))) out.level = legsDecide(e) ? 'stagger' : 'fall';
  // A head hit that does not kill always rattles them.
  else if (region === 'head' || dice(seed, 2) < smoothstep(profile.stagger * 0.7, profile.stagger * 1.2, e.shock)) out.level = 'stagger';
  return out;
}
