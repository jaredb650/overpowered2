/**
 * What is painted on the shop pod (`shopPod.ts`). Two canvases, each drawn once a page and shared by every pod:
 *
 * - the livery: worn paint for its armour, ramps, collar and nose, with seams, bolts, chips, rust, scorch, stencils and stickers.
 *   Every stroke goes on two sheets at once, the colour and a data sheet (red height, green roughness, blue metal), so a chip is
 *   bare metal, sunk and shiny, and a seam catches the light;
 * - the screens and signs, which are lit from behind.
 */
import * as THREE from 'three';
import { MAP_ICONS } from '../../ui/hud/mapIcons';

export type Cell = readonly [x: number, y: number, w: number, h: number];

const AMBER = '#ffb400';
const WARM = '#ffd98a';
const FONT = '"Arial Narrow", "Helvetica Neue", Arial, sans-serif';

/** A carbine from the side, muzzle right, about 0.86 across: the model on the shelf and the picture on the screen. */
export const CARBINE: readonly (readonly [number, number])[] = [
  [-0.43, 0.05], [-0.43, -0.08], [-0.38, -0.09], [-0.24, -0.01], [-0.17, -0.02], [-0.2, -0.14], [-0.14, -0.15], [-0.1, -0.03], [-0.02, -0.03],
  [-0.01, -0.17], [0.06, -0.18], [0.07, -0.02], [0.27, -0.01], [0.27, 0.015], [0.43, 0.02], [0.43, 0.045], [0.27, 0.05], [0.27, 0.07],
  [0.1, 0.075], [0.09, 0.11], [-0.05, 0.11], [-0.06, 0.075], [-0.2, 0.07],
];

// ---- The livery ----------------------------------------------------------------------------------------------------------------

const SHEET = { w: 2048, h: 1024 } as const;
export const LIVERY = {
  piers: [[0, 0, 400, 1000], [404, 0, 400, 1000], [808, 0, 400, 1000]] as readonly Cell[],
  ramp: [1212, 0, 340, 900] as Cell,
  /** The collar over a counter, and over a pier. */
  collar: [[1556, 0, 492, 280], [1556, 284, 492, 280]] as readonly Cell[],
  back: [1556, 568, 492, 250] as Cell,
  nose: [1556, 822, 492, 110] as Cell,
  tags: [[1556, 936, 160, 84], [1720, 936, 160, 84], [1884, 936, 160, 84]] as readonly Cell[],
  /** Hazard tape, for edges. */
  tape: [1212, 904, 340, 60] as Cell,
} as const;

/** Height, roughness and metal of a stroke, 0 to 1. */
type Stuff = readonly [height: number, rough: number, metal: number];
const PAINT: Stuff = [0.6, 0.58, 0.25];
const BARE: Stuff = [0.5, 0.34, 0.95];
const SEAM: Stuff = [0.15, 0.85, 0.2];
const data = ([h, r, m]: Stuff): string => `rgb(${Math.round(h * 255)},${Math.round(r * 255)},${Math.round(m * 255)})`;

function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Draws on the colour sheet and the data sheet together, in one cell at a time. */
class Painter {
  private w = 0;
  private h = 0;
  constructor(readonly c: CanvasRenderingContext2D, readonly d: CanvasRenderingContext2D, private readonly rnd: () => number) {}

  cell([x, y, w, h]: Cell, draw: (w: number, h: number) => void): void {
    this.w = w;
    this.h = h;
    for (const g of [this.c, this.d]) {
      g.save();
      g.beginPath();
      g.rect(x, y, w, h);
      g.clip();
      g.translate(x, y);
    }
    draw(w, h);
    this.c.restore();
    this.d.restore();
  }

  shape(path: (g: CanvasRenderingContext2D) => void, color: string, stuff: Stuff | null, alpha = 1): void {
    for (const [g, fill] of [[this.c, color], [this.d, stuff && data(stuff)]] as const) {
      if (!fill) continue;
      g.globalAlpha = alpha;
      g.fillStyle = fill;
      g.beginPath();
      path(g);
      g.fill();
      g.globalAlpha = 1;
    }
  }

