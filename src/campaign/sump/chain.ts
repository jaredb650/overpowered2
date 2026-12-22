/**
 * Multi-Map Chain State & Diegetic Transition Curtain for Campaign Mission 8 — The Sump
 * (`Form 7743-R: Notice of Biomass Reclamation`).
 *
 * Mirrors `src/campaign/crossfire/chain.ts`: persists continuity across the 4 chained maps
 * (`sump_rim` -> `sump_works` -> `sump_deep` -> `sump_kettle`) in `sessionStorage` under
 * `SUMP_CHAIN_KEY` (`'op2.sump.chain'`), preserves dev/unlock URL flags via `contractSearch()`,
 * tracks accumulated kills & severed limbs for Section 9 (`vat_gallery`), tracks the 14th
 * Recoveries Bailiff count (`8 -> 6 -> 5 -> 3 -> 0`), and keeps `uncompliant` strictly `false`
 * (the Council punches its carrier beam back through the Bore in Section 20 while `seraphimSeeded`
 * persists silently for Mission 9+).
 *
 * 100% safe in headless Node / Vitest environments when `sessionStorage`, `localStorage`,
 * `document`, or `location` are undefined.
 */
import type { ContractId } from '../../contracts/data';
import { contractSearch } from '../../contracts/select';
import { allowPageNavigation } from '../../input';
import {
  SUMP_CALLS,
  SUMP_CHAIN_KEY,
  SUMP_CONTRACTS,
  SUMP_FORM_REF,
  SUMP_MAPS,
  SUMP_SERAPHIM_SEEDED_KEY,
  type SumpContractId,
  type SumpMapId,
} from './ids';

export type SumpPartIndex = 0 | 1 | 2 | 3;

export type SumpHandoffCall =
  | typeof SUMP_CALLS.handoffToWorks
  | typeof SUMP_CALLS.handoffToDeep
  | typeof SUMP_CALLS.handoffToKettle;

export type SumpAdvanceTarget = SumpPartIndex | SumpHandoffCall | SumpContractId | SumpMapId;

export const SUMP_INITIAL_BAILIFFS = 8;
export const SUMP_DEFAULT_HEALTH = 100;
export const SUMP_DEFAULT_ARMOR = 100;
export const SUMP_CURTAIN_HOLD_MS = 1400;
export const SUMP_CURTAIN_ID = 'op2-sump-handoff-curtain';

export interface SumpPartMeta {
  readonly partIndex: SumpPartIndex;
  readonly partNumber: 1 | 2 | 3 | 4;
  readonly map: SumpMapId;
  readonly contract: SumpContractId;
  readonly title: string;
  readonly sublevelLabel: string;
}

export const SUMP_PARTS: readonly [SumpPartMeta, SumpPartMeta, SumpPartMeta, SumpPartMeta] = [
  {
    partIndex: 0,
    partNumber: 1,
    map: SUMP_MAPS.rim,
    contract: SUMP_CONTRACTS.rim,
    title: 'THE RIM',
    sublevelLabel: 'SURFACE // BASIN 4 RIM',
  },
  {
    partIndex: 1,
    partNumber: 2,
    map: SUMP_MAPS.works,
    contract: SUMP_CONTRACTS.works,
    title: 'THE RENDERING WORKS',
    sublevelLabel: 'SUB-LEVELS 01–02 // RENDERING WORKS',
  },
  {
    partIndex: 2,
    partNumber: 3,
    map: SUMP_MAPS.deep,
    contract: SUMP_CONTRACTS.deep,
    title: 'THE DEEP LINES',
    sublevelLabel: 'SUB-LEVELS 03–04 // DEEP LINES',
  },
  {
    partIndex: 3,
    partNumber: 4,
    map: SUMP_MAPS.kettle,
    contract: SUMP_CONTRACTS.kettle,
    title: 'THE KETTLE',
    sublevelLabel: 'SECTOR 0 // THE KETTLE',
  },
] as const;

export interface SumpCurtainCopy {
  readonly title: string;
  readonly subtitle: string;
  readonly sublevelLabel: string;
}

