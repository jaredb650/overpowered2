/**
 * The Range terminal's pages (kiosk #5, docs/notes/proving-ground.md, "Range"): Targets, Squads, Emplacements and Readout.
 * Importing this file registers them (src/proving/pages.ts does). The world side is `RangeControl` (range.ts), made as soon as the
 * Sandbox's terminals come up so the readout counts from the first shot, not from the first visit to the kiosk.
 */
import type { Ctx } from '../../core/contracts';
import type { EnemyId } from '../../core/gameplay';
import { ENEMIES } from '../../enemies/data';
import type { AiMode } from '../../lab/settings';
import { div } from '../../ui/dom';
import { button, row } from '../menu';
import { registerTerminalPage, type TerminalApi } from '../registry';
import type { SandboxActions } from '../sandbox';
import { FORT_KINDS, FORT_LABEL, GUN_KINDS, GUN_LABEL, RANGE_MORTAR_REACH } from './equipment';
import {
  FORT_PADS, fortPadMetres, GUN_PAD_LANES, LANES, RAIL_SPEEDS, RAILS, RANGE_CAPS, RANGE_DISTANCES, SQUAD_MAX, SQUAD_MIN,
  type Formation, type RailSpeed,
} from './layout';
import { rangeFor, TARGETS, type RangeControl, type TargetKind } from './range';

type Api = TerminalApi<SandboxActions>;

const lede = (text: string): HTMLElement => div('pt-lede', text);
const group = (text: string): HTMLElement => div('pt-group', text);

/** The choices the pages remember while the page lives (lane, target, squad make-up). */
const pick = {
  lane: 1,
  target: 'plain' as TargetKind,
  squadLane: 3,
  soldier: 'trooper' as EnemyId,
  size: 6,
  formation: 'wedge' as Formation,
  ai: 'off' as AiMode,
};

const SOLDIERS: readonly EnemyId[] = ['trooper', 'gunner', 'rocketeer', 'brute'];
const FORMATIONS: readonly Formation[] = ['line', 'wedge', 'column'];
const AI_LABEL: Readonly<Record<AiMode, string>> = { off: 'AI off', patrol: 'Walking', on: 'AI on' };

/** The game's `Ctx`, which `SandboxActions` keeps to itself (src/proving/sandbox.ts is not this job's to change). */
function ctxOf(sandbox: SandboxActions): Ctx {
  return (sandbox as unknown as { ctx: Ctx }).ctx;
}

function range(api: Api): RangeControl {
  return rangeFor(ctxOf(api.sandbox));
}

/** A row of choices, the chosen one lit. */
function choices<T extends string | number>(list: readonly T[], now: T, label: (v: T) => string, set: (v: T) => void, api: Api): HTMLElement[] {
  return list.map(v => button(label(v), () => {
    set(v);
    api.refresh();
  }, v === now ? 'on' : 'ghost'));
}

function say(api: Api, r: { ok: boolean; text: string }): void {
  api.note(r.text, r.ok ? 'ok' : 'warn');
  api.refresh();
}

// --- Targets ----------------------------------------------------------------------------------------------------

registerTerminalPage<SandboxActions>({
  terminal: 'range',
  id: 'range_targets',
  title: 'Targets',
  order: 0,
  render(host, api) {
    const r = range(api);
    const c = r.counts();
    host.append(
      lede(`Targets issued to a lane of your choosing. They do not move unless put on a rail, and do not complain either way. Out now: ${c.dummies} of ${RANGE_CAPS.dummies} dummies, ${c.sleds} of ${RANGE_CAPS.railTargetsPerRail * 2} rail targets. Past the limit the oldest is withdrawn.`),
      row('Lane', 'Booths on 1, 3 and 5; gun pads on 2, 4 and 6.', choices(LANES, pick.lane, v => String(v), v => (pick.lane = v), api)),
      row('Target', TARGETS[pick.target].line, choices(Object.keys(TARGETS) as TargetKind[], pick.target, v => TARGETS[v].name, v => (pick.target = v), api)),
      group('Stand still at a marked distance'),
    );
    const at = row('Distance', 'Metres from the firing line. Several at one distance stand side by side.', RANGE_DISTANCES.map(m => button(`${m} m`, () => say(api, r.placeDummy(pick.target, pick.lane, m)))));
    at.dataset.row = 'dummy';
    host.append(at, group('Moving, on a rail across the lane'));
    RAILS.forEach((rail, i) => {
      const acts = (Object.keys(RAIL_SPEEDS) as RailSpeed[]).map(s =>
        button(`${s === 'slow' ? 'Slow' : 'Fast'} ${RAIL_SPEEDS[s]} m/s`, () => say(api, r.placeRail(i, pick.lane, s, pick.target))));
      const el = row(`${rail.metres} m rail`, 'A carriage runs the target side to side inside the lane, end to end, without stopping.', acts);
      el.dataset.rail = String(i);
      host.append(el);
    });
    host.append(div('pt-acts', clearButton(api)));
  },
});

