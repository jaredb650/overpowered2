/**
 * Who in a squad is a subtype, putting him together, and what he does on his own judgement (docs/notes/troop-variants.md).
 *
 * A seat is a seat: whoever the wave sends as a trooper, gunner, brute or rocketeer may turn out to be one of the subtypes built on
 * him, or an ordinary man dressed for his rank. Nobody is added. The leader, the radioman, Overtime's troop seats, the Elites and
 * the Commander's own teams are always themselves.
 *
 * Squad tactics are not changed. A Light Grenadier and a Flasher carry the squad's grenades, so its frag and flash drills find them;
 * a Smoke Man watches for the squad crossing open ground; Runners, Double-Barrels and Drum Gunners are given somewhere to go between
 * the squad's orders. In co-op the host decides all of it, and a guest is told who a man is with his state (net/world/snapshot.ts).
 */
import * as THREE from 'three';
import { MISSION_ID } from '../../../campaign/select';
import type { Character } from '../../../characters/Character';
import type { Outfit } from '../../../characters/CharacterLibrary';
import { HumanoidBone as B } from '../../../characters/rig';
import { modelsOf, rankLook, RANK_MODELS, VARIANT_IDS, VARIANTS, type RankLook, type VariantId } from '../../../characters/variants/looks';
import { ACTIVE } from '../../../contracts/select';
import type { ContractId } from '../../../contracts/data';
import type { Ctx } from '../../../core/contracts';
import { rand, TAU } from '../../../core/math';
import type { PlateSpec } from '../../armor';
import { ENEMIES, type EnemyDef } from '../../data';
import { suitBrace } from '../../damage';
import { assignBalanceTraits } from '../../../gore/balanceTraits';
import type { Enemy } from '../../Enemy';
import type { EnemyManager } from '../../EnemyManager';
import { CARRIER } from '../../wounds/armour';
import type { Outpost } from '../index';
import type { Rank } from '../rank';
import { soldierOf, type Soldier } from '../soldier';
import type { OutpostSquad } from '../squad';
import {
  FLASH_EVERY, FLASH_REST, HEAVY_SNIPER, issuedPlates, KIND_FACT, LOB_EVERY, PLAIN, SAME, seatShare, sheetFor, SITS, SMOKE_EVERY, SPECIAL_IDS, squadMost, VARIANT_SHEETS, type SpecialId,
  type VariantSheet,
} from './plan';
import { cannonFits, wantsGunner, type Coming } from './roster';
import { trooperHelmet, VARIANT_PLATES, WALL } from './plates';
import { canLob, crowded, variantAttacks } from './weapons';

/** Fights made of rounds or endless waves. The campaign keeps the men its missions were built around. */
const MODES: ReadonlySet<ContractId> = new Set<ContractId>(['outpost', 'rooftop', 'badlands', 'endless_war', 'defense', 'proving_ground']);

/** The models of a sniper team, for the fights that have no other subtypes. */
export const PAIR_KINDS = ['deadeye', 'sniperSpotter', 'heavySniper'] as const satisfies readonly VariantId[];

/** What a man's rank and issue look like, as one byte: rank, helmet, carrier. Crosses to co-op guests with his subtype. */
const LOOKS: readonly RankLook[] = ['conscript', 'regular', 'veteran'];
export interface Issue { rank: RankLook; helmet: boolean; carrier: boolean; lead?: boolean }
/** Added to a look: he took his gun off a dead man (`takeOver`), and is dressed as he always was. */
const TOOK = 32;
export const packIssue = (i: Issue): number => LOOKS.indexOf(i.rank) | (i.helmet ? 4 : 0) | (i.carrier ? 8 : 0) | (i.lead ? 16 : 0);
export const readIssue = (n: number): Issue => ({ rank: LOOKS[Math.min(n & 3, 2)]!, helmet: (n & 4) !== 0, carrier: (n & 8) !== 0, lead: (n & 16) !== 0 });
const lookOf = (rank: Rank): RankLook => (rank === 'conscript' ? 'conscript' : rank === 'regular' ? 'regular' : 'veteran');

/** His own roll, 0..1, the same on every screen: which shell, cap or bare head. */
export const rollOf = (uid: number): number => ((Math.imul(uid ^ 0x5bd1e995, 0x9e3779b1) >>> 0) % 9973) / 9973;

