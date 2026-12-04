/**
 * Architectural parts & terrain primitives for "The Sandbox" (`proving_ground`).
 *
 * Every prop uses bevelled/chamfered profiles, layered trim, and steel/concrete hardware (no plain boxes).
 * Smooth terrain features (curved launch ramps, recessed ditch, 42 m bowl, rolling hills, earth berms)
 * emit matched visual + Rapier trimesh colliders with slopes well inside both vehicle (`normal.y >= 0.55`)
 * and NavGraph (`normal.y >= 0.68`) limits.
 */
import type { SurfaceKind } from '../../../core/contracts';
import { FACE, type Mat } from '../../kit/geo';
import { type Kit, surfaceOf } from '../../kit/kit';
import { placeKioskPlate } from '../../kit/neonSign';
import type { Rgb, Vec2 } from '../faultline/parts';
import { PROVING_PALETTE, type ProvingSurvivalGateDef, type ProvingTeleportPadDef, type ProvingTerminalDef } from './plan';

/**
 * Builds a smooth world-space heightfield over `[x0, x1] x [z0, z1]` with `nx x nz` cells,
 * adding BOTH visual triangles (with subtle height/slope shading) and an exact Rapier trimesh collider.
 */
export function heightfield(
  k: Kit,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  nx: number,
  nz: number,
  yFn: (x: number, z: number) => number,
  mat: Mat,
  tint: Rgb,
  surface: SurfaceKind,
  opts: { vox?: boolean; shadeByHeight?: number; noClimb?: boolean } = {},
): void {
  const vx = nx + 1;
  const vz = nz + 1;
  const xs = new Float32Array(vx);
  const zs = new Float32Array(vz);
  for (let i = 0; i <= nx; i++) xs[i] = x0 + ((x1 - x0) * i) / nx;
  for (let j = 0; j <= nz; j++) zs[j] = z0 + ((z1 - z0) * j) / nz;

  const verts = new Float32Array(vx * vz * 3);
  const ys = new Float32Array(vx * vz);
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const idx = j * vx + i;
      const x = xs[i]!;
      const z = zs[j]!;
      const y = yFn(x, z);
      ys[idx] = y;
      verts[idx * 3] = x;
      verts[idx * 3 + 1] = y;
      verts[idx * 3 + 2] = z;
    }
  }

  const indices = new Uint32Array(nx * nz * 6);
  const g = k.geo.use(mat);
  const shadeScale = opts.shadeByHeight ?? 0.025;
  let ptr = 0;

  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      // Counter-clockwise when viewed from +Y: a(i,j+1), b(i+1,j+1), c(i+1,j), d(i,j)
      const a = (j + 1) * vx + i;
      const b = (j + 1) * vx + (i + 1);
      const c = j * vx + (i + 1);
      const d = j * vx + i;

      indices[ptr++] = a;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = d;

      const avgY = (ys[a]! + ys[b]! + ys[c]! + ys[d]!) * 0.25;
      const shade = Math.max(0.68, Math.min(1.22, 1 + avgY * shadeScale));
      g.tint(tint[0] * shade, tint[1] * shade, tint[2] * shade);
      g.tri(
        verts[a * 3]!, verts[a * 3 + 1]!, verts[a * 3 + 2]!,
        verts[b * 3]!, verts[b * 3 + 1]!, verts[b * 3 + 2]!,
        verts[c * 3]!, verts[c * 3 + 1]!, verts[c * 3 + 2]!,
      );
      g.tri(
        verts[a * 3]!, verts[a * 3 + 1]!, verts[a * 3 + 2]!,
        verts[c * 3]!, verts[c * 3 + 1]!, verts[c * 3 + 2]!,
        verts[d * 3]!, verts[d * 3 + 1]!, verts[d * 3 + 2]!,
      );
    }
  }
  g.tint(1);

  const addCol = () => k.collideMesh(verts, indices, surface, opts.vox ?? false);
  if (opts.noClimb) k.noClimb(addCol);
  else addCol();
}

/**
 * Smooth curved vehicle ramp (concave entry skirt so low bumpers never catch, crisp bevelled concrete side curbs,
 * high-visibility yellow launch lip, solid back wall & trimesh driving deck).
 *
 * `dir`: 'N' climbs south->north (-Z); 'E' climbs west->east (+X); 'W' climbs east->west (-X) (used for E->W landing).
 */
