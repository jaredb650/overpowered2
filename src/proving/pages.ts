/**
 * The Sandbox's terminal pages as built in phase 2 (docs/notes/proving-ground.md, "Terminals"): Teleport on every kiosk, Shop (#1),
 * Air Support (#2), Settings (#4), and the vehicle consoles Motor Pool (#6, with Opposition), Hangar (#7) and Helipad (#8).
 * Wave Control (#3), Range (#5), Bombing Range (#9) and Parkour (#10) register their own pages.
 * Importing this file registers them.
 */
import type { CallInId, EnemyId } from '../core/gameplay';
import type { GroundVehicleKind } from '../enemies/vehicles';
import type { AiMode } from '../lab/settings';
import { CALLINS } from '../progression/data';
import { DRIVE_VEHICLES } from '../vehicles/drive/data';
import type { VehicleCategory } from '../vehicles/drive/types';
import { div } from '../ui/dom';
import { PROVING_TELEPORT_PAD_LIST, PROVING_TERMINAL_LIST } from '../world/map/proving/plan';
import { button, row } from './menu';
import { registerTerminalPage, type TerminalApi } from './registry';
import type { SandboxActions } from './sandbox';
import { padAt } from './teleport';
import { vehiclesFor, type VehicleBay } from './spots';
import './waves/page';
import './range/pages';
import './bombing/page';
import './parkour/page';
import './scenarios';

type Api = TerminalApi<SandboxActions>;

const lede = (text: string): HTMLElement => div('pt-lede', text);
const group = (text: string): HTMLElement => div('pt-group', text);

// --- Teleport (every kiosk) -------------------------------------------------------------------------

/** The area of each pad's nearest kiosk, for the line under its name. */
const PAD_LINES: Readonly<Record<string, string>> = {
  hub: 'Consoles 1 to 4: Shop, Air Support, Wave Control, Settings',
  shooting_range: 'Console 5: Range. Six lanes, 10 to 400 m',
  motor_pool: 'Console 6: Motor Pool. Ground vehicles and opposition',
  airfield: 'Console 7: Hangar. Fixed-wing, runway departures',
  helipad: 'Console 8: Helipad. Rotorcraft',
  observation_bunker: 'Console 9: Bombing Range. Viewing slit north',
  parkour: 'Console 10: Parkour',
};

registerTerminalPage<SandboxActions>({
  terminal: '*',
  id: 'teleport',
  title: 'Teleport',
  order: 100,
  render(host, api) {
    const { sandbox } = api;
    host.append(lede('Seven pads, one network. Transit is instantaneous and, per Council policy, not a vehicle. Dismount first.'));
    const here = api.terminal ? null : padAt(sandbox.playerX, sandbox.playerZ);
    const nearPad = api.terminal ? nearestPadTo(api.terminal) : here;
    for (const pad of PROVING_TELEPORT_PAD_LIST) {
      const go = button(pad.id === nearPad ? 'You are here' : 'Transit', () => {
        const why = sandbox.teleport(pad.id);
        if (why) api.note(why, 'warn');
      });
      if (pad.id === nearPad) go.classList.add('ghost');
      const r = row(pad.label, PAD_LINES[pad.id] ?? '', [go]);
      r.dataset.pad = pad.id;
      if (pad.id === nearPad) r.classList.add('here');
      host.append(r);
    }
  },
});

function nearestPadTo(terminal: string): string | null {
  const t = PROVING_TERMINAL_LIST.find(x => x.id === terminal);
  if (!t) return null;
  // The pad of the kiosk's own area (the hub's four share one), else the nearest.
  const own = PROVING_TELEPORT_PAD_LIST.find(p => p.area === t.area);
  if (own) return own.id;
  let best: string | null = null;
  let d = Infinity;
  for (const pad of PROVING_TELEPORT_PAD_LIST) {
    const dd = Math.hypot(pad.at[0] - t.at[0], pad.at[2] - t.at[2]);
    if (dd < d) {
      d = dd;
      best = pad.id;
    }
  }
  return best;
}

// --- #1 Shop -------------------------------------------------------------------------------------------

registerTerminalPage<SandboxActions>({
  terminal: 'shop',
  id: 'shop',
  title: 'Procurement',
  render(host, api) {
    host.append(
      lede('Every weapon, mod, implant and brain chip the Council stocks, released in full and invoiced at zero credits. Nothing bought here counts, which is also true elsewhere.'),
      div('pt-acts', button('Open Procurement', () => {
        api.close(false);
        api.sandbox.openShop();
      }, 'big')),
    );
  },
});