/** The parts of the character library this needs. A test's stand-in may have none of them. */
interface Wardrobe {
  has?(id: string): boolean;
  propsReady?(models: readonly string[]): boolean;
  loadProps?(models: readonly string[]): Promise<void>;
  outfit?(char: Character, o: Outfit): boolean;
  takeUp?(char: Character, gun: string, stance: Outfit['stance']): boolean;
}
const wardrobe = (ctx: Ctx): Wardrobe => ctx.characters as unknown as Wardrobe;

/** Bodies the boot does not load, and props that are not a subtype's own. */
const BODIES = ['trooperLight', 'gunnerLight', 'bombSuit', 'spotterBody', 'deadeyeBody', 'heavySniperBody'] as const;
const isBody = (model: string): boolean => (BODIES as readonly string[]).includes(model);
/** What the archetypes themselves carry: in the library as soon as the body is. */
const STANDARD: ReadonlySet<string> = new Set(['trooper', 'gunner', 'brute', 'rocketeer', 'smg', 'shotgun', 'minigun', 'launcher', 'rocketPack', 'trooperHelmet', 'gunnerHelmet', 'rocketeerHelmet']);

/** Everything the subtypes and ranks need, soonest first: the ranks' looks, then each man by the round he may first come. */
export function loadOrder(): string[] {
  const out = [...RANK_MODELS, VARIANTS.rifleman.gun];
  for (const id of [...SPECIAL_IDS].sort((a, b) => VARIANT_SHEETS[a].from - VARIANT_SHEETS[b].from)) out.push(...modelsOf(id));
  return [...new Set(out)].filter(m => !STANDARD.has(m));
}

const loading = new WeakMap<object, Promise<void>>();
const loadingPair = new WeakMap<object, Promise<void>>();
/** Loads them one at a time, so no frame takes more than one upload. Safe to call twice; one that fails leaves its man an ordinary one. */
export function preloadVariants(ctx: Ctx): Promise<void> {
  const lib = wardrobe(ctx);
  if (!lib?.loadProps || !ctx.characters?.load) return Promise.resolve();
  let p = loading.get(lib);
  if (!p) {
    p = (async () => {
      for (const model of loadOrder()) await loadOne(ctx, model);
    })();
    loading.set(lib, p);
  }
  return p;
}

async function loadOne(ctx: Ctx, model: string): Promise<void> {
  try {
    if (isBody(model)) await ctx.characters.load([model]);
    else await wardrobe(ctx).loadProps!([model]);
  } catch (err) {
    console.warn('[variants] model did not load', model, err);
  }
}

/** Only what a sniper and his Spotter wear: all the campaign and The Crucible need. */
export function preloadPairs(ctx: Ctx): Promise<void> {
  const lib = wardrobe(ctx);
  if (!lib?.loadProps || !ctx.characters?.load) return Promise.resolve();
  let p = loadingPair.get(lib);
  if (!p) {
    p = (async () => {
      for (const model of new Set(PAIR_KINDS.flatMap(id => modelsOf(id)))) if (!STANDARD.has(model)) await loadOne(ctx, model);
    })();
    loadingPair.set(lib, p);
  }
  return p;
}

const ready = (ctx: Ctx, models: readonly string[]): boolean => {
  const lib = wardrobe(ctx);
  if (!lib?.propsReady || !lib.has) return false;
  return models.every(m => STANDARD.has(m) || (isBody(m) ? lib.has!(m) : lib.propsReady!([m])));
};
/** Whether this man can be put together now. */
export const variantReady = (ctx: Ctx, id: VariantId): boolean => ready(ctx, modelsOf(id));

const defs = new Map<SpecialId, EnemyDef>();
/** His base man's row with the sheet's name, pace and weak point. The id stays the base man's: he is one, to everything that asks. */
export function variantDef(sheet: VariantSheet): EnemyDef {
  let def = defs.get(sheet.id);
  if (!def) {
    const base = ENEMIES[sheet.base];
    def = {
      ...base, suit: sheet.suit, name: sheet.name, speed: base.speed * sheet.speed, turn: base.turn * sheet.turn, score: sheet.score, sidearm: sheet.kit.sidearm,
      // Only a hit on the ammunition itself sets it off (`PlateSpec.cookOff`), so no region of the body does.
      tank: sheet.tank ? { ...sheet.tank, regions: [], rearOnly: false } : sheet.base === 'rocketeer' ? undefined : base.tank,
    };
    defs.set(sheet.id, def);
  }
  return def;
}