export function curvedVehicleRamp(
  k: Kit,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  height: number,
  dir: 'N' | 'E' | 'W',
  mat: Mat = 'concrete',
  tint: Rgb = PROVING_PALETTE.concreteApron,
): void {
  const g = k.geo;
  const w = x1 - x0;
  const d = z1 - z0;
  const segs = 12;

  // Smooth C1 launch profile: gentle tangent entry (t^1.38) so vehicles never snag at y = 0, clean takeoff lip.
  const profile = (t: number): number => {
    const tc = Math.max(0, Math.min(1, t));
    return height * Math.pow(tc, 1.38);
  };

  const yAt = (x: number, z: number): number => {
    if (dir === 'N') return profile((z1 - z) / d);
    if (dir === 'E') return profile((x - x0) / w);
    return profile((x1 - x) / w);
  };

  // Trimesh driving deck (100% matched visual + physics)
  const nx = dir === 'N' ? 4 : segs;
  const nz = dir === 'N' ? segs : 4;
  heightfield(k, x0, z0, x1, z1, nx, nz, yAt, mat, tint, surfaceOf(mat), { vox: true, shadeByHeight: 0.015 });

  // Side concrete retaining skirts + raised guide kerbs + closed high-end wall
  const kerbW = 0.55;
  const darkTint: Rgb = [tint[0] * 0.72, tint[1] * 0.74, tint[2] * 0.78];

  if (dir === 'N') {
    for (let i = 0; i < segs; i++) {
      const f0 = i / segs;
      const f1 = (i + 1) / segs;
      const za = z1 - f0 * d;
      const zb = z1 - f1 * d;
      const ya = profile(f0);
      const yb = profile(f1);
      g.use('concreteDark').tint(darkTint[0], darkTint[1], darkTint[2]);
      // West side face (-X)
      g.quad(x0, 0, zb, x0, 0, za, x0, ya, za, x0, yb, zb);
      // East side face (+X)
      g.quad(x1, 0, za, x1, 0, zb, x1, yb, zb, x1, ya, za);
    }
    // North high end face (-Z)
    g.use('concreteDark').tint(darkTint[0] * 0.9, darkTint[1] * 0.9, darkTint[2] * 0.95);
    g.quad(x1, 0, z0, x0, 0, z0, x0, height, z0, x1, height, z0);
    // Yellow hazard lip across north launch edge
    g.use('hazard').tint(0.95, 0.82, 0.25);
    g.box((x0 + x1) / 2, height - 0.14, z0 - 0.04, w / 2, 0.18, 0.08, FACE.nz);
    // Side concrete ribs / guide kerbs
    g.use('paintYellow').tint(0.92, 0.78, 0.24);
    g.quad(x0 + 0.2, 0.04, z1, x0 + kerbW, 0.04, z1, x0 + kerbW, height + 0.04, z0, x0 + 0.2, height + 0.04, z0);
    g.quad(x1 - kerbW, 0.04, z1, x1 - 0.2, 0.04, z1, x1 - 0.2, height + 0.04, z0, x1 - kerbW, height + 0.04, z0);
    // Thin rear-face collider strictly below the curved deck (t >= 0.97, top <= 0.55*h - 0.15)
    // so fast climbing vehicles (whose damped y lags groundY slightly) never snag on their forward wall raycast
    const wallHalfZ = Math.min(0.4, d * 0.015);
    const wallH = Math.max(0.2, height * 0.55 - 0.15);
    k.collide((x0 + x1) / 2, wallH * 0.5, z0 + wallHalfZ, w / 2 - 0.15, wallH * 0.5, wallHalfZ, 'concrete');
  } else {
    const highX = dir === 'E' ? x1 : x0;
    const lowX = dir === 'E' ? x0 : x1;
    const sign = dir === 'E' ? 1 : -1;
    for (let i = 0; i < segs; i++) {
      const f0 = i / segs;
      const f1 = (i + 1) / segs;
      const xa = lowX + sign * f0 * w;
      const xb = lowX + sign * f1 * w;
      const ya = profile(f0);
      const yb = profile(f1);
      g.use('concreteDark').tint(darkTint[0], darkTint[1], darkTint[2]);
      if (dir === 'E') {
        g.quad(xa, 0, z1, xb, 0, z1, xb, yb, z1, xa, ya, z1);
        g.quad(xb, 0, z0, xa, 0, z0, xa, ya, z0, xb, yb, z0);
      } else {
        g.quad(xb, 0, z1, xa, 0, z1, xa, ya, z1, xb, yb, z1);
        g.quad(xa, 0, z0, xb, 0, z0, xb, yb, z0, xa, ya, z0);
      }
    }
    // High end wall
    g.use('concreteDark').tint(darkTint[0] * 0.9, darkTint[1] * 0.9, darkTint[2] * 0.95);
    if (dir === 'E') {
      g.quad(x1, 0, z1, x1, 0, z0, x1, height, z0, x1, height, z1);
      g.use('hazard').tint(0.95, 0.82, 0.25);
      g.box(x1 + 0.04, height - 0.14, (z0 + z1) / 2, 0.08, 0.18, d / 2, FACE.px);
    } else {
      g.quad(x0, 0, z0, x0, 0, z1, x0, height, z1, x0, height, z0);
      g.use('hazard').tint(0.95, 0.82, 0.25);
      g.box(x0 - 0.04, height - 0.14, (z0 + z1) / 2, 0.08, 0.18, d / 2, FACE.nx);
    }
    // High-end yellow edge guide strips
    g.use('paintYellow').tint(0.92, 0.78, 0.24);
    for (const sz of [z0 + 0.45, z1 - 0.45]) {
      if (dir === 'E') {
        g.quad(lowX, 0.04, sz + 0.2, highX, height + 0.04, sz + 0.2, highX, height + 0.04, sz - 0.2, lowX, 0.04, sz - 0.2);
      } else {
        g.quad(highX, height + 0.04, sz + 0.2, lowX, 0.04, sz + 0.2, lowX, 0.04, sz - 0.2, highX, height + 0.04, sz - 0.2);
      }
    }
    const wallHalfX = Math.min(0.4, w * 0.015);
    const wallH = Math.max(0.2, height * 0.55 - 0.15);
    const supX = dir === 'E' ? x1 - wallHalfX : x0 + wallHalfX;
    k.collide(supX, wallH * 0.5, (z0 + z1) / 2, wallHalfX, wallH * 0.5, d / 2 - 0.15, 'concrete');
  }
  g.tint(1);
}

