/**
 * What the Deep Lines have been through: pipe racks and pilot flames down the Flare Line, the crew who died at the valve,
 * what hangs over the boil, the tallow in the cold store, the plant that feeds the presses and the gold getting in round the
 * last bulkhead. Looked at only: nothing here is a floor, a route or cover, and what a foot could reach is flat to a wall.
 * It runs last, on its own dice.
 */
import { FACE, type Mat } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { Dresser, WAX } from './dress';
import { CAGE, CEIL, CHAMBER, FLARE, GATES, PRESS, PRESS_BLOCKS, SUMP_DEEP_RACKS, TALLOW } from './plan';
import { cageLamp, chain, GLOW, hook, TONE, trim, valve, type Rgb } from './shell';
import { SUMP_RACKS } from '../../../campaign/sump/ids';
import type { P3 } from './stage';
import { deepScenery } from './scenery';
import type { MapSpec } from '../spec';

const PIPE: Rgb = TONE.tallowPipe;

// ------------------------------------------------------------------------------------------------
// The Flare Line
// ------------------------------------------------------------------------------------------------

/** Four pipes up a stretch of wall between two mouths, turned up into the roof at both ends. */
function rack(art: Dresser, x0: number, x1: number, wallZ: number, d: 1 | -1): void {
  const { k } = art;
  const z = wallZ + d * 0.3;
  const lines: readonly (readonly [number, number, Mat, Rgb])[] = [
    [1.42, 0.15, 'rust', PIPE], [1.82, 0.1, 'paintRed', [0.62, 0.3, 0.22]], [2.24, 0.19, 'steel', TONE.steel], [2.63, 0.075, 'paintYellow', [0.6, 0.5, 0.2]],
  ];
  lines.forEach(([y, r, mat, tint], i) => {
    const a = x0 + 0.24 + i * 0.36, b = x1 - 0.24 - i * 0.36;
    if (b - a < 0.8) return;
    art.run([a, y, z], [b, y, z], r, mat, tint, 5.5);
    for (const x of [a, b]) {
      art.run([x, y, z], [x, CEIL.gallery, z], r, mat, tint, 2.2);
      art.paint('steelDark', TONE.steel).lathe([0, -r * 1.25, r * 1.2, -r * 0.45, r * 1.2, r * 0.45, 0, r * 1.25], x, y, z, 7, true);
    }
    art.drips([a, y - r, z], [b, y - r, z], Math.max(2, Math.round((b - a) * 0.5)), 0.34, r * 0.3);
  });
  for (let x = x0 + 1.5; x < x1 - 1; x += 3.6) trim(k, 'steelDark', x - 0.05, 1.15, Math.min(wallZ, z + d * 0.02), x + 0.05, 2.85, Math.max(wallZ, z + d * 0.02), TONE.steelDark, 0.015);
}

/** A pilot flame: a riser off the rack, a cup, and fire that has not gone out since the line opened. */
function pilot(art: Dresser, x: number, y: number, z: number, d: 1 | -1, light = 34, reach = 8): void {
  const { k } = art;
  const zf = z + d * 0.62;
  art.paint('steelDark', TONE.steel).tube([x, y - 1.05, z + d * 0.28, x, y - 0.62, z + d * 0.28, x, y - 0.4, zf, x, y - 0.16, zf], 0.045, 7);
  art.paint('rust', PIPE, 0.8).lathe([0.05, -0.2, 0.15, -0.08, 0.19, 0.06, 0.15, 0.06, 0.1, -0.05], x, y, zf, 10);
  art.flames.push({ at: [x, y, zf], w: 0.62, h: 1.02 });
  k.light(x, y + 0.45, zf + d * 0.35, GLOW.fire, light, reach);
}