  rect(x: number, y: number, w: number, h: number, color: string, stuff: Stuff | null = PAINT, alpha = 1): void {
    this.shape(g => g.rect(x, y, w, h), color, stuff, alpha);
  }

  /** Paint that is not one flat colour: brush grain and broad stains. */
  grain(x: number, y: number, w: number, h: number): void {
    const { rnd } = this;
    for (let i = 0; i < (w * h) / 130; i++) {
      this.rect(x + rnd() * w, y + rnd() * h, 1 + rnd() * 2, 4 + rnd() * 26, rnd() < 0.5 ? '#ffffff' : '#000000', null, 0.035);
    }
    for (let i = 0; i < (w * h) / 5000; i++) {
      const r = 8 + rnd() * 42, cx = x + rnd() * w, cy = y + rnd() * h;
      this.shape(g => g.ellipse(cx, cy, r, r * (0.4 + rnd() * 0.6), rnd() * 3, 0, 7), rnd() < 0.6 ? '#0b0d10' : '#9aa7b2', [0.6, 0.75, 0.2], 0.06);
    }
  }

  /** A cut plate: a dark seam round it, a lit upper edge, and its own paint. */
  plate(x: number, y: number, w: number, h: number, color: string, cut = 14): void {
    const octagon = (o: number) => (g: CanvasRenderingContext2D) => {
      const l = x + o, r = x + w - o, t = y + o, b = y + h - o;
      g.moveTo(l + cut, t); g.lineTo(r - cut, t); g.lineTo(r, t + cut); g.lineTo(r, b - cut);
      g.lineTo(r - cut, b); g.lineTo(l + cut, b); g.lineTo(l, b - cut); g.lineTo(l, t + cut); g.closePath();
    };
    this.shape(octagon(-3), '#07090b', SEAM);
    this.shape(octagon(0), '#c3ccd3', [0.85, 0.4, 0.6], 0.55);
    this.shape(octagon(2.5), color, [0.78, PAINT[1], PAINT[2]]);
    this.c.save();
    this.c.beginPath();
    octagon(2.5)(this.c);
    this.c.clip();
    this.grain(x, y, w, h);
    this.c.restore();
  }

  bolt(x: number, y: number, r = 6): void {
    this.shape(g => g.arc(x, y, r + 2.5, 0, 7), '#07090b', SEAM, 0.8);
    this.shape(g => { for (let i = 0; i < 6; i++) g.lineTo(x + Math.cos(i * 1.047) * r, y + Math.sin(i * 1.047) * r); g.closePath(); }, '#8d979f', [1, 0.35, 0.9]);
    this.shape(g => g.arc(x - r * 0.2, y - r * 0.25, r * 0.4, 0, 7), '#d7dee3', null, 0.7);
    // Rust runs from some of them.
    if (this.rnd() < 0.45) this.run(x, y + r, 18 + this.rnd() * 60, '#5b2c12');
  }

  bolts(x: number, y: number, w: number, h: number, inset = 16, r = 6): void {
    for (const bx of [x + inset, x + w - inset]) for (const by of [y + inset, y + h - inset]) this.bolt(bx, by, r);
  }

  run(x: number, y: number, length: number, color: string): void {
    const g = this.c, fade = g.createLinearGradient(0, y, 0, y + length);
    fade.addColorStop(0, color);
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = 0.55;
    g.fillStyle = fade;
    g.fillRect(x - 2 - this.rnd() * 2, y, 3 + this.rnd() * 4, length);
    g.globalAlpha = 1;
  }

  /** Paint knocked off along an edge, down to the metal, with primer round it. */
  chips(x0: number, y0: number, x1: number, y1: number, amount = 1): void {
    const { rnd } = this, n = Math.round((Math.hypot(x1 - x0, y1 - y0) / 9) * amount);
    for (let i = 0; i < n; i++) {
      const t = rnd(), size = 0.8 + rnd() ** 7 * 15, x = x0 + (x1 - x0) * t + (rnd() - 0.5) * 7, y = y0 + (y1 - y0) * t + (rnd() - 0.5) * 7;
      const flake = (s: number) => {
        const a = Array.from({ length: 6 }, (_, k) => [x + Math.cos(k * 1.047) * s * (0.6 + rnd() * 1.1), y + Math.sin(k * 1.047) * s * (0.4 + rnd() * 0.6)] as const);
        return (g: CanvasRenderingContext2D) => { for (const p of a) g.lineTo(p[0], p[1]); g.closePath(); };
      };
      this.shape(flake(size + 1.8), '#3a1e12', [0.55, 0.8, 0.2]);
      this.shape(flake(size), '#929ca4', BARE);
    }
  }

