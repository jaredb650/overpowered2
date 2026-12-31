/**
 * Crosshair per weapon, hit markers, damage arcs and the two ticks that flank the reticle.
 *
 * Everything that moves here is a transform on a small element. Arms sit in four wrappers shared by all weapons;
 * a weapon switch swaps their markup, and spread only ever writes four translates.
 */
import * as THREE from 'three';
import { CG, type Ctx } from '../../core/contracts';
import type { KatanaSlashIndicator, ModId, OicwView, RocketAirburstView, SmartAimView, WeaponId } from '../../core/gameplay';
import { clamp, damp, wrapAngle } from '../../core/math';
import { Flag, Label, Meter, Shown, div, markup, span } from '../dom';
import type { HudState } from '../state';
import { LANCE_OLD, WEAPONS } from '../../weapons/data';
import { LANCE_LOOK, MARKS } from '../../weapons/lance';
import { moddedDef } from '../../weapons/mods';
import { ROCKET_LASER } from '../../weapons/laser';
import { healPrompt } from './healPrompt';
import type { AdsZoom } from '../../weapons/adsZoom';
import { LockMarkers } from './locks';
import { crosshairRead } from '../../allies/rules';

/** The Lance's marks as shares of its charge: a notch on the bar at each short of full, and the bar steps colour as each is reached. */
const NONE: ReadonlySet<ModId> = new Set();
const CHARGE_STAGES: readonly number[] = LANCE_OLD ? [] : MARKS;

const poly = (pts: string) => `<polygon points="${pts}"/>`;
/** Rotates one arm around the centre so a shape is only drawn once. */
const turned = (shape: string, deg: number) => (deg ? `<g transform="rotate(${deg})">${shape}</g>` : shape);

interface Reticle {
  core: string;
  /** Shapes for N, E, S, W, or NE, SE, SW, NW when `diagonal`. */
  arms: readonly [string, string, string, string];
  diagonal?: boolean;
  /** Arm offset at rest, in reticle units (1 unit is 1 px at 1080p). */
  gap: number;
  /** Added per shot, then decays. */
  kick: number;
  /** Extra offset at SPEED_FULL, so the reticle breathes with speed without lying about accuracy. */
  speedGap: number;
  /** Arms spin with the charge value. */
  spins?: boolean;
  /** Reticle draws the real pellet cone instead of a fixed gap. */
  trueCone?: boolean;
  /** The brackets stand where the gun's own art puts them, and open by what a mod adds to its cone (the Trommel's gear ratio). */
  modCone?: boolean;
}

const tick = (len: number, w: number, r = 0) => poly(`${-w},${-r - len} ${w},${-r - len} ${w},${-r} ${-w},${-r}`);
const four = (shape: string) => [turned(shape, 0), turned(shape, 90), turned(shape, 180), turned(shape, 270)] as const;
const DOT = '<rect x="-1.6" y="-1.6" width="3.2" height="3.2"/>';
const DIAMOND = poly('0,-3.2 3.2,0 0,3.2 -3.2,0');

/**
 * The Rocket's core while its laser is on: four corner ticks round a clear centre, and in it the laser's dot, a red core in a
 * soft glow, the same size at any range. Inline styles, so a hostile read tints the ticks and leaves the dot red.
 */
const LASER_CORE = [0, 90, 180, 270].map(a => turned(poly('-10,-10 -5.5,-10 -5.5,-8.6 -8.6,-8.6 -8.6,-5.5 -10,-5.5'), a)).join('') +
  '<circle r="5.5" style="fill:#ff2010;opacity:0.3;stroke:none"/><circle r="3.6" style="fill:#ff2010;opacity:0.45;stroke:none"/>' +
  '<circle r="2.2" style="fill:#ff3a22;stroke:#000;stroke-width:0.7"/>';

const ARC_E = poly('23,-17 26,-18.5 31,-9 32.4,0 31,9 26,18.5 23,17 27.6,8.6 29,0 27.6,-8.6');
const ARC_W = turned(ARC_E, 180);

