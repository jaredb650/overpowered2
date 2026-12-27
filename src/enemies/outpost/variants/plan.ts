/**
 * The regular troops' subtypes as sheets (docs/notes/troop-variants.md): who each one is under his kit, what he does, when he may
 * first turn up and how many of him. Pure data. What he looks like is `characters/variants/looks.ts`, his guns `weapons.ts`, his
 * armour `plates.ts`, and who gets which seat `index.ts`.
 *
 * A subtype is a layer over an ordinary man: `Enemy.id` stays the trooper's, gunner's, brute's or rocketeer's, so executions,
 * wounds, capture, morale, scoring and the talk treat him as the man he is. Health and speed are shares of that man's.
 *
 * Nothing here makes a round bigger: a subtype takes a seat that was already in the squad.
 */
import type { VariantId } from '../../../characters/variants/looks';
import type { EnemyId } from '../../../core/gameplay';
import type { BlastSuit } from '../../data';
import { ROLES, type Role, type RoleDef } from '../doctrine';

export type BaseId = Extract<EnemyId, 'trooper' | 'gunner' | 'brute' | 'rocketeer' | 'sniper'>;
/** The four ordinary men, and the twelve built on them. */
export const PLAIN: Readonly<Record<Exclude<BaseId, 'sniper'>, VariantId>> = { trooper: 'rifleman', gunner: 'pump', brute: 'minigunner', rocketeer: 'rocketMan' };
export type SpecialId = Exclude<VariantId, 'rifleman' | 'pump' | 'minigunner' | 'rocketMan'>;

export interface VariantSheet {
  readonly id: SpecialId;
  readonly base: BaseId;
  readonly name: string;
  /** His lab button, what he does and how he is beaten, for its tip. */
  readonly lab: string;
  readonly does: string;
  readonly counter: string;
  readonly role: Role;
  readonly kit: RoleDef;
  /** Changes a magazine the way this role does, when his gun is not his role's. */
  readonly reloads?: Role;
  /** A bomb suit (enemies/data.ts `BlastSuit`). */
  readonly suit?: BlastSuit;
  /** Shares of his base man's health, walking speed and turning speed. */
  readonly health: number;
  readonly speed: number;
  readonly turn: number;
  readonly score: number;
  /** Rounds for his own launcher, thrown by the squad's frag and flash drills as well as by himself. */
  readonly grenades: number;
  readonly flashes: number;
  /** 'rolled': the round's own luck decides his helmet (`endlessPlateCount`). 'full': he is never seen without his plate. */
  readonly issue: 'rolled' | 'full';
  /** First round he may take a seat in, how often against the others for that seat, and most alive at once: rounds 1 to 10, then Overtime. */
  readonly from: number;
  readonly weight: number;
  readonly alive: readonly [number, number];
  /** What goes up when his ammunition is shot off him (`PlateSpec.cookOff`). `null` takes the base man's rocket pack away. */
  readonly tank: { readonly radius: number; readonly damage: number; readonly onDeath: number } | null;
}

/** Under a third of a blast, three quarters of a round, and the third explosion in a row puts him on his back (the fourth, if they come a second apart). */
const BOMB_SUIT: BlastSuit = { blast: 0.3, rounds: 0.74, rocks: 2.9, forgets: 4 };

const kit = (role: Role, over: Partial<RoleDef>): RoleDef => ({ ...ROLES[role], ...over });