/** Somebody in a flare suit, dead. Feet toward local +Z for `sit`; on the face, head toward +Z, for `prone`. */
function casualty(art: Dresser, x: number, y: number, z: number, yaw: number, pose: 'sit' | 'prone', reach = false): void {
  const { k } = art;
  const sit = pose === 'sit';
  const J: Record<string, P3> = sit ? {
    pelvis: [0, 0.15, 0], chest: [0.03, 0.55, -0.14], neck: [0.05, 0.71, -0.1], head: [0.1, 0.8, 0.02], hipL: [-0.1, 0.13, 0.04], hipR: [0.1, 0.13, 0.04],
    kneeL: [-0.2, 0.43, 0.4], kneeR: [0.17, 0.12, 0.48], footL: [-0.17, 0.07, 0.72], footR: [0.26, 0.08, 0.92], shL: [-0.2, 0.62, -0.12], shR: [0.23, 0.6, -0.12],
    elL: [-0.34, 0.34, 0.02], elR: reach ? [0.36, 0.9, 0.03] : [0.36, 0.32, 0.0], haL: [-0.2, 0.17, 0.2], haR: reach ? [0.28, 1.17, 0.06] : [0.4, 0.06, 0.2],
  } : {
    pelvis: [0, 0.15, 0], chest: [0.03, 0.17, 0.42], neck: [0.05, 0.17, 0.6], head: [0.1, 0.14, 0.75], hipL: [-0.1, 0.13, -0.04], hipR: [0.1, 0.13, -0.04],
    kneeL: [-0.14, 0.1, -0.48], kneeR: [0.32, 0.1, -0.34], footL: [-0.18, 0.08, -0.9], footR: [0.3, 0.08, -0.76], shL: [-0.18, 0.17, 0.5], shR: [0.23, 0.16, 0.5],
    elL: [-0.42, 0.08, 0.38], elR: [0.42, 0.07, 0.74], haL: [-0.38, 0.05, 0.1], haR: [0.33, 0.05, 1.02],
  };
  const g = k.geo, suit: Rgb = [0.58, 0.25, 0.08], black: Rgb = [0.09, 0.085, 0.08];
  const limb = (a: string, b: string, ra: number, rb: number) => {
    const p = J[a]!, q = J[b]!;
    g.cyl(...p, ...q, ra, rb, 8, true, true);
    g.lathe([0, -rb, rb * 0.72, -rb * 0.7, rb, 0, rb * 0.72, rb * 0.7, 0, rb], ...q, 7, true);
  };
  k.push(x, y, z, yaw);
  art.paint('carpet', suit);
  limb('pelvis', 'chest', 0.155, 0.185);
  limb('chest', 'neck', 0.18, 0.09);
  for (const s of ['L', 'R']) {
    limb(`hip${s}`, `knee${s}`, 0.105, 0.075);
    limb(`knee${s}`, `foot${s}`, 0.075, 0.06);
    limb('chest', `sh${s}`, 0.12, 0.085);
    limb(`sh${s}`, `el${s}`, 0.075, 0.058);
    limb(`el${s}`, `ha${s}`, 0.056, 0.045);
  }
  // Reflective tape at the chest, knees and cuffs: what a lamp finds first.
  art.paint('paintWhite', [0.85, 0.85, 0.72]);
  const band = (a: string, b: string, f: number, r: number) => {
    const p = J[a]!, q = J[b]!, m = (t: number): P3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
    g.cyl(...m(f - 0.06), ...m(f + 0.06), r, r, 8, false, false);
  };
  band('pelvis', 'chest', 0.55, 0.186);
  for (const s of ['L', 'R']) { band(`knee${s}`, `foot${s}`, 0.45, 0.075); band(`el${s}`, `ha${s}`, 0.6, 0.056); }
  art.paint('rubber', black);
  for (const s of ['L', 'R']) {
    const f = J[`foot${s}`]!, h = J[`ha${s}`]!;
    g.bevel(f[0], f[1] + 0.02, f[2] + (sit ? 0.03 : -0.05), 0.055, 0.085, 0.12, 0.03);
    g.lathe([0, -0.06, 0.05, -0.03, 0.055, 0.03, 0, 0.06], h[0], h[1], h[2], 6, true);
  }
  // Hood, brim and a visor the fire has blinded.
  const [hx, hy, hz] = J.head!;
  art.paint('paintYellow', [0.68, 0.5, 0.12]).lathe([0.13, -0.02, 0.178, -0.015, 0.145, 0.02, 0.135, 0.08, 0.09, 0.14, 0, 0.165], hx, hy, hz, 12, true);
  art.paint('rubber', black).lathe([0, -0.14, 0.08, -0.12, 0.115, -0.04, 0.12, 0.02], hx, hy, hz, 10, true);
  art.paint('glass', [0.25, 0.12, 0.05]).bevel(hx + 0.01, hy - 0.05, hz + 0.105, 0.075, 0.045, 0.02, 0.012);
  g.tint(1);
  k.pop();
}