const RETICLES: Record<WeaponId, Reticle> = {
  // Pixel-accurate, so the tightest reticle in the game: the gap barely moves.
  smg: { core: DOT, arms: four(tick(8, 1.25)), gap: 5, kick: 1.1, speedGap: 3 },
  // Between the two: the SMG's dot, the arms a touch heavier, a chevron's point under it for the ACOG it wears.
  gimlet: { core: DOT + poly('0,4.5 3.5,8.5 2.2,9.6 0,7.1 -2.2,9.6 -3.5,8.5'), arms: four(tick(9, 1.4)), gap: 6.5, kick: 2, speedGap: 3 },
  // The SMG's cross with heavier, longer arms set wider: the same family, a bigger round.
  harrow: { core: DOT, arms: four(tick(11, 1.6)), gap: 8, kick: 3.2, speedGap: 3 },
  // SHEAR: tight precision cross with twin hyperburst side ticks.
  shear: {
    core: DOT,
    arms: [
      tick(8.5, 1.3),
      poly('0,-1.3 9.5,-1.3 9.5,1.3 0,1.3') + poly('3.5,-3.6 5,-3.6 5,3.6 3.5,3.6'),
      turned(tick(8.5, 1.3), 180),
      poly('0,-1.3 -9.5,-1.3 -9.5,1.3 0,1.3') + poly('-3.5,-3.6 -5,-3.6 -5,3.6 -3.5,3.6'),
    ],
    gap: 5.5, kick: 1.8, speedGap: 3,
  },
  // The Harrow's weight of arm on the SMG's length, set a touch wider: a box of rounds behind it.
  flail: { core: DOT, arms: four(tick(9, 1.7)), gap: 7, kick: 2.4, speedGap: 3 },
  shotgun: {
    core: DOT,
    arms: four(poly('3,-14 14,-14 14,-3 11.6,-3 11.6,-11.6 3,-11.6')),
    diagonal: true, gap: 1, kick: 7, speedGap: 0, trueCone: true,
  },
  // The pump's corner brackets turned into four short bars: the same cone, a busier gun.
  thresher: {
    core: DOT,
    arms: four(poly('-1.3,-17 1.3,-17 1.3,-5 -1.3,-5')),
    diagonal: true, gap: 1, kick: 4.5, speedGap: 0, trueCone: true,
  },
  // The pump's corner brackets doubled: one for each barrel, the same true cone.
  deuce: {
    core: DOT,
    arms: four(poly('3,-14 14,-14 14,-3 11.6,-3 11.6,-11.6 3,-11.6') + poly('7,-19 19,-19 19,-7 16.6,-7 16.6,-16.6 7,-16.6')),
    diagonal: true, gap: 1, kick: 9, speedGap: 0, trueCone: true,
  },
  rocket: {
    core: poly('0,-7 8,3 5,5 0,-1.6 -5,5 -8,3'),
    arms: ['', poly('14,-1.25 34,-1.25 34,1.25 14,1.25'), turned(`${tick(2, 7, 12)}${tick(2, 5, 19)}${tick(2, 3, 26)}`, 180), poly('-14,-1.25 -34,-1.25 -34,1.25 -14,1.25')],
    gap: 0, kick: 6, speedGap: 2,
  },
  // A seeker's box: four corners around a dot, wide enough to read as "put them in here".
  quiver: {
    core: `${DOT}${poly('-16,-16 -9,-16 -9,-14 -14,-14 -14,-9 -16,-9')}${poly('16,-16 9,-16 9,-14 14,-14 14,-9 16,-9')}` +
      `${poly('-16,16 -9,16 -9,14 -14,14 -14,9 -16,9')}${poly('16,16 9,16 9,14 14,14 14,9 16,9')}`,
    arms: ['', poly('22,-1.25 30,-1.25 30,1.25 22,1.25'), '', poly('-22,-1.25 -30,-1.25 -30,1.25 -22,1.25')],
    gap: 0, kick: 4, speedGap: 2,
  },
  // 40 mm grenade launcher sight: centre dot with drop ladder rungs below and short side stadia bars.
  mgl: {
    core: DOT,
    arms: [
      '',
      poly('12,-1.3 26,-1.3 26,1.3 12,1.3'),
      turned(`${tick(2, 9, 10)}${tick(2, 7, 17)}${tick(2, 5, 24)}${tick(2, 3, 31)}`, 180),
      poly('-12,-1.3 -26,-1.3 -26,1.3 -12,1.3'),
    ],
    gap: 0, kick: 5.5, speedGap: 2,
  },
  // Demolition satchel lob sight: centre diamond with curved throw brackets and a drop tick below.
  satchel: {
    core: DIAMOND,
    arms: [
      '',
      poly('14,-7 17,-7 17,7 14,7'),
      turned(`${tick(2, 8, 12)}${tick(2, 5, 21)}`, 180),
      poly('-14,-7 -17,-7 -17,7 -14,7'),
    ],
    gap: 0, kick: 4, speedGap: 2,
  },
  // 105mm Howitzer artillery sight: centre dot and range chevron with mil-tick stadia bars and ballistic drop ladder.
  howitzer: {
    core: DOT + poly('0,-10 9,-1 6.5,1 0,-5.5 -6.5,1 -9,-1'),
    arms: [
      poly('-1.1,-26 1.1,-26 1.1,-15 -1.1,-15'),
      poly('14,-1.4 38,-1.4 38,1.4 14,1.4') + poly('22,-5 24,-5 24,5 22,5') + poly('32,-3.5 34,-3.5 34,3.5 32,3.5'),
      turned(`${tick(2, 10, 12)}${tick(2, 7.5, 20)}${tick(2, 5, 28)}${tick(2, 3, 36)}`, 180),
      poly('-14,-1.4 -38,-1.4 -38,1.4 -14,1.4') + poly('-22,-5 -24,-5 -24,5 -22,5') + poly('-32,-3.5 -34,-3.5 -34,3.5 -32,3.5'),
    ],
    gap: 0, kick: 10, speedGap: 2,
  },
  autocannon: {
    core: '<path fill-rule="evenodd" d="M-5 -5H5V5H-5Z M-3 -3V3H3V-3Z"/>',
    arms: ['', poly('10,-1.5 40,-1.5 40,1.5 10,1.5'), turned(tick(10, 1.5, 10), 180), poly('-10,-1.5 -40,-1.5 -40,1.5 -10,1.5')],
    gap: 0, kick: 8, speedGap: 2,
  },
  // The Auger: the Sabot's brackets squared off with a short post under the dot for the drop of a heavy round.
  auger: {
    core: `${DOT}${poly('-8,-8 -3,-8 -3,-6.2 -6.2,-6.2 -6.2,6.2 -3,6.2 -3,8 -8,8')}${poly('8,-8 3,-8 3,-6.2 6.2,-6.2 6.2,6.2 3,6.2 3,8 8,8')}`,
    arms: ['', poly('12,-1.6 36,-1.6 36,1.6 12,1.6'), poly('-1.2,12 1.2,12 1.2,22 -1.2,22'), poly('-12,-1.6 -36,-1.6 -36,1.6 -12,1.6')],
    gap: 0, kick: 9, speedGap: 2,
  },
  // The autocannon's frame with the box opened into a pair of brackets: nothing to blast, only a line to thread.
  awl: { core: DOT, arms: four(tick(7, 1)), gap: 5, kick: 4, speedGap: 2 },
  // The heavy bolt gun at the hip: a dot in four long, thick ticks set wide, thrown wider by its harder kick.
  furrow: { core: DOT, arms: four(tick(8, 1.4)), gap: 6, kick: 6, speedGap: 2 },
  sabot: {
    core: `${DOT}${poly('-7,-7 -3,-7 -3,-5.4 -5.4,-5.4 -5.4,5.4 -3,5.4 -3,7 -7,7')}${poly('7,-7 3,-7 3,-5.4 5.4,-5.4 5.4,5.4 3,5.4 3,7 7,7')}`,
    arms: [tick(26, 0.9, 12), poly('12,-1.5 40,-1.5 40,1.5 12,1.5'), turned(tick(26, 0.9, 12), 180), poly('-12,-1.5 -40,-1.5 -40,1.5 -12,1.5')],
    gap: 0, kick: 9, speedGap: 2,
  },
  fists: { core: DOT, arms: ['', ARC_E, '', ARC_W], gap: -8, kick: 0, speedGap: 0 },
  sword: { core: DIAMOND, arms: ['', ARC_E, '', ARC_W], gap: 0, kick: 0, speedGap: 0 },
  // Giant two-handed claymore: wider sweeping arcs framing the central diamond.
  greatsword: { core: DIAMOND, arms: ['', ARC_E, '', ARC_W], gap: 8, kick: 0, speedGap: 0 },
  // Key 5's family: the sword's arcs, closer in for the short ones, wider for the spade's swing.
  knife: { core: DIAMOND, arms: ['', ARC_E, '', ARC_W], gap: -9, kick: 0, speedGap: 0 },
  crowbar: { core: DIAMOND, arms: ['', ARC_E, '', ARC_W], gap: -4, kick: 0, speedGap: 0 },
  shovel: { core: DIAMOND, arms: ['', ARC_E, '', ARC_W], gap: 5, kick: 0, speedGap: 0 },
  baton: { core: DOT, arms: ['', ARC_E, '', ARC_W], gap: -6, kick: 0, speedGap: 0 },
  judge: {
    core: `${DOT}<path fill-rule="evenodd" d="M0 -13L11.5 7H-11.5Z M0 -8.4L-7.4 4.6H7.4Z"/>`,
    arms: ['', poly('17,-1.25 27,-1.25 27,1.25 17,1.25'), turned(tick(10, 1.25, 11), 180), poly('-17,-1.25 -27,-1.25 -27,1.25 -17,1.25')],
    gap: 0, kick: 9, speedGap: 2,
  },
  // Small and open: a dot in a ring of four short ticks.
  rivet: { core: DOT, arms: four(tick(4, 1.25, 2)), gap: 5, kick: 3.6, speedGap: 2 },
  // Compact rapid-fire ticks around a tight dot: crisp for a 1,250 rpm bullet hose.
  sprig: { core: DOT, arms: four(tick(4, 1.25, 2)), gap: 5, kick: 3.6, speedGap: 2 },
  tacker: { core: DOT, arms: four(tick(3.5, 1.25, 1.8)), gap: 4.5, kick: 2.8, speedGap: 2 },
  // The heavy pistol: four thick short bars around a dot, thrown wide by every round.
  ultramag: { core: DOT, arms: four(tick(6, 1.9, 3)), gap: 6, kick: 10, speedGap: 2 },
  // The machine pistol: a dot in an X of four short ticks, opened by the burst. Smart aim draws its circle round it.
  autoraffica: { core: DOT, arms: four(tick(5, 1.3, 1.5)), diagonal: true, gap: 6, kick: 2.6, speedGap: 2 },
  lance: {
    core: DOT,
    arms: ['', poly('9,-1 62,-1 62,1 9,1'), '', poly('-9,-1 -62,-1 -62,1 -9,1')],
    gap: 0, kick: 12, speedGap: 0,
  },
  // The rotary cannon: four fat blocks that every round throws wide. It no longer turns: a spinning ring was the saw.
  buzzsaw: { core: DOT, arms: four(tick(7, 2.3, 10)), gap: 3, kick: 2.4, speedGap: 3, modCone: true },
  // The heavy machine gun: long heavy bars to either side and short ones above and below, kicked far apart by each round.
  piledriver: {
    core: DIAMOND,
    arms: [tick(8, 1.9, 12), poly('12,-1.9 31,-1.9 31,1.9 12,1.9'), turned(tick(8, 1.9, 12), 180), poly('-12,-1.9 -31,-1.9 -31,1.9 -12,1.9')],
    gap: 2, kick: 7, speedGap: 2,
  },
  // Metal Storm: four squared electronic matrix brackets around a centre dot, framing the 36-barrel salvo zone.
  metalstorm: {
    core: DOT,
    arms: [
      poly('-9,-12 9,-12 9,-9.6 -9,-9.6'),
      poly('9.6,-9 12,-9 12,9 9.6,9'),
      poly('-9,9.6 9,9.6 9,12 -9,12'),
      poly('-12,-9 -9.6,-9 -9.6,9 -12,9'),
    ],
    gap: 4, kick: 4.5, speedGap: 2,
  },
  kiln: {
    core: DOT,
    arms: ['', poly('10,12 12.4,10.8 30,42 27.6,43.4'), '', poly('-10,12 -12.4,10.8 -30,42 -27.6,43.4')],
    gap: 0, kick: 0.6, speedGap: 2,
  },
  stakegun: {
    core: DIAMOND,
    arms: [poly('-1.25,-30 1.25,-30 1.25,-9 -1.25,-9'), poly('9,-1.25 15,-1.25 15,1.25 9,1.25'), poly('-1.25,9 1.25,9 1.25,30 -1.25,30'), poly('-9,-1.25 -15,-1.25 -15,1.25 -9,1.25')],
    gap: 0, kick: 5, speedGap: 1,
  },
  // Bodkin: razor-fine needle arms for zero-spread flechette bursts.
  bodkin: { core: DOT, arms: four(tick(10, 1.0)), gap: 4.5, kick: 1.5, speedGap: 2 },
  // Billhook: semi-auto combat shotgun corner brackets matching the pump's true cone.
  billhook: {
    core: DOT,
    arms: four(poly('3,-14 14,-14 14,-3 11.6,-3 11.6,-11.6 3,-11.6')),
    diagonal: true, gap: 1, kick: 5.5, speedGap: 0, trueCone: true,
  },
  // Mattock: the Billhook's true-cone brackets, heavier and with a bar under the dot for the big kick.
  mattock: {
    core: DOT,
    arms: four(poly('3,-16 16,-16 16,-3 12.8,-3 12.8,-12.8 3,-12.8')),
    diagonal: true, gap: 1, kick: 8, speedGap: 0, trueCone: true,
  },
  // Bellows (id `autoclave`): open arcs either side of the dot, the mouth of its cone.
  autoclave: { core: DOT, arms: ['', ARC_E, '', ARC_W], gap: -4, kick: 0.4, speedGap: 1.5 },
  // Gaff: heavy harpoon diamond with barbed side flanges and long vertical lead post.
  gaff: {
    core: DIAMOND,
    arms: [
      poly('-1.4,-32 1.4,-32 1.4,-10 -1.4,-10'),
      poly('10,-1.5 22,-1.5 26,-5 26,5 22,1.5 10,1.5'),
      poly('-1.4,10 1.4,10 1.4,32 -1.4,32'),
      poly('-10,-1.5 -22,-1.5 -26,-5 -26,5 -22,1.5 -10,1.5'),
    ],
    gap: 0, kick: 8, speedGap: 1,
  },
};