/** A body of another archetype under the same man: what a light body needs. False while it is not loaded. */
export function swapBody(e: Enemy, ctx: Ctx, archetype: string): boolean {
  if (e.char.archetype === archetype) return true;
  const lib = ctx.characters;
  const scene = ctx.render?.scene;
  if (!lib?.has?.(archetype) || !scene) return false;
  const was = e.char;
  const next = lib.spawn(archetype);
  next.root.position.copy(was.root.position);
  // His angles, not the quaternion: a yaw past a quarter turn comes back out of one as half turns about x and z, and the yaw
  // written on top of those every frame (EnemyManager `place`) then faces him backwards.
  next.root.rotation.copy(was.root.rotation);
  scene.add(next.root);
  assignBalanceTraits(next.root, e.uid);
  ctx.gore?.releaseChar?.(was);
  was.release();
  e.char = next;
  return true;
}

/** The plates this man wears, in an order the host and every guest agree on. */
export function platesFor(id: VariantId, issue: Issue, uid: number): readonly PlateSpec[] {
  const sheet = sheetFor(id);
  if (sheet) {
    const own = VARIANT_PLATES[id] ?? [];
    if (sheet.base === 'brute') return [...ENEMIES.brute.plates!, ...own];
    // Without a helmet of his own issue he fights in his mask.
    return issue.helmet || sheet.issue === 'full' ? own : own.filter(p => !p.regions.includes('head'));
  }
  const out: PlateSpec[] = [];
  if (issue.carrier) out.push(CARRIER);
  if (issue.helmet) out.push(trooperHelmet(id === 'rifleman' ? rankLook(id, issue.rank, true, rollOf(uid), issue.lead).head! : 'gunnerHelmet'));
  return out;
}

const _kits = new Map<string, readonly PlateSpec[]>();

/**
 * Dresses `e` as `id`: his body, gun, headgear, worn pieces and plates, and his guns' rules. No squad needed (the Test Range). False,
 * with nothing changed, while a model is missing.
 */
export function putTogether(e: Enemy, id: VariantId, issue: Issue, ctx: Ctx, manager: Pick<EnemyManager, 'fitPlates'>): boolean {
  const lib = wardrobe(ctx);
  const look = rankLook(id, issue.rank, issue.helmet, rollOf(e.uid), issue.lead);
  const v = VARIANTS[id];
  const worn = [...v.worn, ...look.extra];
  const need = [look.body, v.gun, look.head, v.onGun, ...worn.map(w => w.model)].filter((m): m is string => !!m);
  if (!lib?.outfit || !ready(ctx, need)) return false;
  if (!swapBody(e, ctx, look.body)) return false;
  if (!lib.outfit(e.char as unknown as Character, { gun: v.gun, head: look.head, worn, onGun: v.onGun, stance: v.stance })) return false;
  const key = `${id}:${packIssue(issue)}:${look.head}`;
  let plates = _kits.get(key);
  if (!plates) _kits.set(key, (plates = platesFor(id, issue, e.uid)));
  manager.fitPlates(e, plates as PlateSpec[]);
  const sheet = sheetFor(id);
  if (sheet) {
    e.def = variantDef(sheet);
    e.displayName = sheet.name;
    e.score = sheet.score;
  }
  if (sheet?.suit) e.char.brace = () => suitBrace(e, ctx.time.elapsed);
  const attacks = variantAttacks(id);
  if (attacks) e.attacks = attacks;
  e.variantCode = VARIANT_IDS.indexOf(id) + 1;
  e.variantLook = packIssue(issue);
  return true;
}

/** His wall is still on the gun. */
export function wallUp(e: Enemy): boolean {
  for (let i = 0; i < e.plates.length; i++) if (e.plates[i]!.spec === WALL) return e.plates[i]!.hp > 0;
  return false;
}

/** Drills in which a squad crosses ground the player can see. */
const CROSSING: ReadonlySet<string> = new Set(['flank', 'rush', 'cutOff', 'breach', 'retreat', 'regroup']);
/** Seconds an order of his own stands before he thinks better of it. */
const OWN_PATIENCE = 3;
const TICK = 0.2;
const TALK_TICK = 7;

/** Somebody in it carries a machine gun: a Brute with one, or a trooper. */
const hasGunner = (squad: OutpostSquad): boolean => squad.members.some(m => m.role === 'machinegun');

const _p = new THREE.Vector3();
const _q = new THREE.Vector3();