function flareLine(art: Dresser): void {
  const { k } = art;
  const g = k.geo, N = FLARE.z0, S = FLARE.z1;
  for (const [a, b] of [[-58.4, -51.7], [-42.3, -33.4], [-30.6, -19.7], [-10.3, -7.1], [-0.9, 4.3], [13.8, 19.2]] as const) rack(art, a, b, N, 1);
  for (const [a, b] of [[-58.4, -43.7], [-30.6, -11.7], [-2.3, 6.3], [18, 27.2]] as const) rack(art, a, b, S, -1);
  // Riveted hoops: the gallery is a pipe somebody walks down.
  for (const x of [-52.4, -34.6, -29.3, -10.9, -2.6, 4.9, 13.2]) {
    for (const [z, d] of [[N, 1], [S, -1]] as const) {
      // None in front of the crew's recess.
      if (d < 0 && (x === -10.9 || x === -2.6 || x === 13.2)) continue;
      art.paint('rust', TONE.steel, 0.9).bevel(x, 2.5, z + d * 0.09, 0.17, 2.5, 0.1, 0.03);
      k.beam(x, 3.9, z + d * 0.15, x, 4.88, z + d * 1.15, 0.1, 0.16, 'rust');
      art.paint('steel', TONE.steel);
      for (let y = 0.4; y < 4.8; y += 0.8) for (const o of [-0.1, 0.1]) g.cyl(x + o, y, z + d * 0.18, x + o, y, z + d * 0.215, 0.028, 0.02, 4, false, true);
    }
    art.paint('rust', TONE.steel, 0.9).bevel(x, 4.9, FLARE.midZ, 0.17, 0.12, 4, 0.03);
  }
  // Cables sagging from hoop to hoop, off the middle so nobody's head is near them.
  for (const [z, sag] of [[41.9, 0.5], [41.6, 0.36], [38.6, 0.42]] as const) {
    for (let x = -57; x < 17; x += 9.2) {
      const pts: number[] = [];
      for (let i = 0; i <= 6; i++) pts.push(x + (i / 6) * 9.2, 4.72 - sag * 4 * (i / 6) * (1 - i / 6), z);
      art.paint('rubber', [0.07, 0.07, 0.08]).tube(pts, 0.032, 5);
    }
  }
  for (const [x, z, d] of [[-54.4, S, -1], [-36.4, N, 1], [-21.6, S, -1], [-9, N, 1], [2.6, S, -1], [16.4, N, 1]] as const) pilot(art, x, 3.42, z, d);
  for (const [x, z, r] of [[-48, 42.6, 0.9], [-39, 37.4, 1.2], [-26, 42.8, 1.5], [-15, 38, 1], [-6, 37.4, 1.1], [3.4, 42.6, 0.8], [15, 37.5, 1.3], [22, 42.7, 1.2]] as const) {
    art.pool(x, 0.007, z, r, WAX, 'paintWhite');
    if (r > 1) art.pool(x + 0.7, 0.008, z - 0.4, r * 0.55, [0.07, 0.05, 0.035], 'rubber');
  }
  // Where the cross-over has been letting go: a beard of it, and hot tallow already coming through the clamp.
  art.drips([-32, 3.72, 37.6], [-32, 3.72, 42.4], 22, 1.1, 0.07);
  art.flames.push({ at: [-32, 3.74, 39.1], w: 0.5, h: 3.7, pour: true }, { at: [-32, 3.74, 39.75], w: 0.34, h: 3.7, pour: true });
  art.pool(-32, 0.05, 39.4, 0.75, [0.95, 0.55, 0.2], 'paintWhite');

  // The burner at the end of the line: an eye of fire in the corner's east wall, seen from the lift.
  const [bx, by, bz] = [29.95, 2.15, 38.6];
  k.push(bx, by, bz, 0, Math.PI / 2);
  art.paint('rust', TONE.steel, 0.9).lathe([1.72, 0, 1.72, 0.18, 1.5, 0.32, 1.22, 0.32, 1.12, 0.12], 0, 0, 0, 28);
  art.paint('rubber', [0.02, 0.015, 0.012]).lathe([1.14, 0.06, 0, 0.06], 0, 0, 0, 28);
  g.use('emissiveOrange').tint(1).lathe([1.13, 0.13, 1.07, 0.13], 0, 0, 0, 28);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    art.paint('steelDark', TONE.steel).cyl(c * 1.36, 0.3, s * 1.36, c * 1.36, 0.42, s * 1.36, 0.07, 0.06, 6, false, true);
    if (i % 2 === 0) g.cyl(c * 1.12, 0.2, s * 1.12, c * 0.34, 0.24, s * 0.34, 0.05, 0.03, 5, false, false);
  }
  g.tint(1);
  k.pop();
  for (const [z, y, w, h] of [[-0.72, -0.55, 0.7, 1.1], [0, -0.95, 0.95, 1.7], [0.72, -0.55, 0.7, 1.1]] as const) art.flames.push({ at: [bx - 0.42, by + y, bz + z], w, h });
  k.light(bx - 1.5, by + 0.2, bz, GLOW.fire, 62, 13);
  art.plate('BURNER 3 - MUST NOT GO OUT', [29.96, 4.05, bz], [-1, 0, 0], 3.1, 0.4, 0.27);

  art.plate('FLARE LINE 3', [-55, 3.62, N + 0.24], [0, 0, 1], 3, 0.62, 0.46);
  art.plate('FORM 7743-R REQUIRED PAST THIS FLANGE', [-38.6, 3.45, N + 0.24], [0, 0, 1], 4.2, 0.42, 0.24);
  art.plate('LEAKS ARE TO BE REPORTED BY THE SURVIVOR', [-16.2, 3.5, S - 0.24], [0, 0, -1], 4.6, 0.42, 0.24, '#d8a83c');
  art.plate('GAS IS NOT AN EXCUSE', [0.4, 3.62, S - 0.24], [0, 0, -1], 2.7, 0.46, 0.27);
  crew(art);
}

/**
 * The flare crew the radio talks about: two dead at the valve they were shutting, one face down short of it, and the rig
 * they carried The Kiln's fuel on, with its motto down the side.
 */