/** About the strafing ceiling. */
const SPEED_FULL = 30;

const svgWrap = (inner: string) => `<svg class="xh-svg" viewBox="-80 -80 160 160" aria-hidden="true">${inner}</svg>`;

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
const DIAGS = [[0.707, -0.707], [0.707, 0.707], [-0.707, 0.707], [-0.707, -0.707]] as const;

/** The three armour kinds: the plate stopped it, some got through (a white tick inside), the plate broke (bigger, longer arms). */
export type HitKind = 'body' | 'head' | 'kill' | 'armor' | 'armorThrough' | 'armorBroken';

const stroke = (r: number, len: number, w: number) =>
  [45, 135, 225, 315].map(a => turned(poly(`${-w},${-r - len} ${w},${-r - len} ${w},${-r} ${-w},${-r}`), a)).join('');

const HITS: Record<HitKind, { shape: string; closeShape?: string; life: number; scale: number }> = {
  body: { shape: stroke(8, 9, 1.4), closeShape: stroke(14, 9, 1.4), life: 0.15, scale: 1.45 },
  armor: { shape: stroke(8, 7, 2.2) + '<path fill-rule="evenodd" d="M-6 -6H6V6H-6Z M-4.4 -4.4V4.4H4.4V-4.4Z" transform="rotate(45)"/>', life: 0.16, scale: 1.4 },
  armorThrough: { shape: stroke(8, 7, 2.2) + '<path fill-rule="evenodd" d="M-6 -6H6V6H-6Z M-4.4 -4.4V4.4H4.4V-4.4Z" transform="rotate(45)"/><path class="tick" d="M-2 -2H2V2H-2Z" transform="rotate(45)"/>', life: 0.18, scale: 1.45 },
  armorBroken: { shape: stroke(10, 13, 2.6) + '<path fill-rule="evenodd" d="M-8 -8H8V8H-8Z M-6 -6V6H6V-6Z" transform="rotate(45)"/>', life: 0.26, scale: 1.8 },
  head: { shape: stroke(9, 15, 2.2), life: 0.26, scale: 1.7 },
  kill: { shape: stroke(11, 22, 3.6) + poly('0,-5 5,0 0,5 -5,0'), life: 0.36, scale: 1.9 },
};