  scratches(n: number): void {
    const { rnd } = this;
    for (let i = 0; i < n; i++) {
      const x = rnd() * this.w, y = rnd() * this.h, a = (rnd() - 0.5) * 1.6 + (rnd() < 0.5 ? 0 : 1.5), l = 10 + rnd() ** 3 * 120;
      for (const [g, color] of [[this.c, '#aab4bb'], [this.d, data(BARE)]] as const) {
        g.globalAlpha = 0.35;
        g.strokeStyle = color;
        g.lineWidth = 0.8 + rnd() * 1.2;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
        g.stroke();
        g.globalAlpha = 1;
      }
    }
  }

  hazard(x: number, y: number, w: number, h: number, pitch = 46): void {
    this.rect(x, y, w, h, '#d99a06');
    for (const g of [this.c, this.d]) { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); }
    for (let k = -h; k < w + h; k += pitch) {
      this.shape(g => { g.moveTo(x + k, y + h); g.lineTo(x + k + pitch / 2, y + h); g.lineTo(x + k + pitch / 2 + h, y); g.lineTo(x + k + h, y); g.closePath(); }, '#14161a', PAINT);
    }
    this.c.restore();
    this.d.restore();
    this.grain(x, y, w, h);
  }

  text(s: string, x: number, y: number, px: number, color: string, width: number, align: CanvasTextAlign = 'center', alpha = 0.92): void {
    const g = this.c;
    g.font = `800 ${px}px ${FONT}`;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.globalAlpha = alpha;
    g.fillStyle = color;
    g.fillText(s, x, y, width);
    g.globalAlpha = 1;
  }

  icon(path: string, x: number, y: number, size: number, color: string): void {
    drawIcon(this.c, path, x, y, size, color);
  }

  sticker(x: number, y: number, w: number, h: number, turn: number, back: string, draw: () => void): void {
    for (const g of [this.c, this.d]) { g.save(); g.translate(x, y); g.rotate(turn); }
    this.rect(-w / 2, -h / 2, w, h, back, [0.84, 0.45, 0]);
    draw();
    this.c.restore();
    this.d.restore();
  }

  /** Soot from the landing jets, thick at `from` and gone by `to`. */
  soot(from: number, to: number, alpha: number): void {
    for (const [g, dark, clear] of [[this.c, `rgba(8,7,6,${alpha})`, 'rgba(8,7,6,0)'], [this.d, `rgba(130,235,15,${alpha})`, 'rgba(130,235,15,0)']] as const) {
      const fade = g.createLinearGradient(0, from, 0, to);
      fade.addColorStop(0, dark);
      fade.addColorStop(1, clear);
      g.fillStyle = fade;
      g.fillRect(0, Math.min(from, to), this.w, Math.abs(to - from));
    }
    for (let i = 0; i < 26; i++) {
      const l = Math.abs(to - from) * (0.4 + this.rnd() * 0.9);
      this.shape(g => { const x = this.rnd() * this.w; g.moveTo(x - 9, from); g.lineTo(x + 9, from); g.lineTo(x, from + Math.sign(to - from) * l); }, '#0a0908', null, 0.16);
    }
  }
}

function drawIcon(g: CanvasRenderingContext2D, path: string, x: number, y: number, size: number, color: string): void {
  g.save();
  g.translate(x - size / 2, y - size / 2);
  g.scale(size / 24, size / 24);
  g.fillStyle = color;
  g.fill(new Path2D(path), 'evenodd');
  g.restore();
}

const SLATE = '#3b4651';
const DEEP = '#262e36';
const OCHRE = '#c98a0c';
const CREAM = '#e3dcc6';

