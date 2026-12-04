/**
 * Hub Scenario Presets (`Scenarios` tab on Hub kiosk #4 `settings`, order 1).
 *
 * One-click compound setups that orchestrate the Bombing Range, Airfield/Motor Pool, Wave Control, Shooting Range,
 * and Driving Course cleanly even if kiosks #3, #5, or #9 have never been opened yet.
 */
import type { Ctx } from '../core/contracts';
import { div } from '../ui/dom';
import { bombingRangeFor, peekBombingRange } from './bombing/page';
import { button, row } from './menu';
import { peekRange, rangeFor } from './range/range';
import { registerTerminalPage, type TerminalApi } from './registry';
import type { SandboxActions } from './sandbox';
import { presetRules, type WaveControlRules } from './waves/rules';

type Api = TerminalApi<SandboxActions>;

const lede = (text: string): HTMLElement => div('pt-lede', text);
const group = (text: string): HTMLElement => div('pt-group', text);

function ctxOf(sandbox: SandboxActions): Ctx {
  return (sandbox as unknown as { ctx: Ctx }).ctx;
}

export interface CasStrikeResult {
  readonly ok: boolean;
  readonly text: string;
  readonly buildings: number;
  readonly garrison: number;
  readonly convoy: number;
  readonly boarded: boolean;
}

/**
 * CAS Strike Drill:
 * Mock Town + fighting garrison, all 4 Bombing Range air-defence pads Live (triggers air-raid warning cue),
 * 6-vehicle Parked Convoy on the bombing road, and a Warthog staged on the runway takeoff spot.
 */
export async function runCasStrikeDrill(sandbox: SandboxActions, board: boolean): Promise<CasStrikeResult> {
  const range = bombingRangeFor(sandbox);
  const buildings = range.buildTown();
  const garrison = await range.setGarrison('on');
  // Rebuild fresh pads if already live so all 4 are whole and the air-raid cue triggers cleanly.
  if (range.defenceMode === 'live') range.removeDefences();
  range.setDefences('live');
  const convoy = range.spawnConvoy(6, false);
  const jet = sandbox.spawnVehicle('warthog', board);
  const boarded = board && jet.ok;
  const base = `CAS Strike Drill ready: ${buildings} buildings, ${garrison} garrison, ${convoy} parked convoy, 4 live air-defence pads.`;
  const text = board && !jet.ok ? `${base} ${jet.text}` : `${base} ${jet.text}`;
  return { ok: jet.ok, text, buildings, garrison, convoy, boarded };
}

export interface ArmorBrawlResult {
  readonly ok: boolean;
  readonly text: string;
  readonly tanks: number;
  readonly boarded: boolean;
}

/**
 * Armor Brawl:
 * Clears prior opposition, spawns 6 hostile battle tanks (AI on) across the Driving Course,
 * and stages an Aegis battle tank for the player at the Motor Pool.
 */
export async function runArmorBrawl(sandbox: SandboxActions, board: boolean): Promise<ArmorBrawlResult> {
  sandbox.withdrawEnemies();
  await sandbox.clearBodies();
  let tanks = 0;
  for (let i = 0; i < 6; i++) {
    const why = await sandbox.spawnEnemyVehicle('tank', 'on');
    if (why === null) tanks++;
    else break;
  }
  const aegis = sandbox.spawnVehicle('aegis', board);
  const boarded = board && aegis.ok;
  const base = `Armor Brawl ready: ${tanks} hostile battle tanks on the Driving Course.`;
  return { ok: aegis.ok && tanks > 0, text: `${base} ${aegis.text}`, tanks, boarded };
}

export interface CrucibleStressResult {
  readonly ok: boolean;
  readonly text: string;
  readonly rules: WaveControlRules;
}

/**
 * Crucible Stress Test:
 * Starts Wave Control on Crucible rules at Wave 10 from all 8 survival gates (Crucible bosses only — no Sump bosses).
 */
export function runCrucibleStressTest(sandbox: SandboxActions): CrucibleStressResult {
  const rules = presetRules('crucible', 10);
  rules.gates = 'all';
  ctxOf(sandbox).events.emit('proving:waves_control', { action: 'start', rules });
  return {
    ok: true,
    text: 'Crucible Stress Test armed: Wave 10, Crucible rules, all 8 gates open.',
    rules,
  };
}

export interface RangeQualificationResult {
  readonly ok: boolean;
  readonly text: string;
  readonly dummies: number;
  readonly rail: boolean;
}

/**
 * Range Qualification:
 * Clears prior range targets, resets the hit readout, stages a 4-tier qualification spread
 * (unarmoured 25 m lane 1, unarmoured 50 m lane 2, armoured 100 m lane 3, heavy 200 m lane 4)
 * plus a moving 75 m rail target at 2.5 m/s in lane 5.
 */
export function runRangeQualification(sandbox: SandboxActions): RangeQualificationResult {
  const range = rangeFor(ctxOf(sandbox));
  range.clear(true);
  range.stats.reset();
  const placements = [
    range.placeDummy('plain', 1, 25),
    range.placeDummy('plain', 2, 50),
    range.placeDummy('armoured', 3, 100),
    range.placeDummy('heavy', 4, 200),
  ];
  const dummies = placements.filter(r => r.ok).length;
  const railRes = range.placeRail(0, 5, 'slow', 'armoured');
  const ok = dummies === placements.length && railRes.ok;
  return {
    ok,
    text: ok
      ? 'Range Qualification ready: 25 m & 50 m unarmoured, 100 m armoured, 200 m heavy, and 75 m moving rail (2.5 m/s). Readout zeroed.'
      : `Range Qualification partial (${dummies}/4 dummies, rail ${railRes.ok ? 'ready' : 'failed'}). Clear excess hostiles and retry.`,
    dummies,
    rail: railRes.ok,
  };
}

