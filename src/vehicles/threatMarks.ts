/**
 * The Frame pilot's lock and missile marks (frame/threats.ts): a bracket on the attacker or the missile while it is in the
 * picture, a chevron on a ring round the sight while it is not. Amber is a lock; red, with metres, is a missile in the air.
 */
import type * as THREE from 'three';
import { bearingOf, MAX_THREATS, type Bearing, type FrameThreats } from '../frame/threats';
import { Flag, Label, Shown, div, markup, span } from '../ui/dom';

/** The ring's radius, in window heights: outside everything the sight shows (frameSight.ts). */
const RING = 0.34;
const _b: Bearing = { onScreen: false, x: 0, y: 0 };

class Slot {
  private readonly svg = markup<SVGElement>(
    '<svg viewBox="-24 -24 48 48" aria-hidden="true">'
    + '<path class="ft-lock" d="M-9-19L0-28 9-19M19-9L28 0 19 9M9 19L0 28-9 19M-19 9L-28 0-19-9"/>'
    + '<path class="ft-msl" d="M0-20L20 0 0 20-20 0Z M0-7L7 0 0 7-7 0Z"/>'
    + '<path class="ft-arrow" d="M-15 8L0-9 15 8"/>'
    + '<path class="ft-dart" d="M-17 6L0-15 17 6 0-1Z M-15 18L0 7 15 18"/></svg>');
  private readonly text = span('ft-text');
  readonly el = div('ft-mark', this.svg, this.text);
  private readonly shown = new Shown(this.el, 'block');
  private readonly missile = new Flag(this.el, 'missile');
  private readonly off = new Flag(this.el, 'off');
  private readonly label = new Label(this.text);
  private x = NaN;
  private y = NaN;
  private turn = NaN;
  private metres = NaN;

  hide(): void {
    this.shown.set(false);
  }

  place(px: number, py: number, turn: number, off: boolean, missile: boolean, distance: number): void {
    this.shown.set(true);
    this.off.set(off);
    this.missile.set(missile);
    const x = Math.round(px), y = Math.round(py), metres = missile ? Math.round(distance) : -1;
    if (x !== this.x || y !== this.y) {
      this.x = x;
      this.y = y;
      this.el.style.transform = `translate3d(${x}px,${y}px,0)`;
    }
    if (turn !== this.turn) {
      this.turn = turn;
      this.svg.style.transform = turn ? `rotate(${turn}deg)` : '';
    }
    if (metres !== this.metres) {
      this.metres = metres;
      this.label.set(missile ? `${metres} M` : 'LOCK');
    }
  }
}

export class ThreatMarks {
  readonly el = div('ft');
  private readonly slots = Array.from({ length: MAX_THREATS }, () => new Slot());

  constructor() {
    // Hidden with the other markers, and by the cab's blackout as it starts up (frameConsole.css).
    this.el.dataset.hudPart = 'markers';
    for (const s of this.slots) {
      s.hide();
      this.el.append(s.el);
    }
  }

  update(threats: FrameThreats | undefined, camera: THREE.Camera, width: number, height: number): void {
    const count = threats?.count ?? 0;
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i]!;
      if (i >= count) {
        slot.hide();
        continue;
      }
      const t = threats!.list[i]!;
      const b = bearingOf(t.at, camera, _b);
      const kx = b.onScreen ? width / 2 : height * RING, ky = b.onScreen ? height / 2 : height * RING;
      const turn = b.onScreen ? 0 : Math.round(Math.atan2(b.x, b.y) * 180 / Math.PI);
      slot.place(width / 2 + b.x * kx, height / 2 - b.y * ky, turn, !b.onScreen, t.missile, t.distance);
    }
  }
}