/**
 * Trapezoidal earth-and-concrete berm running either East-West (`axis: 'x'`) or North-South (`axis: 'z'`).
 * When `walkable` is true, builds a smooth heightfield trimesh so nav & vehicles cross it cleanly;
 * when `solidBackstop` is true, adds full solid Rapier colliders that stop bullets, rockets, and grenades.
 */
export function earthBerm(
  k: Kit,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  height: number,
  axis: 'x' | 'z',
  opts: {
    tint?: Rgb;
    crestFraction?: number;
    walkable?: boolean;
    solidBackstop?: boolean;
    retainingSkirt?: boolean;
  } = {},
): void {
  const tint = opts.tint ?? PROVING_PALETTE.bermEarth;
  const crestFrac = opts.crestFraction ?? 0.28;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const w = x1 - x0;
  const d = z1 - z0;

  if (opts.walkable) {
    const halfSpan = (axis === 'x' ? d : w) / 2;
    const flatHalf = halfSpan * crestFrac;
    const slopeSpan = Math.max(0.5, halfSpan - flatHalf);
    const yFn = (x: number, z: number): number => {
      const dist = axis === 'x' ? Math.abs(z - cz) : Math.abs(x - cx);
      if (dist >= halfSpan) return 0;
      if (dist <= flatHalf) return height;
      const t = (halfSpan - dist) / slopeSpan;
      // Smooth cosine shoulder
      return height * 0.5 * (1 - Math.cos(Math.PI * t));
    };
    const nx = axis === 'x' ? Math.max(4, Math.min(48, Math.ceil(w / 24))) : 8;
    const nz = axis === 'x' ? 8 : Math.max(4, Math.min(48, Math.ceil(d / 24)));
    heightfield(k, x0, z0, x1, z1, nx, nz, yFn, 'dirt', tint, 'dirt', { vox: true, shadeByHeight: 0.03 });
    return;
  }

  const g = k.geo;
  const topW = axis === 'x' ? Math.max(2, w - 6) : Math.max(2, w * crestFrac);
  const topD = axis === 'x' ? Math.max(2, d * crestFrac) : Math.max(2, d - 6);
  const tx0 = cx - topW / 2;
  const tx1 = cx + topW / 2;
  const tz0 = cz - topD / 2;
  const tz1 = cz + topD / 2;

  // Crest top
  g.use('dirt').tint(tint[0] * 1.12, tint[1] * 1.12, tint[2] * 1.10);
  g.quad(tx0, height, tz1, tx1, height, tz1, tx1, height, tz0, tx0, height, tz0);
  // South slope (+Z)
  g.use('dirt').tint(tint[0] * 0.96, tint[1] * 0.96, tint[2] * 0.98);
  g.quad(x0, 0, z1, x1, 0, z1, tx1, height, tz1, tx0, height, tz1);
  // North slope (-Z)
  g.use('dirt').tint(tint[0] * 0.84, tint[1] * 0.86, tint[2] * 0.90);
  g.quad(x1, 0, z0, x0, 0, z0, tx0, height, tz0, tx1, height, tz0);
  // West slope (-X)
  g.use('dirt').tint(tint[0] * 0.90, tint[1] * 0.92, tint[2] * 0.95);
  g.quad(x0, 0, z0, x0, 0, z1, tx0, height, tz1, tx0, height, tz0);
  // East slope (+X)
  g.use('dirt').tint(tint[0] * 0.82, tint[1] * 0.84, tint[2] * 0.88);
  g.quad(x1, 0, z1, x1, 0, z0, tx1, height, tz0, tx1, height, tz1);

  if (opts.retainingSkirt) {
    // Bevelled concrete Jersey base retaining blocks along the toes
    g.use('concreteDark').tint(0.36, 0.40, 0.45);
    if (axis === 'x') {
      g.bevel(cx, 0.55, z0 + 0.35, w / 2, 0.55, 0.4, 0.08);
      g.bevel(cx, 0.55, z1 - 0.35, w / 2, 0.55, 0.4, 0.08);
    } else {
      g.bevel(x0 + 0.35, 0.55, cz, 0.4, 0.55, d / 2, 0.08);
      g.bevel(x1 - 0.35, 0.55, cz, 0.4, 0.55, d / 2, 0.08);
    }
  }
  g.tint(1);

  // Stepped solid Rapier colliders filling the trapezoid completely so bullets, rockets & grenades stop dead
  const layers = opts.solidBackstop ? 4 : 2;
  k.noClimb(() => {
    for (let i = 0; i < layers; i++) {
      const f0 = i / layers;
      const f1 = (i + 1) / layers;
      const fm = (f0 + f1) / 2;
      const lw = w + (topW - w) * fm;
      const ld = d + (topD - d) * fm;
      const ly0 = height * f0;
      const ly1 = height * f1;
      k.collide(cx, (ly0 + ly1) / 2, cz, lw / 2, (ly1 - ly0) / 2, ld / 2, 'dirt');
    }
  });
}

