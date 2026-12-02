/** What stands on the plan: crates, pillars, colonnades, doors that go nowhere, site paint and the lights. */
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { signPanel, wallLamp } from '../../kit/props';
import { signId } from '../../kit/signs';
import { stencil } from '../../kit/stencil';
import type { MapSpec } from '../spec';
import { BOMB_SITES, COLONNADES, type Crate, CRATES, LV, PILLARS, type Rgb } from './plan';
import { SLATE_DARK, SLATE_RGB, STONE, STONE_DARK, STONE_TRIM } from './shell';

const AMBER: Rgb = [1.0, 0.62, 0.16];
const CYAN: Rgb = [0.3, 0.82, 1.0];
/** Yaw that turns a prop's front (local +Z) to face a compass way. */
const F_S = 0, F_E = Math.PI / 2, F_N = Math.PI, F_W = -Math.PI / 2;

/** A supply crate: battened timber, or a ribbed steel case. Its collider is the plain box. */
function crate(k: Kit, spec: MapSpec, c: Crate): void {
  const g = k.geo;
  const hw = c.w / 2, hd = c.d / 2, h = c.h;
  k.push(c.x, c.y, c.z, c.yaw ?? 0);
  k.collide(0, h / 2, 0, hw, h / 2, hd, c.steel ? 'metal' : 'concrete');
  if (c.steel) {
    g.use('panel').tint(0.62, 0.7, 0.76).bevel(0, h / 2, 0, hw - 0.02, h / 2 - 0.02, hd - 0.02, 0.05);
    g.use('steelDark').tint(0.5, 0.55, 0.62);
    for (const s of [1, -1]) {
      // Ribs on all four sides: a case reads as a case from wherever it is seen.
      for (let u = -hw + 0.3; u < hw - 0.1; u += 0.45) g.box(u, h / 2, s * (hd - 0.01), 0.05, h / 2 - 0.14, 0.03, FACE.all);
      for (let u = -hd + 0.3; u < hd - 0.1; u += 0.45) g.box(s * (hw - 0.01), h / 2, u, 0.03, h / 2 - 0.14, 0.05, FACE.all);
    }
    g.bevel(0, h - 0.05, 0, hw, 0.05, hd, 0.02);
    g.bevel(0, 0.05, 0, hw, 0.05, hd, 0.02);
    g.use('hazard').tint(0.85).box(0, h * 0.72, hd + 0.004, hw * 0.5, 0.07, 0.001, FACE.pz);
  } else {
    const shade = 0.86 + k.rng() * 0.2;
    g.use('plywood').tint(0.74 * shade, 0.6 * shade, 0.42 * shade).bevel(0, h / 2, 0, hw - 0.03, h / 2 - 0.03, hd - 0.03, 0.02);
    g.use('plywood').tint(0.52, 0.4, 0.27);
    // Corner posts, rails and one diagonal brace a side.
    for (const sx of [1, -1]) for (const sz of [1, -1]) g.bevel(sx * (hw - 0.06), h / 2, sz * (hd - 0.06), 0.07, h / 2, 0.07, 0.015);
    for (const v of [0.07, h - 0.07]) {
      for (const sz of [1, -1]) g.bevel(0, v, sz * (hd - 0.02), hw, 0.07, 0.035, 0.012);
      for (const sx of [1, -1]) g.bevel(sx * (hw - 0.02), v, 0, 0.035, 0.07, hd, 0.012);
    }
    const diag = Math.hypot(c.w - 0.3, h - 0.3);
    for (const sz of [1, -1]) {
      k.push(0, h / 2, sz * (hd - 0.015), 0, Math.atan2(h - 0.3, c.w - 0.3) * sz);
      g.bevel(0, 0, 0, diag / 2, 0.05, 0.02, 0.008);
      k.pop();
    }
  }
  g.tint(1);
  k.pop();
  spec.plan?.blocks.push({ x0: c.x - hw, z0: c.z - hd, x1: c.x + hw, z1: c.z + hd });
}