// --- Squads -----------------------------------------------------------------------------------------------------

registerTerminalPage<SandboxActions>({
  terminal: 'range',
  id: 'range_squads',
  title: 'Squads',
  order: 1,
  render(host, api) {
    const r = range(api);
    host.append(
      lede(`A squad stood out at a distance in formation, for practice at ranges where it matters. Off: they stand. Walking: they pace the lane. On: they come for you. Out now: ${r.counts().squad} of ${RANGE_CAPS.squadSoldiers} soldiers.`),
      row('Lane', '', choices(LANES, pick.squadLane, v => String(v), v => (pick.squadLane = v), api)),
      row('Soldiers', `${ENEMIES[pick.soldier].name}, ${ENEMIES[pick.soldier].hp} HP each.`, choices(SOLDIERS, pick.soldier, v => ENEMIES[v].name, v => (pick.soldier = v), api)),
      row('How many', '', choices(Array.from({ length: SQUAD_MAX - SQUAD_MIN + 1 }, (_, i) => SQUAD_MIN + i), pick.size, v => String(v), v => (pick.size = v), api)),
      row('Formation', 'Line abreast, a wedge point first, or a column in depth.', choices(FORMATIONS, pick.formation, v => v[0]!.toUpperCase() + v.slice(1), v => (pick.formation = v), api)),
      row('Behaviour', '', choices<AiMode>(['off', 'patrol', 'on'], pick.ai, v => AI_LABEL[v], v => (pick.ai = v), api)),
      group('Place the squad at'),
    );
    const at = row('Distance', 'The leader stands on the line; the rest fall in behind or beside him.', RANGE_DISTANCES.map(m => button(`${m} m`, () =>
      say(api, r.placeSquad(pick.soldier, pick.size, pick.squadLane, m, pick.formation, pick.ai)))));
    at.dataset.row = 'squad';
    host.append(at, div('pt-acts', clearButton(api)));
  },
});

// --- Emplacements -----------------------------------------------------------------------------------------------

