/**
 * The Harrow's integrated sight reticle (`harrowIsight`, viewmodels/models/harrow.ts), drawn once onto a canvas: thin black
 * outer crosshair arms with fine ticks, the inner cross in red with ticks and small numbered marks every four units, and rows
 * of holdover dots under the centre, each row wider than the one above. Numbers only, no words. The texture is a disc's map:
 * the canvas's inscribed circle is the disc's edge (CircleGeometry's UVs).
 */
import * as THREE from 'three';

/** Canvas size, pixels. The eyepiece is about 810 device pixels across at dpr 2 and 1440x900, so this is barely minified. */
export const RETICLE_PX = 1024;
/** Outermost graduation (the black arms' ends), as a share of the disc's radius. */
const OUTER = 0.84;
/** Graduations from the centre to the black arms' ends. */
const UNITS = 24;
/** Where the red inner cross ends and the black arms start, in units. */
const RED_TO = 16;
const RED = '#ff2a1e';
const BLACK = '#050506';

/** The rows of holdover dots, units under the centre; a row reaches `holdoverReach` units out on both sides (the rim cuts the low ones). */
export const HOLDOVER_ROWS = [4, 8, 12, 16, 20] as const;
export const holdoverReach = (row: number): number => 4 + row;

/** Draws the reticle into a square 2D context `size` pixels across (transparent where nothing is drawn). */
export function drawHoldoverReticle(g: CanvasRenderingContext2D, size: number): void {
  const c = size / 2;
  const u = (c * OUTER) / UNITS;
  const line = Math.max(1, size / 190);
  const fine = line * 0.7;
  g.clearRect(0, 0, size, size);
  g.lineCap = 'butt';
  const font = (px: number) => `700 ${Math.round(px)}px "Helvetica Neue", Arial, sans-serif`;

  const seg = (x0: number, y0: number, x1: number, y1: number, w: number, col: string) => {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(c + x0 * u, c + y0 * u);
    g.lineTo(c + x1 * u, c + y1 * u);
    g.stroke();
  };
  const label = (text: string, x: number, y: number, col: string, align: CanvasTextAlign, base: CanvasTextBaseline, px = u * 1.6) => {
    g.fillStyle = col;
    g.font = font(px);
    g.textAlign = align;
    g.textBaseline = base;
    g.fillText(text, c + x * u, c + y * u);
  };

  // The red inner cross: left, right and up to RED_TO, down to the edge. A small gap at the centre.
  const gap = 0.35;
  seg(-RED_TO, 0, -gap, 0, line, RED);
  seg(gap, 0, RED_TO, 0, line, RED);
  seg(0, -RED_TO, 0, -gap, line, RED);
  seg(0, gap, 0, UNITS + 6, line, RED);
  for (let i = 1; i <= RED_TO; i++) {
    const major = i % 4 === 0;
    const h = major ? 0.62 : i % 2 === 0 ? 0.38 : 0.24;
    for (const s of [-1, 1]) {
      seg(s * i, -h, s * i, h, major ? line : fine, RED);
      if (s < 0) seg(-h, -i, h, -i, major ? line : fine, RED);
    }
    if (major) {
      label(String(i), i, -0.95, RED, 'center', 'bottom');
      label(String(i), -i, -0.95, RED, 'center', 'bottom');
      label(String(i), 1.0, -i, RED, 'left', 'middle');
    }
  }
  // Down the red post: a wide tick every four units, a short one between.
  for (let i = 2; i <= UNITS + 4; i += 2) seg(-(i % 4 === 0 ? 0.75 : 0.32), i, i % 4 === 0 ? 0.75 : 0.32, i, i % 4 === 0 ? line : fine, RED);

  // The black outer arms, left, right and up, with a fine tick every unit and numbered every four.
  for (const s of [-1, 1]) seg(s * RED_TO, 0, s * UNITS, 0, line, BLACK);
  seg(0, -RED_TO, 0, -UNITS, line, BLACK);
  // And a thin black line from the top arm's end up to the rim.
  seg(0, -UNITS, 0, -(UNITS / OUTER) - 1, fine, BLACK);
  for (let i = RED_TO + 1; i <= UNITS; i++) {
    const major = i % 4 === 0;
    const h = major ? 0.62 : 0.3;
    for (const s of [-1, 1]) seg(s * i, -h, s * i, h, major ? line : fine, BLACK);
    seg(-h, -i, h, -i, major ? line : fine, BLACK);
    if (major) {
      for (const s of [-1, 1]) label(String(i), s * i, -0.95, BLACK, 'center', 'bottom');
      label(String(i), 1.0, -i, BLACK, 'left', 'middle');
    }
  }

  // Holdover dots under the centre: each row a dot every unit, every other one bigger, out to the row's reach, numbered at its end.
  g.fillStyle = BLACK;
  for (const y of HOLDOVER_ROWS) {
    const reach = holdoverReach(y);
    for (let i = 1; i <= reach; i++) {
      const r = (i % 2 === 0 ? 0.26 : 0.17) * u;
      for (const s of [-1, 1]) {
        g.beginPath();
        g.arc(c + s * i * u, c + y * u, r, 0, Math.PI * 2);
        g.fill();
      }
    }
    const end = reach + 1.2;
    label(String(y), -end, y, BLACK, 'right', 'middle', u * 1.4);
    label(String(y), end, y, BLACK, 'left', 'middle', u * 1.4);
  }
}

let map: THREE.CanvasTexture | null = null;

/** The reticle as a texture, made once (null without a DOM: tests). Mipmapped and anisotropic so it stays sharp at dpr 2. */
export function holdoverReticle(): THREE.CanvasTexture | null {
  if (map || typeof document === 'undefined') return map;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = RETICLE_PX;
  const g = canvas.getContext('2d');
  if (!g) return null;
  try {
    drawHoldoverReticle(g, RETICLE_PX);
  } catch {
    // A stand-in canvas without the 2D drawing calls (tests): no reticle.
    return null;
  }
  map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  return map;
}