export class Variants {
  /** Every man fielded this run, by subtype, for tests and the balance bots. */
  readonly fielded = new Map<VariantId, number>();
  private readonly landing: { at: THREE.Vector3; due: number }[] = [];
  /** Guest: men told of before their models were in. */
  private readonly waiting = new Map<Enemy, number>();
  private forced: VariantId | null = null;
  private plain = 0;
  private tickAt = 0;
  private flashAt = 0;
  private talkAt = 0;

  constructor(private readonly o: Outpost) {}

  /** Whether this fight has them at all. */
  get on(): boolean {
    return MODES.has(ACTIVE.def.id) && !MISSION_ID && !this.o.isStealthMode && !this.o.w.ctx.pvp?.active;
  }

  /** Whether its snipers and their Spotters are dressed as such: everywhere but where a plate would spoil a quiet kill. */
  private get pairs(): boolean {
    return this.on || (!!MISSION_ID && !this.o.isStealthMode && !this.o.w.ctx.pvp?.active);
  }

  init(): void {
    if (this.on) void preloadVariants(this.o.w.ctx);
    else if (this.pairs) void preloadPairs(this.o.w.ctx);
  }

  reset(): void {
    this.landing.length = 0;
    this.waiting.clear();
    this.fielded.clear();
    this.forced = null;
    this.plain = 0;
    this.tickAt = this.flashAt = this.talkAt = 0;
  }

  /** The next man spawned is this one, whatever the round says (the lab, tests). */
  force(id: VariantId | null): void {
    this.forced = id;
  }

  /** Whoever `spawn` brings on is left as he is: a body about to be dressed as something else. */
  asIssued<T>(spawn: () => T): T {
    this.plain++;
    try {
      return spawn();
    } finally {
      this.plain--;
    }
  }

  private alive(id: SpecialId): number {
    let n = 0;
    for (const s of this.o.soldiers) if (s.variant?.id === id && s.e.alive && s.fate === 'none') n++;
    return n;
  }

  /** Who the man taking the next seat of `squad` is. Null: himself, and nothing here touches him. */
  pick(e: Enemy, squad: OutpostSquad, roll: () => number = Math.random): VariantId | null {
    if (e.id === 'sniper') return this.pickSniper(roll);
    if (!Object.hasOwn(PLAIN, e.id)) return null;
    const base = e.id as keyof typeof PLAIN;
    const { ctx } = this.o.w;
    if (this.forced) {
      const id = this.forced;
      this.forced = null;
      return variantReady(ctx, id) ? id : null;
    }
    // The other half of a sniper team, whoever drives it.
    if (squad.sniperTeam && base === 'trooper') return this.pairs && this.plain === 0 && variantReady(ctx, 'sniperSpotter') ? 'sniperSpotter' : null;
    // A mission's squad with a sniper in it: the trooper who comes in right behind him (roster.ts `withSpotters`).
    if (MISSION_ID && base === 'trooper' && this.pairs && this.plain === 0 && squad.members.at(-1)?.role === 'marksman' && variantReady(ctx, 'sniperSpotter')) return 'sniperSpotter';
    // Defense drives every squad it has itself (contracts/defense/director.ts): there `directed` says nothing about who they are.
    if (!this.on || this.plain > 0 || (squad.directed && ACTIVE.def.id !== 'defense') || squad.eliteTeam) return null;
    const own = PLAIN[base];
    const seat = this.o.overtimeActive ? this.o.waves.overtimeLoop.seatOf(squad) : squad.members.length === 0 ? 'leader' : 'member';
    // A troop's seat, the platoon's, or a man of no arrival: somebody else is about to dress him.
    if (seat !== 'member' && seat !== 'leader' && seat !== 'radio') return null;
    const round = this.o.round;
    const size = Math.max(squad.size, squad.members.length + 1);
    const coming = this.coming(squad, size);
    if (squad.arrived === 0) squad.owedGunner = wantsGunner(coming, round, roll);
    if (base === 'trooper') {
      // He takes the squad over as he joins it (squad.ts `join`): the team lead, and nobody else.
      if (seat === 'leader' || !squad.leader || squad.leader.role !== 'rifle') return own;
      const medic = squad.members.some(m => m.role === 'medic');
      // Overtime's radio is the first rifleman's: he keeps it if another trooper is coming to be the medic.
      if (!medic && variantReady(ctx, 'combatMedic') && (seat === 'member' || coming.troopers === 0)) return 'combatMedic';
      if (seat !== 'member') return own;
      if (squad.owedGunner && !hasGunner(squad) && variantReady(ctx, 'machineGunner')) return 'machineGunner';
    } else if (seat !== 'member') return own;
    let have = 0;
    for (const m of squad.members) if (m.variant && m.role !== 'medic') have++;
    if (have >= squadMost(size)) return own;
    // Most of a squad is troopers, so each of their seats is less likely to be somebody else than the one heavy's is.
    if (roll() >= seatShare(round) * (base === 'trooper' ? 0.62 : base === 'rocketeer' ? 1.25 : 1)) return own;
    const cap = this.o.overtimeActive ? 1 : 0;
    let total = 0;
    const open: [SpecialId, number][] = [];
    for (const id of SPECIAL_IDS) {
      const sheet = VARIANT_SHEETS[id];
      if (sheet.base !== base || sheet.weight === 0 || sheet.from > round || squad.members.some(m => m.variant && (m.variant === sheet || m.variant.id === SAME[id]))) continue;
      if (id === 'cannonBrute' && !cannonFits(coming, hasGunner(squad), squad.members.some(m => m.role === 'medic'))) continue;
      if (this.alive(id) + (SAME[id] ? this.alive(SAME[id]!) : 0) >= sheet.alive[cap]! || !variantReady(ctx, id)) continue;
      // The round he may first come, he usually does: a new man is met, not stumbled on three rounds later.
      const weight = sheet.weight * (sheet.from === round ? 2.5 : 1);
      total += weight;
      open.push([id, weight]);
    }
    let r = roll() * total;
    for (const [id, weight] of open) {
      r -= weight;
      if (r > 0) continue;
      // The squad's drills are built round a gun, and a cannon is not one: a Machine Gunner is owed, in the next seat that can be his.
      if (id === 'cannonBrute' && !hasGunner(squad)) squad.owedGunner = true;
      return id;
    }
    return own;
  }