/** A square pier with a stepped base and a capital. */
function pillar(k: Kit, spec: MapSpec, x: number, z: number, y0: number, h: number, w: number, tone: Rgb, lowTone: Rgb): void {
  const g = k.geo;
  const hw = w / 2;
  k.collide(x, y0 + h / 2, z, hw, h / 2, hw, 'concrete');
  g.use('concrete').tint(tone[0], tone[1], tone[2]).bevel(x, y0 + h / 2, z, hw - 0.02, h / 2, hw - 0.02, 0.08);
  g.use('concreteDark').tint(lowTone[0], lowTone[1], lowTone[2]).bevel(x, y0 + 0.28, z, hw + 0.14, 0.28, hw + 0.14, 0.06);
  g.use('plaster').tint(STONE_TRIM[0], STONE_TRIM[1], STONE_TRIM[2]).bevel(x, y0 + h - 0.22, z, hw + 0.12, 0.22, hw + 0.12, 0.05);
  // Chamfer lines down each face.
  g.use('concreteDark').tint(lowTone[0] * 0.8, lowTone[1] * 0.8, lowTone[2] * 0.8);
  for (const s of [1, -1]) {
    g.box(x, y0 + h / 2, z + s * (hw - 0.012), 0.03, h / 2 - 0.6, 0.004, s > 0 ? FACE.pz : FACE.nz);
    g.box(x + s * (hw - 0.012), y0 + h / 2, z, 0.004, h / 2 - 0.6, 0.03, s > 0 ? FACE.px : FACE.nx);
  }
  g.tint(1);
  spec.plan?.blocks.push({ x0: x - hw, z0: z - hw, x1: x + hw, z1: z + hw });
}

/** Columns along a wall, an entablature across their heads and a shade roof back to the wall. */
function colonnade(k: Kit, spec: MapSpec, x0: number, x1: number, z: number, face: 1 | -1): void {
  const g = k.geo;
  const top = 4.3, n = Math.max(1, Math.round((x1 - x0) / 3.1));
  for (let i = 0; i <= n; i++) pillar(k, spec, x0 + ((x1 - x0) * i) / n, z, 0, top, 0.7, STONE, STONE_DARK);
  const cx = (x0 + x1) / 2, hx = (x1 - x0) / 2 + 0.5;
  g.use('plaster').tint(STONE_TRIM[0], STONE_TRIM[1], STONE_TRIM[2]).bevel(cx, top + 0.3, z, hx, 0.3, 0.42, 0.06);
  g.use('concrete').tint(STONE[0] * 0.9, STONE[1] * 0.9, STONE[2] * 0.9).bevel(cx, top + 0.72, z + face * 0.06, hx + 0.08, 0.12, 0.52, 0.04);
  // The roof runs from the entablature back to the wall, 1.2 m behind the columns.
  const back = z - face * 1.2;
  g.use('concreteDark').tint(0.7, 0.66, 0.6).slab(cx, top + 0.5, (z + back) / 2, hx, 0.1, 0.6, 2, FACE.py | FACE.ny);
  g.tint(1);
  k.collide(cx, top + 0.45, (z + back) / 2, hx, 0.4, 0.9, 'concrete', false);
}

/** A door that was bricked up long ago: jambs and a lintel proud of the wall, a steel leaf set back between them. */
function blindDoor(k: Kit, x: number, y: number, z: number, yaw: number, w = 1.8, h = 2.7, slate = false): void {
  const g = k.geo;
  const trim: Rgb = slate ? [0.62, 0.68, 0.8] : STONE_TRIM;
  k.push(x, y, z, yaw);
  g.use('steelDark').tint(0.3, 0.33, 0.4).bevel(0, h / 2, 0.03, w / 2, h / 2, 0.03, 0.01);
  g.use('steel').tint(0.36, 0.4, 0.48);
  for (const v of [h * 0.3, h * 0.7]) g.bevel(0, v, 0.065, w / 2 - 0.18, h * 0.14, 0.012, 0.01);
  g.use('steelDark').tint(0.7).bevel(w / 2 - 0.2, h * 0.48, 0.09, 0.03, 0.12, 0.03, 0.01);
  g.use('plaster').tint(trim[0], trim[1], trim[2]);
  for (const s of [1, -1]) g.bevel(s * (w / 2 + 0.16), h / 2, 0.1, 0.16, h / 2, 0.1, 0.04);
  g.bevel(0, h + 0.2, 0.11, w / 2 + 0.4, 0.2, 0.12, 0.05);
  g.use('concreteDark').tint(0.5, 0.46, 0.4).bevel(0, 0.06, 0.2, w / 2 + 0.3, 0.06, 0.2, 0.02);
  g.tint(1);
  k.pop();
}

/** A waist-high concrete post. */
function bollard(k: Kit, x: number, z: number, y = 0): void {
  const g = k.geo;
  g.use('concrete').tint(0.86, 0.84, 0.8).cyl(x, y, z, x, y + 0.86, z, 0.2, 0.17, 10, false, true);
  g.use('paintYellow').tint(0.9, 0.7, 0.2).cyl(x, y + 0.6, z, x, y + 0.72, z, 0.178, 0.174, 10, false, false);
  g.tint(1);
  k.collide(x, y + 0.43, z, 0.17, 0.43, 0.17, 'concrete', false);
}

