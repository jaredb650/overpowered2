import type { Action, InputSystem } from '../core/contracts';
import { clamp } from '../core/math';
import { BLACK_SECONDS, DISPLAY_SECONDS, ONLINE } from '../frame/ignition';
import type { FrameHullHud } from '../frame/parts';
import { div, Flag } from '../ui/dom';

const ACTIONS: Action[] = ['jump', 'slide', 'dash', 'sonar', 'melee', 'streak', 'callinWarthog', 'reload', 'interact', 'vehicleVision'];

/** Shared aim point, separate pilot and chase layouts. In chase view there is no boot overlay. */
export class FrameConsole {
  private readonly display = div('fc-display');
  private lastDisplay = -1;
  private readonly sweep = div('fc-sweep', div('fc-wing'), div('fc-wing'));
  private readonly external: Flag;
  private readonly keys: { action: Action; bit: number }[] = [];
  private lastAlignment = -1;
  hint = '';
  pressed = 0;

  constructor(host: HTMLElement) {
    this.external = new Flag(host, 'frame-chase');
    this.hide();
    host.append(this.sweep, this.display);
  }

  hide(): void {
    this.display.hidden = this.sweep.hidden = true;
    this.lastDisplay = this.lastAlignment = -1;
  }

  private picture(progress: number): void {
    if (progress === this.lastDisplay) return;
    this.lastDisplay = progress;
    this.display.hidden = progress >= 1;
    if (this.display.hidden) return;
    // Reveal the unlit cab once, before the window strikes.
    this.display.style.opacity = String(clamp((BLACK_SECONDS - progress * DISPLAY_SECONDS) / .06));
  }

  /** The bit positions correspond to the labels on the physical control strip. */
  controls(text: string, input: InputSystem): void {
    this.hint = text;
    this.keys.length = 0;
    let bit = 1;
    for (const prompt of text.split(' // ')) {
      const entry = prompt.startsWith('HOLD ') ? prompt.slice(5) : prompt;
      const action = ACTIONS.find(a => entry.startsWith(input.labelFor(a) + ' '));
      if (action) this.keys.push({ action, bit });
      bit <<= 1;
    }
  }

  update(h: FrameHullHud, input: InputSystem): void {
    this.external.set(!!h.external);
    this.picture(h.external ? 1 : h.display ?? 1);
    this.pressed = 0;
    if (!h.external) {
      for (const key of this.keys) if (input.isDown(key.action)) this.pressed |= key.bit;
    }
    const align = h.external ? 1 : clamp((h.boot - 0.54) / (ONLINE - 0.54));
    if (this.lastAlignment === align) return;
    this.lastAlignment = align;
    this.sweep.hidden = align === 0 || align === 1;
    if (this.sweep.hidden) return;
    this.sweep.style.opacity = String(Math.min(1, align * 6, (1 - align) * 10));
    this.sweep.style.transform = `scale(${1 + 8 * (1 - align) ** 2},${1 + 4 * (1 - align) ** 2})`;
  }
}
