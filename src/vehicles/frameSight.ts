/**
 * The Distraint Frame's sight, drawn on one small canvas round the aim point: the strokes of `sightShapes.ts`, the held
 * shoulder weapon's name and count, the T lock's brackets, hits, the change of ammunition, and what the pilot is waiting
 * for. It looks like the cab's own tubes: green phosphor, the colours a hair apart, scan lines, and a trail that a second
 * canvas, a third of the size, keeps under it. The chase view has the same sight with less of the tube.
 *
 * The aim point is the one thing nothing here may move: its pip is painted last, straight, at the middle.
 */
import * as THREE from 'three';
import type { MissileTarget } from '../core/gameplay';
import { clamp } from '../core/math';
import { GLASS_NAMES, MOUNT_NAMES, READY_SECONDS, type Wait } from '../frame/pilotSight';
import type { FrameHullHud } from '../frame/parts';
import { FlashSetting } from '../render/post/PostState';
import type { HitKind } from '../ui/hud/crosshair';
import { clampOn, INK, LOCK, LOCKS, pose, STROKES, Strokes, TAU, AMBER, RED, WHITE, type SightClock } from './sightShapes';

/** The canvas round the aim point, in sight units. */
const LEFT = 250, RIGHT = 250, UP = 170, DOWN = 240;
const W = LEFT + RIGHT, H = UP + DOWN;
/** The trail's canvas, against the sight's own size in CSS pixels. */
const GLOW = 1 / 3;
const COLORS = ['#9affcb', '#ffb550', '#ff5840', '#e6fff6'] as const;
/** The strokes have no plate behind them: a deeper green and amber, which a bright sky cannot wash out. */
const BEAMS = ['#3dffa0', '#ffa41f', '#ff4a30', '#f2fffa'] as const;
const EDGE = '#00140eb0', PLATE = '#03110cb8';
const SHADES = 5;
const FONT = 'px Menlo, "DejaVu Sans Mono", monospace';
const TYPE_RATE = 70;

/** Everyone marked and the key ready to go up: red, not amber. */
const PAINTED: ReadonlySet<string> = new Set(['pod6', 'storm', 'plasmaMissiles']);

const _p = new THREE.Vector3();
const quiet = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

/** Whole numbers and tenths as text, made once each. */
const whole: string[] = [], tenths: string[] = [];
const int = (n: number): string => whole[n = Math.max(0, Math.round(n))] ??= String(n);
const tenth = (n: number): string => tenths[n = Math.max(0, Math.ceil(n * 10 - 1e-6))] ??= (n / 10).toFixed(1);

export class FrameSight {
  readonly el = document.createElement('canvas');
  readonly glow = document.createElement('canvas');
  /** 0..1 of the picture slipping, for the cab's own screens as well. */
  jolt = 0;
  private readonly strokes = new Strokes();
  private readonly clock: SightClock = { time: 0, turn: 0, boot: 1, stagger: 0, burst: 0, missileX: NaN, missileY: NaN };
  private readonly g = this.el.getContext('2d')!;
  private readonly t = this.glow.getContext('2d')!;
  private lines: CanvasPattern | null = null;
  /** CSS pixels a unit, and device pixels a unit. */
  private unit = 0;
  private scale = 1;
  private font = 0;
  private target: MissileTarget | null = null;
  private targetX = 0;
  private targetY = 0;
  private half = 0;
  private missed = 0;
  private hitLeft = 0;
  private hitTone: number = INK;
  private hitKill = false;
  private rest = 0;
  private hp = Infinity;
  private wasStaggered = false;
  private wasBoot = 1;
  private shape: string | null = null;
  private typed = 0;
  private sweep = 0;
  private noticeAge = 0;
  private noticeAmmo = '';
  private noticeLeft = 0;
  private shown = false;

  constructor() {
    this.el.className = 'fs';
    this.glow.className = 'fs fs-glow';
  }

  /** A shot of the pilot's told: crossed strokes at the aim, by what it did. */
  hit(kind: HitKind): void {
    this.hitKill = kind === 'kill' || (this.hitKill && this.hitLeft > 0);
    this.hitTone = this.hitKill ? RED : kind.startsWith('armor') ? AMBER : kind === 'head' ? WHITE : INK;
    this.hitLeft = this.hitKill ? 0.34 : 0.2;
    if (kind === 'kill') this.clock.burst = 1;
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    this.g.clearRect(0, 0, this.el.width, this.el.height);
    this.t.clearRect(0, 0, this.glow.width, this.glow.height);
    this.target = null;
    this.hp = Infinity;
    this.jolt = this.hitLeft = 0;
  }

