/**
 * The Sandbox's Wave Control rules (docs/notes/proving-ground.md, "Wave Control"): which wave list plays, from which wave, how many
 * at once, which enemy families, how long the break, and which gates. Plain data and arithmetic, no three.js, so the tests and the
 * terminal page read it as the waves do (enemies/provingWaves.ts plays it).
 *
 * Four presets, one button each:
 *   crucible  The Crucible's own list (enemies/rules.ts ROSTER, Tallow zombies included) with its Juggernauts and Titans.
 *   humans    Endless Humans' squads (enemies/outpost/doctrine.ts composeOutpostWave), waves 1 to 10, ending after 10 as that mode does.
 *   vehicles  Technicals, troop trucks and tanks from the gates, crewed, with soldiers on foot behind them.
 *   bosses    Only the bosses the Crucible itself uses: the Juggernaut and the Titan. Never the Sump's (BROKEN_BOSSES).
 */
import type { EnemyId } from '../../core/gameplay';
import { composeOutpostWave, waveStrength } from '../../enemies/outpost/doctrine';
import { cloneRules, DEFAULT_RULES, sanitizeRules, SWARM_IDS, type CrucibleRules, type SwarmId } from '../../enemies/rules';

export type WavePreset = 'crucible' | 'humans' | 'vehicles' | 'bosses';
export type GateMode = 'all' | 'far';
export type EnemyFamily = 'zombies' | 'soldiers' | 'drones' | 'tallow' | 'bosses';
export type AssaultVehicle = 'humvee' | 'truck' | 'tank';

export const PRESETS: readonly WavePreset[] = ['crucible', 'humans', 'vehicles', 'bosses'];
export const FAMILIES: readonly EnemyFamily[] = ['zombies', 'soldiers', 'drones', 'tallow', 'bosses'];

/** Every enemy the waves can bring, by family (the Custom page's switches). */
export const FAMILY_OF: Readonly<Record<SwarmId | 'juggernaut' | 'titan', EnemyFamily>> = {
  husk: 'zombies', bomber: 'zombies', stalker: 'zombies', skitter: 'zombies', leaper: 'zombies', burner: 'zombies',
  trooper: 'soldiers', gunner: 'soldiers', brute: 'soldiers', rocketeer: 'soldiers', riot: 'soldiers', sniper: 'soldiers', warden: 'soldiers',
  drone: 'drones',
  turned_bailiff: 'tallow', hound: 'tallow', spitter: 'tallow', bloater: 'tallow', lurker: 'tallow', howler: 'tallow', butcher: 'tallow',
  juggernaut: 'bosses', titan: 'bosses',
};

/** The Crucible's own bosses: the only ones Boss Rush or any preset ever sends. */
export const CRUCIBLE_BOSSES: readonly EnemyId[] = ['juggernaut', 'titan'];
/** The Sump's bosses are broken (owner's rule): no preset may send them, ever. The tests hold every list to it. */
export const BROKEN_BOSSES: readonly EnemyId[] = ['damaged_titan', 'misprint', 'remainder'];

export interface WaveControlRules {
  preset: WavePreset;
  /** The first wave played. */
  startWave: number;
  /** Most enemies alive at once; the feed holds the rest of a wave back. */
  cap: number;
  families: Record<EnemyFamily, boolean>;
  /** Seconds between waves (a boss wave's break is the same here). */
  breakSeconds: number;
  /** All 8 survival gates, or only the 4 farthest from the player. */
  gates: GateMode;
}

export interface Limit {
  min: number;
  max: number;
  step: number;
}

/** The map's own hard cap (EnemyManager.spawn: 72 on The Sandbox). */
export const MAP_CAP = 72;

export const LIMITS = {
  startWave: { min: 1, max: 50, step: 1 },
  cap: { min: 8, max: MAP_CAP, step: 4 },
  breakSeconds: { min: 0, max: 60, step: 5 },
} as const satisfies Record<string, Limit>;

/** Endless Humans ends at round 10 (enemies/commander/adaptations.ts FINAL_WAVE), and so does its preset here. */
export const HUMANS_LAST_WAVE = 10;
/** Near Endless Humans' own numbers: 18 soldiers in the fight at once (doctrine.ts MAX_HOSTILE, here on the cap's grid of 4) and an 8 s break plus the walk. */
const HUMANS_CAP = 20;
const HUMANS_BREAK = 10;

export const PRESET_NAMES: Readonly<Record<WavePreset, string>> = {
  crucible: 'Crucible rules',
  humans: 'Endless Humans',
  vehicles: 'Vehicle Assault',
  bosses: 'Boss Rush',
};

