/** The exploding tank's looks. What it is, its collider and its blast are in objects.ts, and are the same for both. */
import { FACE, Geo } from './kit/geo';

const DOME: number[] = [];
for (let i = 0; i <= 5; i++) DOME.push(Math.max(0.01, Math.cos((i / 10) * Math.PI) * 0.95), 2.1 + Math.sin((i / 10) * Math.PI) * 1.05);

/** The vessel itself, in the paint in hand. */
function vessel(g: Geo, seg: number): void {
  g.lathe([0.95, 1, 0.95, 2.1], 0, 0, 0, seg, false);
  g.lathe([0.01, 0.7, 0.42, 0.74, 0.76, 0.85, 0.95, 1], 0, 0, 0, seg, true);
  g.lathe(DOME, 0, 0, 0, seg, true);
}
/** The hot band that says "shoot this". */
const band = (g: Geo, seg: number): void => { g.use('emissiveRed').lathe([0.97, 2.0, 0.97, 2.08], 0, 0, 0, seg, false); };

/** `objects.ts` draws one bucket a material, and the map's quarters meet at the origin: `setChunkBounds` puts the whole tank in one of them. A pressure vessel on four legs, which stand on the four arms of its plinth. */
export function plainTank(): Geo {
  const g = new Geo();
  g.setChunkBounds(-10, 40);
  g.use('paintRed');
  vessel(g, 16);
  g.use('steelDark');
  g.bevel(0, 0.25, 0, 1.15, 0.25, 0.6, 0.05);
  g.bevel(0, 0.25, 0, 0.6, 0.25, 1.15, 0.05);
  g.lathe([0.95, 1.45, 1, 1.47, 1, 1.63, 0.95, 1.65], 0, 0, 0, 16, false);
  for (let i = 0; i < 4; i++) {
    g.push(0, 0, 0, (i * Math.PI) / 2);
    // Foot, web, flange, and the pad that spreads the load on the shell.
    g.bevel(0.95, 0.52, 0, 0.17, 0.022, 0.2, 0.01);
    g.box(0.93, 0.93, 0, 0.06, 0.4, 0.022, FACE.pz | FACE.nz | FACE.nx);
    g.bevel(1.0, 0.99, 0, 0.022, 0.47, 0.13, 0.01);
    g.box(0.95, 1.26, 0, 0.018, 0.16, 0.2, FACE.px | FACE.pz | FACE.nz | FACE.py | FACE.ny);
    for (const z of [-0.155, 0.155]) g.cyl(1.04, 0.54, z, 1.04, 0.59, z, 0.026, 0.026, 6, false, true);
    g.pop();
  }
  // The drain under it, and on top the valve in its guard with the relief beside it.
  g.cyl(0, 0.5, 0, 0, 0.75, 0, 0.075, 0.075, 8, false, false);
  g.lathe([0.17, 0.5, 0.17, 0.53, 0.075, 0.55], 0, 0, 0, 8, false);
  g.lathe([0.34, 3.04, 0.34, 3.24, 0.31, 3.24, 0.31, 3.06], 0, 0, 0, 12, false);
  g.cyl(0, 3.1, 0, 0, 3.36, 0, 0.075, 0.075, 8);
  g.cyl(-0.13, 3.34, 0, 0.13, 3.34, 0, 0.03, 0.03, 6);
  g.cyl(0, 3.36, 0, 0, 3.4, 0, 0.13, 0.13, 10);
  band(g, 16);
  return g;
}

/** A hand wheel about y, its rim `r` across. */
function wheel(g: Geo, x: number, y: number, z: number, r: number): void {
  g.lathe([r - 0.018, y - 0.012, r, y, r - 0.018, y + 0.012, r - 0.036, y, r - 0.018, y - 0.012], x, 0, z, 10, true);
  for (const a of [0, 1.05, 2.1]) { const c = Math.cos(a) * (r - 0.02), s = Math.sin(a) * (r - 0.02); g.cyl(x - c, y, z - s, x + c, y, z + s, 0.009, 0.009, 4, false, false); }
  g.cyl(x, y - 0.12, z, x, y + 0.02, z, 0.018, 0.018, 6);
}