/**
 * Galactic Council bevelled terminal kiosk (unwired prop for Phase 1):
 * chamfered pedestal plinth, slanted dark-steel control desk, twin vertical side fins,
 * recessed cyan/area-tinted holographic screen, backlit keyboard ledge, rain-hood canopy,
 * and overhead lit neon name plate (`placeKioskPlate`).
 */
export function terminalKiosk(k: Kit, def: ProvingTerminalDef): void {
  const g = k.geo;
  const [x, y, z] = def.at;
  k.push(x, y, z, def.yaw);

  // Heavy bevelled concrete/steel foundation plinth (2.6 x 1.8 m)
  g.use('concreteDark').tint(0.32, 0.36, 0.42);
  g.bevel(0, 0.11, 0, 1.35, 0.11, 0.92, 0.05);
  // Subtle yellow hazard corner bumper strips on plinth
  g.use('hazard').tint(0.92, 0.78, 0.24);
  g.box(0, 0.11, 0.93, 1.15, 0.06, 0.02, FACE.pz);
  g.box(0, 0.11, -0.93, 1.15, 0.06, 0.02, FACE.nz);

  // Sculpted main housing core + twin chamfered structural side fins
  g.use('steelDark').tint(0.24, 0.28, 0.34);
  g.bevel(0, 1.25, -0.14, 0.88, 1.12, 0.42, 0.09);
  g.use('panel').tint(0.36, 0.42, 0.50);
  for (const s of [-1, 1]) {
    g.bevel(s * 0.96, 1.48, -0.05, 0.11, 1.36, 0.54, 0.05);
  }

  // Cantilevered keyboard / tactical control deck jutting forward (+Z)
  g.use('steel').tint(0.40, 0.46, 0.54);
  g.bevel(0, 0.96, 0.42, 0.82, 0.09, 0.34, 0.04);
  // Glowing input keystrip
  g.use('emissiveCyan').tint(0.38, 0.92, 1.0);
  g.box(0, 1.06, 0.44, 0.58, 0.015, 0.14, FACE.py);

  // Recessed terminal monitor bezel + illuminated standby display screen
  g.use('steelDark').tint(0.14, 0.17, 0.22);
  g.bevel(0, 1.62, 0.28, 0.76, 0.48, 0.06, 0.03);
  g.use('emissiveCyan').tint(0.28, 0.86, 1.0);
  g.box(0, 1.62, 0.345, 0.66, 0.38, 0.015, FACE.pz);

  // Overhanging chamfered weather hood & vertical accent light strips on fins
  g.use('steelDark').tint(0.26, 0.30, 0.36);
  g.bevel(0, 2.78, 0.08, 1.12, 0.11, 0.72, 0.06);
  g.use('emissiveWhite').tint(0.82, 0.92, 1.0);
  g.box(0, 2.66, 0.36, 0.68, 0.025, 0.08, FACE.ny);
  for (const s of [-1, 1]) {
    g.use('emissiveCyan').tint(0.32, 0.88, 1.0);
    g.box(s * 1.075, 1.55, 0.30, 0.018, 0.95, 0.035);
  }
  g.tint(1);

  // Compact collider matching the kiosk body
  k.noClimb(() => k.collide(0, 1.4, -0.05, 1.1, 1.4, 0.62, 'metal'));
  k.pop();

  // Lit neon name plate mounted atop the weather hood (shares the single 'neon' atlas!)
  const cos = Math.cos(def.yaw);
  const sin = Math.sin(def.yaw);
  k.push(x + sin * 0.22, y + 3.22, z + cos * 0.22, def.yaw);
  placeKioskPlate(k, def.title, def.color, 0, 0, 0.04, 2.35, 0.68);
  k.pop();
  // Subtle local splash light onto the kiosk deck
  k.light(x + sin * 1.2, y + 2.4, z + cos * 1.2, PROVING_PALETTE.floodCyan, 16, 10);
}