function crew(art: Dresser): void {
  const { k } = art;
  const g = k.geo, S = FLARE.z1;
  // The rig: a banded red tank on a sledge, against the crates.
  const y = 0.98, z = 45.52, r = 0.5;
  k.collide(14.05, 0.75, z, 1.25, 0.75, 0.5, 'metal');
  art.paint('paintRed', [0.72, 0.2, 0.13]).cyl(13.05, y, z, 15.05, y, z, r, r, 24, false, false);
  for (const s of [-1, 1]) {
    g.cyl(14.05 + s, y, z, 14.05 + s * 1.17, y, z, r, r * 0.55, 24, false, true);
    art.paint('steelDark', TONE.steel).cyl(14.05 + s * 0.99, y, z, 14.05 + s * 0.93, y, z, r * 1.05, r * 1.05, 24, true, true);
    trim(k, 'steelDark', 14.05 + s * 0.7 - 0.09, 0.08, z - 0.42, 14.05 + s * 0.7 + 0.09, 0.62, z + 0.42, TONE.steelDark, 0.03);
    g.use('steel').tint(...TONE.steel).tube([12.85, 0.08, z + s * 0.4, 15.1, 0.08, z + s * 0.4, 15.4, 0.3, z + s * 0.4], 0.05, 7);
    art.paint('paintRed', [0.72, 0.2, 0.13]);
  }
  art.paint('steelDark', TONE.steel).cyl(14.05, y + r - 0.04, z, 14.05, y + r + 0.2, z, 0.12, 0.1, 10, false, true);
  valve(k, 14.05, y + r + 0.02, z, 'y', 0.17, 'paintYellow');
  art.stencils.push({ text: 'FIRE IS LIGHT', at: [14.05, y + 0.02, z - r], normal: [0, 0, -1], right: [-1, 0, 0], h: 0.46, max: 1.78, color: '#f1e6c8', bend: r });
  // Hose from the rig to where The Kiln stands.
  art.paint('rubber', [0.06, 0.06, 0.06]).tube([13, 0.9, z, 12.75, 0.6, z - 0.2, 12.7, 0.07, 44.9, 13.3, 0.05, 44.3, 14.1, 0.05, 44.1, 14.3, 0.05, 43.6, 14, 0.06, 43.1], 0.042, 7);
  // The valve, on the main's drop beside the recess, and the one who had hold of it.
  const vx = 10.2, vz = S - 0.36;
  art.run([vx, 0, vz], [vx, 4.2, vz], 0.2, 'rust', PIPE, 1.4, 12);
  valve(k, vx, 1.22, vz - 0.12, 'z', 0.36, 'paintRed', -1);
  casualty(art, vx - 0.35, 0, vz - 0.32, Math.PI - 0.25, 'sit', true);
  casualty(art, 16.35, 0, 44.35, Math.PI + 0.5, 'sit');
  casualty(art, 8.3, 0, 42.75, Math.PI / 2 + 0.35, 'prone');
  for (const [x, zz, rr] of [[9.8, 42.9, 0.75], [16.2, 43.9, 0.6], [9.1, 42.9, 0.62]] as const) art.pool(x, 0.009, zz, rr, [0.17, 0.02, 0.015], 'rubber');
  // Scorch up the wall behind them: the main won.
  art.plate('IN CASE OF FIRE: CONTINUE', [12.4 - 2.2, 3.2, S - 0.6], [0, 0, -1], 2.1, 0.36, 0.22, '#d8a83c');
  k.light(10.4, 1.9, 42.6, GLOW.fire, 24, 5);
  k.light(14.05, 1.5, 44.4, GLOW.fire, 26, 4);
}

// ------------------------------------------------------------------------------------------------
// The Abattoir Bridge
// ------------------------------------------------------------------------------------------------

