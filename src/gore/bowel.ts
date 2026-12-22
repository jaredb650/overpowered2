import { Color } from 'three';
import { clamp } from '../core/math';

/** Shared size for the hanging loops, free strands and loose fragments. */
export const BOWEL_SCALE = 1.15;

const wall = new Color(0xda9181);
const flushed = new Color(0x942e40);
const crease = new Color(0x600c16);
const fat = new Color(0xeaba80);

/**
 * Bake the same pinched profile into the loose piece and the moving tube. Each section
 * draws in more on one side, with a fatty seam and blood collecting in the creases.
 * The profile follows the mesh through payout and twisting. Sampled when building or reusing a mesh.
 */
export function bowelProfile(ring: number, angle: number, seed: number, color: Color): number {
  const turn = angle + seed + 0.8 * Math.sin(ring * 0.22 + seed);
  const seam = Math.max(0, Math.cos(turn));
  const phase = ring * 1.12 + 0.75 * Math.sin(ring * 0.39 + seed) + 0.68 * Math.sin(turn);
  const pinch = (0.5 + 0.5 * Math.cos(phase)) ** 2 * (0.81 + 0.19 * seam);
  const flush = Math.sin(0.47 * ring + seed + 1.3 * Math.sin(angle * 2));
  const vein = Math.sin(ring * 1.63 + Math.sin(turn * 3) + seed);
  color.copy(wall).lerp(flushed, clamp(0.41 + 0.31 * flush + 0.17 * vein))
    .lerp(fat, seam ** 8 * (0.42 + 0.24 * vein))
    .lerp(crease, clamp(0.92 * pinch + 0.36 * Math.max(0, -flush)));
  return 1.05 + 0.1 * Math.sin(ring * 0.48 + seed) + 0.045 * vein - 0.48 * pinch;
}

const colonWall = new Color(0xd88273);
const pouch = new Color(0xaa4143);

/** Three lengthwise bands hold the colon in. Between them the wall bulges into
 * staggered pouches (haustra). Return the radius relative to the small bowel. */
export function colonProfile(ring: number, angle: number, seed: number, color: Color): number {
  const around = angle + 0.24 * Math.sin(ring * 0.28 + seed);
  const band = (0.5 + 0.5 * Math.cos(3 * around)) ** 3;
  const phase = 1.56 * ring + 0.57 * Math.sin(0.54 * ring + seed) + 0.74 * Math.sin(around);
  const groove = (0.5 + 0.5 * Math.cos(phase)) ** 2;
  const fleck = Math.sin(2.36 * ring + 4 * angle + seed);
  color.copy(colonWall).lerp(pouch, 0.43 + 0.27 * fleck)
    .lerp(fat, band * 0.49).lerp(crease, groove * (0.94 - 0.4 * band));
  return 1.02 + (1 - groove) * (0.95 - 0.45 * band) + 0.08 * fleck;
}