export const VARIANT_SHEETS: Readonly<Record<SpecialId, VariantSheet>> = {
  heavyRifleman: {
    id: 'heavyRifleman', base: 'trooper', name: 'Heavy Rifleman', lab: 'Heavy Rifleman',
    does: 'Two big rounds at a time and plate from collar to shin', counter: 'Shoot the plates off a piece at a time, or get behind him',
    role: 'rifle', kit: kit('rifle', { near: 12, far: 30, mag: 16, mags: 6, reload: 2.7, morale: 115 }),
    health: 1.15, speed: 0.84, turn: 0.85, score: 175, grenades: 1, flashes: 0, issue: 'full', from: 5, weight: 1.1, alive: [2, 5], tank: null,
  },
  machineGunner: {
    id: 'machineGunner', base: 'trooper', name: 'Machine Gunner', lab: 'Machine Gunner',
    does: 'A belt gun fired in short bursts while he walks', counter: 'His reload is long. Go then',
    role: 'machinegun', kit: kit('machinegun', { near: 11, far: 32, mag: 84, mags: 4, reload: 4.2, morale: 112, firesOnTheMove: true, sidearm: true }),
    health: 1.1, speed: 0.93, turn: 0.95, score: 150, grenades: 0, flashes: 0, issue: 'rolled', from: 3, weight: 1.2, alive: [2, 4], tank: null,
  },
  lightGrenadier: {
    id: 'lightGrenadier', base: 'trooper', name: 'Light Grenadier', lab: 'Light Grenadier',
    does: 'A rifleman with a tube under the barrel, for a man who sits still', counter: 'Move when you hear the thump. His shell belt goes up if you hit it',
    role: 'rifle', kit: kit('rifle', { near: 10, far: 26 }),
    health: 1, speed: 1, turn: 1, score: 150, grenades: 5, flashes: 0, issue: 'rolled', from: 4, weight: 1.2, alive: [2, 5],
    tank: { radius: 3.4, damage: 80, onDeath: 0 },
  },
  runner: {
    id: 'runner', base: 'trooper', name: 'Runner', lab: 'Runner',
    does: 'No plate, a small gun, and always round your side', counter: 'Anything that hits him stops him',
    role: 'rifle', kit: kit('rifle', { near: 4, far: 15, mag: 28, mags: 6, reload: 1.6, morale: 96 }),
    health: 0.85, speed: 1.28, turn: 1.4, score: 125, grenades: 0, flashes: 0, issue: 'rolled', from: 2, weight: 1.3, alive: [2, 5], tank: null,
  },
  doubleBarrel: {
    id: 'doubleBarrel', base: 'gunner', name: 'Double-Barrel', lab: 'Double-Barrel',
    does: 'Sprints in and gives you both barrels', counter: 'Two shots and he is helpless for three seconds',
    role: 'shotgun', kit: kit('shotgun', { near: 2, far: 8, mag: 2, mags: 14, reload: 3.1, morale: 108 }),
    health: 0.85, speed: 1.24, turn: 1.3, score: 150, grenades: 0, flashes: 0, issue: 'full', from: 3, weight: 1.2, alive: [2, 4], tank: null,
  },
  slugGunner: {
    id: 'slugGunner', base: 'gunner', name: 'Slug Gunner', lab: 'Slug Gunner',
    does: 'One heavy slug a time, out to 30 m', counter: 'Backing off does not help. Break his line of sight between shots',
    role: 'shotgun', kit: kit('shotgun', { near: 10, far: 26, mag: 5, mags: 7, reload: 3, morale: 105, firesOnTheMove: false }),
    health: 1.05, speed: 0.92, turn: 0.9, score: 175, grenades: 0, flashes: 0, issue: 'full', from: 4, weight: 1, alive: [2, 4], tank: null,
  },
  drumGunner: {
    id: 'drumGunner', base: 'gunner', name: 'Drum Gunner', lab: 'Drum Gunner',
    does: 'Walks at you in iron and does not stop firing', counter: 'He is slow. Keep your distance and take his legs, or his head',
    role: 'shotgun', kit: kit('shotgun', { near: 3, far: 10, mag: 20, mags: 4, reload: 4, morale: 122 }),
    health: 1.4, speed: 0.74, turn: 0.75, score: 225, grenades: 0, flashes: 0, issue: 'full', from: 6, weight: 0.9, alive: [1, 3], tank: null,
  },
  gunShieldBrute: {
    id: 'gunShieldBrute', base: 'brute', name: 'Gun-Shield Brute', lab: 'Gun-Shield Brute',
    does: 'The rotary gun behind a steel wall', counter: 'Go round him, shoot the legs under it, or wear the wall down',
    role: 'machinegun', kit: kit('machinegun', { firesOnTheMove: true }),
    health: 1, speed: 0.86, turn: 0.72, score: 275, grenades: 0, flashes: 0, issue: 'full', from: 5, weight: 1, alive: [1, 3], tank: null,
  },
  cannonBrute: {
    id: 'cannonBrute', base: 'brute', name: 'Cannon Brute', lab: 'Cannon Brute',
    does: 'Three slow exploding shells, one after another', counter: 'Keep moving sideways. The rack on his back goes up if you hit it',
    // Not the squad's gunner: his is an explosive weapon, and losing him is not losing the gun (roster.ts brings one with him).
    role: 'rocket', reloads: 'machinegun', kit: kit('machinegun', { near: 16, far: 40, mag: 9, mags: 5, reload: 4.4 }),
    health: 1, speed: 0.9, turn: 0.85, score: 300, grenades: 0, flashes: 0, issue: 'full', from: 6, weight: 0.8, alive: [1, 2],
    tank: { radius: 5, damage: 150, onDeath: 0.2 },
  },
  heavyGrenadier: {
    id: 'heavyGrenadier', base: 'rocketeer', name: 'Heavy Grenadier', lab: 'Heavy Grenadier',
    does: 'Six grenades in a drum, three at a time', counter: 'Get close: he will not fire at his own feet. His shells go up if you hit them',
    role: 'rocket', kit: kit('rocket', { near: 15, far: 36, mag: 6, mags: 4, reload: 4.4, morale: 112 }),
    health: 1.2, speed: 0.9, turn: 0.9, score: 225, grenades: 0, flashes: 0, issue: 'full', from: 6, weight: 1, alive: [1, 3],
    tank: { radius: 4.6, damage: 120, onDeath: 0.25 },
  },
  smokeMan: {
    id: 'smokeMan', base: 'rocketeer', name: 'Smoke Man', lab: 'Smoke Man',
    does: 'Hides a push behind smoke, and lobs a live one now and then', counter: 'Sonar and thermal see through it. Shoot the pots on his back and he hides himself',
    role: 'rocket', kit: kit('rocket', { near: 14, far: 34, mag: 6, mags: 4, reload: 4 }),
    health: 1, speed: 1, turn: 1, score: 175, grenades: 0, flashes: 0, issue: 'full', from: 5, weight: 0.9, alive: [1, 2], tank: null,
  },
  flasher: {
    id: 'flasher', base: 'rocketeer', name: 'Flasher', lab: 'Flasher',
    does: 'A small gun, and flash grenades from a tube', counter: 'Look away at the thump, or shoot the white rounds on his chest and blind him instead',
    role: 'rifle', kit: kit('rifle', { near: 8, far: 22, mag: 24, mags: 6, reload: 2 }),
    health: 1, speed: 1.08, turn: 1.1, score: 175, grenades: 0, flashes: 6, issue: 'full', from: 4, weight: 1, alive: [1, 2], tank: null,
  },
  combatMedic: {
    id: 'combatMedic', base: 'trooper', name: 'Combat Medic', lab: 'Combat Medic',
    does: 'Gets his squad back on its feet: bandages, tourniquets, and a fast drag to cover', counter: 'Kill him first, or the man under his hands',
    // One a squad, given by the squad and not by the dice (index.ts `pick`): weight 0 keeps him out of the draw.
    role: 'medic', reloads: 'rifle', kit: kit('medic', { near: 11, far: 24, mag: 26, mags: 5, reload: 1.9, morale: 135, firesOnTheMove: true }),
    health: 1.1, speed: 1.14, turn: 1.2, score: 200, grenades: 0, flashes: 0, issue: 'full', from: 1, weight: 0, alive: [99, 99], tank: null,
  },
  sniperSpotter: {
    id: 'sniperSpotter', base: 'trooper', name: 'Spotter', lab: 'Spotter',
    does: "A sniper's bodyguard: plate, a heavy rifle, and never more than a step away. With him there the sniper's beam shows only just before the shot",
    counter: 'Look for the glint of the scope. Kill him first and the beam gives the sniper away again',
    // He comes with a sniper and never else (index.ts `pick`): weight 0 keeps him out of the draw.
    role: 'rifle', kit: kit('rifle', { near: 8, far: 60, mag: 20, mags: 6, reload: 2.5, morale: 125 }),
    health: 1.2, speed: 1, turn: 1, score: 200, grenades: 0, flashes: 0, issue: 'full', from: 2, weight: 0, alive: [99, 99], tank: null,
  },
  // Every sniper of the round modes is one of these two (index.ts `pick`).
  deadeye: {
    id: 'deadeye', base: 'sniper', name: 'Deadeye', lab: 'Deadeye',
    does: 'A light, quick sniper: a short aim, a round that hurts and does not kill, and another right behind it',
    counter: 'He wears nothing. Any hit counts, and the second shot is the one to be behind something for',
    role: 'marksman', kit: kit('marksman', { mag: 8, mags: 6, reload: 2.2 }),
    health: 1, speed: 1.12, turn: 1.15, score: 175, grenades: 0, flashes: 0, issue: 'full', from: 2, weight: 0, alive: [99, 99], tank: null,
  },
  heavySniper: {
    id: 'heavySniper', base: 'sniper', name: 'Heavy Sniper', lab: 'Heavy Sniper',
    does: 'A rifle as long as he is: two seconds of aim, and most of your health',
    counter: 'He is slow to aim and slow to work the bolt. Move while he aims, shoot while he loads',
    role: 'marksman', kit: kit('marksman', { mag: 4, mags: 6, reload: 3.4, morale: 118 }),
    health: 1.5, speed: 0.88, turn: 0.85, score: 225, grenades: 0, flashes: 0, issue: 'full', from: 5, weight: 0, alive: [99, 99], tank: null,
  },
  // The same man twice, with the drum launcher and with the Brutes' cannon: they share a place in the draw and on the field.
  ultraGrenadier: {
    id: 'ultraGrenadier', base: 'rocketeer', name: 'Ultra Heavy Grenadier', lab: 'Ultra Heavy (launcher)',
    does: 'A walking bomb suit with a six-shot launcher', counter: 'Explosives barely touch him: it takes several to put him down. Use bullets, and go for the plates first',
    role: 'rocket', kit: kit('rocket', { near: 13, far: 34, mag: 6, mags: 5, reload: 4.2, morale: 140 }), suit: BOMB_SUIT,
    health: 1.7, speed: 0.68, turn: 0.72, score: 400, grenades: 0, flashes: 0, issue: 'full', from: 8, weight: 0.45, alive: [1, 2], tank: null,
  },
  ultraCannon: {
    id: 'ultraCannon', base: 'rocketeer', name: 'Ultra Heavy Grenadier', lab: 'Ultra Heavy (cannon)',
    does: "A walking bomb suit with a Brute's cannon", counter: 'Explosives barely touch him: it takes several to put him down. Use bullets, and go for the plates first',
    role: 'rocket', reloads: 'machinegun', kit: kit('rocket', { near: 15, far: 38, mag: 9, mags: 4, reload: 4.6, morale: 140, sidearm: false }), suit: BOMB_SUIT,
    health: 1.7, speed: 0.66, turn: 0.7, score: 400, grenades: 0, flashes: 0, issue: 'full', from: 8, weight: 0.45, alive: [1, 2], tank: null,
  },
};