/**
 * Unwired Galactic Council transit teleport pad: octagonal bevelled steel plinth,
 * glowing concentric cyan transit ring, 4 chamfered corner sensor pylons, and floor chevrons.
 */
export function teleportPad(k: Kit, def: ProvingTeleportPadDef): void {
  const g = k.geo;
  const [x, y, z] = def.at;
  const r = 2.6;

  k.push(x, y, z, 0);
  // Outer octagonal bevelled concrete pad collar + raised dark-steel deck
  g.use('concreteDark').tint(0.32, 0.36, 0.42);
  g.cyl(0, 0, 0, 0, 0.14, 0, r + 0.55, r + 0.32, 8, false, true);
  g.use('steelDark').tint(0.24, 0.29, 0.36);
  g.cyl(0, 0.14, 0, 0, 0.22, 0, r, r - 0.12, 8, false, true);

  // Glowing cyan concentric transit rings (outer + inner focal disc)
  g.use('emissiveCyan').tint(0.35, 0.95, 1.0);
  const seg = 16;
  const rIn = r * 0.72;
  const rOut = r * 0.84;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 0.76) / seg) * Math.PI * 2;
    g.quad(
      Math.cos(a0) * rIn, 0.23, Math.sin(a0) * rIn,
      Math.cos(a1) * rIn, 0.23, Math.sin(a1) * rIn,
      Math.cos(a1) * rOut, 0.23, Math.sin(a1) * rOut,
      Math.cos(a0) * rOut, 0.23, Math.sin(a0) * rOut,
    );
  }
  g.cyl(0, 0.22, 0, 0, 0.235, 0, 0.55, 0.55, 12, false, true);

  // 4 chamfered corner projector pylons leaning slightly inward
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const px = Math.cos(a) * (r + 0.18);
    const pz = Math.sin(a) * (r + 0.18);
    k.push(px, 0.14, pz, -a);
    g.use('steelDark').tint(0.28, 0.33, 0.40);
    g.bevel(0, 0.58, 0, 0.16, 0.58, 0.20, 0.04);
    g.use('emissiveCyan').tint(0.35, 0.95, 1.0);
    g.box(-0.14, 0.95, 0, 0.04, 0.22, 0.10);
    k.pop();
  }
  g.tint(1);
  // Smooth walk-on cylinder collider (low step height 0.22 m, easily walked/driven over)
  k.collide(0, 0.10, 0, r * 0.82, 0.10, r * 0.82, 'metal', false);
  k.pop();

  k.light(x, y + 2.2, z, PROVING_PALETTE.floodCyan, 16, 11);
}

/**
 * Monumental perimeter survival blast-gate portal at the map edge:
 * twin chamfered concrete piers, overhead steel truss gantry arch, hazard markings,
 * red/amber perimeter beacons, and a wide 18 m open passage for wave spawns.
 */
