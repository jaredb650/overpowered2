import * as THREE from 'three';
import { CIRCUITS, ONLINE_SECONDS, RELAYS, SPOOL } from '../ignition';

/** Canvas layout, which `windshield.ts` cuts up again: two columns side by side, the banner under the left one. */
export const SHEET = { w: 1536, h: 1200, column: [768, 884], banner: [768, 302], bannerTop: 892 } as const;
/** Seconds that a full blue channel stands for. */
export const SHEET_SECONDS = 3.1;

const GREEN = '#ff0000', AMBER = '#00ff00';
const VALUES = ['28 V', '210 BAR', 'LOCKED', 'LIVE', 'TRUE'];

let sheet: THREE.CanvasTexture | null = null;

/** The text of the startup, painted once for every Frame. Red holds what glows green, green what glows amber, and blue the
 * moment each character is written, so the picture never has to be painted again: the glass only runs a clock over it. */
export function selfTest(): THREE.Texture | null {
  if (sheet || typeof document === 'undefined') return sheet;
  const canvas = document.createElement('canvas');
  canvas.width = SHEET.w;
  canvas.height = SHEET.h;
  const c = canvas.getContext('2d');
  if (!c) return null;
  c.fillStyle = '#000';
  c.fillRect(0, 0, SHEET.w, SHEET.h);
  c.globalCompositeOperation = 'lighter';
  c.textBaseline = 'middle';
  const cell = (x: number, y: number, w: number, h: number, at: number) => {
    c.fillStyle = `rgb(0,0,${Math.max(1, Math.round(at / SHEET_SECONDS * 255))})`;
    c.fillRect(Math.round(x), y, Math.round(x + w) - Math.round(x), h);
  };
  /** `rate` seconds a character. Returns where the line ends. */
  const type = (text: string, x: number, y: number, size: number, at: number, rate = 0.008, color = GREEN): number => {
    c.font = `bold ${size}px Menlo, monospace`;
    const w = c.measureText('0').width, h = Math.round(size * 1.4);
    for (let i = 0; i < text.length; i++) {
      cell(x + i * w, y, w, h, at + i * rate);
      c.fillStyle = color;
      c.fillText(text[i]!, x + i * w, y + h / 2);
    }
    return x + text.length * w;
  };
  const bar = (x: number, y: number, w: number, h: number, at: number, color = GREEN) => {
    cell(x - 3, y - 3, w + 6, h + 6, at);
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  };

  const right = 744;
  type('DISTRAINT FRAME', 16, 8, 50, 0.4, 0.011);
  type('COLD START / FORM 4-C', 16, 84, 30, 0.56, 0.008, AMBER);
  for (let i = 0; i < 28; i++) bar(16 + i * 26, 136, 20, 3, 0.62 + i * 0.006);
  CIRCUITS.forEach((circuit, i) => {
    const y = 164 + i * 58;
    const end = type(circuit.status, 16, y, 32, 0.74 + i * 0.05, 0.006);
    const value = VALUES[i]!;
    c.font = 'bold 32px Menlo, monospace';
    const start = right - value.length * c.measureText('0').width;
    for (let x = end + 14, n = 0; x < start - 14; x += 19, n++) bar(x, y + 24, 5, 4, 0.86 + i * 0.05 + n * 0.008);
    type(value, start, y, 32, RELAYS[i]! + 0.02, 0.012);
  });
  type('REACTOR', 16, 478, 32, 1.5);
  type('SETTLED', right - 7 * 19.3, 478, 32, SPOOL.to + 0.02, 0.008);
  for (let i = 0; i < 26; i++) bar(16 + i * 28, 536, 18, 34, SPOOL.from + (SPOOL.to - SPOOL.from) * (i / 25) ** 0.8, i > 21 ? AMBER : GREEN);
  type('PILOT WAIVER', 16, 600, 32, 2.0, 0.008, AMBER);
  type('ON FILE', right - 7 * 19.3, 600, 32, 2.16, 0.008, AMBER);

  const x = 768 + 24;
  type('SELF TEST', x, 8, 50, 0.48, 0.012);
  let word = 0x4d3f;
  for (let row = 0; row < 14; row++) {
    const y = 92 + row * 43, at = 0.76 + row * 0.085, waived = row === 9;
    let line = (row * 1024).toString(16).toUpperCase().padStart(4, '0') + '  ';
    for (let i = 0; i < 4; i++) {
      word = word * 25173 + 13849 & 0xffff;
      line += (waived ? '----' : word.toString(16).toUpperCase().padStart(4, '0')) + ' ';
    }
    type(line, x, y, 27, at, 0.0024, waived ? AMBER : GREEN);
    type(waived ? 'WAIVED' : 'PASS', 768 + right - (waived ? 6 : 4) * 16.3, y, 27, at + 0.1, 0.004, waived ? AMBER : GREEN);
  }
  type('14 CHECKS  0 FAULTS', x, 712, 32, 2.1);

  const top = SHEET.bannerTop, whole = (text: string, y: number, size: number, color: string) => {
    c.font = `bold ${size}px Menlo, monospace`;
    type(text, 384 - text.length * c.measureText('0').width / 2, y, size, ONLINE_SECONDS, 0, color);
  };
  whole('ONLINE', top + 2, 150, GREEN);
  whole('AUTHORITY GRANTED', top + 228, 42, AMBER);

  sheet = new THREE.CanvasTexture(canvas);
  sheet.anisotropy = 4;
  return sheet;
}
