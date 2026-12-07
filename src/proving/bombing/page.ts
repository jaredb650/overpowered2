/**
 * The Bombing Range terminal (#9, at the observation bunker; docs/notes/proving-ground.md, "Bombing Range"): Mock Town, Targets
 * (parked vehicles and the convoy), Air Defence and Tally. Importing this file registers the pages.
 *
 * The range (range.ts) is made the first time the page is drawn and runs once a frame from then on, inside the terminals' own frame:
 * the controller holds the Settings switches with `sandbox.hold()` every frame, and the range's update is chained after it on that
 * one SandboxActions. Nothing exists, and nothing runs, until the player has used this console.
 */
import type { Ctx } from '../../core/contracts';
import type { AiMode } from '../../lab/settings';
import { div, span } from '../../ui/dom';
import { BOMBING_RANGE_SPEC } from '../../world/map/proving/plan';
import { button, row } from '../menu';
import { registerTerminalPage, type TerminalApi } from '../registry';
import type { SandboxActions } from '../sandbox';
import { CONVOY_MAX, CONVOY_MIN } from './convoy';
import { BombingRange, PAD_DEFENCES, type PadId } from './range';
import { TALLY_ROWS } from './tally';

type Api = TerminalApi<SandboxActions>;

const ranges = new WeakMap<SandboxActions, BombingRange>();

/** The range for this run of The Sandbox, made on first use, with its frame chained after the terminals' own. */
export function bombingRangeFor(sandbox: SandboxActions): BombingRange {
  let range = ranges.get(sandbox);
  if (range) return range;
  const reach = sandbox as unknown as { ctx: Ctx; hold(): void };
  const made = new BombingRange(reach.ctx);
  range = made;
  ranges.set(sandbox, made);
  const hold = reach.hold.bind(sandbox);
  reach.hold = () => {
    hold();
    made.update();
  };
  if (typeof window !== 'undefined') (window as unknown as { __bombing: BombingRange }).__bombing = made;
  return made;
}

/** Returns the BombingRange for `sandbox` if it has been initialized, or null without creating one. */
export function peekBombingRange(sandbox: SandboxActions): BombingRange | null {
  return ranges.get(sandbox) ?? null;
}

const lede = (text: string): HTMLElement => div('pt-lede', text);
const group = (text: string): HTMLElement => div('pt-group', text);
const count = (n: number | string): HTMLElement => span('pt-tag', String(n));

function tallyLine(range: BombingRange): HTMLElement {
  return lede(`Since the last reset: ${range.tally.line()}.`);
}

// --- Mock Town ----------------------------------------------------------------------------------------------------------------

const GARRISON_LABEL: Readonly<Record<string, string>> = { off: 'standing (AI off)', on: 'fighting (AI on)' };

registerTerminalPage<SandboxActions>({
  terminal: 'bombing_range',
  id: 'town',
  title: 'Mock Town',
  order: 0,
  render(host, api) {
    const range = bombingRangeFor(api.sandbox);
    const built = range.townBuilt;
    host.append(
      lede('A settlement of no fixed address, erected on the lot north of the convoy road for the purpose of being knocked down. Rebuilt on request at public expense.'),
      tallyLine(range),
      group('The town'),
      row(
        built ? 'Town standing' : 'No town on the lot',
        built ? `${range.standing} of ${range.townPieces} buildings still up` : `${range.plan.pieces.length} buildings: shanties, houses, offices, barracks, sheds, towers`,
        [
          button(built ? 'Rebuild town' : 'Build town', () => {
            if (!built) {
              const n = range.buildTown();
              api.note(n > 0 ? `${n} buildings erected. Occupancy permits pending.` : 'Construction refused: no destruction system on this site.', n > 0 ? 'ok' : 'warn');
              api.refresh();
              return;
            }
            void range.rebuildTown().then(n => {
              api.note(`Town restored to ${n} buildings. Bodies and debris swept.`, 'ok');
              api.refresh();
            });
          }, built ? '' : 'big'),
          ...(built
            ? [button('Remove town', () => {
              void range.removeTown().then(() => {
                api.note('Lot cleared. The town never existed.', 'ok');
                api.refresh();
              });
            }, 'warn')]
            : []),
        ],
      ),
      group('The garrison'),
      row(
        'Garrison',
        range.garrisonAi ? `${range.garrisonCount} soldiers ${GARRISON_LABEL[range.garrisonAi] ?? ''}: roofs, towers, upper floors, doorways, streets` : built ? 'Nobody home' : 'Build the town first',
        garrisonButtons(range, api, built),
      ),
    );
  },
});

function garrisonButtons(range: BombingRange, api: Api, built: boolean): HTMLElement[] {
  const set = (ai: AiMode | null) => () => {
    void range.setGarrison(ai).then(n => {
      if (ai === null) api.note('Garrison stood down.', 'ok');
      else api.note(n > 0 ? `${n} soldiers posted, ${ai === 'on' ? 'armed and awake' : 'standing still'}.` : 'No soldiers posted: the site is at its limit.', n > 0 ? 'ok' : 'warn');
      api.refresh();
    });
  };
  const off = button('AI off', set('off'), range.garrisonAi === 'off' ? 'on' : 'ghost');
  const on = button('AI on', set('on'), range.garrisonAi === 'on' ? 'on' : '');
  const none = button('Garrison off', set(null), 'warn');
  off.disabled = on.disabled = !built;
  none.disabled = range.garrisonCount === 0;
  return [off, on, none];
}