class HitMarker {
  readonly el: HTMLElement;
  private readonly shape: HTMLElement;
  private readonly closeShape?: HTMLElement;
  private t = 0;
  private active = false;
  private q = -1;
  private op = '0';
  constructor(readonly kind: HitKind) {
    const { shape, closeShape } = HITS[kind];
    this.shape = markup(svgWrap(shape));
    if (closeShape) this.closeShape = markup(svgWrap(closeShape));
    this.el = div(`hm hm-${kind}`, this.shape);
    this.el.style.opacity = '0';
    this.el.style.display = 'none';
  }

  fire(close = false): void {
    // Leave the same length of white tick around a nearby moving mark.
    // The aim reticle and the confirmation's clock stay independent.
    const shape = close && this.closeShape ? this.closeShape : this.shape;
    if (this.el.firstChild !== shape) this.el.replaceChildren(shape);
    this.t = 0;
    if (!this.active) {
      this.active = true;
      this.el.style.display = '';
    }
  }

  cut(): void {
    if (!this.active) return;
    this.active = false;
    this.op = '0';
    this.el.style.opacity = '0';
    this.el.style.display = 'none';
  }

  update(dt: number): void {
    if (!this.active) return;
    const { life, scale } = HITS[this.kind];
    const u = this.t / life;
    this.t += dt;
    if (u >= 1) {
      this.active = false;
      this.op = '0';
      this.el.style.opacity = '0';
      this.el.style.display = 'none';
      return;
    }
    // First frame at peak size. It snaps to rest in a quarter of its life, holds, then shrinks away.
    const s = u < 0.25 ? 1 + (scale - 1) * (1 - u / 0.25) : u < 0.65 ? 1 : 1 - ((u - 0.65) / 0.35) * 0.4;
    const q = Math.round(s * 100);
    if (q !== this.q) {
      this.q = q;
      this.el.style.transform = `scale(${q / 100})`;
    }
    const op = u < 0.65 ? '1' : '0.75';
    if (op !== this.op) {
      this.op = op;
      this.el.style.opacity = op;
    }
  }
}

const ARC_LIFE = 1.15;
const MAX_ARCS = 8;

class DamageArc {
  readonly el: HTMLElement;
  readonly from = new THREE.Vector3();
  life = 0;
  size = 1;
  directional = false;
  angleQ = NaN;
  scaleQ = NaN;
  opQ = -1;
  constructor() {
    this.el = div('arc', markup(`<svg viewBox="-100 -22 200 30" aria-hidden="true"><path d="M-96 2Q0 -36 96 2L84 8Q0 -18 -84 8Z"/></svg>`));
    this.el.style.opacity = '0';
    this.el.style.display = 'none';
  }
}

const _toSource = new THREE.Vector3();
const _head = new THREE.Vector3();

/** The akimbo smart aim's second crosshair: four corner brackets and a dot, 22 px. */
const TWIN = '<svg class="xh-svg" viewBox="-11 -11 22 22" aria-hidden="true"><path d="M-9 -4V-9H-4M4 -9H9V-4M9 4V9H4M-4 9H-9V4"/>' +
  '<circle r="1.6"/></svg>';
/** Px left of the middle the second crosshair rests at with no lock. */
const TWIN_REST = 16;
/** The smart aim's circle, a dark rim under a light one so it reads on sky and on concrete, with four ticks. Sized in px. */
const SMART_RING = '<svg class="xh-smart-svg" viewBox="-50 -50 100 100" aria-hidden="true"><circle class="rim" r="49"/><circle r="49"/>' +
  '<path d="M0 -49V-42 M49 0H42 M0 49V42 M-49 0H-42"/></svg>';

/** The SPRIG's Auto Sear: full auto's cone as a plain thin amber circle, a dark rim under it, no ticks (weapons/sprig.ts). */
const SEAR_RING = '<svg class="xh-sear-svg" viewBox="-50 -50 100 100" aria-hidden="true"><circle class="rim" r="49"/><circle r="49"/></svg>';

/** Katana directional slash crosshair: fixed center aiming dot, rotatable +X cut arrow, and converging pierce chevrons. */
const SLASH_DOT = svgWrap('<circle cx="0" cy="0" r="2.1"/>');
const SLASH_ARROW = svgWrap(
  poly('-22,-1.15 -6.5,-1.15 -6.5,1.15 -22,1.15') +
  poly('6.5,-1.25 18,-1.25 18,1.25 6.5,1.25') +
  '<polygon class="xh-slash-accent" points="14,-7.5 31,0 14,7.5 18.8,0"/>',
);
const SLASH_THRUST = svgWrap(
  [45, 135, 225, 315]
    .map(deg => turned('<polygon class="xh-slash-accent" points="0,-9.5 3.6,-18.5 0,-15.5 -3.6,-18.5"/>', deg))
    .join(''),
);

/**
 * The radius in px of a circle drawn on the screen's centre that holds every direction within `cone` radians of the view's
 * axis, for a camera of vertical FOV `fovDeg` on a screen `halfH` px from centre to top: what the sear's circle is sized by.
 */
export function searRingPx(cone: number, fovDeg: number, halfH: number): number {
  return (Math.tan(cone) / Math.tan((fovDeg * Math.PI) / 360)) * halfH;
}

/**
 * The sear circle's CSS lengths, made once each and kept, so a frame that resizes the circle makes no string. Indexed by the
 * length in tenths of a px (the old `toFixed(1)`'s step): the diameter for width and height, the radius for left and top.
 */
const SEAR_DIAM: string[] = [];
const SEAR_OFF: string[] = [];
/** Tenths of a px past which the circle grows no more: 4,000 px across, far past any screen. */
const SEAR_STEPS = 40000;

/** `${(2r).toFixed(1)}px`, from the table: the sear circle's width and height for a radius of `r` px. */
export function searDiamCss(r: number): string {
  const k = Math.min(SEAR_STEPS, Math.max(0, Math.round(r * 20)));
  return SEAR_DIAM[k] ??= `${(k / 10).toFixed(1)}px`;
}

/** `${(-r).toFixed(1)}px`, from the table: the sear circle's left and top for a radius of `r` px, centring it. */
export function searOffCss(r: number): string {
  const k = Math.min(SEAR_STEPS / 2, Math.max(0, Math.round(r * 10)));
  return SEAR_OFF[k] ??= `${(-k / 10).toFixed(1)}px`;
}