  update(h: FrameHullHud, range: number, camera: THREE.Camera, width: number, height: number, dt: number): void {
    const calm = FlashSetting.reduced || !!quiet?.matches;
    if (!this.shown) {
      this.shown = true;
      this.wasBoot = h.boot;
      this.shape = null;
      pose(this.strokes, h.guns, this.clock);
      this.strokes.jump(0, STROKES, 0, 0, 1);
    }
    this.fit(width, height);
    this.think(h, camera, width, height, dt, calm);
    this.strokes.step(dt, calm);
    this.paint(h, range, dt, calm);
  }

  /** Follows the HUD's own size (its rem), but no smaller than text can be read at. */
  private fit(width: number, height: number): void {
    const unit = Math.max(0.84, Math.min(width / 1440, height / 810)), dpr = Math.min(2, devicePixelRatio || 1);
    if (unit === this.unit && this.scale === unit * dpr) return;
    this.unit = unit;
    this.scale = unit * dpr;
    const css = this.el.style, low = this.glow.style;
    css.width = low.width = `${W * unit}px`;
    css.height = low.height = `${H * unit}px`;
    css.left = low.left = `calc(50% - ${LEFT * unit}px)`;
    css.top = low.top = `calc(50% - ${UP * unit}px)`;
    this.el.width = Math.round(W * this.scale);
    this.el.height = Math.round(H * this.scale);
    this.glow.width = Math.round(W * unit * GLOW);
    this.glow.height = Math.round(H * unit * GLOW);
    this.font = 0;
    // One dark line in three CSS pixels.
    const tile = document.createElement('canvas'), pitch = Math.max(2, Math.round(3 * dpr));
    tile.width = 4;
    tile.height = pitch;
    const c = tile.getContext('2d')!;
    c.fillStyle = '#000';
    c.fillRect(0, 0, 4, Math.max(1, Math.round(pitch / 3)));
    this.lines = this.g.createPattern(tile, 'repeat');
  }

  private think(h: FrameHullHud, camera: THREE.Camera, width: number, height: number, dt: number, calm: boolean): void {
    const c = this.clock, s = this.strokes, guns = h.guns;
    const spin = guns ? Math.max(guns.arms[0].spin, guns.arms[1].spin) : 0;
    if (!calm) {
      c.time += dt;
      c.turn = (c.turn + dt * (0.16 + spin * 3.2)) % TAU;
    }
    c.boot = h.boot;
    c.stagger = calm ? 0 : h.stagger ?? 0;
    c.burst = calm ? 0 : Math.max(0, c.burst - dt * 4);
    this.hitLeft = Math.max(0, this.hitLeft - dt);

    // The missile on its wire, from the aim point in sight units.
    c.missileX = c.missileY = NaN;
    if (guns?.cue.at) {
      _p.copy(guns.cue.at).project(camera);
      if (_p.z < 1) {
        const x = _p.x * width / 2 / this.unit, y = -_p.y * height / 2 / this.unit, k = Math.min(1, 86 / Math.max(1, Math.abs(x)), 46 / Math.max(1, Math.abs(y)));
        c.missileX = x * k;
        c.missileY = y * k;
      }
    }
    pose(s, guns, c);
    this.track(h, camera, width, height, dt);

    // A new weapon under the key: its name types itself on, and a line runs down the glass.
    const shape = guns?.kind ?? null;
    if (shape !== this.shape) {
      this.shape = shape;
      this.typed = 0;
      this.sweep = calm ? 0 : 1;
      if (shape) this.slip(0.55, calm);
    }
    this.typed += dt * TYPE_RATE;
    this.sweep = Math.max(0, this.sweep - dt * 3.4);

    // The picture slips when the cab is hit or thrown, and as the tube strikes.
    if (h.hp < this.hp - h.max * 0.004) this.slip(clamp(0.45 + (this.hp - h.hp) / h.max * 6), calm);
    this.hp = h.hp;
    const staggered = !!h.stagger;
    if (staggered && !this.wasStaggered) this.slip(1, calm, true);
    this.wasStaggered = staggered;
    if (h.boot < 1 && this.wasBoot < 0.12 && h.boot >= 0.12) this.slip(0.8, calm, true);
    this.wasBoot = h.boot;
    this.jolt = calm ? 0 : Math.max(0, this.jolt - dt * 4.2);
    this.rest = Math.max(0, this.rest - dt);

    const n = h.loaded;
    if (!n || n.left <= 0) this.noticeAmmo = '';
    else {
      if (n.ammo !== this.noticeAmmo || n.left > this.noticeLeft + 0.01) {
        this.noticeAmmo = n.ammo;
        this.noticeAge = 0;
      } else this.noticeAge += dt;
      this.noticeLeft = n.left;
    }
  }

