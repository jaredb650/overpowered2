/**
 * The Sabot's three scope pictures (owner, 2026-12-30: "the scope reticle sucks"), in place of the plain port the other scoped guns share
 * (`Scope` in overlays.ts hands over while the Sabot is up). Each is one eyepiece and one etched reticle in a 600-unit box over it:
 *
 * - As issued: tapered posts from the left, the right and below, nothing above the aim, hairs with a tick every ten units, a lit point.
 * - The appraiser (`sabotLong`, 12x): a finer cross with numbered ticks, and a line from the point to what it is: name, health, darts.
 * - The wall reader (`sabotReader`): a square amber picture, open brackets, and what stands in the way: through, or too much wall.
 *
 * On all three a broken ring round the point flies open with the shot and closes as the bolt goes home: shut, the next dart is ready. The
 * darts left stand along the glass as darts, spent ones as outlines.
 */
import type { Ctx } from '../../core/contracts';
import type { EnemyInstance } from '../../core/gameplay';
import { WEAPONS, type WeaponDef } from '../../weapons/data';
import { moddedDef } from '../../weapons/mods';
import { Flag, Label, Num, Shown, div, markup, span } from '../dom';
import { ENEMY_NAMES } from '../data';
import type { Settings } from '../settings';
import type { HudState } from '../state';

export type SabotGlass = 'std' | 'long' | 'reader';
const RATE = 1 / 12;
/** Most darts a clip holds (`sabotMag`). */
const PIPS = 9;

const tick = (x: number, h: number): string => `M${x} ${-h}V${h}M${-x} ${-h}V${h}`;
const down = (y: number, w: number): string => `M${-w} ${y}H${w}`;
const steps = (from: number, to: number, by: number): number[] => Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, i) => from + i * by);

/** The ring round the point: four short arcs, moved out by CSS while the bolt is back. */
const RING = `<g class="ss-ring">${[45, 135, 225, 315].map(a => `<g transform="rotate(${a})"><path class="ss-arc" d="M-7.5 -17.2A18.8 18.8 0 0 1 7.5 -17.2"/></g>`).join('')}</g>`;
const POINT = '<circle class="ss-lit" r="1.9" stroke="none"/>';

const GLASS: Record<SabotGlass, string> = {
  std: `
    <path class="ss-post" stroke="none" d="M-300 -4.6L-150 -2.4L-128 0L-150 2.4L-300 4.6ZM300 -4.6L150 -2.4L128 0L150 2.4L300 4.6ZM-4.6 300L-2.4 150L0 128L2.4 150L4.6 300Z"/>
    <path class="ss-hair" d="M-128 0H-30M30 0H128M0 30V128"/>
    <path class="ss-hair" d="${steps(40, 120, 10).map(x => tick(x, x % 40 === 0 ? 5.5 : x % 20 === 0 ? 3.6 : 2)).join('')}${steps(40, 120, 10).map(y => down(y, y % 40 === 0 ? 5.5 : y % 20 === 0 ? 3.6 : 2)).join('')}"/>
    <path class="ss-hair ss-dim" d="M0 -300V-236M-236 -300"/>`,
  long: `
    <path class="ss-post" stroke="none" d="M-300 -3.4L-214 -1.6V1.6L-300 3.4ZM300 -3.4L214 -1.6V1.6L300 3.4ZM-3.4 300L-1.6 214H1.6L3.4 300ZM-3.4 -300L-1.6 -214H1.6L3.4 -300Z"/>
    <path class="ss-hair" d="M-214 0H-28M28 0H214M0 28V214M0 -214V-28"/>
    <path class="ss-hair" d="${steps(36, 204, 12).map(x => tick(x, (x - 36) % 48 === 0 ? 6 : 2.6)).join('')}${steps(36, 204, 12).map(y => down(y, (y - 36) % 48 === 0 ? 6 : 2.6)).join('')}"/>
    <g class="ss-num" stroke="none">${[84, 132, 180].map((x, i) => `<text x="${x}" y="-11">${(i + 1) * 2}</text><text x="${-x}" y="-11">${(i + 1) * 2}</text><text x="12" y="${x + 3.4}">${(i + 1) * 2}</text>`).join('')}</g>
    <path class="ss-lead" d="M17 17L58 74H214"/>`,
  reader: `
    <path class="ss-hair" d="M-190 0H-46M46 0H190M0 46V150M0 -150V-46"/>
    <path class="ss-post" fill="none" d="M-70 -46V-70H-46M70 -46V-70H46M-70 46V70H-46M70 46V70H46"/>
    <path class="ss-hair" d="${steps(70, 190, 20).map(x => tick(x, 3.4)).join('')}"/>
    <path class="ss-hair ss-dim" d="M-262 -150V-196H-216M262 -150V-196H216M-262 150V196H-216M262 150V196H216"/>`,
};