/** Default diegetic transition curtain copy for the three underground handoffs. */
export const SUMP_HANDOFF_CURTAINS: Readonly<Record<1 | 2 | 3, SumpCurtainCopy>> = {
  1: {
    title: 'BLAST GATE SEALED — ENTERING SUB-LEVEL 01',
    subtitle: 'SURFACE AIR SUPPORT OFFLINE · 14TH RECOVERIES DESCENDING INTO RENDERING WORKS',
    sublevelLabel: 'SUB-LEVEL 01 // THE RENDERING WORKS',
  },
  2: {
    title: 'FREIGHT LIFT DESCENDING — SUB-LEVEL 03',
    subtitle: 'NEURAL SIGNAL ATTENUATION DETECTED BELOW 30M · PROCEED TO DEEP LINES',
    sublevelLabel: 'SUB-LEVEL 03 // THE DEEP LINES',
  },
  3: {
    title: 'PRESS BULKHEAD UNLOCKED — SECTOR ZERO',
    subtitle: '14TH RECOVERIES WRITTEN OFF · TELEMETRY CARRIER DEGRADING · TERMINATE OBSTRUCTION',
    sublevelLabel: 'SECTOR 0 // THE KETTLE',
  },
};

export interface SumpChainState {
  active: boolean;
  partIndex: SumpPartIndex;
  currentMap: SumpMapId;
  currentContract: SumpContractId;
  /** Accumulated kills across all 4 parts (read by Section 9 `vat_gallery`). */
  kills: number;
  /** Accumulated severed limbs across all 4 parts (read by Section 9 `vat_gallery`). */
  limbsSevered: number;
  /** Surviving 14th Recoveries Bailiffs (starts at 8, thins 8 -> 6 -> 5 -> 3 -> 0). */
  bailiffsAlive: number;
  weaponIds: string[];
  activeWeaponIndex: number;
  ammoByWeapon: Record<string, number>;
  health: number;
  armor: number;
  creditsEarned: number;
  /** Set true on Section 19 (`seraphim_hack`) completion; persists for Mission 9+ intrusions. */
  seraphimSeeded: boolean;
  /** Always `false` — the Council regains control in Section 20 (`extraction`). */
  uncompliant: false;
  startedAt: number;
  elapsed: number;
  deaths: number;
}

/** Carry-over snapshot supplied when advancing to the next Sump part. */
export interface SumpCarrySnapshot {
  kills?: number;
  killsDelta?: number;
  limbsSevered?: number;
  limbsSeveredDelta?: number;
  bailiffsAlive?: number;
  weaponIds?: readonly string[];
  activeWeaponIndex?: number;
  ammoByWeapon?: Readonly<Record<string, number>>;
  health?: number;
  armor?: number;
  creditsEarned?: number;
  creditsDelta?: number;
  seraphimSeeded?: boolean;
  elapsed?: number;
  elapsedDelta?: number;
  deaths?: number;
  deathsDelta?: number;
}

export type VatStatsBandId =
  | 'none'
  | 'handful'
  | 'dozens'
  | 'fifty_plus'
  | 'hundred_plus'
  | 'two_hundred_plus';

export interface VatStatsBand {
  readonly id: VatStatsBandId;
  readonly min: number;
  readonly max: number;
  /** Pre-baked TTS phrasing for kills so spoken audio always matches the live HUD count. */
  readonly spokenKills: string;
  /** Pre-baked TTS phrasing for severed limbs so spoken audio always matches the live HUD count. */
  readonly spokenLimbs: string;
  /** Sanitized integer count for HUD/dialogue caption interpolation. */
  readonly hudCount: number;
}

interface VatStatsBandDef {
  readonly id: VatStatsBandId;
  readonly min: number;
  readonly max: number;
  readonly spokenKills: string;
  readonly spokenLimbs: string;
}

export const VAT_STATS_BANDS: readonly VatStatsBandDef[] = [
  { id: 'none', min: 0, max: 0, spokenKills: 'not a single body', spokenLimbs: 'not a single severed piece' },
  { id: 'handful', min: 1, max: 14, spokenKills: 'a handful of bodies', spokenLimbs: 'a handful of severed pieces' },
  { id: 'dozens', min: 15, max: 49, spokenKills: 'dozens of bodies', spokenLimbs: 'dozens of severed pieces' },
  { id: 'fifty_plus', min: 50, max: 99, spokenKills: 'over fifty bodies', spokenLimbs: 'over fifty severed pieces' },
  { id: 'hundred_plus', min: 100, max: 199, spokenKills: 'over a hundred bodies', spokenLimbs: 'over a hundred severed pieces' },
  { id: 'two_hundred_plus', min: 200, max: Infinity, spokenKills: 'hundreds of bodies', spokenLimbs: 'hundreds of severed pieces' },
] as const;

const VALID_MAPS = new Set<string>(Object.values(SUMP_MAPS));
const VALID_CONTRACTS = new Set<string>(Object.values(SUMP_CONTRACTS));