function pier(p: Painter, which: number): void {
  p.cell(LIVERY.piers[which]!, (w, h) => {
    p.rect(0, 0, w, h, DEEP);
    p.grain(0, 0, w, h);
    // Top plate, the wide ochre one with the lettering, the lower one, and the kick plate.
    p.plate(16, 16, w - 32, 250, SLATE, 26);
    p.plate(16, 282, w - 32, 330, OCHRE, 26);
    p.plate(16, 628, 176, 214, SLATE);
    p.plate(208, 628, 176, 214, SLATE);
    p.hazard(0, 862, w, 62);
    p.rect(0, 924, w, h - 924, '#1b1f24', [0.5, 0.7, 0.6]);
    p.rect(0, 858, w, 5, '#07090b', SEAM);
    // A cream band across the ochre, and the shop's name down it.
    p.rect(19, 520, w - 38, 14, CREAM);
    p.rect(19, 542, w - 38, 5, CREAM);
    if (which === 0) {
      p.icon(MAP_ICONS.shop, w / 2, 372, 150, '#17120a');
      p.text('PROCUREMENT', w / 2, 482, 50, '#17120a', w - 70);
    } else if (which === 1) {
      p.text('WE', w / 2, 340, 62, '#17120a', w - 60);
      p.text('DELIVER', w / 2, 402, 74, '#17120a', w - 60);
      p.text('WHETHER YOU LIKE IT OR NOT', w / 2, 478, 27, '#17120a', w - 70);
    } else {
      p.text('COMPLAINTS', w / 2, 340, 58, '#17120a', w - 70);
      p.rect(60, 374, w - 120, 4, '#17120a', null);
      p.text('PLACE HAND IN SLOT', w / 2, 412, 36, '#17120a', w - 70);
      p.text('AND WAIT', w / 2, 460, 44, '#17120a', w - 70);
    }
    p.text(['UNIT 04', 'UNIT 17', 'UNIT 09'][which]!, 82, 676, 32, CREAM, 106);
    p.text('LIFT HERE', 82, 720, 22, CREAM, 106);
    p.shape(g => { g.moveTo(82, 744); g.lineTo(108, 776); g.lineTo(92, 776); g.lineTo(92, 812); g.lineTo(72, 812); g.lineTo(72, 776); g.lineTo(56, 776); g.closePath(); }, CREAM, null, 0.9);
    // The small print, a barcode, an inspection label.
    p.sticker(318, 684, 118, 84, -0.05, '#dcdad0', () => {
      for (let x = -52, i = 0; x < 48; i++) { const bw = 1 + ((i * 7 + which * 3) % 5); p.rect(x, -34, bw, 40, '#15171a', null); x += bw + 1 + ((i * 5) % 4); }
      p.text('LOT 7 · NOT A TOY', 0, 22, 16, '#15171a', 106);
    });
    p.sticker(318, 784, 112, 66, 0.07, which === 1 ? '#a3261b' : '#1f6d78', () => {
      p.text(which === 1 ? 'KEEP CLEAR' : 'INSPECTED', 0, -12, 25, '#f3efe2', 104);
      p.text(which === 1 ? 'WHEN FALLING' : 'BY NOBODY', 0, 14, 19, '#f3efe2', 104);
    });
    p.bolts(16, 16, w - 32, 250, 26, 8);
    p.bolts(16, 282, w - 32, 330, 26, 8);
    for (const x of [16, 208]) p.bolts(x, 628, 176, 214, 15, 5);
    for (let x = 30; x < w; x += 68) p.bolt(x, 962, 9);
    // Wear: the outer edges and the kick plate take most of it.
    for (const x of [6, w - 6]) p.chips(x, 0, x, h, 1.2);
    p.chips(20, 284, w - 20, 284, 1.1);
    p.chips(20, 610, w - 20, 610, 1.3);
    p.chips(0, 868, w, 868, 1.6);
    p.chips(0, 922, w, 922, 2);
    p.chips(20, 20, w - 20, 20, 1);
    p.scratches(46);
    for (let i = 0; i < 9; i++) p.run(30 + i * 42, 266 + (i % 3) * 176, 40 + (i * 37) % 90, '#0c0d0f');
    p.soot(h, 610, 0.85);
    p.soot(0, 120, 0.35);
  });
}

