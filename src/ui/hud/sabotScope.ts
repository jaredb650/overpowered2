/**
 * The Sabot's scope pictures, in place of the plain port the other scoped guns share (`Scope` in overlays.ts hands over while the Sabot is
 * up). Second version, 2026-12-31 (owner: "the scopes have like big dots and you can't really make precise shots ... the AWL has a really
 * fine scope"). Every line is one pixel at any size, the aim is one pixel and a half in an open gap, and nothing glows over it:
 *
 * - As issued, 8x: a hair cross that thickens only at the rim, a tick every ten units.
 * - The analyser (`sabotLong`, 12, 24 and 40x on the wheel): a finer cross with a numbered ladder in a graduated bezel. It boxes the man under
 *   the point and says what he is, how far, what he moves at and how many darts he takes to the head and to the body; it numbers every man
 *   behind him the same dart goes through; and it marks the weak points of tanks and helicopters.
 * - The wall reader (`sabotReader`): a square amber picture with every man in it lit.
 *
 * On all three the four hairs jump apart with the shot and close as the bolt goes home: shut, the next dart is ready.
 * `SeekLine` draws where a seeking dart will go (weapons/seeker.ts), through any of them or over the open sight.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import type { EnemyInstance } from '../../core/gameplay';
import { WEAPONS } from '../../weapons/data';
import { routePoint, type Route } from '../../weapons/seeker';
import type { AnalyserView, ReaderView } from '../../weapons/sabotFire';
import { Flag, Label, Num, Shown, div, markup, span } from '../dom';
import { ENEMY_NAMES } from '../data';
import type { Settings } from '../settings';
import type { HudState } from '../state';

export type SabotGlass = 'std' | 'long' | 'reader';
const RATE = 1 / 12;
/** Most darts a clip holds (`sabotMag`). */
const PIPS = 9;
/** Men boxed at once: the one aimed at and those behind him. */
const BOXES = 6;
const DIAMONDS = 8;

const steps = (from: number, to: number, by: number): number[] => Array.from({ length: Math.floor((to - from) / by + 1e-6) + 1 }, (_, i) => from + i * by);

/** One arm of the cross, drawn to the right and turned: hair from `gap` out, thick from `thick` to the rim, ticks. Slides out with the shot. */
function arm(turn: number, gap: number, thick: number, ticks: readonly number[], long: (x: number) => number): string {
  return `<g transform="rotate(${turn})"><g class="ss-arm"><path class="ss-hair" d="M${gap} 0H${thick}${ticks.map(x => `M${x} ${-long(x)}V${long(x)}`).join('')}"/><path class="ss-post" d="M${thick} 0H300"/></g></g>`;
}
const cross = (gap: number, thick: number, ticks: readonly number[], long: (x: number) => number): string => [0, 90, 180, 270].map(a => arm(a, gap, thick, ticks, long)).join('');

const bezel = `<path class="ss-hair ss-dim" d="${steps(0, 357, 3).map(a => {
  const r = (a * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), l = a % 45 === 0 ? 14 : a % 15 === 0 ? 9 : 5;
  return `M${(c * 284).toFixed(1)} ${(s * 284).toFixed(1)}L${(c * (284 - l)).toFixed(1)} ${(s * (284 - l)).toFixed(1)}`;
}).join('')}"/>`;

const GLASS: Record<SabotGlass, string> = {
  std: `${cross(5, 215, steps(30, 200, 10), x => (x % 50 === 0 ? 4.5 : 2))}<circle class="ss-point" r="0.8"/>`,
  long: `${bezel}${cross(3.5, 236, steps(16, 224, 8), x => ((x - 16) % 40 === 0 ? 4.2 : 1.6))}
    <g class="ss-num">${[56, 96, 136, 176, 216].map((x, i) => `<text x="${x}" y="-8">${i + 1}</text><text x="${-x}" y="-8">${i + 1}</text><text x="9" y="${x + 2.6}">${i + 1}</text>`).join('')}</g>
    <circle class="ss-point" r="0.6"/>`,
  reader: `${cross(5, 150, steps(30, 140, 10), x => (x % 50 === 0 ? 4 : 1.8))}<path class="ss-hair ss-dim" d="M-262 -150V-196H-216M262 -150V-196H216M-262 150V196H-216M262 150V196H216"/><circle class="ss-point" r="0.8"/>`,
};

