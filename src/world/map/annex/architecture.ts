/** The Annex's visual vocabulary. Copper alignment rings, Bureau seals, blue runways and counterweighted towers.
 * Far scenery and all painted directions are merged with the static shell and never create a collision seam. */
import { FACE, type Mat } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { cable } from '../../kit/props';
import type { SignName } from '../../kit/signs';
import { floorStencil, stencil } from '../../kit/stencil';
import { sign } from './kit';

const BONE = [1, 0.91, 0.69] as const;
const SUN = [1, 0.46, 0.08] as const;
export function hoop(k: Kit, x: number, y: number, z: number, r: number, w: number, mat: Mat, flat = false, segments = 48): void {
  for (let i = 0; i < segments; i++) {
    const a = 2 * Math.PI * i / segments, b = 2 * Math.PI * (i + 1) / segments;
    const v = r * Math.sin(a), t = r * Math.sin(b);
    k.beam(x + r * Math.cos(a), flat ? y : y + v, flat ? z + v : z,
      x + r * Math.cos(b), flat ? y : y + t, flat ? z + t : z, w, flat ? 0.006 : w, mat);
  }
}

export function seal(k: Kit, x: number, y: number, z: number, r: number): void {
  for (const side of [-1, 1]) {
    k.beam(x, y + r, z, x + side * r, y - r * .65, z, r * .055, r * .055, 'emissiveOrange');
    k.beam(x, y - r * .65, z, x + side * r, y - r * .65, z, r * .055, r * .055, 'emissiveOrange');
  }
  hoop(k, x, y, z, r * .295, r * .038, 'emissiveWhite', false, 24);
  k.geo.use('emissiveOrange').box(x, y, z, r * .052, r * .15, r * .04);
}

/** Tapered pylons holding the two sides of a calibration ring apart. */
export function meridian(k: Kit, x: number, y: number, z: number, r: number): void {
  const g = k.geo;
  hoop(k, x, y, z, r, r * .055, 'steelDark', false, 72);
  hoop(k, x, y, z + r * .048, r * .965, r * .018, 'paintYellow', false, 72);
  hoop(k, x, y, z + r * .07, r * .94, r * .008, 'emissiveOrange', false, 72);
  for (let i = 0; i < 36; i++) {
    const a = i * Math.PI / 18;
    const vx = Math.cos(a), vy = Math.sin(a);
    k.beam(x + vx * r, y + vy * r, z + r * .06, x + vx * r * 1.06, y + vy * r * 1.06, z + r * .06,
      r * .017, r * .012, i % 3 === 0 ? 'emissiveWhite' : 'steel');
  }
  for (const s of [-1, 1]) {
    const px = x + s * r * 1.1;
    g.use('steelDark').box(px, y - r, z, r * .09, r * 1.3, r * .18);
    g.use('panel').box(px + s * r * .085, y - r, z, r * .045, r * 1.49, r * .2);
    g.use('emissiveCyan').box(px, y - r * .43, z + r * .19, r * .014, r * .63, .05);
    k.beam(px, y, z, px + s * r * .65, y - r * 1.5, z, r * .068, r * .1);
    cable(k, px, y + r * .2, z, x + s * r * .7, y + r * .71, z, r * .1, r * .012);
  }
}

export function skyline(k: Kit): void {
  const g = k.geo;
  // Below the gaps the port vanishes into banks of steam and the lower city.
  g.use('concreteDark').box(20, -23, -180, 360, 1, 390, FACE.py);
  for (let i = 0; i < 96; i++) {
    const s = i % 2 ? 1 : -1;
    const x = s === 1 ? k.rand(156, 295) : k.rand(-215, -65);
    const z = k.rand(-455, 115), w = k.rand(3, 11), h = k.rand(5, 74), d = k.rand(5, 12);
    g.use('steelDark').tint(.48, .58, .72).box(x, h / 2 - 12, z, w, h / 2 + 12, d);
    g.use('panel').tint(.6, .71, .86).box(x, h - 13, z, w * .77, 5.4, d * .82);
    g.tint(1);
    g.use('steel').box(x + w * .3, h - 6, z, .22, 7, .22);
    g.use('emissiveRed').box(x + w * .3, h + 1, z, .27, .28, .27);
    for (let j = 0; j < h / 5; j++) {
      g.use(j % 5 ? 'glass' : 'emissiveDim').box(x, h - 15 - 4.8 * j, z, w + .08, .38, d + .08);
    }
  }
  meridian(k, -9, 37, -102, 25);
  meridian(k, 88, 43, -353, 36);
  meridian(k, -8, 31, -445, 26);
  for (const z of [-46, -185, -288]) {
    for (const x of [-44, 31]) {
      const h = k.rand(21, 36);
      g.use('steelDark').box(x, h / 2 - 9, z, 5, h / 2 + 9, 8);
      for (let n = 0; n < 4; n++) {
        g.use('panel').bevel(x, h - n * 6, z, 6.5, 1.6, 9, .6);
        g.use('glass').box(x, h - n * 6 - 2.7, z, 5.7, 1, 8.5);
        g.use('emissiveOrange').box(x, h - n * 6 - 1.65, z, 6, .06, 8.7);
      }
      g.use('steel').box(x, h + 4, z, .16, 5, .16);
      g.use('emissiveRed').box(x, h + 9, z, .27, .32, .27);
      for (const dx of [-2, 2]) cable(k, x + dx, h + 1, z, x + dx, 2, z - 27, 5, .08);
    }
  }
}

export function endWall(k: Kit, x: number, z: number, w: number, name: SignName, h = 8): void {
  k.mass('steelDark', x - w, 0, z - 1, x + w, h, z);
  for (const s of [-1, 1]) {
    k.geo.use('panel').bevel(x + s * w * .71, h * .5, z + .03, w * .28, h * .49, .12, .07);
    for (let i = 0; i < 3; i++) k.beam(x + s * (w * .45 + i * .55), 0, z + .18,
      x + s * (w * .57 + i * .55), h, z + .18, .055, .11, i === 0 ? 'emissiveOrange' : 'paintYellow');
    stencil(k, 'INSIGNIA', x + s * w * .78, h * .54, z + .17, h * .53, BONE);
  }
  sign(k, x, h * .66, z + .14, 0, name, Math.min(w * .77, 7));
  k.lampBar(x, h - .12, z + .4, 0, w * .65, 'white', 76, 12);
}

export function landing(k: Kit, x: number, z: number, r: number, y = 0): void {
  hoop(k, x, y + .009, z, r, .095, 'paintWhite', true);
  hoop(k, x, y + .012, z, r * .87, .036, 'emissiveCyan', true);
  floorStencil(k, 'BULLSEYE', x, z, 0, r * 1.14, SUN, y + .025);
  for (const s of [-1, 1]) {
    k.geo.use('paintYellow').box(x + s * r, y + .018, z, .42, .004, .1);
    k.geo.use('paintYellow').box(x, y + .018, z + s * r, .1, .004, .42);
  }
}