/** A flat painted stroke on a floor. */
function stroke(k: Kit, ax: number, az: number, bx: number, bz: number, y: number, w: number, rgb: Rgb): void {
  k.along(ax, y + 0.014, az, bx, y + 0.014, bz, len => {
    k.geo.use('paintWhite').tint(rgb[0], rgb[1], rgb[2]).box(len / 2, 0, 0, len / 2, 0.001, w / 2, FACE.py);
    k.geo.tint(1);
  });
}

/** The site: a broken amber frame on the floor and the letter, readable from the way in. */
function siteMark(k: Kit, site: { x: number; y: number; z: number }, letter: 'A' | 'B', rgb: Rgb): void {
  const { x, y, z } = site;
  const r = 5;
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
    stroke(k, x + sx * r, z + sz * r, x + sx * (r - 2.4), z + sz * r, y, 0.22, rgb);
    stroke(k, x + sx * r, z + sz * r, x + sx * r, z + sz * (r - 2.4), y, 0.22, rgb);
  }
  const w = 0.34;
  if (letter === 'A') {
    stroke(k, x - 1.5, z + 2, x, z - 2, y, w, rgb);
    stroke(k, x + 1.5, z + 2, x, z - 2, y, w, rgb);
    stroke(k, x - 0.85, z + 0.5, x + 0.85, z + 0.5, y, w, rgb);
  } else {
    stroke(k, x - 1.2, z + 2, x - 1.2, z - 2, y, w, rgb);
    stroke(k, x - 1.2, z - 2, x + 0.7, z - 2, y, w, rgb);
    stroke(k, x + 0.7, z - 2, x + 1.2, z - 1.4, y, w, rgb);
    stroke(k, x + 1.2, z - 1.4, x + 1.2, z - 0.6, y, w, rgb);
    stroke(k, x + 1.2, z - 0.6, x + 0.7, z, y, w, rgb);
    stroke(k, x - 1.2, z, x + 0.7, z, y, w, rgb);
    stroke(k, x + 0.7, z, x + 1.3, z + 0.6, y, w, rgb);
    stroke(k, x + 1.3, z + 0.6, x + 1.3, z + 1.4, y, w, rgb);
    stroke(k, x + 1.3, z + 1.4, x + 0.7, z + 2, y, w, rgb);
    stroke(k, x - 1.2, z + 2, x + 0.7, z + 2, y, w, rgb);
  }
}

/** A floodlight on a wall bracket: the warm light of a site, where a mast would be cover. */
function flood(k: Kit, x: number, y: number, z: number, yaw: number, color: 'orange' | 'white' | 'cyan', power: number, radius: number): void {
  const g = k.geo;
  k.push(x, y, z, yaw);
  g.use('steelDark').tint(0.5).bevel(0, 0, 0.3, 0.06, 0.06, 0.3, 0.02);
  g.bevel(0, -0.08, 0.66, 0.42, 0.2, 0.12, 0.04);
  g.use(color === 'orange' ? 'emissiveOrange' : color === 'cyan' ? 'emissiveCyan' : 'emissiveWhite').box(0, -0.1, 0.79, 0.36, 0.15, 0.01, FACE.pz | FACE.ny);
  k.light(0, -1.2, 2.6, color, power, radius);
  k.pop();
}