  /** Which sniper he is. Neither, on a quiet job or while they are loading: the man in the rag suit. */
  private pickSniper(roll: () => number): VariantId | null {
    const { ctx } = this.o.w;
    if (this.forced) {
      const id = this.forced;
      this.forced = null;
      return variantReady(ctx, id) ? id : null;
    }
    if (!this.pairs || this.plain > 0) return null;
    const heavy = (MISSION_ID ? variantReady(ctx, 'heavySniper') : this.o.round >= VARIANT_SHEETS.heavySniper.from) && roll() < HEAVY_SNIPER && variantReady(ctx, 'heavySniper');
    return heavy ? 'heavySniper' : variantReady(ctx, 'deadeye') ? 'deadeye' : null;
  }

  /** What is still to come of this squad after the man now arriving. */
  private coming(squad: OutpostSquad, size: number): Coming {
    const list = squad.roster;
    if (this.o.overtimeActive) {
      const loop = this.o.waves.overtimeLoop;
      return { troopers: loop.rifleSeatsLeft(squad), brute: !!list?.includes('brute') || squad.members.some(m => m.e.id === 'brute'), size };
    }
    if (!list) return { troopers: 0, brute: squad.members.some(m => m.e.id === 'brute'), size };
    let troopers = 0;
    for (let i = squad.arrived + 1; i < list.length; i++) if (list[i] === 'trooper') troopers++;
    return { troopers, brute: list.includes('brute'), size: list.length };
  }

  /** Before he joins his squad: his role decides his team, his kit his ranges and magazines. */
  enroll(s: Soldier, id: VariantId): void {
    const sheet = sheetFor(id);
    if (!sheet) return;
    s.variant = sheet;
    s.role = sheet.role;
    s.def = sheet.kit;
    s.morale = s.baseMorale = sheet.kit.morale;
    s.mag = sheet.kit.mag;
    s.reserve = sheet.kit.mags;
    s.hustle = Math.max(1, sheet.speed);
    s.ownAt = this.o.w.now + rand(1.5, 4);
    s.e.maxHealth *= sheet.health;
    s.e.health = s.e.maxHealth;
  }

  /**
   * Once he has a rank: what he is issued and how he looks. `luck` is what the round's own luck gave him of the ordinary kit
   * (0, 1 or 2 pieces). True if he was dressed; false leaves him to the ordinary kit.
   */
  fit(s: Soldier, id: VariantId, luck: number): boolean {
    const e = s.e;
    const rank = lookOf(s.rank);
    // Only a veteran shotgunner shows it; the other three ordinary heads are how their families are told apart.
    if (!s.variant && id !== 'rifleman' && !(id === 'pump' && rank === 'veteran')) return false;
    const issue: Issue = { rank, ...issuedPlates(s.variant ? 'regular' : rank, luck, Math.random()), lead: id === 'rifleman' && s.isLeader };
    if (s.variant?.issue === 'full') issue.helmet = true;
    if (!putTogether(e, id, issue, this.o.w.ctx, this.o.manager)) {
      // A model went missing between the pick and here: he is an ordinary man after all.
      if (s.variant) this.unmake(s);
      return false;
    }
    if (s.variant) {
      s.grenades = s.variant.grenades;
      s.flashes = s.variant.flashes;
    }
    this.fielded.set(id, (this.fielded.get(id) ?? 0) + 1);
    return true;
  }