export class Crosshair {
  readonly el: HTMLElement;
  private armsHost: HTMLElement;
  private arms: HTMLElement[] = [];
  private core: HTMLElement;
  private slash: HTMLElement;
  private slashArrow: HTMLElement;
  private slashActive: Flag;
  private slashThrust: Flag;
  private slashHeavy: Flag;
  private slashCharged: Flag;
  private slashInstant: Flag;
  private slashAngleQ = NaN;
  private hits: Record<HitKind, HitMarker>;
  private arcs: DamageArc[] = [];
  private nextArc = 0;
  private activeArcs = 0;
  private halfW = 720;
  private halfH = 450;
  private weapon: WeaponId | null = null;
  private def: Reticle = RETICLES.smg;
  /** The Rocket's core is showing LASER_CORE. */
  private laser = false;
  private bloom = 0;
  private gapQ = NaN;
  private spin = 0;
  private spinQ = NaN;
  private hide: Flag;
  private hostile: Flag;
  private friendly: Flag;
  private comboTick: Meter;
  private comboShown: Shown;
  private magTick: Meter;
  private magShown: Shown;
  private prompt: Label;
  private promptShown: Shown;
  private heal: Label;
  private healShown: Shown;
  /** The held-breath zoom (weapons/adsZoom.ts): a thin bar while it holds or cools, and "Hold [key] to focus" at first. */
  private breath: Meter;
  private breathShown: Shown;
  private breathCool: Flag;
  private focus: Label;
  private focusShown: Shown;
  private focusCool: Flag;
  /** Bodkin OICW 20 mm TA/FCS live laser rangefinder & locked airburst distance readout. */
  private oicw: Label;
  private oicwShown: Shown;
  private oicwLocked: Flag;
  private charge: Meter;
  private chargeShown: Shown;
  /** The Lance's bar: notches shown, and one flag a stage reached. */
  private chargeStaged: Flag;
  /** The Lance in ball mode: the bar goes green. */
  private chargeBall: Flag;
  private chargeSteps: Flag[] = [];
  /** The Judge's fanning: the bar split a segment a round, three or with the comfort grip six. */
  private chargePips: Flag;
  private readonly pips: HTMLElement[] = [];
  private pipBars = 0;
  private fanWeapon: WeaponId | null = null;
  private fanVersion = -1;
  private fanBars = 0;
  private comboHost: HTMLElement;
  private heat = -1;
  private aimClock = 0;
  private locks: LockMarkers;
  /** The Autoraffica's smart aim: its circle, the reticle's offset onto the locked head in px, and the lock's colour. */
  private reticle: HTMLElement;
  private smartRing: HTMLElement;
  private smartShown: Shown;
  private smartLocked: Flag;
  private ringR = -1;
  private snapX = 0;
  private snapY = 0;
  private snapQ = '';
  /** The Autoraffica akimbo's left gun: its own crosshair in the circle, a bracket a little left of the middle, swung onto its lock. */
  private twin!: HTMLElement;
  /** The SPRIG's Auto Sear: its cone on the screen, outside the reticle so it stays up while the reticle hides aimed. */
  private searRing!: HTMLElement;
  private searShown!: Shown;
  private searR = -1;
  private twinShown!: Shown;
  private twinLocked!: Flag;
  private twinX = 0;
  private twinY = 0;
  private twinQ = '';

  constructor(private readonly ctx: Ctx) {
    this.armsHost = div('xh-arms');
    for (let i = 0; i < 4; i++) {
      const arm = div('xh-arm');
      this.arms.push(arm);
      this.armsHost.append(arm);
    }
    this.core = div('xh-core');
    const slashDot = div('xh-slash-dot', markup(SLASH_DOT));
    this.slashArrow = div('xh-slash-arrow', markup(SLASH_ARROW));
    const slashThrust = div('xh-slash-thrust', markup(SLASH_THRUST));
    this.slash = div('xh-slash', slashDot, this.slashArrow, slashThrust);
    const comboFill = div('xh-tick-fill');
    this.comboHost = div('xh-tick xh-tick-combo', comboFill);
    const magFill = div('xh-tick-fill');
    const magHost = div('xh-tick xh-tick-mag', magFill);
    const prompt = span('xh-prompt-t');
    const promptHost = div('xh-prompt', prompt);
    const heal = span('xh-prompt-t');
    const healHost = div('xh-prompt xh-heal', heal);
    const breathFill = div('xh-breath-fill');
    const breathHost = div('xh-breath', breathFill);
    const focus = span('xh-prompt-t');
    const focusHost = div('xh-prompt xh-focus', focus);
    const oicw = span('xh-oicw-t');
    const oicwHost = div('xh-prompt xh-oicw', oicw);
    const chargeFill = div('xh-charge-fill');
    const chargeHost = div('xh-charge', chargeFill);
    for (let i = 0; i < CHARGE_STAGES.length; i++) {
      if (i < CHARGE_STAGES.length - 1) {
        const mark = div('xh-charge-mark');
        mark.style.left = `${CHARGE_STAGES[i]! * 100}%`;
        chargeHost.append(mark);
      }
      this.chargeSteps.push(new Flag(chargeHost, i === CHARGE_STAGES.length - 1 ? 'full' : `s${i + 1}`));
    }
    this.chargeStaged = new Flag(chargeHost, 'staged');
    this.chargeBall = new Flag(chargeHost, 'ball');
    for (let i = 0; i < 5; i++) {
      const pip = div('xh-charge-pip');
      this.pips.push(pip);
      chargeHost.append(pip);
    }
    this.chargePips = new Flag(chargeHost, 'pips');

    this.hits = {
      body: new HitMarker('body'),
      armor: new HitMarker('armor'),
      armorThrough: new HitMarker('armorThrough'),
      armorBroken: new HitMarker('armorBroken'),
      head: new HitMarker('head'),
      kill: new HitMarker('kill'),
    };
    const reticle = div('xh-reticle', this.armsHost, this.core, this.slash);
    this.reticle = reticle;
    this.smartRing = div('xh-smart', markup(SMART_RING));
    this.el = div('xh',
      this.smartRing,
      reticle,
      this.comboHost,
      magHost,
      chargeHost,
      promptHost,
      healHost,
      breathHost,
      focusHost,
      oicwHost,
      this.hits.body.el, this.hits.armor.el, this.hits.armorThrough.el, this.hits.armorBroken.el, this.hits.head.el, this.hits.kill.el,
    );
    for (let i = 0; i < MAX_ARCS; i++) {
      const arc = new DamageArc();
      this.arcs.push(arc);
      this.el.append(arc.el);
    }
    this.hide = new Flag(reticle, 'hidden');
    this.hostile = new Flag(reticle, 'hostile');
    this.friendly = new Flag(reticle, 'friendly');
    this.slashActive = new Flag(reticle, 'slash-active');
    this.slashThrust = new Flag(reticle, 'slash-thrust');
    this.slashHeavy = new Flag(reticle, 'slash-heavy');
    this.slashCharged = new Flag(reticle, 'slash-charged');
    this.slashInstant = new Flag(reticle, 'slash-instant');
    this.comboTick = new Meter(comboFill, 'Y');
    this.comboShown = new Shown(this.comboHost);
    this.magTick = new Meter(magFill, 'Y');
    this.magShown = new Shown(magHost);
    this.prompt = new Label(prompt);
    this.promptShown = new Shown(promptHost);
    this.heal = new Label(heal);
    this.healShown = new Shown(healHost);
    this.breath = new Meter(breathFill);
    this.breathShown = new Shown(breathHost);
    this.breathCool = new Flag(breathHost, 'cool');
    this.focus = new Label(focus);
    this.focusShown = new Shown(focusHost);
    this.focusCool = new Flag(focusHost, 'cool');
    this.oicw = new Label(oicw);
    this.oicwShown = new Shown(oicwHost);
    this.oicwLocked = new Flag(oicwHost, 'locked');
    this.charge = new Meter(chargeFill);
    this.chargeShown = new Shown(chargeHost);
    this.locks = new LockMarkers(ctx);
    this.el.append(this.locks.el);
    this.smartShown = new Shown(this.smartRing);
    this.smartLocked = new Flag(this.el, 'smart-lock');
    this.twin = div('xh-twin', markup(TWIN));
    this.el.append(this.twin);
    this.twinShown = new Shown(this.twin);
    this.twinLocked = new Flag(this.twin, 'lock');
    this.searRing = div('xh-sear', markup(SEAR_RING));
    this.el.prepend(this.searRing);
    this.searShown = new Shown(this.searRing);
    this.measure();
  }