function bridge(art: Dresser): void {
  const { k } = art;
  const C = CHAMBER, g = k.geo;
  // The three mains the Lurkers use: lagging, flanges and long tallow off their bellies, over the boil and never over the walk's head height.
  for (const x of [20, 25, 30]) {
    for (let z = -19; z < 19; z += 3.8) {
      art.paint('steelDark', TONE.steel, 1.1).cyl(x, 7.75, z - 0.09, x, 7.75, z + 0.09, 0.74, 0.74, 12, true, true);
      art.paint('plaster', [0.5, 0.42, 0.3], art.dice.range(0.7, 1)).cyl(x, 7.75, z + 0.5, x, 7.75, z + 2.4, 0.61, 0.61, 12, true, true);
    }
    art.drips([x, 7.18, -19], [x, 7.18, 19], 34, 1.5, 0.1);
  }
  // Work lamps slung between them, throwing up as well as down: whatever hangs there is a shape against a lit pipe.
  for (const [x, z] of [[22.5, 9.5], [27.5, 1.5], [22.5, -9.5]] as const) {
    art.paint('steelDark', TONE.steel).cyl(x, 6.6, z, x, C.ceil, z, 0.03, 0.03, 6, false, false);
    art.paint('steelDark', TONE.steel).lathe([0.05, 0.3, 0.34, 0.02, 0.36, -0.04, 0.32, -0.04], x, 6.55, z, 12);
    g.use('emissiveWhite').tint(1, 0.72, 0.4).lathe([0.24, 0, 0, -0.05], x, 6.53, z, 10);
    k.light(x, 6.2, z, 0xffc27a, 34, 7.5);
    art.shafts.push({ from: [x, 6.5, z], to: [x, 0.3, z], r0: 0.3, r: 2.4, color: 0xffb060, strength: 0.17 });
  }
  // What did not make it to the line, on chains over the open wells, high enough to see under.
  for (const [cx, z0, z1] of [[15.4, -13.6, -7.6], [34.6, 7.6, 13.6]] as const) {
    for (const x of [cx - 1.5, cx + 1.5]) {
      k.beam(x, 8.3, z0, x, 8.3, z1, 0.09, 0.14, 'steelDark');
      for (let z = z0 + 0.5; z < z1; z += 1.45) {
        const foot = art.dice.range(3.1, 3.9);
        chain(k, x, foot + 1.95, 8.2, z, 0.2);
        hook(k, x, foot + 2.2, z, 0.34, 'z', 0.03);
        carcass(art, x, foot, z, art.dice.range(0, 6));
      }
    }
  }
  for (const [x, z] of [[15.4, -10.6], [34.6, 10.6]] as const) k.light(x, 1.4, z, GLOW.boil, 60, 7.5);
  // The feeds: hot tallow out of every outfall into the boil, and a skirt of it set on the wall round each.
  for (const z of [-15, -9, 9, 15]) for (const [x, d] of [[C.x0, 1], [C.x1, -1]] as const) {
    art.flames.push({ at: [x + d * 1.12, -3.15, z], w: 0.95, h: 2.9, pour: true });
    art.drips([x + d * 1.05, -3.45, z - 0.35], [x + d * 1.05, -3.45, z + 0.35], 4, 0.9, 0.07);
    k.light(x + d * 1.9, -4.2, z, GLOW.boil, 22, 6);
  }
  // Rust-streaked lining plates up both long walls, so the chamber has a size.
  for (const [x, d] of [[C.x0, 1], [C.x1, -1]] as const) {
    for (let z = -19; z < 19; z += 5.4) {
      art.paint('rust', TONE.steel, art.dice.range(0.5, 0.8)).bevel(x + d * 0.26, 1.2, z + 1.9, 0.06, 3.1, 2.3, 0.05);
      art.paint('steel', TONE.steel);
      for (let y = -1.5; y < 4.2; y += 1.35) for (const o of [0, 3.8]) g.cyl(x + d * 0.3, y, z + o, x + d * 0.37, y, z + o, 0.06, 0.045, 4, false, true);
    }
    art.run([x + d * 0.75, 5.4, C.z0 + 1], [x + d * 0.75, 5.4, C.z1 - 1], 0.36, 'rust', PIPE, 4, 12);
    art.drips([x + d * 0.75, 5.05, C.z0 + 2], [x + d * 0.75, 5.05, C.z1 - 2], 20, 1.2, 0.09);
  }
  art.plate('SUMP 3 - NOTHING SWIMS HERE ANY MORE', [15, 3.2, C.z0 + 0.62], [0, 0, 1], 6.6, 0.8, 0.5);
  art.plate('KEEP HANDS, FEET AND OPINIONS INSIDE THE RAIL', [25, 5.1, C.z1 - 0.62], [0, 0, -1], 5.8, 0.5, 0.29, '#d8a83c');
  art.plate('LOOK UP', [25, 5.62, C.z0 + 0.62], [0, 0, 1], 1.9, 0.62, 0.46, '#d8a83c');
}

/** A shape in a wet shroud, hung by the feet of it: broad at the shoulder, drawn in at the ties. */
function carcass(art: Dresser, x: number, y: number, z: number, yaw: number): void {
  const { k } = art;
  k.push(x, y, z, yaw);
  art.paint('plaster', [0.52, 0.42, 0.33], art.dice.range(0.65, 1));
  for (const s of [-0.1, 0.1]) k.geo.lathe([0, 0, 0.09, 0.05, 0.13, 0.3, 0.2, 0.62, 0.17, 1, 0.12, 1.3, 0.09, 1.62, 0.03, 1.95], s, 0, 0, 6, true);
  art.paint('rubber', [0.2, 0.04, 0.03]).lathe([0, -0.02, 0.12, 0.03, 0.15, 0.28, 0.16, 0.36], 0, 0, 0, 7, true);
  art.paint('rubber', [0.06, 0.06, 0.07]);
  for (const h of [0.95, 1.5]) k.geo.cyl(0, h, 0, 0, h + 0.05, 0, 0.26 - h * 0.05, 0.25 - h * 0.05, 8, false, false);
  k.pop();
}

// ------------------------------------------------------------------------------------------------
// The Tallow Line and the Cage
// ------------------------------------------------------------------------------------------------