  private unmake(s: Soldier): void {
    s.e.maxHealth /= s.variant!.health;
    s.e.health = s.e.maxHealth;
    s.variant = null;
    s.hustle = 1;
  }

  // -------------------------------------------------------------------------------------------
  // A dead gunner's gun (outpost/moments.ts)
  // -------------------------------------------------------------------------------------------

  /** He carries the troopers' belt gun. Never a Brute's: that one is part of his arm. */
  carries(s: Soldier): boolean {
    return s.variant?.id === 'machineGunner' && s.role === 'machinegun';
  }

  /** It is out of his dead hands and on the floor. Where it lies, kept up to date while it falls. */
  letGo(s: Soldier): THREE.Vector3 | null {
    return this.o.putDown(s.e);
  }

  /** `s` has it now, with what was left on the belt, and is the squad's gunner. His own rifle he leaves. */
  issue(s: Soldier): void {
    const sheet = sheetFor('machineGunner')!;
    if (!this.arm(s.e)) return;
    s.variant = sheet;
    s.role = sheet.role;
    s.def = sheet.kit;
    s.mag = Math.ceil(sheet.kit.mag * rand(0.45, 0.8));
    s.reserve = 2;
    s.weapon = 'primary';
    s.dry = false;
    s.reloadUntil = 0;
    s.team = 0;
    s.ownAt = Infinity;
    s.e.variantCode = VARIANT_IDS.indexOf('machineGunner') + 1;
    s.e.variantLook = (s.e.variantLook & 31) | TOOK;
    s.squad.owedGunner = false;
    s.squad.thinkAt = Math.min(s.squad.thinkAt, this.o.w.now + 0.2);
  }

  /** The gun in his hands and its rules, and nothing else about him changed. */
  private arm(e: Enemy): boolean {
    const lib = wardrobe(this.o.w.ctx);
    const v = VARIANTS.machineGunner;
    if (!lib?.takeUp?.(e.char as unknown as Character, v.gun, v.stance)) return false;
    e.attacks = variantAttacks('machineGunner') ?? e.attacks;
    return true;
  }

  /** Co-op guest: the host's word on who this copy is (`Enemy.variantCode`, `variantLook`). Kept until his models are in. */
  adopt(e: Enemy, code: number, look: number): void {
    const id = VARIANT_IDS[code - 1];
    if (!id || (e.variantCode === code && e.variantLook === look)) return;
    if (look & TOOK) {
      if (!this.arm(e)) return void this.waiting.set(e, code | look << 8);
      this.waiting.delete(e);
      e.variantCode = code;
      e.variantLook = look;
      const man = soldierOf(e), kit = sheetFor(id);
      if (man && kit) {
        man.variant = kit;
        man.role = kit.role;
        man.def = kit.kit;
      }
      return;
    }
    const s = soldierOf(e);
    const sheet = sheetFor(id);
    if (s && sheet) {
      s.variant = sheet;
      s.role = sheet.role;
      s.def = sheet.kit;
      s.hustle = Math.max(1, sheet.speed);
    }
    // His guns first: the host may have him firing already.
    const attacks = variantAttacks(id);
    if (attacks) e.attacks = attacks;
    if (putTogether(e, id, readIssue(look), this.o.w.ctx, this.o.manager)) {
      this.waiting.delete(e);
      return;
    }
    this.waiting.set(e, code | look << 8);
    void (this.on ? preloadVariants : preloadPairs)(this.o.w.ctx);
  }

  /** A smoke round will come down at `at` in `seconds`. */
  smokeLands(at: THREE.Vector3, seconds: number): void {
    this.landing.push({ at: at.clone(), due: this.o.w.now + seconds });
  }