  measure(): void {
    this.halfW = (typeof innerWidth === 'number' ? innerWidth : 1440) / 2;
    this.halfH = (typeof innerHeight === 'number' ? innerHeight : 900) / 2;
    this.locks.measure();
  }

  /** Reads a fired weapon: the reticle jumps on the frame of the shot. */
  fired(): void {
    this.bloom = Math.min(this.bloom + this.def.kick, 26);
  }

  hit(kind: HitKind): void {
    if (kind === 'kill') {
      this.hits.body.cut();
      this.hits.armor.cut();
      this.hits.armorThrough.cut();
    }
    this.hits[kind].fire(kind === 'body' && this.ctx.fx?.contactAtCenter === true);
  }

  damaged(amount: number, from: THREE.Vector3 | undefined): void {
    if (!from) return;
    const arc = this.arcs[this.nextArc]!;
    this.nextArc = (this.nextArc + 1) % MAX_ARCS;
    if (arc.life <= 0) {
      this.activeArcs++;
      arc.el.style.display = '';
    }
    arc.from.copy(from);
    arc.life = ARC_LIFE;
    arc.size = clamp(0.75 + amount / 45, 0.75, 1.6);
    arc.directional = true;
    arc.angleQ = arc.scaleQ = NaN;
    arc.opQ = -1;
  }

  private readonly svgCache = new Map<WeaponId, { core: Element; arms: (Element | null)[] }>();
  private laserCoreEl: Element | null = null;
  private readonly aimRayOut = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete' as const, collider: null };

  private reticleEls(id: WeaponId): { core: Element; arms: (Element | null)[] } {
    let entry = this.svgCache.get(id);
    if (!entry) {
      const def = RETICLES[id];
      entry = {
        core: markup(svgWrap(def.core)),
        arms: def.arms.map(shape => (shape ? markup(svgWrap(shape)) : null)),
      };
      this.svgCache.set(id, entry);
    }
    return entry;
  }

  private setWeapon(id: WeaponId): void {
    this.weapon = id;
    const def = RETICLES[id];
    this.def = def;
    const els = this.reticleEls(id);
    this.core.replaceChildren(els.core);
    this.laser = false;
    for (let i = 0; i < 4; i++) {
      const armEl = els.arms[i];
      if (armEl) this.arms[i]!.replaceChildren(armEl);
      else this.arms[i]!.replaceChildren();
    }
    this.gapQ = NaN;
    this.bloom = 0;
  }

  /** Radius of a real cone on screen, in reticle units, from the camera's actual FOV. */
  private coneUnits(spread: number): number {
    const fov = this.ctx.render.camera?.fov;
    if (typeof fov !== 'number' || spread <= 0) return 0;
    const half = Math.tan((fov * Math.PI) / 360);
    return (Math.tan(spread) / half) * 540;
  }

  private aimCheck(dt: number): void {
    this.aimClock -= dt;
    if (this.aimClock > 0) return;
    this.aimClock = 1 / 12;
    const { physics, player, enemies, allies } = this.ctx;
    const hit = typeof enemies.raycast === 'function' ? enemies.raycast(player.eye, player.forward, 250) : null;
    const foe = hit && hit.enemy?.alive === true ? hit.distance : Infinity;
    // An ally is green, the nearer of the two wins, and nothing hostile ever reads green (allies/rules.ts `crosshairRead`).
    const friend = allies?.raycast(player.eye, player.forward, Math.min(foe, 250))?.distance ?? Infinity;
    const near = Math.min(foe, friend);
    // A reticle that changes through a wall would be a wallhack.
    let wallDist = Infinity;
    if (Number.isFinite(near)) {
      if (typeof physics.raycastInto === 'function') {
        if (physics.raycastInto(player.eye, player.forward, near, CG.World, this.aimRayOut)) wallDist = this.aimRayOut.distance;
      } else if (typeof physics.raycast === 'function') {
        const wall = physics.raycast(player.eye, player.forward, near);
        if (wall) wallDist = wall.distance;
      }
    }
    const read = crosshairRead(foe, friend, wallDist);
    this.hostile.set(read === 'hostile');
    this.friendly.set(read === 'friendly');
  }