export function authorDressing(k: Kit, spec: MapSpec): void {
  for (const c of CRATES) crate(k, spec, c);
  for (const [x, z] of PILLARS) pillar(k, spec, x, z, 0, 6.2, 1.6, SLATE_RGB, SLATE_DARK);
  for (const c of COLONNADES) colonnade(k, spec, c.x0, c.x1, c.z, c.face);

  // Beams from pillar to pillar across Site B: the "vault" a pod cannot land through.
  const g = k.geo;
  g.use('concrete').tint(SLATE_RGB[0] * 0.9, SLATE_RGB[1] * 0.9, SLATE_RGB[2] * 0.9);
  for (const z of [-12, -30]) g.bevel(-38, 6.5, z, 9.2, 0.34, 0.5, 0.08);
  for (const x of [-46, -38, -30]) g.bevel(x, 6.5, -21, 0.4, 0.3, 9, 0.08);
  g.tint(1);

  siteMark(k, BOMB_SITES.a, 'A', AMBER);
  siteMark(k, BOMB_SITES.b, 'B', AMBER);
  // Lane lines: amber up Long and the catwalk to A, cyan through the tunnels and the crossover to B.
  stroke(k, 48, 16, 48, -12, 0, 0.16, AMBER);
  stroke(k, 11, 14, 11, -4, 0, 0.16, AMBER);
  stroke(k, -45, 28, -45, -2, 0, 0.16, CYAN);
  stroke(k, -16, -8, -21, -10, 0, 0.16, CYAN);

  // Doors that go nowhere, on the long blank faces.
  blindDoor(k, 34, 0, 2, F_E, 1.8, 2.7, true);
  blindDoor(k, 34, 0, -10, F_E, 1.8, 2.7, true);
  blindDoor(k, 52, 0, 2, F_W);
  blindDoor(k, -12, 0, -42, F_S);
  blindDoor(k, 4, 0, -42, F_S);
  blindDoor(k, -10, 0, 44, F_N);
  blindDoor(k, 10, 0, 44, F_N);
  blindDoor(k, -52, 0, -20, F_E);
  blindDoor(k, -38, 0, -40, F_S, 2.4, 3);
  blindDoor(k, 30, LV.high, -42, F_S);
  blindDoor(k, 44, LV.high, -42, F_S, 2.4, 3);
  blindDoor(k, 14, 0, 6, F_W, 1.6, 2.5, true);
  blindDoor(k, -30, 0, 32, F_S);
  blindDoor(k, 30, 0, 32, F_S);

  // Bollards at the mouths of the lanes.
  for (const x of [-3, 0, 3]) bollard(k, x, 29.4);
  for (const z of [34.5, 38, 41.5]) { bollard(k, -22.6, z); bollard(k, 22.6, z); }
  for (const x of [42.8, 49.4, 51]) bollard(k, x, 17.2);
  for (const x of [-4, 0, 4]) bollard(k, x, -24.6);

  // Signs and stencils. The big 2 is the docket.
  signPanel(k, 46, 4.5, 18 - 0.14, F_N, 3.4, 0.8, signId('CHECKPOINT'));
  signPanel(k, 34 + 0.14, 6.2, -2, F_E, 4.2, 0.9, signId('RECORDS'));
  signPanel(k, -44, 4.6, 32 + 0.14, F_S, 3, 0.7, signId('NO LOITERING'));
  signPanel(k, -4, 5.2, -42 + 0.14, F_S, 5.4, 0.9, signId('SOCIETAL COMPLIANCE'));
  signPanel(k, 0, 5.2, 44 - 0.14, F_N, 5.4, 0.9, signId('FILE IN TRIPLICATE'), false);
  k.push(14 - 0.07, 4.6, 19, F_W);
  stencil(k, '2', 0, 0, 0, 2.6, [0.92, 0.6, 0.2]);
  k.pop();
  k.push(-22 + 0.07, 3.4, -15, F_E);
  stencil(k, 'ARROW', 0, 0, 0, 1.2, CYAN);
  k.pop();

  // Light. Dawn does the open lanes; the sites burn amber and the concrete stays cold.
  flood(k, 36, 8.6, -42 + 0.2, F_S, 'orange', 90, 22);
  flood(k, 52 - 0.2, 8.4, -33, F_W, 'orange', 80, 20);
  flood(k, -38, 5.8, -40 + 0.2, F_S, 'orange', 80, 20);
  flood(k, -52 + 0.2, 5.8, -22, F_E, 'orange', 80, 20);
  flood(k, -24 - 0.2, 5.8, -26, F_W, 'orange', 50, 16);
  flood(k, 0, 5.8, -42 + 0.2, F_S, 'cyan', 60, 20);
  flood(k, 0, 6.8, 44 - 0.2, F_N, 'white', 60, 20);
  flood(k, 34 + 0.2, 8.2, 6, F_E, 'white', 60, 22);
  flood(k, 14 - 0.2, 8.2, 8, F_W, 'cyan', 36, 14);
  flood(k, -22 + 0.2, 4.6, -16, F_E, 'cyan', 34, 12);
  wallLamp(k, -6 + 0.12, 2.6, 26, F_E, 'white', 12, 9);
  wallLamp(k, 6 - 0.12, 2.6, 26, F_W, 'white', 12, 9);
  wallLamp(k, -6 + 0.12, 1.4, -4, F_E, 'cyan', 14, 9);
  wallLamp(k, 6 - 0.12, 1.4, -18, F_W, 'cyan', 12, 9);
  wallLamp(k, 34 + 0.12, 1.2, 22, F_E, 'orange', 12, 8);
  wallLamp(k, 20 - 0.12, 5.2, -20, F_W, 'orange', 16, 10);
  wallLamp(k, -52 + 0.12, 3, 38, F_E, 'white', 14, 10);
  wallLamp(k, 52 - 0.12, 3, 38, F_W, 'white', 14, 10);
}