function tallowLine(art: Dresser): void {
  const { k } = art;
  const T = TALLOW;
  for (const [wz, d] of [[T.z0, 1], [T.z1, -1]] as const) {
    // Tallow that has come through the panel joints and set on the tile, and the pipes it came from.
    for (let x = T.x0 + 3; x < T.x1 - 1; x += 5) {
      const w = art.dice.range(0.7, 1.6);
      art.drips([x, 3.02, wz + d * 0.24], [x + w, 3.02, wz + d * 0.24], 7, 1.7, 0.075);
      if (art.dice.next() < 0.5) art.pool(x + w / 2, 0.007, wz + d * 0.7, art.dice.range(0.5, 0.9), WAX, 'paintWhite');
    }
    art.run([T.x0 + 1, 4.55, wz + d * 0.42], [T.x1 - 1, 4.55, wz + d * 0.42], 0.2, 'rust', PIPE, 5, 10);
    art.run([T.x0 + 1, 5.0, wz + d * 0.34], [T.x1 - 1, 5.0, wz + d * 0.34], 0.11, 'steel', TONE.steel, 5, 8);
    art.drips([T.x0 + 2, 5.5, wz + d * 0.36], [T.x1 - 2, 5.5, wz + d * 0.36], 40, 0.5, 0.03);
  }
  // Under each lamp, the haze it stands in. These go out with it.
  for (let i = 0; i < 8; i++) art.shafts.push({ from: [-42 + 8 * i, 9.2, T.midZ], to: [-42 + 8 * i, 0.1, T.midZ], r0: 0.28, r: 3.3, color: 0xffa94a, strength: 0.3, lamp: i });
  art.plate('LINE 7', [12, 3.75, T.z0 + 0.3], [0, 0, 1], 2.6, 1, 0.8);
  art.plate('PRODUCT IS NOT TO BE ADDRESSED BY NAME', [-6, 3.7, T.z0 + 0.3], [0, 0, 1], 6, 0.7, 0.42);
  art.plate('IF THE LAMPS FAIL, STAY WHERE YOU ARE NEEDED', [-20, 3.7, T.z1 - 0.3], [0, 0, -1], 6.6, 0.7, 0.4, '#d8a83c');
  art.plate('LINE 7', [-34, 3.75, T.z0 + 0.3], [0, 0, 1], 2.6, 1, 0.8);

  // The Cage: signing-out rules over the two lockers, and light on what is in them.
  for (const [id, text] of [[SUMP_RACKS.cageAutocannon, 'HEAVY'], [SUMP_RACKS.cageLance, 'HEAVIER']] as const) {
    const [x, , z] = SUMP_DEEP_RACKS[id].at;
    art.plate(text, [x, 3.2, z + 0.42], [0, 0, 1], 1.9, 0.42, 0.32, '#d8a83c');
    k.light(x, 2.1, z + 0.7, 0xffd9a0, 52, 5);
  }
  art.plate('WEAPONS ARE ON LOAN. SO ARE YOU.', [CAGE.x0 + 0.3, 2.95, -30.2], [1, 0, 0], 3.2, 0.4, 0.24);
}

// ------------------------------------------------------------------------------------------------
// The Press Hall
// ------------------------------------------------------------------------------------------------

