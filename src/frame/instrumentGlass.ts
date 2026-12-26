import * as THREE from 'three';
import { clamp } from '../core/math';
import type { GunnerSeat } from '../vehicles/seat';
import { CIRCUITS, ONLINE } from './ignition';
import type { FrameHullHud } from './parts';

const INK = '#9affcb', WHITE = '#d3fff1', DIM = '#65b598', AMBER = '#ffb550', RED = '#ff5840';
const W = 768, H = 268;
type Region = readonly [number, number, number, number];
export const GLASS = {
  arms: [0, 0, 200, 214], hull: [204, 0, 225, 128], fuel: [204, 132, 206, 20],
  speed: [433, 0, 100, 100], drive: [537, 0, 82, 124],
  bus: [623, 0, 84, 19], optic: [623, 23, 84, 19],
  boot: [414, 132, 346, 42], switches: [414, 178, 346, 22],
  keys: [0, 218, 616, 46],
} as const satisfies Record<string, Region>;

/** The tube: the red and blue guns a hair out of true, a soft copy of whatever is lit round it, and the raster over both.
 * `jolt` slips the lines sideways for a moment when the cab takes a hit. */
const TUBE = `
  vec2 px = vec2(1. / ${W}., 1. / ${H}.);
  float row = floor(vMapUv.y * ${H}. / 3.);
  vec2 at = vMapUv + vec2(px.x * jolt * 9. * (fract(sin(row * 12.99) * 437.5) - .5), 0.);
  vec3 lit = vec3(texture2D(map, at + vec2(px.x * .34, 0.)).r, texture2D(map, at).g, texture2D(map, at - vec2(px.x * .34, 0.)).b);
  vec3 halo = texture2D(map, at + px * vec2(2.6, .8)).rgb + texture2D(map, at - px * vec2(2.6, .8)).rgb
    + texture2D(map, at + px * vec2(-.8, 2.6)).rgb + texture2D(map, at + px * vec2(.8, -2.6)).rgb;
  float raster = .9 + .13 * cos(vMapUv.y * ${(H * 2 * Math.PI / 3).toFixed(2)});
  diffuseColor.rgb *= lit * raster + halo * halo * .06;`;