const glassSvg = (g: SabotGlass): string =>
  `<svg class="ss-ret ss-${g}" viewBox="-300 -300 600 600" fill="none" stroke="currentColor">${GLASS[g]}${RING}${POINT}</svg>`;

/** One dart as the clip shows it: case, petals, point. */
const PIP = '<svg class="ss-pip" viewBox="0 0 58 12"><path d="M1 1.5H30V10.5H1Z"/><path class="ss-petal" d="M31 2.6H39L42 4L46 1V11L42 8L39 9.4H31Z"/><path d="M47 4.6H51L57 6L51 7.4H47Z"/></svg>';

/** Which of its glasses is on, by the fitted mods. */
export function sabotGlass(fitted: { has(id: 'sabotLong' | 'sabotReader'): boolean } | null | undefined): SabotGlass {
  return fitted?.has('sabotReader') ? 'reader' : fitted?.has('sabotLong') ? 'long' : 'std';
}

/** Darts to put `e` down where the point is: his health over what a dart does there. Plates do not count, the dart ignores them. */
export function dartsFor(health: number, def: Pick<WeaponDef, 'damage' | 'headshotMult' | 'bossDamage'>, head: boolean, boss: boolean, mult = 1): number {
  const one = (boss && def.bossDamage ? def.bossDamage : def.damage) * (head ? def.headshotMult : 1) * mult;
  return Math.max(1, Math.ceil(health / Math.max(one, 1)));
}

interface Handles { reader?: { state: string; cover: number; lit: number }; readiness?: number; fitted?: ReadonlySet<never>; modifiers?: { damage: number } }

export class SabotScope {
  readonly el: HTMLElement;
  private readonly shown: Shown;
  private readonly pips: HTMLElement[] = [];
  private readonly spent: Flag[] = [];
  private readonly pipShown: Shown[] = [];
  private readonly range: Num;
  private readonly rangeShown: Shown;
  private readonly zoom: Label;
  private readonly name: Label;
  private readonly sheet: Shown;
  private readonly bar: HTMLElement;
  private readonly cost: Label;
  private readonly wall: Label;
  private readonly wallNote: Label;
  private readonly wallRow: Shown;
  private glass: SabotGlass | null = null;
  private clock = 0;
  private open = -1;
  private barAt = -1;
  private state = '';

  constructor(private readonly ctx: Ctx, private readonly settings: Settings) {
    const range = span('ss-big'), zoom = span('ss-small'), name = span('ss-name'), cost = span('ss-cost'), wall = span('ss-big'), note = span('ss-small');
    this.bar = div('ss-fill');
    const rangeRow = div('ss-range', range, span('ss-small', 'm'));
    const sheet = div('ss-sheet', name, div('ss-bar', this.bar), cost);
    const wallRow = div('ss-wall', note, wall);
    const clip = div('ss-clip');
    for (let i = 0; i < PIPS; i++) {
      const p = markup(PIP);
      this.pips.push(p);
      clip.append(p);
      this.spent.push(new Flag(p, 'spent'));
      this.pipShown.push(new Shown(p, 'block'));
    }
    this.el = div('sabot-scope',
      div('ss-tint'), div('ss-mask'), div('ss-rim'),
      markup(glassSvg('std')), markup(glassSvg('long')), markup(glassSvg('reader')),
      rangeRow, div('ss-zoom', zoom), sheet, wallRow, clip,
    );
    this.shown = new Shown(this.el, 'block');
    this.range = new Num(range);
    this.rangeShown = new Shown(rangeRow, 'flex');
    this.zoom = new Label(zoom);
    this.name = new Label(name);
    this.cost = new Label(cost);
    this.sheet = new Shown(sheet, 'flex');
    this.wall = new Label(wall);
    this.wallNote = new Label(note);
    this.wallRow = new Shown(wallRow, 'flex');
    this.shown.set(false);
  }