export function survivalGate(k: Kit, def: ProvingSurvivalGateDef): void {
  const g = k.geo;
  const [x, y, z] = def.edge;
  const halfSpan = 9.0; // 18 m clear passage

  k.push(x, y, z, def.yaw);
  for (const s of [-1, 1]) {
    const px = s * (halfSpan + 1.6);
    // Heavy chamfered concrete gate bastion pier
    g.use('concrete').tint(0.40, 0.44, 0.50);
    g.bevel(px, 4.2, 0, 1.6, 4.2, 2.0, 0.18);
    g.use('concreteDark').tint(0.26, 0.30, 0.36);
    g.bevel(px, 0.65, 0, 1.85, 0.65, 2.25, 0.12);
    // Hazard chevron stripe facing inward (+Z)
    g.use('hazard').tint(0.94, 0.78, 0.24);
    g.box(px, 1.8, 2.04, 1.25, 0.42, 0.04, FACE.pz);
    // Red perimeter alert beacon atop pier
    g.use('emissiveRed').tint(1.0, 0.22, 0.18);
    g.bevel(px, 8.75, 0, 0.42, 0.34, 0.42, 0.08);
    k.noClimb(() => k.collide(px, 4.2, 0, 1.65, 4.2, 2.05, 'concrete'));
  }

  // Overhead steel truss gantry bridging the two piers (y = 7.4..8.8 m)
  k.truss(-halfSpan - 0.2, 8.1, 0, halfSpan + 0.2, 8.1, 0, 1.25, 1.5, 'steelDark', 0.10);
  // Amber clearance light strip on inward face of overhead lintel
  g.use('emissiveOrange').tint(1.0, 0.66, 0.22);
  g.box(0, 7.38, 0.78, halfSpan - 0.6, 0.12, 0.06, FACE.pz);
  // Painted red/yellow wave-entry threshold chevrons on the ground
  g.use('paintRed').tint(0.84, 0.24, 0.22);
  g.box(0, 0.032, 3.0, halfSpan - 0.5, 0.004, 0.35, FACE.py);
  g.tint(1);
  k.pop();

  k.light(def.spawn[0], 6.5, def.spawn[2], PROVING_PALETTE.floodRed, 32, 24);
}

/** Tall tapered steel floodlight mast with twin lamp banks and baked night illumination. */
export function floodlightMast(
  k: Kit,
  x: number,
  z: number,
  height: number,
  yaw: number,
  lamp: 'white' | 'cyan' | 'orange' | 'red' | 'green' = 'white',
  intensity = 52,
  radius = 48,
): void {
  const g = k.geo;
  k.push(x, 0, z, yaw);
  // Chamfered concrete mast plinth
  g.use('concreteDark').tint(0.32, 0.36, 0.42);
  g.bevel(0, 0.45, 0, 0.68, 0.45, 0.68, 0.10);
  // Tapered octagonal steel pole
  g.use('steelDark').tint(0.30, 0.34, 0.40);
  g.cyl(0, 0.9, 0, 0, height, 0, 0.28, 0.14, 8, false, true);
  // Cross-arm luminaire head frame
  g.bevel(0, height - 0.25, 0.45, 1.9, 0.22, 0.32, 0.05);
  // Emissive lamp lenses facing forward (+Z) & down
  const emMat: Mat = lamp === 'cyan' ? 'emissiveCyan' : lamp === 'orange' ? 'emissiveOrange' : lamp === 'red' ? 'emissiveRed' : 'emissiveWhite';
  g.use(emMat);
  if (lamp === 'green') g.tint(0.30, 1.0, 0.56);
  else g.tint(1, 1, 1);
  for (const lx of [-1.25, -0.42, 0.42, 1.25]) {
    g.box(lx, height - 0.36, 0.66, 0.30, 0.14, 0.12);
  }
  g.tint(1);
  k.noClimb(() => k.collide(0, height / 2, 0, 0.48, height / 2, 0.48, 'metal'));
  k.pop();

  const color = lamp === 'cyan' ? PROVING_PALETTE.floodCyan
    : lamp === 'orange' ? PROVING_PALETTE.floodWarm
    : lamp === 'red' ? PROVING_PALETTE.floodRed
    : lamp === 'green' ? PROVING_PALETTE.floodGreen
    : PROVING_PALETTE.floodCool;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  k.light(x + sin * 6, height - 1.2, z + cos * 6, color, intensity, radius);
}

/** Detailed bevelled stripped/weathered car hulk for the Driving Course crush row. */
export function carHulk(k: Kit, x: number, z: number, yaw: number, colorTint: Rgb): void {
  const g = k.geo;
  k.push(x, 0, z, yaw);

  // 4 rubber tyres in wheel wells
  g.use('rubber').tint(0.18, 0.19, 0.21);
  for (const wxPos of [-1.45, 1.45]) {
    for (const wzPos of [-0.95, 0.95]) {
      g.cyl(wxPos, 0.36, wzPos - 0.14, wxPos, 0.36, wzPos + 0.14, 0.36, 0.36, 8);
    }
  }
  // Undercarriage chassis frame
  g.use('steelDark').tint(0.20, 0.22, 0.25);
  g.bevel(0, 0.38, 0, 2.25, 0.14, 0.92, 0.04);
  // Lower body shell (hood, doors, trunk) with weathered colour tint
  g.use('rust').tint(colorTint[0], colorTint[1], colorTint[2]);
  g.bevel(0, 0.72, 0, 2.38, 0.30, 0.98, 0.10);
  // Tapered cabin greenhouse
  g.use('panel').tint(colorTint[0] * 0.88, colorTint[1] * 0.90, colorTint[2] * 0.92);
  g.bevel(-0.18, 1.20, 0, 1.18, 0.28, 0.82, 0.12);
  // Darkened broken window recesses
  g.use('steelDark').tint(0.10, 0.13, 0.18);
  g.box(-0.18, 1.20, 0.83, 0.95, 0.19, 0.02, FACE.pz);
  g.box(-0.18, 1.20, -0.83, 0.95, 0.19, 0.02, FACE.nz);
  // Bumpers
  g.use('steel').tint(0.38, 0.40, 0.44);
  g.bevel(2.44, 0.48, 0, 0.10, 0.12, 0.96, 0.04);
  g.bevel(-2.44, 0.48, 0, 0.10, 0.12, 0.96, 0.04);
  g.tint(1);

  k.collide(0, 0.72, 0, 2.42, 0.72, 1.0, 'metal');
  k.pop();
}