function isValidPartIndex(v: unknown): v is SumpPartIndex {
  return v === 0 || v === 1 || v === 2 || v === 3;
}

function isFiniteNonNeg(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function nonNegInt(v: number, fallback = 0): number {
  if (!Number.isFinite(v) || v < 0) return fallback;
  return Math.floor(v);
}

function clampBailiffs(v: number): number {
  if (!Number.isFinite(v)) return SUMP_INITIAL_BAILIFFS;
  return Math.max(0, Math.min(SUMP_INITIAL_BAILIFFS, Math.round(v)));
}

function clampActiveWeaponIndex(index: number, weaponCount: number): number {
  if (!Number.isFinite(index) || index < 0) return 0;
  if (weaponCount <= 0) return 0;
  return Math.min(Math.floor(index), weaponCount - 1);
}

function sanitizeAmmoMap(raw: Readonly<Record<string, number>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof k === 'string' && k.length > 0 && isFiniteNonNeg(v)) {
      out[k] = Math.floor(v);
    }
  }
  return out;
}

function hasSessionStorage(): boolean {
  return typeof sessionStorage !== 'undefined' && sessionStorage !== null;
}

function hasLocalStorage(): boolean {
  return typeof localStorage !== 'undefined' && localStorage !== null;
}

/** Resolve any supported part target (index, handoff call, contract ID, or map ID) to `0 | 1 | 2 | 3`. */
export function resolveSumpPartIndex(target: SumpAdvanceTarget): SumpPartIndex {
  if (isValidPartIndex(target)) return target;
  switch (target) {
    case SUMP_CALLS.handoffToWorks:
    case SUMP_CONTRACTS.works:
    case SUMP_MAPS.works:
      return 1;
    case SUMP_CALLS.handoffToDeep:
    case SUMP_CONTRACTS.deep:
    case SUMP_MAPS.deep:
      return 2;
    case SUMP_CALLS.handoffToKettle:
    case SUMP_CONTRACTS.kettle:
    case SUMP_MAPS.kettle:
      return 3;
    case SUMP_CONTRACTS.rim:
    case SUMP_MAPS.rim:
      return 0;
  }
}

/** Build a clean initial Sump chain state (defaults to Part 1 / `sump_rim`, 8 Bailiffs, `uncompliant: false`). */
export function createInitialSumpChainState(
  overrides: Partial<Omit<SumpChainState, 'uncompliant'>> = {},
): SumpChainState {
  const partIndex: SumpPartIndex = isValidPartIndex(overrides.partIndex) ? overrides.partIndex : 0;
  const meta = SUMP_PARTS[partIndex];
  const weaponIds = overrides.weaponIds ? overrides.weaponIds.filter(w => typeof w === 'string' && w.length > 0) : [];
  const activeWeaponIndex = clampActiveWeaponIndex(overrides.activeWeaponIndex ?? 0, weaponIds.length);
  return {
    active: overrides.active ?? true,
    partIndex,
    currentMap: overrides.currentMap && VALID_MAPS.has(overrides.currentMap) ? overrides.currentMap : meta.map,
    currentContract:
      overrides.currentContract && VALID_CONTRACTS.has(overrides.currentContract)
        ? overrides.currentContract
        : meta.contract,
    kills: nonNegInt(overrides.kills ?? 0),
    limbsSevered: nonNegInt(overrides.limbsSevered ?? 0),
    bailiffsAlive: clampBailiffs(overrides.bailiffsAlive ?? SUMP_INITIAL_BAILIFFS),
    weaponIds,
    activeWeaponIndex,
    ammoByWeapon: overrides.ammoByWeapon ? sanitizeAmmoMap(overrides.ammoByWeapon) : {},
    health: isFiniteNonNeg(overrides.health) ? overrides.health : SUMP_DEFAULT_HEALTH,
    armor: isFiniteNonNeg(overrides.armor) ? overrides.armor : SUMP_DEFAULT_ARMOR,
    creditsEarned: nonNegInt(overrides.creditsEarned ?? 0),
    seraphimSeeded: Boolean(overrides.seraphimSeeded),
    uncompliant: false,
    startedAt: isFiniteNonNeg(overrides.startedAt) ? overrides.startedAt : Date.now(),
    elapsed: isFiniteNonNeg(overrides.elapsed) ? overrides.elapsed : 0,
    deaths: nonNegInt(overrides.deaths ?? 0),
  };
}