function pressHall(art: Dresser): void {
  const { k } = art;
  const P = PRESS, F = P.floorY, g = k.geo;
  PRESS_BLOCKS.filter(b => b.kind === 'press').forEach((b, i) => {
    const cx = (b.x0 + b.x1) / 2, front = b.z0 - 0.24;
    // The mouth: a seam of what is between the dies, squeezed out and running down the bed.
    const seam = b.y0 + 3.78, dz = b.z0 + 2.85;
    g.use('emissiveOrange').tint(1).box(cx, seam, dz, 4.05, 0.035, 0.02, FACE.nz);
    art.drips([cx - 4, seam - 0.04, dz - 0.03], [cx + 4, seam - 0.04, dz - 0.03], 26, 1.5, 0.09);
    for (const o of [-3.1, -0.9, 0.5, 2.7]) art.flames.push({ at: [cx + o, seam, dz - 0.14], w: 0.7, h: 1.95, pour: true });
    k.light(cx - 2.2, seam - 0.1, b.z0 + 0.4, 0xff5a1e, 58, 8.5);
    k.light(cx + 2.2, seam - 0.1, b.z0 + 0.4, 0xff5a1e, 58, 8.5);
    // The crown's face: its number, two rams the height of a man's house, and the gallows that feeds it from the roof.
    art.plate(`PRESS ${i + 1}`, [cx, 6.35, front], [0, 0, -1], 6.6, 1.9, 1.75, '#d9cfb4', TONE.pressDark);
    art.plate('FORTY PERSONS PER STROKE', [cx, 5.02, front], [0, 0, -1], 4.6, 0.5, 0.34, '#d8a83c', TONE.pressDark);
    for (const s of [-1, 1]) {
      const x = cx + s * 5.35;
      art.paint('rust', TONE.steel).cyl(x, 4.4, front - 0.3, x, 7.9, front - 0.3, 0.62, 0.62, 16, true, true);
      art.paint('steel', [0.7, 0.74, 0.78]).cyl(x, b.y0 + 1.9, front - 0.3, x, 4.4, front - 0.3, 0.3, 0.3, 14, false, false);
      art.paint('steelDark', TONE.steel);
      for (const y of [4.5, 6.1, 7.75]) g.cyl(x, y - 0.12, front - 0.3, x, y + 0.12, front - 0.3, 0.76, 0.76, 16, true, true);
      // Fat risers off the top into the roof, one bent toward the crane.
      art.run([cx + s * 3, b.y1, b.z0 + 3], [cx + s * 3, P.ceil, b.z0 + 3], 0.55, 'rust', PIPE, 2.6, 14);
      art.run([cx + s * 6, b.y1, b.z0 + 9], [cx + s * 6, P.ceil, b.z0 + 9], 0.38, 'steel', TONE.steel, 2.6, 12);
      cold(art, cx + s * 4.2, 10.6, b.z0 - 2.2, [cx + s * 2.6, 6, b.z0], 62, 9);
    }
    // The hopper over the ram.
    art.paint('rust', TONE.steel, 0.85).lathe([1.5, 10.8, 1.5, 11.8, 3.4, 14.2, 3.4, 16], cx, 0, b.z0 + 6.6, 4);
  });
  // The plant round the walls: mains at three heights, risers between the bays, a lamp here and there to give the far side a distance.
  const west = P.x0 + 0.5, east = P.x1, north = P.z0 + 0.5, south = P.z1;
  for (const [y, r, off, tint, mat] of [[8.4, 0.62, 1.1, PIPE, 'rust'], [10.1, 0.4, 0.8, TONE.steel, 'steel'], [11.2, 0.28, 0.6, [0.55, 0.26, 0.2], 'paintRed']] as const) {
    art.run([west + 1, y, north + off], [east - 1, y, north + off], r, mat, tint, 6, 12);
    art.run([west + 1, y, south - off], [east - 1, y, south - off], r, mat, tint, 6, 12);
    art.run([east - off, y, north + 1], [east - off, y, south - 1], r, mat, tint, 6, 12);
    art.run([west + off, y, north + 1], [west + off, y, south - 1], r, mat, tint, 6, 12);
  }
  for (let x = -92; x < -34; x += 12) art.drips([x, 7.8, north + 1.1], [x + 4, 7.8, north + 1.1], 7, 1.8, 0.13);
  for (const [x, z, nx, nz] of [[-88, north, 0, 1], [-70, north, 0, 1], [-34, -8, -1, 0], [-34, 12, -1, 0], [-64, south, 0, -1], [west, -10, 1, 0], [west, 20, 1, 0]] as const) {
    const lx = x + nx * 1.9, lz = z + nz * 1.9;
    art.paint('steelDark', TONE.steel).tube([x, 7.1, z, x + nx * 1.6, 7.2, z + nz * 1.6, lx, 6.9, lz], 0.05, 6);
    art.paint('steelDark', TONE.steel).lathe([0.06, 0.24, 0.3, 0, 0.32, -0.06], lx, 6.7, lz, 10);
    g.use('emissiveOrange').tint(1, 0.75, 0.4).lathe([0.2, 0, 0, -0.05], lx, 6.7, lz, 8);
    k.light(lx, 5.6, lz, 0xffa24a, 25, 12);
    art.shafts.push({ from: [lx, 6.6, lz], to: [lx, F, lz], r0: 0.25, r: 3.4, color: 0xff9a40, strength: 0.12 });
  }
  // Each pillar's number and the caged lamp that lights it: the four corners of the fight.
  PRESS_BLOCKS.filter(b => b.kind === 'pillar').forEach((b, i) => {
    const s = b.x0 < -64 ? 1 : -1, x = s > 0 ? b.x1 : b.x0, z = (b.z0 + b.z1) / 2;
    cageLamp(k, x + s * 0.02, F + 4.6, z, s, 0, 0, 'emissiveOrange', 0xffa24a, 34, 9);
    art.plate(`P${i + 1}`, [x + s * 0.05, F + 3.1, z], [s, 0, 0], 1.7, 1, 0.8, '#d8a83c');
    const n = b.z0 < 0 ? b.z0 : b.z1, d = b.z0 < 0 ? -1 : 1;
    if (d < 0) cageLamp(k, (b.x0 + b.x1) / 2, F + 4.2, n - 0.02, 0, 0, -1, 'emissiveWhite', GLOW.cold, 26, 6.5);
  });
  // The hook: rags of the harness that held the Titan, the wet that came off it, and one hard light on the steel.
  k.light(-64, 12.2, 1.6, GLOW.cold, 46, 5);
  for (const [dx, dz, l] of [[-0.5, -0.5, 4.6], [0.45, -0.2, 3.3], [0.1, 0.55, 5.6]] as const) {
    chain(k, -64 + dx, 12.6 - l, 12.8, 5 + dz, 0.3);
    art.paint('steelDark', TONE.steel).lathe([0.05, 0.16, 0.22, 0.1, 0.24, -0.1, 0.07, -0.16], -64 + dx, 12.5 - l, 5 + dz, 8);
  }
  art.pool(-64, F + 0.024, 6, 2.6, [0.1, 0.03, 0.022], 'rubber');
  art.pool(-62.4, F + 0.022, 8.4, 1.4, WAX, 'paintWhite');
  for (let i = 0; i < 9; i++) art.pool(art.dice.range(-92, -36), F + 0.007, art.dice.range(-7, 13), art.dice.range(0.7, 1.7), i % 3 ? [0.08, 0.05, 0.035] : WAX, i % 3 ? 'rubber' : 'paintWhite');
  art.shafts.push({ from: [-64, 15.6, 6], to: [-64, F, 6], r0: 2.2, r: 6.6, color: 0x9fcfff, strength: 0.17 });
  art.plate('THE FLOOR IS PART OF THE MACHINE', [-64, 3.2, south - 0.22], [0, 0, -1], 9, 1.1, 0.74, '#d8a83c');
  bulkhead(art);
}

