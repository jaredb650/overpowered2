/**
 * The AUGER's telescope picture (mod `augerScope`; owner, 2026-12-31: "the scopes are shitty"): a tank gunner's glass, in a 600-unit box
 * over the eyepiece (`Scope` in overlays.ts hands over while the AUGER is up).
 *
 * - The aim is the point of the big wedge in the middle; small wedges and ticks either side for a man walking.
 * - Round the edge a range dial. It turns until the distance to whatever the point is on stands under the pointer at the top.
 * - The lit wedge splits open with the shot and closes as the bolt goes home: shut, the next round is ready.
 * - The rounds left stand low on the right as they lie in the tray, their noses in the load's colour; spent ones are outlines.
 * - The fuze director's glass (mod `augerDirector`, 4x) is the same with a circle for the wedge and a count of the men the blast would take.
 */
import type { Ctx } from '../../core/contracts';
import { Flag, Label, Num, Shown, div, markup, span } from '../dom';
import type { Settings } from '../settings';
import type { HudState } from '../state';

const RATE = 1 / 12;
/** Rounds in a row of the tray, and rows (the two-deck tray has both). */
const ROW = 10;
const ROUNDS = 20;
/** The load by its mod, for the colour of the noses. */
const LOADS = ['Tungsten', 'Scab', 'Heavy', 'Near', 'Fire', 'Late'] as const;
/** The dial: metres it reads to, and degrees a metre. */
export const DIAL_MAX = 200;
export const DIAL_DEG = 1.5;
/** How far the dial is turned to bring `metres` under the pointer. Nothing in reach stands at the stop. */
export const dialTurn = (metres: number): number => -DIAL_DEG * Math.min(DIAL_MAX, Math.max(0, metres));

const every = (to: number, by: number): number[] => Array.from({ length: Math.floor(to / by) + 1 }, (_, i) => i * by);
const wedge = (x: number, w: number, h: number): string => `M${x} 0L${x - w} ${h}H${x + w}Z`;

const DIAL = `<g class="as-dial">
  <circle r="262"/>
  ${every(DIAL_MAX, 5).map(m => `<path transform="rotate(${m * DIAL_DEG})" d="M0 -262V${m % 20 === 0 ? -276 : m % 10 === 0 ? -271 : -267}"/>`).join('')}
  <g class="as-num" stroke="none">${every(DIAL_MAX, 20).map(m => `<text transform="rotate(${m * DIAL_DEG})" y="-280">${m}</text>`).join('')}</g>
</g>`;

const SIDE = [58, 116, 174];
const RETICLE = `<svg class="as-ret" viewBox="-300 -300 600 600" fill="none" stroke="currentColor">
  ${DIAL}
  <path class="as-lit" stroke="none" d="M0 -258L-6.5 -246H6.5Z"/>
  <path class="as-post" stroke="none" d="M-256 -4L-204 -1.2V1.2L-256 4ZM256 -4L204 -1.2V1.2L256 4ZM-4 256L-1.2 150H1.2L4 256Z"/>
  <path class="as-fine" d="${SIDE.map(x => wedge(x, 6, 11) + wedge(-x, 6, 11)).join('')}"/>
  <path class="as-fine" d="${[29, 87, 145].map(x => `M${x} 0V6M${-x} 0V6`).join('')}M0 58V150M-5 88H5M-5 118H5"/>
  <g class="as-num" stroke="none">${SIDE.map((x, i) => `<text x="${x}" y="23">${(i + 1) * 4}</text><text x="${-x}" y="23">${(i + 1) * 4}</text>`).join('')}</g>
  <path class="as-wedge as-left" d="M-0.9 1.6L-19 33H-6"/>
  <path class="as-wedge as-right" d="M0.9 1.6L19 33H6"/>
  <g class="as-ring">${[45, 135, 225, 315].map(a => `<path transform="rotate(${a})" d="M-26 -38A46 46 0 0 1 26 -38"/>`).join('')}</g>
  <circle class="as-lit" r="1.5" stroke="none"/>
</svg>`;