/** Persist the Sump 4-map chain state to `sessionStorage` under `SUMP_CHAIN_KEY`. Safe in Node/Vitest. */
export function saveSumpChain(state: SumpChainState): void {
  if (!hasSessionStorage()) return;
  const normalized: SumpChainState = {
    ...state,
    kills: nonNegInt(state.kills),
    limbsSevered: nonNegInt(state.limbsSevered),
    bailiffsAlive: clampBailiffs(state.bailiffsAlive),
    weaponIds: [...state.weaponIds],
    activeWeaponIndex: clampActiveWeaponIndex(state.activeWeaponIndex, state.weaponIds.length),
    ammoByWeapon: sanitizeAmmoMap(state.ammoByWeapon),
    health: isFiniteNonNeg(state.health) ? state.health : SUMP_DEFAULT_HEALTH,
    armor: isFiniteNonNeg(state.armor) ? state.armor : SUMP_DEFAULT_ARMOR,
    creditsEarned: nonNegInt(state.creditsEarned),
    seraphimSeeded: Boolean(state.seraphimSeeded),
    uncompliant: false,
    elapsed: isFiniteNonNeg(state.elapsed) ? state.elapsed : 0,
    deaths: nonNegInt(state.deaths),
  };
  try {
    sessionStorage.setItem(SUMP_CHAIN_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota or restricted-context errors.
  }
}

/** Load and validate the Sump chain state from `sessionStorage`, or `null` if absent or corrupt. */
export function loadSumpChain(): SumpChainState | null {
  if (!hasSessionStorage()) return null;
  try {
    const raw = sessionStorage.getItem(SUMP_CHAIN_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const obj = parsed as Record<string, unknown>;

    if (
      typeof obj.active !== 'boolean'
      || !isValidPartIndex(obj.partIndex)
      || typeof obj.currentMap !== 'string'
      || !VALID_MAPS.has(obj.currentMap)
      || typeof obj.currentContract !== 'string'
      || !VALID_CONTRACTS.has(obj.currentContract)
      || !isFiniteNonNeg(obj.kills)
      || !isFiniteNonNeg(obj.limbsSevered)
      || !isFiniteNonNeg(obj.bailiffsAlive)
      || !Array.isArray(obj.weaponIds)
      || !obj.weaponIds.every(w => typeof w === 'string')
      || !isFiniteNonNeg(obj.activeWeaponIndex)
      || !obj.ammoByWeapon
      || typeof obj.ammoByWeapon !== 'object'
      || Array.isArray(obj.ammoByWeapon)
      || !isFiniteNonNeg(obj.health)
      || !isFiniteNonNeg(obj.armor)
      || !isFiniteNonNeg(obj.creditsEarned)
      || typeof obj.seraphimSeeded !== 'boolean'
      || typeof obj.uncompliant !== 'boolean'
    ) {
      return null;
    }

    const ammoEntries = Object.entries(obj.ammoByWeapon as Record<string, unknown>);
    const ammoByWeapon: Record<string, number> = {};
    for (const [k, v] of ammoEntries) {
      if (!isFiniteNonNeg(v)) return null;
      ammoByWeapon[k] = Math.floor(v);
    }

    const weaponIds = [...(obj.weaponIds as string[])];

    return {
      active: obj.active,
      partIndex: obj.partIndex,
      currentMap: obj.currentMap as SumpMapId,
      currentContract: obj.currentContract as SumpContractId,
      kills: Math.floor(obj.kills),
      limbsSevered: Math.floor(obj.limbsSevered),
      bailiffsAlive: clampBailiffs(obj.bailiffsAlive),
      weaponIds,
      activeWeaponIndex: clampActiveWeaponIndex(obj.activeWeaponIndex, weaponIds.length),
      ammoByWeapon,
      health: obj.health,
      armor: obj.armor,
      creditsEarned: Math.floor(obj.creditsEarned),
      seraphimSeeded: obj.seraphimSeeded,
      // Council always regains control; never allow tampered `uncompliant: true` to propagate.
      uncompliant: false,
      startedAt: isFiniteNonNeg(obj.startedAt) ? obj.startedAt : Date.now(),
      elapsed: isFiniteNonNeg(obj.elapsed) ? obj.elapsed : 0,
      deaths: isFiniteNonNeg(obj.deaths) ? Math.floor(obj.deaths) : 0,
    };
  } catch {
    return null;
  }
}

/** Clear the Sump chain state from `sessionStorage`. Safe in Node/Vitest. */
export function clearSumpChain(): void {
  if (!hasSessionStorage()) return;
  try {
    sessionStorage.removeItem(SUMP_CHAIN_KEY);
  } catch {
    // Ignore restricted-context errors.
  }
}

/** Start a fresh 4-part Sump chain at Part 1 (`sump_rim`, 8 Bailiffs) and save to `sessionStorage`. */
export function startSumpChain(
  overrides: Partial<Omit<SumpChainState, 'uncompliant'>> = {},
): SumpChainState {
  const initial = createInitialSumpChainState({
    active: true,
    partIndex: 0,
    currentMap: SUMP_MAPS.rim,
    currentContract: SUMP_CONTRACTS.rim,
    kills: 0,
    limbsSevered: 0,
    bailiffsAlive: SUMP_INITIAL_BAILIFFS,
    seraphimSeeded: false,
    ...overrides,
  });
  saveSumpChain(initial);
  return initial;
}

/** Increment the accumulated kill counter across all 4 Sump parts and persist. */
export function recordSumpKill(count = 1): SumpChainState {
  const base = loadSumpChain() ?? createInitialSumpChainState();
  const delta = nonNegInt(count);
  const next: SumpChainState = {
    ...base,
    kills: base.kills + delta,
    uncompliant: false,
  };
  saveSumpChain(next);
  return next;
}

/** Increment the accumulated severed-limb counter across all 4 Sump parts and persist. */
export function recordSumpLimbSever(count = 1): SumpChainState {
  const base = loadSumpChain() ?? createInitialSumpChainState();
  const delta = nonNegInt(count);
  const next: SumpChainState = {
    ...base,
    limbsSevered: base.limbsSevered + delta,
    uncompliant: false,
  };
  saveSumpChain(next);
  return next;
}

/** Update the surviving 14th Recoveries Bailiff count (`8 -> 6 -> 5 -> 3 -> 0`) and persist. */
export function setSumpBailiffsAlive(count: number): SumpChainState {
  const base = loadSumpChain() ?? createInitialSumpChainState();
  const next: SumpChainState = {
    ...base,
    bailiffsAlive: clampBailiffs(count),
    uncompliant: false,
  };
  saveSumpChain(next);
  return next;
}

/**
 * Mark Section 19 (`seraphim_hack`) completion: sets `seraphimSeeded = true` in both the active
 * session chain and persistent `localStorage` (`SUMP_SERAPHIM_SEEDED_KEY`) while keeping
 * `uncompliant: false`.
 */
export function markSeraphimSeeded(): SumpChainState {
  const base = loadSumpChain() ?? createInitialSumpChainState({ partIndex: 3 });
  const next: SumpChainState = {
    ...base,
    seraphimSeeded: true,
    uncompliant: false,
  };
  saveSumpChain(next);
  if (hasLocalStorage()) {
    try {
      localStorage.setItem(SUMP_SERAPHIM_SEEDED_KEY, '1');
    } catch {
      // Ignore restricted storage errors.
    }
  }
  return next;
}

/** Read persistent `seraphimSeeded` flag (true if set in `localStorage` or active chain). */
export function isSeraphimSeeded(): boolean {
  if (hasLocalStorage()) {
    try {
      if (localStorage.getItem(SUMP_SERAPHIM_SEEDED_KEY) === '1') return true;
    } catch {
      // Ignore storage access errors.
    }
  }
  return loadSumpChain()?.seraphimSeeded === true;
}

/** Clear the persistent `seraphimSeeded` flag from `localStorage` (primarily for tests/reset). */
export function clearSeraphimSeeded(): void {
  if (!hasLocalStorage()) return;
  try {
    localStorage.removeItem(SUMP_SERAPHIM_SEEDED_KEY);
  } catch {
    // Ignore storage access errors.
  }
}

/**
 * Advance the Sump chain to the next part (accepts `partIndex` `0|1|2|3`, handoff call names
 * `sump.handoffToWorks` / `sump.handoffToDeep` / `sump.handoffToKettle`, contract IDs, or map IDs),
 * merging the carried loadout/vitality/ledger snapshot and persisting to `sessionStorage`.
 */
export function advanceSumpPart(
  nextPart: SumpAdvanceTarget,
  snapshot: SumpCarrySnapshot = {},
): SumpChainState {
  const base = loadSumpChain() ?? createInitialSumpChainState();
  const partIndex = resolveSumpPartIndex(nextPart);
  const meta = SUMP_PARTS[partIndex];

  const weaponIds = snapshot.weaponIds
    ? snapshot.weaponIds.filter(w => typeof w === 'string' && w.length > 0)
    : [...base.weaponIds];
  const activeWeaponIndex = clampActiveWeaponIndex(
    snapshot.activeWeaponIndex ?? base.activeWeaponIndex,
    weaponIds.length,
  );
  const ammoByWeapon = snapshot.ammoByWeapon
    ? sanitizeAmmoMap(snapshot.ammoByWeapon)
    : { ...base.ammoByWeapon };

  const kills = snapshot.kills !== undefined
    ? nonNegInt(snapshot.kills, base.kills)
    : base.kills + nonNegInt(snapshot.killsDelta ?? 0);

  const limbsSevered = snapshot.limbsSevered !== undefined
    ? nonNegInt(snapshot.limbsSevered, base.limbsSevered)
    : base.limbsSevered + nonNegInt(snapshot.limbsSeveredDelta ?? 0);

  const creditsEarned = snapshot.creditsEarned !== undefined
    ? nonNegInt(snapshot.creditsEarned, base.creditsEarned)
    : base.creditsEarned + nonNegInt(snapshot.creditsDelta ?? 0);

  const elapsed = snapshot.elapsed !== undefined
    ? (isFiniteNonNeg(snapshot.elapsed) ? snapshot.elapsed : base.elapsed)
    : base.elapsed + (isFiniteNonNeg(snapshot.elapsedDelta) ? snapshot.elapsedDelta : 0);

  const deaths = snapshot.deaths !== undefined
    ? nonNegInt(snapshot.deaths, base.deaths)
    : base.deaths + nonNegInt(snapshot.deathsDelta ?? 0);

  const next: SumpChainState = {
    ...base,
    active: true,
    partIndex,
    currentMap: meta.map,
    currentContract: meta.contract,
    kills,
    limbsSevered,
    bailiffsAlive: snapshot.bailiffsAlive !== undefined
      ? clampBailiffs(snapshot.bailiffsAlive)
      : base.bailiffsAlive,
    weaponIds,
    activeWeaponIndex,
    ammoByWeapon,
    health: isFiniteNonNeg(snapshot.health) ? snapshot.health : base.health,
    armor: isFiniteNonNeg(snapshot.armor) ? snapshot.armor : base.armor,
    creditsEarned,
    seraphimSeeded: snapshot.seraphimSeeded ?? base.seraphimSeeded,
    uncompliant: false,
    elapsed,
    deaths,
  };

  saveSumpChain(next);
  return next;
}

/**
 * Finalize Mission 8 (`sump.completeMission`): ensures `seraphimSeeded` is persisted, keeps
 * `uncompliant: false`, marks the active chain complete, and clears transient `sessionStorage`.
 */
export function completeSumpMission(): SumpChainState {
  const seeded = markSeraphimSeeded();
  const finalState: SumpChainState = {
    ...seeded,
    active: false,
    seraphimSeeded: true,
    uncompliant: false,
  };
  clearSumpChain();
  return finalState;
}

/**
 * Map a live accumulated kill or limb-sever count (read in Section 9 `vat_gallery`) to a clean
 * pre-baked TTS voice-band bucket so spoken dialogue and live HUD text match seamlessly.
 */
export function getVatStatsBand(count: number): VatStatsBand {
  const safe = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : count === Infinity ? 200 : 0;
  for (const band of VAT_STATS_BANDS) {
    if (safe >= band.min && safe <= band.max) {
      return {
        id: band.id,
        min: band.min,
        max: band.max,
        spokenKills: band.spokenKills,
        spokenLimbs: band.spokenLimbs,
        hudCount: safe,
      };
    }
  }
  const last = VAT_STATS_BANDS[VAT_STATS_BANDS.length - 1]!;
  return {
    id: last.id,
    min: last.min,
    max: last.max,
    spokenKills: last.spokenKills,
    spokenLimbs: last.spokenLimbs,
    hudCount: safe,
  };
}

/**
 * Compute the navigation query string for `nextContractId`, preserving `?dev=1`, `?unlock=1`, etc.
 * via `contractSearch()`.
 */
export function buildSumpSearch(nextContractId: SumpContractId, currentSearch?: string): string {
  const from = currentSearch ?? (typeof location !== 'undefined' ? location.search : '');
  const next = new URLSearchParams(contractSearch(nextContractId as ContractId, from));
  next.delete('custom');
  next.delete('beat');
  next.delete('mission');
  return `?${next.toString()}`;
}

export interface SumpCurtainOptions {
  /** Override progress-bar sweep duration in ms (defaults to `SUMP_CURTAIN_HOLD_MS` = 1400 ms). */
  holdMs?: number;
  /** Optional chain state snapshot for telemetry readout; falls back to `loadSumpChain()`. */
  state?: SumpChainState | null;
}

/**
 * Render the diegetic Bureau industrial steel / crimson stencil transition curtain.
 * Safe in headless/Node/Vitest environments when `document` or `document.body` is unavailable.
 */
export function showSumpCurtain(
  title: string,
  subtitle: string,
  sublevelLabel: string,
  options: SumpCurtainOptions = {},
): HTMLElement | null {
  if (typeof document === 'undefined' || !document.body) return null;

  hideSumpCurtain();

  const holdMs = options.holdMs ?? SUMP_CURTAIN_HOLD_MS;
  const state = options.state !== undefined ? options.state : loadSumpChain();
  const partNum = state ? state.partIndex + 1 : 1;

  const root = document.createElement('div');
  root.id = SUMP_CURTAIN_ID;
  root.setAttribute('role', 'status');
  root.setAttribute('aria-live', 'assertive');
  Object.assign(root.style, {
    position: 'fixed',
    inset: '0',
    zIndex: '999999',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '32px',
    background:
      'radial-gradient(ellipse at 50% 42%, rgba(28, 30, 34, 0.97) 0%, rgba(7, 8, 10, 0.99) 76%), '
      + 'repeating-linear-gradient(0deg, rgba(255,255,255,0.025) 0px, rgba(255,255,255,0.025) 1px, transparent 1px, transparent 3px)',
    color: '#e6eaef',
    fontFamily: '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, monospace',
    letterSpacing: '0.08em',
    opacity: '0',
    transition: 'opacity 220ms ease-out',
    pointerEvents: 'all',
    userSelect: 'none',
  });

  const panel = document.createElement('div');
  Object.assign(panel.style, {
    width: 'min(760px, 92vw)',
    border: '1px solid rgba(201, 42, 42, 0.45)',
    borderTop: '3px solid #c92a2a',
    background: 'rgba(13, 15, 18, 0.93)',
    boxShadow: '0 24px 80px rgba(0, 0, 0, 0.78), inset 0 0 32px rgba(201, 42, 42, 0.08)',
    padding: '28px 32px',
  });

  const kicker = document.createElement('div');
  kicker.setAttribute('data-sump-curtain', 'kicker');
  kicker.textContent = `BUREAU BIOMASS RECLAMATION // ${SUMP_FORM_REF} // PART 0${partNum} OF 04`;
  Object.assign(kicker.style, {
    fontSize: '11px',
    color: '#e03131',
    letterSpacing: '0.18em',
    marginBottom: '10px',
    textTransform: 'uppercase',
  });

  const sublevelStamp = document.createElement('div');
  sublevelStamp.setAttribute('data-sump-curtain', 'sublevel');
  sublevelStamp.textContent = sublevelLabel;
  Object.assign(sublevelStamp.style, {
    display: 'inline-block',
    fontSize: '10px',
    fontWeight: '700',
    color: '#f1f3f5',
    background: 'rgba(201, 42, 42, 0.22)',
    border: '1px solid rgba(201, 42, 42, 0.55)',
    padding: '3px 8px',
    letterSpacing: '0.16em',
    marginBottom: '14px',
    textTransform: 'uppercase',
  });

  const headline = document.createElement('div');
  headline.setAttribute('data-sump-curtain', 'title');
  headline.textContent = title;
  Object.assign(headline.style, {
    fontSize: 'clamp(16px, 2.2vw, 22px)',
    fontWeight: '700',
    color: '#ffffff',
    lineHeight: '1.35',
    marginBottom: '10px',
    textTransform: 'uppercase',
  });

  const sub = document.createElement('div');
  sub.setAttribute('data-sump-curtain', 'subtitle');
  sub.textContent = subtitle;
  Object.assign(sub.style, {
    fontSize: '12px',
    color: '#9aa4b0',
    marginBottom: '22px',
  });

  const barTrack = document.createElement('div');
  Object.assign(barTrack.style, {
    width: '100%',
    height: '6px',
    background: 'rgba(255, 255, 255, 0.08)',
    border: '1px solid rgba(255, 255, 255, 0.14)',
    overflow: 'hidden',
    marginBottom: '18px',
  });

  const barFill = document.createElement('div');
  Object.assign(barFill.style, {
    width: '0%',
    height: '100%',
    background: 'linear-gradient(90deg, #8a1c1c 0%, #e03131 68%, #f08c00 100%)',
    boxShadow: '0 0 14px rgba(224, 49, 49, 0.7)',
    transition: `width ${Math.max(200, holdMs - 140)}ms cubic-bezier(0.22, 0.61, 0.36, 1)`,
  });
  barTrack.appendChild(barFill);

  panel.appendChild(kicker);
  panel.appendChild(sublevelStamp);
  panel.appendChild(headline);
  panel.appendChild(sub);
  panel.appendChild(barTrack);

  if (state) {
    const telemetry = document.createElement('div');
    telemetry.setAttribute('data-sump-curtain', 'telemetry');
    Object.assign(telemetry.style, {
      display: 'grid',
      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
      gap: '12px',
      fontSize: '11px',
      color: '#b4bcc6',
      borderTop: '1px solid rgba(255, 255, 255, 0.1)',
      paddingTop: '14px',
    });

    const cells: readonly [string, string][] = [
      ['14TH RECOVERIES', `${state.bailiffsAlive} / ${SUMP_INITIAL_BAILIFFS} BAILIFFS`],
      ['BIOMASS LEDGER', `${state.kills} KIA · ${state.limbsSevered} LIMBS`],
      ['COMPLIANCE STATUS', `ACTIVE · ${SUMP_FORM_REF}`],
    ];
    for (const [k, v] of cells) {
      const cell = document.createElement('div');
      const lbl = document.createElement('div');
      lbl.textContent = k;
      Object.assign(lbl.style, { fontSize: '10px', color: '#78828e', marginBottom: '4px' });
      const val = document.createElement('div');
      val.textContent = v;
      Object.assign(val.style, { color: '#e6eaef', fontWeight: '600' });
      cell.appendChild(lbl);
      cell.appendChild(val);
      telemetry.appendChild(cell);
    }
    panel.appendChild(telemetry);
  }

  root.appendChild(panel);
  document.body.appendChild(root);

  const startAnim = (): void => {
    root.style.opacity = '1';
    barFill.style.width = '100%';
  };
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => requestAnimationFrame(startAnim));
  } else {
    startAnim();
  }

  return root;
}

