/**
 * The Sandbox's Wave Control kiosk (#3 at the hub; docs/notes/proving-ground.md, "Wave Control"). Two pages:
 *   Waves   live status, Start / Stop / Clear & stop, and the four presets from a chosen start wave.
 *   Custom  the wave list, start wave, enemy cap, families, break and gates. The cap, families, break and gates change the waves
 *           in play at once; the wave list and start wave wait for Start.
 * Importing this file registers them (from src/proving/pages.ts). The waves themselves are enemies/provingWaves.ts.
 */
import './waves.css';
import { ProvingGroundWaves } from '../../enemies/provingWaves';
import { div, span } from '../../ui/dom';
import { button, row } from '../menu';
import { registerTerminalPage, type TerminalApi } from '../registry';
import type { SandboxActions } from '../sandbox';
import {
  cleanRules, FAMILIES, FAMILY_NAMES, LIMITS, maxStartWave, presetRules, PRESET_NAMES, PRESETS, type Limit, type WaveControlRules,
  type WavePreset,
} from './rules';

type Api = TerminalApi<SandboxActions>;

const lede = (text: string): HTMLElement => div('pt-lede', text);
const group = (text: string): HTMLElement => div('pt-group', text);

const PRESET_LINES: Readonly<Record<WavePreset, string>> = {
  crucible: "The Crucible's own wave list: the swarm, its Tallow zombies, Juggernauts every 10 from 5, the Titan every 10.",
  humans: "Endless Humans' soldier squads, waves 1 to 10. Ends after round 10, as the contract does.",
  vehicles: 'Technicals, troop trucks and, from wave 3, tanks, crewed, with soldiers on foot behind them.',
  bosses: "Only the Crucible's own bosses: Juggernauts on odd waves, the Titan on even ones, alone.",
};

/** What the next Start plays. Kept for the page's life, so switching tabs keeps an edit. */
let draft: WaveControlRules | null = null;

function waves(): ProvingGroundWaves | null {
  return ProvingGroundWaves.current;
}

function getDraft(): WaveControlRules {
  draft ??= { ...(waves()?.settings ?? presetRules('crucible')) };
  return draft;
}

function offline(host: HTMLElement): boolean {
  if (waves()) return false;
  host.append(div('pt-pending', 'Wave control is offline on this site.'));
  return true;
}

/** A − / value / + stepper. `big` steps are the outer buttons. */
function stepper(value: number, limit: Limit, big: number, set: (v: number) => void, unit = ''): HTMLElement {
  const go = (d: number) => () => set(Math.min(limit.max, Math.max(limit.min, value + d)));
  const minus = (d: number) => button(`−${d}`, go(-d), 'ghost');
  const plus = (d: number) => button(`+${d}`, go(d), 'ghost');
  const kids: HTMLElement[] = [];
  if (big > limit.step) kids.push(minus(big));
  kids.push(minus(limit.step), span('pw-num', `${value}${unit}`), plus(limit.step));
  if (big > limit.step) kids.push(plus(big));
  for (const b of kids) if (b instanceof HTMLButtonElement) b.disabled = (b.textContent!.startsWith('−') ? value <= limit.min : value >= limit.max);
  return div('pw-step', ...kids);
}

// --- Live status ----------------------------------------------------------------------------------------------------

/**
 * Four readouts, kept current while the page is up: one rAF loop per drawing, which ends when the page is redrawn or the menu
 * closes (its cells leave the document). Text is written only when a number changes.
 */