/** One round standing on its base: case, band, shot. */
const SHELL = '<svg class="as-shell" viewBox="0 0 12 40"><path d="M1 38.5H11V36H10.2V19L8.8 15H3.2L1.8 19V36H1Z"/><path class="as-nose" d="M3.2 14V9Q3.6 4 6 1Q8.4 4 8.8 9V14Z"/></svg>';

interface Handles { readiness?: number; fitted?: { has(id: string): boolean }; director?: { on: boolean; men: number } }

export class AugerScope {
  readonly el: HTMLElement;
  private readonly shown: Shown;
  private readonly spent: Flag[] = [];
  private readonly lower: Shown;
  private readonly count: Label;
  private readonly countShown: Shown;
  private readonly director: Flag;
  private readonly range: Num;
  private readonly rangeShown: Shown;
  private readonly zoom: Label;
  private clock = 0;
  private open = -1;
  private turn = 1;
  private load = '-';

  constructor(private readonly ctx: Ctx, private readonly settings: Settings) {
    const range = span('ss-big'), zoom = span('ss-small');
    const rangeRow = div('as-range', range, span('ss-small', 'm'));
    const rows = [div('as-row'), div('as-row')];
    const tray = div('as-tray', ...rows);
    const men = span('as-men');
    const menRow = div('as-count', men);
    for (let i = 0; i < ROUNDS; i++) {
      const p = markup(SHELL);
      rows[Math.floor(i / ROW)]!.append(p);
      this.spent.push(new Flag(p, 'spent'));
    }
    this.el = div('auger-scope', div('ss-mask'), div('ss-rim'), markup(RETICLE), rangeRow, div('as-zoom', zoom), menRow, tray);
    this.lower = new Shown(rows[1]!, 'flex');
    this.count = new Label(men);
    this.countShown = new Shown(menRow, 'block');
    this.director = new Flag(this.el, 'director');
    this.shown = new Shown(this.el, 'block');
    this.range = new Num(range);
    this.rangeShown = new Shown(rangeRow, 'flex');
    this.zoom = new Label(zoom);
    this.shown.set(false);
  }

  hide(): void {
    this.shown.set(false);
    this.clock = 0;
  }

  update(s: HudState, dt: number): void {
    this.shown.set(true);
    const w = this.ctx.weapons as unknown as Handles;
    for (let i = 0; i < ROUNDS; i++) this.spent[i]!.set(i >= s.mag);
    const open = Math.round((1 - (w.readiness ?? 1)) ** 1.6 * 50) / 50;
    if (open !== this.open) {
      this.open = open;
      this.el.style.setProperty('--open', String(open));
    }
    this.lower.set(s.magSize > ROW);
    this.clock -= dt;
    if (this.clock > 0) return;
    this.clock = RATE;
    const load = LOADS.find(l => w.fitted?.has(`auger${l}`))?.toLowerCase() ?? '';
    const eye = w.director;
    const on = eye?.on === true;
    this.director.set(on);
    this.countShown.set(on && eye!.men > 0);
    if (on) this.count.set(eye!.men === 1 ? '1 in the blast' : `${eye!.men} in the blast`);
    if (load !== this.load) {
      this.load = load;
      this.el.dataset.load = load;
    }
    const c = this.ctx;
    const half = (deg: number) => Math.tan((deg * Math.PI) / 360);
    const fov = c.camera.fov;
    if (typeof fov === 'number') this.zoom.set(`${(half(this.settings.fov) / half(fov)).toFixed(1)}x`);
    const { eye: from, forward } = c.player;
    const wall = typeof c.physics.raycast === 'function' ? c.physics.raycast(from, forward, 600) : null;
    const reach = wall ? wall.distance : 600;
    const man = c.enemies.raycast?.(from, forward, reach) ?? null;
    const d = man ? man.distance : wall ? wall.distance : 0;
    this.rangeShown.set(d > 0);
    this.range.set(Math.round(d));
    // In half metres, so a still aim writes nothing.
    const turn = dialTurn(Math.round((d > 0 ? d : DIAL_MAX) * 2) / 2);
    if (turn !== this.turn) {
      this.turn = turn;
      this.el.style.setProperty('--turn', `${turn}deg`);
    }
  }
}