  /** Never more than one slip in 0.7 s, so fire on the hull cannot make the glass flicker. */
  private slip(by: number, calm: boolean, now = false): void {
    if (calm || (this.rest > 0 && !now)) return;
    this.rest = 0.7;
    this.jolt = Math.max(this.jolt, by);
  }

  private track(h: FrameHullHud, camera: THREE.Camera, width: number, height: number, dt: number): void {
    const s = this.strokes, target = h.target?.alive ? h.target : null;
    if (target) {
      _p.copy(target.center);
      _p.y += target.aimLift ?? 0;
      const away = _p.distanceTo(camera.position);
      _p.project(camera);
      const ahead = _p.z < 1;
      this.targetX = ahead ? clamp(_p.x * width / 2 / this.unit, -LEFT + 40, RIGHT - 40) : 0;
      this.targetY = ahead ? clamp(-_p.y * height / 2 / this.unit, -UP + 40, UP - 40) : 0;
      const look = (camera as THREE.PerspectiveCamera).projectionMatrix.elements[5]!;
      this.half = clamp(((target.paintRadius ?? 0.6) + 0.7) * look / away * height / 2 / this.unit, 17, 90);
      clampOn(s, this.targetX, this.targetY, this.half);
      // In from the edge of the sight, all four at once.
      if (target !== this.target) s.jump(LOCK, LOCKS, this.targetX, this.targetY, 1 + 110 / this.half);
      this.missed = 0;
    } else if (this.target) {
      s.scatter(LOCK, LOCKS, this.targetX, this.targetY, 2.1);
    } else if (h.focus && !this.missed) {
      // Nobody there: the brackets come half way, find nothing and fall open.
      this.missed = 0.16;
      clampOn(s, 0, 0, 34);
      s.jump(LOCK, LOCKS, 0, 0, 3);
    } else if (this.missed > 0) {
      this.missed -= dt;
      if (this.missed <= 0) {
        this.missed = -1;
        s.scatter(LOCK, LOCKS, 0, 0, 2);
      }
    } else if (!h.focus) this.missed = 0;
    this.target = target;
  }

  // ---- the painting ------------------------------------------------------------------------------------------------

  /** Every stroke once, in as few paths as its colours and shades allow: in its own colour, or all in the one just set. */
  private trace(width: number, own: boolean, alpha: number, grow: number): void {
    const { at, tone } = this.strokes, g = this.g, tear = this.jolt * 13;
    g.lineWidth = width;
    for (let hue = 0; hue < COLORS.length; hue++) {
      if (own) g.strokeStyle = BEAMS[hue]!;
      for (let shade = 1; shade <= SHADES; shade++) {
        let open = false;
        for (let i = 0; i < STROKES; i++) {
          const k = i * 6;
          if (tone[i] !== hue || Math.min(SHADES, Math.round(at[k + 5]! * SHADES)) !== shade) continue;
          if (!open) {
            g.beginPath();
            open = true;
          }
          let x1 = at[k]! * grow, x2 = at[k + 2]! * grow;
          const y1 = at[k + 1]! * grow, y2 = at[k + 3]! * grow, bulge = at[k + 4]!;
          if (tear > 0.1) {
            const slip = this.shear((y1 + y2) / 2) * tear;
            x1 += slip;
            x2 += slip;
          }
          g.moveTo(x1, y1);
          if (Math.abs(bulge) < 0.012) g.lineTo(x2, y2);
          else {
            const dx = x2 - x1, dy = y2 - y1, u = (1 - bulge * bulge) / (4 * bulge);
            const cx = (x1 + x2) / 2 - dy * u, cy = (y1 + y2) / 2 + dx * u;
            const a0 = Math.atan2(y1 - cy, x1 - cx);
            g.arc(cx, cy, Math.hypot(x1 - cx, y1 - cy), a0, a0 + 4 * Math.atan(bulge), bulge < 0);
          }
        }
        if (!open) continue;
        g.globalAlpha = Math.sqrt(shade / SHADES) * alpha;
        g.stroke();
      }
    }
  }