function statusBlock(w: ProvingGroundWaves): HTMLElement {
  const cell = (key: string) => {
    const val = span('pw-val', '–');
    return { el: div('pw-cell', span('pw-key', key), val), val };
  };
  const state = cell('Wave');
  const alive = cell('Enemies alive');
  const coming = cell('Still to come');
  const next = cell('Next wave in');
  const box = div('pw-status', state.el, alive.el, coming.el, next.el);
  box.dataset.waveStatus = '';
  let k1 = NaN, k2 = NaN, k3 = NaN, k4 = NaN;
  const write = (): void => {
    const active = w.active;
    const between = active && w.phase === 'intermission';
    const s = !active ? -1 : between ? -(w.wave + 2) : w.wave;
    if (s !== k1) {
      k1 = s;
      state.val.textContent = !active ? 'Idle' : between ? `${w.wave + 1} next` : String(w.wave);
      state.val.classList.toggle('live', active && !between);
    }
    const a = w.aliveCount;
    if (a !== k2) alive.val.textContent = String((k2 = a));
    const c = active ? w.toCome : 0;
    if (c !== k3) coming.val.textContent = String((k3 = c));
    const n = between ? Math.max(0, Math.ceil(w.nextWaveIn)) : -1;
    if (n !== k4) next.val.textContent = (k4 = n) < 0 ? '–' : `${n} s`;
  };
  // The box joins the page as soon as this returns, so from the next frame on it is in the page until it is redrawn or closed.
  const tick = (): void => {
    if (!box.isConnected) return;
    write();
    requestAnimationFrame(tick);
  };
  write();
  requestAnimationFrame(tick);
  return box;
}

function controls(w: ProvingGroundWaves, api: Api): HTMLElement {
  const start = button('Start', () => {
    const r = getDraft();
    w.startWaves(r);
    api.note(`${PRESET_NAMES[r.preset]} from wave ${w.settings.startWave}. The gates are open.`, 'ok');
    api.refresh();
  }, 'big');
  const stop = button('Stop', () => {
    w.stopWaves(false);
    api.note('Waves stopped. Whoever is already here stays.', 'ok');
    api.refresh();
  });
  const clear = button('Clear & stop', () => {
    const n = w.aliveCount;
    w.stopWaves(true);
    api.note(`Waves stopped and ${n} hostile${n === 1 ? '' : 's'} retired.`, 'ok');
    api.refresh();
  }, 'warn');
  stop.disabled = !w.active;
  start.dataset.act = 'start';
  stop.dataset.act = 'stop';
  clear.dataset.act = 'clear';
  return div('pt-acts', start, stop, clear);
}

// --- Waves ----------------------------------------------------------------------------------------------------------

registerTerminalPage<SandboxActions>({
  terminal: 'wave_control',
  id: 'waves',
  title: 'Waves',
  render(host, api) {
    if (offline(host)) return;
    const w = waves()!;
    // The Tallow zombies' models load now, while the menu is up, not when the first one walks out of a gate.
    void w.preloadTallow();
    const d = getDraft();
    host.append(
      lede('Hostiles on request, through the eight perimeter gates. Nothing here counts. Waves run until stopped, or until the list runs out.'),
      statusBlock(w),
      controls(w, api),
      group(`Presets · Now loaded: ${PRESET_NAMES[d.preset]}${w.active ? ' (running)' : ''}`),
      row('Start wave', 'Where a preset begins. Endless Humans stops at 10.', [stepper(d.startWave, LIMITS.startWave, 5, v => {
        getDraft().startWave = v;
        api.refresh();
      })]),
    );
    for (const p of PRESETS) {
      const from = Math.min(d.startWave, maxStartWave(p));
      const go = button('Start', () => {
        const keep = getDraft();
        draft = { ...presetRules(p, keep.startWave), gates: keep.gates };
        w.startWaves(draft);
        api.note(`${PRESET_NAMES[p]} from wave ${w.settings.startWave}. The gates are open.`, 'ok');
        api.refresh();
      }, d.preset === p && w.active ? 'on' : '');
      const r = row(PRESET_NAMES[p], `${PRESET_LINES[p]} From wave ${from}.`, [go]);
      r.dataset.preset = p;
      host.append(r);
    }
  },
});

// --- Custom ---------------------------------------------------------------------------------------------------------