/** High-visibility slalom traffic pylon cone (visual only so vehicles can brush or weave tightly). */
export function slalomCone(k: Kit, x: number, z: number): void {
  const g = k.geo;
  g.use('rubber').tint(0.16, 0.17, 0.20);
  g.bevel(x, 0.05, z, 0.34, 0.05, 0.34, 0.03);
  g.use('paintRed').tint(0.98, 0.44, 0.12);
  g.cyl(x, 0.09, z, x, 0.96, z, 0.22, 0.05, 8, false, true);
  g.use('paintWhite').tint(0.96, 0.97, 0.99);
  g.cyl(x, 0.48, z, x, 0.70, z, 0.15, 0.105, 8, false, false);
  g.tint(1);
}

/**
 * Raised hexagonal concrete-and-steel gun mount pad (Shooting Range lanes 2, 4, 6; unwired for phase 3).
 * Includes walkable chamfered rim, yellow hazard edge ring, and recessed central turret anchor plate.
 */
export function hexGunPad(k: Kit, x: number, z: number, radius = 6.5, height = 0.55): void {
  const g = k.geo;
  // Outer bevelled hexagonal concrete step
  g.use('concreteDark').tint(0.34, 0.38, 0.44);
  g.cyl(x, 0, z, x, height * 0.48, z, radius + 0.9, radius + 0.45, 6, false, true);
  // Main hexagonal deck
  g.use('concrete').tint(0.50, 0.54, 0.60);
  g.cyl(x, height * 0.48, z, x, height, z, radius + 0.25, radius, 6, false, true);
  // Steel turret mount ring at center
  g.use('steelDark').tint(0.24, 0.28, 0.34);
  g.cyl(x, height, z, x, height + 0.06, z, 2.2, 2.05, 12, false, true);
  g.use('paintYellow').tint(0.94, 0.78, 0.22);
  const seg = 6;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const r0 = radius * 0.84;
    const r1 = radius * 0.92;
    g.quad(
      x + Math.cos(a0) * r0, height + 0.015, z + Math.sin(a0) * r0,
      x + Math.cos(a1) * r0, height + 0.015, z + Math.sin(a1) * r0,
      x + Math.cos(a1) * r1, height + 0.015, z + Math.sin(a1) * r1,
      x + Math.cos(a0) * r1, height + 0.015, z + Math.sin(a0) * r1,
    );
  }
  g.tint(1);
  // Walkable stepped collider (2 steps <= 0.3 m so player & nav walk right onto the pad)
  k.collide(x, height * 0.25, z, radius * 0.88, height * 0.25, radius * 0.88, 'concrete');
  k.collide(x, height * 0.75, z, radius * 0.76, height * 0.25, radius * 0.76, 'concrete');
}

/**
 * Empty reinforced octagonal concrete pad for Bombing Range air-defence sites (SAM, FLAK, MORTAR, RADAR)
 * and Shooting Range enemy emplacement pads. Flush/low profile so vehicles drive over cleanly.
 */
export function concretePad(k: Kit, x: number, z: number, radius: number, accent: 'amber' | 'red' = 'amber'): void {
  const g = k.geo;
  // Low chamfered octagonal slab
  g.use('concrete').tint(PROVING_PALETTE.concretePad[0], PROVING_PALETTE.concretePad[1], PROVING_PALETTE.concretePad[2]);
  g.cyl(x, 0, z, x, 0.14, z, radius, radius - 0.35, 8, false, true);
  // Inner recessed dark steel mounting ring
  g.use('steelDark').tint(0.26, 0.30, 0.36);
  g.cyl(x, 0.14, z, x, 0.17, z, radius * 0.38, radius * 0.35, 12, false, true);

  // Hazard perimeter ring segments
  const paintMat: Mat = accent === 'red' ? 'paintRed' : 'paintYellow';
  const ptTint = accent === 'red' ? PROVING_PALETTE.paintRed : PROVING_PALETTE.paintYellow;
  g.use(paintMat).tint(ptTint[0], ptTint[1], ptTint[2]);
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2 + 0.08;
    const a1 = ((i + 1) / 8) * Math.PI * 2 - 0.08;
    const r0 = radius * 0.78;
    const r1 = radius * 0.86;
    g.quad(
      x + Math.cos(a0) * r0, 0.155, z + Math.sin(a0) * r0,
      x + Math.cos(a1) * r0, 0.155, z + Math.sin(a1) * r0,
      x + Math.cos(a1) * r1, 0.155, z + Math.sin(a1) * r1,
      x + Math.cos(a0) * r1, 0.155, z + Math.sin(a0) * r1,
    );
  }
  // 4 low corner edge beacons
  g.use(accent === 'red' ? 'emissiveRed' : 'emissiveOrange').tint(1, 1, 1);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    g.bevel(x + Math.cos(a) * (radius - 0.6), 0.24, z + Math.sin(a) * (radius - 0.6), 0.24, 0.12, 0.24, 0.04);
  }
  g.tint(1);
}