export const SPECIAL_IDS = Object.keys(VARIANT_SHEETS) as SpecialId[];
export const sheetFor = (id: VariantId | null): VariantSheet | null => (id && Object.hasOwn(VARIANT_SHEETS, id) ? VARIANT_SHEETS[id as SpecialId] : null);

/** Subtypes that are one man to a squad and to the field: only one of them in a squad, and they are counted together. */
export const SAME: Partial<Record<SpecialId, SpecialId>> = { ultraGrenadier: 'ultraCannon', ultraCannon: 'ultraGrenadier' };

/** The facts chatter rows ask for (chatter/lines.json): `own` while he is the one talking, `him` while he is talked about. */
export const KIND_FACT: Readonly<Record<SpecialId, { readonly own: string; readonly him: string }>> = Object.fromEntries(
  (Object.keys(VARIANT_SHEETS) as SpecialId[]).map(id => {
    // One man, whichever gun he drew: the talk does not care.
    const who = id === 'ultraCannon' ? 'ultraGrenadier' : id;
    const name = who[0]!.toUpperCase() + who.slice(1);
    return [id, { own: `as${name}`, him: `kind${name}` }];
  }),
) as Record<SpecialId, { own: string; him: string }>;

/** The guns, as what a round does at wave 1 (the wave scales it as it does every soldier's). */
export const VARIANT_GUNS = {
  heavyRifle: { shots: 2, gap: 0.17, damage: 16, speed: 104, windup: 0.38, cooldown: [1.1, 1.7] },
  /** Snipers' rounds: `still` is what one does to somebody who has not moved for a second. `aim` includes the `lock` at its end. */
  deadeye: { damage: 36, still: 54, aim: 1.05, lock: 0.24, cooldown: [0.9, 1.4] },
  bigRifle: { damage: 74, still: 92, aim: 2.05, lock: 0.34, cooldown: [3, 4] },
  /** The same rifle on single shots, for a man with a window to defend. */
  spotterRifle: { shots: 3, gap: 0.24, damage: 13, speed: 108, windup: 0.42, cooldown: [1.2, 1.9] },
  belt: { shots: 14, gap: 0.085, damage: 4.2, speed: 96, windup: 0.42, cooldown: [0.7, 1.3] },
  runner: { shots: 7, gap: 0.066, damage: 3.6, speed: 82, windup: 0.2, cooldown: [0.5, 0.95] },
  medic: { shots: 5, gap: 0.08, damage: 3.4, speed: 82, windup: 0.3, cooldown: [1.1, 1.8] },
  flasher: { shots: 6, gap: 0.075, damage: 3.4, speed: 82, windup: 0.26, cooldown: [0.7, 1.25] },
  double: { shots: 2, gap: 0.3, pellets: 8, damage: 5.5, speed: 78, windup: 0.34, cooldown: [0.5, 0.8], spread: [0.068, 0.046], range: 10 },
  slug: { damage: 27, speed: 112, windup: 0.58, cooldown: [1.5, 2.2] },
  drum: { shots: 5, gap: 0.31, pellets: 6, damage: 4.1, speed: 76, windup: 0.46, cooldown: [0.8, 1.3], spread: [0.064, 0.046], range: 14 },
  cannon: { shots: 3, gap: 0.58, damage: 26, radius: 3, speed: 60, windup: 0.95, cooldown: [1.6, 2.4] },
  heavyTube: { shots: 3, gap: 0.5, damage: 40, radius: 4.2, windup: 0.8, cooldown: [1.8, 2.6] },
  lightTube: { damage: 46, radius: 4.6, windup: 0.5, cooldown: [3, 4] },
  smokeTube: { damage: 36, radius: 4, windup: 0.7, cooldown: [6, 8.5] },
} as const;