const glassSvg = (g: SabotGlass): string => `<svg class="ss-ret ss-${g}" viewBox="-300 -300 600 600" fill="none" stroke="currentColor">${GLASS[g]}</svg>`;

/** One dart as the clip shows it: case, petals, point. */
const PIP = '<svg class="ss-pip" viewBox="0 0 58 12"><path d="M1 1.5H30V10.5H1Z"/><path class="ss-petal" d="M31 2.6H39L42 4L46 1V11L42 8L39 9.4H31Z"/><path d="M47 4.6H51L57 6L51 7.4H47Z"/></svg>';

/** Which of its glasses is on, by the fitted mods. */
export function sabotGlass(fitted: { has(id: 'sabotLong' | 'sabotReader'): boolean } | null | undefined): SabotGlass {
  return fitted?.has('sabotReader') ? 'reader' : fitted?.has('sabotLong') ? 'long' : 'std';
}

interface Handles { reader?: ReaderView; analysis?: AnalyserView; seekLine?: Route; readiness?: number; fitted?: ReadonlySet<never> }

const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _way = new THREE.Vector3();

/** Page pixels of a point in the world, into `out.x` and `out.y`; false behind the camera. */
function onScreen(ctx: Ctx, p: THREE.Vector3, out: THREE.Vector3): boolean {
  out.copy(p).project(ctx.render.camera);
  const seen = out.z > -1 && out.z < 1;
  out.x = (out.x * 0.5 + 0.5) * innerWidth;
  out.y = (0.5 - out.y * 0.5) * innerHeight;
  return seen;
}

/** A thing that follows something in the world: moved by its transform alone. */
class Mark {
  private readonly shown: Shown;
  private last = '';
  constructor(readonly el: HTMLElement) {
    this.shown = new Shown(el, 'block');
    this.shown.set(false);
  }
  hide(): void { this.shown.set(false); }
  place(x: number, y: number, w = 0, h = 0): void {
    this.shown.set(true);
    const t = `${Math.round(x)}px,${Math.round(y)}px`;
    if (t !== this.last) {
      this.last = t;
      this.el.style.transform = `translate3d(${t},0)`;
    }
    if (w > 0) {
      this.el.style.width = `${Math.round(w)}px`;
      this.el.style.height = `${Math.round(h)}px`;
    }
  }
}

export class SabotScope {
  readonly el: HTMLElement;
  private readonly shown: Shown;
  private readonly spent: Flag[] = [];
  private readonly pipShown: Shown[] = [];
  private readonly range: Num;
  private readonly rangeShown: Shown;
  private readonly zoom: Label;
  private readonly name: Label;
  private readonly sheet: Shown;
  private readonly bar: HTMLElement;
  private readonly rows: Label[];
  private readonly inLine: Label;
  private readonly wall: Label;
  private readonly wallNote: Label;
  private readonly wallRow: Shown;
  private readonly boxes: { mark: Mark; n: Label }[] = [];
  private readonly weak: { mark: Mark; n: Label }[] = [];
  private readonly head: Mark;
  private glass: SabotGlass | null = null;
  private clock = 0;
  private open = -1;
  private barAt = -1;
  private state = '';

