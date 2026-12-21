import * as THREE from 'three';
import { clamp } from '../core/math';
import type { GunnerSeat } from '../vehicles/seat';
import { CIRCUITS, ONLINE } from './ignition';
import type { FrameHullHud } from './parts';

const INK = '#9affcb', WHITE = '#d3fff1', DIM = '#65b598', AMBER = '#ffb550', RED = '#ff5840';
const W = 768, H = 288;
type Region = readonly [number, number, number, number];
export const GLASS = {
  arms: [0, 0, 225, 128], hull: [230, 0, 225, 128],
  heat: [460, 0, 100, 100], speed: [566, 0, 100, 100],
  left: [0, 134, 104, 56], right: [108, 134, 104, 56], drive: [216, 134, 82, 124],
  boot: [306, 134, 346, 42], keys: [306, 182, 456, 60],
  leftStrip: [0, 196, 206, 20], rightStrip: [0, 222, 206, 20],
  switches: [306, 248, 346, 22], bus: [670, 0, 84, 19], optic: [670, 25, 84, 19],
} as const satisfies Record<string, Region>;

/** All glass faces share a single upload. Values are laid out in local screen coordinates. */
export class InstrumentGlass {
  readonly material: THREE.MeshBasicMaterial;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly coating = new Map<Region, CanvasGradient>();
  private time = 0;
  private last = -1;
  private pressed = 0;
  private hint = '';
  private prompts: string[] = [];

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = W * 2;
    canvas.height = H * 2;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.ctx.scale(2, 2);
    this.ctx.textBaseline = 'middle';
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.generateMipmaps = false;
    map.minFilter = THREE.LinearFilter;
    this.material = new THREE.MeshBasicMaterial({ map, toneMapped: false, color: new THREE.Color(1.15, 1.18, 1.15) });
  }

  face(region: Region): THREE.PlaneGeometry {
    const [x, y, w, h] = region;
    const g = new THREE.PlaneGeometry(w, h);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (x + w * uv.getX(i)) / W, 1 - (y + h * (1 - uv.getY(i))) / H);
    }
    return g;
  }

  private text(value: string | number, x: number, y: number, size: number, color = INK, width = 250, right = false): void {
    const c = this.ctx;
    c.fillStyle = color;
    c.textAlign = right ? 'right' : 'left';
    c.font = 'bold ' + size + 'px Menlo, monospace';
    c.fillText(String(value), x, y, width);
  }

  private rect(x: number, y: number, w: number, h: number, color: string): void {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(x, y, w, h);
  }

  private bar(x: number, y: number, w: number, h: number, n: number, ratio: number, color = INK): void {
    const step = w / n;
    for (let i = 0; i < n; i++) this.rect(x + i * step, y, step - 1.5, h, i < Math.round(ratio * n) ? color : '#244740');
  }

  private begin(r: Region): void {
    const c = this.ctx;
    c.save();
    c.translate(r[0], r[1]);
    c.beginPath();
    c.rect(0, 0, r[2], r[3]);
    c.clip();
    this.rect(0, 0, r[2], r[3], '#061916');
  }

  private end(r: Region, progress = 1): void {
    const c = this.ctx;
    const [, , w, h] = r;
    for (let y = 1; y < h; y += 3) this.rect(0, y, w, .5, '#00000022');
    if (progress < 1) {
      const y = Math.floor(clamp(progress) * h);
      this.rect(0, y, w, h, '#030909');
      if (y > 1) this.rect(0, y - 2, w, 2, WHITE);
    }
    let reflection = this.coating.get(r);
    if (!reflection) {
      reflection = c.createLinearGradient(0, 0, w * .2, h);
      reflection.addColorStop(0, '#b7f4ff19');
      reflection.addColorStop(.46, '#b7f4ff05');
      reflection.addColorStop(.47, '#b7f4ff00');
      this.coating.set(r, reflection);
    }
    c.fillStyle = reflection;
    c.fillRect(0, 0, w, h);
    c.restore();
  }

  private dial(r: Region, value: number, hot: boolean, power: number): void {
    this.begin(r);
    const c = this.ctx;
    c.translate(50, 50);
    c.fillStyle = '#0b1518';
    c.fillRect(-50, -50, 100, 100);
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40 - .5) * 4.5;
      c.save();
      c.rotate(a);
      this.rect(-.7, -45, i % 5 ? 1 : 2, i % 5 ? 4 : 9, i >= 33 ? AMBER : INK);
      c.restore();
      if (!(i % 10)) this.text(i * (hot ? 2.5 : 1), Math.sin(a) * 31 - 6, -Math.cos(a) * 31, 9, INK);
    }
    this.text(hot ? 'TEMP' : 'M/S', -12, -15, 10, DIM);
    this.text(hot ? value + '%' : value, 16, 24, 17, hot && value >= 80 ? AMBER : WHITE, 34, true);
    c.translate(-50, -50);
    this.end(r, power);
  }

  private armament(seat: GunnerSeat, t: number): void {
    const weapons = seat.weapons;
    for (let i = 0; i < 2; i++) {
      const r = i ? GLASS.right : GLASS.left;
      const w = weapons[i]!;
      const load = w.reload ?? -1;
      this.begin(r);
      const separator = w.name.indexOf(' // ');
      this.text(separator < 0 ? w.name : w.name.slice(0, separator), 4, 9, 10, DIM, 96);
      this.text(w.ammo, 68, 30, 32, load >= 0 ? AMBER : w.ammo ? WHITE : RED, 64, true);
      this.text(w.max === 100 ? '%' : '/' + w.max, 99, 36, 13, INK, 28, true);
      this.bar(5, 48, 94, 4, 12, load >= 0 ? load : w.ammo / w.max, load >= 0 ? AMBER : INK);
      this.end(r, (t - .29 - i * .075) / .15);
    }
    this.begin(GLASS.arms);
    this.text('FIRE CONTROL', 6, 10, 12, WHITE);
    this.text(seat.overheated ? 'VENTING' : seat.marks.length ? 'PAINT ' + seat.marks.length : 'LINK / ' + weapons.length, 218, 10, 11, AMBER, 85, true);
    this.rect(4, 18, 217, 1, DIM);
    const step = 104 / weapons.length;
    for (let i = 0; i < weapons.length; i++) {
      const w = weapons[i]!, y = 21 + step * i;
      const load = w.reload ?? -1;
      const color = load >= 0 ? AMBER : w.ammo > 0 ? INK : RED;
      this.text(w.name, 5, y + step * .38, step < 20 ? 11 : 13, color, 170);
      this.text(w.ammo, 218, y + step * .38, step < 20 ? 13 : 16, color, 36, true);
      this.bar(5, y + step - 5, 215, 3, 24, load >= 0 ? load : w.ammo / w.max, color);
    }
    this.end(GLASS.arms, (t - .17) / .33);
    this.begin(GLASS.leftStrip);
    this.text('SPIN', 2, 10, 11, DIM);
    this.bar(36, 4, 168, 12, 36, seat.spin, AMBER);
    this.end(GLASS.leftStrip, (t - .27) / .15);
  }

  private chassis(seat: GunnerSeat, h: FrameHullHud): void {
    const t = h.boot, hull = h.hp / h.max;
    const c = this.ctx;
    this.begin(GLASS.hull);
    for (let x = 4; x < 92; x += 9) this.rect(x, 3, .6, 122, '#235045');
    for (let y = 4; y < 126; y += 9) this.rect(4, y, 88, .6, '#235045');
    // Projected armour sections. Each damaged plate has the same colour as its telemetry.
    const shade = (v: number) => v <= .25 ? RED : v < .55 ? AMBER : INK;
    const plate = (x: number, y: number, w: number, height: number, level: number) => {
      c.strokeStyle = shade(level);
      c.lineWidth = 1.2;
      this.rect(x, y, w, height, shade(level) + '42');
      c.strokeRect(x, y, w, height);
    };
    plate(36, 13, 20, 10, hull);
    plate(28, 26, 36, 29, h.rearFlash > .1 ? 0 : hull);
    this.rect(34, 32, 24, 4, AMBER);
    plate(36, 58, 20, 9, hull);
    plate(64, 7, 19, 14, h.pod);
    for (const s of [-1, 1]) {
      const leg = s < 0 ? h.leftLeg : h.rightLeg;
      plate(37 + 29 * s, 26, 18, 16, hull);
      plate(40 + 32 * s, 45, 12, 25, hull);
      if (h.gait === 'wheels' || h.gait === 'treads') {
        plate(31 + 21 * s, 71, 30, 46, leg);
        for (let i = 0; i < 5; i++) this.rect(33 + 21 * s, 75 + i * 9, 26, 2, shade(leg));
      } else if (h.gait === 'hover') {
        plate(28 + 20 * s, 72, 36, 17, leg);
      } else {
        plate(39 + 14 * s, 70, 14, 16, leg);
        plate(39 + 19 * s, 89, 14, 22, leg);
        plate(35 + 21 * s, 114, 22, 6, leg);
        if (h.gait === 'spider' || h.gait === 'aeroQuad') plate(41 + 35 * s, 76, 10, 31, leg);
      }
    }
    this.text(h.stagger ? 'STAGGER' : h.strain ? 'STRAIN' : 'ARMOUR', 99, 11, 11, h.stagger ? RED : DIM);
    if (h.stagger || h.strain) this.bar(100, 121, 120, 5, 16, h.stagger || h.strain || 0, AMBER);
    this.text('/' + h.max, 221, 11, 12, DIM, 54, true);
    this.text(h.hp, 99, 35, 34, shade(hull), 120);
    this.bar(100, 55, 121, 7, 17, hull, shade(hull));
    const part = (name: string, value: number, y: number) => {
      this.text(name, 100, y, 10, DIM);
      this.bar(132, y - 3, 53, 6, 9, value, shade(value));
      this.text(Math.round(value * 100), 220, y, 12, shade(value), 32, true);
    };
    part('L', h.leftLeg, 76);
    part('R', h.rightLeg, 93);
    part('POD', h.pod, 110);
    this.end(GLASS.hull, (t - .08) / .28);
    this.begin(GLASS.drive);
    this.text(h.drive ?? 'DRV', 4, 10, 12, WHITE, 74);
    this.text(h.boost ?? '', 4, 27, 14, h.boosting ? AMBER : INK, 74);
    this.bar(4, 40, 75, 7, 10, h.reserve ?? 0);
    this.text('RNG', 4, 62, 10, DIM);
    this.text(Math.round(seat.range), 78, 62, 15, WHITE, 42, true);
    this.text('ALT', 4, 83, 10, DIM);
    this.text(Math.round(seat.altitude), 78, 83, 15, WHITE, 42, true);
    this.text('MAG', 4, 104, 10, DIM);
    this.text(seat.zoomed ? '2.0' : '1.0', 78, 104, 14, WHITE, 42, true);
    this.end(GLASS.drive, (t - .39) / .2);
    this.begin(GLASS.rightStrip);
    this.text('FUEL', 2, 10, 11, DIM);
    this.bar(34, 4, 124, 12, 25, h.reserve ?? 0);
    this.text(Math.round((h.reserve ?? 0) * 100) + '%', 204, 10, 12, WHITE, 43, true);
    this.end(GLASS.rightStrip, (t - .24) / .22);
  }

  update(seat: GunnerSeat, h: FrameHullHud, hint: string, pressed: number, dt: number): void {
    const t = h.boot;
    if (t === 0) {
      if (this.last !== 0) {
        this.rect(0, 0, W, H, '#030909');
        this.material.map!.needsUpdate = true;
        this.last = 0;
      }
      return;
    }
    if (t === this.last && !dt && this.pressed === pressed && this.hint === hint) return;
    this.time += dt;
    if (t >= 1 && this.last === 1 && this.time < 1 / 24 && hint === this.hint && pressed === this.pressed) return;
    this.pressed = pressed;
    this.time = 0;
    this.last = t;
    this.armament(seat, t);
    this.chassis(seat, h);
    this.dial(GLASS.heat, Math.round(seat.heat * 100), true, (t - .12) / .22);
    this.dial(GLASS.speed, h.speed ?? 0, false, (t - .16) / .22);
    // Independent lamp banks chase as their contacts close. Once online they report
    // actual damage and targeting state, even when the startup controls have stowed.
    this.begin(GLASS.bus);
    this.bar(3, 4, 79, 11, 5, t < ONLINE ? t / ONLINE : h.hp / h.max, h.hp < h.max * .3 ? RED : AMBER);
    this.end(GLASS.bus, (t - .12) / .05);
    this.begin(GLASS.optic);
    this.bar(3, 4, 79, 11, 5, clamp((t - .4) / .4), h.focus ? INK : AMBER);
    this.end(GLASS.optic, (t - .55) / .08);
    if (t < 1) this.startup(t);
    this.controls(hint, pressed, t);
    this.material.map!.needsUpdate = true;
  }

  private startup(t: number): void {
    this.begin(GLASS.boot);
    const online = t >= ONLINE;
    let message = 'HATCH INTERLOCK';
    for (const circuit of CIRCUITS) if (t >= circuit.at) message = circuit.status;
    this.text(online ? 'D4   /   ONLINE' : message, 7, 12, 14, online ? INK : AMBER, 204);
    this.text('SYS-04', 337, 12, 12, DIM, 80, true);
    this.bar(7, 25, 332, 10, 44, t / ONLINE, online ? INK : AMBER);
    this.end(GLASS.boot, t / .05);
    this.begin(GLASS.switches);
    for (let i = 0; i < CIRCUITS.length; i++) {
      const circuit = CIRCUITS[i]!;
      const x = 17 + i * 68;
      this.rect(x, 4, 9, 13, t >= circuit.at ? INK : AMBER);
      this.text(circuit.name, x + 14, 11, 13, WHITE);
    }
    this.end(GLASS.switches, (t - .035) / .045);
  }

  private controls(hint: string, pressed: number, t: number): void {
    if (this.hint !== hint) {
      this.hint = hint;
      this.prompts = hint.toUpperCase().split(' // ');
    }
    this.begin(GLASS.keys);
    const split = Math.ceil(this.prompts.length / 2);
    for (let i = 0; i < this.prompts.length; i++) {
      const width = 452 / (i < split ? split : this.prompts.length - split);
      const x = 3 + (i % split) * width, y = i < split ? 3 : 32;
      const held = !!(pressed & (1 << i));
      this.rect(x, y, width - 3, 24, held ? AMBER : '#223633');
      this.text(this.prompts[i]!, x + 4, y + 12, 13, held ? '#091815' : i < split ? WHITE : AMBER, width - 12);
    }
    this.end(GLASS.keys, (t - .41) / .14);
  }
}