/** All glass faces share a single upload. Values are laid out in local screen coordinates. */
export class InstrumentGlass {
  readonly material: THREE.MeshBasicMaterial;
  /** 0..1 of the picture slipping, set by the sight as it takes a hit. */
  readonly jolt = { value: 0 };
  private readonly ctx: CanvasRenderingContext2D;
  private readonly coating = new Map<Region, CanvasGradient>();
  private time = 0;
  private last = -1;
  private pressed = 0;
  private hint = '';
  private prompts: string[] = [];
  private readonly colors: [string, string, string, string] = [INK, INK, INK, INK];
  private picture = 0;
  /** 0..1 of the Frame's picture come in, from the top. */
  private scan = 0;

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
    this.material.onBeforeCompile = shader => {
      shader.uniforms.jolt = this.jolt;
      shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'uniform float jolt;\nvoid main() {')
        .replace('#include <map_fragment>', TUBE);
    };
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

  /** Every trigger on one screen: the arms large, then the shoulders and the expansion. A row is its name, count and clock. */
  private armament(seat: GunnerSeat, t: number): void {
    const weapons = seat.weapons;
    this.begin(GLASS.arms);
    const unit = 210 / (3.4 + weapons.length - 2);
    let y = 3;
    for (let i = 0; i < weapons.length; i++) {
      const w = weapons[i]!, arm = i < 2, h = arm ? unit * 1.7 : unit;
      const load = w.reload ?? -1, dry = w.ammo <= 0;
      const color = load >= 0 && dry ? AMBER : dry ? RED : INK;
      const cut = w.name.indexOf(' // ');
      const name = cut < 0 ? w.name : w.name.slice(0, cut);
      if (i) this.rect(3, y - 1, 194, .7, '#2c6656');
      if (arm) {
        this.text(name, 5, y + 10, 14, load >= 0 ? AMBER : INK, 190);
        const of = w.max === 100 ? '%' : '/' + w.max;
        this.text(of, 195, y + h * .62, 13, INK, 32, true);
        this.text(w.ammo, 191 - of.length * 8, y + h * .57, h > 56 ? 32 : 26, dry ? color : WHITE, 100, true);
        this.text(load >= 0 ? 'NOT RDY' : dry ? 'EMPTY' : '', 5, y + h * .58, 11, load >= 0 ? AMBER : RED, 62);
        this.bar(5, y + h - 9, 190, 5, 20, load >= 0 ? load : w.ammo / w.max, load >= 0 ? AMBER : INK);
      } else {
        this.text(name, 5, y + h * .4, 14, color, 148);
        this.text(w.ammo, 195, y + h * .4, 18, dry ? color : WHITE, 40, true);
        this.bar(5, y + h - 7, 190, 3, 24, load >= 0 ? load : w.ammo / w.max, load >= 0 ? AMBER : INK);
      }
      y += h;
    }
    this.end(GLASS.arms, (t - .17) / .33);
  }

  /** Speed, on the barrel gauge. Its needle is a real one: see FrameInstruments. */
  private dial(value: number, t: number): void {
    this.begin(GLASS.speed);
    const c = this.ctx;
    c.translate(50, 50);
    this.rect(-50, -50, 100, 100, '#0b1518');
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40 - .5) * 4.5;
      c.save();
      c.rotate(a);
      this.rect(-.7, -45, i % 5 ? 1 : 2, i % 5 ? 4 : 9, i >= 33 ? AMBER : INK);
      c.restore();
      if (!(i % 10)) this.text(i, Math.sin(a) * 31 - 6, -Math.cos(a) * 31, 9, INK);
    }
    this.text('M/S', -12, -15, 10, DIM);
    this.text(value, 16, 24, 17, WHITE, 34, true);
    c.translate(-50, -50);
    this.end(GLASS.speed, (t - .16) / .22);
  }

  private chassis(seat: GunnerSeat, h: FrameHullHud): void {
    const t = h.boot, hull = h.hp / h.max;
    this.begin(GLASS.hull);
    const shade = (v: number) => v <= .25 ? RED : v < .55 ? AMBER : INK;
    // The Frame itself over a survey grid, each part in the colour of its telemetry. A new picture is scanned in.
    for (let x = 4; x < 104; x += 9) this.rect(x, 3, .6, 122, '#1b4038');
    for (let y = 4; y < 126; y += 9) this.rect(4, y, 99, .6, '#1b4038');
    this.colors[0] = shade(h.leftLeg);
    this.colors[1] = shade(h.rightLeg);
    this.colors[2] = h.rearFlash > .1 ? RED : shade(hull);
    this.colors[3] = shade(h.pod);
    const picture = h.portrait?.image(this.colors);
    if (picture) {
      const k = Math.min(100 / picture.width, 122 / picture.height), w = picture.width * k, high = picture.height * k;
      const x = 54 - w / 2, y = 126 - high, shown = Math.min(1, this.scan);
      this.ctx.drawImage(picture, 0, 0, picture.width, picture.height * shown, x, y, w, high * shown);
      if (shown < 1) this.rect(4, y + high * shown, 99, 1.5, WHITE);
    }
    this.text(h.stagger ? 'STAGGER' : h.strain ? 'STRAIN' : 'ARMOUR', 110, 11, 12, h.stagger ? RED : h.strain ? AMBER : DIM, 62);
    this.text('/' + h.max, 221, 11, 12, DIM, 46, true);
    this.text(h.hp, 109, 35, 34, shade(hull), 112);
    if (h.stagger || h.strain) this.bar(110, 55, 111, 7, 16, h.stagger || h.strain || 0, h.stagger ? RED : AMBER);
    else this.bar(110, 55, 111, 7, 16, hull, shade(hull));
    const part = (name: string, value: number, y: number) => {
      this.text(name, 110, y, 12, DIM);
      this.bar(136, y - 3, 53, 6, 9, value, shade(value));
      this.text(Math.round(value * 100), 221, y, 14, shade(value), 30, true);
    };
    part('L', h.leftLeg, 75);
    part('R', h.rightLeg, 95);
    part('POD', h.pod, 115);
    this.end(GLASS.hull, (t - .08) / .28);
    this.begin(GLASS.drive);
    this.text(h.drive ?? 'DRV', 4, 10, 12, WHITE, 74);
    this.text(h.boost ?? '', 4, 27, 14, h.boosting ? AMBER : INK, 74);
    this.bar(4, 40, 75, 7, 10, h.reserve ?? 0);
    this.text('RNG', 4, 62, 11, DIM);
    this.text(Math.round(seat.range), 78, 62, 15, WHITE, 42, true);
    this.text('ALT', 4, 83, 11, DIM);
    this.text(Math.round(seat.altitude), 78, 83, 15, WHITE, 42, true);
    this.text('MAG', 4, 104, 11, DIM);
    this.text(seat.zoomed ? '2.0' : '1.0', 78, 104, 14, WHITE, 42, true);
    this.end(GLASS.drive, (t - .39) / .2);
    this.begin(GLASS.fuel);
    this.text('FUEL', 2, 10, 12, DIM);
    this.bar(36, 4, 122, 12, 25, h.reserve ?? 0);
    this.text(Math.round((h.reserve ?? 0) * 100) + '%', 204, 10, 13, WHITE, 43, true);
    this.end(GLASS.fuel, (t - .24) / .22);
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
    if (h.portrait && this.picture !== h.portrait.version) {
      this.picture = h.portrait.version;
      this.scan = 0;
    }
    if (this.picture) this.scan += dt * 1.6;
    if (t >= 1 && this.last === 1 && this.time < 1 / 24 && hint === this.hint && pressed === this.pressed) return;
    this.pressed = pressed;
    this.time = 0;
    this.last = t;
    this.armament(seat, t);
    this.chassis(seat, h);
    this.dial(h.speed ?? 0, t);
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
      const width = 612 / (i < split ? split : this.prompts.length - split);
      const x = 3 + (i % split) * width, y = i < split ? 2 : 24;
      const held = !!(pressed & (1 << i));
      this.rect(x, y, width - 3, 20, held ? AMBER : '#223633');
      this.text(this.prompts[i]!, x + 4, y + 10.5, 13, held ? '#091815' : i < split ? WHITE : AMBER, width - 12);
    }
    this.end(GLASS.keys, (t - .41) / .14);
  }
}