// --- #2 Air Support -------------------------------------------------------------------------------------

registerTerminalPage<SandboxActions>({
  terminal: 'air_support',
  id: 'air_support',
  title: 'Air Support',
  render(host, api) {
    const { sandbox } = api;
    host.append(
      lede('Call-ins issued on request, without the formality of a kill streak. Each is held until used, on its usual key.'),
      div('pt-acts', button('Grant all', () => {
        sandbox.grantAllCallIns();
        api.note(`All ${sandbox.callIns.length} call-ins issued. Use them before they are audited.`, 'ok');
        api.refresh();
      }, 'big')),
    );
    for (const id of sandbox.callIns) host.append(callInRow(id, api));
  },
});

function callInRow(id: CallInId, api: Api): HTMLElement {
  const def = CALLINS[id];
  const held = api.sandbox.held(id);
  const grant = button(held ? 'Held' : 'Grant', () => {
    api.sandbox.grantCallIn(id);
    api.note(`${def.name} issued. Key ${def.key}.`, 'ok');
    api.refresh();
  }, held ? 'ghost' : '');
  grant.disabled = held;
  return row(def.name, `Key ${def.key} · Streak ${def.combo} · ${def.hint.toLowerCase()}`, [grant], def.color);
}

// --- #4 Settings --------------------------------------------------------------------------------------

registerTerminalPage<SandboxActions>({
  terminal: 'settings',
  id: 'settings',
  title: 'Settings',
  render(host, api) {
    const { sandbox } = api;
    const toggle = (on: boolean, set: (v: boolean) => void, what: string) =>
      button(on ? 'On' : 'Off', () => {
        set(!on);
        api.note(`${what} ${on ? 'withdrawn' : 'granted'}.`, 'ok');
        api.refresh();
      }, on ? 'on' : 'ghost');
    host.append(
      lede('Operator settings. The Council accepts no liability for any of them, on or off.'),
      group('The contractor'),
      row('Invulnerability', 'Nothing hurts you. Grenades included.', [toggle(sandbox.god, v => sandbox.setGod(v), 'Invulnerability')]),
      row('Infinite ammunition', 'Magazines never empty, so nothing reloads. Grenades kept topped up.', [toggle(sandbox.infiniteAmmo, v => sandbox.setInfiniteAmmo(v), 'Infinite ammunition')]),
      row('Refill', 'Health, armour, every reserve and grenades, to full.', [button('Refill', () => {
        sandbox.refill();
        api.note('Restored to factory condition.', 'ok');
      })]),
      group('The site'),
      row('Clear all enemies', 'Every hostile on the site, vehicles included, is retired.', [button('Clear', () => {
        const n = sandbox.clearEnemies();
        api.note(n > 0 ? `${n} hostile${n === 1 ? '' : 's'} retired.` : 'No hostiles on file.', 'ok');
      }, 'warn')]),
      row('Clear vehicles and wrecks', 'Every empty vehicle of yours, every enemy vehicle and every wreck.', [button('Clear', () => {
        const n = sandbox.clearVehicles();
        api.note(n > 0 ? `${n} vehicle${n === 1 ? '' : 's'} and wrecks towed.` : 'Nothing to tow.', 'ok');
      }, 'warn')]),
      row('Clear bodies', 'Corpses, limbs, blood and debris.', [button('Clear', () => {
        void sandbox.clearBodies().then(() => api.note('Site swept.', 'ok'));
      }, 'warn')]),
      row('Reset driving props', 'Rebuilds destructible fuel barrels and barricades on the Driving Course.', [button('Reset', () => {
        sandbox.resetDrivingProps();
        api.note('Driving Course props restored.', 'ok');
      })]),
    );
  },
});

// --- #6 Motor Pool, #7 Hangar, #8 Helipad -------------------------------------------------------------

const CATEGORY: Readonly<Record<VehicleCategory, string>> = {
  wheeled: 'Wheeled', tracked: 'Tracked', hover: 'Hover', moto: 'Motorcycle', helicopter: 'Rotorcraft', jet: 'Fixed-wing',
};