/** A cold floodlight on an arm, aimed at a face of a press. */
function cold(art: Dresser, x: number, y: number, z: number, look: P3, power: number, reach: number): void {
  const { k } = art;
  art.paint('steelDark', TONE.steel).cyl(x, y, z, x, PRESS.ceil, z, 0.06, 0.06, 6, false, false);
  const dx = look[0] - x, dy = look[1] - y, dz = look[2] - z, l = Math.hypot(dx, dy, dz);
  const e = (f: number): P3 => [x + (dx / l) * f, y + (dy / l) * f, z + (dz / l) * f];
  art.paint('steelDark', TONE.steel).cyl(...e(-0.25), ...e(0.3), 0.2, 0.44, 12, true, false);
  k.geo.use('emissiveWhite').tint(0.7, 0.88, 1).cyl(...e(0.2), ...e(0.24), 0.3, 0.3, 12, false, true);
  const p = e(0.9);
  k.light(...p, 0xa9d6ff, power, reach);
}

/** The way down: gold getting in round the last door, and what grows toward it. */
function bulkhead(art: Dresser): void {
  const { k } = art;
  const [x0, , z] = GATES.pressExit.at, F = PRESS.floorY, w = GATES.pressExit.width / 2, h = GATES.pressExit.height, x = x0 + 0.62, out: P3 = [1, 0, 0];
  const root = (s: number, a: number): P3 => [x, F + a, z + s * (w + 1.1)];
  for (const s of [-1, 1]) {
    for (const [a, dy, dz, r] of [[1.2, 0.4, 7.5, 0.3], [3.2, 3.4, 8.5, 0.24], [5.2, 6.8, 7, 0.32], [5.8, 9, 3.4, 0.26], [0.4, -0.2, 5, 0.2]] as const) {
      const from = root(s, a);
      art.vein(from, [x, Math.max(F + 0.2, from[1] + dy), z + s * (w + 1.1 + dz)], out, r, 0.8, true);
    }
    art.vein([x + 0.3, F + 0.14, z + s * (w + 0.8)], [x + 7.5, F + 0.1, z + s * (w + 3.4)], [0, 1, 0], 0.17, 0.7, true);
    art.drips([x + 0.5, F + h + 0.55, z], [x + 0.5, F + h + 0.55, z + s * w], 12, 1.4, 0.1);
    // Light through the jamb where the leaf does not meet it, in the floor's wet and in the air.
    k.geo.use('lava').tint(1).box(x + 0.5, F + h / 2, z + s * (w - 0.03), 0.01, h / 2 - 0.1, 0.035, FACE.px);
    k.light(x + 2.4, F + 1.6, z + s * (w + 0.5), GLOW.gold, 40, 8);
    art.shafts.push({ from: [x + 0.4, F + h - 0.4, z + s * 1.6], to: [x + 11, F + 0.1, z + s * 3], r0: 0.5, r: 2.2, color: 0xffb648, strength: 0.32 });
  }
  k.geo.use('lava').tint(1).box(x + 0.5, F + h - 0.03, z, 0.01, 0.035, w - 0.1, FACE.px);
  art.vein([x, F + h + 0.9, z - 3], [x, F + h + 7.5, z + 1.5], out, 0.36, 1, true);
  art.vein([x, F + h + 0.9, z + 2.4], [x, F + h + 8.4, z - 2.2], out, 0.28, 1.2, true);
  art.pool(x + 4, F + 0.012, z, 2.6, [0.95, 0.66, 0.28], 'paintWhite');
  art.plate('KETTLE ACCESS - WARM CLOTHING NOT REQUIRED', [x + 0.42, F + h + 1.55, z], [1, 0, 0], 6.4, 0.72, 0.42, '#e2b04a');
}

export function authorDressing(k: Kit, spec: MapSpec): void {
  const art = new Dresser(k, 7743);
  flareLine(art);
  bridge(art);
  tallowLine(art);
  pressHall(art);
  k.geo.tint(1);
  spec.scenery = ctx => deepScenery(ctx, art);
}