function drawLivery(p: Painter): void {
  for (let i = 0; i < 3; i++) pier(p, i);
  p.cell(LIVERY.ramp, (w, h) => {
    // Turned round: the sheet's top is the ramp's far edge, and it is read by whoever walks up it.
    for (const g of [p.c, p.d]) { g.translate(w, h); g.rotate(Math.PI); }
    // Tread plate, worn to the metal down the middle where the customers walk.
    p.rect(0, 0, w, h, '#2b3138', [0.45, 0.6, 0.7]);
    p.grain(0, 0, w, h);
    for (let row = 0, y = 6; y < h; y += 17, row++) for (let x = row % 2 ? 6 : 17; x < w; x += 22) {
      const lean = row % 2 ? 0.7 : -0.7;
      const worn = Math.max(0, 1 - Math.abs(x - w / 2) / 95);
      p.shape(g => g.ellipse(x, y, 8, 2.8, lean, 0, 7), worn > 0.35 ? '#89929a' : '#4b545d', [0.95, 0.4, 0.85], 0.92);
    }
    p.hazard(0, 0, 40, h, 60);
    p.hazard(w - 40, 0, 40, h, 60);
    for (const x of [40, w - 44]) p.rect(x, 0, 4, h, '#07090b', SEAM);
    for (let i = 0; i < 3; i++) {
      const y = 190 + i * 210;
      p.shape(g => { g.moveTo(w / 2, y); g.lineTo(w / 2 + 92, y + 78); g.lineTo(w / 2 + 92, y + 122); g.lineTo(w / 2, y + 44); g.lineTo(w / 2 - 92, y + 122); g.lineTo(w / 2 - 92, y + 78); g.closePath(); }, '#e0a008', [0.6, 0.6, 0.1], 0.85);
    }
    p.text('QUEUE HERE', w / 2, h - 60, 44, CREAM, 230);
    p.text('NO SHOVING', w / 2, 70, 34, CREAM, 220);
    p.chips(44, 0, 44, h, 1.2);
    p.chips(w - 44, 0, w - 44, h, 1.2);
    for (let i = 0; i < 6; i++) p.chips(60 + i * 40, 160, 80 + i * 36, h - 120, 0.35);
    p.scratches(120);
    p.soot(h, h - 260, 0.5);
    p.soot(0, 110, 0.75);
  });
  for (const [i, cell] of LIVERY.collar.entries()) p.cell(cell, (w, h) => {
    p.rect(0, 0, w, h, DEEP);
    p.grain(0, 0, w, h);
    p.plate(12, 14, w - 24, 178, i ? SLATE : OCHRE, 24);
    if (i) {
      p.plate(40, 44, 130, 118, DEEP);
      p.icon(MAP_ICONS.shop, 105, 103, 88, '#e0a008');
      p.text('GALACTIC COUNCIL', 318, 74, 34, CREAM, 264);
      p.text('OFFICE OF SOCIETAL COMPLIANCE', 318, 108, 21, CREAM, 264);
      p.text('RETAIL DIVISION', 318, 142, 28, '#e0a008', 264);
    } else {
      p.text('PROCUREMENT', w / 2, 94, 70, '#17120a', w - 90);
      p.text('ORBITAL RETAIL', w / 2, 154, 30, '#17120a', w - 120);
    }
    p.hazard(0, 210, w, 34, 40);
    p.bolts(12, 14, w - 24, 178, 22, 7);
    for (let x = 24; x < w; x += 55) p.bolt(x, 262, 6);
    p.chips(0, 208, w, 208, 1.3);
    p.chips(14, 16, w - 14, 16, 1.2);
    p.chips(14, 190, w - 14, 190, 1.4);
    p.scratches(26);
    for (let k = 0; k < 8; k++) p.run(30 + k * 58, 190, 30 + (k * 29) % 60, '#0c0d0f');
    p.soot(0, 60, 0.55);
  });
  p.cell(LIVERY.back, (w, h) => {
    // Pegboard behind the goods.
    p.rect(0, 0, w, h, '#4d5861', [0.6, 0.75, 0.2]);
    p.grain(0, 0, w, h);
    for (let y = 14; y < h; y += 22) for (let x = 13; x < w; x += 22) p.shape(g => g.arc(x, y, 3.4, 0, 7), '#0b0d10', [0.1, 0.9, 0]);
    p.text('YOU BREAK IT, YOU HAVE BOUGHT IT', w / 2, 22, 21, WARM, w - 60, 'center', 0.8);
    p.scratches(24);
    p.soot(h, h - 90, 0.6);
  });
  p.cell(LIVERY.nose, (w, h) => {
    // Heat tiles, some scorched, one missing.
    p.rect(0, 0, w, h, '#0b0c0e', SEAM);
    const tones = ['#30353b', '#3a4047', '#25292e', '#474038', '#1a1c1f'];
    for (let y = 0, r = 0; y < h; y += 28, r++) for (let x = r % 2 ? -26 : 0, k = 0; x < w; x += 52, k++) {
      if (r === 1 && k === 6) continue;
      p.rect(x + 1.5, y + 1.5, 49, 25, tones[(r * 7 + k * 3) % 5]!, [0.85, 0.82, 0.1]);
    }
    p.grain(0, 0, w, h);
    p.soot(0, 90, 0.5);
  });
  for (const [i, cell] of LIVERY.tags.entries()) p.cell(cell, (w, h) => {
    p.rect(0, 0, w, h, ['#e8d9a4', '#c23a22', '#e8d9a4'][i]!, [0.6, 0.7, 0]);
    const ink = i === 1 ? '#fff6df' : '#1a150c';
    p.text(['NEARLY NEW', 'SALE', 'ONE OWNER'][i]!, w / 2, 30, i === 1 ? 46 : 27, ink, w - 16);
    p.text(['WIPED DOWN', 'WAS ALIVE', '(DECEASED)'][i]!, w / 2, 62, 20, ink, w - 16);
  });
  p.cell(LIVERY.tape, (w, h) => {
    p.hazard(0, 0, w, h, 60);
    p.chips(0, 2, w, 2, 2);
    p.chips(0, h - 2, w, h - 2, 2);
    p.scratches(20);
  });
}