/** Remove the diegetic Sump transition curtain if mounted. Safe when `document` is undefined. */
export function hideSumpCurtain(): void {
  if (typeof document === 'undefined') return;
  document.getElementById(SUMP_CURTAIN_ID)?.remove();
}

export interface SumpTransitionOptions {
  holdMs?: number;
  title?: string;
  subtitle?: string;
  sublevelLabel?: string;
}

let transitioning = false;

/**
 * Advance and persist Sump chain state, display the diegetic steel/crimson transition curtain,
 * and navigate cleanly to the next Sump contract URL via `location.assign(buildSumpSearch(...))`.
 *
 * Safe in headless/Node/Vitest environments (persists state and resolves target query string
 * without DOM or navigation errors).
 */
export async function transitionToSumpPart(
  nextPart: SumpAdvanceTarget,
  snapshot: SumpCarrySnapshot = {},
  options: SumpTransitionOptions = {},
): Promise<string> {
  const nextState = advanceSumpPart(nextPart, snapshot);
  const targetSearch = buildSumpSearch(nextState.currentContract);

  if (typeof location === 'undefined') {
    return targetSearch;
  }

  if (transitioning) return targetSearch;
  transitioning = true;

  const partIdx = nextState.partIndex;
  const fallbackCopy: SumpCurtainCopy = partIdx === 1 || partIdx === 2 || partIdx === 3
    ? SUMP_HANDOFF_CURTAINS[partIdx]
    : {
        title: `DEPLOYING — ${SUMP_PARTS[0].title}`,
        subtitle: 'TRANSFERRING TELEMETRY TO BASIN 4 RIM',
        sublevelLabel: SUMP_PARTS[0].sublevelLabel,
      };

  const holdMs = options.holdMs ?? SUMP_CURTAIN_HOLD_MS;
  try {
    showSumpCurtain(
      options.title ?? fallbackCopy.title,
      options.subtitle ?? fallbackCopy.subtitle,
      options.sublevelLabel ?? fallbackCopy.sublevelLabel,
      { holdMs, state: nextState },
    );
    if (holdMs > 0) {
      await new Promise<void>(resolve => {
        setTimeout(resolve, holdMs);
      });
    }
    allowPageNavigation(true);
    location.assign(targetSearch);
  } finally {
    transitioning = false;
  }
  return targetSearch;
}
