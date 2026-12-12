/**
 * Which contract this page is running. A map cannot be swapped under a running world, so changing contract is a page
 * load: the URL is the only state, and `/` is always the default contract.
 *
 *   ?contract=outpost               The contract, on its own map
 *   ?map=killhouse                  The contract that plays there, or the default if none does, as on ?map=range
 *   ?contract=crucible&map=killhouse  Those rules on that map. Unranked, so a test cannot set a record
 *   ?contract=crucible&map=office     A map the contract also plays on (`alsoOn`): ranked, with that map's own record
 *   ?contract=proving_ground&map=…    The map is ignored: The Sandbox plays on its own map only (`OWN_MAP_ONLY`)
 *   ?unlock=1                       Every locked contract is open, for this page and any it moves on to. The dev server opens them anyway
 *   ?unlock=0                       On the dev server, the locks stay as a new player has them
 *   ?dev=1                          The dev panel (F1 or backquote), in any build, the public site included
 *   ?dev=0                          On the dev server, no dev panel. It loads on every other page there (core/devflags.ts)
 *   ?rules=0                        The Crucible plays its standard rules, whatever the player has set (contracts/crucible.ts)
 *   ?time=day · ?time=night         The Office's lighting override for this page (contracts/officeTime.ts)
 *   ?pvp=1 · ?server=wss://… · ?pvp_quickhost=1   ARBITRATION (PVP): the server browser, a server to join, a match to host (src/pvp/urls.ts)
 *   ?starter=custom:gun,mod:gun,mod   A singleplayer campaign loadout. Only chained chapters inherit it.
 *
 * Map, time, autostart and match-specific options are cleared on a new deployment.
 */
import type { MapId } from '../world/map/maps';
import { CONTRACTS, DEFAULT_CONTRACT, type ContractDef, type ContractId } from './data';
import { customLoadoutUnlocked } from './unlocks';
import { PVP_URL_KEYS, parsePvpRequest, type PvpRequest } from '../pvp/urls';

export interface ActiveContract {
  def: ContractDef;
  map: MapId;
  /** False on a map the contract does not own. Scores are neither read nor kept. */
  ranked: boolean;
}

/** A record, not a list, so a new map that is missing here fails the typecheck. The real table imports three.js. */
const MAP_IDS: Record<MapId, true> = { crucible: true, killhouse: true, outpost: true, fort: true, holdfast: true, office: true, range: true, annex: true, rooftop: true, chancery: true, bank: true, desert: true, badlands: true, endless_war: true, dogfight: true, airbase: true, strait: true, halcyon: true, openmind: true, sump_rim: true, sump_works: true, sump_deep: true, sump_kettle: true, proving_ground: true,
  // ARBITRATION (PVP).
  sandglass: true, abattoir: true, spindle: true, skyline_pvp: true, faultline: true, frontline: true };

/** Is this the id of a map this build can load? (ARBITRATION asks before it follows a server to its next map.) */
export const isMapId = (id: string | null | undefined): id is MapId => typeof id === 'string' && Object.hasOwn(MAP_IDS, id);

/**
 * Contracts built round one map that never play anywhere else: `?map=` is ignored for them. The Sandbox's free shop, terminals and
 * teleports read the contract and are laid out on its own map's coordinates (src/proving), so this is the one gate that keeps them
 * off every other map.
 */
export const OWN_MAP_ONLY: ReadonlySet<ContractId> = new Set<ContractId>(['proving_ground']);

export function pickContract(contract: string | null, map: string | null): ActiveContract {
  const namedMap = map !== null && map in MAP_IDS ? (map as MapId) : null;
  // The Test Range is the lab's, whoever borrows it: `?map=range` stays the Crucible's rules.
  const owner = namedMap === 'range' || namedMap === null ? undefined
    : CONTRACTS.find(c => c.map === namedMap) ?? CONTRACTS.find(c => playsOn(c, namedMap));
  const def = CONTRACTS.find(c => c.id === contract) ?? owner ?? DEFAULT_CONTRACT;
  const resolved = OWN_MAP_ONLY.has(def.id) ? def.map : namedMap ?? def.map;
  return { def, map: resolved, ranked: !def.unranked && playsOn(def, resolved) };
}

/** The contract's own map, or one of the maps it also plays on (`ContractDef.alsoOn`). */
export const playsOn = (def: ContractDef, map: MapId): boolean => map === def.map || !!def.alsoOn?.[map];

const search = typeof location === 'undefined' ? '' : location.search;
const query = new URLSearchParams(search);

/** Fixed for the life of the page. */
export const ACTIVE: ActiveContract = pickContract(query.get('contract'), query.get('map'));

export const CUSTOM_STARTER_PREFIX = 'custom:';
const starter = query.get('starter');
export const CUSTOM_STARTER = ACTIVE.def.mission && !ACTIVE.def.training && starter?.startsWith(CUSTOM_STARTER_PREFIX)
  && customLoadoutUnlocked(ACTIVE.def.id) ? starter : null;

/**
 * What the URL asks of ARBITRATION (PVP), if anything: `?pvp=1` (the server browser), `?server=wss://...` (join), or
 * `?pvp_quickhost=1` (host on this page's map). `?map=` picks the map exactly as it does for a contract, and the contract
 * that falls out of it (the default, unranked) only lends the page its menu: a PVP match runs none of its waves.
 */
export const PVP: PvpRequest = parsePvpRequest(query);

/** The URL asked for this contract, where a bare one only fell through to the default. */
export const NAMED: boolean = query.has('contract') || query.has('map');

/**
 * Where to send the browser to run `id`, on `map` when that is not its own. Dev flags ride along; anything that named the old map or
 * skipped the menu does not.
 */
export function contractSearch(id: ContractId, from: string, map?: MapId): string {
  const next = new URLSearchParams(from);
  next.delete('map');
  next.delete('time');
  next.delete('autostart');
  // A PVP page's own keys (src/pvp/urls.ts) name a server or a hosted match, not a contract: none of them comes along.
  for (const key of PVP_URL_KEYS) next.delete(key);
  next.set('contract', id);
  const target = CONTRACTS.find(c => c.id === id);
  // Only chained campaign chapters inherit a custom kit. A new deployment picks its own.
  if (!target?.hidden && next.get('starter')?.startsWith(CUSTOM_STARTER_PREFIX)) next.delete('starter');
  if (map && map !== target?.map) next.set('map', map);
  next.set('deploy', '1');
  return `?${next.toString()}`;
}

/**
 * True once, on the load that a contract switch caused. The splash then goes straight into the run, and the flag leaves
 * the URL, so a refresh does not read as a fresh deployment.
 */
export function takeDeploy(): boolean {
  if (query.get('deploy') !== '1') return false;
  query.delete('deploy');
  const rest = query.toString();
  history.replaceState(null, '', `${location.pathname}${rest ? `?${rest}` : ''}`);
  return true;
}