export const FAMILY_NAMES: Readonly<Record<EnemyFamily, string>> = {
  zombies: 'Zombies',
  soldiers: 'Soldiers',
  drones: 'Drones',
  tallow: 'Tallow zombies',
  bosses: 'Bosses',
};

const ALL_FAMILIES = (): Record<EnemyFamily, boolean> => ({ zombies: true, soldiers: true, drones: true, tallow: true, bosses: true });

/** The highest start wave a preset takes. */
export const maxStartWave = (preset: WavePreset): number => (preset === 'humans' ? HUMANS_LAST_WAVE : LIMITS.startWave.max);

/** The last wave a preset plays: Endless Humans stops after 10, the rest go on. */
export const lastWave = (preset: WavePreset): number => (preset === 'humans' ? HUMANS_LAST_WAVE : Infinity);

export function snap(v: number, limit: Limit, fallback: number): number {
  if (!Number.isFinite(v)) return fallback;
  const stepped = limit.min + Math.round((v - limit.min) / limit.step) * limit.step;
  return Math.min(limit.max, Math.max(limit.min, stepped));
}

/** A preset's rules, from `startWave` (snapped into the preset's range). */
export function presetRules(preset: WavePreset, startWave = 1): WaveControlRules {
  const base: WaveControlRules = {
    preset,
    startWave: 1,
    cap: preset === 'humans' ? HUMANS_CAP : preset === 'bosses' ? 24 : 48,
    families: ALL_FAMILIES(),
    breakSeconds: preset === 'humans' ? HUMANS_BREAK : preset === 'bosses' ? 15 : DEFAULT_RULES.breakSeconds + 2,
    gates: 'all',
  };
  return cleanRules({ ...base, startWave });
}

/** Any edit in, rules the waves can play out: each number on its grid, and at least one family that is not bosses on. */
export function cleanRules(r: WaveControlRules): WaveControlRules {
  const families = { ...ALL_FAMILIES(), ...r.families };
  if (!families.zombies && !families.soldiers && !families.drones && !families.tallow) families[r.preset === 'humans' || r.preset === 'vehicles' ? 'soldiers' : 'zombies'] = true;
  const preset = PRESETS.includes(r.preset) ? r.preset : 'crucible';
  return {
    preset,
    startWave: Math.min(maxStartWave(preset), snap(r.startWave, LIMITS.startWave, 1)),
    cap: snap(r.cap, LIMITS.cap, 48),
    families,
    breakSeconds: snap(r.breakSeconds, { min: 0, max: 60, step: 1 }, 10),
    gates: r.gates === 'far' ? 'far' : 'all',
  };
}

/** True when `id` may come under these rules. Anything outside the families (a Sump boss, the Haywire Clone) never may. */
export function allowed(r: WaveControlRules, id: EnemyId): boolean {
  const family = (FAMILY_OF as Readonly<Record<string, EnemyFamily>>)[id];
  return family !== undefined && r.families[family];
}

/**
 * The Crucible rules the base waves play these on (enemies/waves.ts): the standard set with the families switched off, the cap,
 * the break and the start wave. `maxAlive` and the break go past the Crucible menu's own limits (48, 3 s), as the map allows.
 */
export function crucibleRulesFor(r: WaveControlRules): CrucibleRules {
  const raw = cloneRules(DEFAULT_RULES);
  for (const id of SWARM_IDS) raw.types[id].on = allowed(r, id);
  raw.juggernaut.on = raw.titan.on = r.families.bosses && r.preset === 'crucible';
  raw.startWave = Math.min(r.startWave, 60);
  // The Crucible's own repairs: a type moved to the start wave if none that is on is in it yet.
  const out = cloneRules(sanitizeRules(raw));
  out.maxAlive = r.cap;
  out.breakSeconds = out.bossBreakSeconds = r.breakSeconds;
  out.startWave = r.startWave;
  return out;
}

// --- What a wave holds, per preset ----------------------------------------------------------------------------------

/** Endless Humans' squads for `wave` (1 to 10), with the families switched off taken out. */
export function humansWave(r: WaveControlRules, wave: number, roll: () => number): EnemyId[][] {
  return filterSquads(r, composeOutpostWave(Math.min(wave, HUMANS_LAST_WAVE), roll));
}

/** Boss Rush: odd waves bring Juggernauts (one more every 4 waves, at most 4), even waves the Titan, alone, as it always comes. */
export function bossRushBosses(wave: number): EnemyId[] {
  if (wave % 2 === 0) return ['titan'];
  return new Array<EnemyId>(Math.min(4, 1 + Math.floor((wave - 1) / 4))).fill('juggernaut');
}