  constructor(private readonly ctx: Ctx, private readonly settings: Settings) {
    const range = span('ss-big'), zoom = span('ss-small'), name = span('ss-name'), wall = span('ss-big'), note = span('ss-small'), line = span('ss-line');
    this.bar = div('ss-fill');
    const rangeRow = div('ss-range', range, span('ss-small', 'm'));
    const rows = ['head', 'body', 'cover', 'speed'].map(k => ({ k, v: span('ss-v') }));
    const sheet = div('ss-sheet', name, div('ss-bar', this.bar), ...rows.map(r => div('ss-row', span('ss-k', r.k), r.v)), line);
    const wallRow = div('ss-wall', note, wall);
    const clip = div('ss-clip');
    for (let i = 0; i < PIPS; i++) {
      const p = markup(PIP);
      clip.append(p);
      this.spent.push(new Flag(p, 'spent'));
      this.pipShown.push(new Shown(p, 'block'));
    }
    const marks = div('ss-marks');
    for (let i = 0; i < BOXES; i++) {
      const n = span('ss-n');
      const el = div(i === 0 ? 'ss-box ss-first' : 'ss-box', n);
      marks.append(el);
      this.boxes.push({ mark: new Mark(el), n: new Label(n) });
    }
    for (let i = 0; i < DIAMONDS; i++) {
      const n = span('ss-n');
      const el = div('ss-weak', markup('<svg viewBox="-10 -10 20 20"><path d="M0 -8L8 0L0 8L-8 0Z"/><path d="M0 -2V2M-2 0H2"/></svg>'), n);
      marks.append(el);
      this.weak.push({ mark: new Mark(el), n: new Label(n) });
    }
    const head = div('ss-head');
    marks.append(head);
    this.head = new Mark(head);
    this.el = div('sabot-scope',
      div('ss-tint'), marks, div('ss-mask'), div('ss-rim'),
      markup(glassSvg('std')), markup(glassSvg('long')), markup(glassSvg('reader')),
      rangeRow, div('ss-zoom', zoom), sheet, wallRow, clip,
    );
    this.shown = new Shown(this.el, 'block');
    this.range = new Num(range);
    this.rangeShown = new Shown(rangeRow, 'flex');
    this.zoom = new Label(zoom);
    this.name = new Label(name);
    this.rows = rows.map(r => new Label(r.v));
    this.inLine = new Label(line);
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
    const size = Math.min(PIPS, s.magSize || WEAPONS.sabot.magSize);
    for (let i = 0; i < PIPS; i++) {
      this.pipShown[i]!.set(i < size);
      this.spent[i]!.set(i >= s.mag);
    }
    // The hairs: 1 with the bolt back, 0 when it is home. Eased so they snap shut.
    const open = Math.round((1 - (w.readiness ?? 1)) ** 1.6 * 50) / 50;
    if (open !== this.open) {
      this.open = open;
      this.el.style.setProperty('--open', String(open));
    }
    this.follow(glass === 'long' ? w.analysis : undefined);
    this.clock -= dt;
    if (this.clock > 0) return;
    this.clock = RATE;
    this.read(glass, w);
  }

  /** The boxes and marks: every frame, so they sit on men who walk. */
  private follow(a: AnalyserView | undefined): void {
    for (let i = 0; i < BOXES; i++) {
      const box = this.boxes[i]!;
      const e = a && i < a.line ? a.men[i] : null;
      if (!e?.alive || !this.box(e, box.mark)) { box.mark.hide(); continue; }
      box.n.set(i === 0 ? '' : String(i + 1));
    }
    const first = a?.man;
    if (first?.alive && this.headOf(first, _q) && onScreen(this.ctx, _q, _p)) this.head.place(_p.x, _p.y);
    else this.head.hide();
    for (let i = 0; i < DIAMONDS; i++) {
      const m = this.weak[i]!;
      const w = a && i < a.weak ? a.points[i]! : null;
      if (!w || !onScreen(this.ctx, w.position, _p)) { m.mark.hide(); continue; }
      m.mark.place(_p.x, _p.y);
      m.n.set(`${w.label}, ${w.darts === 1 ? '1 dart' : `${w.darts} darts`}`);
    }
  }

  private headOf(e: EnemyInstance, out: THREE.Vector3): boolean {
    const of = (this.ctx.combat as { headOf?: (e: EnemyInstance, out: THREE.Vector3) => THREE.Vector3 } | undefined)?.headOf;
    if (!of) return false;
    of.call(this.ctx.combat, e, out);
    return true;
  }

  private box(e: EnemyInstance, mark: Mark): boolean {
    if (!this.headOf(e, _q)) return false;
    _q.y += 0.2;
    if (!onScreen(this.ctx, _q, _p)) return false;
    const x = _p.x, top = _p.y;
    _q.copy(e.position);
    if (!onScreen(this.ctx, _q, _p)) return false;
    const h = Math.max(_p.y - top, 6), w = h * 0.42;
    mark.place((x + _p.x) / 2 - w / 2, top, w, h);
    return true;
  }