  update(s: HudState, dt: number, heat: number): void {
    if (s.weapon !== this.weapon) this.setWeapon(s.weapon);
    const laser = ROCKET_LASER.on && WEAPONS[s.weapon].laser === true;
    if (laser !== this.laser) {
      this.laser = laser;
      if (laser) {
        if (!this.laserCoreEl) this.laserCoreEl = markup(svgWrap(LASER_CORE));
        this.core.replaceChildren(this.laserCoreEl);
      } else {
        this.core.replaceChildren(this.reticleEls(s.weapon).core);
      }
    }

    const hidden = s.scoped || s.targeting !== null;
    const smart = (this.ctx.weapons as { smartAim?: SmartAimView } | undefined)?.smartAim;
    const smartOn = !hidden && smart?.on === true;
    // Aimed down sights, the gun's own sight is the crosshair. Hip-zoom weapons (Kiln) and smart aim keep the reticle.
    const keepReticle = smartOn || WEAPONS[s.weapon].ads?.hipZoom === true;
    this.hide.set(hidden || (s.aim > 0.5 && !keepReticle));
    this.updateSlash(hidden ? null : (this.ctx.weapons as { katanaSlashIndicator?: KatanaSlashIndicator | null } | undefined)?.katanaSlashIndicator ?? null);
    this.updateSmart(smartOn ? smart! : null, dt);
    this.updateSear(hidden ? 0 : (this.ctx.weapons as { searCone?: number } | undefined)?.searCone ?? 0);
    const twin = (this.ctx.weapons as { smartAimLeft?: SmartAimView } | undefined)?.smartAimLeft;
    this.updateTwin(smartOn && twin?.on === true ? twin : null, dt);
    this.aimCheck(dt);

    this.bloom = damp(this.bloom, 0, 13, dt);
    const d = this.def;
    const cone = d.trueCone ? this.coneUnits(s.spread) : d.modCone && s.spread > WEAPONS[s.weapon].spread ? this.coneUnits(s.spread) : 0;
    const gap = d.gap + this.bloom + (Math.min(s.speed, SPEED_FULL) / SPEED_FULL) * d.speedGap;
    // A flattened pattern (the duckbill choke) opens the brackets across more than up: the cone's share of the gap is stretched.
    const gx = Math.round((gap + cone * s.spreadX) * 4);
    const gy = Math.round((gap + cone * s.spreadY) * 4);
    const q = gx * 4096 + gy;
    if (q !== this.gapQ) {
      this.gapQ = q;
      const dirs = d.diagonal ? DIAGS : DIRS;
      for (let i = 0; i < 4; i++) {
        const [x, y] = dirs[i]!;
        this.arms[i]!.style.transform = `translate3d(${(x * gx) / 64}rem,${(y * gy) / 64}rem,0)`;
      }
    }

    if (d.spins) {
      this.spin += s.charge * 900 * dt;
      const sq = Math.round(this.spin) % 360;
      if (sq !== this.spinQ) {
        this.spinQ = sq;
        this.armsHost.style.transform = `rotate(${sq}deg)`;
      }
    } else if (this.spinQ !== 0) {
      this.spinQ = 0;
      this.armsHost.style.transform = '';
    }

    const comboLive = s.combo >= 2 && !hidden;
    this.comboShown.set(comboLive);
    if (comboLive) {
      this.comboTick.set(s.comboTimer);
      if (heat !== this.heat) {
        if (this.heat >= 0) this.comboHost.classList.remove(`heat-${this.heat}`);
        this.comboHost.classList.add(`heat-${heat}`);
        this.heat = heat;
      }
    }

    const melee = s.magSize === 0;
    const pack = s.packFed && !melee;
    const pool = pack ? s.reserve : s.mag;
    const cap = pack ? Math.max(1, s.maxReserve) : s.magSize;
    const tethered = s.weapon === 'gaff' && this.ctx.weapons?.harpoon?.ropeOut;
    const showMag = !tethered && !hidden && !melee && !s.bottomless && (s.reloading || pool / cap <= (pack ? 0.25 : 0.33));
    this.magShown.set(showMag);
    if (showMag) this.magTick.set(s.reloading ? s.reloadProgress : pool / cap);

    const dry = !tethered && !melee && !s.bottomless && pool === 0 && !s.reloading;
    this.promptShown.set(dry && !hidden);
    if (dry) this.prompt.set(!pack && s.reserve > 0 ? 'reload' : 'no ammo');

    const input = this.ctx.input as unknown as { labelFor?: (a: string) => unknown };
    const stimKey = typeof input.labelFor === 'function' ? input.labelFor('stim') : '';
    const healText = hidden ? null : healPrompt(s, typeof stimKey === 'string' ? stimKey : '');
    this.healShown.set(healText !== null);
    if (healText !== null) this.heal.set(healText);

    // Shown through a scope too: the breath is the scope's as much as the sights'.
    // When the Bodkin 20 mm OICW launcher is active, Shift lases airburst range instead of holding breath.
    const oicw = (this.ctx.weapons as { oicw?: OicwView } | undefined)?.oicw;
    const oicwActive = s.targeting === null && oicw?.active === true;
    const zoom = (this.ctx.weapons as { adsZoom?: AdsZoom } | undefined)?.adsZoom;
    const dashKey = typeof input.labelFor === 'function' ? input.labelFor('dash') : '';
    const cooling = !oicwActive && !!zoom && zoom.cool > 0;
    this.breathShown.set(!oicwActive && !!zoom && zoom.aimed && (zoom.on || cooling));
    if (zoom) this.breath.set(zoom.breath);
    this.breathCool.set(cooling);
    const hint = !oicwActive && !!zoom && zoom.aimed && !zoom.on && zoom.hint && typeof dashKey === 'string' && dashKey !== '';
    this.focusShown.set(hint);
    if (hint) this.focus.set(`Hold [${dashKey as string}] to focus`);
    this.focusCool.set(cooling);

    const rocketAb = (this.ctx.weapons as { rocketAirburst?: RocketAirburstView } | undefined)?.rocketAirburst;
    const rocketAbActive = s.targeting === null && rocketAb?.active === true;
    const oicwShow = oicwActive && (oicw.aiming || oicw.locked !== null);
    this.oicwShown.set(oicwShow || rocketAbActive);
    this.oicwLocked.set((oicwShow && oicw.locked !== null) || (rocketAbActive && rocketAb.dialing));
    if (oicwShow) {
      const laseKey = typeof dashKey === 'string' && dashKey !== '' ? dashKey : 'SHIFT';
      const live = oicw.range !== null ? `${oicw.range.toFixed(1)}M` : '---';
      if (oicw.locked !== null) {
        this.oicw.set(oicw.aiming ? `AB ${oicw.locked.toFixed(1)}M // RNG ${live} [${laseKey}]` : `AIRBURST ${oicw.locked.toFixed(1)}M`);
      } else {
        this.oicw.set(`RNG ${live} // [${laseKey}] LASE AB`);
      }
    } else if (rocketAbActive) {
      const live = rocketAb.lase !== null ? `${rocketAb.lase.toFixed(1)}M` : '---';
      if (rocketAb.dialing) {
        this.oicw.set(`AIRBURST ${rocketAb.range.toFixed(1)}M // RNG ${live}`);
      } else {
        this.oicw.set(`AB FUZE // RNG ${live} // HOLD FIRE`);
      }
    }

    const charging = s.charge > 0.01 && !hidden;
    this.chargeShown.set(charging);
    if (charging) {
      this.charge.set(s.charge);
      const staged = WEAPONS[s.weapon].mode === 'charge';
      this.chargeStaged.set(staged && CHARGE_STAGES.length > 0);
      this.chargeBall.set(staged && LANCE_LOOK.ball);
      for (let i = 0; i < this.chargeSteps.length; i++) this.chargeSteps[i]!.set(staged && s.charge >= CHARGE_STAGES[i]! - 1e-6);
      let fan = 0;
      if (WEAPONS[s.weapon].altFan) {
        const ver = (this.ctx.weapons as { fittedVersion?: number }).fittedVersion;
        if (ver !== undefined && this.fanWeapon === s.weapon && this.fanVersion === ver) {
          fan = this.fanBars;
        } else {
          fan = moddedDef(s.weapon, this.ctx.weapons.fitted ?? NONE).altFan!.bars;
          if (ver !== undefined) {
            this.fanWeapon = s.weapon;
            this.fanVersion = ver;
            this.fanBars = fan;
          }
        }
      }
      this.chargePips.set(fan > 0);
      if (fan !== this.pipBars) {
        this.pipBars = fan;
        this.pips.forEach((pip, i) => {
          pip.style.left = `${((i + 1) / fan) * 100}%`;
          pip.style.visibility = i < fan - 1 ? '' : 'hidden';
        });
      }
    }

    this.hits.body.update(dt);
    this.hits.armor.update(dt);
    this.hits.head.update(dt);
    this.hits.kill.update(dt);
    this.updateArcs(dt);
    this.locks.update(dt, s.targeting !== null);
  }