  update(dt: number): void {
    const { o } = this;
    const now = o.w.now;
    for (let i = this.landing.length - 1; i >= 0; i--) {
      const l = this.landing[i]!;
      if (now < l.due) continue;
      this.landing.splice(i, 1);
      o.commander.smoke.pop(l.at);
    }
    // Where there is no Commander nobody else keeps the clouds going.
    if (o.commanderDisabled) o.commander.smoke.update(dt);
    for (const s of o.soldiers) if (s.variant?.id === 'gunShieldBrute') this.carryWall(s.e);
    if (now < this.tickAt) return;
    this.tickAt = now + TICK;
    for (const [e, packed] of this.waiting) {
      if (!e.alive) this.waiting.delete(e);
      else this.adopt(e, packed & 255, packed >>> 8);
    }
    if (o.isGuest) return;
    for (const s of o.soldiers) if (s.variant) this.judge(s, s.variant, now);
    if (now >= this.talkAt) {
      this.talkAt = now + TALK_TICK;
      this.talkOf(now);
    }
  }

  /** Now and then the men say something of the one beside them who is not like the rest, and a radio asks after him. */
  private talkOf(now: number): void {
    const { o } = this;
    const near = o.soldiers.filter(s => s.variant && s.fighting && s.e.alive && !s.silent);
    if (near.length === 0) return;
    const about = near[Math.floor(Math.random() * near.length)]!;
    const flags = { [KIND_FACT[about.variant!.id].him]: true };
    if (o.overtimeActive && Math.random() < 0.35) {
      const op = o.squads.find(q => q !== about.squad && q.radioman?.fighting && !q.eliteTeam)?.radioman;
      if (op && o.comms.say('kindNet', op, null, { flags }) >= 0) return;
    }
    // Not in the thick of it: these are things said between bursts.
    const by = o.soldiers.find(m => m !== about && !m.variant && !m.elite && m.fighting && !m.sees && now - m.hitAt > 4 && m.e.position.distanceToSquared(about.e.position) < 13 * 13);
    if (by) o.comms.say('kindNear', by, null, { flags });
  }

  /** The wall is on the hand beside the gun, so what moves the gun in the hand has to move it too; and it goes where the gun goes. */
  private carryWall(e: Enemy): void {
    const plate = e.plates.find(p => p.spec === WALL);
    if (!plate || plate.hp <= 0) return;
    if (!plate.mesh.visible || !e.maim.gunArm) {
      e.armor = Math.max(0, e.armor - plate.hp);
      plate.hp = 0;
      return;
    }
    const gun = e.char.bones[B.handR]?.children.find(o => o.name === 'minigun' && o.visible);
    if (!gun || plate.mesh.parent !== gun.parent) return;
    plate.mesh.position.copy(gun.position);
    plate.mesh.quaternion.copy(gun.quaternion);
  }

  // -------------------------------------------------------------------------------------------
  // His own judgement
  // -------------------------------------------------------------------------------------------

  private judge(s: Soldier, sheet: VariantSheet, now: number): void {
    const { e, squad } = s;
    if (s.ownUntil > 0 && now > s.ownUntil) {
      // The moment has gone: a throw he never got off is not still owed.
      s.ownUntil = 0;
      s.smokeWanted = false;
      if (s.throwKind && !e.attack) s.throwKind = null;
    }
    if (!s.fighting || s.silent || squad.directed || s.patient || s.scramble || s.injuries.concussed(now) || s.state === 'panicked' || s.state === 'broken') return;
    if (now < s.ownAt || e.attack || s.throwKind || s.smokeWanted || s.weapon !== 'primary') return;
    const quiet = now - squad.seenAt;
    switch (sheet.id) {
      case 'lightGrenadier': {
        if (s.grenades <= 0 || s.reloadUntil > now || quiet > 7) return;
        const sits = this.o.stillFor >= SITS || quiet > 1.4;
        if (!sits || !canLob(e, this.o.w, squad.threat) || crowded(s, squad.threat, 5)) return;
        this.order(s, 'frag', now);
        s.ownAt = now + rand(LOB_EVERY[0], LOB_EVERY[1]);
        return;
      }
      case 'flasher': {
        if (s.flashes <= 0 || quiet > 2 || now < this.flashAt || !canLob(e, this.o.w, squad.threat)) return;
        this.order(s, 'flash', now);
        this.flashAt = now + FLASH_REST;
        s.ownAt = now + rand(FLASH_EVERY[0], FLASH_EVERY[1]);
        return;
      }
      case 'smokeMan': {
        if (s.mag <= 0 || s.reloadUntil > now || !this.wantsSmoke(s, now)) return;
        s.smokeWanted = true;
        s.ownUntil = now + OWN_PATIENCE;
        s.ownAt = now + SMOKE_EVERY;
        return;
      }
      case 'runner': {
        if (quiet > 8 || s.hasOrder || s.reloadUntil > now) return;
        s.ownAt = now + rand(4, 7);
        if (this.goRound(s, rand(1.05, 1.85), rand(8, 13), true)) this.o.comms.say('runnerGo', s);
        return;
      }
      case 'doubleBarrel': {
        if (quiet > 6) return;
        if (s.reloadUntil > now) {
          // Empty, and he knows it: out of there, and back when he has shut the breech.
          s.ownAt = now + 1.2;
          if (e.dist < 14 && s.task === 'hold') this.fallOff(s);
          return;
        }
        if (s.mag < 2 || s.hasOrder || e.dist < 6 || e.dist > 34) return;
        s.ownAt = now + rand(1.8, 2.6);
        if (this.goRound(s, rand(0.15, 0.6), 4.2, false)) this.o.comms.say('doubleGo', s);
        return;
      }
      case 'drumGunner': {
        // He keeps walking. That is all he does, and it is enough.
        if (quiet > 6 || s.hasOrder || s.reloadUntil > now || e.dist < 8) return;
        s.ownAt = now + rand(2.2, 3.2);
        this.close(s, 7.5, 1);
        return;
      }
      default:
    }
  }