registerTerminalPage<SandboxActions>({
  terminal: 'range',
  id: 'range_emplacements',
  title: 'Emplacements',
  order: 2,
  render(host, api) {
    const r = range(api);
    host.append(
      lede('Mounted weapons for the hex pads on lanes 2, 4 and 6, and enemy fortifications for the two red pads downrange. Ours are ready to man with E; theirs are ready to be argued with.'),
      group('Your guns, on the hex pads'),
    );
    GUN_PAD_LANES.forEach((lane, i) => {
      const now = r.guns[i]?.kind ?? null;
      const acts = GUN_KINDS.map(k => button(GUN_LABEL[k], () => say(api, r.placeGun(lane, k)), k === now ? 'on' : ''));
      acts.push(button('Remove', () => say(api, r.removeGun(lane)), 'ghost'));
      const el = row(`Lane ${lane} pad`, now ? `${GUN_LABEL[now]} mounted.` : 'Empty.', acts);
      el.dataset.pad = String(lane);
      host.append(el);
    });
    host.append(group('Enemy fortifications, on the red pads'));
    FORT_PADS.forEach((_, i) => {
      const slot = r.forts.slots[i]!;
      const acts = FORT_KINDS.map(k => button(FORT_LABEL[k], () => say(api, r.placeFort(i, k, slot.site ? slot.live : false)), slot.kind === k ? 'on' : ''));
      const live = button(slot.live ? 'Live' : 'Holding fire', () => {
        r.setFortLive(i, !slot.live);
        api.note(slot.live ? 'Weapons free.' : 'Holding fire.', 'ok');
        api.refresh();
      }, slot.live ? 'warn' : 'ghost');
      live.disabled = !slot.site;
      acts.push(live, button('Remove', () => {
        r.removeFort(i);
        api.note('Pad cleared.', 'ok');
        api.refresh();
      }, 'ghost'));
      const what = slot.kind
        ? `${FORT_LABEL[slot.kind]}${slot.site && !slot.site.alive ? ', destroyed' : ''}, ${slot.live ? 'live' : 'holding fire'}.`
        : 'Empty.';
      const el = row(`${fortPadMetres(i)} m pad`, what, acts);
      el.dataset.fort = String(i);
      host.append(el);
    });
    host.append(lede(`The mortar pit shells anyone on foot from 24 to ${RANGE_MORTAR_REACH} m. The flak tower fires only at aircraft, the contractor included when above 10 m.`));
  },
});

// --- Readout ----------------------------------------------------------------------------------------------------

registerTerminalPage<SandboxActions>({
  terminal: 'range',
  id: 'range_readout',
  title: 'Readout',
  order: 3,
  render(host, api) {
    const r = range(api);
    const t = r.screens?.shown;
    const s = r.stats;
    const c = r.counts();
    host.append(
      lede('Every hit on the range is shown on the range house wall and on the monitor in each booth: damage, where it landed, how far, with what, damage per second over 1 and 5 seconds, and the last kill\'s time and shots, timed from its first hit.'),
      row('Last hit', t && s.last ? `${t.damage} ${t.zone}${t.armour ? ` (${t.armour.toLowerCase()})` : ''} at ${t.distance.toLowerCase()} with ${t.weapon}` : 'No hits on file.', []),
      row('Last kill', t && s.lastKill ? `${t.ttk.toLowerCase()}, ${t.stk.toLowerCase()}, ${t.killWeapon}` : 'No kills on file.', []),
      row('Reset readout', `${s.hits} hits and ${s.kills} kills on file.`, [button('Reset', () => {
        r.stats.reset();
        api.note('Readout reset.', 'ok');
        api.refresh();
      })]),
      group('The range'),
      row('Out now', `${c.dummies} dummies, ${c.riders} rail targets on ${c.sleds} carriages, ${c.squad} squad soldiers, ${c.guns} guns, ${c.forts} fortifications.`, []),
      row('Limits', `${RANGE_CAPS.dummies} dummies, ${RANGE_CAPS.railTargetsPerRail} rail targets a rail, ${RANGE_CAPS.squadSoldiers} squad soldiers, one gun a pad, one fortification a pad. Past a limit the oldest goes.`, []),
      div('pt-acts', clearButton(api)),
    );
  },
});

function clearButton(api: Api): HTMLButtonElement {
  return button('Clear range', () => {
    const n = range(api).clear();
    api.note(n > 0 ? `Range cleared: ${n} item${n === 1 ? '' : 's'} withdrawn, the ground swept.` : 'Range already clear. Ground swept.', 'ok');
    api.refresh();
  }, 'warn big');
}

/**
 * The readout must count from the first shot, before anyone visits the kiosk: as soon as the terminals are up (index.ts sets
 * `window.__proving` right after this module is loaded) the range is made. Tried after the import settles, then every 0.2 s.
 */
function attach(tries: number): void {
  const p = (window as unknown as { __proving?: { sandbox?: SandboxActions } }).__proving;
  if (p?.sandbox) {
    rangeFor(ctxOf(p.sandbox));
    return;
  }
  if (tries > 0) setTimeout(() => attach(tries - 1), 200);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') setTimeout(() => attach(150), 0);

export const RANGE_PAGES = ['range_targets', 'range_squads', 'range_emplacements', 'range_readout'] as const;