  /**
   * The smart aim: the circle a head must be inside (its `cone`, at the camera's FOV), and the reticle swung onto the locked
   * head and kept there, red, and back to the middle when the lock goes. The swing is a fast damp, so it reads as a snap.
   */
  private updateSmart(v: SmartAimView | null, dt: number): void {
    this.smartShown.set(v !== null);
    let x = 0;
    let y = 0;
    const camera = this.ctx.render.camera;
    if (v && camera instanceof THREE.PerspectiveCamera) {
      const r = (Math.tan(v.cone) / Math.tan((camera.fov * Math.PI) / 360)) * this.halfH;
      if (Math.abs(r - this.ringR) > 0.5) {
        this.ringR = r;
        const st = this.smartRing.style;
        st.width = st.height = `${(r * 2).toFixed(1)}px`;
        st.left = st.top = `${(-r).toFixed(1)}px`;
      }
      if (v.lock) {
        _head.copy(v.lock).project(camera);
        // Behind the eye, project() mirrors the point onto the screen.
        if (_head.z < 1) {
          x = _head.x * this.halfW;
          y = -_head.y * this.halfH;
        }
      }
    }
    this.smartLocked.set(v?.lock != null);
    this.snapX = damp(this.snapX, x, 34, dt);
    this.snapY = damp(this.snapY, y, 34, dt);
    const q = Math.abs(this.snapX) + Math.abs(this.snapY) < 0.3 ? '' : `translate3d(${this.snapX.toFixed(1)}px,${this.snapY.toFixed(1)}px,0)`;
    if (q !== this.snapQ) {
      this.snapQ = q;
      this.reticle.style.transform = q;
    }
  }

  /**
   * The Auto Sear's circle: the cone the next round will use, at the camera's real FOV each frame (hip, aimed or zoomed), so
   * every round lands inside it. 0 hides it.
   */
  private updateSear(cone: number): void {
    const camera = this.ctx.render.camera;
    const on = cone > 0 && camera instanceof THREE.PerspectiveCamera;
    this.searShown.set(on);
    if (!on) return;
    const r = searRingPx(cone, camera.fov, this.halfH);
    if (Math.abs(r - this.searR) < 0.25) return;
    this.searR = r;
    const st = this.searRing.style;
    st.width = st.height = searDiamCss(r);
    st.left = st.top = searOffCss(r);
  }

  /** The left gun's crosshair: hidden at rest, shown only while actively marking or firing locks and snapped onto its head. */
  private updateTwin(v: SmartAimView | null, dt: number): void {
    const active = v !== null && v.lock !== null && (v.phase === 'painting' || v.phase === 'firing' || v.phase === undefined);
    this.twinShown.set(active);
    if (!active || !v || !v.lock) {
      this.twinLocked.set(false);
      this.twinX = 0;
      this.twinY = 0;
      if (this.twinQ !== '') {
        this.twinQ = '';
        this.twin.style.transform = '';
      }
      return;
    }
    let x = -TWIN_REST;
    let y = 0;
    const camera = this.ctx.render.camera;
    if (camera instanceof THREE.PerspectiveCamera) {
      _head.copy(v.lock).project(camera);
      if (_head.z < 1) {
        x = _head.x * this.halfW;
        y = -_head.y * this.halfH;
      }
    }
    this.twinLocked.set(true);
    this.twinX = damp(this.twinX, x, 34, dt);
    this.twinY = damp(this.twinY, y, 34, dt);
    const q = `translate3d(${this.twinX.toFixed(1)}px,${this.twinY.toFixed(1)}px,0)`;
    if (q !== this.twinQ) {
      this.twinQ = q;
      this.twin.style.transform = q;
    }
  }

  private updateArcs(dt: number): void {
    if (this.activeArcs === 0) return;
    const { player } = this.ctx;
    const facing = Math.atan2(player.forward.x, -player.forward.z);
    for (const arc of this.arcs) {
      if (arc.life <= 0) continue;
      arc.life -= dt;
      if (arc.life <= 0) {
        this.activeArcs--;
        arc.el.style.opacity = '0';
        arc.el.style.display = 'none';
        arc.angleQ = arc.scaleQ = NaN;
        arc.opQ = -1;
        continue;
      }
      // The arc tracks the source as you turn, so spinning toward it still points the right way.
      _toSource.copy(arc.from).sub(player.position);
      const source = Math.atan2(_toSource.x, -_toSource.z);
      const angle = wrapAngle(source - facing);
      const u = arc.life / ARC_LIFE;
      const pop = u > 0.92 ? 1.25 : 1;
      const angleQ = Math.round(((angle * 180) / Math.PI) * 10);
      const scaleQ = Math.round(arc.size * pop * 100);
      if (angleQ !== arc.angleQ || scaleQ !== arc.scaleQ) {
        arc.angleQ = angleQ;
        arc.scaleQ = scaleQ;
        arc.el.style.transform = `rotate(${angleQ / 10}deg) translate3d(0,-15.5rem,0) scale(${scaleQ / 100})`;
      }
      const opQ = u > 0.45 ? 100 : Math.round((u / 0.45) * 100);
      if (opQ !== arc.opQ) {
        arc.opQ = opQ;
        arc.el.style.opacity = opQ >= 100 ? '1' : (opQ / 100).toFixed(2);
      }
    }
  }

  /** Updates the katana directional slash/thrust crosshair overlay without per-frame DOM thrash. */
  private updateSlash(slash: KatanaSlashIndicator | null): void {
    const active = slash?.active === true;
    this.slashActive.set(active);
    this.slashThrust.set(active && slash!.mode === 'thrust');
    this.slashHeavy.set(active && (slash!.tier === 'heavy' || slash!.tier === 'charged'));
    this.slashCharged.set(active && slash!.tier === 'charged');
    this.slashInstant.set(slash?.instantReady === true);
    if (active && slash!.mode === 'slash') {
      const deg = Math.round(slash!.angleDeg);
      const q = Object.is(deg, -0) ? 0 : deg;
      if (q !== this.slashAngleQ) {
        this.slashAngleQ = q;
        this.slashArrow.style.transform = `rotate(${q}deg)`;
      }
    }
  }

  reset(): void {
    this.activeArcs = 0;
    for (const arc of this.arcs) {
      arc.life = 0;
      arc.angleQ = arc.scaleQ = NaN;
      arc.opQ = -1;
      arc.el.style.opacity = '0';
      arc.el.style.display = 'none';
    }
    this.slashActive.set(false);
    this.slashThrust.set(false);
    this.slashHeavy.set(false);
    this.slashCharged.set(false);
    this.slashInstant.set(false);
    if (!Number.isNaN(this.slashAngleQ)) {
      this.slashAngleQ = NaN;
      this.slashArrow.style.transform = '';
    }
    this.bloom = 0;
    this.locks.reset();
  }
}