/** What each vehicle carries. A technical's is the lab's; a truck carries a squad. */
export const CREWS: Readonly<Record<AssaultVehicle, readonly EnemyId[]>> = {
  humvee: ['trooper', 'gunner', 'trooper'],
  truck: ['trooper', 'trooper', 'gunner', 'rocketeer', 'trooper', 'brute'],
  tank: [],
};

/** Most enemy vehicles alive at once: the enemy director's own limit (enemies/vehicles/data.ts MAX_LIVE). */
export const ASSAULT_VEHICLE_CAP = 8;

/** Vehicle Assault's vehicles for `wave`, in the order they roll out: trucks and technicals from wave 1, tanks from wave 3. */
export function assaultVehicles(wave: number): AssaultVehicle[] {
  const tanks = wave >= 3 ? Math.min(3, 1 + Math.floor((wave - 3) / 3)) : 0;
  const trucks = Math.min(3, 1 + Math.floor((wave - 1) / 3));
  const humvees = Math.min(ASSAULT_VEHICLE_CAP - tanks - trucks, 1 + Math.floor(wave / 2));
  const out: AssaultVehicle[] = [];
  // Interleaved, so the column is mixed: a technical leads, the armour follows.
  for (let i = 0; out.length < tanks + trucks + humvees; i++) {
    if (i < humvees) out.push('humvee');
    if (i < trucks) out.push('truck');
    if (i < tanks) out.push('tank');
  }
  return out;
}

/** Vehicle Assault's soldiers on foot: Endless Humans' squads for the wave, half its strength, behind the vehicles. */
export function assaultInfantry(r: WaveControlRules, wave: number, roll: () => number): EnemyId[][] {
  const all = composeOutpostWave(Math.min(wave, HUMANS_LAST_WAVE), roll);
  const want = Math.ceil(waveStrength(Math.min(wave, HUMANS_LAST_WAVE)) / 2);
  const out: EnemyId[][] = [];
  let n = 0;
  for (const squad of all) {
    if (n >= want) break;
    out.push(squad);
    n += squad.length;
  }
  return filterSquads(r, out);
}

/** A crew with the families switched off left behind. */
export function crewFor(r: WaveControlRules, kind: AssaultVehicle): EnemyId[] {
  return CREWS[kind].filter(id => allowed(r, id));
}

function filterSquads(r: WaveControlRules, squads: EnemyId[][]): EnemyId[][] {
  const out: EnemyId[][] = [];
  for (const s of squads) {
    const kept = s.filter(id => allowed(r, id));
    if (kept.length > 0) out.push(kept);
  }
  return out;
}

// --- Gates -----------------------------------------------------------------------------------------------------------

/** How many gates "far gates only" keeps: the half of the 8 farthest from the player. */
export const FAR_GATES = 4;

/**
 * The gates a squad may come through, as indices into `gates` (x, z pairs), written into `out`; returns how many. `all` is every
 * gate; `far` the FAR_GATES farthest from the player in a straight line. No allocation: `out` and `scratch` are the caller's.
 */
export function gateChoices(mode: GateMode, gates: readonly { x: number; z: number }[], px: number, pz: number, out: number[], scratch: number[]): number {
  const n = gates.length;
  out.length = 0;
  for (let i = 0; i < n; i++) out.push(i);
  if (mode === 'all' || n <= FAR_GATES) return n;
  scratch.length = 0;
  for (let i = 0; i < n; i++) scratch.push((gates[i]!.x - px) ** 2 + (gates[i]!.z - pz) ** 2);
  // Insertion sort, farthest first: eight entries.
  for (let i = 1; i < n; i++) {
    const v = out[i]!;
    let j = i - 1;
    while (j >= 0 && scratch[out[j]!]! < scratch[v]!) {
      out[j + 1] = out[j]!;
      j--;
    }
    out[j + 1] = v;
  }
  out.length = FAR_GATES;
  return FAR_GATES;
}

/** Every type a preset can bring on any wave, for the tests: never a broken boss. */
export function everyIdIn(r: WaveControlRules, waves: number, roll: () => number): Set<EnemyId> {
  const ids = new Set<EnemyId>();
  for (let w = 1; w <= waves; w++) {
    if (r.preset === 'humans') for (const s of humansWave(r, w, roll)) for (const id of s) ids.add(id);
    if (r.preset === 'vehicles') {
      for (const s of assaultInfantry(r, w, roll)) for (const id of s) ids.add(id);
      for (const v of assaultVehicles(w)) for (const id of crewFor(r, v)) ids.add(id);
    }
    if (r.preset === 'bosses') for (const id of bossRushBosses(w)) ids.add(id);
  }
  return ids;
}