const BAY_LEDE: Readonly<Record<VehicleBay, string>> = {
  motor_pool: 'Ground vehicles, issued to the garage bays. Return them in any condition; the Council has stopped asking.',
  hangar: 'Fixed-wing aircraft, issued to the runway threshold facing east. Throttle up and leave.',
  helipad: 'Rotorcraft, issued to a free pad. Pads are painted; landing on them is optional.',
};

function vehiclePage(terminal: 'motor_pool' | 'hangar' | 'helipad', bay: VehicleBay, title: string): void {
  registerTerminalPage<SandboxActions>({
    terminal,
    id: 'vehicles',
    title,
    render(host, api) {
      const { sandbox } = api;
      host.append(lede(`${BAY_LEDE[bay]} At most ${sandbox.vehicleCap} issued at once; the oldest is recalled first. Issued now: ${sandbox.vehicleCount}.`));
      for (const id of vehiclesFor(bay, DRIVE_VEHICLES)) {
        const def = DRIVE_VEHICLES[id];
        const spawn = (board: boolean) => () => {
          const r = sandbox.spawnVehicle(id, board);
          api.note(r.text, r.ok ? 'ok' : 'warn');
          if (board && r.ok) api.close(true);
          else api.refresh();
        };
        const seats = def.seats.length;
        const r = row(def.name, `${CATEGORY[def.category]} · ${seats} seat${seats === 1 ? '' : 's'} · ${Math.round(def.maxHealth)} hull`, [
          button('Spawn and board', spawn(true)),
          button('Spawn', spawn(false), 'ghost'),
        ], def.color);
        r.dataset.vehicle = id;
        host.append(r);
      }
    },
  });
}

vehiclePage('motor_pool', 'motor_pool', 'Vehicles');
vehiclePage('hangar', 'hangar', 'Aircraft');
vehiclePage('helipad', 'helipad', 'Rotorcraft');

// --- #6 Motor Pool: Opposition ----------------------------------------------------------------------

const ENEMY_VEHICLES: readonly [GroundVehicleKind, string, string][] = [
  ['humvee', 'Technical', 'Light, armed, fast'],
  ['truck', 'Troop truck', 'Carries a squad when live'],
  ['tank', 'Battle tank', 'Armoured. Bring the launcher'],
];

const SOLDIERS: readonly [EnemyId, string][] = [
  ['trooper', 'Trooper'],
  ['gunner', 'Gunner'],
  ['rocketeer', 'Rocketeer'],
  ['brute', 'Brute'],
];

const AI_LABEL: Readonly<Record<AiMode, string>> = { off: 'AI off', patrol: 'Walking', on: 'AI on' };

registerTerminalPage<SandboxActions>({
  terminal: 'motor_pool',
  id: 'opposition',
  title: 'Opposition',
  order: 1,
  render(host, api) {
    const { sandbox } = api;
    host.append(lede('Hostiles placed on the driving course for testing purposes. Off: they stand and take it. On: they do not.'));
    host.append(group('Enemy vehicles, at a random course spot'));
    for (const [kind, name, line] of ENEMY_VEHICLES) {
      const go = (ai: AiMode) => () => {
        void sandbox.spawnEnemyVehicle(kind, ai).then(why => api.note(why ?? `${name} placed, ${ai === 'on' ? 'crewed and driving' : 'parked and empty'}.`, why ? 'warn' : 'ok'));
      };
      host.append(row(name, line, [button('AI off', go('off'), 'ghost'), button('AI on', go('on'))]));
    }
    host.append(group('Soldiers, four at a time, scattered round the course'));
    for (const [id, name] of SOLDIERS) {
      const go = (ai: AiMode) => () => {
        void sandbox.spawnSoldiers(id, ai, 4).then(n => api.note(`${n} ${name.toLowerCase()}${n === 1 ? '' : 's'} placed, ${AI_LABEL[ai].toLowerCase()}.`, n > 0 ? 'ok' : 'warn'));
      };
      host.append(row(name, '', [button('AI off', go('off'), 'ghost'), button('Walking', go('patrol'), 'ghost'), button('AI on', go('on'))]));
    }
    host.append(div('pt-acts', button('Clear opposition', () => {
      void sandbox.clearOpposition().then(() => api.note('Opposition retired, wrecks towed, course swept.', 'ok'));
    }, 'warn big')));
  },
});

/** Nothing to call: importing the file registers the pages. Exported so a test can name what it expects. */
export const PHASE2_PAGES = ['teleport', 'shop', 'air_support', 'settings', 'vehicles', 'opposition'] as const;