/**
 * Draws a curved paved road following a quadratic Bezier curve (used for the Bombing Range convoy road).
 */
export function curvedRoad(
  k: Kit,
  p0: Vec2,
  p1: Vec2,
  p2: Vec2,
  width: number,
  segs = 28,
  y = 0.032,
): void {
  const g = k.geo;
  const pts: Vec2[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const mt = 1 - t;
    pts.push([
      mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0],
      mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1],
    ]);
  }
  const hw = width / 2;
  for (let i = 0; i < segs; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    k.along(a[0], y, a[1], b[0], y, b[1], len => {
      g.use('asphalt').tint(PROVING_PALETTE.asphalt[0], PROVING_PALETTE.asphalt[1], PROVING_PALETTE.asphalt[2]);
      g.box(len / 2, 0, 0, len / 2 + 0.65, 0.004, hw, FACE.py);
      g.use('paintWhite').tint(0.76, 0.80, 0.86);
      g.box(len / 2, 0.010, hw - 0.45, len / 2 + 0.35, 0.004, 0.14, FACE.py);
      g.box(len / 2, 0.010, -(hw - 0.45), len / 2 + 0.35, 0.004, 0.14, FACE.py);
      if (i % 2 === 0) {
        g.use('paintYellow').tint(0.92, 0.78, 0.24);
        g.box(len / 2, 0.012, 0, len * 0.32, 0.004, 0.14, FACE.py);
      }
      g.tint(1);
    });
  }
}

/** Paints a concentric ring on flat ground at height `y`. */
export function groundRing(k: Kit, cx: number, cz: number, rInner: number, rOuter: number, y: number, mat: Mat, tint: Rgb, segs = 48): void {
  const g = k.geo.use(mat).tint(tint[0], tint[1], tint[2]);
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    g.quad(
      cx + Math.cos(a0) * rInner, y, cz + Math.sin(a0) * rInner,
      cx + Math.cos(a1) * rInner, y, cz + Math.sin(a1) * rInner,
      cx + Math.cos(a1) * rOuter, y, cz + Math.sin(a1) * rOuter,
      cx + Math.cos(a0) * rOuter, y, cz + Math.sin(a0) * rOuter,
    );
  }
  g.tint(1);
}

/**
 * Galactic Council perimeter security wall/fence run from (ax, az) to (bx, bz) with low concrete Jersey footing,
 * spaced steel posts, horizontal rails, and solid collider (keeps players inside the 1100 x 1180 m ground
 * while leaving wide openings at all 8 survival gates).
 */
export function perimeterFenceRun(k: Kit, ax: number, az: number, bx: number, bz: number): void {
  const g = k.geo;
  k.along(ax, 0, az, bx, 0, bz, len => {
    if (len < 1) return;
    // Low chamfered concrete base curb
    g.use('concreteDark').tint(0.30, 0.34, 0.40);
    g.bevel(len / 2, 0.45, 0, len / 2, 0.45, 0.32, 0.08);
    // Horizontal steel security rails
    g.use('steelDark').tint(0.28, 0.33, 0.40);
    g.box(len / 2, 1.8, 0, len / 2, 0.08, 0.08);
    g.box(len / 2, 3.2, 0, len / 2, 0.10, 0.10);
    // Spaced steel fence posts every 16 m (batched cleanly to keep triangle count lean)
    const step = 16;
    const n = Math.max(2, Math.floor(len / step));
    for (let i = 0; i <= n; i++) {
      const u = (i / n) * len;
      g.bevel(u, 1.9, 0, 0.12, 1.9, 0.14, 0.03);
    }
    g.tint(1);
    k.noClimb(() => k.collide(len / 2, 1.9, 0, len / 2, 1.9, 0.35, 'metal', false));
  });
}