  /** Which way the scan line at `y` slips, -1..1: bands ten units deep, new ones a few times a second. */
  private shear(y: number): number {
    const v = Math.sin(Math.floor(y / 10) * 78.2 + Math.floor(this.clock.time * 14) * 12.9) * 43758.5;
    return (v - Math.floor(v)) * 2 - 1;
  }

  private text(value: string, x: number, y: number, size: number, tone: number, align: CanvasTextAlign = 'left', alpha = 1): void {
    const g = this.g;
    if (size !== this.font) {
      this.font = size;
      g.font = 'bold ' + size + FONT;
    }
    if (g.textAlign !== align) g.textAlign = align;
    g.globalAlpha = alpha;
    g.fillStyle = COLORS[tone]!;
    g.fillText(value, x + (this.jolt > 0.02 ? this.shear(y) * this.jolt * 9 : 0), y);
  }

  private plate(x: number, y: number, w: number, h: number): void {
    const g = this.g;
    g.globalAlpha = 1;
    g.fillStyle = PLATE;
    g.fillRect(x, y, w, h);
  }

  private paint(h: FrameHullHud, range: number, dt: number, calm: boolean): void {
    const g = this.g, k = this.scale;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, this.el.width, this.el.height);
    g.setTransform(k, 0, 0, k, LEFT * k, UP * k);
    g.textBaseline = 'middle';
    g.lineCap = 'butt';
    const cab = !h.external;
    // A dark edge, the red and blue guns a hair out of true about the aim point, then the green on top.
    g.strokeStyle = EDGE;
    this.trace(5, false, 1, 1);
    const fringe = cab ? 0.008 : 0.004;
    g.strokeStyle = '#ff2f50';
    this.trace(1.7, false, cab ? 0.5 : 0.3, 1 + fringe);
    g.strokeStyle = '#2f7dff';
    this.trace(1.7, false, cab ? 0.6 : 0.35, 1 - fringe);
    this.trace(2.2, true, 1, 1);
    this.crosses();
    this.words(h, range, calm);
    if (this.sweep > 0) {
      g.globalAlpha = 0.22 * Math.min(1, this.sweep * 2);
      g.fillStyle = COLORS[INK];
      g.fillRect(-126, -120 + (1 - this.sweep) * 250, 252, 2.4);
    }
    // The raster over all of it, before the pip.
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'destination-out';
    g.globalAlpha = cab ? 0.3 : 0.16;
    g.fillStyle = this.lines!;
    g.fillRect(0, 0, this.el.width, this.el.height);
    g.globalCompositeOperation = 'source-over';
    this.trail(dt, cab, calm);
    g.setTransform(k, 0, 0, k, LEFT * k, UP * k);
    g.globalAlpha = 1;
    g.fillStyle = '#00140e';
    g.fillRect(-2.5, -2.5, 5, 5);
    g.fillStyle = COLORS[WHITE];
    g.fillRect(-1.5, -1.5, 3, 3);
  }

  /** The phosphor: a small copy of each frame laid over the fading ones before it, blurred by being drawn three times its size. */
  private trail(dt: number, cab: boolean, calm: boolean): void {
    const t = this.t, w = this.glow.width, h = this.glow.height;
    t.globalCompositeOperation = 'destination-out';
    t.globalAlpha = calm ? 1 : 1 - Math.exp(-dt * 13);
    t.fillRect(0, 0, w, h);
    t.globalCompositeOperation = 'source-over';
    // Laid on by time, so the glow is as bright at any frame rate.
    t.globalAlpha = (cab ? 0.85 : 0.5) * (calm ? 0.7 : 1 - Math.exp(-dt * 20));
    t.drawImage(this.el, 0, 0, w, h);
  }

  private crosses(): void {
    if (this.hitLeft <= 0) return;
    const g = this.g, whole = this.hitKill ? 0.34 : 0.2, left = this.hitLeft / whole, out = 8 + (1 - left) * (this.hitKill ? 12 : 5);
    const long = this.hitKill ? 13 : 8;
    for (let pass = 0; pass < 2; pass++) {
      g.beginPath();
      for (let i = 0; i < 4; i++) {
        const x = i & 1 ? 0.707 : -0.707, y = i & 2 ? 0.707 : -0.707;
        g.moveTo(x * out, y * out);
        g.lineTo(x * (out + long), y * (out + long));
      }
      g.globalAlpha = Math.min(1, left * 2.2);
      g.lineWidth = pass ? 2.4 : 4.8;
      g.strokeStyle = pass ? COLORS[this.hitTone]! : EDGE;
      g.stroke();
    }
  }

  private words(h: FrameHullHud, range: number, calm: boolean): void {
    const guns = h.guns;
    if (h.boot >= 0.68) {
      const x = guns?.kind ? 136 : 80, metres = range > 0 && range < 995 ? int(range) : '---';
      this.plate(x - 4, -7, metres.length * 7.3 + 16, 15);
      this.text(metres, x, 1, 12, INK);
      this.text('M', x + metres.length * 7.3 + 1, 1, 12, INK, 'left', 0.7);
    }
    if (guns?.kind) this.callout(h);
    if (h.stagger) {
      this.plate(-54, -88, 108, 16);
      this.text('STAGGERED', 0, -80, 13, RED, 'center');
      this.meter(-54, -70, 108, 4, h.stagger, RED);
    } else if (this.target) {
      // Over the target, or under it where it would cover the aim point as the view comes round.
      const above = this.targetY - this.half - 12;
      const y = Math.abs(above) < 24 && Math.abs(this.targetX) < 50 ? this.targetY + this.half + 12 : above;
      this.plate(this.targetX - 40, y - 8, 80, 15);
      this.text(h.focus!, this.targetX, y, 12, WHITE, 'center');
    } else if (h.focus) {
      this.plate(-40, -62, 80, 15);
      this.text(h.focus, 0, -54, 12, AMBER, 'center');
    }
    if (this.el.closest('.hud-no-weapons')) return; // "Weapons & ammo" off in the settings
    let y = guns?.kind ? 112 : 84;
    if (this.noticeAmmo) y = this.notice(h, y, calm);
    if (guns) for (const w of guns.waits) if (w.state) y = this.wait(w, y, calm);
  }

  /** The held weapon by name, on a line drawn out from the ring. */
  private callout(h: FrameHullHud): void {
    const g = this.g, guns = h.guns!, cue = guns.cue, wait = guns.waits[2 + guns.slot]!;
    const name = GLASS_NAMES[guns.kind!][0];
    const long = Math.max(108, name.length * 9.1 + 8, (cue.word.length + (cue.max > 1 ? 4 : cue.range >= 0 ? 5 : 0)) * 7.3 + 8);
    const drawn = clamp(this.typed / 16);
    g.globalAlpha = 1;
    for (let pass = 0; pass < 2; pass++) {
      g.beginPath();
      g.moveTo(88, -84);
      g.lineTo(88 + 18 * Math.min(1, drawn * 2), -84 - 18 * Math.min(1, drawn * 2));
      if (drawn > 0.5) g.lineTo(106 + long * (drawn - 0.5) * 2, -102);
      g.lineWidth = pass ? 1.6 : 4;
      g.strokeStyle = pass ? COLORS[INK] : EDGE;
      g.stroke();
    }
    const n = Math.floor(this.typed) - 6;
    if (n <= 0) return;
    this.plate(106, -138, long, 34);
    this.text(MOUNT_NAMES[2 + guns.slot]!, 110, -130, 11, INK, 'left', 0.85);
    this.text(n < name.length ? name.slice(0, n) : name, 110, -114, 15, WHITE);
    if (n < 6) return;
    const down = wait.state === 1 && !cue.live;
    const counted = !down && cue.max > 1, word = down ? wait.word : cue.word;
    if (!word && !counted) return;
    this.plate(106, -99, long, 17);
    const tone = down ? AMBER : cue.good ? PAINTED.has(guns.kind!) ? RED : AMBER : guns.kind === 'mirv' ? RED : INK;
    let x = 110;
    if (counted) {
      const count = int(cue.count);
      this.text(count, x, -90, 12, tone);
      x += count.length * 7.3;
      this.text('/', x, -90, 12, tone, 'left', 0.6);
      this.text(int(cue.max), x + 7.3, -90, 12, tone);
      x += 7.3 * (1 + int(cue.max).length) + 7;
    } else if (!down && cue.range >= 0) {
      const metres = int(cue.range);
      this.text(metres, x, -90, 12, tone);
      this.text('M', x + metres.length * 7.3 + 1, -90, 12, tone, 'left', 0.7);
      x += metres.length * 7.3 + 17;
    }
    this.text(word, x, -90, 12, tone);
    // The seconds a shell or a missile has to go.
    if (cue.seconds >= 0 && !down) {
      const seconds = tenth(cue.seconds);
      this.plate(106, -80, long, 16);
      this.text(seconds, 110, -72, 12, tone);
      this.text('S', 110 + seconds.length * 7.3 + 1, -72, 12, tone, 'left', 0.7);
    }
  }

  private meter(x: number, y: number, w: number, h: number, level: number, tone: number, cells = 12): void {
    const g = this.g, step = w / cells, lit = Math.round(level * cells);
    g.fillStyle = COLORS[tone]!;
    for (let pass = 0; pass < 2; pass++) {
      g.globalAlpha = pass ? 0.24 : 1;
      for (let i = pass ? lit : 0; i < (pass ? cells : lit); i++) g.fillRect(x + i * step, y, step - 1.6, h);
    }
  }

  /** `> R.SHOULDER // ROTARY POD` and `LOAD: INCENDIARY`, a letter at a time with the cursor after it. */
  private notice(h: FrameHullHud, y: number, calm: boolean): number {
    const n = h.loaded!, g = this.g, first = n.mount.length + n.weapon.length + 6, second = n.ammo.length + 6;
    const wide = Math.max(first * 7.3, second * 10.9) + 26, x = -wide / 2;
    const at = calm ? 99 : Math.floor(this.noticeAge * 95);
    g.globalAlpha = 1;
    this.plate(x, y - 10, wide, 44);
    // The readout's own corners.
    g.strokeStyle = COLORS[INK];
    g.lineWidth = 1.5;
    g.beginPath();
    for (let i = 0; i < 4; i++) {
      const cx = i & 1 ? x + wide : x, cy = i & 2 ? y + 34 : y - 10, dx = i & 1 ? -8 : 8, dy = i & 2 ? -8 : 8;
      g.moveTo(cx + dx, cy);
      g.lineTo(cx, cy);
      g.lineTo(cx, cy + dy);
    }
    g.stroke();
    let from = 0;
    from = this.type('> ', x + 13, y, 12, from, at, 0);
    from = this.type(n.mount, x + 13, y, 12, from, at, 2);
    from = this.type(' // ', x + 13, y, 12, from, at, from);
    this.type(n.weapon, x + 13, y, 12, from, at, from);
    const two = at - 4;
    this.type('LOAD: ', x + 13, y + 20, 18, 0, two, 0);
    this.type(n.ammo, x + 13, y + 20, 18, 6, two, 6, WHITE);
    if (two >= 0 && (calm || two < second || Math.floor(this.noticeAge * 5) % 2 === 0)) {
      g.globalAlpha = 1;
      g.fillStyle = COLORS[WHITE];
      g.fillRect(x + 14 + Math.min(two, second) * 10.84, y + 12, 9, 16);
    }
    return y + 56;
  }

  /** `value` as the characters from `from` on of a line typed as far as `at`. Answers where the next one starts. */
  private type(value: string, x: number, y: number, size: number, from: number, at: number, column: number, tone: number = INK): number {
    const n = Math.min(value.length, at - from);
    if (n > 0) this.text(n < value.length ? value.slice(0, n) : value, x + column * size * 0.602, y, size, tone);
    return from + value.length;
  }

  /** A line of what is not ready: its key and name, how far along, and the seconds to go. Pulled on too soon, it jumps. */
  private wait(w: Wait, y: number, calm: boolean): number {
    const ready = w.state === 2, hot = w.kick > 0;
    const hop = hot && !calm ? Math.sin(w.kick * 22) * 5 * w.kick : 0;
    const tone = ready || hot ? WHITE : AMBER;
    const g = this.g;
    this.plate(-160, y - 8, 320, 17);
    if (hot || ready) {
      g.globalAlpha = ready ? 0.3 * clamp(w.flash / READY_SECONDS) : 0.75 * w.kick;
      g.fillStyle = COLORS[ready ? INK : RED]!;
      g.fillRect(-160, y - 8, 320, 17);
    }
    this.text(w.name, -22 + hop, y + 0.5, 13, tone, 'right');
    this.text(w.key, -155 + hop, y + 0.5, 13, tone, 'left', 0.8);
    if (w.progress >= 0) this.meter(-15 + hop, y - 4, 76, 8, w.progress, tone);
    this.text(w.word, 67 + hop, y + 0.5, 13, tone);
    if (!ready && w.left >= 0) this.text(tenth(w.left), 155 + hop, y + 0.5, 13, tone, 'right');
    return y + 18;
  }
}