registerTerminalPage<SandboxActions>({
  terminal: 'wave_control',
  id: 'custom',
  title: 'Custom',
  order: 1,
  render(host, api) {
    if (offline(host)) return;
    const w = waves()!;
    void w.preloadTallow();
    const d = getDraft();
    /** An edit that also changes the waves in play (everything but the list and the start wave). */
    const live = (edit: (r: WaveControlRules) => void, what: string) => {
      edit(getDraft());
      draft = cleanRules(getDraft());
      if (w.active) {
        w.setRules({ ...draft, preset: w.settings.preset, startWave: w.settings.startWave });
        api.note(`${what}: applied to the waves in progress.`, 'ok');
      } else api.note(`${what}: filed for the next Start.`, 'ok');
      api.refresh();
    };
    const later = (edit: (r: WaveControlRules) => void, what: string) => {
      edit(getDraft());
      draft = cleanRules(getDraft());
      api.note(`${what}: ${w.active ? 'takes effect on the next Start' : 'filed for the next Start'}.`, 'ok');
      api.refresh();
    };
    host.append(
      lede('Rules for the next Start. Cap, families, break and gates also change waves already running; the list and start wave wait for Start.'),
      statusBlock(w),
      controls(w, api),
      group('The list'),
      row('Wave list', PRESET_LINES[d.preset], PRESETS.map(p => button(PRESET_NAMES[p], () => later(r => {
        const keep = { ...r };
        Object.assign(r, presetRules(p, keep.startWave), { cap: keep.cap, families: keep.families, breakSeconds: keep.breakSeconds, gates: keep.gates });
      }, PRESET_NAMES[p]), d.preset === p ? 'on' : 'ghost'))),
      row('Start wave', `1 to ${maxStartWave(d.preset)}.`, [stepper(d.startWave, { ...LIMITS.startWave, max: maxStartWave(d.preset) }, 5, v => later(r => { r.startWave = v; }, `Start wave ${v}`))]),
      group('Running rules'),
      row('Enemy cap', `Most alive at once. The site holds ${LIMITS.cap.max}.`, [stepper(d.cap, LIMITS.cap, 12, v => live(r => { r.cap = v; }, `Cap ${v}`))]),
      row('Break between waves', '0 to 60 seconds.', [stepper(d.breakSeconds, LIMITS.breakSeconds, 15, v => live(r => { r.breakSeconds = v; }, `Break ${v} s`), ' s')]),
      row('Gates', 'All eight, or only the four farthest from you.', [
        button('All 8', () => live(r => { r.gates = 'all'; }, 'All gates'), d.gates === 'all' ? 'on' : 'ghost'),
        button('Far 4', () => live(r => { r.gates = 'far'; }, 'Far gates only'), d.gates === 'far' ? 'on' : 'ghost'),
      ]),
      group('Enemy families'),
    );
    for (const f of FAMILIES) {
      const on = d.families[f];
      const r = row(FAMILY_NAMES[f], familyLine(f), [button(on ? 'On' : 'Off', () => live(x => { x.families[f] = !on; }, `${FAMILY_NAMES[f]} ${on ? 'off' : 'on'}`), on ? 'on' : 'ghost')]);
      r.dataset.family = f;
      host.append(r);
    }
  },
});

function familyLine(f: (typeof FAMILIES)[number]): string {
  switch (f) {
    case 'zombies': return 'Husks, bombers, stalkers, skitters, leapers, burners.';
    case 'soldiers': return 'Troopers, gunners, brutes, rocketeers, riot shields, snipers, wardens. Vehicle crews too.';
    case 'drones': return 'From the air spawns.';
    case 'tallow': return 'Bailiffs, hounds, spitters, bloaters, lurkers, howlers, butchers.';
    case 'bosses': return "Juggernauts and the Titan on the Crucible list. Boss Rush ignores this switch. Never the Sump's.";
  }
}

/** Nothing to call: importing the file registers the pages. */
export const WAVE_PAGES = ['waves', 'custom'] as const;