export interface FullSandboxResetResult {
  readonly ok: boolean;
  readonly text: string;
}

/**
 * Full Sandbox Reset:
 * Stops & clears Wave Control, removes Mock Town / convoy / air defences & resets Bombing Range tally (if initialized),
 * clears Shooting Range targets/sleds/guns/forts & resets readout, cancels active Parkour run (preserving PB),
 * silently withdraws opposition enemies, clears vehicles, wrecks, and bodies, and resets destructible driving props.
 */
export async function runFullSandboxReset(sandbox: SandboxActions): Promise<FullSandboxResetResult> {
  const ctx = ctxOf(sandbox);
  // Stop waves without killAll() scoring/chatter; withdrawEnemies() removes all live hostiles cleanly below.
  ctx.events.emit('proving:waves_control', { action: 'stop', clearAlive: false });
  peekBombingRange(sandbox)?.reset();
  const range = peekRange(ctx);
  if (range) {
    range.clear(true);
    range.stats.reset();
  }
  sandbox.parkour.resetAttempt();
  sandbox.withdrawEnemies();
  sandbox.clearVehicles();
  await sandbox.clearBodies();
  sandbox.resetDrivingProps();
  return {
    ok: true,
    text: 'Full Sandbox Reset complete. Waves, town, range, opposition, vehicles and course props restored.',
  };
}

// --- Registration (#4 Settings -> Scenarios tab, order 1) --------------------------------------------------------

registerTerminalPage<SandboxActions>({
  terminal: 'settings',
  id: 'scenarios',
  title: 'Scenarios',
  order: 1,
  render(host, api: Api) {
    const { sandbox } = api;
    let busy = false;
    const guard = (fn: () => Promise<void> | void) => () => {
      if (busy) return;
      busy = true;
      void Promise.resolve(fn()).finally(() => { busy = false; });
    };

    const casRow = row(
      'CAS Strike Drill',
      'Mock Town + fighting garrison, 4 live air-defence pads (weapons free), 6-vehicle parked convoy, and a Warthog on the runway.',
      [
        button('Launch & fly', guard(async () => {
          const r = await runCasStrikeDrill(sandbox, true);
          api.note(r.text, r.ok ? 'ok' : 'warn');
          if (r.boarded) api.close(true);
        }), 'big'),
        button('Launch', guard(async () => {
          const r = await runCasStrikeDrill(sandbox, false);
          api.note(r.text, r.ok ? 'ok' : 'warn');
        }), 'ghost'),
      ],
      '#ffb85c',
    );
    casRow.dataset.scenario = 'cas_strike';

    const armorRow = row(
      'Armor Brawl',
      'Six hostile battle tanks (AI live) across the Driving Course and an Aegis battle tank staged at the Motor Pool.',
      [
        button('Launch & drive', guard(async () => {
          const r = await runArmorBrawl(sandbox, true);
          api.note(r.text, r.ok ? 'ok' : 'warn');
          if (r.boarded) api.close(true);
        }), 'big'),
        button('Launch', guard(async () => {
          const r = await runArmorBrawl(sandbox, false);
          api.note(r.text, r.ok ? 'ok' : 'warn');
        }), 'ghost'),
      ],
      '#3dff8a',
    );
    armorRow.dataset.scenario = 'armor_brawl';

    const crucibleRow = row(
      'Crucible Stress Test',
      'Wave Control armed on Crucible rules from Wave 10 across all 8 survival gates. Crucible bosses only.',
      [
        button('Start Wave 10', guard(() => {
          const r = runCrucibleStressTest(sandbox);
          api.note(r.text, r.ok ? 'ok' : 'warn');
        }), 'warn'),
      ],
      '#c46cff',
    );
    crucibleRow.dataset.scenario = 'crucible_stress';

    const rangeRow = row(
      'Range Qualification',
      'Zeroed readout, qualification dummies (25 m & 50 m unarmoured, 100 m armoured, 200 m heavy), and a 75 m moving rail target (2.5 m/s).',
      [
        button('Stage & transit', guard(() => {
          const r = runRangeQualification(sandbox);
          api.note(r.text, r.ok ? 'ok' : 'warn');
          if (r.ok) {
            const why = sandbox.teleport('shooting_range');
            if (why) api.note(`${r.text} ${why}`, 'warn');
          }
        })),
        button('Stage course', guard(() => {
          const r = runRangeQualification(sandbox);
          api.note(r.text, r.ok ? 'ok' : 'warn');
        }), 'ghost'),
      ],
      '#ff4848',
    );
    rangeRow.dataset.scenario = 'range_qualification';

    const resetRow = row(
      'Full Sandbox Reset',
      'Stops waves, clears Mock Town, convoy, air defences, range targets, opposition, vehicles, wrecks, bodies, and restores driving props. Preserves Parkour PB.',
      [
        button('Reset site', guard(async () => {
          const r = await runFullSandboxReset(sandbox);
          api.note(r.text, r.ok ? 'ok' : 'warn');
        }), 'warn'),
      ],
      '#38f2ff',
    );
    resetRow.dataset.scenario = 'full_reset';

    host.append(
      lede('Pre-configured exercises staged from the Hub. Each scenario arms its own range cleanly without visiting the remote console first.'),
      group('Combat & range scenarios'),
      casRow,
      armorRow,
      crucibleRow,
      rangeRow,
      group('Site teardown'),
      resetRow,
    );
  },
});