let livery: THREE.MeshStandardMaterial | null = null;

/** The painted metal. `patch` puts the game's own light on it (render/materials). */
export function liveryMaterial(patch: (m: THREE.MeshStandardMaterial) => THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  if (livery) return livery;
  livery = patch(new THREE.MeshStandardMaterial({ color: typeof document === 'undefined' ? SLATE : '#ffffff', roughness: 1, metalness: 1, bumpScale: 2.2 }));
  if (typeof document === 'undefined') return livery;
  const sheet = () => {
    const c = document.createElement('canvas');
    c.width = SHEET.w;
    c.height = SHEET.h;
    return c;
  };
  const color = sheet(), stuff = sheet();
  drawLivery(new Painter(color.getContext('2d')!, stuff.getContext('2d')!, seeded(7041)));
  const map = new THREE.CanvasTexture(color);
  map.colorSpace = THREE.SRGBColorSpace;
  const surface = new THREE.CanvasTexture(stuff);
  map.anisotropy = surface.anisotropy = 8;
  livery.map = livery.emissiveMap = map;
  livery.bumpMap = livery.roughnessMap = livery.metalnessMap = surface;
  // A little of its own colour in the dark, so the lettering can be read on a night map.
  livery.emissive.set('#ffffff');
  livery.emissiveIntensity = 0.05;
  return livery;
}

// ---- The screens and signs -----------------------------------------------------------------------------------------------------

/** Four pages, then the drum's two faces, then the strip over each screen. Pixels. */
const ATLAS = { w: 1024, h: 1152 } as const;
export const PAGES = 4;
export const page = (i: number): Cell => [(i % 2) * 512, Math.floor(i / 2) * 384, 512, 384];
export const FACE_SHOP: Cell = [0, 768, 307, 256];
export const FACE_BAG: Cell = [320, 768, 307, 256];
export const STRIP: Cell = [0, 1032, 832, 112];

let printed: THREE.MeshBasicMaterial | null = null;