/** Metres: nobody lobs one at his own feet, or further than the tube carries on foot. */
export const TUBE_RANGE: readonly [number, number] = [8.5, 58];

/** Seconds between smoke rounds from one Smoke Man, flashes from one Flasher, and flashes from anyone's tube. */
export const SMOKE_EVERY = 15;
export const FLASH_EVERY: readonly [number, number] = [8, 12];
export const FLASH_REST = 6.5;
/** Seconds a man has to have stayed put, or out of sight in a known place, before a Light Grenadier lobs one of his own accord. */
export const SITS = 2.6;
export const LOB_EVERY: readonly [number, number] = [9, 14];

/** The heavy one is the rarer of the two snipers, and a round's first pair is as likely to be either once he has turned up. */
export const HEAVY_SNIPER = 0.4;

/** The share of open seats that go to a subtype on `round`, and the most of them in one squad of `size`. */
export const seatShare = (round: number): number => Math.min(0.62, 0.16 + 0.075 * Math.max(0, round - 1));
export const squadMost = (size: number): number => (size >= 8 ? 3 : size >= 4 ? 2 : 1);

/** Rank's say over what plate a rifleman is issued, over the round's own luck (`roll` 0..1, `count` what that luck gave: 0, 1 or 2). */
export function issuedPlates(rank: 'conscript' | 'regular' | 'veteran', count: number, roll: number): { carrier: boolean; helmet: boolean } {
  // Short of plate, always: a helmet if the round was generous, never the carrier.
  if (rank === 'conscript') return { carrier: false, helmet: count >= 2 };
  // Nearly always in full kit, whatever the round.
  if (rank === 'veteran') return roll < 0.82 ? { carrier: true, helmet: true } : { carrier: roll < 0.95, helmet: false };
  return { carrier: count >= 1, helmet: count >= 2 };
}
