import type { Action, InputSystem } from '../core/contracts';
import { clamp } from '../core/math';
import { CIRCUITS, ONLINE } from '../frame/ignition';
import type { FrameHullHud } from '../frame/parts';
import { div, Flag, Label, markup, Meter, Num, span } from '../ui/dom';

/** The outer shells have no layout outside a Frame. The live readouts belong to GunnerHud,
 * so a seat change reuses the same rows, meters and binding labels. */
function instrument(side: string, title: string, ...contents: HTMLElement[]): HTMLElement {
  return div('fc-unit ' + side,
    div('fc-rail', span('fc-fastener'), span('fc-id', title), span('fc-vents'), span('fc-fastener')),
    div('fc-glass', ...contents),
  );
}

function dial(): HTMLElement {
  const ticks = Array.from({ length: 31 }, (_, i) =>
    `<path d="M50 7v${i % 5 ? 4 : 9}" transform="rotate(${i * 8 - 120} 50 50)"/>`).join('');
  return markup(`<svg class="fc-dial" viewBox="0 0 100 88" aria-hidden="true">
    <path d="M10 73a46 46 0 1 1 80 0" stroke="#56716a" fill="none"/>
    <g stroke="currentColor" stroke-width="1.8">${ticks}</g>
    <path d="M12 72a44 44 0 0 1 -6 -22" stroke="#ff9865" stroke-width="5" fill="none"/>
    <path class="fc-needle" fill="#ffbc58" d="M50 4l-3 14h6z"/>
  </svg>`);
}

export class FrameConsole {
  readonly weapons: HTMLElement;
  readonly systems: HTMLElement;
  private readonly bank = CIRCUITS.map(c =>
    div('fc-switch', span('fc-lamp'), span('fc-socket', span('fc-lever')), span('fc-code', c.name)));
  private readonly message = new Label(span('fc-message'));
  private readonly test = div('fc-test-fill');
  private readonly progress = new Meter(this.test);
  private readonly command = div('fc-command');
  private readonly starter = div('fc-starter');
  private readonly sweep = div('fc-sweep', div('fc-wing'), div('fc-wing'));
  private readonly gauge = dial();
  private readonly needle = this.gauge.querySelector<SVGElement>('.fc-needle')!;
  private readonly fuel = new Num(span('fc-fuel'));
  private readonly keys: { action: Action; lamp: Flag }[] = [];
  private readonly external: Flag;
  private readonly compact: Flag;
  readonly deck: HTMLElement;
  private lastBoot = -1;
  private lastFuel = -1;

  constructor(spin: HTMLElement, arms: HTMLElement, hull: HTMLElement, drive: HTMLElement, read: HTMLElement) {
    this.compact = new Flag(arms, 'compact');
    this.weapons = instrument('fc-weapons', '01   /   FIRE CONTROL', arms, spin);
    this.systems = instrument('fc-systems', '02   /   CHASSIS',
      div('fc-main', hull, div('fc-reserve', this.gauge, this.fuel.el, span('fc-legend', 'RESERVE'))), drive, read);
    this.starter.append(
      div('fc-diagnostics', this.message.el, div('fc-test', this.test)),
      div('fc-bank', span('fc-stripes'), ...this.bank, span('fc-stripes')),
    );
    this.deck = div('fc-deck', this.sweep, div('fc-base', this.starter, this.command));
    this.external = new Flag(this.deck, 'external');
  }

  /** Only rebuilt on a change of bindings, view or available actions. */
  controls(text: string, input: InputSystem): void {
    this.command.replaceChildren();
    this.keys.length = 0;
    const actions: Action[] = ['jump', 'slide', 'dash', 'sonar', 'melee', 'streak', 'callinWarthog', 'reload', 'interact', 'vehicleVision'];
    for (const prompt of text.split(' // ')) {
      const hold = prompt.startsWith('HOLD ');
      const entry = hold ? prompt.slice(5) : prompt;
      if (entry === 'DRIVE CRUSH' || entry === 'TRACKS') {
        this.command.append(span('fc-control', entry));
        continue;
      }
      const action = actions.find(a => entry.startsWith(input.labelFor(a) + ' '));
      const key = action ? input.labelFor(action) : entry.split(' ')[0]!;
      const cap = span('fc-key', key);
      this.command.append(span('fc-control', cap, (hold ? 'HOLD ' : '') + entry.slice(key.length + 1)));
      if (action) this.keys.push({ action, lamp: new Flag(cap, 'lit') });
    }
  }

  update(h: FrameHullHud, weapons: number, input: InputSystem): void {
    for (const key of this.keys) key.lamp.set(input.isDown(key.action));
    this.compact.set(weapons > 4);
    this.external.set(!!h.external);
    const t = h.boot;
    // Sweep the pointer through both stops on power-up. The number always reports real fuel.
    const reserve = Math.round((h.reserve ?? 0) * 100);
    this.fuel.set(reserve);
    const sweep = t < 0.41 ? 100 * clamp((t - 0.12) / 0.29)
      : 100 + (reserve - 100) * clamp((t - 0.41) / 0.14);
    const fuel = t >= 0.55 ? reserve : Math.round(sweep);
    if (fuel !== this.lastFuel) {
      this.lastFuel = fuel;
      this.needle.setAttribute('transform', `rotate(${fuel * 2.4 - 120} 50 50)`);
    }
    if (this.lastBoot === t) return;
    this.lastBoot = t;
    this.starter.hidden = this.sweep.hidden = t >= 1;
    // Drive every stage from simulation time so pausing freezes switches, glass and optics together.
    powerOn(this.systems, t - 0.07);
    powerOn(this.weapons, t - 0.17);
    if (t >= 1) return;
    let status = 'HATCH INTERLOCK';
    for (let i = 0; i < CIRCUITS.length; i++) {
      const circuit = CIRCUITS[i]!;
      const lever = this.bank[i]!;
      const on = t >= circuit.at;
      if (on) status = circuit.status;
      lever.classList.toggle('lit', on);
      lever.style.setProperty('--throw', String(clamp((t - circuit.at + 0.035) / 0.05)));
    }
    this.message.set(t >= ONLINE ? 'DISTRAINT 4   /   ONLINE' : status);
    this.starter.classList.toggle('online', t >= ONLINE);
    this.progress.set(t / ONLINE);
    this.starter.style.transform = `translateY(${100 * clamp((t - 0.91) / 0.09) ** 2}%)`;
    const align = clamp((t - 0.54) / (ONLINE - 0.54));
    this.sweep.style.opacity = String(Math.min(1, align * 6, (1 - align) * 10));
    this.sweep.style.transform = `scale(${1 + 8 * (1 - align) ** 2},${1 + 4 * (1 - align) ** 2})`;
  }
}

function powerOn(unit: HTMLElement, elapsed: number): void {
  unit.style.setProperty('--power', String(clamp(elapsed / 0.13)));
  unit.style.setProperty('--scan', clamp(elapsed / 0.43) * 110 + '%');
}