/** Without a document (tests) the signs are plain amber. */
export function signMaterial(): THREE.MeshBasicMaterial {
  if (printed) return printed;
  printed = new THREE.MeshBasicMaterial({ color: typeof document === 'undefined' ? AMBER : '#ffffff', fog: false, toneMapped: false });
  if (typeof document === 'undefined') return printed;
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS.w;
  canvas.height = ATLAS.h;
  drawSigns(canvas.getContext('2d')!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  printed.map = map;
  // A little over white, so the letters bloom like the other lamps.
  printed.color.setScalar(1.5);
  return printed;
}

function drawSigns(g: CanvasRenderingContext2D): void {
  const text = (s: string, x: number, y: number, px: number, color: string, width: number, align: CanvasTextAlign = 'center') => {
    g.font = `800 ${px}px ${FONT}`;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(s, x, y, width);
  };
  const box = (x: number, y: number, w: number, h: number, fill: string, line = '') => {
    g.fillStyle = fill;
    g.fillRect(x, y, w, h);
    if (!line) return;
    g.strokeStyle = line;
    g.lineWidth = 2;
    g.strokeRect(x + 1, y + 1, w - 2, h - 2);
  };
  const gun = (x: number, y: number, size: number, color: string) => {
    g.fillStyle = color;
    g.beginPath();
    for (const [px, py] of CARBINE) g.lineTo(x + px * size, y - py * size);
    g.closePath();
    g.fill();
  };
  box(0, 0, ATLAS.w, ATLAS.h, '#000000');
  for (let i = 0; i < PAGES; i++) {
    const [x, y, w, h] = page(i);
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    box(x, y, w, h, '#071620');
    // Graph paper.
    g.fillStyle = 'rgba(70,160,200,0.10)';
    for (let k = 0; k < w; k += 32) g.fillRect(x + k, y, 1, h);
    for (let k = 0; k < h; k += 32) g.fillRect(x, y + k, w, 1);
    box(x, y, w, 50, AMBER);
    drawIcon(g, MAP_ICONS.shop, x + 30, y + 25, 36, '#0a1a26');
    text('PROCUREMENT', x + 56, y + 27, 34, '#0a1a26', 260, 'left');
    box(x + w - 112, y + 9, 98, 32, '#0a1a26');
    text('OPEN', x + w - 63, y + 26, 27, '#5dff8a', 84);
    const mid = x + w / 2;
    let foot = '';
    if (i === 0) {
      drawIcon(g, MAP_ICONS.shop, x + 118, y + 186, 180, AMBER);
      text('SHOP', x + 352, y + 148, 122, '#ffffff', 280);
      text('SPEND IT WHILE YOU CAN', x + 352, y + 232, 30, WARM, 280);
      box(x + 216, y + 262, 272, 44, AMBER);
      text('STEP UP TO THE COUNTER', x + 352, y + 285, 26, '#0a1a26', 256);
      foot = 'CREDITS ACCEPTED. EXCUSES ARE NOT.';
    } else if (i === 1) {
      for (let r = 0; r < 3; r++) {
        const top = y + 64 + r * 84;
        box(x + 14, top, w - 28, 76, r === 0 ? '#123a4c' : '#0c2632', r === 0 ? AMBER : '#1f5468');
        gun(x + 104, top + 38, [160, 138, 118][r]!, r === 0 ? '#ffffff' : '#8fc3d6');
        text(['WEAPONS', 'MODS', 'IMPLANTS'][r]!, x + 206, top + 27, 34, r === 0 ? AMBER : '#ffffff', 190, 'left');
        text(['LIGHTLY USED', 'FITTED WHILE YOU BLEED', 'NO ANAESTHETIC'][r]!, x + 206, top + 57, 19, '#9fd2e6', 200, 'left');
        text('IN STOCK', x + w - 28, top + 39, 20, '#5dff8a', 84, 'right');
      }
      foot = 'NO RETURNS. NO WITNESSES.';
    } else if (i === 2) {
      text('RESUPPLY', mid, y + 88, 46, '#ffffff', w - 40);
      for (const [k, name, color, at] of [['health', 'HEALTH', '#54ff7a', 0], ['armor', 'ARMOUR', '#5cc8ff', 1], ['ammo', 'AMMO', AMBER, 2]] as const) {
        const left = x + 16 + at * 163;
        box(left, y + 122, 154, 190, '#0c2632', color);
        drawIcon(g, MAP_ICONS[k], left + 77, y + 196, 100, color);
        text(name, left + 77, y + 284, 32, '#ffffff', 140);
      }
      foot = 'BEFORE THE NEXT WAVE, IDEALLY';
    } else {
      text('ALL SALES FINAL', mid, y + 130, 70, '#ffffff', w - 40);
      box(x + 40, y + 176, w - 80, 3, AMBER);
      text('SO ARE MOST CUSTOMERS', mid, y + 214, 40, AMBER, w - 40);
      text('YOUR CALL IS NOT IMPORTANT TO US', mid, y + 276, 24, '#9fd2e6', w - 60);
      foot = 'OFFICE OF SOCIETAL COMPLIANCE';
    }
    box(x, y + h - 48, w, 48, '#12303f');
    text(foot, mid, y + h - 23, 25, '#9fd2e6', w - 40);
    // Scan lines, a glare across the glass and dark corners.
    g.fillStyle = 'rgba(0,0,0,0.18)';
    for (let k = 0; k < h; k += 5) g.fillRect(x, y + k, w, 2);
    g.fillStyle = 'rgba(255,255,255,0.05)';
    g.beginPath();
    g.moveTo(x + 300, y); g.lineTo(x + 430, y); g.lineTo(x + 210, y + h); g.lineTo(x + 80, y + h);
    g.fill();
    const dark = g.createRadialGradient(mid, y + h / 2, h * 0.45, mid, y + h / 2, h * 0.85);
    dark.addColorStop(0, 'rgba(0,0,0,0)');
    dark.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = dark;
    g.fillRect(x, y, w, h);
    g.restore();
  }
  for (const face of [FACE_SHOP, FACE_BAG]) {
    const [x, y, w, h] = face;
    box(x, y, w, h, '#17120a');
    // Tubes behind the face: brighter through the middle.
    const lit = g.createLinearGradient(0, y, 0, y + h);
    lit.addColorStop(0, '#2a1c04');
    lit.addColorStop(0.5, '#4a3206');
    lit.addColorStop(1, '#2a1c04');
    g.fillStyle = lit;
    g.fillRect(x + 8, y + 8, w - 16, h - 16);
    g.strokeStyle = AMBER;
    g.lineWidth = 5;
    g.strokeRect(x + 15, y + 15, w - 30, h - 30);
    if (face === FACE_SHOP) text('SHOP', x + w / 2, y + h / 2 + 6, 138, '#ffc63a', w - 52);
    else drawIcon(g, MAP_ICONS.shop, x + w / 2, y + h / 2, 190, '#ffc63a');
  }
  const [sx, sy, sw, sh] = STRIP;
  box(sx, sy, sw, sh, '#17120a');
  text('$  SHOP  $', sx + sw / 2, sy + sh / 2 + 4, 96, '#ffc63a', sw - 60);
}

/** Where `cell` of a sheet lies on a plane's four corners (three.js order: top left, top right, bottom left, bottom right). */
export function setCell(uv: THREE.BufferAttribute, quad: number, [x, y, w, h]: Cell, sheet: { w: number; h: number } = ATLAS): void {
  const l = x / sheet.w, r = (x + w) / sheet.w, t = 1 - y / sheet.h, b = 1 - (y + h) / sheet.h, o = quad * 4;
  uv.setXY(o, l, t);
  uv.setXY(o + 1, r, t);
  uv.setXY(o + 2, l, b);
  uv.setXY(o + 3, r, b);
}

/** Planes joined into one geometry, each showing its cell of the livery (`lit`) or of the signs. */
export function quads(planes: readonly THREE.BufferGeometry[], cells: readonly Cell[], lit = false): THREE.BufferGeometry {
  const pos = new Float32Array(planes.length * 12);
  const index: number[] = [];
  planes.forEach((p, i) => {
    pos.set(p.getAttribute('position').array, i * 12);
    const o = i * 4;
    index.push(o, o + 2, o + 1, o + 2, o + 3, o + 1);
    p.dispose();
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const uv = new THREE.BufferAttribute(new Float32Array(planes.length * 8), 2);
  cells.forEach((c, i) => setCell(uv, i, c, lit ? SHEET : ATLAS));
  g.setAttribute('uv', uv);
  g.setIndex(index);
  if (lit) g.computeVertexNormals();
  return g;
}