  private read(glass: SabotGlass, w: Handles): void {
    const c = this.ctx;
    const half = (deg: number) => Math.tan((deg * Math.PI) / 360);
    const fov = c.camera.fov;
    if (typeof fov === 'number') this.zoom.set(`${(half(this.settings.fov) / half(fov)).toFixed(1)}x`);
    const a = glass === 'long' ? w.analysis : undefined;
    let d = a?.range ?? 0;
    if (!a) {
      const { eye, forward } = c.player;
      const wall = typeof c.physics.raycast === 'function' ? c.physics.raycast(eye, forward, 600) : null;
      const man = c.enemies.raycast?.(eye, forward, glass === 'reader' ? 140 : wall ? wall.distance : 600) ?? null;
      d = man ? man.distance : wall ? wall.distance : 0;
    }
    this.rangeShown.set(d > 0);
    this.range.set(Math.round(d));
    this.sheet.set(!!a && (a.man !== null || a.machine !== null));
    if (a) this.analyse(a);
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

  private analyse(a: AnalyserView): void {
    const e = a.man, m = a.machine;
    const darts = (n: number): string => (n === 1 ? '1 dart' : `${n} darts`);
    this.name.set(e ? e.displayName ?? ENEMY_NAMES[e.id] ?? 'Hostile' : m?.name ?? '');
    this.el.classList.toggle('on-head', a.onHead);
    this.el.classList.toggle('on-machine', !e && m !== null);
    if (e) {
      this.rows[0]!.set(darts(a.head));
      this.rows[1]!.set(darts(a.body));
      this.rows[2]!.set(a.cover > 0 ? `${a.cover.toFixed(1)} m` : 'none');
      this.rows[3]!.set(a.speed < 0.2 ? 'still' : `${a.speed.toFixed(1)} m/s`);
    }
    this.inLine.set(!e ? (m?.armoured ? 'aim for a mark' : '') : a.line > 1 ? `${a.line} in line` : '');
    const health = e ? e.health / Math.max(e.maxHealth, 1) : m ? m.health / Math.max(m.maxHealth, 1) : 0;
    const at = Math.round(Math.min(1, Math.max(0, health)) * 50) / 50;
    if (at !== this.barAt) {
      this.barAt = at;
      this.bar.style.transform = `scaleX(${at})`;
    }
  }
}

/** Pieces to a bend, and how far past the last head the line is drawn, metres. */
const BEND = 10;
const PAST = 1.6;

/** Where the seeking dart will go: one hair through every head on its way, each head ticked with its number. Over the glass or the open sight. */
export class SeekLine {
  readonly el: HTMLElement;
  private readonly shown: Shown;
  private readonly path: SVGPathElement;
  private readonly heads: { mark: Mark; n: Label }[] = [];

  constructor(private readonly ctx: Ctx) {
    const svg = markup<SVGSVGElement>('<svg class="sk-svg"><path class="sk-back"/><path class="sk-line"/></svg>');
    this.path = svg.querySelector('.sk-line')!;
    this.back = svg.querySelector('.sk-back')!;
    this.el = div('seek-line', svg as unknown as HTMLElement);
    for (let i = 0; i < 6; i++) {
      const n = span('sk-n');
      const el = div('sk-head', n);
      this.el.append(el);
      this.heads.push({ mark: new Mark(el), n: new Label(n) });
    }
    this.shown = new Shown(this.el, 'block');
    this.shown.set(false);
  }

  private readonly back: SVGPathElement;

  update(): void {
    const r = (this.ctx.weapons as unknown as Handles | undefined)?.seekLine;
    const on = !!r && r.count > 0;
    this.shown.set(on);
    if (!on) return;
    let d = '';
    let pen = 'M';
    for (let i = 0; i < r.count; i++) {
      const last = i === r.count - 1;
      for (let k = 0; k <= (last ? 1 : BEND); k++) {
        routePoint(r, i, last ? k * PAST : k / BEND, _q, _way);
        if (!onScreen(this.ctx, _q, _p)) { pen = 'M'; continue; }
        d += `${pen}${_p.x.toFixed(1)} ${_p.y.toFixed(1)}`;
        pen = 'L';
      }
    }
    this.path.setAttribute('d', d);
    this.back.setAttribute('d', d);
    for (let i = 0; i < this.heads.length; i++) {
      const h = this.heads[i]!;
      if (i >= r.count || !onScreen(this.ctx, r.at[i]!, _p)) { h.mark.hide(); continue; }
      h.mark.place(_p.x, _p.y);
      h.n.set(r.count > 1 ? String(i + 1) : '');
    }
  }
}