  hide(): void {
    this.shown.set(false);
    this.clock = 0;
  }

  update(s: HudState, dt: number): void {
    this.shown.set(true);
    const w = this.ctx.weapons as unknown as Handles;
    const glass = sabotGlass(w.fitted as never);
    if (glass !== this.glass) {
      this.glass = glass;
      this.el.dataset.glass = glass;
      this.clock = 0;
    }
    const size = Math.min(PIPS, glass && s.magSize ? s.magSize : WEAPONS.sabot.magSize);
    for (let i = 0; i < PIPS; i++) {
      this.pipShown[i]!.set(i < size);
      this.spent[i]!.set(i >= s.mag);
    }
    // The ring: 1 with the bolt back, 0 when it is home. Eased so it snaps shut.
    const ready = w.readiness ?? 1;
    const open = Math.round((1 - ready) ** 1.6 * 50) / 50;
    if (open !== this.open) {
      this.open = open;
      this.el.style.setProperty('--open', String(open));
    }
    this.clock -= dt;
    if (this.clock > 0) return;
    this.clock = RATE;
    this.read(glass, w);
  }

  private read(glass: SabotGlass, w: Handles): void {
    const c = this.ctx;
    const half = (deg: number) => Math.tan((deg * Math.PI) / 360);
    const fov = c.camera.fov;
    if (typeof fov === 'number') this.zoom.set(`${(half(this.settings.fov) / half(fov)).toFixed(1)}x`);
    const { eye, forward } = c.player;
    const wall = typeof c.physics.raycast === 'function' ? c.physics.raycast(eye, forward, 600) : null;
    const reach = wall ? wall.distance : 600;
    const man = c.enemies.raycast?.(eye, forward, glass === 'reader' ? 140 : reach) ?? null;
    const d = man ? man.distance : wall ? wall.distance : 0;
    this.rangeShown.set(d > 0);
    this.range.set(Math.round(d));

    this.sheet.set(glass === 'long' && man !== null);
    if (glass === 'long' && man) this.appraise(man.enemy, man.region === 'head', w);
    const r = w.reader;
    const state = glass === 'reader' && r ? r.state : '';
    if (state !== this.state) {
      this.state = state;
      this.el.dataset.wall = state;
    }
    this.wallRow.set(state === 'through' || state === 'stops' || state === 'open');
    if (r && state) {
      this.wallNote.set(state === 'through' ? 'goes through' : state === 'stops' ? 'too much wall' : 'in the open');
      this.wall.set(state === 'through' ? `${r.cover.toFixed(1)} m` : '');
    }
  }

  private appraise(e: EnemyInstance, head: boolean, w: Handles): void {
    const def = moddedDef('sabot', (w.fitted ?? new Set()) as never);
    this.name.set(e.displayName ?? ENEMY_NAMES[e.id] ?? 'Hostile');
    const n = dartsFor(e.health, def, head, e.isBoss, w.modifiers?.damage ?? 1);
    this.cost.set(n === 1 ? '1 dart' : `${n} darts`);
    const at = Math.round(Math.min(1, Math.max(0, e.health / Math.max(e.maxHealth, 1))) * 50) / 50;
    if (at !== this.barAt) {
      this.barAt = at;
      this.bar.style.transform = `scaleX(${at})`;
    }
  }
}