/**
 * The same vessel for a map that shows it close (`MapSpec.tankFitted`): on a round concrete pad, with braced legs, a ladder at -x, the filling
 * line down +x, a gauge and warning diamonds at +z and -z, and a caged valve on top. Four more materials on one instance.
 */
export function fittedTank(): Geo {
  const g = new Geo();
  g.setChunkBounds(-10, 40);
  g.use('wallPaint').tint(0.38, 0.014, 0.016);
  vessel(g, 24);
  g.tint(1);
  g.use('concrete').tint(0.8).lathe([1.42, 0, 1.42, 0.13, 1.37, 0.18, 0.001, 0.18], 0, 0, 0, 28);
  g.tint(1).use('steelDark');
  // Weld seams and the ring the legs are welded to.
  g.lathe([0.95, 1.0, 0.962, 1.012, 0.962, 1.03, 0.95, 1.042], 0, 0, 0, 24);
  g.lathe([0.95, 1.4, 0.995, 1.41, 0.995, 1.55, 0.95, 1.56], 0, 0, 0, 24);
  for (let i = 0; i < 4; i++) {
    g.push(0, 0, 0, (i + 0.5) * (Math.PI / 2));
    g.box(0.96, 0.196, 0, 0.16, 0.016, 0.16, FACE.noBottom);
    for (const x of [0.85, 1.07]) for (const z of [-0.11, 0.11]) g.box(x, 0.225, z, 0.02, 0.018, 0.02, FACE.noBottom);
    // An I section: flanges out and in, the web between, and a gusset at the foot.
    for (const x of [0.875, 1.045]) g.box(x, 0.8, 0, 0.012, 0.6, 0.085);
    g.box(0.96, 0.8, 0, 0.08, 0.6, 0.012, FACE.pz | FACE.nz);
    g.box(0.96, 0.31, 0, 0.13, 0.1, 0.009, FACE.pz | FACE.nz);
    g.pop();
    // Rods crossed between this leg and the next.
    const a = (i + 0.5) * (Math.PI / 2), c = a + Math.PI / 2, r = 0.95;
    for (const [u, v] of [[a, c], [c, a]] as const) g.cyl(Math.cos(u) * r, 0.36, Math.sin(u) * r, Math.cos(v) * r, 0.98, Math.sin(v) * r, 0.014, 0.014, 5, false, false);
  }
  // The drain: down, round, and out to a wheel valve at the front of the pad.
  g.use('steelDark').tint(1).tube([0, 0.78, 0, 0, 0.42, 0, 0, 0.36, 0.06, 0, 0.36, 0.86], 0.05, 8);
  g.lathe([0.1, 0.66, 0.1, 0.7, 0.05, 0.7], 0, 0, 0, 10);
  for (const z of [0.52, 0.86]) g.cyl(0, 0.36, z, 0, 0.36, z + 0.03, 0.09, 0.09, 10);
  g.box(0, 0.36, 0.7, 0.06, 0.065, 0.07);
  g.use('paintYellow').tint(1);
  wheel(g, 0, 0.55, 0.7, 0.1);
  // The filling line: from the neck on top over the shoulder and down to a capped coupling at hand height.
  g.use('steelDark').tint(1).tube([0.2, 3.09, 0, 0.42, 3.17, 0, 0.7, 3.02, 0, 0.98, 2.62, 0, 1.06, 2.3, 0, 1.06, 1.12, 0, 1.06, 1.02, 0.08, 1.06, 1.02, 0.2], 0.042, 8);
  for (const y of [1.3, 1.85, 2.3]) { g.box(1.0, y, 0, 0.06, 0.02, 0.02); g.lathe([0.058, y - 0.02, 0.058, y + 0.02], 1.06, 0, 0, 8); }
  g.cyl(1.06, 1.02, 0.19, 1.06, 1.02, 0.29, 0.075, 0.075, 10);
  g.use('paintYellow').cyl(1.06, 1.02, 0.29, 1.06, 1.02, 0.33, 0.06, 0.06, 10);
  wheel(g, 1.06, 1.62, 0.0, 0.095);
  // The ladder, off the shell on stand-offs, its stringers bent over the shoulder.
  for (const z of [-0.2, 0.2]) {
    g.tube([-1.1, 0.18, z, -1.1, 2.5, z, -1.0, 2.86, z, -0.7, 3.1, z, -0.56, 2.96, z], 0.02, 6);
    for (const y of [0.98, 1.72, 2.42]) g.cyl(-1.1, y, z, -0.9, y, z, 0.014, 0.014, 5, false, false);
  }
  for (let i = 0; i < 9; i++) g.cyl(-1.1, 0.45 + i * 0.255, -0.2, -1.1, 0.45 + i * 0.255, 0.2, 0.014, 0.014, 5, false, false);
  // On top: the manway, the valve and its cage.
  g.use('steelDark').lathe([0.3, 3.04, 0.3, 3.13, 0.34, 3.13, 0.34, 3.17, 0.001, 3.17], 0, 0, 0, 14);
  for (let i = 0; i < 8; i++) g.box(Math.cos(i * 0.785) * 0.31, 3.18, Math.sin(i * 0.785) * 0.31, 0.014, 0.014, 0.014, FACE.noBottom);
  g.use('steel').cyl(0, 3.17, 0, 0, 3.28, 0, 0.06, 0.05, 8);
  g.cyl(-0.1, 3.24, 0, 0.1, 3.24, 0, 0.032, 0.032, 6);
  g.use('paintYellow');
  wheel(g, 0, 3.35, 0, 0.085);
  for (let i = 0; i < 4; i++) { const a = (i + 0.5) * (Math.PI / 2), c = Math.cos(a) * 0.27, s = Math.sin(a) * 0.27; g.cyl(c, 3.17, s, c, 3.42, s, 0.014, 0.014, 5, false, false); }
  g.lathe([0.255, 3.41, 0.285, 3.41, 0.285, 3.435, 0.255, 3.435, 0.255, 3.41], 0, 0, 0, 14);
  for (const s of [1, -1]) {
    g.push(0, 0, 0, s > 0 ? 0 : Math.PI);
    // A diamond with a flame in it, proud of the shell on two studs.
    g.push(0, 1.78, 1.0, 0, Math.PI / 4);
    g.use('steelDark').box(0, 0, 0, 0.17, 0.17, 0.006, FACE.all);
    g.use('paintYellow').box(0, 0, 0.008, 0.15, 0.15, 0.003, FACE.pz);
    g.pop();
    g.use('steelDark').box(0, 1.78, 0.97, 0.03, 0.12, 0.03, FACE.sides);
    g.use('rubber');
    const flame = [0, -0.11, 0.06, -0.09, 0.082, -0.03, 0.055, 0.04, 0.03, 0.02, 0.015, 0.115, -0.035, 0.05, -0.05, 0.0, -0.066, 0.02, -0.082, -0.04, -0.055, -0.095];
    for (let i = 0; i < flame.length; i += 2) { const j = (i + 2) % flame.length; g.tri(0, 1.755, 1.0125, flame[i]!, 1.78 + flame[i + 1]!, 1.0125, flame[j]!, 1.78 + flame[j + 1]!, 1.0125); }
    if (s > 0) {
      // The pressure gauge on its stalk.
      g.use('steel').cyl(0.42, 1.24, 0.82, 0.42, 1.24, 1.0, 0.018, 0.018, 6, false, false);
      g.use('steelDark').cyl(0.42, 1.24, 0.98, 0.42, 1.24, 1.03, 0.095, 0.095, 14);
      g.use('concrete').cyl(0.42, 1.24, 1.03, 0.42, 1.24, 1.033, 0.08, 0.08, 14, false, true);
      g.use('emissiveRed').tri(0.408, 1.232, 1.036, 0.424, 1.226, 1.036, 0.468, 1.292, 1.036);
    }
    g.pop();
  }
  band(g, 24);
  return g;
}