// --- Targets: parked vehicles and the convoy ---------------------------------------------------------------------------------

registerTerminalPage<SandboxActions>({
  terminal: 'bombing_range',
  id: 'targets',
  title: 'Targets',
  order: 1,
  render(host, api) {
    const range = bombingRangeFor(api.sandbox);
    host.append(
      lede('Hostile vehicles, delivered empty and parked where the paint says to aim. The convoy is crewed by nobody and drives anyway.'),
      tallyLine(range),
      group('Parked targets: three on each bullseye, five in the town'),
      row('Target vehicles', range.targetCount > 0 ? `${range.targetCount} parked, AI off` : 'Tanks, trucks and technicals', [
        button(range.targetCount > 0 ? 'Replace' : 'Place', () => {
          const n = range.placeTargets();
          api.note(`${n} target vehicles parked.`, n > 0 ? 'ok' : 'warn');
          api.refresh();
        }),
        button('Clear', () => {
          range.clearGroup('targets');
          api.note('Targets towed.', 'ok');
          api.refresh();
        }, 'warn'),
      ]),
      group(`The convoy road: ${CONVOY_MIN} to ${CONVOY_MAX} vehicles`),
      row('Parked column', 'Nose to tail in the middle of the road', convoyButtons(range, api, false)),
      row('Moving convoy', 'West to east end to end, then it stops in column', convoyButtons(range, api, true)),
      row('Convoy', range.convoyCount > 0 ? `${range.convoyCount} on the road${range.convoyMoving ? ', moving' : ''}` : 'None', [
        button('Clear convoy', () => {
          range.clearGroup('convoy');
          api.note('Convoy towed.', 'ok');
          api.refresh();
        }, 'warn'),
      ]),
    );
  },
});

function convoyButtons(range: BombingRange, api: Api, moving: boolean): HTMLElement[] {
  return [3, 6, 8].map(n => button(String(n), () => {
    const placed = range.spawnConvoy(n, moving);
    api.note(placed > 0 ? `${placed} vehicles ${moving ? 'rolling east' : 'parked in column'}.` : 'No convoy: the site is at its vehicle limit.', placed > 0 ? 'ok' : 'warn');
    api.refresh();
  }, n === 6 ? '' : 'ghost'));
}

// --- Air Defence -------------------------------------------------------------------------------------------------------------

registerTerminalPage<SandboxActions>({
  terminal: 'bombing_range',
  id: 'defences',
  title: 'Air Defence',
  order: 2,
  render(host, api) {
    const range = bombingRangeFor(api.sandbox);
    const mode = range.defenceMode;
    const state = range.defenceState();
    host.append(
      lede('Four pads at the corners of the range. Live, they fire on anything of yours in the air and the mortar shells anyone on foot nearby. Held, they are targets.'),
      tallyLine(range),
      div('pt-acts',
        button('All live', () => {
          range.setDefences('live');
          api.note('Weapons free. Flares are on Q.', 'warn');
          api.refresh();
        }, mode === 'live' ? 'on big' : 'big'),
        button('Hold fire', () => {
          range.setDefences('hold');
          api.note('Weapons held. They are targets now.', 'ok');
          api.refresh();
        }, mode === 'hold' ? 'on big' : 'ghost big'),
      ),
      group(mode === 'off' ? 'The pads are empty' : `The pads: ${mode === 'live' ? 'live' : 'holding fire'}`),
    );
    for (const pad of BOMBING_RANGE_SPEC.airDefensePads) {
      const def = PAD_DEFENCES[pad.id as PadId];
      const s = state.find(x => x.id === pad.id);
      host.append(row(`${pad.label}: ${def.name}`, s ? (s.up ? `Up, ${s.hp} of ${s.maxHp}` : 'Destroyed') : 'Empty pad', [
        s ? count(s.up ? 'Up' : 'Down') : count('—'),
        button('Rebuild', () => {
          range.rebuildPad(pad.id as PadId);
          api.note(`${def.name} rebuilt.`, 'ok');
          api.refresh();
        }, 'ghost'),
      ]));
    }
    host.append(div('pt-acts',
      button('Full reset', () => {
        range.resetDefences();
        api.note('All four rebuilt, holding fire.', 'ok');
        api.refresh();
      }),
      button('Remove all', () => {
        range.removeDefences();
        api.note('Pads cleared.', 'ok');
        api.refresh();
      }, 'warn'),
    ));
  },
});

// --- Tally ------------------------------------------------------------------------------------------------------------------

registerTerminalPage<SandboxActions>({
  terminal: 'bombing_range',
  id: 'tally',
  title: 'Tally',
  order: 3,
  render(host, api) {
    const range = bombingRangeFor(api.sandbox);
    host.append(lede('Damage assessment since the last reset. Rebuilding or removing a target is not a kill and is not counted; neither is anything cleared from the Settings console.'));
    for (const r of TALLY_ROWS) {
      const el = row(r.label, '', [count(range.tally[r.kind])]);
      el.dataset.tally = r.kind;
      host.append(el);
    }
    host.append(div('pt-acts',
      button('Reset tally', () => {
        range.tally.reset();
        api.note('Tally zeroed. History is what we say it is.', 'ok');
        api.refresh();
      }),
      button('Clear the whole range', () => {
        range.reset();
        void api.sandbox.clearBodies().then(() => {
          api.note('Range cleared: town, garrison, vehicles, defences and the tally.', 'ok');
          api.refresh();
        });
      }, 'warn'),
    ));
  },
});