  private order(s: Soldier, kind: 'frag' | 'flash', now: number): void {
    s.throwKind = kind;
    s.throwAt.copy(s.squad.threat);
    s.ownUntil = now + OWN_PATIENCE;
  }

  /** His squad is about to be, or is, out in front of the player. Writes where a cloud would hide them. */
  private wantsSmoke(s: Soldier, now: number): boolean {
    let best: OutpostSquad | null = null;
    let bestD = 34 * 34;
    for (const q of this.o.squads) {
      if (q.eliteTeam || q.drill === null || !CROSSING.has(q.drill) || now - q.seenAt > 6 || q.fighters() < 2) continue;
      const lead = q.members.find(m => m.fighting && m.task === 'move') ?? null;
      if (!lead) continue;
      const d = lead.e.position.distanceToSquared(s.e.position);
      if (d < bestD) {
        best = q;
        bestD = d;
        _q.copy(lead.e.position);
      }
    }
    if (!best) return false;
    const gap = Math.hypot(best.threat.x - _q.x, best.threat.z - _q.z);
    // Closer than this there is no ground left to hide.
    if (gap < 13) return false;
    _p.lerpVectors(_q, best.threat, Math.min(0.62, 1 - 8 / gap));
    if (!this.o.w.ctx.world.nav.nearest(_p, 5, _p) || !canLob(s.e, this.o.w, _p)) return false;
    s.smokeAt.copy(_p);
    return true;
  }

  /** To a place `metres` from the player and `angle` radians round from where he stands now, by whichever side is nearer to hand. */
  private goRound(s: Soldier, angle: number, metres: number, cover: boolean): boolean {
    const { squad, e } = s;
    const at = Math.atan2(e.position.x - squad.threat.x, e.position.z - squad.threat.z);
    const nav = this.o.w.ctx.world.nav;
    const first = squad.flankSide * (e.side || 1);
    for (const side of [first, -first]) {
      const a = (at + side * angle) % TAU;
      _p.set(squad.threat.x + Math.sin(a) * metres, squad.threat.y, squad.threat.z + Math.cos(a) * metres);
      if (!nav.nearest(_p, 3.5, _p)) continue;
      if (_p.distanceToSquared(e.position) < 9) continue;
      const spot = cover ? squad.coverNear(s, _p, 5) : null;
      this.o.order(s, spot ? spot.position : _p, spot, 2, 0);
      return true;
    }
    return false;
  }

  private fallOff(s: Soldier): void {
    const spot = s.squad.coverNear(s, s.e.position, 14);
    if (spot && spot !== s.spot) this.o.order(s, spot.position, spot, 2, 0);
  }

  /** Straight at him, to `metres` off. */
  private close(s: Soldier, metres: number, urgency: 0 | 1 | 2): void {
    const { squad, e } = s;
    _p.subVectors(e.position, squad.threat).setY(0);
    const d = _p.length();
    if (d < metres + 1) return;
    _p.multiplyScalar(Math.max(metres, d - 9) / d).add(squad.threat);
    if (this.o.w.ctx.world.nav.nearest(_p, 3, _p)) this.o.order(s, _p, null, urgency, 0);
  }
}
